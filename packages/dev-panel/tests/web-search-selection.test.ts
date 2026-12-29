import {describe, expect, test} from "bun:test";
import {selectedIndexOf} from "../src/web/host/search-selection.js";

const list = (...keys: string[]) => keys.map((key) => ({key}));

describe("全局搜索的选中项", () => {
    test("前面插进新结果时仍是同一条；没选过时一直是第一条", () => {
        expect(selectedIndexOf(list("a", "b"), "b")).toBe(1);
        expect(selectedIndexOf(list("x", "a", "y", "b"), "b")).toBe(3);
        expect(selectedIndexOf(list("x", "a"), null)).toBe(0);
    });

    test("选中的那条没了就回到第一条", () => {
        expect(selectedIndexOf(list("x", "y"), "b")).toBe(0);
        expect(selectedIndexOf([], "b")).toBe(0);
    });
});
