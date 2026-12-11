/**
 * 外链可达（`site.market` 输出 10）：每天对已收录版本的下载地址发一次 HEAD，隔了一天还是 404 的撤下。不重新下载。
 */

import type {Database} from "bun:sqlite";

import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";

import {appendAudit} from "../audit";
import {createMarketFetch} from "../collect/egress";
import type {MarketLog} from "../log";
import {withdrawVersion} from "../moderation";

const CHECK_EVERY_MS = 24 * 3_600_000;
/** 两次 404 至少隔这么久才撤：比一天短，免得定时任务的先后让第二次总差一点。 */
const SECOND_STRIKE_MS = 20 * 3_600_000;
const PER_RUN = 50;
const DEAD_LINK_REASON = "下载地址已失效";

export interface LinkCheck {
    readonly db: Database;
    readonly clock: {now(): number};
    readonly log: MarketLog;
    readonly testGithub: string | null;
    readonly signal: AbortSignal;
}

/** 返回撤下了几个版本。 */
export async function checkLinks(check: LinkCheck): Promise<number> {
    const {db, clock, log, signal} = check;
    const due = db
        .query<{plugin_id: string; version: string; asset_url: string; head_404_since: number | null}, [number, number]>(
            `SELECT v.plugin_id, v.version, v.asset_url, v.head_404_since FROM versions v JOIN plugins p ON p.id = v.plugin_id
             WHERE v.state = 'included' AND p.delisted = 0 AND (v.last_head_at IS NULL OR v.last_head_at <= ?)
             ORDER BY v.last_head_at, v.plugin_id, v.version LIMIT ?`,
        )
        .all(clock.now() - CHECK_EVERY_MS, PER_RUN);
    let withdrawn = 0;
    for (const row of due) {
        const egress = createMarketFetch(check.testGithub);
        const result = await download(row.asset_url, {
            fetch: egress.fetch,
            mirrors: [],
            limit: DOWNLOAD_LIMITS.queryBytes,
            trust: "remote",
            method: "HEAD",
            timeoutMs: DOWNLOAD_LIMITS.queryTimeoutMs,
            signal,
        });
        if (signal.aborted) break;
        const now = clock.now();
        const seen = (since: number | null): void => {
            db.query(`UPDATE versions SET last_head_at = ?, head_404_since = ? WHERE plugin_id = ? AND version = ?`).run(now, since, row.plugin_id, row.version);
        };
        if (result.ok) seen(null);
        else if (egress.blockedHost() !== null || result.code !== "source-not-found") {
            if (egress.blockedHost() !== null) {
                log.warn("market.head_host_not_allowed", "download address redirects to a host the market does not visit", {plugin: row.plugin_id, version: row.version, host: egress.blockedHost()});
            }
            // 问不到也算问过：不然一直问不到的版本永远排在队首，别的版本轮不上。
            seen(row.head_404_since);
        } else if (row.head_404_since === null || now - row.head_404_since < SECOND_STRIKE_MS) seen(row.head_404_since ?? now);
        else {
            db.transaction(() => {
                const current = db.query<{state: string}, [string, string]>(`SELECT state FROM versions WHERE plugin_id = ? AND version = ?`).get(row.plugin_id, row.version);
                if (current?.state !== "included") return;
                withdrawVersion(db, row.plugin_id, row.version, null, DEAD_LINK_REASON);
                appendAudit(db, {actor: {kind: "system"}, action: "withdraw_version", object: `${row.plugin_id}@${row.version}`, reason: DEAD_LINK_REASON, at: now});
                withdrawn += 1;
            })();
        }
    }
    return withdrawn;
}
