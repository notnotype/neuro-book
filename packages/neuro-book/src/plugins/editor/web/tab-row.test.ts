/** 一行标签的宽度（docs/specs/workbench/editor.md 输出 76、77）：全宽、一起收窄、放不下才滚，固定标签停在左边的条件，连续关闭时冻住的宽度。 */

import {describe, expect, test} from "bun:test";

import {holdTabRow, layoutTabRow, TAB_ROW_LEAD, TAB_ROW_LIST_BUTTON, TAB_ROW_MAX, TAB_ROW_MIN, TAB_ROW_PIN_GAP, tabRowWants} from "./tab-row";
import type {TabRowItem} from "./tab-row";

const items = (count: number, pinned = 0, full = 180): TabRowItem[] => Array.from({length: count}, (_unused, at) => ({id: `t${String(at)}`, full, pinned: at < pinned}));
const total = (widths: ReadonlyMap<string, number>): number => [...widths.values()].reduce((sum, width) => sum + width, 0);

describe("放得下与收窄", () => {
    test("放得下：每张按全宽，不滚动", () => {
        const layout = layoutTabRow({items: items(3), active: "t1", width: 800});
        expect([...layout.widths.values()]).toEqual([180, 180, 180]);
        expect(layout.overflow).toBe(false);
    });

    test("稍挤：选中的保持全宽，别的一起收窄、不低于下限，加起来不超过这一行；短名字不变宽", () => {
        const tabs = [...items(4), {id: "short", full: 70, pinned: false}];
        const layout = layoutTabRow({items: tabs, active: "t2", width: 750});
        expect(layout.overflow).toBe(false);
        expect(layout.widths.get("t2")).toBe(180);
        expect(layout.widths.get("short")).toBe(70);
        expect(layout.widths.get("t0")).toBe(layout.widths.get("t3"));
        expect(layout.widths.get("t0")).toBeLessThan(180);
        expect(layout.widths.get("t0")).toBeGreaterThanOrEqual(TAB_ROW_MIN);
        expect(total(layout.widths)).toBeLessThanOrEqual(750 - 2 * TAB_ROW_LEAD);
    });

    test("只有一张、名字比这一行还长：它收窄到刚好放得下，不出“全部标签”；再窄也留得下图标与一个字", () => {
        const one = (width: number) => layoutTabRow({items: items(1, 0, 200), active: "t0", width});
        expect(one(160)).toMatchObject({overflow: false});
        expect(one(160).widths.get("t0")).toBe(160 - 2 * TAB_ROW_LEAD);
        expect(one(73)).toMatchObject({overflow: false});
        expect(one(73).widths.get("t0")).toBe(72);
    });

    test("任意张数与宽度：不滚动时都放得下；滚动时没选中的正好是下限，选中的在滚动区里看得全", () => {
        for (let count = 1; count <= 15; count += 1) {
            for (const pinned of [0, 1, 2, 6]) {
                if (pinned > count) continue;
                for (const width of [160, 220, 353, 473, 668, 1000]) {
                    for (const active of [0, count - 1]) {
                        const tabs = items(count, pinned, 224);
                        const layout = layoutTabRow({items: tabs, active: `t${String(active)}`, width});
                        const at = JSON.stringify({count, pinned, width, active});
                        const gap = pinned > 0 && pinned < count ? TAB_ROW_PIN_GAP : 0;
                        if (!layout.overflow) {
                            expect(total(layout.widths) + gap + 2 * TAB_ROW_LEAD, at).toBeLessThanOrEqual(width);
                            continue;
                        }
                        const view = width - TAB_ROW_LIST_BUTTON - 2 * TAB_ROW_LEAD;
                        for (const tab of tabs) if (tab.id !== `t${String(active)}`) expect(layout.widths.get(tab.id), at).toBe(TAB_ROW_MIN);
                        const pins = tabs.filter((tab) => tab.pinned).reduce((sum, tab) => sum + (layout.widths.get(tab.id) ?? 0), 0);
                        const left = layout.pinsStay && active >= pinned ? view - pins - gap : view;
                        expect(layout.widths.get(`t${String(active)}`), at).toBeLessThanOrEqual(Math.max(72, left));
                    }
                }
            }
        }
    });
});

describe("放不下时的固定标签", () => {
    test("占不到四成就停在左边；太多、太窄、或者全是固定的就整排一起滚", () => {
        expect(layoutTabRow({items: items(15, 2), active: "t9", width: 1000})).toMatchObject({overflow: true, pinsStay: true});
        expect(layoutTabRow({items: items(7, 2), active: "t6", width: 640})).toMatchObject({overflow: true, pinsStay: true});
        expect(layoutTabRow({items: items(15, 6), active: "t9", width: 1000})).toMatchObject({overflow: true, pinsStay: false});
        expect(layoutTabRow({items: items(7, 2), active: "t6", width: 353})).toMatchObject({overflow: true, pinsStay: false});
        expect(layoutTabRow({items: items(9, 9), active: "t6", width: 700})).toMatchObject({overflow: true, pinsStay: false});
    });

    test("停不停住和选中的是谁无关：换标签时不会变", () => {
        for (const width of [500, 640, 700, 760, 900]) {
            const seen = new Set(items(12, 2, 200).map((tab) => layoutTabRow({items: items(12, 2, 200), active: tab.id, width}).pinsStay));
            expect(seen.size, String(width)).toBe(1);
        }
    });
});

describe("连续关闭", () => {
    test("补上来的那张用刚关掉的宽度，别的不动，行尾补上少掉的；连着关也一样", () => {
        const tabs = [...items(10), {id: "last", full: TAB_ROW_MAX, pinned: false}];
        const layout = layoutTabRow({items: tabs, active: "t4", width: 700});
        const once = holdTabRow(layout, tabs, "t4");
        expect(once.widths.get("t5")).toBe(180);
        expect(once.widths.get("t3")).toBe(TAB_ROW_MIN);
        expect(total(once.widths) + once.slack).toBe(total(layout.widths));
        const twice = holdTabRow(once, tabs.filter((tab) => tab.id !== "t4"), "t5");
        expect(twice.widths.get("t6")).toBe(180);
        expect(total(twice.widths) + twice.slack).toBe(total(layout.widths));
    });

    test("关掉最后一张、或者固定的最后一张：别的宽度都不变", () => {
        const tabs = items(9, 2);
        const layout = layoutTabRow({items: tabs, active: "t8", width: 700});
        expect(holdTabRow(layout, tabs, "t8").widths.get("t7")).toBe(TAB_ROW_MIN);
        expect(holdTabRow(layout, tabs, "t1").widths.get("t2")).toBe(TAB_ROW_MIN);
    });
});

test("按全名摆要多宽：标签之和加行首行尾，两种标签都有时再加中间的间隔", () => {
    expect(tabRowWants(items(3))).toBe(540 + 2 * TAB_ROW_LEAD);
    expect(tabRowWants(items(3, 1))).toBe(540 + 2 * TAB_ROW_LEAD + TAB_ROW_PIN_GAP);
});
