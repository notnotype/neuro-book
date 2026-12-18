/**
 * 讲述主序与读取位置的换算（docs/specs/canon/model.md 输出 43、44，ADR 0073 决策 4）。
 *
 * 章只属于讲述：先后是剧情变更的键，“第 N 章开头、末尾”由这一章的讲述换算成先后上的点。一条线上按章序排好的正文与细纲讲述里，所讲的
 * 拍的先后不往回走的最长一串是**主序**；不在主序上的是补叙（讲得比前面最近的主序讲述早）或预叙。只读讲述、变更与章序，不读正文，
 * 随讲述、变更与章序的改动重算：调用方按世界版本与章序缓存，失效后整份重建，不做增量。
 *
 * 最长不降串用耐心排序加上界二分，O(n log n)：值不降、同值不会并列在同一个位置，所以“每个长度留末元素最小的那条、前驱取当时
 * 比它短一格的末元素”正好等于 Spec 的“从结尾往前逐条比”。
 *
 * 读取位置的讲述（`edge`）不当候选，不影响最长一串，也不判补叙预叙；它们按讲述顺序逐条看，前面最近的一条主序讲述（含先并入的）所讲的
 * 先后不晚于它所讲的先后时并入主序。并入的讲述让“第 N 章末尾”换算到它之后，也让“第 N 章开头”（`edge` 为 `start` 的那些）换算到它之后。
 */

import {compareIds} from "../core/ids";
import {INITIAL_RANK, compareRanks, changeRank, type ChapterOrder, type Rank} from "../core/position";
import type {ReadPosition, StoryChange, Telling} from "../core/schema";
import {ChangesMemo} from "./changes-memo";
import {compareOrdinals, type Ordinal, type TimeGroups} from "./groups";

/** 候选讲述是主序、补叙或预叙；读取位置的讲述是并入或没并入。 */
export type TellingClass = "main" | "flashback" | "foreshadow" | "merged" | "unmerged";

export interface MainOrder {
    /** 读取位置换算成先后上的点；章不在章序里是 `chapter-not-found`，某一拍之前、之后所指的那一拍没有先后或不在视图里是 `position-invalid`。 */
    resolve(position: ReadPosition): Rank | "chapter-not-found" | "position-invalid";
    /**
     * 讲述的分类。候选讲述（所讲的变更在视图里、有先后、定了、生效，章在章序里，来源是正文与细纲）是主序、补叙或预叙；读取位置的讲述是并入或没并入
     * （不合并入条件的也算没并入）；别的讲述为 undefined。
     */
    classify(tellingId: string): TellingClass | undefined;
    /** 主序上的讲述 id（含并入的读取位置讲述），按讲述顺序。 */
    readonly main: readonly string[];
    /**
     * 一条变更的**一拍的章**：它在这条线主序（含并入的读取位置讲述）上第一次讲到的那一章的 id，按讲述顺序取第一条。预叙、补叙不在主序上，
     * 不算；一条主序上的讲述也没有时为 undefined（界面写“一句话”）。
     */
    chapterOf(change: string): string | undefined;
    /**
     * 主序上、所讲的变更自己的位置不晚于 `rank` 的讲述里，最靠后的那一章在章序里的下标；没有这样的讲述时为 -1。子线用它找出
     * “切口讲到哪一章”（带过去的值从下一章起可见，见 `engine/events.ts` 的 `createResolver`）。
     */
    lastChapterThrough(rank: Rank): number;
}

interface Item {
    readonly telling: Telling;
    readonly change: StoryChange;
    readonly chapterIndex: number;
    readonly value: Ordinal;
    /** 读取位置的讲述。 */
    readonly reading: boolean;
}

/** 讲述顺序：章序、再按章里第几、再按讲述 id 的数值部分。 */
function byTellingOrder(a: Item, b: Item): number {
    return a.chapterIndex - b.chapterIndex || (a.telling.order ?? 0) - (b.telling.order ?? 0) || compareIds(a.telling.id, b.telling.id);
}

/**
 * 候选讲述（输出 43）：正文与细纲讲述，章在章序里，所讲的变更有先后、定了、生效；读取位置的讲述条件相同，但不当候选，另放。
 * 不满足条件的读取位置讲述记在 `rejected`（分类为没并入）。
 */
function items(changes: ReadonlyMap<string, StoryChange>, chapters: ChapterOrder, groups: TimeGroups): {readonly sorted: Item[]; readonly rejected: string[]} {
    const found: Item[] = [];
    const rejected: string[] = [];
    for (const change of changes.values()) {
        const usable = change.at !== undefined && change.certainty !== "idea" && change.status === "active";
        const value = usable ? groups.ordinal(change.id)! : undefined;
        for (const telling of change.told) {
            const reading = telling.edge !== undefined;
            if (!reading && telling.source !== "chapter" && telling.source !== "outline") continue;
            const chapterIndex = telling.chapter === undefined ? undefined : chapters.index(telling.chapter);
            if (value === undefined || chapterIndex === undefined) {
                if (reading) rejected.push(telling.id);
                continue;
            }
            found.push({telling, change, chapterIndex, value, reading});
        }
    }
    return {sorted: found.sort(byTellingOrder), rejected};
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

const MEMO = new ChangesMemo<MainOrder>();

/**
 * 一条线视图的讲述主序。同一份变更内容、章序与时间组下不重算（`ChangesMemo`）：一次写入里排先后、因果检查、核对点缺省位置、引擎
 * 与时间状态都要它。返回的对象只读，别改。
 */
export function mainOrder(changes: ReadonlyMap<string, StoryChange>, chapters: ChapterOrder, groups: TimeGroups): MainOrder {
    return MEMO.get(changes, [chapters, groups], (snapshot) => computeMainOrder(snapshot, chapters, groups));
}

function computeMainOrder(changes: ReadonlyMap<string, StoryChange>, chapters: ChapterOrder, groups: TimeGroups): MainOrder {
    const {sorted, rejected} = items(changes, chapters, groups);
    const candidates = sorted.filter((item) => !item.reading);
    const onMain = new Set(longestNonDecreasing(candidates, (a, b) => compareOrdinals(a.value, b.value)).map((index) => candidates[index]!));
    const classes = new Map<string, TellingClass>();
    for (const id of rejected) classes.set(id, "unmerged");

    // 按讲述顺序逐条看。候选：非主序的按前面最近的一条主序候选判，先后更早是补叙，否则是预叙，前面没有的是预叙。读取位置的讲述：
    // 前面最近的一条主序讲述（含先并入的）所讲的先后不晚于它的就并入；并入的不算“前面最近的主序候选”，不影响补叙预叙的判断。
    const main: Item[] = [];
    let lastCandidate: Ordinal | undefined;
    let lastAny: Ordinal | undefined;
    for (const item of sorted) {
        if (item.reading) {
            const merge = lastAny === undefined || compareOrdinals(lastAny, item.value) <= 0;
            classes.set(item.telling.id, merge ? "merged" : "unmerged");
            if (merge) {
                main.push(item);
                lastAny = item.value;
            }
        } else if (onMain.has(item)) {
            classes.set(item.telling.id, "main");
            main.push(item);
            lastCandidate = item.value;
            lastAny = item.value;
        } else classes.set(item.telling.id, lastCandidate !== undefined && compareOrdinals(item.value, lastCandidate) < 0 ? "flashback" : "foreshadow");
    }

    // 各章末尾：章序不晚于这一章的主序讲述所讲的变更自己的键里最大的那条之后；各章开头：这一章主序上的正文与细纲讲述所讲的变更自己的键里
    // 最小的那条之前，与上一章末尾、这一章并入的 `edge` 为 `start` 的讲述所讲的变更里键最大的那条之后，三者取最晚的。输出 44 说的是
    // “那条变更的先后”，所以用变更自己的键，不用同时组里最小的键。
    const ends: Rank[] = [];
    const firsts: Array<Rank | undefined> = new Array(chapters.ids.length).fill(undefined);
    const readStarts: Array<Rank | undefined> = new Array(chapters.ids.length).fill(undefined);
    const perChapter = new Map<number, Item[]>();
    for (const item of main) {
        const bucket = perChapter.get(item.chapterIndex);
        if (bucket === undefined) perChapter.set(item.chapterIndex, [item]);
        else bucket.push(item);
    }
    let latest: Rank | undefined;
    for (let chapter = 0; chapter < chapters.ids.length; chapter += 1) {
        for (const item of perChapter.get(chapter) ?? []) {
            const own = changeRank(item.change.id, item.change.at!);
            if (latest === undefined || compareRanks(own, latest) > 0) latest = own;
            if (!item.reading) {
                const first = firsts[chapter];
                if (first === undefined || compareRanks(own, first) < 0) firsts[chapter] = own;
            } else if (item.telling.edge === "start") {
                const last = readStarts[chapter];
                if (last === undefined || compareRanks(own, last) > 0) readStarts[chapter] = own;
            }
        }
        ends.push(latest === undefined ? INITIAL_RANK : [latest[0], latest[1], 1, ""]);
    }
    const endOf = (chapter: number): Rank => ends[chapter]!;
    const startOf = (chapter: number): Rank => {
        let start = chapter === 0 ? INITIAL_RANK : endOf(chapter - 1);
        const first = firsts[chapter];
        if (first !== undefined) {
            const before: Rank = [first[0], first[1], -1, ""];
            if (compareRanks(before, start) > 0) start = before;
        }
        const read = readStarts[chapter];
        if (read !== undefined) {
            const after: Rank = [read[0], read[1], 1, ""];
            if (compareRanks(after, start) > 0) start = after;
        }
        return start;
    };

    const firstChapter = new Map<string, string>();
    for (const item of main) if (!firstChapter.has(item.change.id)) firstChapter.set(item.change.id, item.telling.chapter!);

    return {
        main: main.map((item) => item.telling.id),
        chapterOf: (change) => firstChapter.get(change),
        classify: (id) => classes.get(id),
        lastChapterThrough(rank) {
            let found = -1;
            for (const item of main) if (item.chapterIndex > found && compareRanks(changeRank(item.change.id, item.change.at!), rank) <= 0) found = item.chapterIndex;
            return found;
        },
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
