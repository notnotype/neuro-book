/**
 * 预览的波及面（docs/specs/canon/worldlines.md 输出 10、20）：改分叉的参数、改一条记录安放的线、或父线上一条变更的先后跨过某条子线
 * 的切口，是线的结构变更。预览另给出：哪些已存的子线记录因此越界、哪些变更进出哪些子线的共同过去、哪些前因变成指向子孙线或旁支线
 * （model.md 输出 39 的够不着的前因）、这些记录上有正文讲述的章；新建定了的分叉时另列父线视图里切口之后没讲的拍。
 * 不存进修订：它只回答“这次改下去会怎样”，发布以后这些事实自己在待处理与读取里。
 */

import type {ObjectRef, Op, StoryChange} from "../core/schema";
import {compareIds} from "../core/ids";
import {definitionKey} from "../lines/affected";
import {linePending} from "../lines/pending";
import {compareOrder, lineTable, recordLine, unreachableCause, type LineTable, type OrderPoint} from "../lines/table";
import {sameJson} from "../core/stable-json";
import type {World} from "./world";

export interface Blast {
    /** 这次让越界的已存记录（改前不越界）。 */
    readonly outOfBounds: readonly {readonly line: string; readonly ref: ObjectRef}[];
    /**
     * 这次进出子线共同过去的变更（改前改后这条线都在、变更改前改后都在）：`in` 为进入，`out` 为离开。线本身是这次新建或去掉的
     * 不列（那是整条线的事，新建时看 `untold`）。
     */
    readonly sharedPast: readonly {readonly line: string; readonly change: string; readonly now: "in" | "out"}[];
    /** 这次让前因变成指向子孙线或旁支线的因果边（改前够得着或不判）：`change` 是后果，`cause` 是前因。 */
    readonly unreachable: readonly {readonly change: string; readonly cause: string}[];
    /**
     * 这次新建的定了的分叉（输出 20）：父线视图里先后晚于切口、没有一条带章的讲述的剧情变更，按先后排。不论确定度与记没记账。
     * 子线只继承切口之前，要沿用这些的由写入者另写成子线上的设想拍，本能力不复制。
     */
    readonly untold: readonly {readonly line: string; readonly changes: readonly string[]}[];
    /** 上面这些记录上有正文讲述的章。 */
    readonly chapters: readonly string[];
}

/** 这次写入动了线的结构吗：哪条线的定义（含切口与触发处的位置）变了，某条记录换了线，或某条已有的变更的先后跨过了某条线的切口。 */
function touchesLines(before: World, after: World, ops: readonly Op[]): boolean {
    const [old, now] = [lineTable(before.data, before.options.order), lineTable(after.data, after.options.order)];
    for (const id of new Set([...old.lines.keys(), ...now.lines.keys()])) if (!sameJson(definitionKey(old, id), definitionKey(now, id))) return true;
    const lines = [...new Set([...old.lines.keys(), ...now.lines.keys()])];
    return ops.some((op) => {
        if (op.kind === "chapters" || (op.ref.kind !== "change" && op.ref.kind !== "check")) return false;
        const [was, is] = [recordLine(before.data, op.ref.id), recordLine(after.data, op.ref.id)];
        // 新建与删除不换线；只有已有的记录改了所在的线才算。
        if (was === undefined || is === undefined) return false;
        return was !== is || lines.some((line) => old.visible(line, op.ref.id) !== now.visible(line, op.ref.id));
    });
}

/** 这次新建的定了的分叉定义的线：改前没有、改后有。 */
function createdLines(old: LineTable, now: LineTable): string[] {
    return [...now.lines.keys()].filter((line) => !old.lines.has(line)).sort(compareIds);
}

export function blastRadius(before: World, after: World, ops: readonly Op[]): Blast | null {
    if (!touchesLines(before, after, ops)) return null;
    const order = after.options.order;
    const [old, now] = [lineTable(before.data, before.options.order), lineTable(after.data, order)];
    const lineIds = [...new Set([...old.lines.keys(), ...now.lines.keys()])].sort();

    const outBefore = new Set<string>();
    for (const line of lineIds) for (const item of linePending(before.data, before.options.order, line)) if (item.kind === "line-out-of-bounds") outBefore.add(`${item.line}|${item.ref.kind}:${item.ref.id}`);
    const outOfBounds: {line: string; ref: ObjectRef}[] = [];
    for (const line of lineIds) {
        for (const item of linePending(after.data, order, line)) if (item.kind === "line-out-of-bounds" && !outBefore.has(`${item.line}|${item.ref.kind}:${item.ref.id}`) && !outOfBounds.some((seen) => seen.line === item.line && seen.ref.id === item.ref.id)) outOfBounds.push({line: item.line, ref: item.ref});
    }

    // 进出共同过去：线两边都在、可建，变更两边都在，不在这条线自己的名下（自己的记录只有越不越界）。
    const sharedPast: {line: string; change: string; now: "in" | "out"}[] = [];
    for (const line of lineIds) {
        if (old.lines.get(line)?.unbuildable !== null || now.lines.get(line)?.unbuildable !== null || old.lines.get(line) === undefined || now.lines.get(line) === undefined) continue;
        for (const id of after.data.changes.keys()) {
            if (!before.data.changes.has(id) || recordLine(after.data, id) === line) continue;
            const [was, is] = [old.visible(line, id), now.visible(line, id)];
            if (was !== is) sharedPast.push({line, change: id, now: is ? "in" : "out"});
        }
    }
    sharedPast.sort((a, b) => compareIds(a.line, b.line) || compareIds(a.change, b.change));

    // 前因变成够不着：后果与前因两边都在、这次才够不着的边。
    const unreachable: {change: string; cause: string}[] = [];
    for (const effect of after.data.changes.values()) {
        for (const {change: cause} of effect.causedBy ?? []) {
            const target = after.data.changes.get(cause);
            if (target === undefined || !unreachableCause(now, recordLine(after.data, effect.id)!, recordLine(after.data, cause)!, cause)) continue;
            const [was, wasCause] = [before.data.changes.get(effect.id), before.data.changes.get(cause)];
            if (was === undefined || wasCause === undefined || unreachableCause(old, recordLine(before.data, effect.id)!, recordLine(before.data, cause)!, cause)) continue;
            unreachable.push({change: effect.id, cause});
        }
    }
    unreachable.sort((a, b) => compareIds(a.change, b.change) || compareIds(a.cause, b.cause));

    // 新建定了的分叉：父线视图里先后晚于切口、没有带章讲述的变更（输出 20）。
    const untold: {line: string; changes: string[]}[] = [];
    for (const line of createdLines(old, now)) {
        const entry = now.lines.get(line)!;
        if (entry.unbuildable !== null) continue;
        const cut = now.point(entry.fork.fork.cut)!;
        const found: {id: string; point: OrderPoint}[] = [];
        for (const change of after.data.changes.values()) {
            // 分叉记录（这次新建的与父线上别的）不是能带到子线上的拍。
            if (change.nature === "fork" || !now.visible(entry.parent, change.id)) continue;
            const point = now.point(change.id);
            if (point === null || compareOrder(point, cut) <= 0) continue;
            if (change.told.some((telling) => telling.chapter !== undefined)) continue;
            found.push({id: change.id, point});
        }
        found.sort((a, b) => compareOrder(a.point, b.point));
        untold.push({line, changes: found.map((item) => item.id)});
    }

    const chapters = new Set<string>();
    const seen = new Set<string>();
    const mention = (id: string): void => {
        if (seen.has(id)) return;
        seen.add(id);
        const change: StoryChange | undefined = after.data.changes.get(id);
        const told = change !== undefined ? change.told : after.data.checks.has(id) ? [after.data.checks.get(id)!.told] : [];
        for (const telling of told) if (telling.source === "chapter" && telling.chapter !== undefined) chapters.add(telling.chapter);
    };
    for (const {ref} of outOfBounds) mention(ref.id);
    for (const item of sharedPast) mention(item.change);
    for (const item of unreachable) mention(item.change);
    return {outOfBounds, sharedPast, unreachable, untold, chapters: [...chapters].sort()};
}
