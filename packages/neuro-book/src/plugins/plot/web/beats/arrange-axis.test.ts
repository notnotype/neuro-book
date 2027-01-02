/**
 * 章节编排横轴上的摆法（docs/specs/plot/chapter-arrange.md 输出 27、28）：同轴时珠子落在章列正中，压缩时全书等分铺开，视野外的邻珠与
 * 节奏带的数。
 */

import {describe, expect, it} from "bun:test";

import type {LaneBead, TimelineLane} from "../foreshadow-timeline";
import {bookAxis, chaptersInView, coaxialAxis, nodesPerChapter, rhythmColumns, strandNeighbors, strandOrder, strandRow} from "./arrange-axis";
import type {ArrangeAxis, AxisChapter} from "./arrange-axis";

/** 第 4 章起是第二卷，前面多空一段，列距不等。 */
const chapters: AxisChapter[] = [16, 334, 652, 982, 1300].map((x, at) => ({id: `c${String(at + 1)}`, order: at + 1, title: "", volumeId: at < 3 ? "v1" : "v2", x, w: 304}));
const index = new Map(chapters.map((chapter) => [chapter.id, chapter.order]));
const axis = (scrollX: number, viewW = 640): ArrangeAxis => ({chapters, scrollX, viewW, stageH: 480, coveredLeft: 0, horizontal: true});
const coaxial = coaxialAxis(chapters, (id) => index.get(id));

const bead = (at: number, nodes = 1): LaneBead => ({key: `k${String(at)}`, index: at, chapter: `c${String(at)}`, role: "plant", written: true, derived: false, nodes: Array.from({length: nodes}, () => ({}))}) as unknown as LaneBead;
const lane = (id: string, beads: readonly LaneBead[], extra: Partial<TimelineLane> = {}): TimelineLane => ({id, beads, solid: null, tail: null, future: null, tone: "open", attention: false, ...extra}) as unknown as TimelineLane;

describe("两把尺", () => {
    it("同轴：珠子与线的两端都是章列的中心，隔卷的列距不等也对得上；章不在画布上时不画", () => {
        const row = strandRow(lane("a", [bead(1), bead(4), bead(9)], {solid: {from: 1, to: 4}, tail: {from: 4, to: 5, stale: true}, future: {from: 5, to: 9}}), coaxial);
        expect(row.beads.map((item) => item.x)).toEqual([168, 1134]);
        expect(row.solid).toEqual({from: 168, to: 1134});
        expect(row.tail).toEqual({from: 1134, to: 1452, stale: true});
        expect(row.future).toBeNull();
    });

    it("压缩：第一章与最后一章贴两端、中间等分；只有一章时在正中；书外的章没有位置", () => {
        const book = bookAxis(5, 200, 1000);
        expect([1, 2, 3, 5].map(book)).toEqual([200, 400, 600, 1000]);
        expect([book(0), book(6)]).toEqual([null, null]);
        expect(bookAxis(1, 200, 1000)(1)).toBe(600);
    });

    it("视野外最近的两颗珠子各取一颗，看得见的不算；被吸住的列头盖住的算看不见", () => {
        const row = strandRow(lane("a", [bead(1), bead(2), bead(3), bead(4), bead(5)]), coaxial);
        const near = strandNeighbors(row, axis(600));
        expect([near.before?.bead.index, near.after?.bead.index]).toEqual([2, 5]);
        expect(strandNeighbors(row, {scrollX: 600, viewW: 640, coveredLeft: 216}).before?.bead.index).toBe(3);
        const all = strandNeighbors(row, axis(0, 1700));
        expect([all.before, all.after]).toEqual([null, null]);
    });

    it("久没提的在前，其次在途、收了、放弃；同一种按第一个节点的章；没有节点的不上弦", () => {
        const lanes = [lane("dropped", [bead(1)], {tone: "dropped"}), lane("paid", [bead(1)], {tone: "paid"}), lane("late", [bead(3)]), lane("early", [bead(2)]), lane("idea", []), lane("stale", [bead(5)], {tone: "stale"})];
        expect(strandOrder(lanes).map((item) => item.id)).toEqual(["stale", "early", "late", "paid", "dropped"]);
    });
});

describe("节奏带", () => {
    it("柱以字数最多的一章为满格；没读到的章字数为 null、柱高 0；全书没有正文时都是 0", () => {
        const words: Record<string, number | null> = {c1: 500, c2: 2000, c3: null, c4: 0, c5: 1000};
        const columns = rhythmColumns(chapters, (id) => words[id]!, () => 3, () => 1);
        expect(columns.map((column) => [column.words, column.bar])).toEqual([[500, 0.25], [2000, 1], [null, 0], [0, 0], [1000, 0.5]]);
        expect(rhythmColumns(chapters, () => 0, () => 0, () => 0).every((column) => column.bar === 0)).toBe(true);
    });

    it("一章的伏笔处数按节点数，同一条在一章里的几个节点各算各的", () => {
        const counts = nodesPerChapter([lane("a", [bead(1, 2), bead(3)]), lane("b", [bead(1)])]);
        expect([counts.get("c1"), counts.get("c2"), counts.get("c3")]).toEqual([3, undefined, 1]);
    });

    it("只留视野两侧一列以内的章", () => {
        expect(chaptersInView(axis(0, 300)).map((chapter) => chapter.order)).toEqual([1, 2, 3]);
        expect(chaptersInView(axis(1300, 300)).map((chapter) => chapter.order)).toEqual([3, 4, 5]);
    });
});
