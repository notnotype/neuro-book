/**
 * 作者触发的检查与改仓库地址（`site.market` 输出 3、5、9）。“立即检查”与“重新检查”合起来每个插件 5 分钟一次。
 */

import type {Database} from "bun:sqlite";

import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import type {Checker} from "./collect/checker";
import {dropPendingSource, queueAttempt, samePath} from "./collect/source";
import {MarketFailure} from "./errors";
import type {PluginRow} from "./plugin-views";
import {readPublisher} from "./publishers";
import {isRepository, requireOwnPlugin} from "./registration";

interface Manual {
    readonly db: Database;
    readonly checker: Checker;
    readonly userId: number;
    readonly now: number;
}

function checkable(manual: Manual, pluginId: string): PluginRow {
    const plugin = requireOwnPlugin(manual.db, manual.userId, pluginId);
    if (plugin.delisted === 1 || readPublisher(manual.db, plugin.publisher)?.state !== "active") {
        throw new MarketFailure("publisher_frozen", "the plugin is delisted or its publisher is frozen");
    }
    return plugin;
}

/** 记下这次手动触发；太频繁或账号排满时 `rate_limited`。 */
function takeTurn(manual: Manual, pluginId: string): void {
    const {db, checker, userId, now} = manual;
    const last = db.query<{at: number | null}, [string]>(`SELECT last_manual_at AS at FROM plugins WHERE id = ?`).get(pluginId)!.at;
    const waitMs = last === null ? 0 : last + MARKET_LIMITS.manualCheckIntervalMs - now;
    if (waitMs > 0) throw new MarketFailure("rate_limited", "checked too recently", {retryAfterSec: waitMs / 1000});
    if (!checker.hasRoom(userId, pluginId)) throw new MarketFailure("rate_limited", "too many checks are queued", {retryAfterSec: 60});
    db.query(`UPDATE plugins SET last_manual_at = ?, next_check_at = ? WHERE id = ?`).run(now, now, pluginId);
}

export function checkNow(manual: Manual, pluginId: string): void {
    const {db, checker, now} = manual;
    db.transaction(() => {
        checkable(manual, pluginId);
        takeTurn(manual, pluginId);
        // 放弃过的标签重新开始它的宽限期。
        db.query(`UPDATE check_attempts SET gave_up = 0, first_seen_at = ? WHERE plugin_id = ? AND gave_up = 1`).run(now, pluginId);
        db.query(`UPDATE check_attempts SET next_try_at = ? WHERE plugin_id = ?`).run(now, pluginId);
    })();
    checker.request(pluginId);
}

export function recheckVersion(manual: Manual, pluginId: string, version: string): void {
    const {db, checker, now} = manual;
    db.transaction(() => {
        checkable(manual, pluginId);
        const row = db.query<{tag: string; state: string}, [string, string]>(`SELECT tag, state FROM versions WHERE plugin_id = ? AND version = ?`).get(pluginId, version);
        if (row === null) throw new MarketFailure("not_found", "version not found");
        if (row.state !== "check_failed") throw new MarketFailure("not_recheckable", "only a failed check can be repeated");
        takeTurn(manual, pluginId);
        db.query(`DELETE FROM check_attempts WHERE plugin_id = ? AND tag = ?`).run(pluginId, row.tag);
        queueAttempt(db, pluginId, row.tag, version, now);
    })();
    checker.request(pluginId);
}

/** 只给验证过的登记：没验证过的删掉重新登记就行。改回钉住的地址等于撤销申请。 */
export function changeRepository(manual: Manual, pluginId: string, repository: string): void {
    const {db, checker, now} = manual;
    if (!isRepository(repository)) throw new MarketFailure("bad_request", "repository must be owner/repo");
    db.transaction(() => {
        const plugin = checkable(manual, pluginId);
        if (plugin.verified !== 1) throw new MarketFailure("forbidden", "delete the unverified registration and register again");
        db.query(`UPDATE plugins SET atom_etag = NULL, next_check_at = ? WHERE id = ?`).run(now, pluginId);
        if (plugin.repo_path !== null && samePath(repository, plugin.repo_path)) {
            db.query(`UPDATE plugins SET requested_repo = NULL, requested_at = NULL WHERE id = ?`).run(pluginId);
            dropPendingSource(db, pluginId, now);
            return;
        }
        db.query(`UPDATE plugins SET requested_repo = ?, requested_at = ?, source_pending_id = NULL, source_pending_path = NULL WHERE id = ?`).run(
            repository,
            now,
            pluginId,
        );
    })();
    checker.request(pluginId);
}
