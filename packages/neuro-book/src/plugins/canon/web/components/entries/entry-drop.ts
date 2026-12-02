/**
 * 设定树的落点规则（docs/specs/canon/author-ui.md 输出 61）：拖着一个条目、指针在某一行或树下的空白时，放下会把它放到哪里。纯函数，
 * 输入是树此刻的行（`entryRows` 拍平的）与各层读到的条目（按内核的顺序，含已删除的）；手势、反馈的像素与提交都不在这里。
 *
 * 放到哪里写成内核 `place` 写入的三项：上级、分组、排在哪个同级之后。内核的“同级”只看上级（不看分组），按 `order` 排；树的根这一层
 * 再按分组归拢（分组按它第一个条目出现的先后）。所以“排在谁之后”都按各层读到的原始顺序算，不按树上看到的顺序：
 *
 * - 放到一个条目之后：就是它。它已删除（内核不把已删除的算进同级，拿它当锚点会被拒）或就是被拖的那个时，取原始顺序里它前面最近的
 *   一个能用的；没有就是最前（`null`）。
 * - 放到一组之后、根这一层不分组的位置：要排在下一个根层元素的第一个条目之前（下一个是分组时是那组在原始顺序里的第一个），
 *   才会出现在这一组与下一个元素之间。
 * - 放成一组或一个条目的第一项：排在那组（那个条目下面）原来第一项之前。
 *
 * 一层只读到前几页时，这些都只按读到的算：没读到的同级原来在读到的之后，还在之后。
 */

import {depthAt} from "@notnotype/nb-tree";

import {FOLDER_PREFIX, ROOT_LAYER} from "./entry-tree";
import type {EntryTreeLayer, EntryTreeRow} from "./entry-tree";

/** 一次 `place` 写入要的：`folder` 不写是不改分组；`after` 不写是上级变了排在最后、上级没变不动顺序，`null` 是最前。 */
export interface EntryPlacement {
    readonly entry: string;
    readonly parent: string | null;
    readonly folder?: string;
    readonly after?: string | null;
}

/** 插入线：画在 `row` 那一行的下沿，起点缩进到第 `depth` 层。 */
export interface EntryDropLine {
    readonly row: string;
    readonly depth: number;
}

export type EntryDropAction =
    | {readonly kind: "none"}
    /** 成为 `target` 的子条目，排在最后。 */
    | {readonly kind: "into"; readonly target: string; readonly placement: EntryPlacement}
    /** 移到根这一层的分组 `title`（分组行 `target`），排在最后。 */
    | {readonly kind: "folder"; readonly target: string; readonly title: string; readonly placement: EntryPlacement}
    /**
     * 放到两行之间：`band` 是放进的那一层的上级行（分组行或条目；根这一层不分组时为 null），`anchor` 是拖影上说的“放在谁后面、
     * 前面”。
     */
    | {readonly kind: "place"; readonly placement: EntryPlacement; readonly band: string | null; readonly line: EntryDropLine; readonly anchor: {readonly id: string; readonly side: "before" | "after"}};

/** 指针下的目标：一行（指针在行里的纵向比例与相对行左边的横向像素），或树里最后一行之下的空白。 */
export type EntryDropOver =
    | {readonly kind: "row"; readonly id: string; readonly offset: number; readonly x: number}
    | {readonly kind: "blank"};

export const NO_DROP: EntryDropAction = {kind: "none"};

/** 放下时比较的键：只含写入的三项，插入线与拖影的字只用来画。 */
export function entryDropKey(action: EntryDropAction): string | null {
    if (action.kind === "none") return null;
    const {parent, folder, after} = action.placement;
    return JSON.stringify([parent, folder ?? null, after === undefined ? "last" : after]);
}

/** 条目行分上中下三段（各四分之一、二分之一、四分之一），中段是放进它；分组行同样，中段是移到这个分组。 */
const middle = (offset: number): boolean => offset >= 0.25 && offset <= 0.75;

/** 行的上级在内核里是谁：根这一层的成员挂在分组行下面，内核里它们的上级是 null。 */
const realParent = (row: EntryTreeRow): string | null => (row.parent === null || row.parent.startsWith(FOLDER_PREFIX) ? null : row.parent);

export function entryDrop(source: string, rows: ReadonlyArray<EntryTreeRow>, layers: Readonly<Record<string, EntryTreeLayer>>, over: EntryDropOver): EntryDropAction {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const moving = byId.get(source);
    if (moving === undefined || moving.kind !== "entry" || moving.item.deleted) return NO_DROP;

    /** 一层在原始顺序里能当锚点的条目：没删除、不是被拖的那个。 */
    const raw = (parent: string | null) => layers[parent ?? ROOT_LAYER]?.items ?? [];
    const usable = (item: {readonly id: string; readonly deleted: boolean}): boolean => !item.deleted && item.id !== source;
    /** `id` 之前（`including` 时含它自己）最近的能用的一个；没有时 null（最前）。 */
    const nearestUpTo = (parent: string | null, id: string, including: boolean): string | null => {
        const items = raw(parent);
        const at = items.findIndex((item) => item.id === id);
        const upTo = at < 0 ? items.length : including ? at + 1 : at;
        return items.slice(0, upTo).findLast(usable)?.id ?? null;
    };
    const last = (parent: string | null): string | null => raw(parent).findLast(usable)?.id ?? null;
    const firstOfFolder = (title: string): string | undefined => raw(null).find((item) => item.folder === title)?.id;

    // 被拖的条目现在在哪：上级、分组、原始顺序里排在谁之后。三项都不变的放法是原地放下，没有落点。
    const from = {parent: realParent(moving), folder: moving.item.folder, after: nearestUpTo(realParent(moving), source, false)};
    /** 上级是被拖的条目自己或它的下层、或已删除：不能放。 */
    const badParent = (parent: string | null): boolean => {
        if (parent === null) return false;
        const row = byId.get(parent);
        if (row?.kind === "entry" && row.item.deleted) return true;
        for (let at: string | null = parent; at !== null; at = byId.get(at)?.parent ?? null) if (at === source) return true;
        return false;
    };
    const unchanged = (placement: EntryPlacement): boolean => placement.parent === from.parent
        && (placement.folder === undefined || placement.folder === from.folder)
        && (placement.after === undefined || placement.after === from.after);
    const place = (placement: EntryPlacement, band: string | null, line: EntryDropLine, anchor: {readonly id: string; readonly side: "before" | "after"}): EntryDropAction => (badParent(placement.parent) || unchanged(placement) ? NO_DROP : {kind: "place", placement, band, line, anchor});

    if (over.kind === "blank") {
        // 树下的空白：根这一层、不分组、排在最后。插入线画在最后一行下面、缩进到根这一层。
        const lastRow = rows.at(-1);
        const lastRoot = rows.findLast((row) => row.depth === 0 && row.kind !== "more" && row.kind !== "loading");
        if (lastRow === undefined || lastRoot === undefined) return NO_DROP;
        return place({entry: source, parent: null, folder: "", after: last(null)}, null, {row: lastRow.id, depth: 0}, {id: lastRoot.id, side: "after"});
    }

    const index = rows.findIndex((row) => row.id === over.id);
    const row = rows[index];
    if (row === undefined) return NO_DROP;
    if (row.kind === "entry" && middle(over.offset)) {
        if (badParent(row.id) || from.parent === row.id) return NO_DROP;
        return {kind: "into", target: row.id, placement: {entry: source, parent: row.id}};
    }
    if (row.kind === "folder" && middle(over.offset)) {
        if (from.parent === null && from.folder === row.title) return NO_DROP;
        return {kind: "folder", target: row.id, title: row.title, placement: {entry: source, parent: null, folder: row.title, after: last(null)}};
    }
    // 其余是缝：条目与分组行的上下四分之一，“再显示”“读取中”的上下两半。
    const below = row.kind === "entry" || row.kind === "folder" ? over.offset > 0.75 : over.offset >= 0.5;
    const above = below ? index : index - 1;
    const upper = rows[above];
    const lower = rows[above + 1];
    if (upper === undefined) return NO_DROP;

    // 展开的条目或分组与它的第一项之间：只有一层，放成它的第一项。
    if (upper.expanded && lower !== undefined && lower.depth > upper.depth) {
        if (lower.kind !== "entry") return NO_DROP;
        const line = {row: upper.id, depth: upper.depth + 1};
        const anchor = {id: lower.id, side: "before" as const};
        if (upper.kind === "folder") return place({entry: source, parent: null, folder: upper.title, after: nearestUpTo(null, lower.id, false)}, upper.id, line, anchor);
        if (upper.kind !== "entry") return NO_DROP;
        return place({entry: source, parent: upper.id, after: nearestUpTo(upper.id, lower.id, false)}, upper.id, line, anchor);
    }

    // 子树的末尾：可选的层从下一行的层到上一行的层，按指针的横向位置选；锚点是上一行在那一层的祖先（或它自己）。
    const lowest = lower?.depth ?? 0;
    const depth = Math.min(upper.depth, Math.max(lowest, depthAt(over.x)));
    let anchor: EntryTreeRow | undefined = upper;
    while (anchor !== undefined && anchor.depth > depth) anchor = anchor.parent === null ? undefined : byId.get(anchor.parent);
    if (anchor === undefined) return NO_DROP;
    const line = {row: upper.id, depth};
    if (anchor.kind === "folder") {
        // 一整组之后、根这一层不分组：排在下一个根层元素的第一个条目之前；后面没有了就排在最后。
        const next = rows.slice(above + 1).find((candidate) => candidate.depth === 0);
        const nextFirst = next?.kind === "folder" ? firstOfFolder(next.title) : next?.kind === "entry" ? next.id : undefined;
        return place({entry: source, parent: null, folder: "", after: nextFirst === undefined ? last(null) : nearestUpTo(null, nextFirst, false)}, null, line, {id: anchor.id, side: "after"});
    }
    if (anchor.kind !== "entry") return NO_DROP;
    const holder = anchor.parent === null ? undefined : byId.get(anchor.parent);
    if (holder?.kind === "folder") return place({entry: source, parent: null, folder: holder.title, after: nearestUpTo(null, anchor.id, true)}, holder.id, line, {id: anchor.id, side: "after"});
    if (anchor.parent === null) return place({entry: source, parent: null, folder: "", after: nearestUpTo(null, anchor.id, true)}, null, line, {id: anchor.id, side: "after"});
    return place({entry: source, parent: anchor.parent, after: nearestUpTo(anchor.parent, anchor.id, true)}, anchor.parent, line, {id: anchor.id, side: "after"});
}
