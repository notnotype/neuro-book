/**
 * 迁移账本的读、校验与写（docs/specs/runtime/state-migrations.md 的“输入与前置条件”）：状态根的 `state-migrations.json`，
 * 与作品的 `.nbook/migrations.json`（docs/specs/runtime/project-migrations.md，`../project-migrations/`）共用同一套格式与判定。
 *
 * 账本是不同版本之间读的合同：第一个发布的运行器怎么读它，以后改不了。所以 `schema` 与 `writtenBy` 两个顶层字段的形状
 * 永远不变，其余字段只在 `schema` 为 1 时解释；`schema` 为 1 时多出来的字段（顶层与每一项）读时忽略、写时原样带上。
 *
 * 写入整份原子替换（`replaceLocked`：同目录临时文件、同步、改名）。锁在这里是多余的保险：同一状态根只有一个迁移者由认领保证，
 * 同一作品由运行器自己的锁保证；换来的是不手写原子替换。改名之后不同步所在目录，持久性只承诺到“进程被杀后重跑收敛”（Spec 输出 8）。
 */

import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {describe, errno, replaceLocked} from "@notnotype/nb-file-lock";

export const LEDGER_FILE = "state-migrations.json";
/** 本版本认得的账本格式。 */
export const LEDGER_SCHEMA = 1;

export type LedgerState = "running" | "applied";

export interface LedgerEntry {
    readonly id: string;
    readonly state: LedgerState;
    /** 写这一项时的产品版本；形状不对时为 null（只用来报告，不参与判断）。 */
    readonly version: string | null;
    /** 这一项读到的全部字段，写回时原样带上本版本不认识的那些。 */
    readonly fields: Readonly<Record<string, unknown>>;
}

export interface Ledger {
    /** 顶层读到的全部字段，写回时原样带上本版本不认识的那些。 */
    readonly top: Readonly<Record<string, unknown>>;
    readonly entries: ReadonlyArray<LedgerEntry>;
}

export type LedgerRead =
    | {readonly kind: "missing"}
    | {readonly kind: "ok"; readonly ledger: Ledger}
    /** 读取表次序 2、4，或文件读不出来。 */
    | {readonly kind: "unreadable"; readonly detail: string}
    /** 读取表次序 3：`schema` 比本版本认得的高。 */
    | {readonly kind: "newer-schema"; readonly schema: number; readonly writtenBy: string | null};

export const EMPTY_LEDGER: Ledger = {top: {}, entries: []};

export function ledgerPath(stateRoot: string): string {
    return join(stateRoot, LEDGER_FILE);
}

export const readLedger = (stateRoot: string): Promise<LedgerRead> => readLedgerFile(ledgerPath(stateRoot));

export async function readLedgerFile(path: string): Promise<LedgerRead> {
    let text: string;
    try {
        text = await readFile(path, "utf8");
    } catch (error) {
        if (errno(error) === "ENOENT") return {kind: "missing"};
        return {kind: "unreadable", detail: `读不出账本：${describe(error)}`};
    }
    return parseLedger(text);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 按 Spec 读取表的次序 2 到 4 判；次序 5、6 要对照清单，由运行器判。 */
export function parseLedger(text: string): LedgerRead {
    let root: unknown;
    try {
        root = JSON.parse(text);
    } catch (error) {
        return {kind: "unreadable", detail: `不是 JSON：${error instanceof Error ? error.message : String(error)}`};
    }
    if (!isRecord(root)) return {kind: "unreadable", detail: "根不是对象"};
    const schema = root.schema;
    if (typeof schema !== "number" || !Number.isInteger(schema) || schema < 1) return {kind: "unreadable", detail: "schema 不是正整数"};
    if (schema > LEDGER_SCHEMA) return {kind: "newer-schema", schema, writtenBy: typeof root.writtenBy === "string" ? root.writtenBy : null};
    const migrations = root.migrations;
    if (!Array.isArray(migrations)) return {kind: "unreadable", detail: "migrations 不是数组"};
    const entries: LedgerEntry[] = [];
    for (const [index, item] of migrations.entries()) {
        if (!isRecord(item)) return {kind: "unreadable", detail: `migrations[${String(index)}] 不是对象`};
        if (typeof item.id !== "string" || item.id === "") return {kind: "unreadable", detail: `migrations[${String(index)}] 缺 id`};
        if (item.state !== "running" && item.state !== "applied") return {kind: "unreadable", detail: `migrations[${String(index)}]（${item.id}）的 state 不是 running 或 applied`};
        entries.push({id: item.id, state: item.state, version: typeof item.version === "string" ? item.version : null, fields: item});
    }
    return {kind: "ok", ledger: {top: root, entries}};
}

/** 账本不放行：读不懂，或已被更新的版本整理过。 */
export type LedgerRefusal =
    | {readonly ok: false; readonly reason: "ledger-unreadable"; readonly detail: string}
    /**
     * 账本里有本版本不认识的迁移（`unknown` 非空），或 `schema` 更高（`unknown` 为空）。`writtenBy` 是账本记的写出它的产品版本。
     */
    | {readonly ok: false; readonly reason: "newer"; readonly schema: number; readonly writtenBy: string | null; readonly unknown: ReadonlyArray<{readonly id: string; readonly version: string | null}>};

/** 对照清单判账本能不能接着用（读取表次序 1 到 6）。`missing` 时按空账本从头跑。 */
export function judgeLedger(read: LedgerRead, known: ReadonlyArray<string>): {readonly ok: true; readonly missing: boolean; readonly ledger: Ledger} | LedgerRefusal {
    if (read.kind === "unreadable") return {ok: false, reason: "ledger-unreadable", detail: read.detail};
    if (read.kind === "newer-schema") return {ok: false, reason: "newer", schema: read.schema, writtenBy: read.writtenBy, unknown: []};
    if (read.kind === "missing") return {ok: true, missing: true, ledger: EMPTY_LEDGER};
    const {ledger} = read;
    // 不认识的 `running` 也拒绝：更新的版本迁到一半，数据是半迁移的形状。
    const unknown = ledger.entries.filter((entry) => !known.includes(entry.id)).map(({id, version}) => ({id, version}));
    if (unknown.length > 0) return {ok: false, reason: "newer", schema: LEDGER_SCHEMA, writtenBy: typeof ledger.top.writtenBy === "string" ? ledger.top.writtenBy : null, unknown};
    return {ok: true, missing: false, ledger};
}

/** `newer` 写给用户的说明；`subject` 是“状态根”或“作品 <目录>”。 */
export function newerText(subject: string, refusal: Extract<LedgerRefusal, {reason: "newer"}>): string {
    const by = refusal.writtenBy ?? "未知版本";
    return refusal.unknown.length > 0
        ? `${subject}已被更新的版本（${by}）整理过，账本里有本版本不认识的迁移 ${refusal.unknown.map((entry) => entry.id).join("、")}；请装回不低于该版本的 NeuroBook`
        : `${subject}已被更新的版本（${by}）整理过，账本格式 ${String(refusal.schema)} 本版本不认得；请装回不低于该版本的 NeuroBook`;
}

/** 把一条迁移的记录写进账本（有同 id 的项就就地替换并保留它多出来的字段，否则追加到末尾）。 */
export function withEntry(ledger: Ledger, entry: {readonly id: string; readonly state: LedgerState; readonly version: string; readonly at: string}): Ledger {
    const replaced = ledger.entries.some((existing) => existing.id === entry.id);
    const next = (fields: Readonly<Record<string, unknown>>): LedgerEntry => ({id: entry.id, state: entry.state, version: entry.version, fields: {...fields, ...entry}});
    return {
        top: ledger.top,
        entries: replaced ? ledger.entries.map((existing) => (existing.id === entry.id ? next(existing.fields) : existing)) : [...ledger.entries, next({})],
    };
}

export function serializeLedger(ledger: Ledger, writtenBy: string): string {
    const migrations = ledger.entries.map((entry) => ({...entry.fields, id: entry.id, state: entry.state}));
    return `${JSON.stringify({...ledger.top, schema: LEDGER_SCHEMA, writtenBy, migrations}, null, 2)}\n`;
}

export type LedgerWrite = {readonly ok: true} | {readonly ok: false; readonly detail: string};

export const writeLedger = (stateRoot: string, ledger: Ledger, writtenBy: string, report: (event: string, error: unknown) => void): Promise<LedgerWrite> =>
    writeLedgerFile({path: ledgerPath(stateRoot), lockPath: join(stateRoot, `.${LEDGER_FILE}.lock`)}, ledger, writtenBy, (event, error) => report(`runtime.state-migration.ledger.${event}`, error));

/** 整份原子替换；`lockPath` 的父目录要已存在。 */
export async function writeLedgerFile(file: {readonly path: string; readonly lockPath: string}, ledger: Ledger, writtenBy: string, report: (event: string, error: unknown) => void): Promise<LedgerWrite> {
    const text = serializeLedger(ledger, writtenBy);
    const result = await replaceLocked(file.path, {lockPath: file.lockPath, decide: () => ({write: text}), report});
    return result.ok ? {ok: true} : {ok: false, detail: `${result.reason}：${result.detail}`};
}
