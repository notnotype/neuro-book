import {describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {layoutMarkLabels, type LabelLayoutItem, type PlacedLabel} from "../src/web/bridge/marks-layout.js";

function estimateWidth(text: string): number {
    let px = 0;
    for (const ch of text) px += ch.codePointAt(0)! > 0x7f ? 12.2 : 7.0;
    return Math.ceil(px);
}

function overlapCount(placed: readonly PlacedLabel[]): number {
    let overlaps = 0;
    for (let i = 0; i < placed.length; i += 1) {
        const a = placed[i]!;
        for (let j = i + 1; j < placed.length; j += 1) {
            const b = placed[j]!;
            if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) {
                overlaps += 1;
            }
        }
    }
    return overlaps;
}

describe("Agent 标注标签自动避让（t27 阶段 3）", () => {
    test("紧挨在一起的一排小框，标签自动错开且全部落在画布内", () => {
        const items: LabelLayoutItem[] = Array.from({length: 6}, (_, i) => ({
            id: `m-${i}`,
            box: {x: 100 + i * 52, y: 12, w: 46, h: 28},
            fullWidth: 128,
            compactWidth: 38,
            height: 22,
        }));
        const placed = layoutMarkLabels(960, 600, items, {hasList: true});
        expect(placed).toHaveLength(6);
        expect(overlapCount(placed)).toBe(0);
        for (const p of placed) {
            expect(p.x).toBeGreaterThanOrEqual(0);
            expect(p.y).toBeGreaterThanOrEqual(0);
            expect(p.x + p.w).toBeLessThanOrEqual(960);
            expect(p.y + p.h).toBeLessThanOrEqual(600);
        }
    });

    test("实物回归：w00076 t07 gap-board 全部 13 张图（74 处框 / 68 处独立标注）在桌面与 390px 均实现 0 标签重叠", () => {
        // 样本取自 w00076 t07 gap-board 的第二版（提交 3511464bdb）；记录里的评审板之后改过版，测试不能读它。
        const shots = JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/marks-gap-board.json"), "utf8")) as Array<{
            width: number;
            height: number;
            /** 图里有蓝框或红框。 */
            list: boolean;
            /** `[题号, left%, top%, width%, height%, 标签文字]` */
            boxes: Array<[string, number, number, number, number, string]>;
        }>;
        expect(shots.length).toBe(13);

        let totalBoxes = 0;
        const uniqueKeys = new Set<string>();

        for (const {width: natW, height: natH, list, boxes} of shots) {
            totalBoxes += boxes.length;
            const hasList = boxes.some((box) => box[5].trim() !== "") && natW !== 1440 || list;

            // 分别在桌面宽图（或窄图自然宽）、中等宽与 390px 手机宽验证。
            const testWidths = natW < 450 ? [natW, 340] : [Math.min(1020, natW), 680, 358];
            for (const renderW of testWidths) {
                const renderH = Math.round((renderW * natH) / natW);
                const items: LabelLayoutItem[] = boxes.map(([key, left, top, width, height, label], idx) => {
                    uniqueKeys.add(key);
                    const text = label.trim();
                    const compactWidth = estimateWidth(key) + 16;
                    const fullWidth = text ? compactWidth + 4 + estimateWidth(text) : compactWidth;
                    return {
                        id: `${key}-${idx}`,
                        box: {x: (left / 100) * renderW, y: (top / 100) * renderH, w: (width / 100) * renderW, h: (height / 100) * renderH},
                        fullWidth,
                        compactWidth,
                        height: 22,
                    };
                });

                const placed = layoutMarkLabels(renderW, renderH, items, {hasList});
                expect(placed).toHaveLength(items.length);
                expect(overlapCount(placed)).toBe(0);
                for (const p of placed) {
                    expect(p.x).toBeGreaterThanOrEqual(0);
                    expect(p.y).toBeGreaterThanOrEqual(0);
                    expect(p.x + p.w).toBeLessThanOrEqual(renderW + 0.5);
                    expect(p.y + p.h).toBeLessThanOrEqual(renderH + 0.5);
                }
            }
        }

        expect(totalBoxes).toBe(74);
        expect(uniqueKeys.size).toBe(68);
    });

    test("放大看图下宽横条右侧有留白时优先放框右侧不盖上一行正文，被迫压字时标记 overlapsContent", () => {
        // 模拟聊天页“派出去的活收成一条”横条：左侧宽条，右边有充足空白区域。
        const items: LabelLayoutItem[] = [
            {
                id: "wide-bar",
                box: {x: 240, y: 420, w: 360, h: 36},
                fullWidth: 168,
                compactWidth: 42,
                height: 22,
            },
        ];
        const placed = layoutMarkLabels(1100, 720, items, {hasList: false});
        expect(placed).toHaveLength(1);
        // 放在框右侧（x >= box.x + box.w），不压到框正上方的聊天正文行。
        expect(placed[0]!.x).toBeGreaterThanOrEqual(240 + 360);
        expect(placed[0]!.y).toBeGreaterThanOrEqual(420);
        expect(placed[0]!.y + placed[0]!.h).toBeLessThanOrEqual(420 + 36);
        expect(placed[0]!.overlapsContent).toBe(false);

        // 当宽横条撑满整行宽度、左右都放不下而被迫落在上下方时，标记 overlapsContent 供放大看图半透明呈现。
        const fullWidth: LabelLayoutItem[] = [
            {
                id: "full-wide-bar",
                box: {x: 8, y: 200, w: 1084, h: 36},
                fullWidth: 168,
                compactWidth: 42,
                height: 22,
            },
        ];
        const placedFull = layoutMarkLabels(1100, 720, fullWidth, {hasList: false});
        expect(placedFull[0]!.overlapsContent).toBe(true);

        // 顶部小页签（如“主页 2”）不算宽横条，上方贴顶、右侧被邻居占住时优先落正下方空白区，不往左盖住标题。
        const topTabs: LabelLayoutItem[] = [
            {id: "tab-home", box: {x: 310, y: 12, w: 76, h: 28}, fullWidth: 64, compactWidth: 34, height: 22},
            {id: "tab-files", box: {x: 420, y: 12, w: 96, h: 28}, fullWidth: 96, compactWidth: 34, height: 22},
        ];
        const placedTabs = layoutMarkLabels(1100, 720, topTabs, {hasList: false});
        expect(placedTabs[0]!.y).toBeGreaterThanOrEqual(12 + 28);
        expect(placedTabs[1]!.x).toBeGreaterThanOrEqual(420 + 96);
    });
});
