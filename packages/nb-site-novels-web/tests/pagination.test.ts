import {describe, expect, it} from "bun:test";
import type {RenderedBlock} from "@notnotype/nb-site-novels-contract/constants";

import {findAnchorPageIndex, paginateMeasuredBlocks, shouldHandleReaderArrowKey, type MeasuredBlock} from "../src/reader/pagination";

function makeBlock(index: number, heightPx: number, text = "这是一段用于测试真实高度装页的正文。"): MeasuredBlock {
    const block: RenderedBlock = {
        blockIndex: index,
        paragraphKey: `p_${String(index)}`,
        commentable: true,
        blockType: "paragraph",
        renderedHtml: `<p>${text}</p>`,
    };
    return {block, index, heightPx};
}

describe("横排分页真实测量算法与键盘焦点守卫", () => {
    it("按真实像素高度装页并留出首页章扉空间，字号重排后可找回原段落所在页", () => {
        const measured = [
            makeBlock(0, 140),
            makeBlock(1, 140),
            makeBlock(2, 140),
            makeBlock(3, 140),
            makeBlock(4, 140),
        ];
        // 首页可用 400 - 160 = 240（装下 1 块 140），后续页可用 400（装下 2 块 140+16+140=296）
        const pages = paginateMeasuredBlocks(measured, {pageBodyHeightPx: 400, folioHeightPx: 160, blockGapPx: 16});
        expect(pages.length).toBe(3);
        expect(pages[0]!.hasFolio).toBe(true);
        expect(pages[0]!.items.map((x) => x.blockIndex)).toEqual([0]);
        expect(pages[1]!.items.map((x) => x.blockIndex)).toEqual([1, 2]);
        expect(pages[2]!.items.map((x) => x.blockIndex)).toEqual([3, 4]);

        expect(findAnchorPageIndex(pages, {paragraphKey: "p_3"})).toBe(2);
    });

    it("超长纯文本段落自动拆片，且仅首片挂载段评气泡（isContinuation=false）", () => {
        const longText = "第一句正文。".repeat(80);
        const measured = [makeBlock(0, 950, longText)];
        const pages = paginateMeasuredBlocks(measured, {pageBodyHeightPx: 320, folioHeightPx: 120, blockGapPx: 12});
        expect(pages.length).toBeGreaterThanOrEqual(2);
        const allSlices = pages.flatMap((p) => p.items);
        expect(allSlices[0]!.isContinuation).toBe(false);
        expect(allSlices.slice(1).every((s) => s.isContinuation)).toBe(true);
    });

    it("方向键守卫严格排除浮层打开、修饰键、IME 组字与单选组/输入控件", () => {
        const base = {
            defaultPrevented: false,
            isComposing: false,
            metaKey: false,
            ctrlKey: false,
            altKey: false,
            shiftKey: false,
            target: null,
        };
        expect(shouldHandleReaderArrowKey(base, false)).toBe(true);
        expect(shouldHandleReaderArrowKey(base, true)).toBe(false);
        expect(shouldHandleReaderArrowKey({...base, ctrlKey: true}, false)).toBe(false);
        expect(shouldHandleReaderArrowKey({...base, isComposing: true}, false)).toBe(false);
        expect(shouldHandleReaderArrowKey({...base, defaultPrevented: true}, false)).toBe(false);
        const fakeRadio = {
            tagName: "DIV",
            isContentEditable: false,
            closest: (sel: string) => (sel.includes("radiogroup") ? {} : null),
        };
        expect(shouldHandleReaderArrowKey({...base, target: fakeRadio}, false)).toBe(false);
    });
});
