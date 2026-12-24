/**
 * 不启动服务端就查看或执行状态根的迁移（docs/specs/runtime/state-migrations.md 输出 14）：`nbook migrate --state` 用它。
 * 查看只读账本，不写日志；执行与服务端启动走同一个运行器，先认领、跑完即放下认领。
 */

import {stat} from "node:fs/promises";

import {errno} from "@notnotype/nb-file-lock";

import {claimNeuroBook} from "nbook/server/instance";
import type {ClaimResult} from "nbook/server/instance";

import {judgeLedger, readLedger} from "./ledger";
import type {LedgerRefusal} from "./ledger";
import {STATE_MIGRATIONS} from "./migrations";
import {migrateStateRoot} from "./runner";
import type {LeftData, MigrateOptions, MigrationOutcome, StateMigration} from "./runner";

export interface StateMigrationItem {
    readonly id: string;
    /** `interrupted`：账本里是 `running`，上一次没有做完，下一次执行会重跑。 */
    readonly state: "applied" | "pending" | "interrupted";
    /** 写下账本这一项的产品版本与时刻；没有这一项，或那个字段读不出时为 null。 */
    readonly version: string | null;
    readonly at: string | null;
}

export type StateInspection =
    /** `exists` 为 false：状态根的目录还没有，没有数据要整理。 */
    | {readonly ok: true; readonly exists: boolean; readonly items: ReadonlyArray<StateMigrationItem>}
    | LedgerRefusal;

async function isDirectory(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isDirectory();
    } catch (error) {
        if (errno(error) === "ENOENT" || errno(error) === "ENOTDIR") return false;
        throw error;
    }
}

/** 只读：每条迁移在账本里的状态。账本读不懂、已被更新的版本整理过时照运行器的判定交回，不写日志。 */
export async function inspectStateMigrations(stateRoot: string, migrations: ReadonlyArray<StateMigration> = STATE_MIGRATIONS): Promise<StateInspection> {
    if (!await isDirectory(stateRoot)) return {ok: true, exists: false, items: []};
    const judged = judgeLedger(await readLedger(stateRoot), migrations.map((migration) => migration.id));
    if (!judged.ok) return judged;
    const items = migrations.map(({id}): StateMigrationItem => {
        const entry = judged.ledger.entries.find((existing) => existing.id === id);
        if (entry === undefined) return {id, state: "pending", version: null, at: null};
        return {id, state: entry.state === "applied" ? "applied" : "interrupted", version: entry.version, at: typeof entry.fields.at === "string" ? entry.fields.at : null};
    });
    return {ok: true, exists: true, items};
}

export type OfflineStateOutcome =
    | {readonly ok: true; readonly exists: boolean; readonly items: ReadonlyArray<StateMigrationItem>; /** 这一次执行了的。 */ readonly applied: ReadonlyArray<string>; readonly leftData: ReadonlyArray<LeftData>}
    | Exclude<MigrationOutcome, {ok: true}>
    /** 认领不到：有实例占着状态根，或状态根不可写。 */
    | {readonly ok: false; readonly reason: "claim"; readonly claim: Exclude<ClaimResult, {ok: true}>};

/**
 * 执行状态根的迁移。没有要跑的、或状态根还不存在时不认领也不写任何文件，所以应用开着时照样能运行；要跑时先认领，与服务端启动
 * 互斥，跑完就放下。
 */
export async function runStateMigrations(options: MigrateOptions): Promise<OfflineStateOutcome> {
    const before = await inspectStateMigrations(options.stateRoot, options.migrations);
    if (!before.ok) return before;
    if (!before.exists || before.items.every((item) => item.state === "applied")) return {...before, applied: [], leftData: []};
    const claimed = await claimNeuroBook({stateRoot: options.stateRoot, kind: "product", report: options.report});
    if (!claimed.ok) return {ok: false, reason: "claim", claim: claimed};
    try {
        const outcome = await migrateStateRoot(options);
        if (!outcome.ok) return outcome;
        const after = await inspectStateMigrations(options.stateRoot, options.migrations);
        return after.ok ? {...after, applied: outcome.applied, leftData: outcome.leftData} : after;
    } finally {
        await claimed.claim.release();
    }
}
