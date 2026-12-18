/**
 * 分叉的校验与缺省带什么（docs/specs/canon/worldlines.md 输出 7、14、18）。
 *
 * 校验只查这次新写或改过的定了的分叉（设想的分叉不定义线，不查），另查这次改动有没有让已有的线变得不可建（挪动、去掉先后、换线、
 * 改成设想让切口或触发处不合规定）。带过去的
 * 地址在切口处存不存在，要父线的引擎回答：调用方传 `slotAfter`，父线没有引擎可问时返回 undefined，这一项不查。
 */

import {gapProblem, type Calendar} from "@notnotype/nb-time";

import type {ComponentRegistry} from "../components/registry";
import {addressKey, parsePath} from "../core/address";
import type {Address, Fork, ObjectRef, StoryChange} from "../core/schema";
import type {CarrySlot, WorldData} from "../engine/types";
import {changeLine, compareOrder, lineTable, MAIN_LINE, type LineTable} from "../lines/table";
import type {ChapterOrder} from "../core/position";
import {fieldsOf} from "./references";
import type {Problem} from "./world";
import {sameJson} from "../core/stable-json";

export interface ForkCheckInput {
    readonly before: WorldData;
    readonly after: WorldData;
    readonly order: ChapterOrder;
    readonly registry: ComponentRegistry;
    readonly calendar: Calendar;
    /** 这次新写或改过的剧情变更。 */
    readonly changed: readonly string[];
    /** 这次请求新发的线 id（临时线 id 换成的）。 */
    readonly issuedLines: ReadonlySet<string>;
    /** 父线 `line` 上，全序不晚于 `change` 那一刻一个地址的原始状态；那条线没有引擎可问时为 undefined。 */
    readonly slotAfter: (line: string, change: string, at: Address) => CarrySlot | null | undefined;
}

export function forkProblems(input: ForkCheckInput): Problem[] {
    const {before, after, order} = input;
    const table = lineTable(after, order);
    const earlier = lineTable(before, order);
    const problems: Problem[] = [];
    // 同一个请求里两条已写分叉不能占同一个线 id（临时线 id 只发一个号，线表对重复定义只认最早写下的，另一条会静默没有效果）。
    const claimed = new Map<string, string>();
    for (const id of input.changed) {
        const change = after.changes.get(id);
        if (change === undefined) continue;
        if (change.fork !== undefined && change.certainty !== "idea" && change.status !== "undone") {
            const other = claimed.get(change.fork.line);
            if (other !== undefined) problems.push({code: "line-taken", ref: {kind: "change", id}, path: "fork.line", message: `world line "${change.fork.line}" is already defined by ${other} in this request`});
            else claimed.set(change.fork.line, id);
        }
        const ref: ObjectRef = {kind: "change", id};
        // `line-taken` 是 validation-failed 里单独的码（worldlines 失败表），其余是 invalid-fork。
        const fail = (path: string, message: string, code = "invalid-fork") => problems.push({code, ref, path, message});
        if (change.nature !== "fork" && change.fork === undefined) continue;
        if (change.nature !== "fork" || change.fork === undefined) {
            fail(change.fork === undefined ? "fork" : "nature", "a fork is a story change with nature \"fork\" and a fork record");
            continue;
        }
        if (change.patches.length > 0) fail("patches", "a fork has no patches");
        // 设想的分叉不定义线，也不查这些（worldlines.md 输出 14）。
        if (change.certainty === "idea") continue;
        forkRecordProblems(change as StoryChange & {fork: Fork}, input, table, earlier, fail);
    }
    // 让已有的线变得不可建的改动（输出 18）：这次之前可建、之后不可建，报在定义它的分叉上。
    for (const [line, entry] of table.lines) {
        if (entry.unbuildable === null || earlier.lines.get(line)?.unbuildable !== null) continue;
        if (earlier.lines.get(line) === undefined) continue;
        problems.push({code: "invalid-fork", ref: {kind: "change", id: entry.fork.id}, path: "fork", message: `this write makes world line "${line}" unbuildable (${entry.unbuildable})`});
    }
    for (const entry of table.lines.values()) {
        const {endAt, cut, trigger} = entry.fork.fork;
        // 结束点去掉先后（输出 14）。
        if (endAt !== undefined && input.changed.includes(endAt) && table.point(endAt) === null) problems.push({code: "invalid-fork", ref: {kind: "change", id: endAt}, path: "at", message: `the end of world line "${entry.id}" must stay ordered`});
        // 切口、触发处改成设想（输出 14）：线表只看有没有先后与看不看得到，设想的变更仍满足，所以单独查；分叉自己这次也改了的，
        // 已按新写的规则查过。
        if (input.changed.includes(entry.fork.id)) continue;
        for (const [path, id] of [["fork.cut", cut], ["fork.trigger", trigger]] as const) {
            if (id === undefined || !input.changed.includes(id) || after.changes.get(id)?.certainty !== "idea" || before.changes.get(id)?.certainty === "idea") continue;
            problems.push({code: "invalid-fork", ref: {kind: "change", id: entry.fork.id}, path, message: `this write turns the ${path === "fork.cut" ? "cut" : "trigger"} of world line "${entry.id}" into an idea`});
        }
    }
    return problems;
}

function forkRecordProblems(change: StoryChange & {fork: Fork}, input: ForkCheckInput, table: LineTable, earlier: LineTable, fail: (path: string, message: string, code?: string) => void): void {
    const {fork} = change;
    const {after} = input;
    // 父线要存在，分叉安放在父线上。
    if (fork.parent !== MAIN_LINE && !table.exists(fork.parent)) fail("fork.parent", `parent line "${fork.parent}" does not exist`);
    if (changeLine(change) !== fork.parent) fail("line", "a fork is placed on its parent line");
    // 线 id：这次新发的，或者原来就是这条分叉的（输出 14）。
    const previous = input.before.changes.get(change.id)?.fork;
    if (fork.line === MAIN_LINE) fail("fork.line", "the main line is not defined by a fork");
    else if (!input.issuedLines.has(fork.line) && previous?.line !== fork.line) {
        // 线已经由一条定了的分叉定义时不再用同一个线 id：第二条的切口与带过去的地址没有任何效果，等于静默忽略（输出 14）。设想的分叉
        // 不定义线，所以改成定了之前不占线 id。
        if (earlier.lines.has(fork.line)) fail("fork.line", `world line "${fork.line}" is taken`, "line-taken");
        else fail("fork.line", "a new world line needs a tmp: id");
    }
    // 切口与触发处：父线视图里定了、有先后的剧情变更；触发处只有回溯能有、按全序晚于切口（输出 14、DS 3）。
    const written = (id: string) => {
        const target = after.changes.get(id);
        return target !== undefined && target.certainty !== "idea";
    };
    const cut = table.point(fork.cut);
    if (!written(fork.cut) || cut === null || !table.visible(fork.parent, fork.cut)) fail("fork.cut", "the cut must be a decided story change with an order in the parent line's view");
    if (fork.trigger !== undefined) {
        const trigger = table.point(fork.trigger);
        if (fork.type !== "rollback") fail("fork.trigger", "only a rollback has a trigger");
        else if (!written(fork.trigger) || trigger === null || !table.visible(fork.parent, fork.trigger)) fail("fork.trigger", "the trigger must be a decided story change with an order in the parent line's view");
        else if (cut !== null && compareOrder(trigger, cut) <= 0) fail("fork.trigger", "the trigger must come after the cut");
    }
    if (fork.back !== undefined) {
        if (fork.trigger === undefined) fail("fork.back", "back needs a trigger");
        const problem = gapProblem(fork.back, input.calendar);
        if (problem !== null) fail("fork.back", problem);
    }
    // 分叉安放的位置：回溯不早于触发处，其余晚于切口。
    const self = table.point(change.id);
    // 分叉没有先后时不查位置（worldlines.md 输出 14）。
    const rollback = fork.type === "rollback" && fork.trigger !== undefined;
    const bound = rollback ? table.point(fork.trigger!) : cut;
    if (self !== null && bound !== null && (rollback ? compareOrder(self, bound) < 0 : compareOrder(self, bound) <= 0)) fail("at", rollback ? "a rollback is placed no earlier than its trigger" : "a fork is placed after its cut");
    // 结束点。
    if ((fork.end === "return" || fork.end === "stop") && fork.endAt === undefined) fail("fork.endAt", "a line that returns or stops needs endAt");
    if (fork.endAt !== undefined) {
        const end = after.changes.get(fork.endAt);
        if (end === undefined || changeLine(end) !== fork.line || table.point(fork.endAt) === null) fail("fork.endAt", "endAt must be a scheduled record on this line");
    }
    // 带过去的地址：在切口处存在的条目上声明过的字段或列表，不重复（输出 14）。原样留着的不重查“声明过”：带着的实例字段后来被
    // 去掉时，这条分叉还要能改别的地方（canon/revisions.md 输出 3）。前提同补丁那一侧（`keptAsWritten`）。
    const kept = new Set((keptAsWritten(input.before.changes.get(change.id), change) ? previous?.carry ?? [] : []).map((address) => addressKey(address)));
    const seen = new Set<string>();
    for (const [index, address] of (fork.carry ?? []).entries()) {
        const path = `fork.carry[${String(index)}]`;
        const key = addressKey(address);
        if (seen.has(key)) fail(path, "carry lists an address twice");
        seen.add(key);
        const parsed = parsePath(address.path);
        const entry = after.entries.get(address.entry);
        if (parsed === null || parsed.root !== "namespace" || parsed.element !== undefined || parsed.sub !== undefined) {
            fail(path, "carry names a field or a list, not an element or its sub-field");
            continue;
        }
        if (!kept.has(key) && (entry === undefined || fieldsOf(input.registry, entry, parsed.namespace)?.some((field) => field.id === parsed.field) !== true)) {
            fail(path, "carry names a declared field of an existing entry");
            continue;
        }
        if (cut !== null && input.slotAfter(fork.parent, fork.cut, address) === null) fail(path, "the carried entry does not exist at the cut");
    }
}

/**
 * 写入回溯分叉时没给 `carry` 的缺省（输出 7）：`who` 身上各命名空间里声明了 `carry: true` 的字段与列表，在切口处存在的才补；
 * 父线没有引擎可问时不补。别的种类、没有 `who` 时为空。
 */
/**
 * 写入前这条变更就是定了、生效的，先后与所在的线都没变；分叉另要求切口与父线没变（revisions.md 输出 3、17）。只有这样，它身上
 * 原样留着的补丁与 `carry` 才算“原样留着”：待定转生效、设想改成定了、挪了先后都按新写的查。
 */
export function keptAsWritten(previous: StoryChange | undefined, change: StoryChange): boolean {
    if (previous === undefined || previous.certainty === "idea" || previous.status !== "active" || previous.at !== change.at || previous.line !== change.line) return false;
    if (change.fork === undefined) return true;
    return previous.fork !== undefined && previous.fork.parent === change.fork.parent && sameJson(previous.fork.cut, change.fork.cut);
}

export function defaultCarry(fork: Fork, data: WorldData, registry: ComponentRegistry, slotAfter: ForkCheckInput["slotAfter"]): Address[] {
    if (fork.type !== "rollback" || fork.who === undefined) return [];
    const who = data.entries.get(fork.who);
    if (who === undefined) return [];
    const carried: Address[] = [];
    for (const namespace of Object.keys(who.init.data).sort()) {
        for (const field of fieldsOf(registry, who, namespace) ?? []) {
            if (field.carry !== true) continue;
            const address = {entry: who.id, path: `${namespace}.${field.id}`};
            const slot = slotAfter(fork.parent, fork.cut, address);
            if (slot !== null && slot !== undefined) carried.push(address);
        }
    }
    return carried;
}
