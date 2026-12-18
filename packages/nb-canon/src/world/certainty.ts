/**
 * 确定度、已记账与决策的几组拍（docs/specs/canon/model.md 输出 40、46、48，revisions.md 输出 29、31，ADR 0074）。
 *
 * 一拍从设想到定了到写了是同一条剧情变更：确定度 `certainty`（定了省略）、已记账 `booked`、生效状态 `status` 各自独立。
 * 这里只放写入时由本能力改写或核对的那几条：新建时缺省记账、自动记账、决策拍板与重新打开时改候选拍的确定度、
 * 几组拍的形状与确定度核对。读取时的“落选”也从这里取，不另写一份判断。
 */

import {isIdentifierName} from "../core/identifiers";
import {MAX_DECISION_GROUPS, MAX_GROUP_CHANGES, MAX_GROUP_ID, MAX_GROUP_LABEL} from "../core/limits";
import type {Decision, ObjectRef, StoryChange} from "../core/schema";
import {changeLine} from "../lines/table";
import type {Problem} from "./world";

/** 写入种类是这几种时，新建的定了的变更缺省记账（revisions.md 输出 29 第一条）。就地改、记一笔等入口自己带 `booked`。 */
const BOOKING_WHAT: ReadonlySet<string> = new Set(["opening", "bookkeeping"]);

/** 新建的定了的变更：写入种类是开局或记账、请求没写 `booked` 时置上。改的是传进来的副本。 */
export function bookNewChange(change: StoryChange, what: string): void {
    if (BOOKING_WHAT.has(what) && change.certainty !== "idea" && change.booked === undefined) (change as {booked?: true}).booked = true;
}

/** 有来源是正文的讲述（读取位置的讲述来源是 `ui`、`note`，不算）；写没写不看它能不能定位，那是读取时的事（model.md 输出 46）。 */
export function hasBodyTelling(change: Pick<StoryChange, "told">): boolean {
    return change.told.some((telling) => telling.source === "chapter");
}

/**
 * 自动记账（revisions.md 输出 29 第二条）：写入以后“定了、没记账、有正文讲述”，而写入前不是“定了、有正文讲述”的变更。
 * 判据只看写入前后两个状态：作者撤回记账以后这一拍照旧定了、有正文讲述，之后的写入前后都满足，不会再被记上。
 */
export function autoBookings(before: ReadonlyMap<string, StoryChange>, after: ReadonlyMap<string, StoryChange>, candidates: Iterable<string>): string[] {
    const found: string[] = [];
    for (const id of new Set(candidates)) {
        const now = after.get(id);
        if (now === undefined || now.certainty === "idea" || now.booked === true || !hasBodyTelling(now)) continue;
        const was = before.get(id);
        if (was !== undefined && was.certainty !== "idea" && hasBodyTelling(was)) continue;
        found.push(id);
    }
    return found;
}

/** 一条变更在决策的哪一组里。 */
export interface GroupSlot {
    readonly decision: string;
    readonly group: string;
}

const slotCache = new WeakMap<ReadonlyMap<string, Decision>, ReadonlyMap<string, readonly GroupSlot[]>>();

/**
 * 变更 → 它出现的（决策，组）；没有几组拍的决策不进表。合法数据里每个变更至多一项，不合法的写入被拒之前也要能列出来。
 * 按决策表的对象缓存：发布出来的世界数据不再改，同一份表反复问时不重算。
 */
export function groupSlots(decisions: ReadonlyMap<string, Decision>): ReadonlyMap<string, readonly GroupSlot[]> {
    const cached = slotCache.get(decisions);
    if (cached !== undefined) return cached;
    const slots = new Map<string, GroupSlot[]>();
    for (const decision of decisions.values()) {
        for (const group of decision.groups ?? []) {
            for (const change of group.changes) {
                const list = slots.get(change);
                const slot = {decision: decision.id, group: group.id};
                if (list === undefined) slots.set(change, [slot]);
                else list.push(slot);
            }
        }
    }
    slotCache.set(decisions, slots);
    return slots;
}

/** 两条变更是不是同一条决策里不同组的候选：它们之间不比先后（model.md 输出 39、48）。 */
export function otherGroupOfSameDecision(decisions: ReadonlyMap<string, Decision>, a: string, b: string): boolean {
    const slots = groupSlots(decisions);
    const left = slots.get(a);
    const right = slots.get(b);
    if (left === undefined || right === undefined) return false;
    return left.some((x) => right.some((y) => x.decision === y.decision && x.group !== y.group));
}

/** 按决策状态，组里的变更该是什么确定度（model.md 输出 48）：已定、被取代的决策选中那一组是定了，别的都是设想。 */
export function expectedCertainty(decision: Decision, group: string): "idea" | "defined" {
    return (decision.status === "decided" || decision.status === "superseded") && decision.chosen === group ? "defined" : "idea";
}

/** 读取时标“落选”的变更：已定、被取代的决策里没选中的组，与放弃的决策的全部组（model.md 输出 48）。待定的决策里的候选不算落选。 */
export function discardedBy(decisions: ReadonlyMap<string, Decision>, change: string): GroupSlot | undefined {
    for (const slot of groupSlots(decisions).get(change) ?? []) {
        const decision = decisions.get(slot.decision);
        if (decision === undefined) continue;
        if (decision.status === "dropped") return slot;
        if ((decision.status === "decided" || decision.status === "superseded") && decision.chosen !== slot.group) return slot;
    }
    return undefined;
}

export interface GroupDerivation {
    /** 要改确定度的变更与改成什么。 */
    readonly certainty: ReadonlyMap<string, "idea" | "defined">;
    /** 重新打开时要清空 `chosen` 的决策。 */
    readonly cleared: readonly string[];
    readonly problems: readonly Problem[];
}

/**
 * 拍板与重新打开决策时由本能力改候选拍的确定度（revisions.md 输出 31）：
 * - 转成已定（含新建就是已定）：选中那一组里的设想改成定了。落选的组本来就是设想，不动。
 * - 已定转回待定：选中那一组改回设想并清空 `chosen`；其中有已记账或有来源是正文的讲述的，整次拒收（`invalid-transition`，详情列出）。
 * 只看请求里写到的决策；改完以后合不合状态由 `groupProblems` 再查。
 */
export function deriveGroupCertainty(input: {
    readonly before: ReadonlyMap<string, Decision>;
    readonly decisions: ReadonlyMap<string, Decision>;
    readonly changes: ReadonlyMap<string, StoryChange>;
    readonly written: readonly string[];
}): GroupDerivation {
    const certainty = new Map<string, "idea" | "defined">();
    const cleared: string[] = [];
    const problems: Problem[] = [];
    for (const id of input.written) {
        const now = input.decisions.get(id);
        if (now === undefined) continue;
        const was = input.before.get(id);
        if (now.status === "decided" && was?.status !== "decided" && now.groups !== undefined) {
            const chosen = now.groups.find((group) => group.id === now.chosen);
            for (const change of chosen?.changes ?? []) if (input.changes.get(change)?.certainty === "idea") certainty.set(change, "defined");
        }
        if (was?.status === "decided" && now.status === "pending") {
            const chosen = (was.groups ?? now.groups)?.find((group) => group.id === was.chosen);
            const members = (chosen?.changes ?? []).filter((change) => input.changes.has(change));
            const blocked = members.filter((change) => {
                const found = input.changes.get(change)!;
                return found.booked === true || hasBodyTelling(found);
            });
            if (blocked.length > 0) {
                problems.push({code: "invalid-transition", ref: {kind: "decision", id}, path: "status", message: `reopening needs ${blocked.join(", ")} to be un-booked and without body tellings`, detail: {changes: blocked}});
                continue;
            }
            for (const change of members) if (input.changes.get(change)!.certainty !== "idea") certainty.set(change, "idea");
            if (now.chosen !== undefined) cleared.push(id);
        }
    }
    return {certainty, cleared, problems};
}

/**
 * 几组拍的写入校验（model.md 输出 48，revisions.md 输出 31）：形状与归属（`invalid-candidates`）、选中的是哪一组
 * （`invalid-transition`）、候选拍的确定度要与决策状态相合（`candidate-certainty`）。`decisions` 与 `changes` 是写完（含本能力的
 * 派生改动）以后的；`written` 是请求写到的决策，`touched` 是请求写到或被本能力改过的变更。
 *
 * 只查与这次写入有关的：写到的决策整个查；没写到的决策只在它的候选拍被这次改动碰到时查那几拍的确定度。
 */
export function groupProblems(input: {
    readonly before: ReadonlyMap<string, Decision>;
    readonly decisions: ReadonlyMap<string, Decision>;
    readonly changes: ReadonlyMap<string, StoryChange>;
    readonly written: readonly string[];
    readonly touched: readonly string[];
}): Problem[] {
    const problems: Problem[] = [];
    const slots = groupSlots(input.decisions);
    for (const id of input.written) {
        const decision = input.decisions.get(id);
        if (decision === undefined) continue;
        const ref: ObjectRef = {kind: "decision", id};
        const previous = input.before.get(id);
        const invalid = (code: string, path: string, message: string): void => void problems.push({code, ref, path, message});
        if (decision.groups === undefined) {
            if (decision.chosen !== undefined) invalid("invalid-candidates", "chosen", "chosen goes with groups");
            continue;
        }
        if (decision.candidates !== undefined) invalid("invalid-candidates", "groups", "groups and candidates are mutually exclusive");
        if (decision.groups.length > MAX_DECISION_GROUPS) invalid("invalid-candidates", "groups", `more than ${String(MAX_DECISION_GROUPS)} groups`);
        const groupIds = new Set<string>();
        const previousMembers = new Set((previous?.groups ?? []).flatMap((group) => group.changes.map((change) => `${group.id}\u0000${change}`)));
        for (const [index, group] of decision.groups.entries()) {
            const path = `groups[${String(index)}]`;
            if (!isIdentifierName(group.id) || group.id.length > MAX_GROUP_ID) invalid("invalid-candidates", `${path}.id`, `group id "${group.id}" is not a valid identifier of at most ${String(MAX_GROUP_ID)} code units`);
            else if (groupIds.has(group.id)) invalid("invalid-candidates", `${path}.id`, `group id "${group.id}" is used twice`);
            groupIds.add(group.id);
            if (group.label.length > MAX_GROUP_LABEL) invalid("invalid-candidates", `${path}.label`, `label is longer than ${String(MAX_GROUP_LABEL)} code units`);
            if (group.changes.length < 1 || group.changes.length > MAX_GROUP_CHANGES) invalid("invalid-candidates", `${path}.changes`, `a group has 1 to ${String(MAX_GROUP_CHANGES)} changes`);
            for (const [at, change] of group.changes.entries()) {
                const where = `${path}.changes[${String(at)}]`;
                if ((slots.get(change)?.length ?? 0) > 1) {
                    invalid("invalid-candidates", where, `change "${change}" is in more than one group`);
                    continue;
                }
                const found = input.changes.get(change);
                if (found === undefined) continue;
                // 新加进该是设想的组的变更不是设想：写入者放错了候选。别的情形是确定度与状态不合，在下面报。
                const added = !previousMembers.has(`${group.id}\u0000${change}`);
                if (added && expectedCertainty(decision, group.id) === "idea" && found.certainty !== "idea") invalid("invalid-candidates", where, `change "${change}" must be an idea to be a candidate`);
            }
        }
        if (decision.status === "pending") {
            const lines = new Set(decision.groups.flatMap((group) => group.changes.flatMap((change) => (input.changes.has(change) ? [changeLine(input.changes.get(change)!)] : []))));
            if (lines.size > 1) invalid("invalid-candidates", "groups", "the changes of a pending decision must be on one world line");
        }
        if (decision.chosen !== undefined) {
            if (decision.status === "pending" || decision.status === "dropped") invalid("invalid-candidates", "chosen", `a ${decision.status} decision has no chosen group`);
            else if (!groupIds.has(decision.chosen)) invalid("invalid-transition", "chosen", `chosen "${decision.chosen}" is not a group of this decision`);
        }
    }
    // 确定度与决策状态相合：写到的决策的全部候选拍，加上这次碰到的、在某个决策里的变更。
    const checked = new Set<string>();
    const check = (change: string, slot: GroupSlot): void => {
        if (checked.has(change)) return;
        checked.add(change);
        const decision = input.decisions.get(slot.decision);
        const found = input.changes.get(change);
        if (decision === undefined || found === undefined || (slots.get(change)?.length ?? 0) > 1) return;
        const expected = expectedCertainty(decision, slot.group);
        if ((found.certainty === "idea") === (expected === "idea")) return;
        // 新加进组的、该是设想的变更已在上面按 `invalid-candidates` 报过。
        const previous = input.before.get(decision.id);
        const added = !(previous?.groups ?? []).some((group) => group.id === slot.group && group.changes.includes(change));
        if (added && expected === "idea" && input.written.includes(decision.id)) return;
        problems.push({code: "candidate-certainty", ref: {kind: "change", id: change}, path: "certainty", message: `change "${change}" is ${found.certainty === "idea" ? "an idea" : "defined"} but decision "${decision.id}" (${decision.status}) needs it ${expected === "idea" ? "to be an idea" : "to be defined"}`, detail: {decision: decision.id, group: slot.group}});
    };
    for (const id of input.written) for (const group of input.decisions.get(id)?.groups ?? []) for (const change of group.changes) check(change, {decision: id, group: group.id});
    for (const change of input.touched) for (const slot of slots.get(change) ?? []) check(change, slot);
    return problems;
}

/**
 * 同一个变更同时违反 `candidate-certainty` 与 `invalid-certainty`（例如把已记账的选中拍改成设想）时只报前者
 * （model.md 输出 48）：去掉同一个变更上的 `invalid-certainty`。
 */
export function dropShadowedCertainty(problems: readonly Problem[]): Problem[] {
    const candidates = new Set(problems.filter((problem) => problem.code === "candidate-certainty").map((problem) => problem.ref?.id));
    if (candidates.size === 0) return [...problems];
    return problems.filter((problem) => !(problem.code === "invalid-certainty" && problem.ref !== undefined && candidates.has(problem.ref.id)));
}
