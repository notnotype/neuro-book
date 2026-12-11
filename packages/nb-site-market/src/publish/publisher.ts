/**
 * 对外两个文件的唯一写者（`site.market` 输出 12 到 16、20）。只在服务进程里；应急命令行只写库，由这里的定时调用发现改动。
 *
 * 全部用同步 IO：一次发布从读库到换掉内存快照之间没有别的代码插进来，不需要排队。撞别的进程的写锁时这次失败，下次定时再试。
 *
 * 写的顺序是“库里记签发时刻、签名文件、索引、内存快照”。库里先记，所以盘上签名的时刻比库里记的新只可能是库恢复到了旧备份：
 * 这时只发盘上那一对，不从库重建，直到恢复命令把库里的时刻推到文件的时刻。
 */

import type {Database} from "bun:sqlite";
import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {SIGNATURE_SUFFIX, type PublicKey} from "@notnotype/nb-plugin-format/format";
import {MARKET_INDEX_MAX_BYTES} from "@notnotype/nb-plugin-format/marketplace";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {parseSignatureFile, signatureTime, signIndex, verifySignature} from "@notnotype/nb-plugin-format/signature";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import type {MarketLog} from "../log";
import {readMeta, writeMeta} from "../meta";
import {buildIndex, downloadsOf, type IndexTrim} from "./index-file";
import {readIndexInput} from "./read-index-input";

const RESIGN_AFTER_MS = 24 * 3_600_000;
const STALE_AFTER_MS = 48 * 3_600_000;
/** 时钟比上次签发时刻落后超过这么多就拒签：照签会让客户端拒收之后很久的每一份。 */
const CLOCK_BEHIND_LIMIT_MS = 24 * 3_600_000;

export interface PublishedFile {
    readonly bytes: Uint8Array;
    readonly etag: string;
}

export interface Snapshot {
    readonly index: PublishedFile;
    readonly signature: PublishedFile;
    readonly indexSha256: string;
    readonly generatedAtMs: number;
    /** 索引里出现的下载地址到 sha256：副本只发这里面的。 */
    readonly downloads: ReadonlyMap<string, string>;
}

export type PublishError = "sign_failed" | "clock_behind" | "index_too_large";

export interface PublisherState {
    readonly lastSignedAt: string | null;
    readonly lastPublishError: PublishError | null;
    readonly indexBytes: number | null;
    readonly trimmed: IndexTrim | null;
    readonly restorePending: boolean;
}

export interface IndexPublisherDeps {
    readonly db: Database;
    /** 对外文件所在目录。 */
    readonly directory: string;
    readonly privateKeyPem: string;
    readonly publicKey: PublicKey;
    readonly clock: {now(): number};
    readonly log: MarketLog;
    readonly urlOf: Parameters<typeof readIndexInput>[1];
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export class IndexPublisher {
    private current: Snapshot | null = null;
    private builtFrom: string | null = null;
    private trimmed: IndexTrim | null = null;
    private error: PublishError | null = null;
    private restorePending = false;
    private staleWarnedAt: number | null = null;
    private signedAt: number | null;
    private readonly indexPath: string;
    private readonly signaturePath: string;

    constructor(private readonly deps: IndexPublisherDeps) {
        this.indexPath = join(deps.directory, NEUROBOOK_DISTRIBUTION.marketFile);
        this.signaturePath = `${this.indexPath}${SIGNATURE_SUFFIX}`;
        const signedAt = readMeta(deps.db, "last_signed_ok_at");
        this.signedAt = signedAt === null ? null : Number(signedAt);
    }

    snapshot(): Snapshot | null {
        return this.current;
    }

    /** 只读内存：健康检查直接调它。 */
    state(): PublisherState {
        return {
            lastSignedAt: this.signedAt === null ? null : new Date(this.signedAt).toISOString(),
            lastPublishError: this.error,
            indexBytes: this.current?.index.bytes.length ?? null,
            trimmed: this.trimmed,
            restorePending: this.restorePending,
        };
    }

    /** 启动时读盘上那一对；对不上（写了一半、被改过、换过钥）就当没发布过。 */
    load(): void {
        // 恢复命令用它验签。库里已经有时不改：换钥要有意识地做。
        if (readMeta(this.deps.db, "public_key") === null) writeMeta(this.deps.db, "public_key", this.deps.publicKey.text);
        let index: Uint8Array;
        let signature: Uint8Array;
        try {
            index = readFileSync(this.indexPath);
            signature = readFileSync(this.signaturePath);
        } catch {
            return;
        }
        const format = NEUROBOOK_DISTRIBUTION.marketSignature;
        const parsed = parseSignatureFile(format, signature);
        if (!parsed.ok || parsed.file.indexSha256 !== sha256(index) || !verifySignature(format, parsed.file, this.deps.publicKey)) {
            this.deps.log.warn("market.snapshot_invalid", "published files do not match; signing again");
            return;
        }
        const document = JSON.parse(new TextDecoder().decode(index)) as {plugins: Record<string, unknown>[]};
        this.current = snapshotOf(index, signature, signatureTime(parsed.file.generatedAt)!, downloadsOf(document.plugins));
    }

    /** 库有改动或距上次签发满一天时发布新的一对。不抛：失败记在 `state()` 里，旧的一对照发。 */
    publishNow(): void {
        try {
            this.publish();
        } catch (error) {
            this.fail("sign_failed", "market.publish_failed", {errorType: error instanceof Error ? error.name : typeof error});
        }
        this.warnIfStale();
    }

    /** 签名文件 7 天过期，过期后客户端拒收整份索引：超过两天没签成时每小时提醒一次，不管是哪种原因。 */
    private warnIfStale(): void {
        const now = this.deps.clock.now();
        if (this.signedAt === null || now - this.signedAt <= STALE_AFTER_MS) return;
        if (this.staleWarnedAt !== null && now - this.staleWarnedAt < 3_600_000) return;
        this.staleWarnedAt = now;
        this.deps.log.warn("market.sign_stale", "the market index has not been signed for two days", {
            lastSignedAt: new Date(this.signedAt).toISOString(),
            restorePending: this.restorePending,
            error: this.error,
        });
    }

    private publish(): void {
        const {db, clock} = this.deps;
        const rawLast = readMeta(db, "last_generated_at");
        const last = rawLast === null ? null : Number(rawLast);
        const restoring = this.current !== null && (last === null || this.current.generatedAtMs > last);
        if (restoring && !this.restorePending) {
            this.deps.log.warn("market.restore_pending", "the published index is newer than the database; run `market import-bans <index> --apply`", {});
        }
        this.restorePending = restoring;
        if (restoring) return;

        const now = clock.now();
        const fresh = this.current !== null && now - this.current.generatedAtMs < RESIGN_AFTER_MS;
        const others = dataVersion(db);
        const token = changeToken(db, others);
        if (fresh && token === this.builtFrom) return;
        const built = buildIndex(readIndexInput(db, this.deps.urlOf));
        if (fresh && sha256(built.bytes) === this.current!.indexSha256) {
            this.builtFrom = token;
            this.trimmed = built.trimmed;
            this.error = null;
            return;
        }
        if (built.bytes.length > MARKET_INDEX_MAX_BYTES) {
            this.fail("index_too_large", "market.index_too_large", {bytes: built.bytes.length});
            return;
        }
        if (last !== null && now < last - CLOCK_BEHIND_LIMIT_MS) {
            this.fail("clock_behind", "market.sign_refused", {behindMs: last - now});
            return;
        }

        // 同一秒内的两次发布也要分出先后：客户端拒收时刻不更新的索引。
        const generatedAtMs = Math.max(now, (last ?? 0) + 1000);
        const file = signIndex(NEUROBOOK_DISTRIBUTION.marketSignature, {indexBytes: built.bytes, privateKeyPem: this.deps.privateKeyPem, generatedAtMs});
        const signature = new TextEncoder().encode(`${JSON.stringify(file)}\n`);
        db.transaction(() => {
            writeMeta(db, "last_generated_at", String(generatedAtMs));
            writeMeta(db, "public_key", this.deps.publicKey.text);
        })();
        mkdirSync(this.deps.directory, {recursive: true});
        replaceFile(this.signaturePath, signature);
        replaceFile(this.indexPath, built.bytes);
        this.current = snapshotOf(built.bytes, signature, generatedAtMs, built.downloads);
        this.trimmed = built.trimmed;
        this.error = null;
        writeMeta(db, "last_signed_ok_at", String(now));
        this.signedAt = now;
        // `others` 用读库之前取的：发布途中别的进程（应急命令行）提交的改动没进这一版，下一次要看得出来。
        // 本连接的改动数取现在的，免得上面自己写的时刻又触发一次重建。
        this.builtFrom = changeToken(db, others);
        if (built.trimmed !== null) {
            this.deps.log.warn("market.index_trimmed", "index trimmed to fit", {...built.trimmed});
        } else if (built.bytes.length >= MARKET_LIMITS.indexWarnBytes) {
            this.deps.log.warn("market.index_large", "index is close to the size limit", {bytes: built.bytes.length});
        }
    }

    /** 同一种失败只记第一次：定时任务每次都会再撞上它。 */
    private fail(error: PublishError, event: string, fields: Readonly<Record<string, unknown>>): void {
        if (this.error !== error) this.deps.log.error(event, "cannot publish the market index", fields);
        this.error = error;
    }
}

function snapshotOf(index: Uint8Array, signature: Uint8Array, generatedAtMs: number, downloads: ReadonlyMap<string, string>): Snapshot {
    const published = (bytes: Uint8Array): PublishedFile => ({bytes, etag: `"${sha256(bytes).slice(0, 32)}"`});
    return {index: published(index), signature: published(signature), indexSha256: sha256(index), generatedAtMs, downloads};
}

/** 别的连接每提交一次就变；本连接自己的提交不动它。 */
const dataVersion = (db: Database): number => db.query<{data_version: number}, []>(`PRAGMA data_version`).get()!.data_version;

/** 别的连接提交过（`others`）或本连接改过行（`total_changes`）就变。 */
function changeToken(db: Database, others: number): string {
    const changes = db.query<{changes: number}, []>(`SELECT total_changes() AS changes`).get()!.changes;
    return `${String(others)}:${String(changes)}`;
}

function replaceFile(path: string, bytes: Uint8Array): void {
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, path);
}
