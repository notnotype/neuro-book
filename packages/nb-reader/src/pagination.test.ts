import {describe, expect, it} from "bun:test";

import {
    buildSpreadPairs,
    findPageIndexForBlock,
    getBlockSpacingPx,
    pageIndexToProgress,
    paginateBlocks,
    progressToPageIndex,
    progressToScrollTop,
    scrollMetricsToProgress,
    type MeasuredBlock,
    type PaginateOptions,
} from "./pagination";
import type {ReaderBlock} from "./source";

function block(index: number, blockType = "paragraph"): ReaderBlock {
    return {blockIndex: index, paragraphKey: blockType === "paragraph" ? `p_${String(index)}` : null, commentable: blockType === "paragraph", blockType, renderedHtml: `<p>${String(index)}</p>`};
}

function measure(heights: readonly number[], types: readonly string[] = []): MeasuredBlock[] {
    return heights.map((heightPx, index) => ({block: block(index, types[index] ?? "paragraph"), heightPx}));
}

const OPTIONS: PaginateOptions = {pageHeightPx: 400, folioHeightPx: 160, fontSize: 17, paraSpacing: 0.92};

/** 每块恰好出现一次、按原顺序、没有被切开：分页最重要的不变量。 */
function expectEveryBlockOnceInOrder(measured: readonly MeasuredBlock[], pages: ReturnType<typeof paginateBlocks>): void {
    expect(pages.flatMap((page) => page.items.map((item) => item.blockIndex))).toEqual(measured.map((entry) => entry.block.blockIndex));
    for (const page of pages) {
        for (const item of page.items) expect(measured.find((entry) => entry.block.blockIndex === item.blockIndex)?.block).toBe(item);
    }
}

describe("paginateBlocks", () => {
    it("30 个普通块：每块恰好出现一次，页内不超过页高，首页留出章扉", () => {
        const measured = measure(Array.from({length: 30}, (_, index) => 60 + (index % 5) * 20));
        const pages = paginateBlocks(measured, OPTIONS);
        expectEveryBlockOnceInOrder(measured, pages);
        expect(pages[0]!.hasFolio).toBe(true);
        expect(pages.slice(1).every((page) => !page.hasFolio)).toBe(true);
        expect(pages.every((page) => page.usedHeightPx <= OPTIONS.pageHeightPx)).toBe(true);
        expect(pages.map((page) => page.pageNumber)).toEqual(pages.map((_, index) => index + 1));
    });

    it("放不下的块整块移到下一页，不留在上一页也不拆开", () => {
        // 首页可用 400 - 160 = 240：块 0（200）放得下，块 1（100 加间距）放不下，必须整块去第 2 页。
        const measured = measure([200, 100, 100]);
        const pages = paginateBlocks(measured, OPTIONS);
        expect(pages.map((page) => page.items.map((item) => item.blockIndex))).toEqual([[0], [1, 2]]);
    });

    it("超高块独占一页并页内滚动，前后的块不与它同页", () => {
        const measured = measure([100, 900, 100]);
        const pages = paginateBlocks(measured, OPTIONS);
        expectEveryBlockOnceInOrder(measured, pages);
        const tall = pages.find((page) => page.items.some((item) => item.blockIndex === 1))!;
        expect(tall.overflowScroll).toBe(true);
        expect(tall.items).toHaveLength(1);
        expect(tall.remainingHeightPx).toBe(0);
        expect(pages.filter((page) => page.overflowScroll)).toHaveLength(1);
    });

    it("第一块就是超高块时与章扉同页滚动，不留只有章扉的空页", () => {
        const pages = paginateBlocks(measure([900, 100]), OPTIONS);
        expect(pages[0]!.items.map((item) => item.blockIndex)).toEqual([0]);
        expect(pages[0]!.overflowScroll).toBe(true);
        expect(pages[0]!.hasFolio).toBe(true);
        expect(pages[1]!.items.map((item) => item.blockIndex)).toEqual([1]);
    });

    it("章扉加第一块放不下、但第一块不超高时，第一块仍留在首页并页内滚动", () => {
        const pages = paginateBlocks(measure([300, 100]), OPTIONS);
        expect(pages[0]!.items.map((item) => item.blockIndex)).toEqual([0]);
        expect(pages[0]!.overflowScroll).toBe(true);
        expect(pages[1]!.items.map((item) => item.blockIndex)).toEqual([1]);
    });

    it("最后一块是超高块时不留空页", () => {
        const pages = paginateBlocks(measure([100, 900]), OPTIONS);
        expect(pages[pages.length - 1]!.items.length).toBeGreaterThan(0);
    });

    it("没有块时只有一页章扉", () => {
        const pages = paginateBlocks([], OPTIONS);
        expect(pages).toHaveLength(1);
        expect(pages[0]).toMatchObject({hasFolio: true, items: [], overflowScroll: false, remainingHeightPx: 240});
    });

    it("页高太小时按 200 兜底，异常高的章扉最多占整页的 72%", () => {
        const pages = paginateBlocks(measure([50]), {...OPTIONS, pageHeightPx: 10, folioHeightPx: 5000});
        expect(pages[0]!.usedHeightPx).toBeLessThanOrEqual(200);
        expect(pages[0]!.items).toHaveLength(1);
    });

    it("字号与段间距变大后间距跟着变大，页数不减少", () => {
        const heights = Array.from({length: 12}, () => 90);
        const compact = paginateBlocks(measure(heights), {...OPTIONS, paraSpacing: 0.6});
        const loose = paginateBlocks(measure(heights), {...OPTIONS, paraSpacing: 1.35, fontSize: 21});
        expect(loose.length).toBeGreaterThanOrEqual(compact.length);
    });
});

describe("paginateBlocks 给末页收尾区留高度", () => {
    const layout = (pages: ReturnType<typeof paginateBlocks>) => pages.map((page) => page.items.map((item) => item.blockIndex));

    it("末页剩余高度够放收尾区时结果不变", () => {
        // 首页 160 + 100 + 16 + 100 = 376，剩 24。
        const measured = measure([100, 100]);
        const pages = paginateBlocks(measured, {...OPTIONS, tailHeightPx: 20});
        expect(layout(pages)).toEqual([[0, 1]]);
        expect(pages[0]!.overflowScroll).toBe(false);
    });

    it("剩余不足时把末页最后一块挪到新页，收尾区跟着新页", () => {
        const measured = measure([100, 100]);
        const pages = paginateBlocks(measured, {...OPTIONS, tailHeightPx: 30});
        expectEveryBlockOnceInOrder(measured, pages);
        expect(layout(pages)).toEqual([[0], [1]]);
        expect(pages.map((page) => page.pageNumber)).toEqual([1, 2]);
        // 被挪走块的账从原末页扣掉：原末页的已占高度只剩章扉加首块。
        expect(pages[0]).toMatchObject({usedHeightPx: 260, remainingHeightPx: 140, overflowScroll: false});
        expect(pages[1]).toMatchObject({hasFolio: false, usedHeightPx: 100, remainingHeightPx: 300, overflowScroll: false});
    });

    it("多页章只动最后一页，更早的页不变", () => {
        const measured = measure([100, 150, 150, 60]);
        const base = paginateBlocks(measured, OPTIONS);
        expect(layout(base)).toEqual([[0], [1, 2, 3]]);
        const withTail = paginateBlocks(measured, {...OPTIONS, tailHeightPx: 30});
        expect(layout(withTail)).toEqual([[0], [1, 2], [3]]);
        expectEveryBlockOnceInOrder(measured, withTail);
        expect(withTail[1]).toMatchObject({usedHeightPx: 316, remainingHeightPx: 84});
    });

    it("挪到新页后加上收尾区仍装不下时，新页页内滚动", () => {
        const measured = measure([100, 200, 184]);
        const pages = paginateBlocks(measured, {...OPTIONS, tailHeightPx: 250});
        expectEveryBlockOnceInOrder(measured, pages);
        expect(layout(pages)).toEqual([[0], [1], [2]]);
        expect(pages[2]).toMatchObject({overflowScroll: true, remainingHeightPx: 0});
        expect(pages[1]!.overflowScroll).toBe(false);
    });

    it("末页只有一块时挪不动，直接页内滚动", () => {
        const measured = measure([100, 380]);
        const base = paginateBlocks(measured, OPTIONS);
        expect(layout(base)).toEqual([[0], [1]]);
        const pages = paginateBlocks(measured, {...OPTIONS, tailHeightPx: 30});
        expect(layout(pages)).toEqual([[0], [1]]);
        expect(pages[1]!.overflowScroll).toBe(true);
        expect(pages[0]!.overflowScroll).toBe(false);
    });

    it("首页带章扉且只有一块时挪不动，直接页内滚动，不留只有章扉的空页", () => {
        const pages = paginateBlocks(measure([100]), {...OPTIONS, tailHeightPx: 200});
        expect(layout(pages)).toEqual([[0]]);
        expect(pages[0]).toMatchObject({hasFolio: true, overflowScroll: true});
    });

    it("没有块时章扉容不下收尾区也页内滚动", () => {
        expect(paginateBlocks([], {...OPTIONS, tailHeightPx: 300})[0]).toMatchObject({items: [], overflowScroll: true});
        expect(paginateBlocks([], {...OPTIONS, tailHeightPx: 100})[0]).toMatchObject({items: [], overflowScroll: false});
    });

    it("末页本来就是页内滚动的超高块页时不再动", () => {
        const measured = measure([100, 900]);
        expect(layout(paginateBlocks(measured, {...OPTIONS, tailHeightPx: 80}))).toEqual(layout(paginateBlocks(measured, OPTIONS)));
    });

    it("tailHeightPx 缺省或为 0 时与不传逐页相同", () => {
        const measured = measure(Array.from({length: 30}, (_, index) => 60 + (index % 5) * 20));
        const base = paginateBlocks(measured, OPTIONS);
        expect(paginateBlocks(measured, {...OPTIONS, tailHeightPx: 0})).toEqual(base);
    });

    it("各种末页余量下每块恰好出现一次、没有空页", () => {
        for (let tail = 0; tail <= 400; tail += 7) {
            for (let count = 1; count <= 9; count += 1) {
                const measured = measure(Array.from({length: count}, (_, index) => 50 + ((index * 37) % 90)));
                const pages = paginateBlocks(measured, {...OPTIONS, tailHeightPx: tail});
                expectEveryBlockOnceInOrder(measured, pages);
                expect(pages.every((page) => page.items.length > 0)).toBe(true);
                // 末页要么装得下收尾区，要么页内可滚。
                const last = pages[pages.length - 1]!;
                expect(last.overflowScroll || OPTIONS.pageHeightPx - last.usedHeightPx >= tail).toBe(true);
            }
        }
    });
});

describe("getBlockSpacingPx", () => {
    it("第一块之前没有间距", () => {
        expect(getBlockSpacingPx(null, "paragraph", 17, 0.92)).toBe(0);
    });

    it("同类正文块用基础间距，标题前后与呼吸块的间距不同", () => {
        const base = getBlockSpacingPx("paragraph", "paragraph", 20, 0.92);
        expect(base).toBe(18);
        expect(getBlockSpacingPx("paragraph", "heading", 20, 0.92)).toBeGreaterThan(base);
        expect(getBlockSpacingPx("heading", "paragraph", 20, 0.92)).toBeLessThan(base);
        expect(getBlockSpacingPx("paragraph", "callout", 20, 0.92)).toBeGreaterThan(base);
        expect(getBlockSpacingPx("footnote", "footnote", 20, 0.92)).toBeLessThan(base);
    });
});

describe("对开页与定位", () => {
    const pages = paginateBlocks(measure(Array.from({length: 9}, () => 150)), OPTIONS);

    it("两两配对，奇数页时最后一对右页为空", () => {
        const pairs = buildSpreadPairs(pages);
        expect(pairs).toHaveLength(Math.ceil(pages.length / 2));
        expect(pairs.map((pair) => pair.spreadIndex)).toEqual(pairs.map((_, index) => index));
        expect(pairs[0]!.left).toBe(pages[0]!);
        expect(pairs[0]!.right).toBe(pages[1]!);
        expect(pairs[pairs.length - 1]!.right).toBe(pages.length % 2 === 0 ? pages[pages.length - 1]! : null);
    });

    it("按段落键找到所在页，键找不到时退回块序号，都找不到回第一页", () => {
        const target = pages.findIndex((page) => page.items.some((item) => item.blockIndex === 7));
        expect(findPageIndexForBlock(pages, {paragraphKey: "p_7"})).toBe(target);
        expect(findPageIndexForBlock(pages, {paragraphKey: "p_missing", blockIndex: 7})).toBe(target);
        expect(findPageIndexForBlock(pages, {paragraphKey: "p_missing", blockIndex: 99})).toBe(0);
        expect(findPageIndexForBlock(pages, {})).toBe(0);
    });
});

describe("进度换算", () => {
    it("单页：首页 0、末页 100，只有一页时是 100", () => {
        expect(pageIndexToProgress(0, 5, false)).toBe(0);
        expect(pageIndexToProgress(4, 5, false)).toBe(100);
        expect(pageIndexToProgress(2, 5, false)).toBe(50);
        expect(pageIndexToProgress(0, 1, false)).toBe(100);
    });

    it("对开：按左页对齐，页下标 1 与 0 同一对", () => {
        expect(pageIndexToProgress(1, 6, true)).toBe(pageIndexToProgress(0, 6, true));
        expect(pageIndexToProgress(4, 6, true)).toBe(100);
        expect(pageIndexToProgress(0, 2, true)).toBe(100);
    });

    it("进度与页下标往返不越界，对开页总落在左页", () => {
        for (const total of [1, 2, 5, 8, 13]) {
            for (const percent of [0, 25, 50, 99, 100, 150, -20]) {
                const single = progressToPageIndex(percent, total, false);
                expect(single).toBeGreaterThanOrEqual(0);
                expect(single).toBeLessThanOrEqual(total - 1);
                const spread = progressToPageIndex(percent, total, true);
                expect(spread % 2).toBe(0);
                expect(spread).toBeLessThanOrEqual(total - 1);
            }
        }
    });

    it("滚动进度：内容不够一屏算 100，超出范围夹在 0 到 100", () => {
        expect(scrollMetricsToProgress(0, 500, 800)).toBe(100);
        expect(scrollMetricsToProgress(500, 1500, 500)).toBe(50);
        expect(scrollMetricsToProgress(-10, 1500, 500)).toBe(0);
        expect(scrollMetricsToProgress(5000, 1500, 500)).toBe(100);
        expect(progressToScrollTop(50, 1500, 500)).toBe(500);
        expect(progressToScrollTop(120, 1500, 500)).toBe(1000);
        expect(progressToScrollTop(50, 400, 800)).toBe(0);
    });
});
