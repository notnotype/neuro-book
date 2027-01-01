/** 节拍单行标签收纳算法（`beat-chip-pack.ts`）：按容器可用宽计算前排可见枚数，绝不折行、绝不溢出。 */

import {describe, expect, test} from "bun:test";

import {packBeatChips} from "./beat-chip-pack";

const OVERFLOW = (hidden: number): number => (hidden >= 10 ? 32 : 26);

describe("packBeatChips", () => {
    test("空列表与无布局宽度时返回全部枚数，避免未测量前误收起", () => {
        expect(packBeatChips({widths: [], available: 240, gap: 5, overflowWidth: OVERFLOW})).toBe(0);
        expect(packBeatChips({widths: [56, 64, 80], available: 0, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths: [56, 64, 80], available: -10, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths: [56, 64, 80], available: Number.NaN, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths: [56, 64, 80], available: Number.POSITIVE_INFINITY, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
    });

    test("仅 1 枚标签或总宽不超过可用宽时全部显示，不生成 +N", () => {
        expect(packBeatChips({widths: [190], available: 160, gap: 5, overflowWidth: OVERFLOW})).toBe(1);
        // 56 + 64 + 80 + 2 * 5 = 210
        expect(packBeatChips({widths: [56, 64, 80], available: 210, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths: [56, 64, 80], available: 320, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
    });

    test("超出可用宽时按前缀与 +N 实测宽精确取最大可完整放下的前 K 枚", () => {
        // 5 枚宽：[54, 54, 72, 96, 62]，gap = 5，+N = 26
        // 全放：338 + 20 = 358
        // k=4: 54+54+72+96 + 4*5 + 26 = 322
        // k=3: 54+54+72 + 3*5 + 26 = 221
        // k=2: 54+54 + 2*5 + 26 = 144
        // k=1: 54 + 5 + 26 = 85
        const widths = [54, 54, 72, 96, 62];
        expect(packBeatChips({widths, available: 358, gap: 5, overflowWidth: OVERFLOW})).toBe(5);
        expect(packBeatChips({widths, available: 357, gap: 5, overflowWidth: OVERFLOW})).toBe(4);
        expect(packBeatChips({widths, available: 322, gap: 5, overflowWidth: OVERFLOW})).toBe(4);
        expect(packBeatChips({widths, available: 321, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths, available: 221, gap: 5, overflowWidth: OVERFLOW})).toBe(3);
        expect(packBeatChips({widths, available: 220, gap: 5, overflowWidth: OVERFLOW})).toBe(2);
        expect(packBeatChips({widths, available: 144, gap: 5, overflowWidth: OVERFLOW})).toBe(2);
        expect(packBeatChips({widths, available: 143, gap: 5, overflowWidth: OVERFLOW})).toBe(1);
    });

    test("两位数收起数量使用更宽的 +N 占位，避免 +10 撑破单行", () => {
        // 12 枚各 50px，gap = 5
        // k=2 -> hidden=10 -> overflowWidth=32 -> needed = 100 + 10 + 32 = 142
        // 若按 26 算会误判 138 够放
        const widths = Array.from({length: 12}, () => 50);
        expect(packBeatChips({widths, available: 141, gap: 5, overflowWidth: OVERFLOW})).toBe(1);
        expect(packBeatChips({widths, available: 142, gap: 5, overflowWidth: OVERFLOW})).toBe(2);
    });

    test("极窄栏连首芯片加 +N 也放不下时：空间够首芯片缩略则保 1 枚，过窄则全收成 +N", () => {
        // 首芯片 180px，+1 宽 26px，gap 5px；扣除 31px 后剩 >= 48px（available >= 79）保 1 枚，否则 0 枚。
        expect(packBeatChips({widths: [180, 60], available: 120, gap: 5, overflowWidth: OVERFLOW})).toBe(1);
        expect(packBeatChips({widths: [180, 60], available: 79, gap: 5, overflowWidth: OVERFLOW})).toBe(1);
        expect(packBeatChips({widths: [180, 60], available: 78, gap: 5, overflowWidth: OVERFLOW})).toBe(0);
    });
});
