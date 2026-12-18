/**
 * 讲述的写入（docs/specs/canon/revisions.md 输出 30）：写入请求里的讲述在形状校验之前先过这一步——来源只能从细纲转正文、
 * 不带 id 的正文讲述并入同章恰好一条原样留着的细纲讲述、没给 `order`（章里第几）的讲述排进它所在的章。
 *
 * 排进一章会让同章后面的讲述的 `order` 各加一，那些讲述可能属于别的变更：它们在 `shifts` 里返回，由调用方走 `#derive` 改，
 * 这次请求自己写的变更直接改在返回的请求里。
 *
 * 读取位置的讲述（`edge`，revisions.md 输出 8、30）只由就地改、记一笔、一次改几处写下（`readingTellings`）：新写的排“本章最后”
 * （末尾位置）或“本章已有的 `edge` 为 `start` 的讲述之后、别的之前”（开头位置）；别的请求新写、或改已有这类讲述的 `edge`、来源、章、
 * `anchor`，都拒收（`invalid-telling`）。
 */

import {MAX_TELLING_ORDER} from "../core/limits";
import type {ChapterOrder} from "../core/position";
import type {Mark, Telling, WriteRequest} from "../core/schema";
import {sameJson} from "../core/stable-json";
import type {WorldData} from "../engine/types";
import {compareOccurrences, type Occurrence, type TellingLocator} from "./tellings";
import type {Problem} from "./world";

export interface TellingWrites {
    readonly request: WriteRequest;
    /** 不在请求里、`order` 被顺延的变更：变更 id 到新的 `told`。 */
    readonly shifts: ReadonlyMap<string, readonly Telling[]>;
}

/** 草稿里的讲述：新的没有 id。 */
type Draft = Omit<Telling, "id"> & {id?: string};

interface Member {
    /** 讲述所在的变更。 */
    readonly change: string;
    /** 就地改它的 `order`：请求里的草稿对象，或不在请求里的变更 `told` 的副本里的那一条。 */
    readonly telling: Draft;
    order: number;
    readonly occurrence: Occurrence | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 标注合并：同一种类两边都有时取新的，别的种类两边的都留（输出 30）。 */
function mergeMarks(old: readonly Mark[] | undefined, fresh: readonly Mark[] | undefined): readonly Mark[] | undefined {
    if (old === undefined && fresh === undefined) return undefined;
    const kinds = new Set((fresh ?? []).map((mark) => mark.kind));
    return [...(old ?? []).filter((mark) => !kinds.has(mark.kind)), ...(fresh ?? [])];
}

export function writeTellings(data: WorldData, order: ChapterOrder, locator: TellingLocator, request: WriteRequest, readingTellings = false): TellingWrites | {readonly problems: Problem[]} {
    const problems: Problem[] = [];
    // 请求里写变更的 put 的副本：就地改，不动调用方的对象。
    const puts = request.puts.map((put) => (put.ref.kind === "change" && isRecord(put.after) && Array.isArray(put.after.told) ? {...put, after: structuredClone(put.after)} : put));
    const wanted: {change: string; telling: Draft; path: string}[] = [];
    const placed: {change: string; telling: Draft; path: string}[] = [];

    for (const put of puts) {
        if (put.ref.kind !== "change" || !isRecord(put.after) || !Array.isArray(put.after.told)) continue;
        const told = put.after.told as Draft[];
        const previous = data.changes.get(put.ref.id)?.told ?? [];
        const before = new Map(previous.map((telling) => [telling.id, telling]));
        const fail = (code: string, index: number, message: string, reason?: string, detail?: readonly string[]) => problems.push({code, ref: put.ref, path: `told[${String(index)}]`, message, ...(reason === undefined ? {} : {reason}), ...(detail === undefined ? {} : {detail})});
        // 来源与章的规则只管已经存在的讲述（有 id 且在旧的变更上）。
        for (const [index, telling] of told.entries()) {
            if (!isRecord(telling)) continue;
            if (typeof telling.order === "number" && telling.order > MAX_TELLING_ORDER) fail("invalid-telling", index, `order ${String(telling.order)} is above ${String(MAX_TELLING_ORDER)}`, "order-out-of-range");
            const old = telling.id === undefined ? undefined : before.get(telling.id);
            if (old === undefined) {
                if (telling.edge !== undefined && !readingTellings) fail("invalid-telling", index, "a telling with an edge is only written by the in-place edits of the reading position", "reading-telling-forbidden");
                continue;
            }
            if (old.edge !== telling.edge || (old.edge !== undefined && (old.source !== telling.source || old.chapter !== telling.chapter || old.anchor !== telling.anchor))) {
                fail("invalid-telling", index, "the edge, source, chapter and anchor of a reading-position telling cannot be changed", "reading-telling-changed");
                continue;
            }
            if (old.source !== telling.source) {
                if (!(old.source === "outline" && telling.source === "chapter" && old.chapter === telling.chapter)) fail("invalid-telling", index, `a telling's source can only change from outline to chapter in the same chapter (was ${old.source}, now ${telling.source})`, "source-change");
            } else if (telling.source === "chapter" && old.chapter !== telling.chapter) fail("invalid-telling", index, "a chapter telling cannot move to another chapter", "written-telling-moved");
        }
        // 不带 id 的正文讲述并入同章恰好一条原样留着的细纲讲述。
        for (let index = 0; index < told.length; index += 1) {
            const fresh = told[index]!;
            if (!isRecord(fresh) || fresh.id !== undefined || fresh.source !== "chapter" || fresh.chapter === undefined) continue;
            const candidates = told.flatMap((telling, position) => (isRecord(telling) && telling.id !== undefined && telling.source === "outline" && telling.chapter === fresh.chapter && sameJson(before.get(telling.id), telling) ? [position] : []));
            if (candidates.length === 0) continue;
            if (candidates.length > 1) {
                fail("telling-ambiguous", index, `the chapter has ${String(candidates.length)} outline tellings to merge into; give the id of the one to turn into this telling`, undefined, candidates.map((position) => told[position]!.id!));
                continue;
            }
            const outlineIndex = candidates[0]!;
            const outline = told[outlineIndex]!;
            const marks = mergeMarks(outline.marks, fresh.marks);
            const merged: Draft = {...fresh, id: outline.id!, ...(outline.order === undefined ? {} : {order: outline.order}), ...(marks === undefined ? {} : {marks: [...marks]})};
            if (marks === undefined) delete merged.marks;
            told[outlineIndex] = merged;
            told.splice(index, 1);
            index -= 1;
        }
        for (const [index, telling] of told.entries()) {
            if (!isRecord(telling) || typeof telling.chapter !== "string") continue;
            if (telling.id === undefined && telling.order === undefined && (telling.edge === undefined || readingTellings)) {
                wanted.push({change: put.ref.id, telling, path: `told[${String(index)}]`});
            } else if (typeof telling.order === "number" && Number.isInteger(telling.order) && telling.order >= 1 && telling.order <= MAX_TELLING_ORDER) {
                const old = telling.id === undefined ? undefined : before.get(telling.id);
                if (old === undefined || old.chapter !== telling.chapter || old.order !== telling.order) {
                    placed.push({change: put.ref.id, telling, path: `told[${String(index)}]`});
                }
            }
        }
    }
    if (problems.length > 0) return {problems};
    if (wanted.length === 0 && placed.length === 0) return {request: {...request, puts}, shifts: new Map()};

    // 每章的现有讲述（含读取位置的讲述：它们与正文、细纲同在一条章里第几的序列上），请求里写的变更用请求里的那一份。
    const written = new Map<string, readonly Draft[]>();
    for (const put of puts) if (put.ref.kind === "change" && isRecord(put.after) && Array.isArray(put.after.told)) written.set(put.ref.id, put.after.told as Draft[]);
    const pending = new Set<Draft>(wanted.map((item) => item.telling));
    const copies = new Map<string, Telling[]>();
    const members = new Map<string, Member[]>();
    const membersOf = (chapter: string): Member[] => {
        let found = members.get(chapter);
        if (found !== undefined) return found;
        found = [];
        const add = (change: string, telling: Draft) => {
            // 还没排的新讲述不是成员：它们按各自的次序一个个排进来。
            if (telling.chapter !== chapter || pending.has(telling)) return;
            const located = telling.source === "chapter" ? locator.locate(telling as Telling) : undefined;
            found!.push({change, telling, order: telling.order ?? 0, occurrence: located?.kind === "found" ? located.occurrence : null});
        };
        for (const [id, change] of data.changes) {
            const mine = written.get(id);
            if (mine !== undefined) {
                for (const telling of mine) add(id, telling);
                continue;
            }
            // 不在请求里的变更：先取副本，要改 `order` 时改副本。
            if (!change.told.some((telling) => telling.chapter === chapter)) continue;
            let copy = copies.get(id);
            if (copy === undefined) {
                copy = structuredClone([...change.told]);
                copies.set(id, copy);
            }
            for (const telling of copy) add(id, telling);
        }
        // 请求里新建的变更（旧世界里没有）。
        for (const [id, told] of written) if (!data.changes.has(id)) for (const telling of told) add(id, telling);
        members.set(chapter, found);
        return found;
    };

    const touched = new Set<string>();
    // 这次请求显式给了 `order`（新建、换章或改了 `order`）与同章没动 `order` 的讲述撞号时，后者从撞处起依次后移并保持彼此先后。
    if (placed.length > 0) {
        const placedSet = new Set<Draft>(placed.map((item) => item.telling));
        const byChapter = new Map<string, typeof placed>();
        for (const item of placed) {
            const chapter = item.telling.chapter!;
            const group = byChapter.get(chapter);
            if (group === undefined) byChapter.set(chapter, [item]);
            else group.push(item);
        }
        for (const [chapter, group] of byChapter) {
            const explicitOrders = new Set<number>(group.map((item) => item.telling.order!));
            const unmoved = membersOf(chapter).filter((member) => !placedSet.has(member.telling)).sort((a, b) => a.order - b.order);
            let floor = -Infinity;
            for (const member of unmoved) {
                if (!explicitOrders.has(member.order) && member.order >= floor) {
                    floor = -Infinity;
                    continue;
                }
                let next = Math.max(member.order, floor);
                while (explicitOrders.has(next)) next += 1;
                member.order = next;
                member.telling.order = next;
                touched.add(member.change);
                floor = next + 1;
                if (next > MAX_TELLING_ORDER) {
                    const cause = group[0]!;
                    problems.push({code: "invalid-telling", ref: {kind: "change", id: cause.change}, path: cause.path, message: `order ${String(next)} is above ${String(MAX_TELLING_ORDER)}`, reason: "order-out-of-range"});
                }
            }
        }
    }
    for (const item of wanted) {
        const chapter = item.telling.chapter!;
        const list = membersOf(chapter);
        const located = item.telling.source === "chapter" ? locator.locate(item.telling as Telling) : undefined;
        let next: number;
        // 本章已有的 `edge` 为 `start` 的读取位置讲述总排在别的讲述前面（revisions.md 输出 30）。
        const afterStarts = list.reduce((max, member) => (member.telling.edge === "start" ? Math.max(max, member.order) : max), 0) + 1;
        if (item.telling.edge === "end") next = list.reduce((max, member) => Math.max(max, member.order), 0) + 1;
        else if (item.telling.edge === "start") next = afterStarts;
        else if (located?.kind === "found") {
            // 发生点在它之前的最后一条能定位的正文讲述之后；没有这样的讲述时排在这一章最前。
            let previous: Member | undefined;
            for (const member of list) {
                if (member.occurrence === null || compareOccurrences(order, member.occurrence, located.occurrence) > 0) continue;
                if (previous === undefined || member.order >= previous.order) previous = member;
            }
            next = previous === undefined ? afterStarts : previous.order + 1;
        } else {
            next = list.reduce((max, member) => Math.max(max, member.order), 0) + 1;
        }
        for (const member of list) {
            if (member.order < next) continue;
            member.order += 1;
            member.telling.order = member.order;
            touched.add(member.change);
            if (member.order > MAX_TELLING_ORDER) problems.push({code: "invalid-telling", ref: {kind: "change", id: item.change}, path: item.path, message: `order ${String(member.order)} is above ${String(MAX_TELLING_ORDER)}`, reason: "order-out-of-range"});
        }
        if (next > MAX_TELLING_ORDER) problems.push({code: "invalid-telling", ref: {kind: "change", id: item.change}, path: item.path, message: `order ${String(next)} is above ${String(MAX_TELLING_ORDER)}`, reason: "order-out-of-range"});
        item.telling.order = next;
        pending.delete(item.telling);
        list.push({change: item.change, telling: item.telling, order: next, occurrence: located?.kind === "found" ? located.occurrence : null});
        touched.add(item.change);
    }
    if (problems.length > 0) return {problems};
    const shifts = new Map<string, readonly Telling[]>();
    for (const id of touched) {
        const copy = copies.get(id);
        if (copy !== undefined && !written.has(id)) shifts.set(id, copy);
    }
    return {request: {...request, puts}, shifts};
}
