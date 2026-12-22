/**
 * 伏笔脉络轴的纯计算（docs/specs/plot/author-ui.md 输出 10–11；foreshadowing.md 输出 9）：把账本的行摆到同一条章节坐标上。
 * 只做派生，不读不写；页面与 Lab 共用，测试直接喂行。
 *
 * - 一行一条“丝弦”：同一章的几个节点并成一颗珠子；写了的节点之间画实线，最后一个写了的节点到所选位置画虚线（久没提的那一段
 *   用警告色），所选位置之后还没写的节点画细点线。
 * - 卷：活页夹顶层的分组，范围是它下面各章的序号；顶层直接放的章不属于任何卷。
 * - 待排：没打算怎么收的（`unplanned`）排回收；一个节点都没有的伏笔排埋设。
 */

import type {BinderNode} from "@notnotype/nb-canon/schema";

import type {AuthorName} from "../core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../core/author/ledger";
import type {Role} from "../core/foreshadowing";
import {ENTRY_TYPES} from "../shared/declarations";
import type {ChapterIndex} from "./labels";

export type TimelineLens = "volume" | "person" | "object";
export type TimelineImportance = "main" | "side" | "minor";
/** 丝弦的状态色：久没提、在途、收了、放弃了。 */
export type LaneTone = "stale" | "open" | "paid" | "dropped";

export interface TimelineVolume {
    readonly title: string;
    /** 卷里最小与最大的章序号（从 1 起）。 */
    readonly from: number;
    readonly to: number;
}

/** 一颗珠子：同一章上的节点并在一起，按“写了的优先、再按角色从收到埋”挑一个代表画。 */
export interface LaneBead {
    readonly key: string;
    readonly chapter: string;
    readonly index: number;
    readonly role: Role;
    readonly written: boolean;
    /** 这一章上的节点全是悬念答案派生的（`reveal`），在源上改。 */
    readonly derived: boolean;
    readonly nodes: readonly AuthorLedgerNode[];
}

export interface LaneSpan {
    readonly from: number;
    readonly to: number;
}

export interface TimelineLane {
    readonly id: string;
    readonly row: AuthorLedgerRow;
    readonly beads: readonly LaneBead[];
    /** 第一个到最后一个写了的节点。 */
    readonly solid: LaneSpan | null;
    /** 最后一个写了的节点到所选位置：还在途（没收完、没放弃）才有。 */
    readonly tail: (LaneSpan & {readonly stale: boolean}) | null;
    /** 所选位置（或最后写了的节点，取晚的）之后到最晚的打算写的节点。 */
    readonly future: LaneSpan | null;
    readonly tone: LaneTone;
    /** 需留心：久没提且没放弃。 */
    readonly attention: boolean;
    readonly importance: TimelineImportance;
}

export interface TimelineGroup {
    readonly key: string;
    /** 分组依据的条目；按卷看时只有一组，为 null。 */
    readonly entry: string | null;
    readonly lanes: readonly TimelineLane[];
}

/** 待排的一条：排它的哪个节点。 */
export interface UnplacedItem {
    readonly row: AuthorLedgerRow;
    readonly role: Extract<Role, "plant" | "payoff">;
}

const ROLE_RANK: Readonly<Record<Role, number>> = {payoff: 5, partial: 4, mislead: 3, echo: 2, plant: 1};
const IMPORTANCE: readonly TimelineImportance[] = ["main", "side", "minor"];

export function importanceOf(row: AuthorLedgerRow): TimelineImportance {
    return IMPORTANCE.includes(row.importance as TimelineImportance) ? (row.importance as TimelineImportance) : "side";
}

/** 活页夹顶层的分组算一卷；没有章的分组不画。 */
export function timelineVolumes(groups: readonly BinderNode[], chapters: ChapterIndex): TimelineVolume[] {
    const indexes = (node: BinderNode): number[] => {
        if (node.kind === "chapter") {
            const index = chapters.get(node.id);
            return index === undefined ? [] : [index];
        }
        return node.children.flatMap(indexes);
    };
    return groups.flatMap((node) => {
        if (node.kind !== "group") return [];
        const found = indexes(node);
        return found.length === 0 ? [] : [{title: node.title, from: Math.min(...found), to: Math.max(...found)}];
    });
}

/** 一行摆到轴上。`now` 是所选位置所在章的序号，0 表示还没到第一章（初值）。 */
export function timelineLane(row: AuthorLedgerRow, chapters: ChapterIndex, now: number): TimelineLane {
    const byChapter = new Map<number, AuthorLedgerNode[]>();
    for (const node of row.nodes) {
        const index = chapters.get(node.chapter);
        if (index === undefined) continue;
        byChapter.set(index, [...(byChapter.get(index) ?? []), node]);
    }
    const beads = [...byChapter.entries()]
        .sort(([a], [b]) => a - b)
        .map(([index, nodes]): LaneBead => {
            const sorted = [...nodes].sort((a, b) => Number(b.written) - Number(a.written) || ROLE_RANK[b.role] - ROLE_RANK[a.role]);
            const lead = sorted[0]!;
            return {key: `${row.id}:${String(index)}`, chapter: lead.chapter, index, role: lead.role, written: nodes.some((node) => node.written), derived: nodes.every((node) => node.source === "reveal"), nodes: sorted};
        });
    const written = beads.filter((bead) => bead.written).map((bead) => bead.index);
    const planned = beads.filter((bead) => !bead.written).map((bead) => bead.index);
    const firstWritten = written[0];
    const lastWritten = written.at(-1);
    const finished = row.dropped || row.stage === "paidOff";
    const attention = row.silence?.long === true && !row.dropped;
    const solid = firstWritten !== undefined && lastWritten !== undefined && lastWritten > firstWritten ? {from: firstWritten, to: lastWritten} : null;
    const tail = !finished && lastWritten !== undefined && now > lastWritten ? {from: lastWritten, to: now, stale: attention} : null;
    const lastPlanned = planned.at(-1);
    // 还一个节点都没写时从第一个打算写的节点起；写过的从最后写的与所选位置里晚的那个起（虚线已经画到所选位置）。
    const start = lastWritten === undefined ? (planned[0] ?? 0) : Math.max(lastWritten, now);
    const future = lastPlanned !== undefined && lastPlanned > start ? {from: start, to: lastPlanned} : null;
    const tone: LaneTone = row.dropped ? "dropped" : row.stage === "paidOff" ? "paid" : attention ? "stale" : "open";
    return {id: row.id, row, beads, solid, tail, future, tone, attention, importance: importanceOf(row)};
}

/**
 * 按透镜分组：按卷看是一组；按人物看按关联里的人物分（答案、敏感物件、一般关联里类型是人物的条目）；按物件看按敏感物件分。
 * 同一条伏笔可以出现在几组里。没有可归的放在最后一组（`entry` 为 null）。组按丝弦条数从多到少，再按名字。
 */
export function timelineGroups(lanes: readonly TimelineLane[], lens: TimelineLens, names: Readonly<Record<string, AuthorName>>): TimelineGroup[] {
    if (lens === "volume") return [{key: "all", entry: null, lanes}];
    const keysOf = (row: AuthorLedgerRow): string[] => {
        if (lens === "object") return [...new Set(row.objects)];
        const linked = [...row.objects, ...row.related.map((item) => item.id), ...(row.answer === null ? [] : [row.answer])];
        return [...new Set(linked)].filter((id) => names[id]?.type === ENTRY_TYPES.person && names[id]?.deleted !== true);
    };
    const groups = new Map<string, TimelineLane[]>();
    const loose: TimelineLane[] = [];
    for (const lane of lanes) {
        const keys = keysOf(lane.row);
        if (keys.length === 0) loose.push(lane);
        for (const key of keys) groups.set(key, [...(groups.get(key) ?? []), lane]);
    }
    const nameOf = (id: string) => names[id]?.name ?? id;
    const sorted = [...groups.entries()].sort(([a, left], [b, right]) => right.length - left.length || nameOf(a).localeCompare(nameOf(b), "zh-CN"));
    return [
        ...sorted.map(([entry, items]): TimelineGroup => ({key: entry, entry, lanes: items})),
        ...(loose.length === 0 ? [] : [{key: "none", entry: null, lanes: loose}]),
    ];
}

/** 搜索：名字、种类的文字、关联条目的名字里含有搜索词（不分大小写，空白分开的几个词都要有）。 */
export function laneMatches(row: AuthorLedgerRow, query: string, nameOf: (id: string) => string, kindLabel: (kind: string | null) => string): boolean {
    const words = query.trim().toLowerCase().split(/\s+/u).filter((word) => word !== "");
    if (words.length === 0) return true;
    const haystack = [nameOf(row.id), row.name, kindLabel(row.kind), ...row.objects.map(nameOf), ...row.related.map((item) => nameOf(item.id)), ...row.related.map((item) => item.note ?? "")].join("\n").toLowerCase();
    return words.every((word) => haystack.includes(word));
}

/** 待排：一个节点都没有的排埋设；埋了、没收完、也没打算怎么收的排回收。放弃的不算。 */
export function unplacedItems(rows: readonly AuthorLedgerRow[]): UnplacedItem[] {
    return rows.flatMap((row): UnplacedItem[] => {
        if (row.dropped) return [];
        if (row.nodes.length === 0) return [{row, role: "plant"}];
        return row.unplanned ? [{row, role: "payoff"}] : [];
    });
}

/**
 * 排到哪一章的建议：埋设排在所选位置的下一章；回收排在最后提到之后隔一个参考间隔（没写按 5 章），不早于所选位置的下一章。
 * 夹在 1 到章数之间。
 */
export function suggestedChapter(item: UnplacedItem, chapters: ChapterIndex, now: number, total: number): number {
    const next = now + 1;
    const last = item.row.lastMentioned === null ? undefined : chapters.get(item.row.lastMentioned);
    const wanted = item.role === "plant" ? next : Math.max(next, (last ?? now) + (item.row.interval ?? 5));
    return Math.min(Math.max(1, wanted), Math.max(1, total));
}

/** 刻度间隔：相邻两个刻度至少隔 `minGap` 像素，取 1、2、5、10、20、50…… 里够大的最小一个。 */
export function tickStep(pxPerChapter: number, minGap = 88): number {
    if (pxPerChapter <= 0) return 1;
    for (let scale = 1; ; scale *= 10) {
        for (const step of [1, 2, 5]) {
            if (step * scale * pxPerChapter >= minGap) return step * scale;
        }
    }
}

/** 第 `from` 到第 `to` 章里的刻度：第一章总在，之后是 `step` 的倍数。 */
export function ticksOf(from: number, to: number, step: number): number[] {
    const ticks = [from];
    for (let at = Math.ceil((from + 1) / step) * step; at <= to; at += step) if (at > from) ticks.push(at);
    return ticks;
}
