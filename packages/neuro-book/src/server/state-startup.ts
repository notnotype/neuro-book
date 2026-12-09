/**
 * 服务端进程启动的前三步：认领状态根、状态迁移、插件准备（docs/specs/runtime/server-host.md 的“实例认领”“状态迁移”，
 * docs/specs/runtime/state-migrations.md 输出 1、4、5）。产品入口经 `process.ts`、测试入口 `testing/fixture-entry.ts` 都调它，
 * 之后各自 `startServer`；`startServer` 要求迁移交回的令牌，所以新的进程入口绕不过迁移。
 *
 * 每一步失败时谁放下认领：
 * 1. 认领（没给 `claim` 时）：还没有认领可放，写致命诊断，交回退出码 1。
 * 2. 迁移：认领已经对外可见（应答 `starting`）。迁移没放行时写致命诊断（日志由运行器写），放下认领，交回 78 或 79；运行器
 *    自己抛出（清单写错这类程序错误）时放下认领再重新抛。
 * 3. 插件准备：抛错时放下认领再重新抛。迁移必须在它之前：它会写状态根（处理待生效变化），以后的迁移也可能要改 `plugins/`。
 * 4. 交回之后认领归调用方，交给 `startServer` 后由它接管（装配失败时它自己放下）。
 * 迁移与插件准备都在诊断存储建立之前，它们的记录先存着，经交回的 `prepared.connectDiagnostics` 一并交出：迁移的在前。
 */

import {writeSync} from "node:fs";
import {join} from "node:path";

import type {InstanceKind} from "@notnotype/nb-host/server";
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";

import {prepareInstalledPlugins, safeModeOf} from "nbook/plugin-platform/backend/startup";
import type {PluginsPreparation} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {PRODUCT_VERSION} from "nbook/shared/product";

import type {ServerConfig} from "./config";
import {claimNeuroBook} from "./instance";
import type {ClaimResult, StateRootClaim} from "./instance";
import {STATE_MIGRATION_EXIT} from "./state-migrations/exit-codes";
import {ledgerPath} from "./state-migrations/ledger";
import {migrateStateRoot, migrationLogPath} from "./state-migrations/runner";
import type {MigrationOutcome, StateMigration} from "./state-migrations/runner";
import type {MigratedStateRoot} from "./state-migrations/token";

/** 启动失败的摘要：每个失败入口的来源、原因与错误消息。`nbook start` 把它写成命令行自己的结果。 */
export interface StartupFailureReport {
    readonly message: string;
    readonly causes: ReadonlyArray<{readonly source: string; readonly reason: string; readonly message: string | null}>;
}

export interface StateStartupOptions {
    readonly config: ServerConfig;
    /** 认领时报告的身份。 */
    readonly kind: InstanceKind;
    /** 已认领的状态根；缺省由本函数认领。`nbook start` 先自己认领，认领不到时改为打开已有实例。 */
    readonly claim?: StateRootClaim;
    /** 迁移清单；缺省是产品清单，只有测试入口给别的。 */
    readonly migrations?: ReadonlyArray<StateMigration>;
    /** 标准错误的同步写出（致命诊断与次要警告，每次一整行）；缺省写进程的标准错误描述符。 */
    readonly writeLine?: (line: string) => void;
}

export type StateStartup =
    | {readonly ok: true; readonly claim: StateRootClaim; readonly migrated: MigratedStateRoot; readonly prepared: PluginsPreparation}
    /** 认领不到：致命诊断已写出。 */
    | {readonly ok: false; readonly exitCode: 1}
    /** 迁移没有放行：致命诊断已写出，认领已放下。 */
    | {readonly ok: false; readonly exitCode: 78 | 79; readonly failure: StartupFailureReport};

function writeStderrLine(line: string): void {
    writeSync(2, line);
}

/** 认领期间的次要错误：此时诊断存储还没建，直接写标准错误。 */
export function claimReport(event: string, error: unknown): void {
    writeStderrLine(warnLine(event, error));
}

function warnLine(event: string, error: unknown): string {
    return `${JSON.stringify({level: "warn", event, message: error instanceof Error ? error.message : String(error)})}\n`;
}

type Fatal = (event: string, fields: Record<string, unknown>) => void;

/** 认领失败的致命诊断（docs/specs/runtime/server-host.md 的失败表）。 */
function reportClaimFailure(result: Exclude<ClaimResult, {ok: true}>, stateRoot: string, fatal: Fatal): void {
    switch (result.reason) {
        case "running": {
            const {pid, url, kind, status} = result.instance;
            fatal("runtime.state-root.busy", {message: `状态根 ${stateRoot} 已有实例在运行（pid ${String(pid)}）`, stateRoot, instance: {pid, url, kind, status}});
            return;
        }
        case "unresponsive":
            fatal("runtime.state-root.busy", {message: `状态根 ${stateRoot} 已有实例，但它没有应答（被暂停或卡住）`, stateRoot, detail: result.detail});
            return;
        case "unwritable":
            fatal("runtime.state-root.unwritable", {message: `状态根 ${stateRoot} 不可写`, stateRoot, detail: result.detail});
            return;
        case "failed":
            fatal("runtime.state-root.claim-failed", {message: `无法认领状态根 ${stateRoot}`, stateRoot, detail: result.detail});
    }
}

/** 迁移没有放行时的致命诊断与启动失败摘要（state-migrations.md 输出 4 的表）。 */
function reportMigrationFailure(outcome: Exclude<MigrationOutcome, {ok: true}>, stateRoot: string, fatal: Fatal): StartupFailureReport {
    const paths = {ledger: ledgerPath(stateRoot), log: migrationLogPath(stateRoot)};
    let message: string;
    let reason: string;
    switch (outcome.reason) {
        case "failed":
            reason = outcome.code;
            message = outcome.migration === null
                ? `写不出迁移账本：${outcome.detail}`
                : `状态迁移 ${outcome.migration} 没有完成（${outcome.code}）：${outcome.detail}`;
            fatal("runtime.state-migration.failed", {message, migration: outcome.migration, code: outcome.code, detail: outcome.detail, ...paths});
            break;
        case "ledger-unreadable":
            reason = "ledger-unreadable";
            message = `迁移账本读不懂：${outcome.detail}；不要删除账本，详情见 ${paths.log}`;
            fatal("runtime.state-migration.ledger-unreadable", {message, detail: outcome.detail, ...paths});
            break;
        case "newer": {
            reason = "newer";
            const by = outcome.writtenBy ?? "未知版本";
            message = outcome.unknown.length > 0
                ? `状态根已被更新的版本（${by}）整理过，账本里有本版本不认识的迁移 ${outcome.unknown.map((entry) => entry.id).join("、")}；请装回不低于该版本的 NeuroBook`
                : `状态根已被更新的版本（${by}）整理过，账本格式 ${String(outcome.schema)} 本版本不认得；请装回不低于该版本的 NeuroBook`;
            fatal("runtime.state-migration.newer", {message, unknown: outcome.unknown, schema: outcome.schema, writtenBy: outcome.writtenBy, ...paths});
            break;
        }
    }
    return {message, causes: [{source: "state-migration", reason, message}]};
}

/** 迁移的结果记录排在插件准备的缓冲之前，一并交给诊断存储（state-migrations.md 输出 5）。 */
function withMigrationRecords(prepared: PluginsPreparation, outcome: Extract<MigrationOutcome, {ok: true}>): PluginsPreparation {
    const records: DiagnosticInput[] = [
        ...outcome.applied.map((id): DiagnosticInput => ({level: "info", event: "runtime.state-migration.applied", message: `状态迁移 ${id} 已执行`, data: {id}})),
        ...outcome.leftData.map(({id, event, fields}): DiagnosticInput => ({level: "warn", event: "runtime.state-migration.left-data", message: `状态迁移 ${id} 留下了没有处理的数据（${event}）`, data: {...fields, id, note: event}})),
    ];
    return {
        startup: prepared.startup,
        connectDiagnostics: (record) => {
            for (const input of records) record(input);
            prepared.connectDiagnostics(record);
        },
    };
}

export async function claimMigratePrepare(options: StateStartupOptions): Promise<StateStartup> {
    const {config} = options;
    const writeLine = options.writeLine ?? writeStderrLine;
    const fatal: Fatal = (event, fields) => writeLine(`${JSON.stringify({level: "fatal", event, ...fields})}\n`);
    const warn = (event: string, error: unknown): void => writeLine(warnLine(event, error));

    let claim = options.claim;
    if (claim === undefined) {
        const claimed = await claimNeuroBook({stateRoot: config.stateRoot, kind: options.kind, report: warn});
        if (!claimed.ok) {
            reportClaimFailure(claimed, config.stateRoot, fatal);
            return {ok: false, exitCode: 1};
        }
        claim = claimed.claim;
    }

    let migration: MigrationOutcome;
    try {
        migration = await migrateStateRoot({stateRoot: config.stateRoot, version: PRODUCT_VERSION, migrations: options.migrations, report: warn});
    } catch (error) {
        await claim.release();
        throw error;
    }
    if (!migration.ok) {
        const failure = reportMigrationFailure(migration, config.stateRoot, fatal);
        await claim.release();
        return {ok: false, exitCode: migration.reason === "newer" ? STATE_MIGRATION_EXIT.newer : STATE_MIGRATION_EXIT.failed, failure};
    }

    let prepared: PluginsPreparation;
    try {
        prepared = await prepareInstalledPlugins({root: join(config.stateRoot, "plugins"), profile: NEUROBOOK_PROFILE, safeMode: safeModeOf(process.env, NEUROBOOK_PROFILE), sourcesRoot: join(config.stateRoot, "plugin-sources")});
    } catch (error) {
        await claim.release();
        throw error;
    }
    return {ok: true, claim, migrated: migration.migrated, prepared: withMigrationRecords(prepared, migration)};
}
