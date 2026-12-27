/**
 * `nbook.canon` 向 `search.providers` 贡献的内置第二搜索域 `canon.entities`（docs/specs/search/search.md 输出 2、12）：
 * - 检索当前世界线未删除条目的主名、当前有效别名、简介、模块字符串字段与主文字块；
 * - 每次查询在拿到世界快照的同步段内算完，不跨 `await` 持有快照；
 * - 强制只读（`replaceable: false`）；当 `context.audience === "agent"` 时严格遵守 `viewToken` 或 `until` 受限视角，
 *   绝不向受限会话泄露上限之后才出场或被遮蔽的条目、别名与马甲。
 */

import type {CanonReadView, EntryView, ReadPosition} from "@notnotype/nb-canon/schema";

import {
    compileSearchMatcher,
    ENTITIES_SEARCH_PROVIDER_ID,
    foldText1To1,
    SEARCH_DOMAIN_ENTITIES,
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

import type {WorldHost} from "./world-host";

export const CANON_SEARCH_DECLARATION: WrittenSearchProviderDeclaration = {
    domain: SEARCH_DOMAIN_ENTITIES,
    icon: "i-lucide-library",
    order: 20,
    replaceable: false,
    visibility: "all",
};

interface MatchedCandidate {
    readonly matchedField: "name" | "alias" | "summary" | "text" | "field";
    readonly fieldLabel?: string;
    readonly text: string;
    readonly start: number;
    readonly end: number;
}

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

function buildSnippetWithRange(
    text: string,
    start: number,
    end: number,
    prefix?: string,
): {readonly snippet: string; readonly matchRanges: ReadonlyArray<{readonly start: number; readonly end: number}>} {
    const lead = prefix !== undefined && prefix.length > 0 ? `${prefix}：` : "";
    const maxCore = Math.max(40, 220 - lead.length);
    if (text.length <= maxCore) {
        const s = start + lead.length;
        const e = end + lead.length;
        return {
            snippet: `${lead}${text}`,
            matchRanges: e > s ? [{start: s, end: e}] : [],
        };
    }
    const beforePad = Math.floor(Math.max(0, maxCore - (end - start)) * 0.35);
    const winStart = Math.max(0, Math.min(text.length - maxCore, start - beforePad));
    const winEnd = Math.min(text.length, winStart + maxCore);
    const leftDots = winStart > 0 ? "…" : "";
    const rightDots = winEnd < text.length ? "…" : "";
    const slice = text.slice(winStart, winEnd);
    const offset = lead.length + leftDots.length;
    const relStart = Math.max(0, start - winStart) + offset;
    const relEnd = Math.min(slice.length, end - winStart) + offset;
    return {
        snippet: `${lead}${leftDots}${slice}${rightDots}`,
        matchRanges: relEnd > relStart ? [{start: relStart, end: relEnd}] : [],
    };
}

function matchEntryFields(
    view: CanonReadView,
    entryId: string,
    entryView: EntryView,
    position: ReadPosition,
    matcher: CompiledSearchMatcher,
    allowPlainRender: boolean,
): MatchedCandidate | null {
    // 1. 主名优先
    const nameMatch = findFirstSpan(matcher, entryView.name);
    if (nameMatch !== null) {
        return {matchedField: "name", text: entryView.name, start: nameMatch.start, end: nameMatch.end};
    }

    // 2. 当前有效别名
    for (const alias of entryView.aliases) {
        const aliasMatch = findFirstSpan(matcher, alias);
        if (aliasMatch !== null) {
            return {matchedField: "alias", text: alias, start: aliasMatch.start, end: aliasMatch.end};
        }
    }

    // 3. 简介
    if (entryView.summary.length > 0) {
        const summaryMatch = findFirstSpan(matcher, entryView.summary);
        if (summaryMatch !== null) {
            return {matchedField: "summary", text: entryView.summary, start: summaryMatch.start, end: summaryMatch.end};
        }
    }

    // 4. 模块字符串与字符串数组字段
    for (const [namespace, nsView] of Object.entries(entryView.namespaces)) {
        const decls = view.fields(entryId, namespace);
        const labelByField = new Map((decls ?? []).map((d) => [d.id, d.label]));
        for (const [fieldId, fieldState] of Object.entries(nsView.fields)) {
            const val = fieldState.value;
            const fieldLabel = labelByField.get(fieldId) ?? fieldId;
            if (typeof val === "string" && val.length > 0) {
                const m = findFirstSpan(matcher, val);
                if (m !== null) {
                    return {matchedField: "field", fieldLabel, text: val, start: m.start, end: m.end};
                }
            } else if (Array.isArray(val)) {
                for (const item of val) {
                    if (typeof item === "string" && item.length > 0) {
                        const m = findFirstSpan(matcher, item);
                        if (m !== null) {
                            return {matchedField: "field", fieldLabel, text: item, start: m.start, end: m.end};
                        }
                    }
                }
            }
        }
    }

    // 5. 主文字块纯文本渲染
    if (allowPlainRender) {
        const rendered = view.renderPlain(entryId, position, "actual");
        if (rendered !== null && typeof rendered !== "string" && !("code" in rendered)) {
            const blocks = (rendered as {readonly blocks?: ReadonlyArray<{readonly text?: string}>}).blocks ?? [];
            for (const block of blocks) {
                if (typeof block.text === "string" && block.text.length > 0) {
                    const m = findFirstSpan(matcher, block.text);
                    if (m !== null) {
                        return {matchedField: "text", text: block.text, start: m.start, end: m.end};
                    }
                }
            }
        }
    }

    return null;
}

export function createCanonEntitiesSearchProvider(host: WorldHost): SearchProviderImplementation {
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

            const service = await host.ready();
            if ("code" in service || service.outdated !== null || signal.aborted) {
                return {hits: [], totalHits: 0, nextCursor: null};
            }

            // 以下在同一个同步段内读取快照并拷出全部结果。
            const snapshot = service.snapshot();
            const view = snapshot.view;
            const matcher = compiled.matcher;
            const allMatched: SearchHit[] = [];

            if (execContext.audience === "agent") {
                if (execContext.viewToken !== undefined) {
                    const viewed = snapshot.viewed(execContext.viewToken);
                    for (const summary of view.entries()) {
                        if (summary.deleted === true) continue;
                        const entryRes = viewed.entry(summary.id, execContext.until, "actual");
                        if (typeof entryRes === "string" || entryRes.view === null || entryRes.view.deleted) continue;
                        const entryView = entryRes.view;
                        if (!entryView.appeared) continue;
                        const candidate = matchEntryFields(view, summary.id, entryView, execContext.until ?? {kind: "initial"}, matcher, false);
                        if (candidate === null) continue;
                        allMatched.push(toCanonSearchHit(summary.id, summary.type, entryView, candidate));
                    }
                } else if (execContext.until !== undefined) {
                    const pk = view.positionKey(execContext.until);
                    if (pk === "chapter-not-found" || pk === "position-invalid") {
                        return {hits: [], totalHits: 0, nextCursor: null};
                    }
                    for (const summary of view.entries()) {
                        if (summary.deleted === true) continue;
                        const entryView = view.entry(summary.id, execContext.until, "actual");
                        if (entryView === null || typeof entryView === "string" || entryView.deleted || !entryView.appeared) continue;
                        const candidate = matchEntryFields(view, summary.id, entryView, execContext.until, matcher, true);
                        if (candidate === null) continue;
                        allMatched.push(toCanonSearchHit(summary.id, summary.type, entryView, candidate));
                    }
                } else {
                    return {hits: [], totalHits: 0, nextCursor: null};
                }
            } else {
                const position = latestPosition(view);
                for (const summary of view.entries()) {
                    if (summary.deleted === true) continue;
                    const entryView = view.entry(summary.id, position, "actual");
                    if (entryView === null || typeof entryView === "string" || entryView.deleted) continue;
                    const candidate = matchEntryFields(view, summary.id, entryView, position, matcher, true);
                    if (candidate === null) continue;
                    allMatched.push(toCanonSearchHit(summary.id, summary.type, entryView, candidate));
                }
            }

            // 按命中位置相关性稳定排序：主名 > 别名 > 简介 > 字段 > 主文字。
            const rankOf = (hit: SearchHit): number => {
                if (hit.meta.kind !== "canon-entry") return 9;
                switch (hit.meta.matchedField) {
                    case "name":
                        return 1;
                    case "alias":
                        return 2;
                    case "summary":
                        return 3;
                    case "field":
                        return 4;
                    case "text":
                        return 5;
                }
            };
            allMatched.sort((a, b) => rankOf(a) - rankOf(b));

            const startOffset = request.cursor === undefined ? 0 : Math.max(0, Number.parseInt(request.cursor, 10) || 0);
            const limit = Math.min(SEARCH_PAGE_MAX_HITS, Math.max(1, request.limit ?? SEARCH_PAGE_MAX_HITS));
            const page = allMatched.slice(startOffset, startOffset + limit);
            const nextCursor = startOffset + limit < allMatched.length ? String(startOffset + limit) : null;
            return {
                hits: page,
                totalHits: allMatched.length,
                nextCursor,
            };
        },
    };
}

function toCanonSearchHit(
    entryId: string,
    entryKind: string,
    entryView: EntryView,
    candidate: MatchedCandidate,
): SearchHit {
    const prefix = candidate.matchedField === "alias"
        ? "别名"
        : candidate.matchedField === "field"
          ? candidate.fieldLabel
          : undefined;
    const snippetData = buildSnippetWithRange(candidate.text, candidate.start, candidate.end, prefix);
    const aliasSubtitle = entryView.aliases.length > 0 ? `${entryKind} · 别名：${entryView.aliases.join("、")}` : entryKind;

    return {
        hitId: `canon:${entryId}:${candidate.matchedField}`,
        providerId: ENTITIES_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_ENTITIES,
        title: entryView.name,
        subtitle: aliasSubtitle,
        snippet: snippetData.snippet,
        matchRanges: [...snippetData.matchRanges],
        replaceable: false,
        target: {kind: "canon-entry", entryId},
        meta: {
            kind: "canon-entry",
            entryId,
            entryName: entryView.name,
            entryKind,
            matchedField: candidate.matchedField,
            ...(candidate.fieldLabel === undefined ? {} : {fieldLabel: candidate.fieldLabel}),
            ...(entryView.summary.length > 0 ? {summary: entryView.summary.length <= 180 ? entryView.summary : `${entryView.summary.slice(0, 179)}…`} : {}),
            aliases: [...entryView.aliases],
            appeared: entryView.appeared,
        },
    };
}
