/**
 * 章节目录里改动的位置计算（`ChaptersView.md` 的“改动”）：名字合不合法、上移下移落到哪、拖动时指针下的落点。纯函数，不碰 DOM；
 * 写入由宿主给的 `ChaptersEditor` 做。
 */

import type {ChapterEditSource, ChapterPlace, VolumePlace} from "../../../shared/contracts";
import {BINDER_NAME_CHARS, BINDER_NAME_MAX_BYTES, binderNameBytes, sameBinderName} from "../../../shared/binder-files";
import {nodeId} from "./chapters-outline";
import type {OutlineGroup, OutlineNode} from "./chapters-outline";

/** 宿主给目录的写入口；`blocked` 是此刻不能写的原因，null 是能写。 */
export type ChaptersEditor = Omit<ChapterEditSource, "want"> & {readonly blocked: string | null};

export type NameProblem = "nameEmpty" | "nameLong" | "nameChars" | "nameTakenChapter" | "nameTakenVolume";

/** 名字的毛病；没有为 null。`taken` 是同一层里别的同类的名字。新建时空着是要缺省的名字，由调用方先判。 */
export function nameProblem(kind: "chapter" | "volume", name: string, taken: readonly string[]): NameProblem | null {
    const title = name.trim();
    if (title === "") return "nameEmpty";
    if (BINDER_NAME_CHARS.test(title)) return "nameChars";
    if (binderNameBytes(title) > BINDER_NAME_MAX_BYTES) return "nameLong";
    if (taken.some((other) => sameBinderName(other, title))) return kind === "chapter" ? "nameTakenChapter" : "nameTakenVolume";
    return null;
}

/**
 * 同一层里别的章（或卷）的名字，按画面上写的（没有标题的章是“第 N 章”）。`parent` 是那一层所在的卷，根这一层为 null；`except` 是
 * 正在改名的那一项。
 */
export function siblingNames(nodes: readonly OutlineNode[], kind: "chapter" | "volume", parent: string | null, except: string | null, untitled: (index: number) => string): string[] {
    const holder = parent === null ? null : spotOf(nodes, parent)?.node ?? null;
    const level = holder === null ? nodes : holder.kind === "group" ? holder.children : [];
    return level.flatMap((node) => {
        if (nodeId(node) === except) return [];
        if (node.kind === "group") return kind === "volume" ? [node.title] : [];
        return kind === "chapter" ? [node.title ?? untitled(node.index)] : [];
    });
}

export interface Spot {
    readonly node: OutlineNode;
    /** 所在的卷；根这一层为 null。 */
    readonly parent: OutlineGroup | null;
    readonly siblings: readonly OutlineNode[];
    readonly at: number;
}

/** 一项在目录里的位置；不在时为 null。 */
export function spotOf(nodes: readonly OutlineNode[], id: string, parent: OutlineGroup | null = null): Spot | null {
    for (const [at, node] of nodes.entries()) {
        if (nodeId(node) === id) return {node, parent, siblings: nodes, at};
        if (node.kind === "group") {
            const inside = spotOf(node.children, id, node);
            if (inside !== null) return inside;
        }
    }
    return null;
}

/** 全部的卷，从上到下（含嵌套）；次序与 `volume` 相同。 */
export function volumesIn(nodes: readonly OutlineNode[]): OutlineGroup[] {
    return nodes.flatMap((node) => (node.kind === "group" ? [node, ...volumesIn(node.children)] : []));
}

/** 一次移动：把 `node` 放到哪。 */
export type OutlineMove =
    | {readonly kind: "chapter"; readonly chapter: string; readonly place: ChapterPlace}
    | {readonly kind: "volume"; readonly volume: number; readonly place: VolumePlace};

/** 放进一卷的开头：没有散章在最前面时后端说不出“开头”，就放到末尾。 */
const intoStart = (group: OutlineGroup): ChapterPlace => {
    const first = group.children[0];
    return first?.kind === "chapter" ? {before: first.chapter} : {volume: group.volume};
};

/** 上移、下移一格：章越过相邻的章，到了卷边就进相邻的那一卷；卷越过同一层相邻的卷。到头了为 null。 */
export function stepMove(nodes: readonly OutlineNode[], id: string, direction: -1 | 1): OutlineMove | null {
    const spot = spotOf(nodes, id);
    if (spot === null) return null;
    const {node, siblings, at, parent} = spot;
    if (node.kind === "group") {
        const others = siblings.filter((item) => item.kind === "group");
        const next = others[others.indexOf(node) + direction];
        if (next === undefined) return null;
        return {kind: "volume", volume: node.volume, place: direction < 0 ? {before: next.volume} : {after: next.volume}};
    }
    const move = (place: ChapterPlace): OutlineMove => ({kind: "chapter", chapter: node.chapter, place});
    let neighbour = siblings[at + direction];
    if (neighbour === undefined) {
        if (parent === null) return null;
        const outer = spotOf(nodes, parent.key)!;
        neighbour = outer.siblings[outer.at + direction];
        if (neighbour === undefined) return null;
        // 从卷里出来，落在相邻的散章靠自己的这一边。
        if (neighbour.kind === "chapter") return move(direction < 0 ? {after: neighbour.chapter} : {before: neighbour.chapter});
    }
    if (neighbour.kind === "chapter") return move(direction < 0 ? {before: neighbour.chapter} : {after: neighbour.chapter});
    return move(direction < 0 ? {volume: neighbour.volume} : intoStart(neighbour));
}

/** 拖动的落点：要做的移动，与怎么画：`into` 是放进这一卷，`before`、`after` 是贴着 `target` 的插入线。 */
export interface OutlineDrop {
    readonly move: OutlineMove;
    readonly how: "into" | "before" | "after";
    /** 画反馈认的那一项的 id。 */
    readonly target: string;
}

/** 落点动作的比较键：放下那一刻重判的动作与显示的不同时不提交。 */
export const dropKey = (drop: OutlineDrop): string => `${drop.how} ${drop.target}`;

/**
 * 指针下的落点；放下也不会变的位置为 null。`over` 是指针下那一行的 id，null 是行以下的空白。`upper(id)` 说指针在不在这一项的
 * 上半边：章按自己那一行算，卷按它连同展开的内容整块算。
 */
export function dropOn(nodes: readonly OutlineNode[], source: string, over: string | null, upper: (id: string) => boolean): OutlineDrop | null {
    const from = spotOf(nodes, source);
    if (from === null) return null;
    if (from.node.kind === "group") return dropVolume(nodes, from as Spot & {node: OutlineGroup}, over, upper);

    const {chapter} = from.node;
    const drop = (how: OutlineDrop["how"], target: OutlineNode, place: ChapterPlace): OutlineDrop => ({how, target: nodeId(target), move: {kind: "chapter", chapter, place}});
    const into = (group: OutlineGroup): OutlineDrop | null =>
        from.parent?.key === group.key && from.at === from.siblings.length - 1 ? null : drop("into", group, {volume: group.volume});
    const hovered = over === null ? null : spotOf(nodes, over);
    const last = nodes.at(-1);
    if (hovered === null) {
        if (over !== null || last === undefined) return null;
        if (last.kind === "group") return into(last);
    }
    const target = hovered?.node ?? last!;
    if (target.kind === "group") return into(target);
    if (nodeId(target) === source) return null;
    const how = hovered !== null && upper(nodeId(target)) ? "before" : "after";
    // 紧挨着自己、又落在靠自己的那一边：放下不动。
    if (from.siblings[from.at + (how === "before" ? 1 : -1)] === target) return null;
    return drop(how, target, how === "before" ? {before: target.chapter} : {after: target.chapter});
}

/** 卷只在同一层里排：指针在哪一卷上（或它里面的哪一行上），就贴着那一卷放。 */
function dropVolume(nodes: readonly OutlineNode[], from: Spot & {node: OutlineGroup}, over: string | null, upper: (id: string) => boolean): OutlineDrop | null {
    const holds = (node: OutlineNode, id: string): boolean => nodeId(node) === id || (node.kind === "group" && node.children.some((child) => holds(child, id)));
    const target = over === null
        ? (from.parent === null ? nodes.findLast((node) => node.kind === "group") : undefined)
        : from.siblings.find((node) => holds(node, over));
    if (target === undefined || target.kind !== "group" || target === from.node) return null;
    const how = over !== null && upper(target.key) ? "before" : "after";
    if (from.siblings[from.at + (how === "before" ? 1 : -1)] === target) return null;
    return {how, target: target.key, move: {kind: "volume", volume: from.node.volume, place: how === "before" ? {before: target.volume} : {after: target.volume}}};
}
