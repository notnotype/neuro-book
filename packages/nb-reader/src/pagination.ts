/**
 * 分页与进度换算：纯函数。渲染层先把每个块在目标列宽下量出真实高度（`MeasuredBlock`），再交给这里装页。
 * 行为合同见 `docs/specs/site/novels.md` 输出 14。
 */

import type {ReaderParaSpacing} from "./prefs";
import type {ReaderBlock} from "./source";

export interface MeasuredBlock {
    readonly block: ReaderBlock;
    readonly heightPx: number;
}

export interface ReaderPageSheet {
    readonly pageNumber: number;
    readonly hasFolio: boolean;
    readonly items: readonly ReaderBlock[];
    /** 单块高过整页可用高度时独占一页，渲染层在页内纵向滚动，不裁切文字。 */
    readonly overflowScroll: boolean;
    /** 估算已占高度（含章扉与块间距）。 */
    readonly usedHeightPx: number;
    /** 页尾剩余空白；独占的超高页记为 0。 */
    readonly remainingHeightPx: number;
}

/**
 * 对开的一对。收尾屏（“本章完”、作者的话与章末操作）画在这一章第一个没有页的叶上：
 * 奇数页时最后一对是 `right` 为 `null`，收尾在右叶；偶数页时末尾多一个两叶都是 `null` 的章末对，收尾在左叶、右叶是空白纸。
 * 章末对不属于任何块，也不算正文页（总页数、页码与进度都不含它）。
 */
export interface SpreadPair {
    readonly spreadIndex: number;
    readonly left: ReaderPageSheet | null;
    readonly right: ReaderPageSheet | null;
}

/** 前后留有较大呼吸的块类型：与它相邻的块间距按 1.25 倍。 */
const BREATHING_BLOCK_TYPES: ReadonlySet<string> = new Set(["callout", "bilingual", "blockquote", "align", "hr", "list", "table", "math", "code"]);

/**
 * 块间距，由相邻两块的类型决定，滚动与分页共用。`prevType` 为 `null` 表示第一块，间距为 0。
 */
export function getBlockSpacingPx(prevType: string | null, nextType: string, fontSize: number, paraSpacing: ReaderParaSpacing): number {
    if (prevType === null) return 0;
    const base = Math.round(fontSize * paraSpacing);
    if (nextType === "heading") return Math.round(base * 1.55);
    if (prevType === "heading") return Math.round(base * 0.72);
    if (nextType === "footnote" && prevType === "footnote") return Math.round(base * 0.55);
    if (nextType === "footnote") return Math.round(base * 1.35);
    if (prevType === "hr" || nextType === "hr") return Math.round(base * 1.15);
    if (BREATHING_BLOCK_TYPES.has(prevType) || BREATHING_BLOCK_TYPES.has(nextType)) return Math.round(base * 1.25);
    return base;
}

export interface PaginateOptions {
    readonly pageHeightPx: number;
    /** 首页章扉的真实高度。 */
    readonly folioHeightPx: number;
    readonly fontSize: number;
    readonly paraSpacing: ReaderParaSpacing;
    /**
     * 末页收尾区（作者的话与章末操作）的真实高度，含它与正文之间的外边距；缺省或 0 表示末页不留位置。
     * 收尾区只跟在最后一页后面，所以只有最后一页要为它留高度。
     */
    readonly tailHeightPx?: number;
}

interface PageDraft {
    readonly hasFolio: boolean;
    readonly items: ReaderBlock[];
    overflowScroll: boolean;
    usedHeightPx: number;
}

/**
 * 按块的真实高度装页。不变量：每个块恰好出现在一页里，任何块都不被切开；放不下就整块移到下一页。
 * 单块比整页还高时独占一页并置 `overflowScroll`，由渲染层在页内滚动。
 * 首页要留出章扉：章扉加首块也放不下时，首块仍留在首页并页内滚动，避免出现只有章扉的空页。
 * 末页要留出收尾区（`tailHeightPx`）：装不下时把末页最后一块整块挪到新页，挪不动或挪了仍装不下就页内滚动，收尾区不被裁掉。
 */
export function paginateBlocks(measured: readonly MeasuredBlock[], options: PaginateOptions): ReaderPageSheet[] {
    const pageHeight = Math.max(200, Math.floor(options.pageHeightPx));
    // 章扉最多占整页的 72%，否则一个异常高的章扉会把正文挤出首页。
    const folioHeight = Math.max(0, Math.min(Math.ceil(options.folioHeightPx), Math.floor(pageHeight * 0.72)));
    const pages: PageDraft[] = [{hasFolio: true, items: [], overflowScroll: false, usedHeightPx: folioHeight}];
    const startNewPage = (): PageDraft => {
        const page: PageDraft = {hasFolio: false, items: [], overflowScroll: false, usedHeightPx: 0};
        pages.push(page);
        return page;
    };

    for (const entry of measured) {
        const blockHeight = Math.max(1, Math.ceil(entry.heightPx));
        let current = pages[pages.length - 1]!;

        if (blockHeight > pageHeight) {
            if (current.items.length > 0) {
                current = startNewPage();
            } else if (current.hasFolio && folioHeight + blockHeight > pageHeight) {
                // 首块就是超高块：与章扉同页滚动，不单留一页空章扉。
                current.overflowScroll = true;
                current.items.push(entry.block);
                current.usedHeightPx = folioHeight + blockHeight;
                startNewPage();
                continue;
            }
            current.items.push(entry.block);
            current.overflowScroll = true;
            current.usedHeightPx = blockHeight;
            startNewPage();
            continue;
        }

        const prevType = current.items.length > 0 ? current.items[current.items.length - 1]!.blockType : null;
        const needed = getBlockSpacingPx(prevType, entry.block.blockType, options.fontSize, options.paraSpacing) + blockHeight;
        if (needed <= pageHeight - current.usedHeightPx) {
            current.items.push(entry.block);
            current.usedHeightPx += needed;
            continue;
        }
        if (current.hasFolio && current.items.length === 0) {
            current.items.push(entry.block);
            current.overflowScroll = true;
            current.usedHeightPx = folioHeight + blockHeight;
            startNewPage();
            continue;
        }
        const next = startNewPage();
        next.items.push(entry.block);
        next.usedHeightPx = blockHeight;
    }

    // 超高块之后总会预开一页，最后若没有块落进去就丢掉，但至少留首页。
    while (pages.length > 1 && pages[pages.length - 1]!.items.length === 0) pages.pop();

    reserveTailRoom(pages, measured, pageHeight, options);

    return pages.map((page, index) => ({
        pageNumber: index + 1,
        hasFolio: page.hasFolio,
        items: page.items,
        overflowScroll: page.overflowScroll,
        usedHeightPx: page.usedHeightPx,
        remainingHeightPx: page.overflowScroll ? 0 : Math.max(0, pageHeight - page.usedHeightPx),
    }));
}

/**
 * 给末页的收尾区留高度，原地改 `pages`。收尾区排在末页块的后面，末页块装得接近满页时它会被页面裁掉。
 * 只挪一块就够：挪出去的块独自成末页，页内除它以外全是空白；它加收尾区仍超过整页时页内滚动，收尾区在滚动范围里。
 */
function reserveTailRoom(pages: PageDraft[], measured: readonly MeasuredBlock[], pageHeight: number, options: PaginateOptions): void {
    const tailHeight = Math.ceil(options.tailHeightPx ?? 0);
    const last = pages[pages.length - 1]!;
    if (tailHeight <= 0 || last.overflowScroll || pageHeight - last.usedHeightPx >= tailHeight) return;

    // 页内至少两块才能挪走一块而不留下空页或只有章扉的页。
    if (last.items.length < 2) {
        last.overflowScroll = true;
        return;
    }
    const moved = last.items.pop()!;
    const movedHeight = Math.max(1, Math.ceil(measured.find((entry) => entry.block === moved)!.heightPx));
    const prevType = last.items[last.items.length - 1]!.blockType;
    last.usedHeightPx -= getBlockSpacingPx(prevType, moved.blockType, options.fontSize, options.paraSpacing) + movedHeight;
    pages.push({hasFolio: false, items: [moved], overflowScroll: pageHeight - movedHeight < tailHeight, usedHeightPx: movedHeight});
}

/** 单页数组两两配成对开页；奇数页时最后一对的右页为 `null`，偶数页时末尾再补一个章末对（见 `SpreadPair`）。 */
export function buildSpreadPairs(pages: readonly ReaderPageSheet[]): SpreadPair[] {
    const pairs: SpreadPair[] = [];
    for (let index = 0; index < pages.length; index += 2) {
        pairs.push({spreadIndex: pairs.length, left: pages[index]!, right: pages[index + 1] ?? null});
    }
    if (pages.length > 0 && pages.length % 2 === 0) pairs.push({spreadIndex: pairs.length, left: null, right: null});
    return pairs;
}

/** 正文最后一页的下标；对开时是最后一对正文的左页。进度、阅读位置与“跳到末页”都以它为终点。 */
export function lastBodyPageIndex(totalPages: number, isSpread: boolean): number {
    const total = Math.max(1, totalPages);
    return isSpread ? Math.floor((total - 1) / 2) * 2 : total - 1;
}

/** 翻页最远能到的页下标：对开且页数为偶数时比正文最后一对再往后一对（章末对），其余与 `lastBodyPageIndex` 相同。 */
export function lastStopPageIndex(totalPages: number, isSpread: boolean): number {
    const body = lastBodyPageIndex(totalPages, isSpread);
    return isSpread && Math.max(1, totalPages) % 2 === 0 ? body + 2 : body;
}

/** 按段落键、再按块序号反查所在页的下标；都找不到回到第一页。 */
export function findPageIndexForBlock(pages: readonly ReaderPageSheet[], target: {readonly paragraphKey?: string | null; readonly blockIndex?: number | null}): number {
    if (target.paragraphKey) {
        const byKey = pages.findIndex((sheet) => sheet.items.some((item) => item.paragraphKey === target.paragraphKey));
        if (byKey >= 0) return byKey;
    }
    if (typeof target.blockIndex === "number" && target.blockIndex >= 0) {
        const byIndex = pages.findIndex((sheet) => sheet.items.some((item) => item.blockIndex === target.blockIndex));
        if (byIndex >= 0) return byIndex;
    }
    return 0;
}

/** 页下标换算成 0 到 100 的进度；对开页按左页对齐，最后一对正文（含其后的章末对）的进度是 100。 */
export function pageIndexToProgress(pageIndex: number, totalPages: number, isSpread: boolean): number {
    const total = Math.max(1, totalPages);
    if (total <= 1) return 100;
    if (isSpread) {
        const maxLeft = lastBodyPageIndex(total, true);
        if (maxLeft <= 0) return 100;
        const aligned = Math.min(maxLeft, Math.max(0, Math.floor(pageIndex / 2) * 2));
        return Math.round((aligned / maxLeft) * 100);
    }
    const clamped = Math.min(total - 1, Math.max(0, pageIndex));
    return Math.round((clamped / (total - 1)) * 100);
}

/** 进度换算成页下标；对开页时返回所在对开页的左页下标。 */
export function progressToPageIndex(percent: number, totalPages: number, isSpread: boolean): number {
    const total = Math.max(1, totalPages);
    const ratio = Math.min(1, Math.max(0, percent / 100));
    if (isSpread) {
        const spreadCount = Math.ceil(total / 2);
        return Math.round(ratio * Math.max(0, spreadCount - 1)) * 2;
    }
    return Math.round(ratio * (total - 1));
}

export function scrollMetricsToProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 1) return 100;
    return Math.min(100, Math.max(0, Math.round((scrollTop / maxScroll) * 100)));
}

export function progressToScrollTop(percent: number, scrollHeight: number, clientHeight: number): number {
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    return Math.round(maxScroll * Math.min(1, Math.max(0, percent / 100)));
}
