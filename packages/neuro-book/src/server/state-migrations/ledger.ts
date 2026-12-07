/**
 * 迁移账本 `<状态根>/state-migrations.json` 的读、校验与写（docs/specs/runtime/state-migrations.md 的“输入与前置条件”）。
 *
 * 账本是不同版本之间读的合同：第一个发布的运行器怎么读它，以后改不了。所以 `schema` 与 `writtenBy` 两个顶层字段的形状
 * 永远不变，其余字段只在 `schema` 为 1 时解释；`schema` 为 1 时多出来的字段（顶层与每一项）读时忽略、写时原样带上。
 *
 * 写入整份原子替换（`replaceLocked`：同目录临时文件、同步、改名）。锁在这里是多余的保险：认领已保证同一状态根只有一个服务端
 * 在迁移；换来的是不手写原子替换。改名之后不同步所在目录，持久性只承诺到“进程被杀后重跑收敛”（Spec 输出 8）。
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

export async function readLedger(stateRoot: string): Promise<LedgerRead> {
    let text: string;
    try {
        text = await readFile(ledgerPath(stateRoot), "utf8");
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

/** 整份原子替换。 */
export async function writeLedger(stateRoot: string, ledger: Ledger, writtenBy: string, report: (event: string, error: unknown) => void): Promise<{readonly ok: true} | {readonly ok: false; readonly detail: string}> {
    const text = serializeLedger(ledger, writtenBy);
    const result = await replaceLocked(ledgerPath(stateRoot), {
        lockPath: join(stateRoot, `.${LEDGER_FILE}.lock`),
        decide: () => ({write: text}),
        report: (event, error) => report(`runtime.state-migration.ledger.${event}`, error),
    });
    return result.ok ? {ok: true} : {ok: false, detail: `${result.reason}：${result.detail}`};
}
