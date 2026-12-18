/**
 * 插件记录的写入检查与合并解析（docs/specs/canon/model.md 输出 47、revisions.md 输出 32）。内核只存记录、校验载荷与
 * `mergedInto`、查引用，不解释载荷的意思；载荷里的引用由引用的统一校验查（`ref-invalid`，`references.ts`）。
 */

import {EMPTY_RECORD_REGISTRY, recordProblem, type RecordRegistry} from "../components/records";
import type {Op, PluginRecord} from "../core/schema";
import type {WorldData} from "../engine/types";
import type {Problem} from "./world";

/** 沿 `mergedInto` 最多走这么多步；环或更长的按已删除（model.md 输出 47）。 */
export const MAX_MERGE_STEPS = 100;

/**
 * 新写或改过的记录（`ops` 里的创建与修改；补偿的删除不查）：`kind` 建了以后不能改；种类已登记且可用、`version` 等于登记的版本、
 * 载荷合格（`record-kind-unknown`、`record-version-unsupported`、`record-invalid`，写它一律拒收，所以停用插件以后改墓碑也不行）；
 * `mergedInto` 只和墓碑同用，指向存在、同种类、没删除、不是自己的记录（`record-invalid`）。`mergedInto` 的目标按写入以后的世界查，
 * 同一次请求里把目标一起删了也拒收。
 */
export function recordProblems(registry: RecordRegistry | undefined, before: WorldData, data: WorldData, ops: readonly Op[]): Problem[] {
    const problems: Problem[] = [];
    for (const op of ops) {
        if (op.kind === "chapters" || op.kind === "delete" || op.ref.kind !== "record") continue;
        const ref = op.ref;
        const record = data.records.get(ref.id);
        if (record === undefined) continue;
        const old = before.records.get(ref.id);
        if (old !== undefined && old.kind !== record.kind) {
            problems.push({code: "record-invalid", ref, path: "kind", message: `a record's kind cannot change ("${old.kind}" to "${record.kind}")`});
            continue;
        }
        const problem = recordProblem(registry ?? EMPTY_RECORD_REGISTRY, record);
        if (problem !== null) {
            problems.push({...problem, ref, path: problem.code === "record-kind-unknown" ? "kind" : problem.code === "record-version-unsupported" ? "version" : "data"});
            continue;
        }
        const merge = mergeProblem(record, data);
        if (merge !== null) problems.push({code: "record-invalid", ref, path: "mergedInto", message: merge});
    }
    return problems;
}

function mergeProblem(record: PluginRecord, data: WorldData): string | null {
    if (record.mergedInto === undefined) return null;
    if (record.deleted !== true) return "mergedInto goes with a tombstone only";
    if (record.mergedInto === record.id) return "a record cannot be merged into itself";
    const target = data.records.get(record.mergedInto);
    if (target === undefined) return `record "${record.mergedInto}" does not exist`;
    if (target.kind !== record.kind) return `record "${target.id}" is a "${target.kind}", not a "${record.kind}"`;
    if (target.deleted === true) return `record "${target.id}" is deleted`;
    return null;
}

/** 引用指向的记录读出来是什么（model.md 输出 47）。 */
export type ResolvedRecord =
    /** 记录在、没删除。 */
    | {readonly state: "live"; readonly record: PluginRecord}
    /** 记录不存在，或已删除而没有可合并到的（含合并成环、走过 100 步）：读取时标“已删除的记录”。`record` 是原来指向的那条（存在时）。 */
    | {readonly state: "deleted"; readonly record?: PluginRecord}
    /** 并进了别的记录：`record` 是沿 `mergedInto` 走到的第一条没删除的，`via` 是走过的墓碑（含起点）。 */
    | {readonly state: "merged"; readonly record: PluginRecord; readonly via: readonly string[]};

/** 沿 `mergedInto` 解析一条指向记录的引用：存下的引用不改，读取时才换成合并后的那条。环或超过 100 步按已删除。 */
export function resolveRecord(records: ReadonlyMap<string, PluginRecord>, id: string): ResolvedRecord {
    const first = records.get(id);
    if (first === undefined) return {state: "deleted"};
    const via: string[] = [];
    const seen = new Set<string>();
    let current: PluginRecord = first;
    while (current.deleted === true) {
        if (current.mergedInto === undefined || seen.has(current.id) || via.length >= MAX_MERGE_STEPS) return {state: "deleted", record: first};
        seen.add(current.id);
        via.push(current.id);
        const next = records.get(current.mergedInto);
        if (next === undefined) return {state: "deleted", record: first};
        current = next;
    }
    return via.length === 0 ? {state: "live", record: current} : {state: "merged", record: current, via};
}
