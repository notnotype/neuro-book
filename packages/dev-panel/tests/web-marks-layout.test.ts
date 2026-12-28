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
        const gapHtmlPath = resolve(
            import.meta.dir,
            "../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/artifacts/gap-board/index.html",
        );
        const html = readFileSync(gapHtmlPath, "utf8");
        const shotBlocks = [...html.matchAll(/<div class="shot" style="aspect-ratio:(\d+)\/(\d+)">([\s\S]*?)<\/div>(?=<\/figure>|<figure|<\/div>)/gu)];
        expect(shotBlocks.length).toBe(13);

        let totalBoxes = 0;
        const uniqueKeys = new Set<string>();

        for (const match of shotBlocks) {
            const natW = Number(match[1]);
            const natH = Number(match[2]);
            const body = match[3]!;
            const boxes = [...body.matchAll(/data-k="([^"]+)" style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%"><b[^>]*>([^<]+)(?:<span>([^<]*)<\/span>)?<\/b>/gu)];
            totalBoxes += boxes.length;
            const hasList = boxes.some((b) => (b[7] ?? "").trim() !== "") && natW !== 1440 || body.includes("蓝") || body.includes("红");

            // 分别在桌面宽图（或窄图自然宽）、中等宽与 390px 手机宽验证。
            const testWidths = natW < 450 ? [natW, 340] : [Math.min(1020, natW), 680, 358];
            for (const renderW of testWidths) {
                const renderH = Math.round((renderW * natH) / natW);
                const items: LabelLayoutItem[] = boxes.map((b, idx) => {
                    const key = b[1]!;
                    uniqueKeys.add(key);
                    const text = (b[7] ?? "").trim();
                    const compactWidth = estimateWidth(key) + 16;
                    const fullWidth = text ? compactWidth + 4 + estimateWidth(text) : compactWidth;
                    return {
                        id: `${key}-${idx}`,
                        box: {
                            x: (Number(b[2]) / 100) * renderW,
                            y: (Number(b[3]) / 100) * renderH,
                            w: (Number(b[4]) / 100) * renderW,
                            h: (Number(b[5]) / 100) * renderH,
                        },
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
});
