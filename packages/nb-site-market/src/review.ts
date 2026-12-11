/**
 * 管理员批准与拒绝版本、来源（`site.market` 输出 3、7）。每个操作在一个事务里核对“管理员看到的还是现在的样子”、写改动与审计。
 */

import type {Database} from "bun:sqlite";

import {assertAdminTxFresh, type AuthenticatedUser} from "@notnotype/nb-site-bff";
import type {AdminQueueResponse, PluginSource} from "@notnotype/nb-site-market-contract";
import type {PendingReason} from "@notnotype/nb-site-market-contract/constants";

import {appendAudit, type Actor} from "./audit";
import {queueAttempt} from "./collect/source";
import {failBff, MarketFailure} from "./errors";
import {readPlugin, sourcePendingOf, versionView, type PluginRow, type VersionRow} from "./plugin-views";
import {readPublisher} from "./publishers";

export interface Review {
    readonly db: Database;
    readonly admin: AuthenticatedUser;
    readonly now: number;
}

const actor = (admin: AuthenticatedUser): Actor => ({kind: "admin", userId: admin.userId});

/** 事务开始时确认管理员刚复核过；插件在、没下架、发布者没冻结。 */
function reviewable(review: Review, pluginId: string): PluginRow {
    assertAdminTxFresh(review.db, review.admin, failBff);
    const plugin = readPlugin(review.db, pluginId);
    if (plugin === null) throw new MarketFailure("not_found", "plugin not found");
    if (plugin.delisted === 1 || readPublisher(review.db, plugin.publisher)?.state !== "active") {
        throw new MarketFailure("publisher_frozen", "the plugin is delisted or its publisher is frozen");
    }
    return plugin;
}

function pendingVersion(db: Database, pluginId: string, version: string): VersionRow {
    const row = db.query<VersionRow, [string, string]>(`SELECT * FROM versions WHERE plugin_id = ? AND version = ?`).get(pluginId, version);
    if (row === null) throw new MarketFailure("not_found", "version not found");
    if (row.state !== "pending") throw new MarketFailure("review_stale", `version ${version} is no longer pending`);
    return row;
}

function include(db: Database, pluginId: string, version: string, now: number): void {
    db.query(`UPDATE versions SET state = 'included', included_at = ?, pending_reasons = '[]' WHERE plugin_id = ? AND version = ?`).run(now, pluginId, version);
    db.query(`UPDATE plugins SET first_included_at = COALESCE(first_included_at, ?) WHERE id = ?`).run(now, pluginId);
}

/** 只收录清单里的版本；有一个不能批就一个都不批。 */
export function approveVersions(review: Review, pluginId: string, versions: readonly string[]): void {
    const {db, admin, now} = review;
    db.transaction(() => {
        reviewable(review, pluginId);
        for (const version of versions) {
            const reasons = JSON.parse(pendingVersion(db, pluginId, version).pending_reasons) as PendingReason[];
            if (reasons.includes("source")) throw new MarketFailure("review_stale", "approve the new source first");
            include(db, pluginId, version, now);
            db.query(`UPDATE versions SET decided_by = ?, decided_at = ? WHERE plugin_id = ? AND version = ?`).run(admin.userId, now, pluginId, version);
            appendAudit(db, {actor: actor(admin), action: "approve_version", object: `${pluginId}@${version}`, at: now});
        }
    })();
}

export function rejectVersion(review: Review, pluginId: string, version: string, reason: string): void {
    const {db, admin, now} = review;
    db.transaction(() => {
        reviewable(review, pluginId);
        pendingVersion(db, pluginId, version);
        db.query(`UPDATE versions SET state = 'refused', decision_reason = ?, decided_by = ?, decided_at = ? WHERE plugin_id = ? AND version = ?`).run(
            reason,
            admin.userId,
            now,
            pluginId,
            version,
        );
        appendAudit(db, {actor: actor(admin), action: "reject_version", object: `${pluginId}@${version}`, reason, at: now});
    })();
}

/** 返回有没有版本因此收录。 */
export function approveSource(review: Review, pluginId: string, expected: PluginSource): boolean {
    const {db, admin, now} = review;
    return db.transaction((): boolean => {
        const plugin = reviewable(review, pluginId);
        if (plugin.source_pending_id !== expected.repoId || plugin.source_pending_path !== expected.path) {
            throw new MarketFailure("review_stale", "the source changed again");
        }
        const taken = db.query<{id: string}, [number, string]>(`SELECT id FROM plugins WHERE verified = 1 AND repo_id = ? AND id <> ?`).get(expected.repoId, pluginId);
        if (taken !== null) throw new MarketFailure("already_registered", "that repository belongs to another registration");
        db.query(
            `UPDATE plugins SET repo_id = ?, repo_path = ?, repo_input = ?, repo_key = ?, source_pending_id = NULL, source_pending_path = NULL,
             requested_repo = NULL, requested_at = NULL, atom_etag = NULL, next_check_at = ? WHERE id = ?`,
        ).run(expected.repoId, expected.path, expected.path, expected.path.toLowerCase(), now, pluginId);
        appendAudit(db, {actor: actor(admin), action: "approve_source", object: pluginId, reason: expected.path, at: now});

        let included = false;
        const waiting = db.query<VersionRow, [string]>(`SELECT * FROM versions WHERE plugin_id = ? AND state = 'pending'`).all(pluginId);
        for (const row of waiting) {
            const reasons = JSON.parse(row.pending_reasons) as PendingReason[];
            if (!reasons.includes("source")) continue;
            if (row.checked_repo_id !== expected.repoId || row.checked_repo_path?.toLowerCase() !== expected.path.toLowerCase()) {
                // 从更早的另一个来源查的：按新来源重查。
                db.query(`DELETE FROM versions WHERE plugin_id = ? AND version = ?`).run(pluginId, row.version);
                queueAttempt(db, pluginId, row.tag, row.version, now);
                continue;
            }
            const left = reasons.filter((reason) => reason !== "source");
            if (left.length === 0) {
                include(db, pluginId, row.version, now);
                included = true;
            } else {
                db.query(`UPDATE versions SET pending_reasons = ? WHERE plugin_id = ? AND version = ?`).run(JSON.stringify(left), pluginId, row.version);
            }
        }
        return included;
    })();
}

/** 拒绝只记下理由：插件仍挂着来源待批准，作者改仓库地址或申诉。 */
export function rejectSource(review: Review, pluginId: string, reason: string): void {
    const {db, admin, now} = review;
    db.transaction(() => {
        const plugin = reviewable(review, pluginId);
        if (plugin.source_pending_id === null) throw new MarketFailure("review_stale", "no source is waiting");
        appendAudit(db, {actor: actor(admin), action: "reject_source", object: pluginId, reason, at: now});
    })();
}

export function reviewQueue(db: Database): AdminQueueResponse {
    interface Owner {
        readonly publisher: string;
        readonly owner_user_id: number;
        readonly username: string | null;
    }
    const from = `FROM plugins p JOIN publishers q ON q.name = p.publisher LEFT JOIN accounts a ON a.user_id = q.owner_user_id`;
    const open = `p.delisted = 0 AND q.state = 'active'`;
    const item = (pluginId: string, row: Owner, repository: string) => {
        const repositoryOwner = repository.split("/")[0]!;
        return {
            pluginId,
            publisher: row.publisher,
            repository,
            repositoryOwner,
            ownerMismatch: repositoryOwner.toLowerCase() !== row.publisher,
            author: {userId: row.owner_user_id, username: row.username ?? ""},
        };
    };
    const versions = db
        .query<VersionRow & Owner, []>(
            `SELECT v.*, p.publisher, q.owner_user_id, a.username ${from} JOIN versions v ON v.plugin_id = p.id
             WHERE v.state = 'pending' AND ${open} ORDER BY p.id, v.version`,
        )
        .all();
    const sources = db
        .query<PluginRow & Owner, []>(
            `SELECT p.*, q.owner_user_id, a.username ${from}
             WHERE p.source_pending_id IS NOT NULL AND p.repo_id IS NOT NULL AND ${open} ORDER BY p.id`,
        )
        .all();
    return {
        versions: versions.map((row) => ({...item(row.plugin_id, row, row.checked_repo_path ?? ""), version: versionView(row)})),
        sources: sources.map((row) => ({
            ...item(row.id, row, row.source_pending_path!),
            current: {repoId: row.repo_id!, path: row.repo_path!},
            proposed: sourcePendingOf(row)!,
        })),
    };
}
