/** 柔光按行画：一行里被名字底色切开的几段并成一块，不留缝。 */

import {expect, it} from "bun:test";

import {lineBoxes} from "./reveal-glow";

const rect = (top: number, bottom: number, left: number, right: number) => ({top, bottom, left, right});

it("一行里被标记切开的几段并成一块，换行后另起一块，没有宽度的不算", () => {
    expect(lineBoxes([
        rect(10, 30, 100, 160),
        rect(8, 32, 160, 200),
        rect(10, 30, 200, 300),
        rect(10, 30, 300, 300),
        rect(44, 64, 40, 90),
    ])).toEqual([rect(8, 32, 100, 300), rect(44, 64, 40, 90)]);
});
