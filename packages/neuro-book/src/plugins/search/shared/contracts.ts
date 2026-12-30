/**
 * `nbook.search` 对其它插件公开的合同（docs/specs/search/search.md）：
 * - 搜索域贡献点 `search.providers`（项目入口拥有）；
 * - 远程服务 `nbook.search/project`（仅允许 `browser` 调用）；
 * - 浏览器服务 `searchClientKey`、命令 id 与公开状态键；
 * - 1:1 双射折叠与多模式匹配纯函数（供内置设定/剧情搜索域复用）。
 */

import {ReadPositionSchema} from "@notnotype/nb-canon/schema";
import type {ReadPosition} from "@notnotype/nb-canon/schema";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {EditorHitReveal} from "nbook/plugins/editor/shared/contracts";
import type {RevertCallOptions, RevertOutcome} from "nbook/plugins/history/shared/contracts";
import {conventionCompleter} from "nbook/shared/convention-keys";
import type {Written} from "nbook/shared/convention-keys";
import {TextSchema} from "nbook/shared/text";

export {
    compileSearchMatcher,
    expandSearchReplacement,
    foldText1To1,
    SEARCH_REGEX_PROGRAM_MAX,
} from "./folding";
export type {
    CompiledSearchMatcher,
    CompileMatcherResult,
    FoldOptions,
    SearchMatcherOptions,
    SearchSpanMatch,
} from "./folding";
export {classifyHitQuoteMode, matchesQuoteMode, parseParagraphQuotes} from "./quotes";
export type {HitQuoteClassification, ParagraphQuoteMap, QuoteParseOptions, SearchQuoteMode} from "./quotes";

/** 搜索域贡献点 id（项目实例）。 */
export const SEARCH_PROVIDERS_POINT = "search.providers";

/** 内置三大搜索域的稳定业务域标识。 */
export const SEARCH_DOMAIN_CHAPTERS = "writing.chapters";
export const SEARCH_DOMAIN_ENTITIES = "canon.entities";
export const SEARCH_DOMAIN_BEATS = "plot.beats";

/** 内置三大搜索域的贡献 id。 */
export const CHAPTERS_SEARCH_PROVIDER_ID = "nbook.search.chapters";
export const ENTITIES_SEARCH_PROVIDER_ID = "nbook.canon.entities";
export const BEATS_SEARCH_PROVIDER_ID = "nbook.plot.beats";

/** 单次远程请求与回包经 JSON 编码后的 UTF-8 字节上限（384 KiB，严守 RPC 单帧 1 MiB 上限）。 */
export const SEARCH_BUDGET_BYTES = 384 * 1024;
/** 宿主对单条命中预览片段裁剪的 UTF-16 码元上限。 */
export const SEARCH_SNIPPET_MAX_CHARS = 240;
/** 单处命中前后三段语境的总 UTF-16 码元上限。 */
export const SEARCH_CONTEXT_MAX_CHARS = 2400;
/** 单页物化的命中条数上限。 */
export const SEARCH_PAGE_MAX_HITS = 100;
/** 首屏自动内联三段语境的前 N 条命中。 */
export const SEARCH_INLINE_CONTEXT_HITS = 5;
/** 单章计数封顶阈值：超过时记下界 5000 并标 `capped: true`，继续统计后续章节。 */
export const SEARCH_CHAPTER_COUNT_CAP = 5000;
/** 单份替换计划允许的可替换总处数硬上限：防止百万处宽泛正则导致项目子进程 OOM 与不可审阅的盲替。 */
export const SEARCH_MAX_REPLACE_EDITS = 50_000;
/** 单个搜索域扇出查询的超时隔离上限（毫秒）。 */
export const SEARCH_PROVIDER_TIMEOUT_MS = 1500;

/** 构造正文章节可替换命中的稳定豁免锚点 ID（`query`、`prepareReplace`、`executeReplace` 互通）。 */
export function formatReplaceHitId(chapterId: string, rawStart: number, rawEnd: number): string {
    return `rp:${chapterId}:${String(rawStart)}:${String(rawEnd)}`;
}

/** 浏览器命令与页面 id。 */
export const SEARCH_OPEN_COMMAND = "nbook.search.open";
export const SEARCH_OPEN_REPLACE_COMMAND = "nbook.search.open-replace";
export const SEARCH_NEXT_HIT_COMMAND = "nbook.search.next-hit";
export const SEARCH_PREVIOUS_HIT_COMMAND = "nbook.search.previous-hit";
export const SEARCH_PAGE_ID = "nbook.search.page";

/** 公开状态键。 */
export const SEARCH_PROJECT_BOUND_KEY = "nbook.search/projectBound";
export const SEARCH_HAS_SESSION_KEY = "nbook.search/hasSession";

/** 经 JSON 编码后的 UTF-8 字节数。 */
export function encodedSearchBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length;
}

export const SearchProviderVisibilitySchema = Type.Union([Type.Literal("all"), Type.Literal("human-only")]);
export type SearchProviderVisibility = Static<typeof SearchProviderVisibilitySchema>;

export const SearchProviderDeclarationSchema = Type.Object({
    domain: Type.String({minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9-]*(?:\\.[a-z][a-z0-9-]*)+$"}),
    title: TextSchema,
    icon: Type.String({minLength: 1, maxLength: 100, pattern: "\\S"}),
    order: Type.Number(),
    replaceable: Type.Optional(Type.Boolean()),
    visibility: Type.Optional(SearchProviderVisibilitySchema),
}, {additionalProperties: false});

export type SearchProviderDeclaration = Static<typeof SearchProviderDeclarationSchema>;
export type WrittenSearchProviderDeclaration = Written<SearchProviderDeclaration, "title">;

export const completeSearchProviderDeclaration = conventionCompleter({name: "searchProviders", fields: ["title"]});

export function validateSearchProviderContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "project") return `${SEARCH_PROVIDERS_POINT} only accepts contributions from project entries`;
    if (!Value.Check(SearchProviderDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(SearchProviderDeclarationSchema, descriptor.declaration)][0];
        return `Search provider ${descriptor.id} has an invalid declaration: ${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}: ${first.message}`}`;
    }
    return null;
}

export const searchProvidersPoint: ContributionPointDefinition<SearchProviderDeclaration> = {
    id: SEARCH_PROVIDERS_POINT,
    idPrefix: "plugin",
    implementation: "required",
    complete: completeSearchProviderDeclaration,
    validate: validateSearchProviderContribution,
};

export interface SearchProviderInfo {
    readonly id: string;
    readonly plugin: string;
    readonly domain: string;
    readonly title: SearchProviderDeclaration["title"];
    readonly icon: string;
    readonly order: number;
    readonly replaceable: boolean;
    readonly visibility: SearchProviderVisibility;
}

const SearchProviderInfoSchema = Type.Object({
    id: Type.String({minLength: 1}),
    plugin: Type.String({minLength: 1}),
    domain: Type.String({minLength: 1}),
    title: TextSchema,
    icon: Type.String({minLength: 1}),
    order: Type.Number(),
    replaceable: Type.Boolean(),
    visibility: SearchProviderVisibilitySchema,
}, {additionalProperties: false});

const EditorHitRevealSchema = Type.Object({
    kind: Type.Literal("hit"),
    rawStart: Type.Integer({minimum: 0}),
    rawEnd: Type.Integer({minimum: 0}),
    matchedText: Type.Optional(Type.String()),
    matchCase: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

/** 闭合只读打开目标（输出 4）：禁止任意命令或写操作方案进入检索跳转。 */
export const SearchOpenTargetSchema = Type.Union([
    Type.Object({
        kind: Type.Literal("document"),
        address: Type.String({minLength: 1}),
        reveal: Type.Optional(EditorHitRevealSchema),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("page"),
        pageId: Type.String({minLength: 1, pattern: "^[a-z][a-z0-9-]*(?:\\.[a-z][a-z0-9-]*)+$"}),
        arg: Type.Optional(Type.String({maxLength: 200})),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("canon-entry"),
        entryId: Type.String({minLength: 1}),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("plot-beat"),
        changeId: Type.Optional(Type.String({minLength: 1})),
        foreshadowId: Type.Optional(Type.String({minLength: 1})),
        chapterId: Type.Optional(Type.String({minLength: 1})),
    }, {additionalProperties: false}),
]);
export type SearchOpenTarget = Static<typeof SearchOpenTargetSchema>;

export const SearchMatchRangeSchema = Type.Object({
    start: Type.Integer({minimum: 0}),
    end: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type SearchMatchRange = Static<typeof SearchMatchRangeSchema>;

export const SearchQuoteModeSchema = Type.Union([
    Type.Literal("all"),
    Type.Literal("inside-quotes"),
    Type.Literal("outside-quotes"),
]);

export const SearchScopeSchema = Type.Object({
    /** 限定卷分组路径前缀，如 `["第一卷"]` 或 `["第一卷", "上篇"]`。 */
    groupPath: Type.Optional(Type.Array(Type.String(), {maxItems: 16})),
    /** 限定在指定章节前后 `radius` 章范围内（按 `binder.xml` 阅读序）。 */
    aroundChapter: Type.Optional(Type.Object({
        chapterId: Type.String({minLength: 1}),
        radius: Type.Integer({minimum: 0, maximum: 500}),
    }, {additionalProperties: false})),
    /** 是否同时检索未编入 `binder.xml` 的文稿（缺省 true，仅在无卷/章范围过滤时包含）。 */
    includeUnarranged: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type SearchScope = Static<typeof SearchScopeSchema>;

export const SearchQueryRequestSchema = Type.Object({
    query: Type.String({maxLength: 2000}),
    domains: Type.Optional(Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 32})),
    matchCase: Type.Optional(Type.Boolean()),
    wholeWord: Type.Optional(Type.Boolean()),
    regex: Type.Optional(Type.Boolean()),
    strictPunctuation: Type.Optional(Type.Boolean()),
    quoteMode: Type.Optional(SearchQuoteModeSchema),
    scope: Type.Optional(SearchScopeSchema),
    /** 设定别名扩展词表（非空时启用同起点最长优先、从左到右不重叠匹配，输出 12）。 */
    aliasTerms: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 500}), {maxItems: 64})),
    /** 续查游标。 */
    cursor: Type.Optional(Type.String({minLength: 1, maxLength: 4096})),
    /** 点击热力条任意章直跳该章起点物化（输出 9）。 */
    jumpToChapterId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: SEARCH_PAGE_MAX_HITS})),
    /** 单搜索域超时隔离上限（毫秒，测试可缩短验证超时隔离）。 */
    providerTimeoutMs: Type.Optional(Type.Integer({minimum: 5, maximum: 30_000})),
}, {additionalProperties: false});
export type SearchQueryRequest = Static<typeof SearchQueryRequestSchema>;

/** 各域结构化附加元数据：正文卷章、设定实体、剧情伏笔及第三方扩展。 */
export const SearchHitMetaSchema = Type.Union([
    Type.Object({
        kind: Type.Literal("chapter"),
        inBinder: Type.Boolean(),
        chapterId: Type.Optional(Type.String()),
        chapterNumber: Type.Optional(Type.Integer({minimum: 1})),
        chapterTitle: Type.String(),
        groupPath: Type.Array(Type.String()),
        address: Type.String(),
        path: Type.String(),
        blockIndex: Type.Integer({minimum: 0}),
        rawStart: Type.Integer({minimum: 0}),
        rawEnd: Type.Integer({minimum: 0}),
        matchedText: Type.String(),
        dirty: Type.Boolean(),
        /** 可参与批量替换的活页夹命中携带的稳定豁免锚点（与 `ReplaceEditPreview.hitId` 一致）。 */
        replaceHitId: Type.Optional(Type.String({minLength: 1})),
        nonReplaceableReason: Type.Optional(Type.Union([
            Type.Literal("crosses-markup"),
            Type.Literal("zero-width"),
            Type.Literal("alias-expansion"),
            Type.Literal("unarranged"),
        ])),
        quoteKind: Type.Optional(Type.Union([
            Type.Literal("inside-quotes"),
            Type.Literal("outside-quotes"),
            Type.Literal("boundary-or-uncertain"),
        ])),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("canon-entry"),
        entryId: Type.String(),
        entryName: Type.String(),
        entryKind: Type.String(),
        matchedField: Type.Union([
            Type.Literal("name"),
            Type.Literal("alias"),
            Type.Literal("summary"),
            Type.Literal("text"),
            Type.Literal("field"),
        ]),
        fieldLabel: Type.Optional(Type.String()),
        summary: Type.Optional(Type.String()),
        aliases: Type.Array(Type.String()),
        appeared: Type.Boolean(),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("plot-beat"),
        beatKind: Type.Union([Type.Literal("foreshadow"), Type.Literal("change")]),
        foreshadowId: Type.Optional(Type.String()),
        changeId: Type.Optional(Type.String()),
        chapterId: Type.Optional(Type.String()),
        chapterNumber: Type.Optional(Type.Integer({minimum: 1})),
        stage: Type.Optional(Type.Union([
            Type.Literal("unplanted"),
            Type.Literal("planted"),
            Type.Literal("echoing"),
            Type.Literal("partial"),
            Type.Literal("paidOff"),
        ])),
        dropped: Type.Optional(Type.Boolean()),
        plantedChapter: Type.Optional(Type.String()),
        payoffChapter: Type.Optional(Type.String()),
        longSilenceChapters: Type.Optional(Type.Integer({minimum: 0})),
        payoffUnplanned: Type.Optional(Type.Boolean()),
        written: Type.Optional(Type.Boolean()),
        badges: Type.Array(Type.String()),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("custom"),
        badges: Type.Optional(Type.Array(Type.String(), {maxItems: 16})),
        detail: Type.Optional(Type.String({maxLength: 500})),
    }, {additionalProperties: false}),
]);
export type SearchHitMeta = Static<typeof SearchHitMetaSchema>;

export const SearchHitSchema = Type.Object({
    hitId: Type.String({minLength: 1}),
    providerId: Type.String({minLength: 1}),
    domain: Type.String({minLength: 1}),
    title: Type.String(),
    subtitle: Type.Optional(Type.String()),
    snippet: Type.String(),
    matchRanges: Type.Array(SearchMatchRangeSchema),
    replaceable: Type.Boolean(),
    target: SearchOpenTargetSchema,
    meta: SearchHitMetaSchema,
}, {additionalProperties: false});
export type SearchHit = Static<typeof SearchHitSchema>;

export const SearchHitContextSchema = Type.Object({
    hitId: Type.String({minLength: 1}),
    beforeParagraph: Type.Union([Type.String(), Type.Null()]),
    currentParagraph: Type.String(),
    afterParagraph: Type.Union([Type.String(), Type.Null()]),
    matchRanges: Type.Array(SearchMatchRangeSchema),
    truncated: Type.Boolean(),
}, {additionalProperties: false});
export type SearchHitContext = Static<typeof SearchHitContextSchema>;

export const ChapterDistributionSlotSchema = Type.Object({
    chapterId: Type.String({minLength: 1}),
    chapterNumber: Type.Integer({minimum: 1}),
    chapterTitle: Type.String(),
    groupPath: Type.Array(Type.String()),
    count: Type.Integer({minimum: 0}),
    capped: Type.Boolean(),
    missingFile: Type.Boolean(),
    dirty: Type.Boolean(),
    wordCount: Type.Optional(Type.Integer({minimum: 0})),
    paragraphCount: Type.Optional(Type.Integer({minimum: 0})),
}, {additionalProperties: false});
export type ChapterDistributionSlot = Static<typeof ChapterDistributionSlotSchema>;

export const GroupDistributionSummarySchema = Type.Object({
    groupPath: Type.Array(Type.String()),
    chapterCount: Type.Integer({minimum: 0}),
    hitCount: Type.Integer({minimum: 0}),
    capped: Type.Boolean(),
}, {additionalProperties: false});
export type GroupDistributionSummary = Static<typeof GroupDistributionSummarySchema>;

export const SearchDistributionSchema = Type.Object({
    totalBinderHits: Type.Integer({minimum: 0}),
    unarrangedHits: Type.Integer({minimum: 0}),
    hasCappedChapter: Type.Boolean(),
    countsComplete: Type.Boolean(),
    chapters: Type.Array(ChapterDistributionSlotSchema),
    groups: Type.Array(GroupDistributionSummarySchema),
    aliasCounts: Type.Optional(Type.Record(Type.String(), Type.Integer({minimum: 0}))),
}, {additionalProperties: false});
export type SearchDistribution = Static<typeof SearchDistributionSchema>;

export const SearchProviderStatusSchema = Type.Object({
    providerId: Type.String({minLength: 1}),
    domain: Type.String({minLength: 1}),
    status: Type.Union([Type.Literal("ok"), Type.Literal("timed-out"), Type.Literal("failed"), Type.Literal("skipped")]),
    totalHits: Type.Integer({minimum: 0}),
    hasMore: Type.Boolean(),
    detail: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type SearchProviderStatus = Static<typeof SearchProviderStatusSchema>;

export const SearchQueryResponseSchema = Type.Object({
    hits: Type.Array(SearchHitSchema),
    inlineContexts: Type.Array(SearchHitContextSchema),
    distribution: Type.Union([SearchDistributionSchema, Type.Null()]),
    providerStatuses: Type.Array(SearchProviderStatusSchema),
    nextCursor: Type.Union([Type.String(), Type.Null()]),
    unsettledDocuments: Type.Array(Type.String()),
}, {additionalProperties: false});
export type SearchQueryResponse = Static<typeof SearchQueryResponseSchema>;

/** 宿主签发给 `search.providers` 的执行上下文（输出 2）：`consumerId` 仅在项目进程内按窗口连接传递脏稿视角，Agent 检索强制携带受限视角。 */
export type SearchExecutionContext =
    | {readonly audience: "human"; readonly consumerId?: string}
    | {readonly audience: "agent"; readonly viewToken?: string; readonly until?: ReadPosition};

export interface SearchProviderResult {
    readonly hits: ReadonlyArray<SearchHit>;
    readonly totalHits?: number;
    readonly inlineContexts?: ReadonlyArray<SearchHitContext>;
    readonly distribution?: SearchDistribution | null;
    readonly nextCursor?: string | null;
    readonly unsettledDocuments?: ReadonlyArray<string>;
}

export interface SearchProviderImplementation {
    search(request: SearchQueryRequest, context: SearchExecutionContext, signal: AbortSignal): Promise<SearchProviderResult>;
    readContext?(hitIds: ReadonlyArray<string>, context: SearchExecutionContext, signal: AbortSignal): Promise<ReadonlyArray<SearchHitContext>>;
}

const DirtySnapshotItemSchema = Type.Object({
    address: Type.String({minLength: 1}),
    revision: Type.Integer({minimum: 0}),
    baselineHash: Type.Union([Type.String(), Type.Null()]),
    text: Type.Optional(Type.String()),
    state: Type.Union([
        Type.Literal("dirty"),
        Type.Literal("unresolved"),
        Type.Literal("unrepresentable"),
        Type.Literal("conflict"),
    ]),
}, {additionalProperties: false});
export type DirtySnapshotItem = Static<typeof DirtySnapshotItemSchema>;

export const SyncDirtyInputSchema = Type.Object({
    upserts: Type.Array(DirtySnapshotItemSchema, {maxItems: 256}),
    removals: Type.Array(Type.String({minLength: 1}), {maxItems: 256}),
    clear: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type SyncDirtyInput = Static<typeof SyncDirtyInputSchema>;

export const TellingImpactStatusSchema = Type.Union([
    Type.Literal("intact"),
    Type.Literal("shifted"),
    Type.Literal("lost"),
    Type.Literal("misbound"),
    Type.Literal("rebound"),
]);
export type TellingImpactStatus = Static<typeof TellingImpactStatusSchema>;

export const TellingImpactItemSchema = Type.Object({
    tellingId: Type.String({minLength: 1}),
    ownerKind: Type.Union([Type.Literal("change"), Type.Literal("entry")]),
    ownerId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    quote: Type.String(),
    nth: Type.Integer({minimum: 1}),
    status: TellingImpactStatusSchema,
    lostReason: Type.Optional(Type.Union([Type.Literal("quote-not-found"), Type.Literal("nth-exceeds")])),
    beforeParagraph: Type.Optional(Type.Integer({minimum: 1})),
    afterParagraph: Type.Optional(Type.Integer({minimum: 1})),
}, {additionalProperties: false});
export type TellingImpactItem = Static<typeof TellingImpactItemSchema>;

export const ReplaceEntityHintSchema = Type.Object({
    entryId: Type.String({minLength: 1}),
    entryName: Type.String(),
    entryKind: Type.String(),
    matchedField: Type.Union([Type.Literal("name"), Type.Literal("alias")]),
    matchedAlias: Type.Optional(Type.String()),
    aliases: Type.Array(Type.String()),
}, {additionalProperties: false});
export type ReplaceEntityHint = Static<typeof ReplaceEntityHintSchema>;

export const ReplaceEditPreviewSchema = Type.Object({
    hitId: Type.String({minLength: 1}),
    blockIndex: Type.Integer({minimum: 0}),
    rawStart: Type.Integer({minimum: 0}),
    rawEnd: Type.Integer({minimum: 0}),
    beforeText: Type.String(),
    afterText: Type.String(),
    beforeSnippet: Type.String(),
    afterSnippet: Type.String(),
}, {additionalProperties: false});
export type ReplaceEditPreview = Static<typeof ReplaceEditPreviewSchema>;

export const ReplaceChapterPreviewSchema = Type.Object({
    chapterId: Type.String({minLength: 1}),
    chapterNumber: Type.Integer({minimum: 1}),
    chapterTitle: Type.String(),
    groupPath: Type.Array(Type.String()),
    address: Type.String({minLength: 1}),
    path: Type.String({minLength: 1}),
    baselineHash: Type.String({minLength: 1}),
    editCount: Type.Integer({minimum: 1}),
    skippedNonReplaceableCount: Type.Integer({minimum: 0}),
    edits: Type.Array(ReplaceEditPreviewSchema),
}, {additionalProperties: false});
export type ReplaceChapterPreview = Static<typeof ReplaceChapterPreviewSchema>;

export const PrepareReplaceInputSchema = Type.Object({
    query: Type.String({minLength: 1, maxLength: 2000}),
    replacement: Type.String({maxLength: 10_000}),
    matchCase: Type.Optional(Type.Boolean()),
    wholeWord: Type.Optional(Type.Boolean()),
    regex: Type.Optional(Type.Boolean()),
    strictPunctuation: Type.Optional(Type.Boolean()),
    quoteMode: Type.Optional(SearchQuoteModeSchema),
    scope: Type.Optional(SearchScopeSchema),
    excludedChapterIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 5000})),
    excludedHitIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 20_000})),
}, {additionalProperties: false});
export type PrepareReplaceInput = Static<typeof PrepareReplaceInputSchema>;

export const PrepareReplaceOutputSchema = Type.Object({
    planId: Type.String({minLength: 1}),
    totalChapters: Type.Integer({minimum: 0}),
    totalEdits: Type.Integer({minimum: 0}),
    skippedNonReplaceable: Type.Integer({minimum: 0}),
    previewTruncated: Type.Boolean(),
    chapters: Type.Array(ReplaceChapterPreviewSchema),
    tellingImpacts: Type.Array(TellingImpactItemSchema),
    entityHints: Type.Array(ReplaceEntityHintSchema),
}, {additionalProperties: false});
export type PrepareReplaceOutput = Static<typeof PrepareReplaceOutputSchema>;

export const ExecuteReplaceInputSchema = Type.Object({
    planId: Type.String({minLength: 1}),
    requestId: Type.String({minLength: 1, maxLength: 128}),
    /** 仅替换单处命中时的显式白名单锚点（支持 `rp:...` 或 `ch:...`）；设置后仅执行该唯一处，避免预览截断时反推排除列表误替。 */
    onlyHitId: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    excludedChapterIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 5000})),
    excludedHitIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 20_000})),
}, {additionalProperties: false});
export type ExecuteReplaceInput = Static<typeof ExecuteReplaceInputSchema>;

export const ChapterReplaceReceiptSchema = Type.Object({
    chapterId: Type.String({minLength: 1}),
    address: Type.String({minLength: 1}),
    path: Type.String({minLength: 1}),
    status: Type.Union([
        Type.Literal("written"),
        Type.Literal("conflict"),
        Type.Literal("failed"),
        Type.Literal("skipped"),
    ]),
    editsApplied: Type.Integer({minimum: 0}),
    ledgerRecorded: Type.Boolean(),
    errorCode: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type ChapterReplaceReceipt = Static<typeof ChapterReplaceReceiptSchema>;

export const ReplaceExecutionReportSchema = Type.Object({
    requestId: Type.String({minLength: 1}),
    planId: Type.String({minLength: 1}),
    status: Type.Union([Type.Literal("completed"), Type.Literal("partial")]),
    historyGroupId: Type.Union([Type.String(), Type.Null()]),
    revertibility: Type.Union([
        Type.Literal("full"),
        Type.Literal("partial"),
        Type.Literal("unavailable"),
    ]),
    writtenChapters: Type.Integer({minimum: 0}),
    totalReplacements: Type.Integer({minimum: 0}),
    /** 超多章替换回包触及 384 KiB 帧上限时置为 true（异常与未入账收据始终优先完整保留）。 */
    receiptsTruncated: Type.Optional(Type.Boolean()),
    chapters: Type.Array(ChapterReplaceReceiptSchema),
}, {additionalProperties: false});
export type ReplaceExecutionReport = Static<typeof ReplaceExecutionReportSchema>;

export const PreflightConflictChapterSchema = Type.Object({
    chapterId: Type.String({minLength: 1}),
    address: Type.String({minLength: 1}),
    path: Type.String({minLength: 1}),
    reason: Type.Union([
        Type.Literal("baseline-changed"),
        Type.Literal("slice-mismatch"),
        Type.Literal("read-failed"),
    ]),
}, {additionalProperties: false});
export type PreflightConflictChapter = Static<typeof PreflightConflictChapterSchema>;

const Detail = Type.Object({detail: Type.String()}, {additionalProperties: false});
const BlockedDocumentsDetail = Type.Object({
    detail: Type.String(),
    blockedDocuments: Type.Array(Type.String({minLength: 1})),
}, {additionalProperties: false});
const PreflightConflictDetail = Type.Object({
    detail: Type.String(),
    chapters: Type.Array(PreflightConflictChapterSchema),
    totalConflicts: Type.Optional(Type.Integer({minimum: 1})),
    truncated: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

const methods = {
    providers: {
        input: Type.Object({}, {additionalProperties: false}),
        output: Type.Object({providers: Type.Array(SearchProviderInfoSchema)}, {additionalProperties: false}),
        effect: "read",
        errors: {},
    },
    syncDirty: {
        input: SyncDirtyInputSchema,
        output: Type.Object({dirtyGeneration: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        effect: "write",
        errors: {"payload-too-large": Detail},
    },
    query: {
        input: SearchQueryRequestSchema,
        output: SearchQueryResponseSchema,
        effect: "read",
        errors: {
            "payload-too-large": Detail,
            "empty-query": Detail,
            "invalid-regex": Detail,
            "stale-cursor": Detail,
        },
    },
    readContext: {
        input: Type.Object({hitIds: Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 50})}, {additionalProperties: false}),
        output: Type.Object({contexts: Type.Array(SearchHitContextSchema)}, {additionalProperties: false}),
        effect: "read",
        errors: {"payload-too-large": Detail},
    },
    prepareReplace: {
        input: PrepareReplaceInputSchema,
        output: PrepareReplaceOutputSchema,
        effect: "write",
        errors: {
            "payload-too-large": Detail,
            "empty-query": Detail,
            "invalid-regex": Detail,
            "empty-selection": Detail,
            "output-too-large": Detail,
            "too-many-edits": Detail,
            "documents-blocked": BlockedDocumentsDetail,
        },
    },
    executeReplace: {
        input: ExecuteReplaceInputSchema,
        output: ReplaceExecutionReportSchema,
        effect: "write",
        errors: {
            "payload-too-large": Detail,
            "plan-not-found": Detail,
            "empty-selection": Detail,
            "output-too-large": Detail,
            "history-unavailable": Detail,
            "preflight-conflict": PreflightConflictDetail,
        },
    },
    replaceOutcome: {
        input: Type.Object({requestId: Type.String({minLength: 1, maxLength: 128})}, {additionalProperties: false}),
        output: Type.Object({
            found: Type.Boolean(),
            report: Type.Union([ReplaceExecutionReportSchema, Type.Null()]),
        }, {additionalProperties: false}),
        effect: "read",
        errors: {},
    },
} as const;

/** 仅向浏览器开放（输出 2）：私密与未结算脏稿覆盖不暴露给服务端 Agent 会话。 */
export const searchProjectContract = defineRemoteService({
    id: "nbook.search/project",
    version: 1,
    provider: "project",
    callers: ["browser"],
    methods,
});

export type SearchErrorCode =
    | "empty-query"
    | "invalid-regex"
    | "stale-cursor"
    | "too-large"
    | "output-too-large"
    | "too-many-edits"
    | "cancelled"
    | "plan-not-found"
    | "empty-selection"
    | "documents-blocked"
    | "history-unavailable"
    | "preflight-conflict"
    | "invalid-target"
    | "unavailable";

export type SearchResult<T> =
    | {readonly ok: true; readonly value: T}
    | {
        readonly ok: false;
        readonly code: SearchErrorCode | string;
        readonly detail: string;
        readonly blockedDocuments?: ReadonlyArray<string>;
        readonly conflictChapters?: ReadonlyArray<PreflightConflictChapter>;
    };

export interface SearchSessionSnapshot {
    readonly open: boolean;
    readonly replaceMode: boolean;
    readonly query: string;
    readonly activeDomain: string | null;
    readonly hits: ReadonlyArray<SearchHit>;
    readonly activeIndex: number;
    readonly lastHistoryGroupId: string | null;
}

export interface SearchClient {
    providers(): Promise<SearchResult<ReadonlyArray<SearchProviderInfo>>>;
    /** 将本窗口当前已打开文档的脏稿覆盖增量同步至项目端，再执行查询（输出 10）。 */
    query(request: SearchQueryRequest): Promise<SearchResult<SearchQueryResponse>>;
    readContext(hitIds: ReadonlyArray<string>): Promise<SearchResult<ReadonlyArray<SearchHitContext>>>;
    /** 校验只读目标并跳转；正文命中传入结构化 `reveal: EditorHitReveal`（输出 4、19）。 */
    openTarget(target: SearchOpenTarget): Promise<SearchResult<null>>;
    /** 同步本窗口脏稿快照后向项目端请求固定 `planId` 的替换计划与讲述影响预检，不提前把未确认草稿写盘（输出 14、15）。 */
    prepareReplace(input: PrepareReplaceInput): Promise<SearchResult<PrepareReplaceOutput>>;
    /** 先执行三遍 `save → begin → affected` 收敛结算并持有保存租约，再执行逐章条件替换（输出 16、17）。 */
    executeReplace(input: ExecuteReplaceInput): Promise<SearchResult<ReplaceExecutionReport>>;
    replaceOutcome(requestId: string): Promise<SearchResult<ReplaceExecutionReport | null>>;
    /** 按 `historyGroupId` 撤回一批替换，支持 `skipConflicts: true` 跳过后续手改冲突章节（输出 18）。 */
    revertReplaceGroup(historyGroupId: string, options?: RevertCallOptions): Promise<RevertOutcome>;
    session(): SearchSessionSnapshot;
    stepHit(delta: 1 | -1): Promise<SearchResult<SearchHit>>;
}

export type {EditorHitReveal};

export const searchClientKey: ServiceKey<SearchClient> = defineServiceKey<SearchClient>("nbook.search/client");

/** 项目实例内的聚合检索服务（输出 2）：供项目侧受限视角（`audience: "agent"` + `viewToken`/`until`）调用。 */
export interface SearchProjectService {
    providers(context?: SearchExecutionContext): ReadonlyArray<SearchProviderInfo>;
    query(
        request: SearchQueryRequest,
        context: SearchExecutionContext,
        signal?: AbortSignal,
    ): Promise<
        | {readonly ok: true; readonly value: SearchQueryResponse}
        | {readonly ok: false; readonly code: "empty-query" | "invalid-regex" | "stale-cursor"; readonly detail: string}
    >;
}

export const searchProjectServiceKey: ServiceKey<SearchProjectService> = defineServiceKey<SearchProjectService>("nbook.search/project-service");
