/**
 * 还原补偿守住的规则（docs/specs/canon/revisions.md 输出 11）：补偿不做写入时的其余校验，但补偿后的世界要满足几条跨对象的规则——
 * 因果不成环、前因够得着、因早于果、先后键不重、设想不记账、决策各组的确定度与状态相合，已有的分叉照旧可建、子线上的记录不越界
 * （worldlines 输出 3、14）。因果与决策只查这次补偿改到的对象与直接相连的（边的另一端、同一决策）；世界线按线表前后比，
 * 只报这次新造成的。
 *
 * 不满足时整次拒收，每条问题带 `blockedBy`：被还原的修订之后、改过另一端对象的修订，从新到旧，说明是后来的哪次写入挡着。
 * 不用 `index.touched`：它每个对象只记最后一次改动的版本，拿不到一串，而且最后一次可能正是被还原的那次。所以只在失败时
 * 从被还原的修订往后扫修订表。补偿不替作者挪先后、改确定度或撤回记账。
 */

import type {ChapterOrder} from "../core/position";
import type {Decision, ObjectRef, Revision, StoryChange} from "../core/schema";
import type {WorldData} from "../engine/types";
import {linePending} from "../lines/pending";
import {lineTable, MAIN_LINE, unreachableCause} from "../lines/table";
import {timeGroups} from "../order/groups";
import {dropShadowedCertainty, groupProblems, groupSlots, otherGroupOfSameDecision} from "./certainty";
import type {Problem} from "./world";

export interface GuardInput {
    /** 补偿前的世界。 */
    readonly before: WorldData;
    readonly order: ChapterOrder;
    /** 补偿要写的对象；`after` 为 null 是真正删除。 */
    readonly puts: readonly {readonly ref: ObjectRef; readonly after: unknown}[];
    /** 补偿前世界的修订表（版本从旧到新）与这次一起还原的修订 id。 */
    readonly revisions: readonly Revision[];
    readonly reverted: readonly string[];
    /** 写入校验里同名规则的实现：因果边（成环、缺失）与先后键、设想不记账。 */
    readonly rules: {
        readonly causal: (data: WorldData, changed: readonly string[]) => Problem[];
        readonly order: (data: WorldData, changed: readonly string[]) => Problem[];
    };
}

interface Edge {
    readonly cause: string;
    readonly effect: string;
}

export function guardCompensation(input: GuardInput): Problem[] {
    const changes = new Map(input.before.changes);
    const decisions = new Map(input.before.decisions);
    const changedChanges: string[] = [];
    const writtenDecisions: string[] = [];
    for (const put of input.puts) {
        if (put.ref.kind === "change") {
            changedChanges.push(put.ref.id);
            if (put.after === null) changes.delete(put.ref.id);
            else changes.set(put.ref.id, put.after as StoryChange);
        } else if (put.ref.kind === "decision") {
            writtenDecisions.push(put.ref.id);
            if (put.after === null) decisions.delete(put.ref.id);
            else decisions.set(put.ref.id, put.after as Decision);
        }
    }
    if (changedChanges.length === 0 && writtenDecisions.length === 0) return [];
    const data: WorldData = {...input.before, changes, decisions};
    const live = changedChanges.filter((id) => changes.has(id));
    const problems: Problem[] = [];
    if (live.length > 0) problems.push(...input.rules.causal(data, live), ...input.rules.order(data, live), ...edgeProblems(input, data, live));
    problems.push(...lineProblems(input.before, data, input.order));
    problems.push(...groupProblems({before: input.before.decisions, decisions, changes, written: writtenDecisions.filter((id) => decisions.has(id)), touched: live}));
    const found = dropShadowedCertainty(problems);
    if (found.length === 0) return found;
    const written = new Set(input.puts.map((put) => `${put.ref.kind}:${put.ref.id}`));
    return found.map((problem) => ({...problem, blockedBy: blockersOf(input, data, problem, written)}));
}

/**
 * 补偿之后，改前可建的线不可建了（定义它的分叉的切口或触发处被补偿挪走、去掉），或改前不越界的子线记录越界了（切口被挪、子线记录
 * 被放回切口之前）。改前就这样的不算这次造成的。世界里没有线时不用算。
 */
function lineProblems(before: WorldData, after: WorldData, order: ChapterOrder): Problem[] {
    const [old, now] = [lineTable(before, order), lineTable(after, order)];
    if (old.lines.size === 0 && now.lines.size === 0) return [];
    const problems: Problem[] = [];
    for (const [line, entry] of now.lines) {
        const was = old.lines.get(line);
        if (was === undefined || was.unbuildable !== null || entry.unbuildable === null) continue;
        problems.push({code: "invalid-fork", ref: {kind: "change", id: entry.fork.id}, path: "fork", message: `this compensation makes world line "${line}" unbuildable (${entry.unbuildable})`, detail: {forks: [entry.fork.id]}});
    }
    for (const line of now.lines.keys()) {
        const bad = new Set(linePending(before, order, line).filter((item) => item.kind === "line-out-of-bounds").map((item) => item.ref.id));
        for (const item of linePending(after, order, line)) {
            if (item.kind !== "line-out-of-bounds" || bad.has(item.ref.id)) continue;
            const entry = now.lines.get(line)!;
            problems.push({code: "line-out-of-bounds", ref: item.ref, path: item.ref.kind === "change" ? "at" : "place", message: `a record on world line "${line}" must be placed after its cut ${entry.fork.fork.cut}`, detail: {forks: [entry.fork.id]}});
        }
    }
    return problems;
}

/** 这次补偿改到的变更相连的因果边里，因不早于果、或前因够不着的；补偿前就这样的边不算这次造成的。 */
function edgeProblems(input: GuardInput, data: WorldData, changed: readonly string[]): Problem[] {
    const edges = new Map<string, Edge>();
    const wanted = new Set(changed);
    for (const change of data.changes.values()) {
        for (const cause of change.causedBy ?? []) {
            if (cause.change === change.id || (!wanted.has(change.id) && !wanted.has(cause.change))) continue;
            edges.set(`${cause.change}\u0000${change.id}`, {cause: cause.change, effect: change.id});
        }
    }
    if (edges.size === 0) return [];
    const problems: Problem[] = [];
    const now = judge(input, data);
    const was = judge(input, input.before);
    for (const edge of edges.values()) {
        const effect = data.changes.get(edge.effect)!;
        const index = (effect.causedBy ?? []).findIndex((cause) => cause.change === edge.cause);
        const ref: ObjectRef = {kind: "change", id: edge.effect};
        const path = `causedBy[${String(index)}]`;
        if (now.inverted(edge) && !was.inverted(edge)) problems.push({code: "causal-inverted", ref, path, message: `cause "${edge.cause}" is not earlier than its effect "${edge.effect}"`, detail: {inversions: [edge]}});
        if (now.unreachable(edge) && !was.unreachable(edge)) problems.push({code: "invalid-causal", ref, path, reason: "line-unreachable", message: `causedBy target "${edge.cause}" is on a descendant or side line of this change's line`});
    }
    return problems;
}

/** 一份世界里一条因果边的两种判断；判据与写入时同一条（revisions.md 输出 3、28）。 */
function judge(input: GuardInput, data: WorldData) {
    const table = lineTable(data, input.order);
    const groups = timeGroups(data.changes);
    const line = (id: string): string => data.changes.get(id)?.line ?? MAIN_LINE;
    return {
        inverted(edge: Edge): boolean {
            const cause = data.changes.get(edge.cause);
            const effect = data.changes.get(edge.effect);
            if (cause?.at === undefined || effect?.at === undefined) return false;
            if (!table.visible(line(edge.effect), edge.cause)) return false;
            if (otherGroupOfSameDecision(data.decisions, edge.cause, edge.effect)) return false;
            const group = groups.groupOf(edge.cause);
            if (group !== undefined && group === groups.groupOf(edge.effect)) return false;
            return cause.at >= effect.at;
        },
        unreachable(edge: Edge): boolean {
            if (!data.changes.has(edge.cause) || !data.changes.has(edge.effect)) return false;
            const effectLine = line(edge.effect);
            const causeLine = line(edge.cause);
            return unreachableCause(table, effectLine, causeLine, edge.cause);
        },
    };
}

/**
 * 挡着这条问题的修订：被还原的最早那次修订之后、不在这次一起还原的里面、改过“另一端”的修订，从新到旧。
 * 另一端是问题涉及的、这次补偿没写的对象；问题出在补偿写的对象自己身上时（后来的写入给它接了前因、记了账），
 * 只看它上面与这条规则有关的字段。
 */
function blockersOf(input: GuardInput, data: WorldData, problem: Problem, written: ReadonlySet<string>): string[] {
    const own = problem.ref === undefined ? [] : [problem.ref];
    const others: ObjectRef[] = [];
    const add = (ref: ObjectRef): void => {
        if (!written.has(`${ref.kind}:${ref.id}`) && !others.some((other) => other.kind === ref.kind && other.id === ref.id)) others.push(ref);
    };
    const detail = problem.detail as {inversions?: readonly Edge[]; decision?: string; holders?: readonly string[]; forks?: readonly string[]} | undefined;
    for (const edge of detail?.inversions ?? []) {
        add({kind: "change", id: edge.cause});
        add({kind: "change", id: edge.effect});
    }
    if (detail?.decision !== undefined) add({kind: "decision", id: detail.decision});
    for (const holder of detail?.holders ?? []) add({kind: "change", id: holder});
    // 世界线的问题：另一端是定义这条线的分叉与它的切口、触发处。
    for (const id of detail?.forks ?? []) {
        add({kind: "change", id});
        const fork = data.changes.get(id)?.fork;
        if (fork !== undefined) for (const end of [fork.cut, fork.trigger]) if (end !== undefined) add({kind: "change", id: end});
    }
    if (problem.ref?.kind === "change") {
        const change = data.changes.get(problem.ref.id);
        for (const cause of change?.causedBy ?? []) add({kind: "change", id: cause.change});
        for (const slot of groupSlots(data.decisions).get(problem.ref.id) ?? []) add({kind: "decision", id: slot.decision});
    }
    if (problem.ref?.kind === "decision") {
        for (const group of data.decisions.get(problem.ref.id)?.groups ?? []) for (const change of group.changes) add({kind: "change", id: change});
    }
    const fields = ownFields(problem.code);
    const start = Math.min(...input.reverted.map((id) => input.revisions.findIndex((revision) => revision.id === id)).filter((index) => index >= 0));
    if (!Number.isFinite(start)) return [];
    const reverted = new Set(input.reverted);
    const found: string[] = [];
    for (const revision of input.revisions.slice(start + 1)) {
        if (reverted.has(revision.id)) continue;
        const blocks = revision.ops.some((op) => {
            if (op.kind === "chapters") return false;
            if (others.some((other) => other.kind === op.ref.kind && other.id === op.ref.id)) return true;
            if (!own.some((ref) => ref.kind === op.ref.kind && ref.id === op.ref.id)) return false;
            return op.kind !== "modify" || op.fields.some((field) => fields.some((prefix) => field.path === prefix || field.path.startsWith(`${prefix}.`) || field.path.startsWith(`${prefix}[`)));
        });
        if (blocks) found.push(revision.id);
    }
    return found.reverse();
}

/** 问题出在补偿写的对象自己身上时，后来的哪些字段改动算挡着。 */
function ownFields(code: string): readonly string[] {
    switch (code) {
        case "causal-inverted":
        case "invalid-causal":
            return ["causedBy"];
        case "order-taken":
        case "invalid-at":
            return ["at"];
        case "line-out-of-bounds":
            return ["at", "line"];
        case "invalid-fork":
            return ["at", "line", "certainty", "fork"];
        case "invalid-certainty":
        case "candidate-certainty":
            return ["certainty", "booked"];
        default:
            return ["groups", "chosen", "status"];
    }
}
