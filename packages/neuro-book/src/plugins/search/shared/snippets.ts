/**
 * 检索命中摘要与前后三段语境的裁剪与高亮区间换算（docs/specs/search/search.md 输出 3、9、11）。
 */

import {SEARCH_CONTEXT_MAX_CHARS, SEARCH_SNIPPET_MAX_CHARS, splitsSurrogatePairFallback} from "./snippet-bounds";
import type {SearchHitContext, SearchMatchRange} from "./contracts";

export {splitsSurrogatePairFallback};

function safeSliceStart(text: string, index: number): number {
    const clamped = Math.max(0, Math.min(text.length, index));
    return splitsSurrogatePairFallback(text, clamped) ? clamped - 1 : clamped;
}

function safeSliceEnd(text: string, index: number): number {
    const clamped = Math.max(0, Math.min(text.length, index));
    return splitsSurrogatePairFallback(text, clamped) ? clamped + 1 : clamped;
}

/**
 * 围绕命中区间 `[matchStart, matchEnd)` 生成不超过 `maxChars`（缺省 240）的单段摘要及摘要内相对高亮区间。
 */
export function buildBoundedSnippet(
    visibleText: string,
    matchStart: number,
    matchEnd: number,
    maxChars = SEARCH_SNIPPET_MAX_CHARS,
): {readonly snippet: string; readonly matchRanges: ReadonlyArray<SearchMatchRange>} {
    const safeStart = Math.max(0, Math.min(visibleText.length, matchStart));
    const safeEnd = Math.max(safeStart, Math.min(visibleText.length, matchEnd));
    if (visibleText.length <= maxChars) {
        return {
            snippet: visibleText,
            matchRanges: safeEnd > safeStart ? [{start: safeStart, end: safeEnd}] : [],
        };
    }

    const coreBudget = Math.max(1, maxChars - 2);
    const matchLen = Math.min(safeEnd - safeStart, coreBudget);
    const padding = Math.max(0, coreBudget - matchLen);
    const beforePad = Math.floor(padding * 0.35);
    let winStart = Math.max(0, safeStart - beforePad);
    let winEnd = Math.min(visibleText.length, winStart + coreBudget);
    if (winEnd - winStart < coreBudget) {
        winStart = Math.max(0, winEnd - coreBudget);
    }
    winStart = safeSliceStart(visibleText, winStart);
    winEnd = safeSliceEnd(visibleText, winEnd);
    if (winEnd - winStart > coreBudget && winEnd > safeStart + 2) {
        winEnd = safeSliceStart(visibleText, winStart + coreBudget);
    }

    const prefixEllipsis = winStart > 0 ? "…" : "";
    const suffixEllipsis = winEnd < visibleText.length ? "…" : "";
    const core = visibleText.slice(winStart, winEnd);
    const snippet = `${prefixEllipsis}${core}${suffixEllipsis}`;
    const relStart = Math.max(0, safeStart - winStart) + prefixEllipsis.length;
    const relEnd = Math.min(core.length, safeEnd - winStart) + prefixEllipsis.length;
    return {
        snippet,
        matchRanges: relEnd > relStart ? [{start: relStart, end: relEnd}] : [],
    };
}

/**
 * 宿主边界保护：对任意搜索域（含第三方）返回的 `snippet` 与 `matchRanges` 执行长度裁切与合法夹紧（输出 3）。
 */
export function clampProviderSnippet(
    snippet: string,
    matchRanges: ReadonlyArray<SearchMatchRange>,
    maxChars = SEARCH_SNIPPET_MAX_CHARS,
): {readonly snippet: string; readonly matchRanges: ReadonlyArray<SearchMatchRange>} {
    if (snippet.length <= maxChars) {
        const clamped = matchRanges
            .map((range) => ({
                start: Math.max(0, Math.min(snippet.length, Math.trunc(range.start))),
                end: Math.max(0, Math.min(snippet.length, Math.trunc(range.end))),
            }))
            .filter((range) => range.end > range.start);
        return {snippet, matchRanges: clamped};
    }

    const first = matchRanges[0];
    if (first !== undefined && first.end > first.start && first.start < snippet.length) {
        return buildBoundedSnippet(snippet, first.start, Math.min(snippet.length, first.end), maxChars);
    }
    const end = safeSliceStart(snippet, Math.max(1, maxChars - 1));
    const clipped = `${snippet.slice(0, end)}…`;
    const clamped = matchRanges
        .map((range) => ({
            start: Math.max(0, Math.min(end, Math.trunc(range.start))),
            end: Math.max(0, Math.min(end, Math.trunc(range.end))),
        }))
        .filter((range) => range.end > range.start);
    return {snippet: clipped, matchRanges: clamped};
}

/**
 * 构建前后各一段加本段的三段语境，总 UTF-16 长度不超过 `maxChars`（缺省 2,400，输出 9）。
 */
export function buildThreeParagraphContext(
    hitId: string,
    beforeParagraph: string | null,
    currentParagraph: string,
    afterParagraph: string | null,
    matchStart: number,
    matchEnd: number,
    maxChars = SEARCH_CONTEXT_MAX_CHARS,
): SearchHitContext {
    const safeStart = Math.max(0, Math.min(currentParagraph.length, matchStart));
    const safeEnd = Math.max(safeStart, Math.min(currentParagraph.length, matchEnd));
    const totalLen = (beforeParagraph?.length ?? 0) + currentParagraph.length + (afterParagraph?.length ?? 0);
    if (totalLen <= maxChars) {
        return {
            hitId,
            beforeParagraph,
            currentParagraph,
            afterParagraph,
            matchRanges: safeEnd > safeStart ? [{start: safeStart, end: safeEnd}] : [],
            truncated: false,
        };
    }

    // 本段优先保留最多 60% 预算（若前后为空则可吃满全部预算），剩余预算均分给上一段尾部与下一段头部。
    const hasNeighbors = (beforeParagraph !== null && beforeParagraph.length > 0) || (afterParagraph !== null && afterParagraph.length > 0);
    const currentBudget = hasNeighbors ? Math.min(currentParagraph.length, Math.max(240, Math.floor(maxChars * 0.6))) : maxChars;
    const currentBounded = buildBoundedSnippet(currentParagraph, safeStart, safeEnd, currentBudget);
    let remaining = Math.max(0, maxChars - currentBounded.snippet.length);
    let truncated = currentBounded.snippet.length < currentParagraph.length || currentParagraph.length > currentBudget;

    let clippedBefore: string | null = beforeParagraph;
    let clippedAfter: string | null = afterParagraph;

    if (clippedBefore !== null && clippedAfter !== null) {
        const half = Math.floor(remaining / 2);
        if (clippedBefore.length > half) {
            truncated = true;
            if (half <= 2) {
                clippedBefore = null;
            } else {
                const start = safeSliceEnd(clippedBefore, clippedBefore.length - (half - 1));
                clippedBefore = `…${clippedBefore.slice(start)}`;
            }
        }
        remaining = Math.max(0, maxChars - currentBounded.snippet.length - (clippedBefore?.length ?? 0));
        if (clippedAfter.length > remaining) {
            truncated = true;
            if (remaining <= 2) {
                clippedAfter = null;
            } else {
                const end = safeSliceStart(clippedAfter, remaining - 1);
                clippedAfter = `${clippedAfter.slice(0, end)}…`;
            }
        }
    } else if (clippedBefore !== null) {
        if (clippedBefore.length > remaining) {
            truncated = true;
            if (remaining <= 2) {
                clippedBefore = null;
            } else {
                const start = safeSliceEnd(clippedBefore, clippedBefore.length - (remaining - 1));
                clippedBefore = `…${clippedBefore.slice(start)}`;
            }
        }
    } else if (clippedAfter !== null) {
        if (clippedAfter.length > remaining) {
            truncated = true;
            if (remaining <= 2) {
                clippedAfter = null;
            } else {
                const end = safeSliceStart(clippedAfter, remaining - 1);
                clippedAfter = `${clippedAfter.slice(0, end)}…`;
            }
        }
    }

    return {
        hitId,
        beforeParagraph: clippedBefore,
        currentParagraph: currentBounded.snippet,
        afterParagraph: clippedAfter,
        matchRanges: [...currentBounded.matchRanges],
        truncated: truncated || totalLen > maxChars,
    };
}
