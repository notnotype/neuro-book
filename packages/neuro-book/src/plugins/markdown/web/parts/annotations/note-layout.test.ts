/** 行下小字的排位（docs/specs/workbench/prose-marks.md 的“行下的小字”）：每个字按 10 像素算宽，内边距左右各 4。 */

import {describe, expect, test} from "bun:test";

import {layoutNotes, noteSize} from "./note-layout";
import type {NoteAsk, NoteMetrics} from "./note-layout";

const METRICS: NoteMetrics = {width: 400, fontSize: 17, lineHeight: 33.15};
const measure = (text: string): number => text.length * 10 + 8;
const ask = (key: string, left: number, text: string, extra: Partial<NoteAsk> = {}): NoteAsk => ({key, left, middle: 100, text, ...extra});
const spots = (asks: NoteAsk[], readings: Parameters<typeof layoutNotes>[2] = [], metrics = METRICS) => layoutNotes(metrics, asks, readings, measure).spots.map(({key, text, x, width}) => [key, text, x, width]);

describe("行下小字的排位", () => {
    test("写在字的下面、和字左对齐，离行中线 12 像素；正文字号变大时跟着远一点，小字自己不变大", () => {
        expect(layoutNotes(METRICS, [ask("a", 50, "埋下")], [], measure)).toEqual({size: {font: 11.5, line: 15}, spots: [{key: "a", text: "埋下", clipped: false, x: 46, y: 112, width: 28}]});
        const large = layoutNotes({width: 400, fontSize: 34, lineHeight: 66}, [ask("a", 50, "埋下")], [], measure);
        expect([large.size?.font, large.spots[0]!.y]).toEqual([11.5, 124]);
    });

    test("同一段里下面还有一行时往上贴一点，离下一行远些；一行里有一条这样就整行一起", () => {
        const top = (followed: boolean): number => layoutNotes(METRICS, [ask("a", 0, "埋下"), ask("b", 200, "回收", {followed})], [], measure).spots[1]!.y;
        expect(top(true)).toBeLessThan(top(false));
        const both = layoutNotes(METRICS, [ask("a", 0, "埋下"), ask("b", 200, "回收", {followed: true})], [], measure).spots;
        expect(both[0]!.y).toBe(both[1]!.y);
    });

    test("行距紧时小字先往上贴着字写，写不下才缩小，再紧就一条也不写", () => {
        const at = (lineHeight: number) => layoutNotes({...METRICS, lineHeight}, [ask("a", 0, "埋下", {followed: true})], [], measure);
        // 缺省行距（17 像素 1.8 倍）：抬到离行中线 10 像素，字只小一点，仍写得出；14 像素正文同样写得出。
        expect([at(30.6).spots[0]!.y, at(30.6).size?.font]).toEqual([110, 10.25]);
        expect(noteSize({fontSize: 14, lineHeight: 25.2})).not.toBeNull();
        expect(noteSize({fontSize: 17, lineHeight: 33.15})?.font).toBe(11.5);
        expect(noteSize({fontSize: 17, lineHeight: 29})?.font).toBeLessThan(11);
        expect(noteSize({fontSize: 17, lineHeight: 25.5})).toBeNull();
        expect(layoutNotes({...METRICS, lineHeight: 25.5}, [ask("a", 0, "埋下")], [], measure).spots).toEqual([]);
    });

    test("同一行的几条推开 8 像素；最右边的从栏边收回来，把前面的一起往左挤", () => {
        expect(spots([ask("a", 0, "一二三四"), ask("b", 20, "五六")])).toEqual([["a", "一二三四", -4, 48], ["b", "五六", 52, 28]]);
        expect(spots([ask("a", 340, "一二三四"), ask("b", 380, "五六七八")])).toEqual([["a", "一二三四", 300, 48], ["b", "五六七八", 356, 48]]);
    });

    test("不同行的互不影响；行中线差一两个像素（有注音）的仍算同一行、写在同一高度", () => {
        const two = layoutNotes(METRICS, [ask("a", 0, "一二三四"), ask("b", 0, "五六", {middle: 133})], [], measure).spots;
        expect(two.map(({x, y}) => [x, y])).toEqual([[-4, 112], [-4, 145]]);
        const same = layoutNotes(METRICS, [ask("a", 0, "一二三四"), ask("b", 0, "五六", {middle: 101.5})], [], measure).spots;
        expect(same.map(({x, y}) => [x, y])).toEqual([[-4, 114], [52, 114]]);
    });

    test("一行放不下：从后往前换成短的；没有短的保留整句；还放不下就从后往前不写", () => {
        const long = "一二三四五六七八九十一二三四五六七八九十";
        expect(spots([ask("a", 0, long, {short: "甲"}), ask("b", 200, long, {short: "乙"})]).map(([key, text]) => [key, text])).toEqual([["a", long], ["b", "乙"]]);
        expect(spots([ask("a", 0, long), ask("b", 200, long)]).map(([key]) => key)).toEqual(["a"]);
    });

    test("只剩一条仍比栏宽：占满一栏、截断，不出栏", () => {
        const [spot] = layoutNotes({...METRICS, width: 100}, [ask("a", 60, "一二三四五六七八九十一二三")], [], measure).spots;
        expect(spot).toMatchObject({x: -4, width: 108, clipped: true});
    });

    test("下一行的读音占着的地方让开：挪到最近放得下的一截；读音不在这个高度就不让", () => {
        const reading = {left: 60, right: 90, top: 114, bottom: 126};
        expect(spots([ask("a", 50, "一二三四")], [reading])).toEqual([["a", "一二三四", 9, 48]]);
        expect(spots([ask("a", 70, "一二三四")], [reading])).toEqual([["a", "一二三四", 93, 48]]);
        expect(spots([ask("a", 50, "一二三四")], [{...reading, top: 140, bottom: 152}])).toEqual([["a", "一二三四", 46, 48]]);
    });

    test("读音之间放不下整句时换短的，再放不下截断，太窄就不写", () => {
        const readings = [{left: 60, right: 300, top: 114, bottom: 126}, {left: 360, right: 396, top: 114, bottom: 126}];
        expect(spots([ask("a", 0, "一二三四五六七八", {short: "甲乙"})], readings)).toEqual([["a", "甲乙", -4, 28]]);
        expect(spots([ask("a", 0, "一二三四五六七八")], readings)).toEqual([["a", "一二三四五六七八", -4, 61]]);
        expect(spots([ask("a", 0, "一二三四五六七八")], [{left: 0, right: 400, top: 114, bottom: 126}])).toEqual([]);
    });
});
