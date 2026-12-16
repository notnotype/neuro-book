/**
 * 讲述主序与读取位置的换算（docs/specs/canon/model.md 输出 43、44，ADR 0073 决策 4）。
 *
 * 章只属于讲述：先后是剧情变更的键，“第 N 章开头、末尾”由这一章的讲述换算成先后上的点。一条线上按章序排好的正文与细纲讲述里，所讲的
 * 拍的先后不往回走的最长一串是**主序**；不在主序上的是补叙（讲得比前面最近的主序讲述早）或预叙。只读讲述、变更与章序，不读正文，
 * 随讲述、变更与章序的改动重算：调用方按世界版本与章序缓存，失效后整份重建，不做增量。
 *
 * 最长不降串用耐心排序加上界二分，O(n log n)：值不降、同值不会并列在同一个位置，所以“每个长度留末元素最小的那条、前驱取当时
 * 比它短一格的末元素”正好等于 Spec 的“从结尾往前逐条比”。第 4 片再加读取位置的讲述并入（`edge`）；本片它们不是候选。
 */

import {compareIds} from "../core/ids";
import {INITIAL_RANK, compareRanks, changeRank, type ChapterOrder, type Rank} from "../core/position";
import type {ReadPosition, StoryChange, Telling} from "../core/schema";
import {compareOrdinals, type Ordinal, type TimeGroups} from "./groups";

export type TellingClass = "main" | "flashback" | "foreshadow";

export interface MainOrder {
    /** 读取位置换算成先后上的点；章不在章序里是 `chapter-not-found`，某一拍之前、之后所指的那一拍没有先后或不在视图里是 `position-invalid`。 */
    resolve(position: ReadPosition): Rank | "chapter-not-found" | "position-invalid";
    /** 讲述的分类；不是候选（所讲的变更不在视图里、没有先后、设想、章不在章序里、来源不是正文与细纲）时为 undefined。 */
    classify(tellingId: string): TellingClass | undefined;
    /** 主序上的讲述 id，按讲述顺序。 */
    readonly main: readonly string[];
}

interface Candidate {
    readonly telling: Telling;
    readonly change: StoryChange;
    readonly chapterIndex: number;
    readonly value: Ordinal;
}

/** 候选讲述（输出 43）：正文与细纲讲述，章在章序里，所讲的变更有先后、定了、生效。读取位置的讲述不当候选。 */
function candidates(changes: ReadonlyMap<string, StoryChange>, chapters: ChapterOrder, groups: TimeGroups): Candidate[] {
    const found: Candidate[] = [];
    for (const change of changes.values()) {
        if (change.at === undefined || change.certainty === "idea" || change.status !== "active") continue;
        const value = groups.ordinal(change.id)!;
        for (const telling of change.told) {
            if ((telling.source !== "chapter" && telling.source !== "outline") || telling.edge !== undefined || telling.chapter === undefined) continue;
            const chapterIndex = chapters.index(telling.chapter);
            if (chapterIndex === undefined) continue;
            found.push({telling, change, chapterIndex, value});
        }
    }
    return found.sort((a, b) => a.chapterIndex - b.chapterIndex || (a.telling.order ?? 0) - (b.telling.order ?? 0) || compareIds(a.telling.id, b.telling.id));
}

/** 最长不降子序列的下标（按 `values` 的比较）；几串一样长时取从结尾往前较小、同值时较晚的。 */
export function longestNonDecreasing<T>(items: readonly T[], compare: (a: T, b: T) => number): number[] {
    const tails: number[] = [];
    const previous: number[] = new Array(items.length).fill(-1);
    for (let index = 0; index < items.length; index += 1) {
        // 第一个末元素严格大于它的位置（上界）：同值往后放，不降。
        let low = 0;
        let high = tails.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (compare(items[tails[middle]!]!, items[index]!) > 0) high = middle;
            else low = middle + 1;
        }
        previous[index] = low === 0 ? -1 : tails[low - 1]!;
        tails[low] = index;
    }
    const picked: number[] = [];
    for (let index = tails.at(-1) ?? -1; index !== -1; index = previous[index]!) picked.push(index);
    return picked.reverse();
}

export function mainOrder(changes: ReadonlyMap<string, StoryChange>, chapters: ChapterOrder, groups: TimeGroups): MainOrder {
    const list = candidates(changes, chapters, groups);
    const picked = longestNonDecreasing(list, (a, b) => compareOrdinals(a.value, b.value));
    const onMain = new Set(picked);
    const classes = new Map<string, TellingClass>();
    // 非主序的讲述按讲述顺序里它前面最近的一条主序讲述判：先后更早是补叙，否则是预叙；前面没有主序讲述的是预叙。
    let lastMain: Candidate | undefined;
    for (const [index, candidate] of list.entries()) {
        if (onMain.has(index)) {
            classes.set(candidate.telling.id, "main");
            lastMain = candidate;
        } else classes.set(candidate.telling.id, lastMain !== undefined && compareOrdinals(candidate.value, lastMain.value) < 0 ? "flashback" : "foreshadow");
    }

    // 各章末尾：章序不晚于这一章的主序讲述所讲的变更自己的键里最大的那条之后；各章开头：这一章主序讲述所讲的变更自己的键里最小的那条之前，
    // 与上一章末尾取晚的。输出 44 说的是“那条变更的先后”，所以不用组里最小的键。
    const ends: Rank[] = [];
    const firsts: Array<Rank | undefined> = [];
    let latest: Rank | undefined;
    const byChapter = new Map<number, Candidate[]>();
    for (const index of picked) {
        const candidate = list[index]!;
        const bucket = byChapter.get(candidate.chapterIndex);
        if (bucket === undefined) byChapter.set(candidate.chapterIndex, [candidate]);
        else bucket.push(candidate);
    }
    for (let chapter = 0; chapter < chapters.ids.length; chapter += 1) {
        let first: Rank | undefined;
        for (const candidate of byChapter.get(chapter) ?? []) {
            const own = changeRank(candidate.change.id, candidate.change.at!);
            if (first === undefined || compareRanks(own, first) < 0) first = own;
            if (latest === undefined || compareRanks(own, latest) > 0) latest = own;
        }
        firsts.push(first === undefined ? undefined : [first[0], first[1], -1, ""]);
        ends.push(latest === undefined ? INITIAL_RANK : [latest[0], latest[1], 1, ""]);
    }
    const endOf = (chapter: number): Rank => ends[chapter]!;
    const startOf = (chapter: number): Rank => {
        const previousEnd = chapter === 0 ? INITIAL_RANK : endOf(chapter - 1);
        const first = firsts[chapter];
        return first !== undefined && compareRanks(first, previousEnd) > 0 ? first : previousEnd;
    };

    return {
        main: picked.map((index) => list[index]!.telling.id),
        classify: (id) => classes.get(id),
        resolve(position) {
            switch (position.kind) {
                case "initial":
                    return INITIAL_RANK;
                case "before":
                case "after": {
                    const target = changes.get(position.change);
                    if (target?.at === undefined) return "position-invalid";
                    return [target.at, target.id, position.kind === "before" ? -1 : 1, ""];
                }
                case "chapter": {
                    const index = chapters.index(position.chapter);
                    if (index === undefined) return "chapter-not-found";
                    return position.edge === "start" ? startOf(index) : endOf(index);
                }
            }
        },
    };
}
