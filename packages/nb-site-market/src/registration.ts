/**
 * 登记插件（`site.market` 输出 2）。登记先是“未验证”，验证（检查时包说明的 id 对上）与独占仓库在收录流水线里。
 */

import type {Database} from "bun:sqlite";

import {isIdSegment} from "@notnotype/nb-plugin-format/neurobook";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import {MarketFailure} from "./errors";
import {readPlugin, type PluginRow} from "./plugin-views";
import {readPublisher} from "./publishers";

/** GitHub 的 `owner/repo`。仓库名不收 `.`、`..` 与 `.git` 结尾：它们拼进地址后指向别的东西。 */
export function isRepository(value: string): boolean {
    const match = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/([A-Za-z0-9._-]{1,100})$/u.exec(value);
    const name = match?.[1];
    return name !== undefined && name !== "." && name !== ".." && !name.toLowerCase().endsWith(".git");
}

export function registerPlugin(db: Database, userId: number, input: {readonly id: string; readonly repository: string}, nowMs: number): PluginRow {
    const segments = input.id.split(".");
    if (segments.length !== 2 || !segments.every(isIdSegment)) throw new MarketFailure("bad_request", "invalid plugin id");
    if (!isRepository(input.repository)) throw new MarketFailure("bad_request", "repository must be owner/repo");
    const key = input.repository.toLowerCase();
    db.transaction(() => {
        const publisher = readPublisher(db, segments[0]!);
        if (publisher === null || publisher.owner_user_id !== userId) throw new MarketFailure("forbidden", "not your publisher name");
        if (publisher.state === "frozen") throw new MarketFailure("publisher_frozen", "publisher is frozen");
        if (readPlugin(db, input.id) !== null) throw new MarketFailure("already_registered", "this id is already registered");
        const count = db
            .query<{count: number}, [number]>(`SELECT COUNT(*) AS count FROM plugins p JOIN publishers q ON q.name = p.publisher WHERE q.owner_user_id = ?`)
            .get(userId)!.count;
        if (count >= MARKET_LIMITS.pluginsPerAccount) throw new MarketFailure("plugin_limit", "too many plugins");
        // 这里只能按路径认：同一个仓库改过名的，要到检查时按数字 id 发现。
        const taken = db
            .query<{id: string}, [string]>(`SELECT id FROM plugins WHERE verified = 1 AND lower(COALESCE(repo_path, repo_input)) = ?`)
            .get(key);
        if (taken !== null) throw new MarketFailure("already_registered", "this repository belongs to another registration");
        db.query(`INSERT INTO plugins (id, publisher, repo_input, repo_key, next_check_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
            input.id,
            publisher.name,
            input.repository,
            key,
            nowMs,
            nowMs,
        );
    })();
    return readPlugin(db, input.id)!;
}

/** 插件存在且发布者归这个账号。 */
export function requireOwnPlugin(db: Database, userId: number, id: string): PluginRow {
    const plugin = readPlugin(db, id);
    if (plugin === null) throw new MarketFailure("not_found", "plugin not found");
    if (readPublisher(db, plugin.publisher)?.owner_user_id !== userId) throw new MarketFailure("forbidden", "not your plugin");
    return plugin;
}

/** 只删没验证过的登记：验证过的 id 与版本号用过了就不再放出来。 */
export function deleteUnverifiedPlugin(db: Database, userId: number, id: string): void {
    db.transaction(() => {
        if (requireOwnPlugin(db, userId, id).verified === 1) throw new MarketFailure("forbidden", "a verified registration cannot be deleted");
        db.query(`DELETE FROM plugins WHERE id = ?`).run(id);
    })();
}
