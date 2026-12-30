/**
 * 单段硬重置引号区间解析（docs/specs/search/search.md 输出 8）：
 * 在单个自然段的原始可见文本（折叠前）上识别闭合台词区间（`inside-quotes`）、叙述区间（`outside-quotes`）与跨界或未闭合
 * 尾部的不确定区间（`boundary-or-uncertain`）。段末强制丢弃状态栈，绝不让漏打右引号跨段传染全章。
 */

export type SearchQuoteMode = "all" | "inside-quotes" | "outside-quotes";

export type HitQuoteClassification = "inside-quotes" | "outside-quotes" | "boundary-or-uncertain";

export interface ParagraphQuoteMap {
    /** 严格闭合的外层引号内容区间 `[openIndex + 1, closeIndex)`，升序不重叠。 */
    readonly inside: ReadonlyArray<readonly [number, number]>;
    /** 不属于引号外叙述的区间（闭合引号连同开闭引号符 `[openIndex, closeIndex + 1)` 以及未闭合/错配的 `uncertain` 区间）。 */
    readonly excludedFromOutside: ReadonlyArray<readonly [number, number]>;
}

const EMPTY_QUOTE_MAP: ParagraphQuoteMap = {inside: [], excludedFromOutside: []};

const DIRECTIONAL_PAIRS: Readonly<Record<number, number>> = {
    0x201c: 0x201d, // “ -> ”
    0x2018: 0x2019, // ‘ -> ’
    0x300c: 0x300d, // 「 -> 」
    0x300e: 0x300f, // 『 -> 』
};

const DIRECTIONAL_CLOSES = new Set<number>([0x201d, 0x2019, 0x300d, 0x300f]);

function isAsciiLetter(code: number): boolean {
    return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isIntrawordApostrophe(text: string, index: number, code: number): boolean {
    if (code !== 0x27 && code !== 0xff07) return false;
    if (index <= 0 || index + 1 >= text.length) return false;
    return isAsciiLetter(text.charCodeAt(index - 1)) && isAsciiLetter(text.charCodeAt(index + 1));
}

function isQuoteCode(code: number): boolean {
    return (
        code === 0x201c ||
        code === 0x201d ||
        code === 0x2018 ||
        code === 0x2019 ||
        code === 0x300c ||
        code === 0x300d ||
        code === 0x300e ||
        code === 0x300f ||
        code === 0x22 ||
        code === 0xff02 ||
        code === 0x27 ||
        code === 0xff07
    );
}

function hasAnyQuoteCode(text: string): boolean {
    for (let i = 0; i < text.length; i += 1) {
        if (isQuoteCode(text.charCodeAt(i))) return true;
    }
    return false;
}

function findMatchingStraightQuote(text: string, fromIndex: number, quoteCode: number): number {
    for (let i = fromIndex; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code === quoteCode && !isIntrawordApostrophe(text, i, code)) {
            return i;
        }
    }
    return -1;
}

function mergeRanges(ranges: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> {
    if (ranges.length <= 1) return [...ranges];
    const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: Array<readonly [number, number]> = [sorted[0]!];
    for (let i = 1; i < sorted.length; i += 1) {
        const curr = sorted[i]!;
        const last = merged[merged.length - 1]!;
        if (curr[0] <= last[1]) {
            merged[merged.length - 1] = [last[0], Math.max(last[1], curr[1])];
        } else {
            merged.push(curr);
        }
    }
    return merged;
}

export interface QuoteParseOptions {
    /** 认不认直引号（`"`、`'` 与它们的全角写法）；缺省认。不认时它们是普通的字，不开也不关。 */
    readonly straight?: boolean;
}

export function parseParagraphQuotes(visibleText: string, options: QuoteParseOptions = {}): ParagraphQuoteMap {
    if (visibleText.length === 0 || !hasAnyQuoteCode(visibleText)) {
        return EMPTY_QUOTE_MAP;
    }

    const inside: Array<readonly [number, number]> = [];
    const excluded: Array<readonly [number, number]> = [];
    const len = visibleText.length;

    let outerOpenCode = -1;
    let outerCloseCode = -1;
    let outerOpenIndex = -1;
    let outerDepth = 0;
    let lastCleanCloseEnd = 0;

    let i = 0;
    while (i < len) {
        const code = visibleText.charCodeAt(i);
        // 书名号《》与〈〉永不当台词引号。
        if (outerDepth === 0) {
            const directionalClose = DIRECTIONAL_PAIRS[code];
            if (directionalClose !== undefined) {
                outerOpenCode = code;
                outerCloseCode = directionalClose;
                outerOpenIndex = i;
                outerDepth = 1;
                i += 1;
                continue;
            }
            if (DIRECTIONAL_CLOSES.has(code)) {
                // 栈空却遇到孤立右引号：从上一次闭合引号结束处到当前右引号含在内标为不确定，后续文字继续解析。
                excluded.push([lastCleanCloseEnd, i + 1]);
                lastCleanCloseEnd = i + 1;
                i += 1;
                continue;
            }
            if (options.straight !== false && (code === 0x22 || code === 0xff02 || code === 0x27 || code === 0xff07) && !isIntrawordApostrophe(visibleText, i, code)) {
                const closeAt = findMatchingStraightQuote(visibleText, i + 1, code);
                if (closeAt !== -1) {
                    if (closeAt > i + 1) inside.push([i + 1, closeAt]);
                    excluded.push([i, closeAt + 1]);
                    lastCleanCloseEnd = closeAt + 1;
                    i = closeAt + 1;
                    continue;
                }
                // 未闭合直引号：从该引号到段末整体标为不确定，并在段末硬重置。
                excluded.push([i, len]);
                return {inside, excludedFromOutside: mergeRanges(excluded)};
            }
            i += 1;
            continue;
        }

        // 已处于外层方向性引号内：同种开引号加深嵌套，遇到对应最外层闭引号时整体闭合。
        if (code === outerOpenCode) {
            outerDepth += 1;
        } else if (code === outerCloseCode) {
            outerDepth -= 1;
            if (outerDepth === 0) {
                if (i > outerOpenIndex + 1) {
                    inside.push([outerOpenIndex + 1, i]);
                }
                excluded.push([outerOpenIndex, i + 1]);
                lastCleanCloseEnd = i + 1;
                outerOpenCode = -1;
                outerCloseCode = -1;
                outerOpenIndex = -1;
            }
        }
        i += 1;
    }

    if (outerDepth > 0 && outerOpenIndex >= 0) {
        // 本段未闭合的外层引号：从外层开引号到本段末尾标为不确定，绝不记入 inside，也不跨段延续。
        excluded.push([outerOpenIndex, len]);
    }

    return {inside, excludedFromOutside: mergeRanges(excluded)};
}

export function classifyHitQuoteMode(map: ParagraphQuoteMap, start: number, end: number): HitQuoteClassification {
    for (const [inStart, inEnd] of map.inside) {
        if (inEnd <= start) continue;
        if (inStart > end) break;
        if (start >= inStart && end <= inEnd) {
            return "inside-quotes";
        }
    }
    for (const [exStart, exEnd] of map.excludedFromOutside) {
        if (exEnd <= start) continue;
        if (exStart >= end && start < end) break;
        const overlaps = start < end ? exStart < end && exEnd > start : exStart <= start && start < exEnd;
        if (overlaps) {
            return "boundary-or-uncertain";
        }
    }
    return "outside-quotes";
}

export function matchesQuoteMode(map: ParagraphQuoteMap, start: number, end: number, mode: SearchQuoteMode): boolean {
    if (mode === "all") return true;
    return classifyHitQuoteMode(map, start, end) === mode;
}
