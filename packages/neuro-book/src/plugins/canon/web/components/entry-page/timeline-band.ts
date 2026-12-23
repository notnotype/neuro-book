/**
 * 时光书签带（`TimelineBand`）的节点：把章表、活页夹的卷与涉及这个条目的剧情变更折成一排可点的位置。
 *
 * 只放“这个条目在这一章变过”的章：两次变动之间条目的值不变，每章都放一个节点只会让长篇的带子长出几百个一样的点。另外总放“最初”、
 * 最新一章（缺省位置）与此刻选着的那一章，选着的位置不在带子上时带子上就没有“当前”。
 * 变更按它一拍的章（`changes` 读取的 `chapter`）落到章上；没讲过的拍落不到章上，不进带子（“在看”菜单仍能选到任何一处）。
 */

import type {BinderNode, StoryChange} from "@notnotype/nb-canon/schema";

import {INITIAL_POSITION, positionFromValue} from "../../positions";
import type {CanonBoundText, ChapterRef} from "../../positions";

/** 带子上的一个节点。 */
export interface BandNode {
    /** 点了以后选的位置（`positionValue` 的写法）：“最初”是 `initial`，一章是那一章的末尾。 */
    readonly value: string;
    /** 章 id；“最初”为 null。 */
    readonly chapter: string | null;
    /** “最初”“第 N 章”。 */
    readonly label: string;
    /** 这一章最后一条变更的文字（节点下面的一行小字）；没有时为空串。 */
    readonly note: string;
    /** 这个条目在这一章的变动条数；“最初”与没有变动、只为“当前”放上来的章是 0。 */
    readonly count: number;
    /** 这一章只有还没发生的情节（定了、没记账）：只在算上计划时放上来。 */
    readonly planned: boolean;
    /** 所在的卷（`BandVolume` 的下标）；不在任何一卷里、或作品没有分卷时为 -1。 */
    readonly volume: number;
}

/** 卷次快跳的一项：卷名与这一卷在带子上的第一个节点。 */
export interface BandVolume {
    readonly title: string;
    readonly first: string;
}

/** 读到的一条涉及这个条目的变更（`changes` 读取的一项里用得到的部分）。 */
export interface BandChange {
    readonly change: Pick<StoryChange, "text" | "status"> & {readonly booked?: true; readonly certainty?: "idea"};
    readonly chapter?: string;
}

export interface BandInput {
    readonly chapters: readonly ChapterRef[];
    /** 活页夹的层级（`chapters` 读取的 `groups`）：最上一层的组是卷。 */
    readonly groups: readonly BinderNode[];
    readonly changes: readonly BandChange[];
    /** 此刻选着的位置（`positionValue` 的写法）。 */
    readonly position: string;
    /** 另一处也要在带子上的位置（双章对比的基准）。 */
    readonly also?: string;
    /** 算上还没发生的情节：计划里的章也放上来。 */
    readonly planned: boolean;
}

/** 一条变更算不算已经发生：撤销的、设想与还没记账的都不算。 */
export const happened = (item: BandChange): boolean => item.change.status !== "undone" && item.change.booked === true;
/** 一条变更是不是计划里定了、还没发生的情节（同条目页“算上还没发生的情节”读的那一类）。 */
const plannedChange = (item: BandChange): boolean => item.change.status !== "undone" && item.change.booked !== true && item.change.certainty !== "idea";

/** 卷里的章 id（组可以套组，都算这一卷的）。 */
const chaptersIn = (node: BinderNode, into: Set<string>): Set<string> => {
    if (node.kind === "chapter") into.add(node.id);
    else for (const child of node.children) chaptersIn(child, into);
    return into;
};

/** 活页夹最上一层的各卷：卷名与卷里的章。 */
export const volumeSets = (groups: readonly BinderNode[]): readonly {readonly title: string; readonly ids: ReadonlySet<string>}[] => groups.flatMap((node) => (node.kind === "group" ? [{title: node.title, ids: chaptersIn(node, new Set())}] : []));

/** 带子上的节点与卷次快跳。只有一卷或没有分卷时不给快跳（只有一个选项的选择不出现）。 */
export function bandNodes(input: BandInput, text: CanonBoundText): {readonly nodes: readonly BandNode[]; readonly volumes: readonly BandVolume[]} {
    const sets = volumeSets(input.groups);
    const volumeOf = (chapter: string): number => sets.findIndex((volume) => volume.ids.has(chapter));
    const byChapter = new Map<string, {actual: number; planned: number; note: string; plannedNote: string}>();
    for (const item of input.changes) {
        if (item.chapter === undefined) continue;
        const done = happened(item);
        if (!done && !plannedChange(item)) continue;
        const bucket = byChapter.get(item.chapter) ?? {actual: 0, planned: 0, note: "", plannedNote: ""};
        if (done) {
            bucket.actual += 1;
            bucket.note = item.change.text;
        } else {
            bucket.planned += 1;
            bucket.plannedNote = item.change.text;
        }
        byChapter.set(item.chapter, bucket);
    }
    const picked = positionFromValue(input.position);
    const current = picked?.kind === "chapter" ? picked.chapter : null;
    const other = input.also === undefined ? null : positionFromValue(input.also);
    const also = other?.kind === "chapter" ? other.chapter : null;
    const latest = input.chapters.at(-1)?.id ?? null;
    const nodes: BandNode[] = [{value: INITIAL_POSITION, chapter: null, label: text("position.initial"), note: "", count: 0, planned: false, volume: -1}];
    for (const chapter of input.chapters) {
        const bucket = byChapter.get(chapter.id);
        const actual = bucket?.actual ?? 0;
        const planned = input.planned ? (bucket?.planned ?? 0) : 0;
        if (actual === 0 && planned === 0 && chapter.id !== current && chapter.id !== also && chapter.id !== latest) continue;
        nodes.push({
            value: `${chapter.id}:end`,
            chapter: chapter.id,
            label: text("place.chapter", {index: chapter.index}),
            note: actual > 0 ? bucket!.note : planned > 0 ? bucket!.plannedNote : "",
            count: actual + planned,
            planned: actual === 0 && planned > 0,
            volume: volumeOf(chapter.id),
        });
    }
    const volumes: BandVolume[] = [];
    sets.forEach((volume, index) => {
        const first = nodes.find((node) => node.volume === index);
        if (first !== undefined) volumes.push({title: volume.title, first: first.value});
    });
    return {nodes, volumes: volumes.length > 1 ? volumes : []};
}

/** 此刻选着的节点：选着一章的开头或末尾都算那一章的节点；“最初”是第一个。不在带子上时为 -1。 */
export function activeNode(nodes: readonly BandNode[], position: string): number {
    const picked = positionFromValue(position);
    if (picked === null) return -1;
    if (picked.kind === "initial") return nodes.findIndex((node) => node.chapter === null);
    return nodes.findIndex((node) => node.chapter === picked.chapter);
}
