/**
 * 旧站导入的两个命令 `legacy-precheck <快照路径>` 与 `legacy-import <快照路径>`（`site.legacy-import`；w00037 t12 计划 3.5）。
 * 两个都是入口的 `exclusive` 命令：持着数据目录的锁、迁移已执行，服务不在跑，所以命令自己那条连接上没有别人抢写锁，不像
 * `create-admin` 那样重试。
 *
 * 两个命令共用前两步：读快照、预检（每个问题一行 `legacy_import.issue`，再一行 `legacy_import.counts`）。预检到此结束；导入接着在
 * 一个写事务里写完并核对条数（`legacy/write.ts`），提交后写一行 `legacy_import.done`。日志只有 id、用户名、表名与条数：没有密码
 * 哈希，也没有注册码（输出 9）。
 *
 * 停止信号只在开写事务之前看一次：写事务是同步的，开始以后到提交之间信号插不进来（与 `create-admin` 相同），之后到的信号算导入
 * 已经做完。
 */

import type {IdentityConnection} from "../db/connection";
import type {IdentityLog} from "../index";
import {precheckLegacy, type PrecheckIssue} from "../legacy/precheck";
import {readLegacySnapshot, type SourceCounts} from "../legacy/snapshot";
import {LegacyTargetNotEmptyError, writeLegacyImport} from "../legacy/write";

export const LEGACY_PRECHECK_COMMAND = "legacy-precheck";
export const LEGACY_IMPORT_COMMAND = "legacy-import";

/** 命令的失败；形状与入口的 `CommandFailure` 相同，码见 `site.legacy-import` 的失败表。 */
export interface LegacyImportFailure {
    readonly code: "snapshot_unreadable" | "precheck_failed" | "target_not_empty";
    readonly message: string;
    readonly fields?: Readonly<Record<string, unknown>>;
}

export interface LegacyCommandOptions {
    /** `precheck` 只读快照与预检，不写库；`import` 预检通过后写库。 */
    readonly mode: "precheck" | "import";
    readonly conn: IdentityConnection;
    readonly log: Pick<IdentityLog, "info" | "warn">;
    readonly clock: {now(): number};
    readonly snapshotPath: string;
    readonly signal: AbortSignal;
}

function issueFields(issue: PrecheckIssue): Readonly<Record<string, unknown>> {
    return issue.kind === "unsupported_data" ? {kind: issue.kind, field: issue.field, rows: issue.rows} : {kind: issue.kind, id: issue.id, username: issue.username};
}

function countFields(counts: SourceCounts): Readonly<Record<string, unknown>> {
    return {...counts};
}

/**
 * 运行命令。成功时 resolve 为 undefined；预料之中的失败 resolve 为 `LegacyImportFailure`；开写之前停止信号已到时 reject 为
 * `signal.reason`；别的错误（含写入后的条数核对不等）照常 reject，事务已回滚，入口按 `internal` 收口。
 */
export async function runLegacyCommand(options: LegacyCommandOptions): Promise<LegacyImportFailure | undefined> {
    const read = readLegacySnapshot(options.snapshotPath);
    if (read.kind === "unreadable") return {code: "snapshot_unreadable", message: "the snapshot could not be read as the legacy site's SQLite database"};

    const result = precheckLegacy(read.snapshot);
    for (const issue of result.issues) options.log.warn("legacy_import.issue", "the snapshot has data that cannot be imported", issueFields(issue));
    options.log.info("legacy_import.counts", "rows found in the snapshot", countFields(result.counts));
    if (result.plan === null) return {code: "precheck_failed", message: "the snapshot did not pass the precheck", fields: {issues: result.issues.length}};
    if (options.mode === "precheck") return undefined;

    const plan = result.plan;
    options.signal.throwIfAborted();
    try {
        await options.conn.write((tx) => writeLegacyImport(tx, plan, result.counts, options.clock.now()));
    } catch (error) {
        if (error instanceof LegacyTargetNotEmptyError) return {code: "target_not_empty", message: "the identity database already has accounts"};
        throw error;
    }
    options.log.info("legacy_import.done", "the snapshot was imported", countFields(result.counts));
    return undefined;
}
