/**
 * 节奏带与跨章伏笔的 Lab 样本（docs/specs/plot/chapter-arrange.md 输出 27、28）：伏笔用脉络轴的 120 章样本，章列照编排页的宽与间距
 * 排开，横滚停在指定的章。
 */
import type {ArrangeAxis} from "../beats/arrange-axis";
import {timelineLane} from "../foreshadow-timeline";
import {chapterIndex} from "../labels";
import {longSample} from "./foreshadow-sample";

const COLUMN = 304;
const GAP = 14;

/** `at` 是停在最左边的章；`viewW` 是看得见的宽。 */
export function sampleAxis(at: number, viewW: number, horizontal = true): ArrangeAxis {
    const chapters = longSample().chapters.map((chapter) => ({id: chapter.id, order: chapter.index, title: "", volumeId: "", x: 16 + (chapter.index - 1) * (COLUMN + GAP), w: COLUMN}));
    return {chapters: horizontal ? chapters : [], scrollX: (at - 1) * (COLUMN + GAP), viewW, coveredLeft: 0, horizontal, stageH: 760};
}

/** 场景里能写成 JSON 的那些；章的序号表与名字由夹具用 `sampleLookups` 补。 */
export function sampleStrands() {
    const sample = longSample();
    const chapters = chapterIndex(sample.chapters);
    return {lanes: sample.rows.map((row) => timelineLane(row, chapters, sample.now)), now: sample.now};
}

export function sampleLookups() {
    const sample = longSample();
    return {chapters: chapterIndex(sample.chapters), nameOf: (id: string) => sample.names[id]?.name ?? id};
}

/** 字数有长有短；第 40 章没读到，写到的第 42 章之后没有正文。 */
export const sampleWords = (chapter: string): number | null => {
    const index = Number(chapter.slice(3));
    return index === 40 ? null : index > 42 ? 0 : 1800 + ((index * 977) % 2600);
};
