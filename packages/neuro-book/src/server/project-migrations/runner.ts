/**
 * 作品迁移的运行器（docs/specs/runtime/project-migrations.md）：查看、预演与执行一部作品的迁移。`nbook migrate` 用它，应用界面以后
 * 也直接调这三个函数；这里不解析命令行，也不输出。
 *
 * 与状态迁移（`../state-migrations/runner.ts`）共用账本的格式与判定，有两处不同，都因为作品会随 Git、备份与复制走：
 * - 要不要执行由数据判，不只看账本：账本写着 `applied`、而数据又是旧的（从备份或 Git 换回来）时照样执行；
 * - 作品没有认领，几个命令之间靠 `.nbook/locks/migrations.lock` 互斥；与开着这部作品的应用互斥由各条迁移取它要改的数据的锁。
 */

import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {describe, errno, holdLock} from "@notnotype/nb-file-lock";

import {PRODUCT_VERSION} from "nbook/shared/product";

import {judgeLedger, readLedgerFile, withEntry, writeLedgerFile} from "../state-migrations/ledger";
import type {Ledger, LedgerRefusal} from "../state-migrations/ledger";
import {ProjectMigrationError} from "./migration";
import type {ProjectMigration, ProjectMigrationNeed, ProjectMigrationReport} from "./migration";
import {PROJECT_MIGRATIONS} from "./migrations";

export const PROJECT_LEDGER_FILE = join(".nbook", "migrations.json");
const LOCKS = join(".nbook", "locks");
const RUN_LOCK = "migrations.lock";
const LEDGER_LOCK = "migrations.json.lock";

const ID_PATTERN = /^\d{4}(?:-[a-z0-9]+)+$/u;

export interface ProjectMigrationItem {
    readonly id: string;
    readonly title: string;
    /**
     * - `applied`：账本里记着做完了，数据也不需要它；
     * - `not-needed`：数据不需要它，账本还没记；
     * - `pending`：要执行；
     * - `blocked`：数据读不懂，判不出来，执行会以 `code` 失败。
     */
    readonly state: "applied" | "not-needed" | "pending" | "blocked";
    /** 账本里是 `running`：上一次没有做完。 */
    readonly interrupted: boolean;
    readonly detail: string;
    /** 只有 `blocked` 才有。 */
    readonly code?: string;
    /** 账本里这一项的产品版本与时刻；没有时为 null。 */
    readonly version: string | null;
    readonly at: string | null;
}

export type ProjectInspection = {readonly ok: true; readonly items: ReadonlyArray<ProjectMigrationItem>} | LedgerRefusal;

export interface ProjectMigrationFailure {
    readonly ok: false;
    readonly reason: "failed";
    /** 为 null：没轮到哪一条就失败了（建不了锁目录）。 */
    readonly migration: string | null;
    readonly code: string;
    readonly detail: string;
    readonly fields: Readonly<Record<string, unknown>>;
}

/** 执行或预演了的一条带 `report`；没有执行的为 null。 */
export type ProjectMigrationRun = ProjectMigrationItem & {readonly report: ProjectMigrationReport | null};
export type ProjectMigrationOutcome = {readonly ok: true; /** 有迁移改了（预演时是会改）作品的数据。 */ readonly changed: boolean; readonly items: ReadonlyArray<ProjectMigrationRun>} | LedgerRefusal | ProjectMigrationFailure;

export interface ProjectMigrationOptions {
    /** 缺省是产品清单；只有测试给别的。 */
    readonly migrations?: ReadonlyArray<ProjectMigration>;
}

export interface RunProjectMigrationsOptions extends ProjectMigrationOptions {
    /** 作者已经确认过要先问的事；没确认而有要问的事时以 `confirmation-required` 失败，作品的数据与账本都不动。 */
    readonly accept?: boolean;
    /** 写进账本的产品版本，缺省是本产品的。 */
    readonly version?: string;
    readonly now?: () => Date;
    /** 次要错误（放锁、删临时文件失败）：不改变结果。 */
    readonly report?: (event: string, error: unknown) => void;
}

/** 清单写错是程序错误，直接抛出。 */
function listOf(options: ProjectMigrationOptions): ReadonlyArray<ProjectMigration> {
    const migrations = options.migrations ?? PROJECT_MIGRATIONS;
    const seen = new Set<string>();
    for (const {id} of migrations) {
        if (!ID_PATTERN.test(id)) throw new Error(`作品迁移的 id 不合规则：${id}`);
        if (seen.has(id)) throw new Error(`作品迁移的 id 重复：${id}`);
        seen.add(id);
    }
    return migrations;
}

const openLedger = async (root: string, migrations: ReadonlyArray<ProjectMigration>) => judgeLedger(await readLedgerFile(join(root, PROJECT_LEDGER_FILE)), migrations.map(({id}) => id));

function itemOf({id, title}: ProjectMigration, need: ProjectMigrationNeed, ledger: Ledger): ProjectMigrationItem {
    const entry = ledger.entries.find((existing) => existing.id === id);
    const at = entry?.fields.at;
    const state = need.state === "needed" ? "pending" : need.state === "blocked" ? "blocked" : entry?.state === "applied" ? "applied" : "not-needed";
    return {id, title, state, interrupted: entry?.state === "running", detail: need.detail, ...(need.state === "blocked" ? {code: need.code} : {}), version: entry?.version ?? null, at: typeof at === "string" ? at : null};
}

function failed(migration: string | null, error: unknown): ProjectMigrationFailure {
    if (error instanceof ProjectMigrationError) return {ok: false, reason: "failed", migration, code: error.code, detail: error.detail, fields: error.fields};
    return {ok: false, reason: "failed", migration, code: errno(error) === null ? "unexpected" : "io-failed", detail: describe(error), fields: {}};
}

/** 只读：每条迁移做过没有、现在的数据要不要。 */
export async function inspectProjectMigrations(root: string, options: ProjectMigrationOptions = {}): Promise<ProjectInspection> {
    const migrations = listOf(options);
    const opened = await openLedger(root, migrations);
    if (!opened.ok) return opened;
    const items: ProjectMigrationItem[] = [];
    for (const migration of migrations) items.push(itemOf(migration, await migration.inspect(root), opened.ledger));
    return {ok: true, items};
}

/** 预演要执行的迁移，不改任何文件，账本也不写。每条都按现在的数据预演，不带上前一条的结果。 */
export async function previewProjectMigrations(root: string, options: ProjectMigrationOptions = {}): Promise<ProjectMigrationOutcome> {
    const migrations = listOf(options);
    const inspected = await inspectProjectMigrations(root, options);
    if (!inspected.ok) return inspected;
    const items: ProjectMigrationRun[] = [];
    for (const [index, item] of inspected.items.entries()) {
        try {
            items.push({...item, report: item.state === "pending" || item.state === "blocked" ? await migrations[index]!.preview(root) : null});
        } catch (error) {
            return failed(item.id, error);
        }
    }
    return {ok: true, changed: items.some((item) => item.report?.changed === true), items};
}

/**
 * 按清单次序执行。每条迁移第一次改数据之前账本里已是 `running`，做完改成 `applied`；数据不需要的直接记 `applied`。某条失败就停下：
 * 已经开始改数据的保持 `running`，还没开始的不留记录。都做过、数据也都不需要时一个字节也不写。
 */
export async function runProjectMigrations(root: string, options: RunProjectMigrationsOptions = {}): Promise<ProjectMigrationOutcome> {
    const migrations = listOf(options);
    const before = await inspectProjectMigrations(root, options);
    if (!before.ok) return before;
    if (before.items.every((item) => item.state === "applied")) return {ok: true, changed: false, items: before.items.map((item) => ({...item, report: null}))};

    const report = options.report ?? (() => undefined);
    const locks = join(root, LOCKS);
    try {
        await mkdir(locks, {recursive: true});
    } catch (error) {
        return failed(null, error);
    }
    const held = await holdLock(join(locks, RUN_LOCK), report);
    if (!held.ok) return failed(null, held.reason === "locked" ? new ProjectMigrationError("project-locked", "这部作品正在被另一个迁移命令处理，等它结束再运行") : new ProjectMigrationError("io-failed", `取不到作品迁移的锁：${held.detail}`));
    try {
        // 等锁期间别的命令可能做过：持锁后重读账本，以这一次为准；数据在轮到每一条时再看。
        const opened = await openLedger(root, migrations);
        if (!opened.ok) return opened;
        let ledger = opened.ledger;
        const save = async (id: string, state: "running" | "applied"): Promise<void> => {
            const lost = await held.lock.stillHeld();
            if (lost !== null) throw new ProjectMigrationError("project-locked", `迁移期间失去了作品迁移的锁：${lost}；再运行一次会接着做`);
            const version = options.version ?? PRODUCT_VERSION;
            const next = withEntry(ledger, {id, state, version, at: (options.now?.() ?? new Date()).toISOString()});
            const written = await writeLedgerFile({path: join(root, PROJECT_LEDGER_FILE), lockPath: join(locks, LEDGER_LOCK)}, next, version, report);
            if (!written.ok) throw new ProjectMigrationError("ledger-write-failed", `写不出迁移账本 ${join(root, PROJECT_LEDGER_FILE)}：${written.detail}`);
            ledger = next;
        };
        const items: ProjectMigrationRun[] = [];
        for (const migration of migrations) {
            try {
                const need = await migration.inspect(root);
                const found = itemOf(migration, need, ledger);
                let done: ProjectMigrationReport | null = null;
                if (need.state !== "not-needed") {
                    let begun = false;
                    done = await migration.run({root, accept: options.accept === true, begin: async () => {
                        if (begun) return;
                        await save(migration.id, "running");
                        begun = true;
                    }});
                }
                if (found.state !== "applied") await save(migration.id, "applied");
                // 数据本来就不需要的仍报 `not-needed`：账本补记了一笔，作品没有变。
                items.push({...itemOf(migration, {state: "not-needed", detail: done === null ? need.detail : "已执行"}, ledger), ...(done === null ? {state: found.state} : {}), report: done});
            } catch (error) {
                return failed(migration.id, error);
            }
        }
        return {ok: true, changed: items.some((item) => item.report?.changed === true), items};
    } finally {
        await held.lock.release();
    }
}
