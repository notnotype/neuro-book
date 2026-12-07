import type {RenderedBlock} from "@notnotype/nb-site-novels-contract/constants";

export interface MeasuredBlock {
    readonly block: RenderedBlock;
    readonly index: number;
    readonly heightPx: number;
}

export interface PageBlockSlice {
    readonly block: RenderedBlock;
    readonly blockIndex: number;
    readonly sliceHtml?: string;
    readonly isContinuation: boolean;
}

export interface PageSheet {
    readonly pageNumber: number;
    readonly hasFolio: boolean;
    readonly items: readonly PageBlockSlice[];
}

export interface PaginationOptions {
    readonly pageBodyHeightPx: number;
    readonly folioHeightPx: number;
    readonly blockGapPx: number;
}

/** 从已净化 HTML 剥离标签得到纯文本，供估高、长段拆片与引用摘要使用。 */
export function stripHtmlToText(html: string): string {
    return html
        .replace(/<[^>]+>/gu, "")
        .replace(/&lt;/gu, "<")
        .replace(/&gt;/gu, ">")
        .replace(/&quot;/gu, '"')
        .replace(/&#39;/gu, "'")
        .replace(/&amp;/gu, "&")
        .trim();
}

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function splitPlainParagraphHtml(block: RenderedBlock, partCount: number): string[] {
    const text = stripHtmlToText(block.renderedHtml);
    if (partCount <= 1 || text.length < 40) return [block.renderedHtml];
    const isSimpleP = /^<p[^>]*>[^<]+<\/p>$/u.test(block.renderedHtml.trim());
    if (!isSimpleP) return [block.renderedHtml];

    const chunkSize = Math.ceil(text.length / partCount);
    const slices: string[] = [];
    let offset = 0;
    while (offset < text.length) {
        let end = Math.min(text.length, offset + chunkSize);
        if (end < text.length) {
            const punct = text.slice(offset, end + 16).search(/[。！？!?…\n]/u);
            if (punct > chunkSize * 0.55) {
                end = Math.min(text.length, offset + punct + 1);
            }
        }
        slices.push(`<p>${escapeHtml(text.slice(offset, end))}</p>`);
        offset = end;
    }
    return slices;
}

export function paginateMeasuredBlocks(
    measured: readonly MeasuredBlock[],
    options: PaginationOptions,
): PageSheet[] {
    const bodyBudget = Math.max(240, options.pageBodyHeightPx);
    const firstPageBudget = Math.max(120, bodyBudget - options.folioHeightPx);
    const gap = Math.max(0, options.blockGapPx);

    const pages: Array<{hasFolio: boolean; items: PageBlockSlice[]}> = [{hasFolio: true, items: []}];
    let currentBudget = firstPageBudget;
    let used = 0;

    for (const entry of measured) {
        const h = Math.max(20, entry.heightPx);
        const currentPage = pages[pages.length - 1]!;

        if (h > bodyBudget * 0.92 && entry.block.blockType === "paragraph") {
            const partCount = Math.ceil(h / (bodyBudget * 0.85));
            const htmlParts = splitPlainParagraphHtml(entry.block, partCount);
            if (htmlParts.length > 1) {
                const partHeight = h / htmlParts.length;
                for (let i = 0; i < htmlParts.length; i += 1) {
                    const p = pages[pages.length - 1]!;
                    const need = p.items.length === 0 ? partHeight : partHeight + gap;
                    if (p.items.length > 0 && used + need > currentBudget) {
                        pages.push({hasFolio: false, items: []});
                        currentBudget = bodyBudget;
                        used = 0;
                    }
                    const target = pages[pages.length - 1]!;
                    target.items.push({
                        block: entry.block,
                        blockIndex: entry.index,
                        sliceHtml: htmlParts[i]!,
                        isContinuation: i > 0,
                    });
                    used += target.items.length === 1 ? partHeight : partHeight + gap;
                }
                continue;
            }
        }

        const need = currentPage.items.length === 0 ? h : h + gap;
        if (currentPage.items.length > 0 && used + need > currentBudget) {
            pages.push({hasFolio: false, items: []});
            currentBudget = bodyBudget;
            used = 0;
        }
        const target = pages[pages.length - 1]!;
        target.items.push({
            block: entry.block,
            blockIndex: entry.index,
            isContinuation: false,
        });
        used += target.items.length === 1 ? h : h + gap;
    }

    return pages.map((p, idx) => ({
        pageNumber: idx + 1,
        hasFolio: p.hasFolio,
        items: p.items,
    }));
}

export function findAnchorPageIndex(
    pages: readonly PageSheet[],
    anchor: {readonly paragraphKey?: string | null; readonly blockIndex?: number},
): number {
    if (pages.length === 0) return 0;
    if (anchor.paragraphKey) {
        const idx = pages.findIndex((p) =>
            p.items.some((it) => it.block.paragraphKey === anchor.paragraphKey && !it.isContinuation),
        );
        if (idx >= 0) return idx;
    }
    if (anchor.blockIndex !== undefined) {
        const idx = pages.findIndex((p) => p.items.some((it) => it.blockIndex === anchor.blockIndex));
        if (idx >= 0) return idx;
    }
    return 0;
}
export interface ArrowKeyEventLike {
    readonly defaultPrevented: boolean;
    readonly isComposing: boolean;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly shiftKey: boolean;
    readonly target: unknown;
}

export function shouldHandleReaderArrowKey(event: ArrowKeyEventLike, overlayOpen: boolean): boolean {
    if (overlayOpen) return false;
    if (event.defaultPrevented || event.isComposing) return false;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;

    const target = event.target as {tagName?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown} | null;
    if (!target) return true;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || target.isContentEditable) return false;
    if (typeof target.closest === "function") {
        if (target.closest('[role="radiogroup"], [role="tablist"], [role="menu"], [role="listbox"], [role="dialog"]')) {
            return false;
        }
    }
    return true;
}
