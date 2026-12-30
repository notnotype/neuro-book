/**
 * 章节编排的横轴（docs/specs/plot/chapter-arrange.md 输出 27、28）：节奏带与跨章伏笔跟章列用同一份章列坐标，所以列、柱、珠子的中心
 * 对得上。画布交出 `ArrangeAxis`，这里把字数、拍、伏笔节点摆到它上面；只算位置，不读不画。
 */

import type {LaneBead, LaneSpan, TimelineLane} from "../foreshadow-timeline";

/** 一章在画布内容坐标里的位置（没减横向滚动量）。 */
export interface AxisChapter {
    readonly id: string;
    /** 全书第几章，从 1 起。 */
    readonly order: number;
    readonly title: string;
    readonly volumeId: string;
    readonly x: number;
    readonly w: number;
}

/** 画布给的是一个身份不变、各项现读的对象：横滚时只有 `scrollX` 变，`chapters` 是同一个数组，照它算出的位置不用重算。 */
export interface ArrangeAxis {
    readonly chapters: readonly AxisChapter[];
    /** 画布横着滚了多少，与看得见的宽。 */
    readonly scrollX: number;
    readonly viewW: number;
    /** 左边被吸住的列头盖住的宽（多视角的视角名一列）；没有时是 0。 */
    readonly coveredLeft: number;
    /** 横排时为真；纵排的章不在横轴上，没有同轴可言。 */
    readonly horizontal: boolean;
    /** 顶栏以下、章列连同节奏带与跨章伏笔一共有多高：跨章伏笔按它定最高到几行。 */
    readonly stageH: number;
}

export const centerOf = (chapter: AxisChapter): number => chapter.x + chapter.w / 2;

/** 只画视野两侧各多一列的章：长书几百章，每滚一格不重画全部。 */
export function chaptersInView(axis: Pick<ArrangeAxis, "chapters" | "scrollX" | "viewW">, overscan = 360): readonly AxisChapter[] {
    const left = axis.scrollX - overscan;
    const right = axis.scrollX + axis.viewW + overscan;
    return axis.chapters.filter((chapter) => chapter.x + chapter.w >= left && chapter.x <= right);
}

/* ---------- 节奏带 ---------- */

export interface RhythmColumn {
    readonly chapter: AxisChapter;
    /** 正文字数；没读到、没有文件时为 null，不画柱。 */
    readonly words: number | null;
    /** 柱高占满格的比例：以全书字数最多的一章为满格。 */
    readonly bar: number;
    readonly beats: number;
    /** 落在这一章上的伏笔节点数。 */
    readonly nodes: number;
}

export function rhythmColumns(
    chapters: readonly AxisChapter[],
    words: (chapter: string) => number | null,
    beats: (chapter: string) => number,
    nodes: (chapter: string) => number,
): RhythmColumn[] {
    const counted = chapters.map((chapter) => ({chapter, words: words(chapter.id), beats: beats(chapter.id), nodes: nodes(chapter.id)}));
    const most = Math.max(0, ...counted.map((item) => item.words ?? 0));
    return counted.map((item) => ({...item, bar: most === 0 || item.words === null ? 0 : item.words / most}));
}

/** 每章有几个伏笔节点；同一条伏笔在一章里的几个节点各算各的。 */
export function nodesPerChapter(lanes: readonly TimelineLane[]): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const lane of lanes) for (const bead of lane.beads) counts.set(bead.chapter, (counts.get(bead.chapter) ?? 0) + bead.nodes.length);
    return counts;
}

/* ---------- 跨章伏笔 ---------- */

/** 两把尺：同轴跟着章列走，一次看几章；压缩把全书铺进看得见的宽。 */
export type StrandScale = "coaxial" | "book";

/** 章序号到横坐标；那一章不在轴上时为 null。 */
export type StrandAxis = (index: number) => number | null;

/** 同轴：坐标就是章列的中心。`indexOf` 是章 id 到账本里的序号。 */
export function coaxialAxis(chapters: readonly AxisChapter[], indexOf: (chapter: string) => number | undefined): StrandAxis {
    const centers = new Map<number, number>();
    for (const chapter of chapters) {
        const index = indexOf(chapter.id);
        if (index !== undefined) centers.set(index, centerOf(chapter));
    }
    return (index) => centers.get(index) ?? null;
}

/** 压缩：第一章到最后一章等分铺在 `left` 到 `right` 之间；只有一章时放在中间。 */
export function bookAxis(total: number, left: number, right: number): StrandAxis {
    const span = Math.max(0, right - left);
    return (index) => (index < 1 || index > total ? null : total === 1 ? left + span / 2 : left + ((index - 1) / (total - 1)) * span);
}

export interface StrandBead {
    readonly bead: LaneBead;
    readonly x: number;
}

export interface StrandRow {
    readonly lane: TimelineLane;
    readonly beads: readonly StrandBead[];
    readonly solid: LaneSpan | null;
    readonly tail: (LaneSpan & {readonly stale: boolean}) | null;
    readonly future: LaneSpan | null;
}

/** 久没提的在前，其次在途、收了、放弃了；同一种按第一个节点的章。没有节点的不上弦（在待排里）。 */
const TONE_ORDER = {stale: 0, open: 1, paid: 2, dropped: 3} as const;
export function strandOrder(lanes: readonly TimelineLane[]): TimelineLane[] {
    return lanes
        .filter((lane) => lane.beads.length > 0)
        .sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.beads[0]!.index - b.beads[0]!.index || a.id.localeCompare(b.id));
}

/** 一条伏笔摆到尺上：珠子的横坐标与三段线的起止（像素）。 */
export function strandRow(lane: TimelineLane, axis: StrandAxis): StrandRow {
    const span = (value: LaneSpan | null): LaneSpan | null => {
        if (value === null) return null;
        const from = axis(value.from);
        const to = axis(value.to);
        return from === null || to === null || to <= from ? null : {from, to};
    };
    const tail = span(lane.tail);
    return {
        lane,
        beads: lane.beads.flatMap((bead) => {
            const x = axis(bead.index);
            return x === null ? [] : [{bead, x}];
        }),
        solid: span(lane.solid),
        tail: tail === null || lane.tail === null ? null : {...tail, stale: lane.tail.stale},
        future: span(lane.future),
    };
}

/** 视野外最近的两颗珠子：左边最靠右的、右边最靠左的。同轴时写在行的两端，点了滚过去。 */
export function strandNeighbors(row: StrandRow, axis: Pick<ArrangeAxis, "scrollX" | "viewW" | "coveredLeft">): {readonly before: StrandBead | null; readonly after: StrandBead | null} {
    const left = axis.scrollX + axis.coveredLeft;
    const right = axis.scrollX + axis.viewW;
    return {
        before: row.beads.findLast((item) => item.x < left) ?? null,
        after: row.beads.find((item) => item.x > right) ?? null,
    };
}
