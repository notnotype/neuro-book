/**
 * 把一个版本的检查结果写进库（`site.market` 输出 6 到 9）。检查是在事务外花几分钟做的，所以写之前在同一事务里重读插件、
 * 发布者与版本行：这期间插件可能被下架、发布者被冻结、版本已经有了结论。
 */

import type {Database} from "bun:sqlite";

import type {CheckFailureCode, PendingReason} from "@notnotype/nb-site-market-contract/constants";

import type {MarketLog} from "../log";
import {NO_PACKAGE_INFO, readPlugin, type PluginRow} from "../plugin-views";
import {readPublisher} from "../publishers";
import {differsFromPinned, type SeenSource} from "./source";

/** 子进程崩溃这么多次后记检查不通过。 */
const MAX_CRASHES = 3;
/** 标签下一直没有包说明时，过了这么久就不再自己试。 */
const NO_INFO_GRACE_MS = 24 * 3_600_000;

export interface Attempt {
    readonly plugin_id: string;
    readonly tag: string;
    readonly version: string;
    readonly crashes: number;
    readonly first_seen_at: number;
}

export type Verdict =
    | {readonly kind: "passed"; readonly info: Readonly<Record<string, unknown>>; readonly sha256: string; readonly size: number; readonly assetUrl: string; readonly findings: readonly unknown[]}
    | {readonly kind: "failed"; readonly code: CheckFailureCode; readonly detail: string; readonly host: string | null}
    | {readonly kind: "transient"; readonly reason: string; readonly retryAt: string | null}
    | {readonly kind: "crashed"; readonly code: "worker-crashed" | "resources-exceeded"}
    | {readonly kind: "no-info"};

export interface RecordContext {
    readonly db: Database;
    readonly log: MarketLog;
    readonly now: number;
    /** 暂时失败后最早什么时候再试。 */
    readonly retryAt: number;
}

/** 下架的插件与冻结的发布者不再收录。 */
function accepting(db: Database, pluginId: string): PluginRow | null {
    const plugin = readPlugin(db, pluginId);
    if (plugin === null || plugin.delisted === 1 || readPublisher(db, plugin.publisher)?.state !== "active") return null;
    return plugin;
}

const dropAttempt = (db: Database, attempt: Attempt): void => {
    db.query(`DELETE FROM check_attempts WHERE plugin_id = ? AND tag = ?`).run(attempt.plugin_id, attempt.tag);
};

const settled = (db: Database, attempt: Attempt): boolean => {
    const row = db.query<{state: string}, [string, string]>(`SELECT state FROM versions WHERE plugin_id = ? AND version = ?`).get(attempt.plugin_id, attempt.version);
    return row !== null && row.state !== "check_failed";
};

/** 版本行写成给定内容，替换原来“检查不通过”的那一行。 */
function writeVersion(db: Database, attempt: Attempt, seen: SeenSource, columns: Readonly<Record<string, string | number | null>>): void {
    const all = {
        plugin_id: attempt.plugin_id,
        version: attempt.version,
        tag: attempt.tag,
        checked_repo_id: seen.repoId,
        checked_repo_path: seen.path,
        ...columns,
    };
    const names = Object.keys(all);
    db.query(`INSERT OR REPLACE INTO versions (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(all));
    dropAttempt(db, attempt);
}

/**
 * 包说明的 id 对上登记，是“这个作者能往这个仓库发这个插件”的证据：第一次对上时登记变成验证过的，并独占仓库。
 * 仓库已经归另一个验证过的登记时返回 false。
 */
export function verifyRegistration(db: Database, pluginId: string): boolean {
    const plugin = readPlugin(db, pluginId);
    if (plugin === null || plugin.verified === 1 || plugin.repo_id === null) return true;
    const taken = db.query<{id: string}, [number]>(`SELECT id FROM plugins WHERE verified = 1 AND repo_id = ?`).get(plugin.repo_id);
    if (taken !== null) return false;
    db.query(`UPDATE plugins SET verified = 1 WHERE id = ?`).run(pluginId);
    return true;
}

/** 返回 true 表示收录了新版本，要重新发布。 */
export function recordVerdict(context: RecordContext, attempt: Attempt, seen: SeenSource, verdict: Verdict): boolean {
    const {db, log, now, retryAt} = context;
    return db.transaction((): boolean => {
        const plugin = accepting(db, attempt.plugin_id);
        if (plugin === null) {
            log.info("market.check_discarded", "check result discarded", {plugin: attempt.plugin_id, version: attempt.version});
            return false;
        }
        if (settled(db, attempt)) {
            dropAttempt(db, attempt);
            return false;
        }
        const fail = (code: CheckFailureCode, detail: string, host: string | null): void => {
            writeVersion(db, attempt, seen, {state: "check_failed", failure_json: JSON.stringify({code, detail, host})});
        };
        const defer = (columns: string, ...values: (string | number)[]): void => {
            db.query(`UPDATE check_attempts SET ${columns} WHERE plugin_id = ? AND tag = ?`).run(...values, attempt.plugin_id, attempt.tag);
        };
        switch (verdict.kind) {
            case "failed":
                fail(verdict.code, verdict.detail, verdict.host);
                return false;
            case "transient": {
                const asked = verdict.retryAt === null ? retryAt : Math.max(retryAt, Date.parse(verdict.retryAt));
                defer(`attempts = attempts + 1, last_reason = ?, next_try_at = ?`, verdict.reason, asked);
                return false;
            }
            case "crashed":
                if (attempt.crashes + 1 >= MAX_CRASHES) fail(verdict.code, "检查这个包的进程多次没有给出结果", null);
                else defer(`crashes = crashes + 1, last_reason = ?, next_try_at = ?`, verdict.code, retryAt);
                return false;
            case "no-info":
                defer(
                    `attempts = attempts + 1, last_reason = ?, next_try_at = ?, gave_up = ?`,
                    NO_PACKAGE_INFO,
                    retryAt,
                    now - attempt.first_seen_at >= NO_INFO_GRACE_MS ? 1 : 0,
                );
                return false;
            case "passed": {
                const reasons: PendingReason[] = [];
                const never = db.query<{first: number | null}, [string]>(`SELECT first_included_at AS first FROM plugins WHERE id = ?`).get(plugin.id)!.first === null;
                if (never) reasons.push("first");
                if (differsFromPinned(plugin, seen) || plugin.requested_repo !== null) reasons.push("source");
                if (verdict.findings.length > 0) reasons.push("secret");
                const included = reasons.length === 0;
                writeVersion(db, attempt, seen, {
                    state: included ? "included" : "pending",
                    info_json: JSON.stringify(verdict.info),
                    sha256: verdict.sha256,
                    size: verdict.size,
                    asset_url: verdict.assetUrl,
                    pending_reasons: JSON.stringify(reasons),
                    findings_json: JSON.stringify(verdict.findings),
                    included_at: included ? now : null,
                });
                return included;
            }
        }
    })();
}
