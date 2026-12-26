/**
 * 宿主权威引文核销器、同一底稿邻段聚类窗口构建器、`keepSpans[]` 逐字存活核验与逆序无损拼接器
 * （docs/specs/writing/pipeline.md 输出 6、7）：
 *
 * - 引文核销：支持目标 `paraId` 及 `± 2` 邻段内的引号/破折号/空白归一化索引回映，要求有效非标点空白码点 `>= 4` 且命中唯一；
 *   幻觉无匹配引文直接作废，同句多现无法消歧或命中特殊块（代码块、HTML 批注、YAML 头）标为冲突转人工，模型自填的 `quoteVerified`/`pass` 一律忽略；
 * - 邻段聚类：在同一不可变底稿上将同段及间隔 `<= 1` 段的实锤 `blocker` 合并为单一 `<SELECTION>` 窗口（硬上限 `<= 4` 段）；
 *   若病灶与 `lockedBy: "human"` 段落或已核销 `keepSpan` 区间冲突，锁优先并转入 `manualConflicts`；
 * - 存活核验与逆序拼回：纯代码核对窗口内所有不重叠 `keepSpans` 原句逐字保留，最后按 `[startOffset, endOffset)` 倒序替换，
 *   未改动段、标题、分割线、批注与换行符 100% 逐字节保真。
 */

import type {
    InvariantViolation,
    KeepSpan,
    ParagraphSpan,
    PipelineInvariant,
    ReviewVerdict,
    RulerStatus,
    SpanIssue,
} from "./contracts";

const EFFECTIVE_CHAR = /[^\p{P}\p{S}\s]/gu;

interface NormalizedParagraphMap {
    readonly span: ParagraphSpan;
    readonly rawText: string;
    readonly normalized: string;
    /** `normalized` 每个 UTF-16 下标对应回整篇文档原文中的绝对 UTF-16 起点与终点。 */
    readonly normStartToDocOffset: readonly number[];
    readonly normEndToDocOffset: readonly number[];
}

function normalizeWithOffsetMap(rawText: string, docBaseOffset: number): {
    readonly normalized: string;
    readonly starts: number[];
    readonly ends: number[];
} {
    let normalized = "";
    const starts: number[] = [];
    const ends: number[] = [];
    let i = 0;
    while (i < rawText.length) {
        const ch = rawText[i]!;
        if (ch === "“" || ch === "”" || ch === "「" || ch === "」" || ch === "『" || ch === "』") {
            normalized += "\"";
            starts.push(docBaseOffset + i);
            ends.push(docBaseOffset + i + 1);
            i += 1;
        } else if (ch === "‘" || ch === "’") {
            normalized += "'";
            starts.push(docBaseOffset + i);
            ends.push(docBaseOffset + i + 1);
            i += 1;
        } else if ((ch === "—" && rawText[i + 1] === "—") || (ch === "-" && rawText[i + 1] === "-")) {
            normalized += "—";
            starts.push(docBaseOffset + i);
            ends.push(docBaseOffset + i + 2);
            i += 2;
        } else if (/\s/u.test(ch)) {
            const start = i;
            while (i < rawText.length && /\s/u.test(rawText[i]!)) i += 1;
            if (normalized.length > 0 && !normalized.endsWith(" ")) {
                normalized += " ";
                starts.push(docBaseOffset + start);
                ends.push(docBaseOffset + i);
            }
        } else {
            normalized += ch;
            starts.push(docBaseOffset + i);
            ends.push(docBaseOffset + i + 1);
            i += 1;
        }
    }
    if (normalized.endsWith(" ")) {
        normalized = normalized.slice(0, -1);
        starts.pop();
        ends.pop();
    }
    return {normalized, starts, ends};
}

function countEffectiveCodepoints(text: string): number {
    return (text.match(EFFECTIVE_CHAR) ?? []).length;
}

function isProtectedMarkdownStructure(rawParagraph: string): boolean {
    const trimmed = rawParagraph.trimStart();
    return (
        trimmed.startsWith("```")
        || trimmed.startsWith("---")
        || trimmed.startsWith("<comment")
        || trimmed.includes("</comment>")
    );
}

type QuoteResolution =
    | {readonly status: "verified"; readonly paraId: string; readonly startOffset: number; readonly endOffset: number; readonly exactQuote: string}
    | {readonly status: "ambiguous"; readonly reason: string}
    | {readonly status: "protected_structure"; readonly reason: string}
    | {readonly status: "not_found"};

function resolveQuoteInNeighborhood(
    fullText: string,
    paraMaps: readonly NormalizedParagraphMap[],
    byParaId: ReadonlyMap<string, number>,
    requestedParaId: string | undefined,
    rawQuote: string | undefined,
): QuoteResolution {
    if (rawQuote === undefined) return {status: "not_found"};
    const trimmedQuote = rawQuote.trim();
    if (countEffectiveCodepoints(trimmedQuote) < 4) {
        return {status: "not_found"};
    }
    const normQuote = normalizeWithOffsetMap(trimmedQuote, 0).normalized;
    if (normQuote.length === 0) return {status: "not_found"};

    const centerIdx = requestedParaId === undefined ? -1 : (byParaId.get(requestedParaId) ?? -1);
    const candidateIndices: number[] = [];
    if (centerIdx >= 0) {
        candidateIndices.push(centerIdx);
        for (let delta = 1; delta <= 2; delta++) {
            if (centerIdx - delta >= 0) candidateIndices.push(centerIdx - delta);
            if (centerIdx + delta < paraMaps.length) candidateIndices.push(centerIdx + delta);
        }
    } else {
        for (let idx = 0; idx < paraMaps.length; idx++) candidateIndices.push(idx);
    }

    const findOccurrencesInPara = (pm: NormalizedParagraphMap): Array<{start: number; end: number}> => {
        const hits: Array<{start: number; end: number}> = [];
        let from = 0;
        while (from <= pm.normalized.length - normQuote.length) {
            const at = pm.normalized.indexOf(normQuote, from);
            if (at === -1) break;
            const docStart = pm.normStartToDocOffset[at]!;
            const docEnd = pm.normEndToDocOffset[at + normQuote.length - 1]!;
            hits.push({start: docStart, end: docEnd});
            from = at + 1;
        }
        return hits;
    };

    // 先检查目标段自身：若目标段命中，要求在该段内唯一。
    if (centerIdx >= 0) {
        const targetMap = paraMaps[centerIdx]!;
        const directHits = findOccurrencesInPara(targetMap);
        if (directHits.length > 1) {
            return {status: "ambiguous", reason: `段落 ${targetMap.span.paraId} 内引文“${trimmedQuote.slice(0, 24)}”重复出现 ${String(directHits.length)} 次，无法唯一消歧`};
        }
        if (directHits.length === 1) {
            if (isProtectedMarkdownStructure(targetMap.rawText)) {
                return {status: "protected_structure", reason: `段落 ${targetMap.span.paraId} 含受保护块结构，转人工处理`};
            }
            const hit = directHits[0]!;
            return {
                status: "verified",
                paraId: targetMap.span.paraId,
                startOffset: hit.start,
                endOffset: hit.end,
                exactQuote: fullText.slice(hit.start, hit.end),
            };
        }
    }

    // 目标段未命中时在邻域内回映，必须整个邻域唯一命中才采信。
    const neighborHits: Array<{pm: NormalizedParagraphMap; start: number; end: number}> = [];
    for (const idx of candidateIndices) {
        if (idx === centerIdx) continue;
        const pm = paraMaps[idx]!;
        for (const hit of findOccurrencesInPara(pm)) {
            neighborHits.push({pm, start: hit.start, end: hit.end});
        }
    }
    if (neighborHits.length === 0) return {status: "not_found"};
    if (neighborHits.length > 1) {
        return {status: "ambiguous", reason: `邻近段落内引文“${trimmedQuote.slice(0, 24)}”出现 ${String(neighborHits.length)} 次，转人工确认`};
    }
    const only = neighborHits[0]!;
    if (isProtectedMarkdownStructure(only.pm.rawText)) {
        return {status: "protected_structure", reason: `段落 ${only.pm.span.paraId} 含受保护块结构，转人工处理`};
    }
    return {
        status: "verified",
        paraId: only.pm.span.paraId,
        startOffset: only.start,
        endOffset: only.end,
        exactQuote: fullText.slice(only.start, only.end),
    };
}

export interface RawRulerOutput {
    readonly plotRulerStatus: RulerStatus;
    readonly styleRulerStatus: RulerStatus;
    readonly rawViolations: readonly Omit<InvariantViolation, "quoteVerified" | "resolvedParaId" | "resolvedStart" | "resolvedEnd">[];
    readonly rawSpanIssues: readonly Omit<SpanIssue, "quoteVerified" | "ambiguous" | "resolvedParaId" | "resolvedStart" | "resolvedEnd">[];
    readonly rawKeepSpans: readonly Omit<KeepSpan, "quoteVerified" | "resolvedParaId" | "resolvedStart" | "resolvedEnd">[];
}

/**
 * 宿主权威核销双尺审稿结果并计算 `coverage`、`blockerCount` 与 `pass`（绝不采信模型自填布尔值）。
 */
export function buildAuthoritativeReviewVerdict(input: {
    readonly round: number;
    readonly text: string;
    readonly paragraphs: readonly ParagraphSpan[];
    readonly invariants: readonly PipelineInvariant[];
    readonly raw: RawRulerOutput;
}): ReviewVerdict {
    const {text, paragraphs, invariants, raw} = input;
    const validInvariantIds = new Set(invariants.map((inv) => inv.id));
    // 模型常把 `[p011_8f3a1b2c]` 简写为 `p011`：同时按完整 paraId 与 `pNNN` 序号前缀登记，避免退化为全章盲搜。
    const byParaId = new Map<string, number>();
    for (let idx = 0; idx < paragraphs.length; idx++) {
        const p = paragraphs[idx]!;
        byParaId.set(p.paraId, idx);
        const underscore = p.paraId.indexOf("_");
        if (underscore > 0 && !byParaId.has(p.paraId.slice(0, underscore))) {
            byParaId.set(p.paraId.slice(0, underscore), idx);
        }
    }
    const paraMaps: NormalizedParagraphMap[] = paragraphs.map((span) => {
        const rawText = text.slice(span.startOffset, span.endOffset);
        const mapped = normalizeWithOffsetMap(rawText, span.startOffset);
        return {
            span,
            rawText,
            normalized: mapped.normalized,
            normStartToDocOffset: mapped.starts,
            normEndToDocOffset: mapped.ends,
        };
    });

    const manualConflicts: string[] = [];

    // 1. 核销 keepSpans（仅保留在原文唯一命中的高光留白句）。
    const keepSpans: KeepSpan[] = [];
    for (const candidate of raw.rawKeepSpans) {
        const res = resolveQuoteInNeighborhood(text, paraMaps, byParaId, candidate.paraId, candidate.quote);
        if (res.status === "verified") {
            keepSpans.push({
                ...candidate,
                quote: res.exactQuote,
                quoteVerified: true,
                resolvedParaId: res.paraId,
                resolvedStart: res.startOffset,
                resolvedEnd: res.endOffset,
            });
        }
    }

    // 2. 核销剧情承重墙违规（加上纯代码确定性扫查 forbiddenTerms 直呼违规！）。
    const invariantViolations: InvariantViolation[] = [];
    const seenViolationKeys = new Set<string>();

    // 宿主确定性扫查 address_rule / forbid_topic 的 forbiddenTerms，枚举同段内全部命中以防漏抓第 2 处或与 keepSpan 的重叠冲突。
    for (const inv of invariants) {
        for (const term of inv.forbiddenTerms ?? []) {
            if (!term) continue;
            for (const pm of paraMaps) {
                let searchFrom = 0;
                while (searchFrom <= pm.rawText.length - term.length) {
                    const pos = pm.rawText.indexOf(term, searchFrom);
                    if (pos === -1) break;
                    searchFrom = pos + term.length;
                    const contextStart = Math.max(0, pos - 4);
                    const contextEnd = Math.min(pm.rawText.length, pos + term.length + 4);
                    const snippet = pm.rawText.slice(contextStart, contextEnd);
                    const key = `${inv.id}|${pm.span.paraId}|${String(pos)}`;
                    if (seenViolationKeys.has(key)) continue;
                    seenViolationKeys.add(key);
                    invariantViolations.push({
                        id: `det-${inv.id}-${pm.span.paraId}-${String(pos)}`,
                        invariantId: inv.id,
                        severity: "blocker",
                        kind: "positive_conflict",
                        paraId: pm.span.paraId,
                        quote: snippet,
                        quoteVerified: true,
                        resolvedParaId: pm.span.paraId,
                        resolvedStart: pm.span.startOffset + contextStart,
                        resolvedEnd: pm.span.startOffset + contextEnd,
                        summary: `违反承重墙（${inv.statement}）：正文出现了禁直呼词“${term}”`,
                        fixInstruction: `将“${term}”改写为符合当前视角与称谓规则的叙述表达`,
                    });
                }
            }
        }
    }

    for (const v of raw.rawViolations) {
        if (!validInvariantIds.has(v.invariantId)) continue;
        if (v.kind === "missing_fact") {
            const key = `${v.invariantId}|missing`;
            if (seenViolationKeys.has(key)) continue;
            seenViolationKeys.add(key);
            const resolvedIdx = v.paraId === undefined ? undefined : byParaId.get(v.paraId);
            invariantViolations.push({
                ...v,
                quoteVerified: true,
                ...(resolvedIdx !== undefined ? {resolvedParaId: paragraphs[resolvedIdx]!.paraId} : {}),
            });
            continue;
        }
        const res = resolveQuoteInNeighborhood(text, paraMaps, byParaId, v.paraId, v.quote);
        if (res.status === "verified") {
            const key = `${v.invariantId}|${res.paraId}|${String(res.startOffset)}`;
            if (seenViolationKeys.has(key)) continue;
            seenViolationKeys.add(key);
            invariantViolations.push({
                ...v,
                quote: res.exactQuote,
                quoteVerified: true,
                resolvedParaId: res.paraId,
                resolvedStart: res.startOffset,
                resolvedEnd: res.endOffset,
            });
        } else if (res.status === "ambiguous" || res.status === "protected_structure") {
            manualConflicts.push(res.reason);
        }
    }

    // 3. 核销文风与句段病灶（无匹配的幻觉批注自动丢弃，歧义/跨块转人工）。
    const spanIssues: SpanIssue[] = [];
    for (const issue of raw.rawSpanIssues) {
        const res = resolveQuoteInNeighborhood(text, paraMaps, byParaId, issue.paraId, issue.quote);
        if (res.status === "verified") {
            spanIssues.push({
                ...issue,
                quote: res.exactQuote,
                quoteVerified: true,
                resolvedParaId: res.paraId,
                resolvedStart: res.startOffset,
                resolvedEnd: res.endOffset,
            });
        } else if (res.status === "ambiguous" || res.status === "protected_structure") {
            manualConflicts.push(res.reason);
            spanIssues.push({
                ...issue,
                quoteVerified: false,
                ...(res.status === "ambiguous" ? {ambiguous: true} : {}),
            });
        }
        // status === "not_found" 的幻觉批注直接作废，不进入核销结果。
    }

    const plotOk = raw.plotRulerStatus === "complete" || raw.plotRulerStatus === "skipped";
    const styleOk = raw.styleRulerStatus === "complete" || raw.styleRulerStatus === "skipped";
    const coverage = plotOk && styleOk ? "complete" : "incomplete";

    const verifiedBlockerViolations = invariantViolations.filter((v) => v.quoteVerified && v.severity === "blocker");
    const verifiedBlockerSpans = spanIssues.filter((s) => s.quoteVerified && s.severity === "blocker");
    const blockerCount = verifiedBlockerViolations.length + verifiedBlockerSpans.length;
    const pass = coverage === "complete" && blockerCount === 0 && manualConflicts.length === 0;

    return {
        round: input.round,
        plotRulerStatus: raw.plotRulerStatus,
        styleRulerStatus: raw.styleRulerStatus,
        coverage,
        pass,
        blockerCount,
        invariantViolations,
        spanIssues,
        keepSpans,
        manualConflicts,
    };
}

/** 稳定问题键（用于修补后增量复核比对是否引入了新 blocker，不仅看数量，还严查问题集合是否恶化）。 */
export function verifiedBlockerSignatures(verdict: ReviewVerdict): Set<string> {
    const keys = new Set<string>();
    for (const v of verdict.invariantViolations) {
        if (v.quoteVerified && v.severity === "blocker") {
            keys.add(`inv:${v.invariantId}:${v.kind}:${(v.quote ?? "").trim()}`);
        }
    }
    for (const s of verdict.spanIssues) {
        if (s.quoteVerified && s.severity === "blocker") {
            keys.add(`span:${s.category}:${s.quote.trim()}`);
        }
    }
    return keys;
}

/* ---------- 邻段聚类窗口、keepSpans 核验与逆序拼接 ---------- */

export interface ClusteredTuneIssue {
    readonly id: string;
    readonly summary: string;
    readonly quote?: string;
    readonly fixInstruction: string;
}

export interface TuneWindow {
    readonly windowId: string;
    readonly startParaIndex: number;
    readonly endParaIndex: number;
    readonly startOffset: number;
    readonly endOffset: number;
    readonly beforeContext: string;
    readonly selectionText: string;
    readonly afterContext: string;
    readonly issues: readonly ClusteredTuneIssue[];
    /** 落在本窗口内、且与病灶不重叠的全部高光护体句：Tune 替换稿必须逐字保留。 */
    readonly requiredKeepQuotes: readonly string[];
}

export interface ClusterWindowsResult {
    readonly windows: readonly TuneWindow[];
    readonly skippedConflicts: readonly string[];
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
    return Math.max(aStart, bStart) < Math.min(aEnd, bEnd);
}

/**
 * 在不可变底稿上对已核销 `blocker` 做同段与邻段（`gap <= 1` 段）聚类，单窗口最多覆盖 `4` 段：
 * - 若目标段带 `lockedBy: "human"`，跳过并记入 `skippedConflicts`；
 * - 若病灶引文区间与已核销 `keepSpan` 重叠，锁优先、跳过该病灶并记入 `skippedConflicts`。
 */
export function clusterTuneWindows(input: {
    readonly text: string;
    readonly paragraphs: readonly ParagraphSpan[];
    readonly verdict: ReviewVerdict;
    readonly maxWindowParagraphs?: number;
}): ClusterWindowsResult {
    const {text, paragraphs, verdict} = input;
    const maxParas = Math.min(4, Math.max(1, input.maxWindowParagraphs ?? 4));
    if (paragraphs.length === 0) return {windows: [], skippedConflicts: []};

    const byParaId = new Map(paragraphs.map((p) => [p.paraId, p] as const));
    const verifiedKeeps = verdict.keepSpans.filter(
        (k) => k.quoteVerified && k.resolvedStart !== undefined && k.resolvedEnd !== undefined,
    );

    const skippedConflicts: string[] = [];
    const issuesByParaIndex = new Map<number, ClusteredTuneIssue[]>();

    const addIssueAtPara = (
        para: ParagraphSpan,
        issue: ClusteredTuneIssue,
        spanRange?: {readonly start: number; readonly end: number},
    ): void => {
        if (para.lockedBy === "human") {
            skippedConflicts.push(`段落 ${para.paraId} 已被作者手改锁定，跳过自动修补（${issue.summary}）`);
            return;
        }
        if (spanRange !== undefined) {
            const conflictingKeep = verifiedKeeps.find((keep) =>
                rangesOverlap(spanRange.start, spanRange.end, keep.resolvedStart!, keep.resolvedEnd!),
            );
            if (conflictingKeep !== undefined) {
                skippedConflicts.push(`病灶“${issue.quote ?? issue.summary}”与高光保留句“${conflictingKeep.quote}”重叠，保留原句交作者裁决`);
                return;
            }
        }
        const list = issuesByParaIndex.get(para.index) ?? [];
        list.push(issue);
        issuesByParaIndex.set(para.index, list);
    };

    for (const v of verdict.invariantViolations) {
        if (!v.quoteVerified || v.severity !== "blocker") continue;
        const targetPara =
            (v.resolvedParaId !== undefined ? byParaId.get(v.resolvedParaId) : undefined)
            ?? paragraphs[paragraphs.length - 1]!;
        addIssueAtPara(
            targetPara,
            {id: v.id, summary: v.summary, ...(v.quote === undefined ? {} : {quote: v.quote}), fixInstruction: v.fixInstruction},
            v.resolvedStart !== undefined && v.resolvedEnd !== undefined ? {start: v.resolvedStart, end: v.resolvedEnd} : undefined,
        );
    }

    for (const s of verdict.spanIssues) {
        if (!s.quoteVerified || s.severity !== "blocker" || s.resolvedParaId === undefined) continue;
        const targetPara = byParaId.get(s.resolvedParaId);
        if (targetPara === undefined) continue;
        addIssueAtPara(
            targetPara,
            {id: s.id, summary: s.summary, quote: s.quote, fixInstruction: s.fixInstruction},
            s.resolvedStart !== undefined && s.resolvedEnd !== undefined ? {start: s.resolvedStart, end: s.resolvedEnd} : undefined,
        );
    }

    const sortedIndices = [...issuesByParaIndex.keys()].sort((a, b) => a - b);
    if (sortedIndices.length === 0) {
        return {windows: [], skippedConflicts};
    }

    // 聚类：间隔 <= 1 段（nextIdx - lastIdx <= 2）且中间段未被人工锁定、且跨度不超过 maxParas 时合并为同一窗口。
    const groups: Array<{startIdx: number; endIdx: number; activeIndices: number[]}> = [];
    for (const idx of sortedIndices) {
        const current = groups.at(-1);
        if (current === undefined) {
            groups.push({startIdx: idx, endIdx: idx, activeIndices: [idx]});
            continue;
        }
        const gap = idx - current.endIdx;
        const spannedCount = idx - current.startIdx + 1;
        const bridgeLocked =
            gap === 2 && paragraphs[current.endIdx + 1]?.lockedBy === "human";
        if (gap <= 2 && !bridgeLocked && spannedCount <= maxParas) {
            current.endIdx = idx;
            current.activeIndices.push(idx);
        } else {
            groups.push({startIdx: idx, endIdx: idx, activeIndices: [idx]});
        }
    }

    const windows: TuneWindow[] = groups.map((group, winIdx) => {
        const firstPara = paragraphs[group.startIdx]!;
        const lastPara = paragraphs[group.endIdx]!;
        const startOffset = firstPara.startOffset;
        const endOffset = lastPara.endOffset;

        const beforeStartPara = paragraphs[Math.max(0, group.startIdx - 2)];
        const beforeEndPara = group.startIdx > 0 ? paragraphs[group.startIdx - 1] : undefined;
        const beforeContext =
            beforeStartPara !== undefined && beforeEndPara !== undefined && group.startIdx > 0
                ? text.slice(beforeStartPara.startOffset, beforeEndPara.endOffset)
                : "";

        const afterStartPara = group.endIdx + 1 < paragraphs.length ? paragraphs[group.endIdx + 1] : undefined;
        const afterEndPara =
            group.endIdx + 1 < paragraphs.length
                ? paragraphs[Math.min(paragraphs.length - 1, group.endIdx + 2)]
                : undefined;
        const afterContext =
            afterStartPara !== undefined && afterEndPara !== undefined
                ? text.slice(afterStartPara.startOffset, afterEndPara.endOffset)
                : "";

        const issues = group.activeIndices.flatMap((idx) => issuesByParaIndex.get(idx) ?? []);
        const requiredKeepQuotes = [
            ...new Set(
                verifiedKeeps
                    .filter((k) => k.resolvedStart! >= startOffset && k.resolvedEnd! <= endOffset)
                    .map((k) => k.quote),
            ),
        ];

        return {
            windowId: `win_${String(winIdx + 1)}`,
            startParaIndex: group.startIdx,
            endParaIndex: group.endIdx,
            startOffset,
            endOffset,
            beforeContext,
            selectionText: text.slice(startOffset, endOffset),
            afterContext,
            issues,
            requiredKeepQuotes,
        };
    });

    return {windows, skippedConflicts};
}

/** 纯代码逐字核验窗口替换文本中是否完整保留了所有 `requiredKeepQuotes`。 */
export function verifyWindowKeepSpans(
    replacementText: string,
    requiredKeepQuotes: readonly string[],
): {readonly ok: true} | {readonly ok: false; readonly missingQuotes: readonly string[]} {
    const missing = requiredKeepQuotes.filter((quote) => !replacementText.includes(quote));
    return missing.length === 0 ? {ok: true} : {ok: false, missingQuotes: missing};
}

export interface AcceptedWindowPatch {
    readonly startOffset: number;
    readonly endOffset: number;
    readonly replacement: string;
}

/**
 * 按原始 `[startOffset, endOffset)` 从后往前倒序拼接所有通过核验的局部补丁：
 * 即使前段由 2 段拆为 3 段或合为 1 段，也不漂移任何偏移，且区间外的全部段落、YAML 头、批注标签与换行符逐字节不变。
 */
export function applyWindowPatchesReverse(
    baseText: string,
    patches: readonly AcceptedWindowPatch[],
): string {
    if (patches.length === 0) return baseText;
    const ordered = [...patches].sort((a, b) => b.startOffset - a.startOffset);
    for (let i = 1; i < ordered.length; i++) {
        if (ordered[i]!.endOffset > ordered[i - 1]!.startOffset) {
            throw new RangeError("overlapping TuneWindow patches are forbidden");
        }
    }
    let result = baseText;
    for (const patch of ordered) {
        result = result.slice(0, patch.startOffset) + patch.replacement + result.slice(patch.endOffset);
    }
    return result;
}
