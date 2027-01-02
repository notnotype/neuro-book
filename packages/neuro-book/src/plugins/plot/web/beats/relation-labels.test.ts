/** 人物关系图线上的字（docs/specs/plot/author-ui.md 输出 37）：几个人、字多长、朝哪边，都不互相盖住，不盖头像与名字。 */

import {describe, expect, test} from "bun:test";

import {MAP_WIDTH, mapLayout} from "./chapter-people";
import type {Relation} from "./chapter-people";
import {curveOf, labelWidth, placeLabels, textWidth} from "./relation-labels";

const relation = (from: string, to: string): Relation => ({from, to, address: null, attitude: null, relation: null, note: null, conflict: false});
const cross = (a: {x: number; y: number; w: number; h: number}, b: {x: number; y: number; w: number; h: number}): boolean => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

function placed(names: readonly string[], pairs: readonly (readonly [number, number])[], words: readonly string[]) {
    const relations = pairs.map(([from, to]) => relation(names[from]!, names[to]!));
    const {spots, radius, height} = mapLayout(names, relations);
    const labels = placeLabels(relations.map((item) => ({key: `${item.from}>${item.to}`, words, curve: curveOf(spots.get(item.from)!, spots.get(item.to)!, radius, names.length === 2 ? 64 : names.length === 3 ? 48 : 34)})), names.map((name) => ({name, spot: spots.get(name)!})), radius, height);
    return {labels: [...labels.values()], spots, radius, height};
}
const bothWays = (count: number): readonly (readonly [number, number])[] => Array.from({length: count}, (_, from) => Array.from({length: count}, (__, to) => [from, to] as const)).flat().filter(([from, to]) => from !== to);
const around = (count: number): readonly (readonly [number, number])[] => bothWays(count).filter(([from, to]) => from === 0 || to === 0);

const SHORT = ["叫「哥哥」· 还在生气", "叫「哥哥」"];
const LONG = ["叫「从小一起长大的那个人」· 说不清楚的感激…", "叫「从小一起长大的那个人」"];
const CASES = [
    ["两人互指", ["星瑕", "星瑾"], bothWays(2)],
    ["三人两两互指", ["星瑕", "彗", "星瑾"], bothWays(3)],
    ["三人里一对互指、一个只指过来", ["星瑕", "彗", "星瑾"], [[1, 0], [0, 2], [2, 0]]],
    ["五人都和一个人互指", ["星瑕", "彗", "星瑾", "陈老师", "银行经理"], around(5)],
    ["名字很长", ["亚历山德拉公主", "银白长发的女孩", "面板背后的声音"], bothWays(3)],
] as const satisfies readonly (readonly [string, readonly string[], readonly (readonly [number, number])[]])[];

describe("关系图线上的字", () => {
    for (const [title, names, pairs] of CASES) for (const [size, words] of [["短", SHORT], ["长", LONG]] as const) {
        test(`${title}，字${size}：不互相盖住，不盖头像与名字，不出框`, () => {
            const {labels, spots, radius, height} = placed(names, pairs, words);
            // 三个人以内每条都写得下；再多时至少写下一半，别的点开看。
            expect(labels.length).toBeGreaterThanOrEqual(names.length <= 3 ? pairs.length : pairs.length / 2);
            const boxes = labels.map((label) => ({x: label.x, y: label.y, w: label.width, h: 19}));
            for (const [at, box] of boxes.entries()) {
                expect(box.x - box.w / 2).toBeGreaterThanOrEqual(0);
                expect(box.x + box.w / 2).toBeLessThanOrEqual(MAP_WIDTH);
                expect(box.y - 9.5).toBeGreaterThanOrEqual(0);
                expect(box.y + 9.5).toBeLessThanOrEqual(height);
                for (const other of boxes.slice(at + 1)) expect(cross(box, other)).toBe(false);
                for (const name of names) {
                    const spot = spots.get(name)!;
                    expect(cross(box, {x: spot.x, y: spot.y, w: radius * 2, h: radius * 2})).toBe(false);
                    expect(cross(box, {x: spot.x, y: spot.y + (spot.above ? -(radius + 10) : radius + 9), w: textWidth(name, 11), h: 11})).toBe(false);
                }
            }
            // 底框装得下写出来的字。
            for (const label of labels) expect(label.width).toBeGreaterThanOrEqual(labelWidth(label.text));
        });
    }

    test("地方够时写全，不先写简的", () => {
        expect(placed(["星瑕", "星瑾"], bothWays(2), SHORT).labels.map((label) => label.text)).toEqual([SHORT[0]!, SHORT[0]!]);
    });
});
