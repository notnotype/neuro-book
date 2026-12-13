/**
 * 从备份恢复后的对齐（`site.market` 输出 20）：拿恢复前对外发的那份签名索引和库对照。总是做的两件只增不减（补封禁、补查版本）；
 * 退回与下架只在 `apply` 时做。全部在一个事务里。
 */

import type {Database} from "bun:sqlite";
import {createHash} from "node:crypto";
import {readFileSync, statSync} from "node:fs";

import {SIGNATURE_SUFFIX} from "@notnotype/nb-plugin-format/format";
import {MARKET_INDEX_MAX_BYTES, readMarketplace, type MarketIndex} from "@notnotype/nb-plugin-format/marketplace";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {compareVersions} from "@notnotype/nb-plugin-format/package";
import {parsePublicKey, parseSignatureFile, signatureTime, verifySignature} from "@notnotype/nb-plugin-format/signature";

import {appendAudit} from "./audit";
import {queueAttempt} from "./collect/source";
import {MarketFailure} from "./errors";
import {delistPlugin} from "./moderation";
import {readMeta, writeMeta} from "./meta";

const SIGNATURE_MAX_BYTES = 4096;

export interface RestoreReport {
    readonly bansAdded: number;
    readonly bansKnown: number;
    readonly versionsQueued: number;
    /** 库里收录而索引里没有的版本。 */
    readonly missingVersions: readonly string[];
    /** 库里有收录版本而整个插件不在索引里。索引放不下而略去过插件时分不清，只列不动。 */
    readonly missingPlugins: readonly string[];
    /** 索引里有、库里没登记的插件（备份之后才登记的）：只列出，要作者重新登记。 */
    readonly unknownPlugins: readonly string[];
    /** 索引里有、库里没收录或插件已下架的版本：只列出；不处理的话重新发布后它们从索引里消失。 */
    readonly heldVersions: readonly string[];
    /** 库里生效而索引里没有的封禁：只列出。 */
    readonly extraBans: readonly string[];
    readonly applied: boolean;
}

interface SignedIndex {
    readonly index: MarketIndex;
    readonly generatedAtMs: number;
    /** 因为放不下而只列了部分版本的插件。 */
    readonly trimmed: ReadonlySet<string>;
    readonly pluginsOmitted: boolean;
}

function bounded(path: string, limit: number): Uint8Array {
    let size: number;
    try {
        size = statSync(path).size;
    } catch {
        throw new MarketFailure("bad_request", `cannot read ${path}`);
    }
    if (size > limit) throw new MarketFailure("bad_request", `${path} is larger than ${String(limit)} bytes`);
    return readFileSync(path);
}

/** 只认本站签的、不比库旧的那一份。 */
function readSigned(db: Database, path: string, baseUrl: string): SignedIndex {
    const bytes = bounded(path, MARKET_INDEX_MAX_BYTES);
    const format = NEUROBOOK_DISTRIBUTION.marketSignature;
    const signature = parseSignatureFile(format, bounded(`${path}${SIGNATURE_SUFFIX}`, SIGNATURE_MAX_BYTES));
    if (!signature.ok) throw new MarketFailure("bad_request", `signature file is invalid: ${signature.detail}`);
    const publicKey = parsePublicKey(readMeta(db, "public_key") ?? "");
    if (publicKey === null) throw new MarketFailure("bad_request", "the database has no public key yet; start the service once");
    if (!verifySignature(format, signature.file, publicKey) || signature.file.indexSha256 !== createHash("sha256").update(bytes).digest("hex")) {
        throw new MarketFailure("bad_request", "the signature does not match this site and this file");
    }
    const generatedAtMs = signatureTime(signature.file.generatedAt)!;
    if (generatedAtMs < Number(readMeta(db, "last_generated_at") ?? 0)) throw new MarketFailure("bad_request", "this index is older than what the database already published");

    let value: {readonly plugins?: readonly {readonly id: string; readonly olderVersionsOmitted?: unknown}[]; readonly pluginsOmitted?: unknown};
    try {
        value = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)) as typeof value;
    } catch {
        throw new MarketFailure("bad_request", "the index is not valid JSON");
    }
    const read = readMarketplace(NEUROBOOK_DISTRIBUTION, value, {baseUrl});
    if (!read.ok) throw new MarketFailure("bad_request", read.detail);
    if (read.problems.length > 0) throw new MarketFailure("bad_request", `the index has problems: ${read.problems[0]!}`);
    // 这两个标记读索引的公共代码不保留。
    const trimmed = new Set((value.plugins ?? []).filter((plugin) => plugin.olderVersionsOmitted === true).map((plugin) => plugin.id));
    return {index: read.index, generatedAtMs, trimmed, pluginsOmitted: value.pluginsOmitted !== undefined};
}

/** 版本项下载地址里的发布标签；认不出（例如副本地址）时为 null，由下一次读发布列表发现。 */
function tagOf(url: string): string | null {
    const match = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/([^/]+)\//u.exec(url);
    return match === null ? null : decodeURIComponent(match[1]!);
}

export function restoreFromIndex(db: Database, input: {readonly path: string; readonly baseUrl: string; readonly apply: boolean; readonly now: number}): RestoreReport {
    const {path, baseUrl, apply, now} = input;
    return db.transaction((): RestoreReport => {
        const signed = readSigned(db, path, baseUrl);
        const record = (object: string, reason: string): void => appendAudit(db, {actor: {kind: "cli"}, action: "import_bans", object, reason, at: now});

        let bansAdded = 0;
        let bansKnown = 0;
        for (const ban of signed.index.blocked) {
            if (db.query(`SELECT 1 FROM bans WHERE plugin_id = ? AND versions = ? AND revoked_at IS NULL`).get(ban.id, ban.versions) !== null) {
                bansKnown += 1;
                continue;
            }
            const at = Date.parse(ban.at);
            db.query(`INSERT INTO bans (plugin_id, versions, reason, note, at, created_by_kind) VALUES (?, ?, ?, '从索引补回', ?, 'cli')`).run(
                ban.id,
                ban.versions,
                ban.reason,
                Number.isNaN(at) ? now : at,
            );
            record(`${ban.id} ${ban.versions}`, "从索引补回封禁");
            bansAdded += 1;
        }

        const listed = new Map(signed.index.plugins.map((plugin) => [plugin.id, plugin]));
        let versionsQueued = 0;
        const unknownPlugins: string[] = [];
        const heldVersions: string[] = [];
        for (const entry of listed.values()) {
            const plugin = db.query<{delisted: number}, [string]>(`SELECT delisted FROM plugins WHERE id = ?`).get(entry.id);
            if (plugin === null) {
                unknownPlugins.push(entry.id);
                continue;
            }
            for (const version of entry.versions) {
                const row = db.query<{state: string}, [string, string]>(`SELECT state FROM versions WHERE plugin_id = ? AND version = ?`).get(entry.id, version.version);
                if (row !== null) {
                    if (row.state !== "included" || plugin.delisted === 1) heldVersions.push(`${entry.id}@${version.version}`);
                    continue;
                }
                db.query(`UPDATE plugins SET atom_etag = NULL, next_check_at = ? WHERE id = ?`).run(now, entry.id);
                const tag = tagOf(version.url);
                if (tag === null) continue;
                queueAttempt(db, entry.id, tag, version.version, now);
                versionsQueued += 1;
            }
        }

        const included = db
            .query<{plugin_id: string; version: string}, []>(
                `SELECT v.plugin_id, v.version FROM versions v JOIN plugins p ON p.id = v.plugin_id
                 WHERE v.state = 'included' AND p.delisted = 0 ORDER BY v.plugin_id, v.version`,
            )
            .all();
        const missingVersions: {plugin_id: string; version: string}[] = [];
        const missingPlugins = new Set<string>();
        for (const row of included) {
            const entry = listed.get(row.plugin_id);
            if (entry === undefined) {
                missingPlugins.add(row.plugin_id);
                continue;
            }
            if (entry.versions.some((version) => version.version === row.version)) continue;
            // 裁掉的是比列出的都老的那些。
            if (signed.trimmed.has(row.plugin_id) && entry.versions.every((version) => compareVersions(row.version, version.version) < 0)) continue;
            missingVersions.push(row);
        }
        const published = new Set(signed.index.blocked.map((ban) => `${ban.id} ${ban.versions}`));
        const extraBans = db
            .query<{plugin_id: string; versions: string}, []>(`SELECT plugin_id, versions FROM bans WHERE revoked_at IS NULL ORDER BY id`)
            .all()
            .map((ban) => `${ban.plugin_id} ${ban.versions}`)
            .filter((key) => !published.has(key));

        if (apply) {
            for (const row of missingVersions) {
                db.query(`UPDATE versions SET state = 'pending', pending_reasons = '["restore"]', included_at = NULL WHERE plugin_id = ? AND version = ?`).run(row.plugin_id, row.version);
                record(`${row.plugin_id}@${row.version}`, "索引里没有，退回待批准");
            }
            if (!signed.pluginsOmitted) {
                for (const id of missingPlugins) {
                    delistPlugin(db, id, {kind: "cli", userId: null, reason: "索引里没有，下架", at: now});
                    record(id, "索引里没有，下架");
                }
            }
            writeMeta(db, "last_generated_at", String(signed.generatedAtMs));
        }
        return {
            bansAdded,
            bansKnown,
            versionsQueued,
            missingVersions: missingVersions.map((row) => `${row.plugin_id}@${row.version}`),
            unknownPlugins,
            heldVersions,
            missingPlugins: [...missingPlugins],
            extraBans,
            applied: apply,
        };
    }).immediate();
}
