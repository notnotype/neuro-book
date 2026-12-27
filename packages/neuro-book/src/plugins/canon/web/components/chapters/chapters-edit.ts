/**
 * 章节目录里改动的位置计算（`ChaptersView.md` 的“改动”）：名字合不合法、上移下移落到哪、拖动时指针下的落点。纯函数，不碰 DOM；
 * 写入由宿主给的 `ChaptersEditor` 做。
 */

import type {ChapterEditSource, ChapterPlace, VolumePlace} from "../../../shared/contracts";
import {BINDER_NAME_CHARS, BINDER_NAME_MAX_BYTES, binderNameBytes, sameBinderName} from "../../../shared/binder-files";
import {nodeId} from "./chapters-outline";
import type {OutlineChapter, OutlineGroup, OutlineNode} from "./chapters-outline";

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

/** 按目录先序收集章 id，可选按集合过滤（不因点选顺序打乱阅读相对序）。 */
export function orderedChaptersIn(nodes: readonly OutlineNode[], only?: ReadonlySet<string>): string[] {
    const out: string[] = [];
    const walk = (list: readonly OutlineNode[]): void => {
        for (const node of list) {
            if (node.kind === "chapter") {
                if (only === undefined || only.has(node.chapter)) out.push(node.chapter);
            } else {
                walk(node.children);
            }
        }
    };
    walk(nodes);
    return out;
}

/** 一次移动：把单章、多章或单卷放到哪。 */
export type OutlineMove =
    | {readonly kind: "chapter"; readonly chapter: string; readonly place: ChapterPlace}
    | {readonly kind: "chapters"; readonly chapters: readonly string[]; readonly place: ChapterPlace}
    | {readonly kind: "volume"; readonly volume: number; readonly place: VolumePlace};

type SimItem = {readonly kind: "chapter"; readonly id: string} | {readonly kind: "group"; readonly volume: number; readonly title: string; children: SimItem[]};

function cloneSim(nodes: readonly OutlineNode[]): SimItem[] {
    return nodes.map((node): SimItem => (
        node.kind === "chapter"
            ? {kind: "chapter", id: node.chapter}
            : {kind: "group", volume: node.volume, title: node.title, children: cloneSim(node.children)}
    ));
}

function sameSim(a: readonly SimItem[], b: readonly SimItem[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        const left = a[i]!;
        const right = b[i]!;
        if (left.kind !== right.kind) return false;
        if (left.kind === "chapter" && right.kind === "chapter") {
            if (left.id !== right.id) return false;
        } else if (left.kind === "group" && right.kind === "group") {
            if (left.volume !== right.volume || left.title !== right.title || !sameSim(left.children, right.children)) return false;
        }
    }
    return true;
}

function findSimGroup(items: SimItem[], volume: number): (SimItem & {readonly kind: "group"}) | null {
    for (const item of items) {
        if (item.kind === "group") {
            if (item.volume === volume) return item;
            const nested = findSimGroup(item.children, volume);
            if (nested !== null) return nested;
        }
    }
    return null;
}

function findSimChapter(items: SimItem[], chapterId: string): {list: SimItem[]; index: number} | null {
    for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        if (item.kind === "chapter" && item.id === chapterId) return {list: items, index: i};
        if (item.kind === "group") {
            const nested = findSimChapter(item.children, chapterId);
            if (nested !== null) return nested;
        }
    }
    return null;
}

/**
 * 纯函数预判把 `chapters` 移到 `place` 是否真的改变目录整树结构（含卷归属而不仅看扁平序）：
 * 用于抑制连续相邻章原地放下的假落点，以及判断批量「移到 ▸ 某卷」哪一卷已全部在该卷末尾。
 */
export function wouldChangeOutline(nodes: readonly OutlineNode[], chapters: readonly string[], place: ChapterPlace): boolean {
    if (chapters.length === 0) return false;
    const selected = new Set(chapters);
    if (("before" in place && selected.has(place.before)) || ("after" in place && selected.has(place.after))) {
        return false;
    }
    const beforeTree = cloneSim(nodes);
    const afterTree = cloneSim(nodes);
    const extracted: Array<SimItem & {readonly kind: "chapter"}> = [];
    const extract = (list: SimItem[]): void => {
        let write = 0;
        for (let read = 0; read < list.length; read += 1) {
            const item = list[read]!;
            if (item.kind === "chapter") {
                if (selected.has(item.id)) {
                    extracted.push(item);
                    continue;
                }
            } else {
                extract(item.children);
            }
            list[write] = item;
            write += 1;
        }
        list.length = write;
    };
    const targetGroup = "volume" in place ? findSimGroup(afterTree, place.volume) : null;
    if ("volume" in place && targetGroup === null) return false;
    extract(afterTree);
    if (extracted.length !== selected.size) return false;

    if (targetGroup !== null) {
        targetGroup.children.push(...extracted);
    } else if ("before" in place) {
        const target = findSimChapter(afterTree, place.before);
        if (target === null) return false;
        target.list.splice(target.index, 0, ...extracted);
    } else if ("after" in place) {
        const target = findSimChapter(afterTree, place.after);
        if (target === null) return false;
        target.list.splice(target.index + 1, 0, ...extracted);
    } else {
        afterTree.push(...extracted);
    }
    return !sameSim(beforeTree, afterTree);
}

/** 放进一卷的开头：没有散章在最前面时后端说不出“开头”，就放到末尾。 */
const intoStart = (group: OutlineGroup): ChapterPlace => {
    const first = group.children[0];
    return first?.kind === "chapter" ? {before: first.chapter} : {volume: group.volume};
};

function makeChaptersMove(chapters: readonly string[], place: ChapterPlace): OutlineMove {
    return chapters.length === 1 ? {kind: "chapter", chapter: chapters[0]!, place} : {kind: "chapters", chapters, place};
}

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

export type BatchStepResult =
    | {readonly status: "ok"; readonly move: OutlineMove}
    | {readonly status: "cross-volume"}
    | {readonly status: "edge"};

/**
 * 多选章同卷批量上移 / 下移一格：
 * - 跨卷（或卷与根散章混选）返回 `cross-volume`，菜单置灰并提示使用拖动或“移到”；
 * - 同父级内保持相对次序整体越过紧邻的非选中兄弟章（不连续多选时向该方向聚拢），已在边界无可移位置时返回 `edge`。
 */
export function stepChapters(nodes: readonly OutlineNode[], chapters: readonly string[], direction: -1 | 1): BatchStepResult {
    const ordered = orderedChaptersIn(nodes, new Set(chapters));
    if (ordered.length === 0) return {status: "edge"};
    if (ordered.length === 1) {
        const single = stepMove(nodes, `chapter:${ordered[0]!}`, direction);
        return single === null ? {status: "edge"} : {status: "ok", move: single};
    }
    const selected = new Set(ordered);
    const spots = ordered.map((ch) => spotOf(nodes, `chapter:${ch}`));
    if (spots.some((s) => s === null)) return {status: "edge"};
    const firstSpot = spots[0]!;
    const parentKey = firstSpot.parent?.key ?? null;
    if (spots.some((s) => (s!.parent?.key ?? null) !== parentKey)) {
        return {status: "cross-volume"};
    }
    const siblings = firstSpot.siblings;
    const firstAt = firstSpot.at;
    const lastAt = spots.at(-1)!.at;

    let place: ChapterPlace | null = null;
    if (direction < 0) {
        const outside = firstAt > 0 ? siblings[firstAt - 1] : undefined;
        if (outside?.kind === "chapter") {
            place = {before: outside.chapter};
        } else {
            for (let i = firstAt; i <= lastAt; i += 1) {
                const candidate = siblings[i];
                if (candidate?.kind === "chapter" && !selected.has(candidate.chapter)) {
                    place = {before: candidate.chapter};
                    break;
                }
            }
        }
    } else {
        const outside = lastAt + 1 < siblings.length ? siblings[lastAt + 1] : undefined;
        if (outside?.kind === "chapter") {
            place = {after: outside.chapter};
        } else {
            for (let i = lastAt; i >= firstAt; i -= 1) {
                const candidate = siblings[i];
                if (candidate?.kind === "chapter" && !selected.has(candidate.chapter)) {
                    place = {after: candidate.chapter};
                    break;
                }
            }
        }
    }
    if (place === null || !wouldChangeOutline(nodes, ordered, place)) return {status: "edge"};
    return {status: "ok", move: makeChaptersMove(ordered, place)};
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
 * 在某个同层间隙 `cut`（`0..siblings.length`）处解析一个不在 `selected` 内的合法后端锚点：
 * 允许作者把分散选中的几章拖到其中某一已选章旁聚拢，同时确保发给后端的锚点绝不落在移动集合自身内。
 */
function resolveGapPlace(siblings: readonly OutlineNode[], parent: OutlineGroup | null, cut: number, selected: ReadonlySet<string>): ChapterPlace | null {
    const right = siblings[cut];
    if (right?.kind === "chapter" && !selected.has(right.chapter)) return {before: right.chapter};
    const left = cut > 0 ? siblings[cut - 1] : undefined;
    if (left?.kind === "chapter" && !selected.has(left.chapter)) return {after: left.chapter};
    for (let i = cut - 1; i >= 0; i -= 1) {
        const item = siblings[i]!;
        if (item.kind === "group") break;
        if (!selected.has(item.chapter)) return {after: item.chapter};
    }
    for (let i = cut; i < siblings.length; i += 1) {
        const item = siblings[i]!;
        if (item.kind === "group") break;
        if (!selected.has(item.chapter)) return {before: item.chapter};
    }
    const hasSubGroup = siblings.some((item) => item.kind === "group");
    if (hasSubGroup) return null;
    return parent !== null ? {volume: parent.volume} : {root: true};
}

/**
 * 指针下的落点（支持单章、多章与单卷）；放下也不会改变树结构的位置返回 null。
 * `over` 是指针下那一行的 id，null 是所有行以下的空白。`upper(id)` 说指针在不在这一项的上半边：章按自己那一行算，卷按整块算。
 */
export function dropOn(
    nodes: readonly OutlineNode[],
    sourceInput: string | readonly string[],
    over: string | null,
    upper: (id: string) => boolean,
): OutlineDrop | null {
    const sources = typeof sourceInput === "string" ? [sourceInput] : sourceInput;
    if (sources.length === 0) return null;
    const first = spotOf(nodes, sources[0]!);
    if (first === null) return null;
    if (first.node.kind === "group") {
        if (sources.length > 1) return null;
        return dropVolume(nodes, first as Spot & {node: OutlineGroup}, over, upper);
    }

    const pickedChapters: string[] = [];
    for (const rowId of sources) {
        const found = spotOf(nodes, rowId);
        if (found === null || found.node.kind !== "chapter") return null;
        pickedChapters.push(found.node.chapter);
    }
    const selected = new Set(pickedChapters);
    const ordered = orderedChaptersIn(nodes, selected);
    if (ordered.length === 0) return null;

    const drop = (how: OutlineDrop["how"], target: OutlineNode, place: ChapterPlace): OutlineDrop | null =>
        wouldChangeOutline(nodes, ordered, place)
            ? {how, target: nodeId(target), move: makeChaptersMove(ordered, place)}
            : null;
    const into = (group: OutlineGroup): OutlineDrop | null => drop("into", group, {volume: group.volume});

    const hovered = over === null ? null : spotOf(nodes, over);
    const last = nodes.at(-1);
    if (hovered === null) {
        if (over !== null || last === undefined) return null;
        if (last.kind === "group") return into(last);
        const place = resolveGapPlace(nodes, null, nodes.length, selected);
        return place === null ? null : drop("after", last, place);
    }
    const target = hovered.node;
    if (target.kind === "group") return into(target);
    if (ordered.length === 1 && target.chapter === ordered[0]) return null;

    const how = upper(nodeId(target)) ? "before" : "after";
    const place = !selected.has(target.chapter)
        ? (how === "before" ? {before: target.chapter} : {after: target.chapter})
        : resolveGapPlace(hovered.siblings, hovered.parent, how === "before" ? hovered.at : hovered.at + 1, selected);
    return place === null ? null : drop(how, target as OutlineChapter, place);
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
