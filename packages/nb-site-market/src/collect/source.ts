/**
 * 来源（`site.market` 输出 3）：数字仓库 id 与规范路径。钉住之后每次读发布列表都比对；变了的挂成待批准，管理员批准之前不收录。
 */

import type {Database} from "bun:sqlite";

import {readPlugin, type PluginRow} from "../plugin-views";

export interface SeenSource {
    /** 读发布列表时最后一跳的 `owner/repo`。 */
    readonly path: string;
    /** 取自发布列表的条目；列表是空的时没有。 */
    readonly repoId: number | null;
}

export const samePath = (left: string, right: string): boolean => left.toLowerCase() === right.toLowerCase();

/** 这次读到的来源与钉住的不一样。没钉住过的不算。 */
export function differsFromPinned(plugin: PluginRow, seen: SeenSource): boolean {
    if (plugin.repo_id === null || plugin.repo_path === null) return false;
    return !samePath(seen.path, plugin.repo_path) || (seen.repoId !== null && seen.repoId !== plugin.repo_id);
}

/** 事务里调用。 */
export function reconcileSource(db: Database, pluginId: string, seen: SeenSource, nowMs: number): void {
    const plugin = readPlugin(db, pluginId);
    if (plugin === null) return;
    const propose = (): void => {
        if (seen.repoId === null) return;
        db.query(`UPDATE plugins SET source_pending_id = ?, source_pending_path = ? WHERE id = ?`).run(seen.repoId, seen.path, pluginId);
    };
    // 作者改了仓库地址：读的是新地址，一直挂着等批准，不因为和钉住的比对而撤掉。
    if (plugin.requested_repo !== null) {
        propose();
        return;
    }
    if (plugin.repo_id === null) {
        if (seen.repoId !== null) db.query(`UPDATE plugins SET repo_id = ?, repo_path = ? WHERE id = ?`).run(seen.repoId, seen.path, pluginId);
        return;
    }
    if (differsFromPinned(plugin, seen)) {
        propose();
        return;
    }
    // 大小写可能换了写法。
    db.query(`UPDATE plugins SET repo_path = ? WHERE id = ?`).run(seen.path, pluginId);
    if (plugin.source_pending_id !== null) dropPendingSource(db, pluginId, nowMs);
}

/** 来源又回到钉住的值：撤掉待批准项，分歧期间检查出的待批准版本删掉重查。事务里调用。 */
export function dropPendingSource(db: Database, pluginId: string, nowMs: number): void {
    db.query(`UPDATE plugins SET source_pending_id = NULL, source_pending_path = NULL WHERE id = ?`).run(pluginId);
    const stale = db
        .query<{version: string; tag: string}, [string]>(
            `SELECT version, tag FROM versions WHERE plugin_id = ? AND state = 'pending'
             AND EXISTS (SELECT 1 FROM json_each(pending_reasons) WHERE value = 'source')`,
        )
        .all(pluginId);
    for (const {version, tag} of stale) {
        db.query(`DELETE FROM versions WHERE plugin_id = ? AND version = ?`).run(pluginId, version);
        queueAttempt(db, pluginId, tag, version, nowMs);
    }
}

/** 记下“这个标签要查”。已经记着的保持原样（次数与首次发现时刻）。 */
export function queueAttempt(db: Database, pluginId: string, tag: string, version: string, nowMs: number): void {
    db.query(`INSERT OR IGNORE INTO check_attempts (plugin_id, tag, version, first_seen_at, next_try_at) VALUES (?, ?, ?, ?, ?)`).run(
        pluginId,
        tag,
        version,
        nowMs,
        nowMs,
    );
}
