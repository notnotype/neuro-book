/**
 * `nbook.plot` 向 `search.providers` 贡献的内置第三搜索域 `plot.beats`（docs/specs/search/search.md 输出 2、13）：
 * - 在同一份同步读取的世界快照上检索：
 *   1. 伏笔账本条目（名称、关联节点备注与原句），附带当前阶段（`unplanted`/`planted`/`echoing`/`partial`/`paidOff`）、
 *      埋设章、回收章、`longSilence`（久未提及章数）与 `payoffUnplanned`（未排回收）状态徽章；
 *   2. 剧情变更拍点（一句话 `text`、详细 `description`、讲述 `quote`/`summary` 与标签），附带发生章序与直达目标。
 * - `context.audience === "agent"` 时严格按 `context.until` 截断读取位置并屏蔽未写计划节点，防止剧透后文剧情。
 */

import type {CanonReadView, ReadPosition} from "@notnotype/nb-canon/schema";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";
import {
    BEATS_SEARCH_PROVIDER_ID,
    compileSearchMatcher,
    foldText1To1,
    SEARCH_DOMAIN_BEATS,
    SEARCH_PAGE_MAX_HITS,
} from "nbook/plugins/search/shared/contracts";
import type {
    CompiledSearchMatcher,
    SearchExecutionContext,
    SearchHit,
    SearchProviderImplementation,
    SearchQueryRequest,
    WrittenSearchProviderDeclaration,
} from "nbook/plugins/search/shared/contracts";

import {allTellings, beatChapters, isPositionFailure, positionKeyOf} from "../core/change-index";
import {foreshadowIndex, ledger, payoffUnplanned, silenceOf, tellingPositionOf} from "../core/foreshadowing";

export const PLOT_SEARCH_DECLARATION: WrittenSearchProviderDeclaration = {
    domain: SEARCH_DOMAIN_BEATS,
    icon: "i-lucide-git-branch",
    order: 30,
    replaceable: false,
    visibility: "all",
};

function latestPosition(view: CanonReadView): ReadPosition {
    const last = view.chapters.at(-1);
    return last === undefined ? {kind: "initial"} : {kind: "chapter", chapter: last, edge: "end"};
}

function findFirstSpan(matcher: CompiledSearchMatcher, text: string): {readonly start: number; readonly end: number} | null {
    if (text.length === 0) return null;
    const folded = foldText1To1(text, matcher.foldOptions);
    const spans = matcher.findInBlock(text, folded, {limit: 1});
    const first = spans[0];
    return first === undefined ? null : {start: first.start, end: first.end};
}

function buildBeatSnippet(
    text: string,
    start: number,
    end: number,
): {readonly snippet: string; readonly matchRanges: ReadonlyArray<{readonly start: number; readonly end: number}>} {
    const maxChars = 220;
    if (text.length <= maxChars) {
        return {snippet: text, matchRanges: end > start ? [{start, end}] : []};
    }
    const beforePad = Math.floor(Math.max(0, maxChars - (end - start)) * 0.35);
    const winStart = Math.max(0, Math.min(text.length - maxChars, start - beforePad));
    const winEnd = Math.min(text.length, winStart + maxChars);
    const left = winStart > 0 ? "…" : "";
    const right = winEnd < text.length ? "…" : "";
    const slice = text.slice(winStart, winEnd);
    const relStart = Math.max(0, start - winStart) + left.length;
    const relEnd = Math.min(slice.length, end - winStart) + left.length;
    return {
        snippet: `${left}${slice}${right}`,
        matchRanges: relEnd > relStart ? [{start: relStart, end: relEnd}] : [],
    };
}

const STAGE_BADGE: Readonly<Record<string, string>> = {
    unplanted: "未埋设",
    planted: "已埋设",
    echoing: "呼应中",
    partial: "部分回收",
    paidOff: "已回收",
};

export function createPlotBeatsSearchProvider(canon: CanonProject): SearchProviderImplementation {
    return {
        search: async (request: SearchQueryRequest, execContext: SearchExecutionContext, signal: AbortSignal) => {
            if (signal.aborted) return {hits: [], totalHits: 0, nextCursor: null};
            const compiled = compileSearchMatcher({
                query: request.query,
                matchCase: request.matchCase,
                wholeWord: request.wholeWord,
                regex: request.regex,
                strictPunctuation: request.strictPunctuation,
                aliasTerms: request.aliasTerms,
            });
            if (!compiled.ok) return {hits: [], totalHits: 0, nextCursor: null};

            const snapshot = await canon.snapshot();
            if ("code" in snapshot || signal.aborted) {
                return {hits: [], totalHits: 0, nextCursor: null};
            }

            // 同步段内读取快照并拷出全部结果。
            const view = snapshot.view;
            if (execContext.audience === "agent" && execContext.until === undefined) {
                return {hits: [], totalHits: 0, nextCursor: null};
            }
            const position: ReadPosition = execContext.audience === "agent" ? execContext.until! : latestPosition(view);
            const untilEventKey = positionKeyOf(view, position);
            if (position.kind !== "initial" && untilEventKey === null) {
                return {hits: [], totalHits: 0, nextCursor: null};
            }

            const chapterNumberMap = new Map(view.chapters.map((id, idx) => [id, idx + 1]));
            const tellings = allTellings(view);
            const tellingById = new Map(tellings.map((item) => [item.telling.id, item.telling]));
            const tellingsByChange = new Map<string, Array<{readonly quote?: string; readonly anchor?: string; readonly chapter?: string}>>();
            for (const item of tellings) {
                if (item.owner.kind !== "change") continue;
                const list = tellingsByChange.get(item.owner.id) ?? [];
                list.push({
                    ...(item.telling.quote === undefined ? {} : {quote: item.telling.quote}),
                    ...(item.telling.anchor === undefined ? {} : {anchor: item.telling.anchor}),
                    ...(item.telling.chapter === undefined ? {} : {chapter: item.telling.chapter}),
                });
                tellingsByChange.set(item.owner.id, list);
            }

            const matcher = compiled.matcher;
            const hits: SearchHit[] = [];

            // 1. 伏笔账本检索
            const fsIndex = foreshadowIndex(view, position, "actual");
            const tellingUntil = tellingPositionOf(position, view);
            const fsEntryById = new Map(fsIndex.foreshadows.map((f) => [f.id, f]));
            const rows = ledger(view, position, "actual");

            for (const row of rows) {
                const fsEntry = fsEntryById.get(row.id);
                const candidateTexts: string[] = [row.name];
                const entryRead = view.entry(row.id, position, "actual");
                if (entryRead !== null && !isPositionFailure(entryRead) && entryRead.summary.length > 0) {
                    candidateTexts.push(entryRead.summary);
                }
                for (const node of row.nodes) {
                    if (node.note !== undefined && node.note.length > 0) candidateTexts.push(node.note);
                    const t = tellingById.get(node.telling);
                    if (t?.quote !== undefined && t.quote.length > 0) candidateTexts.push(t.quote);
                }
                if (execContext.audience === "human") {
                    for (const plannedNode of row.planned) {
                        if (plannedNode.note !== undefined && plannedNode.note.length > 0) {
                            candidateTexts.push(plannedNode.note);
                        }
                    }
                }

                let matchedText: {readonly text: string; readonly start: number; readonly end: number} | null = null;
                for (const candidate of candidateTexts) {
                    const span = findFirstSpan(matcher, candidate);
                    if (span !== null) {
                        matchedText = {text: candidate, start: span.start, end: span.end};
                        break;
                    }
                }
                if (matchedText === null) continue;

                const plantedNode = row.nodes.find((n) => n.role === "plant");
                const payoffNode = [...row.nodes].reverse().find((n) => n.role === "payoff");
                const silence = fsEntry === undefined ? null : silenceOf(view, fsIndex, fsEntry, tellingUntil);
                const unplanned = execContext.audience === "human" && payoffUnplanned(fsIndex, row.id, tellingUntil);

                const badges: string[] = [STAGE_BADGE[row.stage] ?? row.stage];
                if (row.dropped) badges.push("已放弃");
                if (plantedNode !== undefined) {
                    const num = chapterNumberMap.get(plantedNode.chapter);
                    badges.push(num !== undefined ? `第 ${String(num)} 章埋设` : `章 ${plantedNode.chapter} 埋设`);
                }
                if (payoffNode !== undefined) {
                    const num = chapterNumberMap.get(payoffNode.chapter);
                    badges.push(num !== undefined ? `第 ${String(num)} 章回收` : `章 ${payoffNode.chapter} 回收`);
                }
                if (silence?.long === true) {
                    badges.push(`${String(silence.chapters)} 章未提及`);
                }
                if (unplanned) {
                    badges.push("未排回收");
                }

                const primaryChapter = payoffNode?.chapter ?? plantedNode?.chapter ?? row.lastMentioned ?? undefined;
                const primaryChapterNum = primaryChapter === undefined ? undefined : chapterNumberMap.get(primaryChapter);
                const snippetData = buildBeatSnippet(matchedText.text, matchedText.start, matchedText.end);

                hits.push({
                    hitId: `plot:fs:${row.id}`,
                    providerId: BEATS_SEARCH_PROVIDER_ID,
                    domain: SEARCH_DOMAIN_BEATS,
                    title: `伏笔 · ${row.name}`,
                    subtitle: badges.join(" · "),
                    snippet: snippetData.snippet,
                    matchRanges: [...snippetData.matchRanges],
                    replaceable: false,
                    target: {
                        kind: "plot-beat",
                        foreshadowId: row.id,
                        ...(primaryChapter === undefined ? {} : {chapterId: primaryChapter}),
                    },
                    meta: {
                        kind: "plot-beat",
                        beatKind: "foreshadow",
                        foreshadowId: row.id,
                        ...(primaryChapter === undefined ? {} : {chapterId: primaryChapter}),
                        ...(primaryChapterNum === undefined ? {} : {chapterNumber: primaryChapterNum}),
                        stage: row.stage,
                        dropped: row.dropped,
                        ...(plantedNode === undefined ? {} : {plantedChapter: plantedNode.chapter}),
                        ...(payoffNode === undefined ? {} : {payoffChapter: payoffNode.chapter}),
                        ...(silence?.long === true ? {longSilenceChapters: silence.chapters} : {}),
                        ...(unplanned ? {payoffUnplanned: true} : {}),
                        badges,
                    },
                });
            }

            // 2. 剧情变更拍点检索
            const chapterOfBeat = beatChapters(view);
            const untilChapterIdx = position.kind === "chapter" ? (chapterNumberMap.get(position.chapter) ?? 0) : 0;

            for (const change of view.changes({status: "active", discarded: false})) {
                if (execContext.audience === "agent") {
                    // 受限视角下不暴露未定设想拍点或上限位置之后的事件。
                    if (change.certainty === "idea") continue;
                    const evKey = view.eventKey(change.id, "actual");
                    if (evKey === null || untilEventKey === null || view.compareKeys(evKey, untilEventKey) > 0) {
                        continue;
                    }
                    const ch = chapterOfBeat.get(change.id);
                    if (ch !== undefined && (chapterNumberMap.get(ch) ?? Number.MAX_SAFE_INTEGER) > untilChapterIdx) {
                        continue;
                    }
                }

                const changeTellings = tellingsByChange.get(change.id) ?? [];
                const candidates: string[] = [change.text];
                if (change.description !== undefined && change.description.length > 0) {
                    candidates.push(change.description);
                }
                for (const t of changeTellings) {
                    if (t.quote !== undefined && t.quote.length > 0) candidates.push(t.quote);
                    if (execContext.audience === "human" && t.anchor !== undefined && t.anchor.length > 0) {
                        candidates.push(t.anchor);
                    }
                }
                for (const member of change.cast ?? []) {
                    if ("label" in member && typeof member.label === "string" && member.label.length > 0) {
                        candidates.push(member.label);
                    }
                }

                let matchedText: {readonly text: string; readonly start: number; readonly end: number} | null = null;
                for (const candidate of candidates) {
                    const span = findFirstSpan(matcher, candidate);
                    if (span !== null) {
                        matchedText = {text: candidate, start: span.start, end: span.end};
                        break;
                    }
                }
                if (matchedText === null) continue;

                const beatChapter = chapterOfBeat.get(change.id);
                const beatChapterNumber = beatChapter === undefined ? undefined : chapterNumberMap.get(beatChapter);
                const written = changeTellings.some((t) => t.quote !== undefined && t.quote.length > 0);
                const badges: string[] = [];
                if (beatChapterNumber !== undefined) badges.push(`第 ${String(beatChapterNumber)} 章`);
                badges.push(written ? "已写正文" : change.certainty === "idea" ? "设想" : "细纲待写");

                const snippetData = buildBeatSnippet(matchedText.text, matchedText.start, matchedText.end);
                hits.push({
                    hitId: `plot:ch:${change.id}`,
                    providerId: BEATS_SEARCH_PROVIDER_ID,
                    domain: SEARCH_DOMAIN_BEATS,
                    title: change.text,
                    subtitle: badges.join(" · "),
                    snippet: snippetData.snippet,
                    matchRanges: [...snippetData.matchRanges],
                    replaceable: false,
                    target: {
                        kind: "plot-beat",
                        changeId: change.id,
                        ...(beatChapter === undefined ? {} : {chapterId: beatChapter}),
                    },
                    meta: {
                        kind: "plot-beat",
                        beatKind: "change",
                        changeId: change.id,
                        ...(beatChapter === undefined ? {} : {chapterId: beatChapter}),
                        ...(beatChapterNumber === undefined ? {} : {chapterNumber: beatChapterNumber}),
                        written,
                        badges,
                    },
                });
            }

            const startOffset = request.cursor === undefined ? 0 : Math.max(0, Number.parseInt(request.cursor, 10) || 0);
            const limit = Math.min(SEARCH_PAGE_MAX_HITS, Math.max(1, request.limit ?? SEARCH_PAGE_MAX_HITS));
            const page = hits.slice(startOffset, startOffset + limit);
            const nextCursor = startOffset + limit < hits.length ? String(startOffset + limit) : null;

            return {
                hits: page,
                totalHits: hits.length,
                nextCursor,
            };
        },
    };
}
