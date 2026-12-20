/** 章节编排第一次打开时的方向与侧栏（docs/specs/plot/chapter-arrange.md 输出 1、15）。 */

import {describe, expect, it} from "vitest";

import {arrangeDirectionFor, arrangeSideFits} from "./arrange-defaults";

describe("章节编排第一次打开时的样子", () => {
    it.each([
        ["1366 宽的窗口", 659, 578, "horizontal", false],
        ["1440 宽的窗口", 733, 710, "horizontal", false],
        ["1600 宽的窗口", 893, 710, "horizontal", false],
        ["1600 宽、很矮的窗口：侧栏不因为窗口矮就开", 893, 500, "horizontal", false],
        ["1920 宽的窗口", 1213, 890, "horizontal", true],
        ["1920 宽、很高的窗口：开了侧栏画布会高大于宽", 1213, 1010, "horizontal", false],
        ["竖着的标签页", 573, 610, "vertical", false],
    ] as const)("%s", (_name, width, height, direction, side) => {
        expect(arrangeDirectionFor(width, height)).toBe(direction);
        expect(arrangeSideFits(width, height)).toBe(side);
    });

    it("开着侧栏剩下的地方正好 760 宽时开，少一像素就收着", () => {
        expect(arrangeSideFits(1060, 700)).toBe(true);
        expect(arrangeSideFits(1059, 700)).toBe(false);
    });
});
