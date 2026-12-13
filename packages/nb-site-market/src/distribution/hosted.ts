/**
 * `hosted` 模式的副本（`site.market` 输出 17）：给还没有副本的已收录版本逐个下载一份，按 sha256 存放。下载到的与收录时的
 * 不一样（作者换过附件）时记在版本上、继续用外链。这里只下载和核对哈希，不解包。
 */

import type {Database} from "bun:sqlite";
import {randomUUID} from "node:crypto";
import {existsSync, mkdirSync, renameSync, statfsSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import {classifyDownload} from "../collect/classify";
import {createMarketFetch} from "../collect/egress";
import type {MarketLog} from "../log";

/** 数据盘剩得比这少时不再存新的副本：同一块盘上还有各模块的库与备份。 */
const FREE_SPACE_MIN_BYTES = 1024 * 1024 * 1024;

export interface HostedStoreDeps {
    readonly db: Database;
    readonly log: MarketLog;
    /** 副本目录 `blobs/market`。 */
    readonly directory: string;
    readonly tmpDir: string;
    readonly testGithub: string | null;
    readonly signal: AbortSignal;
    readonly clock: {now(): number};
    readonly inSlot: <T>(work: () => Promise<T>) => Promise<T>;
    /** 存下了一份：下载地址要换。 */
    readonly publish: () => void;
    readonly freeBytes?: () => number;
}

interface Missing {
    readonly plugin_id: string;
    readonly version: string;
    readonly asset_url: string;
    readonly sha256: string;
}

export class HostedStore {
    private running: Promise<void> | null = null;

    constructor(private readonly deps: HostedStoreDeps) {}

    /** 把缺的副本补齐；正在补时返回同一次。暂时失败的这一次跳过，下一次再试。 */
    fill(): Promise<void> {
        this.running ??= this.run().finally(() => {
            this.running = null;
        });
        return this.running;
    }

    /** 等在途的一次收尾。 */
    async idle(): Promise<void> {
        await this.running?.catch(() => undefined);
    }

    private async run(): Promise<void> {
        const {db, signal, directory} = this.deps;
        mkdirSync(directory, {recursive: true});
        const skipped = new Set<string>();
        while (!signal.aborted) {
            // 一次运行里收录的新版本也会在这里取到。
            const next = db
                .query<Missing, []>(
                    `SELECT v.plugin_id, v.version, v.asset_url, v.sha256 FROM versions v JOIN plugins p ON p.id = v.plugin_id
                     WHERE v.state = 'included' AND p.delisted = 0 AND v.hosted_sha256 IS NULL AND v.hosted_problem IS NULL
                     ORDER BY v.included_at, v.plugin_id, v.version`,
                )
                .all()
                .find((row) => !skipped.has(`${row.plugin_id}@${row.version}`));
            if (next === undefined) return;
            const free = this.deps.freeBytes?.() ?? freeSpace(directory);
            if (free < FREE_SPACE_MIN_BYTES) {
                this.deps.log.warn("market.hosted_low_disk", "not storing package copies: little free space", {freeBytes: free});
                return;
            }
            skipped.add(`${next.plugin_id}@${next.version}`);
            await this.deps.inSlot(() => this.store(next));
        }
    }

    private async store(row: Missing): Promise<void> {
        const {db, directory, tmpDir, signal} = this.deps;
        const record = (column: "hosted_sha256" | "hosted_problem", value: string): void => {
            // 记问题时一并记时刻（输出 36 的“副本有问题的版本”列表按它排）。
            const at = column === "hosted_problem" ? ", hosted_problem_at = ?" : "";
            db.query(`UPDATE versions SET ${column} = ?${at} WHERE plugin_id = ? AND version = ?`).run(value, ...(column === "hosted_problem" ? [this.deps.clock.now()] : []), row.plugin_id, row.version);
        };
        const target = join(directory, row.sha256);
        if (!existsSync(target)) {
            const egress = createMarketFetch(this.deps.testGithub);
            const result = await download(row.asset_url, {
                fetch: egress.fetch,
                mirrors: [],
                limit: MARKET_LIMITS.packageMaxBytes,
                sha256: row.sha256,
                trust: "remote",
                timeoutMs: DOWNLOAD_LIMITS.packageTimeoutMs,
                signal,
            });
            if (signal.aborted) return;
            if (!result.ok) {
                const outcome = classifyDownload(result, egress.blockedHost());
                if (outcome.kind === "failed") record("hosted_problem", outcome.code);
                return;
            }
            mkdirSync(tmpDir, {recursive: true});
            const temporary = join(tmpDir, randomUUID());
            writeFileSync(temporary, result.bytes);
            renameSync(temporary, target);
        }
        record("hosted_sha256", row.sha256);
        this.deps.publish();
    }
}

function freeSpace(directory: string): number {
    const stats = statfsSync(directory);
    return stats.bavail * stats.bsize;
}
