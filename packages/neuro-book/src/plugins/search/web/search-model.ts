/**
 * 全书查找与安全替换 Phase 2 前端纯视图模型（docs/specs/search/search.md）：
 * - 热力谱分组、密度分档与连续断档自动诊断；
 * - 别名与马甲语境标注解析（有则展示、无则简洁不留空）；
 * - 卷 → 章 → 命中阅读序分组与替换态三级勾选（全书/卷/章/单处）状态计算；
 * - 零 `v-html` 的纯数据片段切分（命中高亮与行内红绿 Diff）。
 */

import {foldText1To1} from "../shared/contracts";
import type {
    ChapterDistributionSlot,
    ReplaceChapterPreview,
    ReplaceEditPreview,
    SearchDistribution,
    SearchHit,
    SearchMatchRange,
} from "../shared/contracts";

export type SearchDomainFilter = "all" | "writing.chapters" | "canon.entities" | "plot.beats";

export type HeatmapDensity = "zero" | "low" | "mid" | "high";

export interface HeatmapChapterBar {
    readonly slot: ChapterDistributionSlot;
    readonly density: HeatmapDensity;
    /** 柱高百分比（12–100）。 */
    readonly heightPct: number;
    /** 是否落入自动诊断出的最长连续断档区。 */
    readonly isGap: boolean;
}

export interface HeatmapVolumeBand {
    readonly key: string;
    readonly title: string;
    readonly groupPath: ReadonlyArray<string>;
    readonly totalHits: number;
    readonly capped: boolean;
    readonly firstChapterNumber: number;
    readonly lastChapterNumber: number;
    readonly chapters: ReadonlyArray<HeatmapChapterBar>;
}

export interface HeatmapGapInsight {
    readonly startChapterNumber: number;
    readonly endChapterNumber: number;
    readonly length: number;
    readonly volumeTitle: string | null;
    readonly chapterIds: ReadonlySet<string>;
}

export interface HeatmapAnalysis {
    readonly totalChapters: number;
    readonly matchedChapters: number;
    readonly totalBinderHits: number;
    readonly unarrangedHits: number;
    readonly hasCappedChapter: boolean;
    readonly volumes: ReadonlyArray<HeatmapVolumeBand>;
    readonly gap: HeatmapGapInsight | null;
}

const MIN_SILENCE_GAP_CHAPTERS = 3;

/**
 * 解析别名字符串中的可选马甲/称呼语境标注（如 `"苏阿七（卷一微服化名）"` 或 `"清寒师姐 · 同门称呼"`）。
 * 未携带语境时 `context` 为 `null`，界面不留空位。
 */
export interface ParsedAliasTerm {
    readonly raw: string;
    readonly term: string;
    readonly context: string | null;
}

export function parseAliasTerm(raw: string): ParsedAliasTerm {
    const trimmed = raw.trim();
    const parenMatch = /^(.+?)\s*[（(]([^）)]+)[）)]$/u.exec(trimmed);
    if (parenMatch !== null) {
        const term = parenMatch[1]!.trim();
        const context = parenMatch[2]!.trim();
        if (term.length > 0 && context.length > 0) {
            return {raw, term, context};
        }
    }
    const dotMatch = /^(.+?)\s*[·|]\s*(.+)$/u.exec(trimmed);
    if (dotMatch !== null) {
        const term = dotMatch[1]!.trim();
        const context = dotMatch[2]!.trim();
        if (term.length > 0 && context.length > 0) {
            return {raw, term, context};
        }
    }
    return {raw, term: trimmed, context: null};
}

/**
 * 按 `binder.xml` 阅读序分析全书章节分布：划分分卷谱带、计算归一化密度档，并诊断最长连续断档未提区间。
 */
export function analyzeSearchDistribution(distribution: SearchDistribution | null): HeatmapAnalysis | null {
    if (distribution === null || distribution.chapters.length === 0) return null;
    const slots = distribution.chapters;
    let maxCount = 0;
    let matchedChapters = 0;
    let firstHitIndex = -1;
    let lastHitIndex = -1;

    for (let i = 0; i < slots.length; i += 1) {
        const slot = slots[i]!;
        if (slot.count > 0) {
            matchedChapters += 1;
            if (slot.count > maxCount) maxCount = slot.count;
            if (firstHitIndex === -1) firstHitIndex = i;
            lastHitIndex = i;
        }
    }

    // 在首次出场之后扫描连续 0 命中区间（优先取首尾出场之间的连续断档；若末次出场后仍有显著长静默也纳入对比）。
    let bestGap: {readonly startIdx: number; readonly endIdx: number} | null = null;
    if (firstHitIndex !== -1) {
        let runStart = -1;
        for (let i = firstHitIndex; i < slots.length; i += 1) {
            const isZero = slots[i]!.count === 0;
            if (isZero) {
                if (runStart === -1) runStart = i;
            } else if (runStart !== -1) {
                const runEnd = i - 1;
                const runLen = runEnd - runStart + 1;
                if (
                    runLen >= MIN_SILENCE_GAP_CHAPTERS &&
                    (bestGap === null || runLen > bestGap.endIdx - bestGap.startIdx + 1)
                ) {
                    bestGap = {startIdx: runStart, endIdx: runEnd};
                }
                runStart = -1;
            }
        }
        // 末次出场之后若直到全书末尾持续断档且不少于阈值，同样提示（如伏笔长期未回收）。
        if (runStart !== -1 && lastHitIndex < slots.length - 1) {
            const runEnd = slots.length - 1;
            const runLen = runEnd - runStart + 1;
            if (
                runLen >= MIN_SILENCE_GAP_CHAPTERS &&
                (bestGap === null || runLen > bestGap.endIdx - bestGap.startIdx + 1)
            ) {
                bestGap = {startIdx: runStart, endIdx: runEnd};
            }
        }
    }

    const gapChapterIds = new Set<string>();
    let gap: HeatmapGapInsight | null = null;
    if (bestGap !== null) {
        for (let i = bestGap.startIdx; i <= bestGap.endIdx; i += 1) {
            gapChapterIds.add(slots[i]!.chapterId);
        }
        const firstGapSlot = slots[bestGap.startIdx]!;
        const lastGapSlot = slots[bestGap.endIdx]!;
        const firstVol = firstGapSlot.groupPath[0] ?? null;
        const lastVol = lastGapSlot.groupPath[0] ?? null;
        gap = {
            startChapterNumber: firstGapSlot.chapterNumber,
            endChapterNumber: lastGapSlot.chapterNumber,
            length: bestGap.endIdx - bestGap.startIdx + 1,
            volumeTitle: firstVol !== null && firstVol === lastVol ? firstVol : null,
            chapterIds: gapChapterIds,
        };
    }

    const densityOf = (count: number): HeatmapDensity => {
        if (count <= 0 || maxCount <= 0) return "zero";
        const ratio = count / maxCount;
        if (ratio >= 0.6 && count >= 3) return "high";
        if (ratio >= 0.36) return "mid";
        return "low";
    };

    const heightPctOf = (count: number): number => {
        if (count <= 0 || maxCount <= 0) return 14;
        return Math.round(24 + (count / maxCount) * 76);
    };

    // 按顶层卷分组折叠相邻章节（无卷分组时合成一个默认卷带）。
    const bands: Array<{
        readonly key: string;
        readonly title: string;
        readonly groupPath: ReadonlyArray<string>;
        totalHits: number;
        capped: boolean;
        firstChapterNumber: number;
        lastChapterNumber: number;
        chapters: HeatmapChapterBar[];
    }> = [];

    for (const slot of slots) {
        const volTitle = slot.groupPath[0] ?? "";
        const key = volTitle === "" ? "__root__" : volTitle;
        const bar: HeatmapChapterBar = {
            slot,
            density: densityOf(slot.count),
            heightPct: heightPctOf(slot.count),
            isGap: gapChapterIds.has(slot.chapterId),
        };
        const prev = bands[bands.length - 1];
        if (prev !== undefined && prev.key === key) {
            prev.totalHits += slot.count;
            if (slot.capped) prev.capped = true;
            prev.lastChapterNumber = slot.chapterNumber;
            prev.chapters.push(bar);
        } else {
            bands.push({
                key,
                title: volTitle,
                groupPath: volTitle === "" ? [] : [volTitle],
                totalHits: slot.count,
                capped: slot.capped,
                firstChapterNumber: slot.chapterNumber,
                lastChapterNumber: slot.chapterNumber,
                chapters: [bar],
            });
        }
    }

    return {
        totalChapters: slots.length,
        matchedChapters,
        totalBinderHits: distribution.totalBinderHits,
        unarrangedHits: distribution.unarrangedHits,
        hasCappedChapter: distribution.hasCappedChapter,
        volumes: bands,
        gap,
    };
}

export interface GroupedChapterBucket {
    readonly key: string;
    readonly chapterId: string | null;
    readonly chapterNumber: number | null;
    readonly chapterTitle: string;
    readonly address: string;
    readonly inBinder: boolean;
    readonly dirty: boolean;
    readonly hits: ReadonlyArray<SearchHit>;
}

export interface GroupedVolumeBucket {
    readonly key: string;
    readonly title: string | null;
    readonly groupPath: ReadonlyArray<string>;
    readonly unarranged: boolean;
    readonly totalHits: number;
    readonly chapters: ReadonlyArray<GroupedChapterBucket>;
}

/** 将正文命中严格按阅读序（卷 → 章）分组，未编排文稿隔离在末尾只读分组。 */
export function groupChapterHits(hits: ReadonlyArray<SearchHit>): ReadonlyArray<GroupedVolumeBucket> {
    const binderVolumes: Array<{
        readonly key: string;
        readonly title: string | null;
        readonly groupPath: ReadonlyArray<string>;
        totalHits: number;
        chapters: Array<GroupedChapterBucket & {hits: SearchHit[]}>;
        chapterByKey: Map<string, GroupedChapterBucket & {hits: SearchHit[]}>;
    }> = [];
    const volumeByKey = new Map<string, (typeof binderVolumes)[number]>();

    const unarrangedChapters: Array<GroupedChapterBucket & {hits: SearchHit[]}> = [];
    const unarrangedByKey = new Map<string, GroupedChapterBucket & {hits: SearchHit[]}>();

    for (const hit of hits) {
        if (hit.meta.kind !== "chapter") continue;
        const meta = hit.meta;
        if (!meta.inBinder) {
            let bucket = unarrangedByKey.get(meta.address);
            if (bucket === undefined) {
                bucket = {
                    key: `unarranged:${meta.address}`,
                    chapterId: null,
                    chapterNumber: null,
                    chapterTitle: meta.chapterTitle,
                    address: meta.address,
                    inBinder: false,
                    dirty: meta.dirty,
                    hits: [],
                };
                unarrangedByKey.set(meta.address, bucket);
                unarrangedChapters.push(bucket);
            }
            bucket.hits.push(hit);
            continue;
        }

        const volKey = meta.groupPath.length > 0 ? meta.groupPath.join("\u001f") : "__default__";
        let vol = volumeByKey.get(volKey);
        if (vol === undefined) {
            vol = {
                key: volKey,
                title: meta.groupPath.length > 0 ? meta.groupPath.join(" · ") : null,
                groupPath: meta.groupPath,
                totalHits: 0,
                chapters: [],
                chapterByKey: new Map(),
            };
            volumeByKey.set(volKey, vol);
            binderVolumes.push(vol);
        }

        const chKey = meta.chapterId ?? meta.address;
        let ch = vol.chapterByKey.get(chKey);
        if (ch === undefined) {
            ch = {
                key: `ch:${chKey}`,
                chapterId: meta.chapterId ?? null,
                chapterNumber: meta.chapterNumber ?? null,
                chapterTitle: meta.chapterTitle,
                address: meta.address,
                inBinder: true,
                dirty: meta.dirty,
                hits: [],
            };
            vol.chapterByKey.set(chKey, ch);
            vol.chapters.push(ch);
        }
        ch.hits.push(hit);
        vol.totalHits += 1;
    }

    const result: GroupedVolumeBucket[] = binderVolumes.map((vol) => ({
        key: vol.key,
        title: vol.title,
        groupPath: vol.groupPath,
        unarranged: false,
        totalHits: vol.totalHits,
        chapters: vol.chapters,
    }));

    if (unarrangedChapters.length > 0) {
        result.push({
            key: "__unarranged__",
            title: null,
            groupPath: [],
            unarranged: true,
            totalHits: unarrangedChapters.reduce((acc, ch) => acc + ch.hits.length, 0),
            chapters: unarrangedChapters,
        });
    }

    return result;
}

export type TriCheckState = "checked" | "indeterminate" | "unchecked";

/** 计算某条正文命中在安全替换模式下的勾选态与可替换状态。 */
export function isHitSelectedForReplace(
    hit: SearchHit,
    excludedChapterIds: ReadonlySet<string>,
    excludedHitIds: ReadonlySet<string>,
): boolean {
    if (!hit.replaceable || hit.meta.kind !== "chapter" || !hit.meta.inBinder) return false;
    const chapterId = hit.meta.chapterId;
    if (chapterId !== undefined && excludedChapterIds.has(chapterId)) return false;
    const anchor = hit.meta.replaceHitId ?? hit.hitId;
    return !excludedHitIds.has(anchor) && !excludedHitIds.has(hit.hitId);
}

/** 计算章节级复选框三态（全部选中 / 部分选中 / 未选中）。 */
export function chapterReplaceCheckState(
    hits: ReadonlyArray<SearchHit>,
    excludedChapterIds: ReadonlySet<string>,
    excludedHitIds: ReadonlySet<string>,
): {readonly state: TriCheckState; readonly selected: number; readonly replaceable: number} {
    let replaceable = 0;
    let selected = 0;
    for (const hit of hits) {
        if (!hit.replaceable || hit.meta.kind !== "chapter" || !hit.meta.inBinder) continue;
        replaceable += 1;
        if (isHitSelectedForReplace(hit, excludedChapterIds, excludedHitIds)) selected += 1;
    }
    if (replaceable === 0 || selected === 0) return {state: "unchecked", selected, replaceable};
    if (selected === replaceable) return {state: "checked", selected, replaceable};
    return {state: "indeterminate", selected, replaceable};
}

/** 计算替换计划经当前豁免过滤后剩余的可执行章节数与替换处数。 */
export function countActivePlanEdits(
    chapters: ReadonlyArray<ReplaceChapterPreview>,
    totalChapters: number,
    totalEdits: number,
    excludedChapterIds: ReadonlySet<string>,
    excludedHitIds: ReadonlySet<string>,
): {readonly chapters: number; readonly edits: number} {
    if (excludedChapterIds.size === 0 && excludedHitIds.size === 0) {
        return {chapters: totalChapters, edits: totalEdits};
    }
    if (chapters.length === totalChapters) {
        let activeChapters = 0;
        let activeEdits = 0;
        for (const ch of chapters) {
            if (excludedChapterIds.has(ch.chapterId)) continue;
            if (ch.edits.length === ch.editCount) {
                const kept = ch.edits.filter((edit) => !excludedHitIds.has(edit.hitId)).length;
                if (kept > 0) {
                    activeChapters += 1;
                    activeEdits += kept;
                }
            } else {
                const excludedInChapter = ch.edits.filter((edit) => excludedHitIds.has(edit.hitId)).length;
                const kept = Math.max(0, ch.editCount - excludedInChapter);
                if (kept > 0) {
                    activeChapters += 1;
                    activeEdits += kept;
                }
            }
        }
        return {chapters: activeChapters, edits: activeEdits};
    }
    // 超多章计划发生章节截断时，从总计中减去已知被排除的章节与处数作为保守即时读数。
    let removedChapters = 0;
    let removedEdits = 0;
    for (const ch of chapters) {
        if (excludedChapterIds.has(ch.chapterId)) {
            removedChapters += 1;
            removedEdits += ch.editCount;
        } else {
            const excludedInChapter = ch.edits.filter((edit) => excludedHitIds.has(edit.hitId)).length;
            removedEdits += excludedInChapter;
            if (excludedInChapter >= ch.editCount) removedChapters += 1;
        }
    }
    return {
        chapters: Math.max(0, totalChapters - removedChapters),
        edits: Math.max(0, totalEdits - removedEdits),
    };
}

export interface TextSegment {
    readonly kind: "plain" | "mark" | "related" | "del" | "ins";
    readonly text: string;
}

/**
 * 将文本与高亮区间安全切分为纯文本段落列表（零 `v-html`，支持高亮态与安全替换行内红绿 Diff 态）。
 */
export function buildTextSegments(
    text: string,
    ranges: ReadonlyArray<SearchMatchRange>,
    diff?: {readonly active: boolean; readonly replacement: string},
): ReadonlyArray<TextSegment> {
    if (text.length === 0) return [];
    const normalized = ranges
        .map((range) => ({
            start: Math.max(0, Math.min(text.length, range.start)),
            end: Math.max(0, Math.min(text.length, range.end)),
        }))
        .filter((range) => range.end > range.start)
        .sort((a, b) => a.start - b.start || a.end - b.end);

    if (normalized.length === 0) {
        return [{kind: "plain", text}];
    }

    const out: TextSegment[] = [];
    let cursor = 0;
    for (const range of normalized) {
        if (range.start < cursor) continue;
        if (range.start > cursor) {
            out.push({kind: "plain", text: text.slice(cursor, range.start)});
        }
        const matched = text.slice(range.start, range.end);
        if (diff?.active === true) {
            out.push({kind: "del", text: matched});
            if (diff.replacement.length > 0) {
                out.push({kind: "ins", text: diff.replacement});
            }
        } else {
            out.push({kind: "mark", text: matched});
        }
        cursor = range.end;
    }
    if (cursor < text.length) {
        out.push({kind: "plain", text: text.slice(cursor)});
    }
    return out;
}

/**
 * 在已切分的普通文本里再标出同一设定的其他称呼（弱一档的 `related`），当前命中与增删片段原样保留。
 * 同一起点取最长的称呼，与正文别名扩展的匹配规则一致。
 */
export function markRelatedTerms(
    segments: ReadonlyArray<TextSegment>,
    terms: ReadonlyArray<string>,
): ReadonlyArray<TextSegment> {
    const fold = (value: string): string => foldText1To1(value, {matchCase: false, strictPunctuation: false});
    const folded = [...new Set(terms.map((term) => fold(term.trim())).filter((term) => term.length > 0))]
        .sort((a, b) => b.length - a.length);
    if (folded.length === 0) return segments;
    return segments.flatMap((segment): TextSegment[] => {
        if (segment.kind !== "plain") return [segment];
        const haystack = fold(segment.text);
        const out: TextSegment[] = [];
        let plainStart = 0;
        let index = 0;
        while (index < haystack.length) {
            const term = folded.find((candidate) => haystack.startsWith(candidate, index));
            if (term === undefined) {
                index += 1;
                continue;
            }
            if (index > plainStart) out.push({kind: "plain", text: segment.text.slice(plainStart, index)});
            index += term.length;
            out.push({kind: "related", text: segment.text.slice(index - term.length, index)});
            plainStart = index;
        }
        if (plainStart < segment.text.length) out.push({kind: "plain", text: segment.text.slice(plainStart)});
        return out;
    });
}

/** 判断某条命中对应的文本是否是当前设定实体的某条别名（返回解析后的别名与语境标注，非别名命中返回 null）。 */
export function matchHitAliasAnnotation(
    matchedText: string,
    mainName: string,
    aliases: ReadonlyArray<ParsedAliasTerm>,
): ParsedAliasTerm | null {
    const foldedMatched = foldText1To1(matchedText, {matchCase: false, strictPunctuation: false});
    const foldedMain = foldText1To1(mainName, {matchCase: false, strictPunctuation: false});
    if (foldedMatched === foldedMain) return null;
    for (const alias of aliases) {
        if (foldText1To1(alias.term, {matchCase: false, strictPunctuation: false}) === foldedMatched) {
            return alias;
        }
    }
    return null;
}

/** 在替换计划预览中按 hitId 查找对应单处预演条目（用于展开正则捕获组后的精确替换文本预览）。 */
export function findPlannedEdit(
    chapters: ReadonlyArray<ReplaceChapterPreview>,
    hit: SearchHit,
): ReplaceEditPreview | null {
    if (hit.meta.kind !== "chapter") return null;
    const anchor = hit.meta.replaceHitId ?? hit.hitId;
    for (const ch of chapters) {
        if (hit.meta.chapterId !== undefined && ch.chapterId !== hit.meta.chapterId) continue;
        const found = ch.edits.find((edit) => edit.hitId === anchor);
        if (found !== undefined) return found;
    }
    return null;
}
