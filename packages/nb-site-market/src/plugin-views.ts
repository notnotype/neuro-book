/** 插件与版本给作者、管理员看的形状。 */

import type {Database} from "bun:sqlite";

import {compareVersions} from "@notnotype/nb-plugin-format/package";
import type {CheckFailure, PluginDetail, PluginSummary, PluginVersion, SourcePending} from "@notnotype/nb-site-market-contract";
import {MARKET_LIMITS, VERSION_STATES} from "@notnotype/nb-site-market-contract/constants";
import type {PendingReason, TransientReason, VersionState} from "@notnotype/nb-site-market-contract/constants";

/** `check_attempts.last_reason` 里表示“这个标签下还没有包说明”的值：作者页把它们单独列出。 */
export const NO_PACKAGE_INFO = "no-package-info";

export interface PluginRow {
    readonly id: string;
    readonly publisher: string;
    readonly repo_input: string;
    readonly verified: number;
    readonly repo_id: number | null;
    readonly repo_path: string | null;
    readonly source_pending_id: number | null;
    readonly source_pending_path: string | null;
    readonly requested_repo: string | null;
    readonly delisted: number;
    readonly last_check_at: number | null;
    /** 上次“立即检查”或“重新检查”的时刻；两种手动检查共用一个冷却（`manual-check.ts`）。 */
    readonly last_manual_at: number | null;
    readonly transient_reason: TransientReason | null;
    readonly check_error_json: string | null;
}

export interface VersionRow {
    readonly plugin_id: string;
    readonly version: string;
    readonly tag: string;
    readonly state: VersionState;
    readonly sha256: string | null;
    readonly size: number | null;
    readonly checked_repo_id: number | null;
    readonly checked_repo_path: string | null;
    readonly failure_json: string | null;
    readonly pending_reasons: string;
    readonly findings_json: string;
    readonly decision_reason: string | null;
    readonly withdrawn_reason: string | null;
    readonly included_at: number | null;
    readonly hosted_problem: string | null;
}

const isoOrNull = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

export const readPlugin = (db: Database, id: string): PluginRow | null => db.query<PluginRow, [string]>(`SELECT * FROM plugins WHERE id = ?`).get(id);

export function sourcePendingOf(row: PluginRow): SourcePending | null {
    if (row.source_pending_id === null || row.source_pending_path === null) return null;
    return {repoId: row.source_pending_id, path: row.source_pending_path, requested: row.requested_repo !== null};
}

export type VersionCounts = PluginSummary["versionCounts"];

const emptyCounts = (): Record<VersionState, number> => Object.fromEntries(VERSION_STATES.map((state) => [state, 0])) as Record<VersionState, number>;

/** 一个作者名下每个插件各状态的版本数；没有版本的插件不在表里，调用方按 `emptyCounts` 补 0。 */
export function versionCountsOf(db: Database, where: {readonly ownerUserId: number} | {readonly pluginId: string}): ReadonlyMap<string, VersionCounts> {
    const rows = "ownerUserId" in where
        ? db
            .query<{plugin_id: string; state: VersionState; n: number}, [number]>(
                `SELECT v.plugin_id, v.state, COUNT(*) AS n FROM versions v JOIN plugins p ON p.id = v.plugin_id JOIN publishers q ON q.name = p.publisher WHERE q.owner_user_id = ? GROUP BY v.plugin_id, v.state`,
            )
            .all(where.ownerUserId)
        : db.query<{plugin_id: string; state: VersionState; n: number}, [string]>(`SELECT plugin_id, state, COUNT(*) AS n FROM versions WHERE plugin_id = ? GROUP BY plugin_id, state`).all(where.pluginId);
    const counts = new Map<string, Record<VersionState, number>>();
    for (const row of rows) {
        const entry = counts.get(row.plugin_id) ?? emptyCounts();
        entry[row.state] = row.n;
        counts.set(row.plugin_id, entry);
    }
    return counts;
}

export const countsFor = (counts: ReadonlyMap<string, VersionCounts>, pluginId: string): VersionCounts => counts.get(pluginId) ?? emptyCounts();

/** 下次能手动检查的时刻：冷却还没到时给到点的时刻，到了给 null（与 `manual-check.ts` 的 `takeTurn` 用同一个常量）。 */
function nextManualCheckAt(row: PluginRow, now: number): string | null {
    if (row.last_manual_at === null) return null;
    const at = row.last_manual_at + MARKET_LIMITS.manualCheckIntervalMs;
    return at > now ? new Date(at).toISOString() : null;
}

export function pluginSummary(row: PluginRow, checking: boolean, counts: VersionCounts, now: number): PluginSummary {
    return {
        id: row.id,
        publisher: row.publisher,
        repository: row.repo_path ?? row.repo_input,
        verified: row.verified === 1,
        delisted: row.delisted === 1,
        checking,
        lastCheckAt: isoOrNull(row.last_check_at),
        transientReason: row.transient_reason,
        checkError: row.check_error_json === null ? null : (JSON.parse(row.check_error_json) as CheckFailure),
        sourcePending: sourcePendingOf(row),
        versionCounts: counts,
        nextManualCheckAt: nextManualCheckAt(row, now),
    };
}

export function versionView(row: VersionRow): PluginVersion {
    return {
        version: row.version,
        tag: row.tag,
        state: row.state,
        failure: row.failure_json === null ? null : (JSON.parse(row.failure_json) as CheckFailure),
        pendingReasons: JSON.parse(row.pending_reasons) as PendingReason[],
        findings: JSON.parse(row.findings_json) as PluginVersion["findings"],
        checkedSource: row.checked_repo_id === null || row.checked_repo_path === null ? null : {repoId: row.checked_repo_id, path: row.checked_repo_path},
        sha256: row.sha256,
        size: row.size,
        decisionReason: row.decision_reason,
        withdrawnReason: row.withdrawn_reason,
        includedAt: isoOrNull(row.included_at),
        hostedProblem: row.hosted_problem,
    };
}

export function pluginDetail(db: Database, row: PluginRow, checking: boolean, now: number): PluginDetail {
    const versions = db.query<VersionRow, [string]>(`SELECT * FROM versions WHERE plugin_id = ?`).all(row.id);
    const waiting = db
        .query<{tag: string; gave_up: number}, [string, string]>(
            `SELECT tag, gave_up FROM check_attempts WHERE plugin_id = ? AND last_reason = ? ORDER BY first_seen_at DESC, tag`,
        )
        .all(row.id, NO_PACKAGE_INFO);
    return {
        ...pluginSummary(row, checking, countsFor(versionCountsOf(db, {pluginId: row.id}), row.id), now),
        source: row.repo_id === null || row.repo_path === null ? null : {repoId: row.repo_id, path: row.repo_path},
        requestedRepository: row.requested_repo,
        versions: versions.sort((left, right) => compareVersions(right.version, left.version)).map(versionView),
        waitingTags: waiting.map((attempt) => ({tag: attempt.tag, gaveUp: attempt.gave_up === 1})),
    };
}
