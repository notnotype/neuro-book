/**
 * 预览的波及面（docs/specs/canon/worldlines.md 输出 10）：改分叉的参数、或改一条记录安放的线，是线的结构变更。预览另给出：
 * 哪些已存的子线记录因此越界、哪些计划在哪些线上变得看得到或看不到、哪些线上的计划进展变了、这些记录上有正文讲述的章。
 * 不存进修订：它只回答“这次改下去会怎样”，发布以后这些事实自己在待处理与读取里。
 */

import type {ObjectRef, Op} from "../core/schema";
import {definitionKey} from "../lines/affected";
import {linePending} from "../lines/pending";
import {lineTable, recordLine} from "../lines/table";
import {sameJson} from "../core/stable-json";
import type {World} from "./world";

export interface Blast {
    /** 这次让越界的已存记录（改前不越界）。 */
    readonly outOfBounds: readonly {readonly line: string; readonly ref: ObjectRef}[];
    /** 越界的记录上有正文讲述的章。 */
    readonly chapters: readonly string[];
}

/** 这次写入动了线的结构吗：哪条线的定义（含切口与触发处的位置）变了，或某条记录换了线。 */
function touchesLines(before: World, after: World, ops: readonly Op[]): boolean {
    const [old, now] = [lineTable(before.data, before.options.order), lineTable(after.data, after.options.order)];
    for (const id of new Set([...old.lines.keys(), ...now.lines.keys()])) if (!sameJson(definitionKey(old, id), definitionKey(now, id))) return true;
    return ops.some((op) => {
        if (op.kind === "chapters" || (op.ref.kind !== "change" && op.ref.kind !== "check")) return false;
        const [was, is] = [recordLine(before.data, op.ref.id), recordLine(after.data, op.ref.id)];
        // 新建与删除不换线；只有已有的记录改了所在的线才算。
        return was !== undefined && is !== undefined && was !== is;
    });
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

    const chapters = new Set<string>();
    for (const {ref} of outOfBounds) {
        const told = ref.kind === "change" ? after.data.changes.get(ref.id)?.told : ref.kind === "check" ? [after.data.checks.get(ref.id)!.told] : [];
        for (const telling of told ?? []) if (telling.source === "chapter" && telling.chapter !== undefined) chapters.add(telling.chapter);
    }
    return {outOfBounds, chapters: [...chapters].sort()};
}
