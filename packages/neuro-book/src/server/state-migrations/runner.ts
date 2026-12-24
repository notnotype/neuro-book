/**
 * 状态迁移运行器（docs/specs/runtime/state-migrations.md）：按清单把状态根整理成本版本认得的布局，跑过的记在账本里。
 * 由启动序列（`../state-startup.ts`）在认领之后、插件准备之前调用一次，或由 `nbook migrate --state`（`offline.ts`）认领后单独
 * 调用；成功时交回 `startServer` 要的类型令牌。
 *
 * 写入次序是这里最要紧的约束（Spec 输出 2、6 与“时序与寿命”）：
 * 1. 每条迁移先往迁移日志追加“开始”，再把账本里这一项原子写成 `running`，然后才调 `run`：被杀之后账本留着 `running`，
 *    下次启动重跑它；
 * 2. `run` 期间每条“留下的数据”同步追加进日志（`note` 是同步的），所以它们先于 `applied` 落盘；
 * 3. `run` 成功后先追加“完成”，再把这一项写成 `applied`。
 * 某条失败就停下，失败的保持 `running`，已经 `applied` 的保留。清单里的全都已 `applied` 时账本与日志一个字节都不写。
 *
 * 每条迁移要守的规则（幂等、只改认得的形状、读不懂的留着记一条、原子替换、钉住旧格式、不执行插件代码、只碰服务端独占的
 * 数据、改写前备份）见 Spec 输出 7；运行器不替迁移检查它们，由审查与各迁移自己的测试守。
 */

import {appendFileSync, mkdirSync} from "node:fs";
import {join} from "node:path";

import {describe, errno} from "@notnotype/nb-file-lock";

import {MigrationError} from "./migration-error";
import {judgeLedger, ledgerPath, readLedger, withEntry, writeLedger} from "./ledger";
import type {Ledger, LedgerRefusal} from "./ledger";
import {STATE_MIGRATIONS} from "./migrations";
import {mintMigratedStateRoot} from "./token";
import type {MigratedStateRoot} from "./token";

/** 一条迁移。`id` 写进账本，发布之后不能改。 */
export interface StateMigration {
    /** `NNNN-<小写字母与短横线>`，例如 `0001-bots-out-of-user`。 */
    readonly id: string;
    /** 做不完时抛 `MigrationError`；别的异常同样算失败，码取系统错误码。 */
    run(context: MigrationContext): Promise<void>;
}

export interface MigrationContext {
    readonly stateRoot: string;
    /** 留下了没处理的数据（读不懂、做了替代处理）时记一条，迁移照样算完成。同步写进迁移日志。 */
    note(event: string, fields: Readonly<Record<string, unknown>>): void;
}

export {MigrationError};

/** 迁移记下的一条“留下的数据”。 */
export interface LeftData {
    readonly id: string;
    readonly event: string;
    readonly fields: Readonly<Record<string, unknown>>;
}

export type MigrationOutcome =
    | {readonly ok: true; readonly migrated: MigratedStateRoot; readonly applied: ReadonlyArray<string>; readonly leftData: ReadonlyArray<LeftData>}
    /** 一条迁移失败（`migration` 为 null：没有要跑的迁移、只是第一次写出账本时失败）。 */
    | {readonly ok: false; readonly reason: "failed"; readonly migration: string | null; readonly code: string; readonly detail: string}
    | LedgerRefusal;

export interface MigrateOptions {
    readonly stateRoot: string;
    /** 本产品的版本：写进账本的 `writtenBy` 与每一项的 `version`。 */
    readonly version: string;
    /** 缺省是产品清单；只有测试入口给别的。 */
    readonly migrations?: ReadonlyArray<StateMigration>;
    /** 次要错误（失败之后写日志也失败、锁释放失败）：不改变结果，交给调用方写诊断。 */
    readonly report: (event: string, error: unknown) => void;
    readonly now?: () => Date;
}

export const MIGRATION_LOG = join("logs", "state-migrations.log");

export function migrationLogPath(stateRoot: string): string {
    return join(stateRoot, MIGRATION_LOG);
}

const ID_PATTERN = /^\d{4}-[a-z]+(?:-[a-z]+)*$/u;

/** 清单本身写错是程序错误，直接抛出（启动序列放下认领后重新抛）。 */
function assertList(migrations: ReadonlyArray<StateMigration>): void {
    const seen = new Set<string>();
    for (const migration of migrations) {
        if (!ID_PATTERN.test(migration.id)) throw new Error(`状态迁移的 id 不合规则：${migration.id}`);
        if (seen.has(migration.id)) throw new Error(`状态迁移的 id 重复：${migration.id}`);
        seen.add(migration.id);
    }
}

export async function migrateStateRoot(options: MigrateOptions): Promise<MigrationOutcome> {
    const migrations = options.migrations ?? STATE_MIGRATIONS;
    assertList(migrations);
    const now = options.now ?? (() => new Date());
    const {stateRoot, version} = options;
    const logPath = migrationLogPath(stateRoot);
    /** 日志写不进去：在成功路径上抛出、算作失败（“留下的数据”必须先于 `applied` 落盘）。 */
    const log = (event: string, fields: Readonly<Record<string, unknown>>): void => {
        mkdirSync(join(stateRoot, "logs"), {recursive: true});
        appendFileSync(logPath, `${JSON.stringify({at: now().toISOString(), event, version, ...fields})}\n`);
    };
    /** 已经在失败路径上：日志再写不进去只报告，不盖掉原来的失败。 */
    const logAfterFailure = (event: string, fields: Readonly<Record<string, unknown>>): void => {
        try {
            log(event, fields);
        } catch (error) {
            options.report("runtime.state-migration.log-write-failed", error);
        }
    };

    const judged = judgeLedger(await readLedger(stateRoot), migrations.map((migration) => migration.id));
    if (!judged.ok) {
        const {ok: _ok, reason, ...fields} = judged;
        logAfterFailure(reason, {ledger: ledgerPath(stateRoot), ...fields});
        return judged;
    }
    let ledger: Ledger = judged.ledger;

    const failed = (migration: string | null, code: string, detail: string): MigrationOutcome => {
        logAfterFailure("failed", {migration, code, detail});
        return {ok: false, reason: "failed", migration, code, detail};
    };
    const save = async (next: Ledger): Promise<string | null> => {
        const written = await writeLedger(stateRoot, next, version, options.report);
        return written.ok ? null : written.detail;
    };
    const entry = (id: string, state: "running" | "applied") => ({id, state, version, at: now().toISOString()});

    const pending = migrations.filter((migration) => ledger.entries.find((existing) => existing.id === migration.id)?.state !== "applied");
    if (pending.length === 0) {
        // 没有账本时，即使没有要跑的迁移也写出账本（Spec 输出 3）：装回更早的、带本机制的版本时它据此判断。
        if (judged.missing) {
            const problem = await save(ledger);
            if (problem !== null) return failed(null, "ledger-write-failed", problem);
        }
        return {ok: true, migrated: mintMigratedStateRoot(stateRoot), applied: [], leftData: []};
    }

    const applied: string[] = [];
    const leftData: LeftData[] = [];
    for (const migration of pending) {
        try {
            log("started", {migration: migration.id});
        } catch (error) {
            return failed(migration.id, "log-write-failed", describe(error));
        }
        ledger = withEntry(ledger, entry(migration.id, "running"));
        const runningProblem = await save(ledger);
        if (runningProblem !== null) return failed(migration.id, "ledger-write-failed", runningProblem);

        const context: MigrationContext = {
            stateRoot,
            note: (event, fields) => {
                try {
                    log("left-data", {migration: migration.id, note: event, ...fields});
                } catch (error) {
                    throw new MigrationError("log-write-failed", describe(error), {cause: error});
                }
                leftData.push({id: migration.id, event, fields});
            },
        };
        try {
            await migration.run(context);
        } catch (error) {
            if (error instanceof MigrationError) return failed(migration.id, error.code, error.detail);
            return failed(migration.id, errno(error) === null ? "unexpected" : "io-failed", describe(error));
        }

        try {
            log("applied", {migration: migration.id});
        } catch (error) {
            return failed(migration.id, "log-write-failed", describe(error));
        }
        ledger = withEntry(ledger, entry(migration.id, "applied"));
        const appliedProblem = await save(ledger);
        if (appliedProblem !== null) return failed(migration.id, "ledger-write-failed", appliedProblem);
        applied.push(migration.id);
    }
    return {ok: true, migrated: mintMigratedStateRoot(stateRoot), applied, leftData};
}
