import {describe, expect, it} from "vitest";

import {packFilterBar} from "./filter-bar-pack";
import type {FilterBarPackItem} from "./filter-bar-pack";

const item = (key: string, width: number, moreWidth = width + 18): FilterBarPackItem => ({key, width, moreWidth});

describe("packFilterBar", () => {
    it("空列表与单项不收进更多", () => {
        expect(packFilterBar({items: [], moreIdleWidth: () => 80, gap: 2, available: 300})).toEqual({visibleCount: 0, naturalWidth: 0});
        expect(packFilterBar({items: [item("all", 90)], moreIdleWidth: () => 80, gap: 2, available: 50})).toEqual({visibleCount: 1, naturalWidth: 90});
    });

    it("尚未量出宽度（available <= 0）或全部放得下时全部展示", () => {
        const items = [item("all", 76), item("person", 80), item("org", 78)];
        // natural = 76 + 80 + 78 + 2*2 = 238
        expect(packFilterBar({items, moreIdleWidth: () => 84, gap: 2, available: 0})).toEqual({visibleCount: 3, naturalWidth: 238});
        expect(packFilterBar({items, moreIdleWidth: () => 84, gap: 2, available: 238})).toEqual({visibleCount: 3, naturalWidth: 238});
        expect(packFilterBar({items, moreIdleWidth: () => 84, gap: 2, available: 400})).toEqual({visibleCount: 3, naturalWidth: 238});
    });

    it("放不下时按收起区最宽项的更多显影宽与闲置宽的最大值预留，确保选中任意收起项前排个数不变", () => {
        // 5 项：前 3 项宽 80、80、80；后 2 项里有一项特别长（moreWidth = 140）。
        const items = [
            item("all", 80, 98),
            item("person", 80, 98),
            item("place", 80, 98),
            item("short", 72, 90),
            item("very-long", 122, 140),
        ];
        // k=3 时：prefix = 240，3 gaps = 6，收起 [short, very-long] 的 maxMore = max(84, 90, 140) = 140，总需 386。
        // 当 available = 385（差 1px）时，不能留 3 项（否则选中 very-long 会溢出），必须退到 k=2：
        // k=2 时：prefix = 160，2 gaps = 4，maxMore = 140，总需 304 <= 385。
        expect(packFilterBar({items, moreIdleWidth: () => 84, gap: 2, available: 386}).visibleCount).toBe(3);
        expect(packFilterBar({items, moreIdleWidth: () => 84, gap: 2, available: 385}).visibleCount).toBe(2);
    });

    it("闲置态“更多 N”比收起项都宽时按闲置态预留", () => {
        const items = [item("a", 60, 70), item("b", 60, 70), item("c", 60, 70)];
        // natural = 184；available = 170 放不下全部。
        // k=2：prefix=120 + gap*2(4) + max(idle=95, 70) = 219 > 170。
        // k=1：prefix=60 + gap*1(2) + max(idle=95, 70) = 157 <= 170。
        expect(packFilterBar({items, moreIdleWidth: () => 95, gap: 2, available: 170}).visibleCount).toBe(1);
    });

    it("极窄容器连首项加更多也放不下时保底保留首项（k = 1）", () => {
        const items = [item("all", 80, 98), item("person", 80, 98), item("place", 80, 98)];
        expect(packFilterBar({items, moreIdleWidth: () => 88, gap: 2, available: 120}).visibleCount).toBe(1);
    });
});
