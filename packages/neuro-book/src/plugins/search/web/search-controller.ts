/**
 * 全书查找与安全替换的浏览器会话控制器（docs/specs/search/search.md）：
 * - 居中大浮窗（`SearchDialog`）与侧边对照页（`SearchPage`）共享同一份会话实例，关闭重开与浮窗 ⇄ 侧边分屏流转零丢失；
 * - 负责防抖/即时查询、设定实体智能卡与别名联动重查、三段语境按需懒读缓存、热力条直跳、分页加载、替换计划预演、
 *   三级豁免管理、单处/批量安全替换执行与按组撤回（含冲突跳过部分撤回）；
 * - 纯响应式 TypeScript 模块，不直接依赖 DOM 或 `.vue`，可在 Vitest / Bun 合同测试与 Component Lab 中直接驱动。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {RevertOutcome} from "nbook/plugins/history/shared/contracts";

import {
    foldText1To1,
    SEARCH_DOMAIN_BEATS,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_DOMAIN_ENTITIES,
} from "../shared/contracts";
import type {
    PreflightConflictChapter,
    PrepareReplaceOutput,
    ReplaceExecutionReport,
    SearchClient,
    SearchDistribution,
    SearchHit,
    SearchHitContext,
    SearchOpenTarget,
    SearchProviderStatus,
    SearchQueryRequest,
    SearchQuoteMode,
} from "../shared/contracts";
import {
    analyzeSearchDistribution,
    countActivePlanEdits,
    parseAliasTerm,
} from "./search-model";
import type {HeatmapAnalysis, ParsedAliasTerm, SearchDomainFilter} from "./search-model";

export interface SearchEntityCardModel {
    readonly entryId: string;
    readonly entryName: string;
    readonly entryKind: string;
    readonly summary: string | null;
    readonly appeared: boolean;
    readonly mainTerm: ParsedAliasTerm;
    readonly aliases: ReadonlyArray<ParsedAliasTerm>;
}

export interface SearchControllerOptions {
    readonly client: SearchClient;
    readonly openSidePage?: () => Promise<void> | void;
    readonly closeSidePage?: () => Promise<void> | void;
    readonly debounceMs?: number;
    readonly generateRequestId?: () => string;
}

export interface SearchUndoState {
    readonly status: "idle" | "reverting" | "reverted" | "partial" | "blocked" | "failed";
    readonly message: string;
    readonly conflictPaths: ReadonlyArray<string>;
}

export interface SearchController {
    // 外壳与形态
    readonly open: ShallowRef<boolean>;
    readonly openSeq: ShallowRef<number>;
    readonly splitOpen: ShallowRef<boolean>;

    // 查询条件（会话原位记忆）
    readonly query: ShallowRef<string>;
    readonly replacement: ShallowRef<string>;
    readonly replaceMode: ShallowRef<boolean>;
    readonly activeDomain: ShallowRef<SearchDomainFilter>;
    readonly quoteMode: ShallowRef<SearchQuoteMode>;
    readonly scopeGroupPath: ShallowRef<ReadonlyArray<string> | null>;
    readonly matchCase: ShallowRef<boolean>;
    readonly wholeWord: ShallowRef<boolean>;
    readonly regex: ShallowRef<boolean>;
    readonly strictPunctuation: ShallowRef<boolean>;

    // 设定别名联动
    readonly entityCard: ComputedRef<SearchEntityCardModel | null>;
    readonly aliasLinkEnabled: ShallowRef<boolean>;
    readonly excludedAliases: ShallowRef<ReadonlySet<string>>;
    readonly aliasCounts: ComputedRef<Readonly<Record<string, number>>>;

    // 检索结果与语境缓存
    readonly loading: ShallowRef<boolean>;
    readonly loadingMore: ShallowRef<boolean>;
    readonly errorCode: ShallowRef<string | null>;
    readonly errorDetail: ShallowRef<string>;
    readonly hits: ShallowRef<ReadonlyArray<SearchHit>>;
    readonly visibleHits: ComputedRef<ReadonlyArray<SearchHit>>;
    readonly distribution: ShallowRef<SearchDistribution | null>;
    readonly heatmap: ComputedRef<HeatmapAnalysis | null>;
    readonly providerStatuses: ShallowRef<ReadonlyArray<SearchProviderStatus>>;
    readonly nextCursor: ShallowRef<string | null>;
    readonly unsettledDocuments: ShallowRef<ReadonlyArray<string>>;
    readonly elapsedMs: ShallowRef<number | null>;
    readonly contextsByHitId: ShallowRef<ReadonlyMap<string, SearchHitContext>>;
    readonly contextLoadingHitId: ShallowRef<string | null>;

    /** 最近查找词，最多 3 个；只留在内存里，新词排最前，已有的词保持原位以免快捷标签在点击时换位。 */
    readonly recentQueries: ShallowRef<ReadonlyArray<string>>;

    // 选中与统计
    readonly activeHitId: ShallowRef<string | null>;
    readonly activeHit: ComputedRef<SearchHit | null>;
    readonly activeHitIndex: ComputedRef<number>;
    readonly domainCounts: ComputedRef<{
        readonly all: number;
        readonly chapters: number;
        readonly entities: number;
        readonly beats: number;
    }>;
    readonly availableVolumes: ComputedRef<ReadonlyArray<{readonly title: string; readonly groupPath: ReadonlyArray<string>}>>;

    // 安全替换预演、三级豁免、执行与按组撤回
    readonly preparingReplace: ShallowRef<boolean>;
    readonly replaceErrorCode: ShallowRef<string | null>;
    readonly replaceErrorDetail: ShallowRef<string>;
    readonly blockedDocuments: ShallowRef<ReadonlyArray<string>>;
    readonly conflictChapters: ShallowRef<ReadonlyArray<PreflightConflictChapter>>;
    readonly replacePlan: ShallowRef<PrepareReplaceOutput | null>;
    readonly excludedChapterIds: ShallowRef<ReadonlySet<string>>;
    readonly excludedHitIds: ShallowRef<ReadonlySet<string>>;
    readonly activePlanCounts: ComputedRef<{readonly chapters: number; readonly edits: number}>;
    readonly executingReplace: ShallowRef<boolean>;
    readonly lastReport: ShallowRef<ReplaceExecutionReport | null>;
    readonly lastReplaceQuery: ShallowRef<string>;
    readonly lastReplaceText: ShallowRef<string>;
    readonly undoState: ShallowRef<SearchUndoState>;

    // 动作
    openOverlay(options?: {readonly query?: string; readonly replace?: boolean; readonly domain?: string}): void;
    closeOverlay(): void;
    expandToSidePage(): Promise<void>;
    returnToOverlay(): void;
    setQuery(value: string, immediate?: boolean): void;
    setReplacement(value: string): void;
    setReplaceMode(enabled: boolean): void;
    setDomain(domain: SearchDomainFilter): void;
    setQuoteMode(mode: SearchQuoteMode): void;
    setScopeGroupPath(groupPath: ReadonlyArray<string> | null): void;
    toggleFlag(flag: "matchCase" | "wholeWord" | "regex" | "strictPunctuation"): void;
    toggleAliasTerm(rawOrTerm: string): void;
    clearFilters(): void;
    runSearch(options?: {readonly jumpToChapterId?: string; readonly keepActive?: boolean}): Promise<void>;
    loadMore(): Promise<void>;
    jumpToChapter(chapterId: string): Promise<void>;
    selectHit(hitId: string): Promise<void>;
    stepActiveHit(delta: 1 | -1): Promise<void>;
    openHitTarget(target: SearchOpenTarget, options?: {readonly closeModal?: boolean}): Promise<boolean>;
    toggleHitExclusion(hit: SearchHit): void;
    toggleChapterExclusion(chapterId: string, chapterHits: ReadonlyArray<SearchHit>): void;
    toggleVolumeExclusion(chapterIds: ReadonlyArray<string>, volumeHits: ReadonlyArray<SearchHit>): void;
    prepareReplaceNow(): Promise<void>;
    executeBatchReplace(): Promise<boolean>;
    replaceSingleHit(hit: SearchHit): Promise<boolean>;
    undoLastReplace(options?: {readonly skipConflicts?: boolean}): Promise<RevertOutcome | null>;
    dismissReport(): void;
    /** 把当前查找词记为最近查找；由回车、选中命中与跳转触发，不在逐字输入时调用，免得半截词进列表。 */
    rememberQuery(): void;
    dispose(): void;
}

function normalizeDomainFilter(domain: string | undefined): SearchDomainFilter {
    if (domain === SEARCH_DOMAIN_CHAPTERS || domain === SEARCH_DOMAIN_ENTITIES || domain === SEARCH_DOMAIN_BEATS) {
        return domain;
    }
    return "all";
}

function defaultRequestId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `req_${crypto.randomUUID()}`;
    }
    return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

const MAX_RECENT_QUERIES = 3;

export function createSearchController(options: SearchControllerOptions): SearchController {
    const {
        client,
        openSidePage,
        debounceMs = 150,
        generateRequestId = defaultRequestId,
    } = options;

    const open = shallowRef(false);
    const openSeq = shallowRef(0);
    const splitOpen = shallowRef(false);

    const query = shallowRef("");
    const recentQueries = shallowRef<ReadonlyArray<string>>([]);
    const replacement = shallowRef("");
    const replaceMode = shallowRef(false);
    const activeDomain = shallowRef<SearchDomainFilter>("all");
    const quoteMode = shallowRef<SearchQuoteMode>("all");
    const scopeGroupPath = shallowRef<ReadonlyArray<string> | null>(null);
    const matchCase = shallowRef(false);
    const wholeWord = shallowRef(false);
    const regex = shallowRef(false);
    const strictPunctuation = shallowRef(false);

    const matchedEntity = shallowRef<SearchEntityCardModel | null>(null);
    const aliasLinkEnabled = shallowRef(true);
    const excludedAliases = shallowRef<ReadonlySet<string>>(new Set());
    /** 记住上次检测到的实体 id，换词搜到新实体时重置排除集合。 */
    let lastEntityId: string | null = null;
    /** 保留每个别名最近一次扫描到的全书计数，取消勾选某个别名时芯片仍能记住它的计数。 */
    const knownAliasCounts = shallowRef<Readonly<Record<string, number>>>({});

    const loading = shallowRef(false);
    const loadingMore = shallowRef(false);
    const errorCode = shallowRef<string | null>(null);
    const errorDetail = shallowRef("");
    const hits = shallowRef<ReadonlyArray<SearchHit>>([]);
    const distribution = shallowRef<SearchDistribution | null>(null);
    /** 保存全书（未按分卷筛选时）的卷清单，选了某卷之后下拉菜单仍能切回其它卷。 */
    const rememberedVolumes = shallowRef<ReadonlyArray<{readonly title: string; readonly groupPath: ReadonlyArray<string>}>>([]);
    const providerStatuses = shallowRef<ReadonlyArray<SearchProviderStatus>>([]);
    const nextCursor = shallowRef<string | null>(null);
    const unsettledDocuments = shallowRef<ReadonlyArray<string>>([]);
    const elapsedMs = shallowRef<number | null>(null);
    const contextsByHitId = shallowRef<ReadonlyMap<string, SearchHitContext>>(new Map());
    const contextLoadingHitId = shallowRef<string | null>(null);
    const activeHitId = shallowRef<string | null>(null);

    const preparingReplace = shallowRef(false);
    const replaceErrorCode = shallowRef<string | null>(null);
    const replaceErrorDetail = shallowRef("");
    const blockedDocuments = shallowRef<ReadonlyArray<string>>([]);
    const conflictChapters = shallowRef<ReadonlyArray<PreflightConflictChapter>>([]);
    const replacePlan = shallowRef<PrepareReplaceOutput | null>(null);
    const excludedChapterIds = shallowRef<ReadonlySet<string>>(new Set());
    const excludedHitIds = shallowRef<ReadonlySet<string>>(new Set());
    const executingReplace = shallowRef(false);
    const lastReport = shallowRef<ReplaceExecutionReport | null>(null);
    const lastReplaceQuery = shallowRef("");
    const lastReplaceText = shallowRef("");
    const undoState = shallowRef<SearchUndoState>({status: "idle", message: "", conflictPaths: []});

    let searchSeq = 0;
    let replaceSeq = 0;
    let queryTimer: ReturnType<typeof setTimeout> | null = null;
    let replaceTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const clearQueryTimer = (): void => {
        if (queryTimer !== null) {
            clearTimeout(queryTimer);
            queryTimer = null;
        }
    };

    const clearReplaceTimer = (): void => {
        if (replaceTimer !== null) {
            clearTimeout(replaceTimer);
            replaceTimer = null;
        }
    };

    const clearTimers = (): void => {
        clearQueryTimer();
        clearReplaceTimer();
    };

    /** 立即作废当前替换计划与在途预演请求，杜绝条件变更后的防抖/异步竞态误执行旧计划。 */
    const invalidateReplacePlan = (): void => {
        replaceSeq += 1;
        clearReplaceTimer();
        replacePlan.value = null;
        preparingReplace.value = false;
        replaceErrorCode.value = null;
        replaceErrorDetail.value = "";
        blockedDocuments.value = [];
        conflictChapters.value = [];
    };

    const entityCard = computed<SearchEntityCardModel | null>(() => matchedEntity.value);

    const aliasCounts = computed<Readonly<Record<string, number>>>(() => ({
        ...knownAliasCounts.value,
        ...(distribution.value?.aliasCounts ?? {}),
    }));

    const heatmap = computed<HeatmapAnalysis | null>(() => analyzeSearchDistribution(distribution.value));

    const visibleHits = computed<ReadonlyArray<SearchHit>>(() => {
        const domain = activeDomain.value;
        if (domain === "all") return hits.value;
        return hits.value.filter((hit) => hit.domain === domain);
    });

    const activeHitIndex = computed<number>(() => {
        const id = activeHitId.value;
        if (id === null) return visibleHits.value.length > 0 ? 0 : -1;
        const idx = visibleHits.value.findIndex((hit) => hit.hitId === id);
        return idx >= 0 ? idx : (visibleHits.value.length > 0 ? 0 : -1);
    });

    const activeHit = computed<SearchHit | null>(() => {
        const idx = activeHitIndex.value;
        return idx >= 0 ? (visibleHits.value[idx] ?? null) : null;
    });

    const domainCounts = computed(() => {
        const statuses = providerStatuses.value;
        const chaptersStatus = statuses.find((s) => s.domain === SEARCH_DOMAIN_CHAPTERS);
        const entitiesStatus = statuses.find((s) => s.domain === SEARCH_DOMAIN_ENTITIES);
        const beatsStatus = statuses.find((s) => s.domain === SEARCH_DOMAIN_BEATS);

        const chapters = chaptersStatus !== undefined
            ? chaptersStatus.totalHits
            : distribution.value !== null
              ? distribution.value.totalBinderHits + distribution.value.unarrangedHits
              : hits.value.filter((h) => h.domain === SEARCH_DOMAIN_CHAPTERS).length;
        const entities = entitiesStatus !== undefined
            ? entitiesStatus.totalHits
            : hits.value.filter((h) => h.domain === SEARCH_DOMAIN_ENTITIES).length;
        const beats = beatsStatus !== undefined
            ? beatsStatus.totalHits
            : hits.value.filter((h) => h.domain === SEARCH_DOMAIN_BEATS).length;

        return {
            all: chapters + entities + beats,
            chapters,
            entities,
            beats,
        };
    });

    const availableVolumes = computed(() => rememberedVolumes.value);

    const activePlanCounts = computed(() => {
        const plan = replacePlan.value;
        if (plan === null) return {chapters: 0, edits: 0};
        return countActivePlanEdits(
            plan.chapters,
            plan.totalChapters,
            plan.totalEdits,
            excludedChapterIds.value,
            excludedHitIds.value,
        );
    });

    /** 根据当前命中结果提取最相关的设定实体卡（要求命中主名或别名且非正则模式）。 */
    const detectMatchedEntity = (
        queryText: string,
        foundHits: ReadonlyArray<SearchHit>,
    ): SearchEntityCardModel | null => {
        if (regex.value) return null;
        const trimmed = queryText.trim();
        if (trimmed.length === 0) return null;
        const foldedQ = foldText1To1(trimmed, {matchCase: false, strictPunctuation: false});
        const canonHits = foundHits.filter((hit) => hit.meta.kind === "canon-entry");
        if (canonHits.length === 0) return null;

        // 优先精确命中主名或别名，其次回退到包含主名/别名的第一条人物/设定条目。
        const exact = canonHits.find((hit) => {
            if (hit.meta.kind !== "canon-entry") return false;
            if (foldText1To1(hit.meta.entryName, {matchCase: false, strictPunctuation: false}) === foldedQ) return true;
            return hit.meta.aliases.some(
                (alias) => foldText1To1(parseAliasTerm(alias).term, {matchCase: false, strictPunctuation: false}) === foldedQ,
            );
        });
        const picked = exact ?? canonHits.find(
            (hit) => hit.meta.kind === "canon-entry" && (hit.meta.matchedField === "name" || hit.meta.matchedField === "alias"),
        );
        if (picked === undefined || picked.meta.kind !== "canon-entry") return null;
        const meta = picked.meta;
        const parsedAliases = meta.aliases
            .map((alias) => parseAliasTerm(alias))
            .filter((item) => item.term.length > 0 && item.term !== meta.entryName);
        return {
            entryId: meta.entryId,
            entryName: meta.entryName,
            entryKind: meta.entryKind,
            summary: meta.summary !== undefined && meta.summary.length > 0 ? meta.summary : null,
            appeared: meta.appeared,
            mainTerm: {raw: meta.entryName, term: meta.entryName, context: null},
            aliases: parsedAliases,
        };
    };

    const currentScope = (): SearchQueryRequest["scope"] => {
        const gp = scopeGroupPath.value;
        if (gp !== null && gp.length > 0) {
            return {groupPath: [...gp]};
        }
        return undefined;
    };

    const activeAliasTermsForRequest = (entity: SearchEntityCardModel | null): ReadonlyArray<string> | undefined => {
        if (replaceMode.value || regex.value || !aliasLinkEnabled.value || entity === null || entity.aliases.length === 0) {
            return undefined;
        }
        const excluded = excludedAliases.value;
        const terms: string[] = [];
        if (!excluded.has(entity.mainTerm.term)) {
            terms.push(entity.mainTerm.term);
        }
        for (const alias of entity.aliases) {
            if (!excluded.has(alias.term)) {
                terms.push(alias.term);
            }
        }
        // 只剩查询词本身时不强行开启 aliasTerms（保留原生可替换标记）。
        if (terms.length === 0) return undefined;
        if (terms.length === 1 && foldText1To1(terms[0]!, {matchCase: false, strictPunctuation: false}) === foldText1To1(query.value.trim(), {matchCase: false, strictPunctuation: false})) {
            return undefined;
        }
        return terms;
    };

    const ensureContextForHit = async (hit: SearchHit | null): Promise<void> => {
        if (hit === null || hit.meta.kind !== "chapter") return;
        if (contextsByHitId.value.has(hit.hitId)) return;
        const targetHitId = hit.hitId;
        contextLoadingHitId.value = targetHitId;
        try {
            const res = await client.readContext([targetHitId]);
            if (disposed || !res.ok) return;
            if (res.value.length > 0) {
                const next = new Map(contextsByHitId.value);
                for (const ctx of res.value) {
                    next.set(ctx.hitId, ctx);
                }
                contextsByHitId.value = next;
            }
        } finally {
            if (contextLoadingHitId.value === targetHitId) {
                contextLoadingHitId.value = null;
            }
        }
    };

    const applyQueryResponse = (
        response: {
            readonly hits: ReadonlyArray<SearchHit>;
            readonly inlineContexts: ReadonlyArray<SearchHitContext>;
            readonly distribution: SearchDistribution | null;
            readonly providerStatuses: ReadonlyArray<SearchProviderStatus>;
            readonly nextCursor: string | null;
            readonly unsettledDocuments: ReadonlyArray<string>;
        },
        optionsArg: {readonly append?: boolean; readonly keepActive?: boolean} = {},
    ): void => {
        const nextContexts = optionsArg.append ? new Map(contextsByHitId.value) : new Map<string, SearchHitContext>();
        for (const ctx of response.inlineContexts) {
            nextContexts.set(ctx.hitId, ctx);
        }
        contextsByHitId.value = nextContexts;

        if (optionsArg.append) {
            const existingIds = new Set(hits.value.map((h) => h.hitId));
            const merged = [...hits.value];
            for (const h of response.hits) {
                if (!existingIds.has(h.hitId)) merged.push(h);
            }
            hits.value = merged;
        } else {
            hits.value = response.hits;
        }

        if (response.distribution !== null) {
            distribution.value = response.distribution;
            if (response.distribution.aliasCounts !== undefined) {
                knownAliasCounts.value = {
                    ...knownAliasCounts.value,
                    ...response.distribution.aliasCounts,
                };
            }
            if ((scopeGroupPath.value === null || scopeGroupPath.value.length === 0) && response.distribution.groups.length > 0) {
                rememberedVolumes.value = response.distribution.groups
                    .filter((g) => g.groupPath.length > 0)
                    .map((g) => ({title: g.groupPath.join(" · "), groupPath: [...g.groupPath]}));
            }
        } else if (!optionsArg.append) {
            distribution.value = null;
        }

        providerStatuses.value = response.providerStatuses;
        nextCursor.value = response.nextCursor;
        unsettledDocuments.value = response.unsettledDocuments;

        const visible = visibleHits.value;
        if (visible.length === 0) {
            activeHitId.value = null;
        } else if (!optionsArg.keepActive || activeHitId.value === null || !visible.some((h) => h.hitId === activeHitId.value)) {
            activeHitId.value = visible[0]!.hitId;
        }
        void ensureContextForHit(activeHit.value);
    };

    const runSearch = async (runOptions?: {readonly jumpToChapterId?: string; readonly keepActive?: boolean}): Promise<void> => {
        if (disposed) return;
        // 立即取消尚未触发的防抖计时器，防止快打字后立即 Enter 或点击热力柱被滞后定时器覆盖结果。
        clearQueryTimer();
        const seq = ++searchSeq;
        const rawQuery = query.value;
        const trimmed = rawQuery.trim();
        if (trimmed.length === 0) {
            loading.value = false;
            errorCode.value = null;
            errorDetail.value = "";
            hits.value = [];
            distribution.value = null;
            providerStatuses.value = [];
            nextCursor.value = null;
            unsettledDocuments.value = [];
            contextsByHitId.value = new Map();
            activeHitId.value = null;
            matchedEntity.value = null;
            lastEntityId = null;
            excludedAliases.value = new Set();
            knownAliasCounts.value = {};
            invalidateReplacePlan();
            elapsedMs.value = null;
            return;
        }

        loading.value = true;
        errorCode.value = null;
        errorDetail.value = "";
        const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();

        const buildReq = (aliasTerms?: ReadonlyArray<string>): SearchQueryRequest => {
            const scope = currentScope();
            return {
                query: rawQuery,
                matchCase: matchCase.value,
                wholeWord: wholeWord.value,
                regex: regex.value,
                strictPunctuation: strictPunctuation.value,
                quoteMode: quoteMode.value,
                ...(scope === undefined ? {} : {scope}),
                ...(aliasTerms !== undefined && aliasTerms.length > 0 ? {aliasTerms: [...aliasTerms]} : {}),
                ...(runOptions?.jumpToChapterId === undefined ? {} : {jumpToChapterId: runOptions.jumpToChapterId}),
            };
        };

        // 若已经匹配同一实体的别名联动，直接带上别名词表发起一次请求；否则先查三域，识别出设定实体后再按需扩展别名。
        const currentEntity = matchedEntity.value;
        const matchesCurrentEntity = currentEntity !== null && (
            foldText1To1(currentEntity.entryName, {matchCase: false, strictPunctuation: false}) === foldText1To1(trimmed, {matchCase: false, strictPunctuation: false}) ||
            currentEntity.aliases.some((a) => foldText1To1(a.term, {matchCase: false, strictPunctuation: false}) === foldText1To1(trimmed, {matchCase: false, strictPunctuation: false}))
        );
        const initialAliases = matchesCurrentEntity ? activeAliasTermsForRequest(currentEntity) : undefined;
        const firstRes = await client.query(buildReq(initialAliases));
        if (disposed || seq !== searchSeq) return;

        if (!firstRes.ok) {
            loading.value = false;
            errorCode.value = firstRes.code;
            errorDetail.value = firstRes.detail;
            hits.value = [];
            distribution.value = null;
            nextCursor.value = null;
            activeHitId.value = null;
            return;
        }

        // 检查设定实体卡并决定是否需要触发一次全书别名扩展统计。
        const detected = detectMatchedEntity(rawQuery, firstRes.value.hits);
        if (detected !== null) {
            if (detected.entryId !== lastEntityId) {
                lastEntityId = detected.entryId;
                excludedAliases.value = new Set();
                knownAliasCounts.value = {};
                aliasLinkEnabled.value = true;
            }
            matchedEntity.value = detected;
        } else {
            matchedEntity.value = null;
            lastEntityId = null;
            excludedAliases.value = new Set();
            knownAliasCounts.value = {};
        }

        const desiredAliases = activeAliasTermsForRequest(matchedEntity.value);
        const needAliasPass =
            initialAliases === undefined &&
            desiredAliases !== undefined &&
            desiredAliases.length > 1 &&
            !replaceMode.value;

        if (needAliasPass) {
            const expandedRes = await client.query(buildReq(desiredAliases));
            if (disposed || seq !== searchSeq) return;
            if (expandedRes.ok) {
                // 保留第一次原始查出的设定实体与剧情拍点（避免别名扩展稀释设定卡匹配），合并扩展后的正文命中与全书热力分布。
                const expandedChapters = expandedRes.value.hits.filter((h) => h.domain === SEARCH_DOMAIN_CHAPTERS);
                const nonChapterHits = firstRes.value.hits.filter((h) => h.domain !== SEARCH_DOMAIN_CHAPTERS);
                const mergedStatuses = firstRes.value.providerStatuses.map((status) => {
                    if (status.domain !== SEARCH_DOMAIN_CHAPTERS) return status;
                    return expandedRes.value.providerStatuses.find((s) => s.domain === SEARCH_DOMAIN_CHAPTERS) ?? status;
                });
                applyQueryResponse(
                    {
                        hits: [...expandedChapters, ...nonChapterHits],
                        inlineContexts: expandedRes.value.inlineContexts,
                        distribution: expandedRes.value.distribution,
                        providerStatuses: mergedStatuses,
                        nextCursor: expandedRes.value.nextCursor,
                        unsettledDocuments: expandedRes.value.unsettledDocuments,
                    },
                    {keepActive: runOptions?.keepActive},
                );
                elapsedMs.value = Math.max(0.1, Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt).toFixed(1)));
                loading.value = false;
                return;
            }
        }

        // 若当前已开启别名扩展（initialAliases !== undefined），单独补充未开启别名时丢失的设定/剧情结果已由同一请求覆盖。
        applyQueryResponse(firstRes.value, {keepActive: runOptions?.keepActive});
        elapsedMs.value = Math.max(0.1, Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt).toFixed(1)));
        loading.value = false;

        if (replaceMode.value) {
            void prepareReplaceNow();
        }
    };

    const prepareReplaceNow = async (): Promise<void> => {
        if (disposed) return;
        const seq = ++replaceSeq;
        if (!replaceMode.value || query.value.trim().length === 0) {
            replacePlan.value = null;
            preparingReplace.value = false;
            replaceErrorCode.value = null;
            replaceErrorDetail.value = "";
            blockedDocuments.value = [];
            conflictChapters.value = [];
            return;
        }
        preparingReplace.value = true;
        replaceErrorCode.value = null;
        replaceErrorDetail.value = "";
        blockedDocuments.value = [];
        conflictChapters.value = [];

        const scope = currentScope();
        const res = await client.prepareReplace({
            query: query.value,
            replacement: replacement.value,
            matchCase: matchCase.value,
            wholeWord: wholeWord.value,
            regex: regex.value,
            strictPunctuation: strictPunctuation.value,
            quoteMode: quoteMode.value,
            ...(scope === undefined ? {} : {scope}),
        });
        if (disposed || seq !== replaceSeq) return;
        preparingReplace.value = false;

        if (!res.ok) {
            replacePlan.value = null;
            replaceErrorCode.value = res.code;
            replaceErrorDetail.value = res.detail;
            blockedDocuments.value = res.blockedDocuments ?? [];
            return;
        }
        replacePlan.value = res.value;
    };

    const scheduleSearch = (): void => {
        if (queryTimer !== null) clearTimeout(queryTimer);
        queryTimer = setTimeout(() => {
            queryTimer = null;
            void runSearch();
        }, debounceMs);
    };

    const schedulePrepareReplace = (): void => {
        if (replaceTimer !== null) clearTimeout(replaceTimer);
        replaceTimer = setTimeout(() => {
            replaceTimer = null;
            void prepareReplaceNow();
        }, debounceMs);
    };

    const openOverlay = (opts?: {readonly query?: string; readonly replace?: boolean; readonly domain?: string}): void => {
        const queryChanged = opts?.query !== undefined && opts.query !== query.value;
        const nextReplace = opts?.replace ?? replaceMode.value;
        const replaceChanged = opts?.replace !== undefined && nextReplace !== replaceMode.value;
        if (queryChanged && opts?.query !== undefined) {
            query.value = opts.query;
        }
        if (opts?.domain !== undefined) {
            activeDomain.value = normalizeDomainFilter(opts.domain);
        }
        if (replaceChanged) {
            replaceMode.value = nextReplace;
        }
        if (queryChanged || replaceChanged) {
            excludedChapterIds.value = new Set();
            excludedHitIds.value = new Set();
            invalidateReplacePlan();
        }
        open.value = true;
        openSeq.value += 1;
        if (query.value.trim().length > 0 && (queryChanged || replaceChanged || hits.value.length === 0)) {
            // 切入替换态或换词时必须重查：若此前开启了别名扩展，切入替换态会剔除只读别名命中并重新预演替换计划。
            void runSearch({keepActive: !queryChanged});
        } else if (replaceMode.value && query.value.trim().length > 0 && replacePlan.value === null) {
            void prepareReplaceNow();
        }
    };

    const closeOverlay = (): void => {
        open.value = false;
    };

    const expandToSidePage = async (): Promise<void> => {
        open.value = false;
        splitOpen.value = true;
        await openSidePage?.();
    };

    const returnToOverlay = (): void => {
        open.value = true;
        openSeq.value += 1;
    };

    const rememberQuery = (): void => {
        const term = query.value.trim();
        if (term.length === 0 || recentQueries.value.includes(term)) return;
        recentQueries.value = [term, ...recentQueries.value].slice(0, MAX_RECENT_QUERIES);
    };

    const setQuery = (value: string, immediate = false): void => {
        if (query.value === value) return;
        query.value = value;
        excludedChapterIds.value = new Set();
        excludedHitIds.value = new Set();
        invalidateReplacePlan();
        if (immediate) {
            clearQueryTimer();
            void runSearch();
        } else {
            scheduleSearch();
        }
    };

    const setReplacement = (value: string): void => {
        if (replacement.value === value) return;
        replacement.value = value;
        invalidateReplacePlan();
        if (replaceMode.value && query.value.trim().length > 0) {
            schedulePrepareReplace();
        }
    };

    const setReplaceMode = (enabled: boolean): void => {
        if (replaceMode.value === enabled) return;
        replaceMode.value = enabled;
        invalidateReplacePlan();
        if (enabled) {
            // 展开替换时切回字面/正则精确查询（自动护住马甲别名，不让异名混入替换计划）。
            excludedChapterIds.value = new Set();
            excludedHitIds.value = new Set();
            if (query.value.trim().length > 0) {
                void runSearch({keepActive: true});
            }
        } else if (query.value.trim().length > 0) {
            void runSearch({keepActive: true});
        }
    };

    const setDomain = (domain: SearchDomainFilter): void => {
        if (activeDomain.value === domain) return;
        activeDomain.value = domain;
        const visible = visibleHits.value;
        if (visible.length === 0) {
            activeHitId.value = null;
        } else if (activeHitId.value === null || !visible.some((h) => h.hitId === activeHitId.value)) {
            activeHitId.value = visible[0]!.hitId;
            void ensureContextForHit(activeHit.value);
        }
    };

    const setQuoteMode = (mode: SearchQuoteMode): void => {
        if (quoteMode.value === mode) return;
        quoteMode.value = mode;
        excludedChapterIds.value = new Set();
        excludedHitIds.value = new Set();
        invalidateReplacePlan();
        if (query.value.trim().length > 0) {
            void runSearch();
        }
    };

    const setScopeGroupPath = (groupPath: ReadonlyArray<string> | null): void => {
        scopeGroupPath.value = groupPath === null || groupPath.length === 0 ? null : [...groupPath];
        excludedChapterIds.value = new Set();
        excludedHitIds.value = new Set();
        invalidateReplacePlan();
        if (query.value.trim().length > 0) {
            void runSearch();
        }
    };

    const toggleFlag = (flag: "matchCase" | "wholeWord" | "regex" | "strictPunctuation"): void => {
        switch (flag) {
            case "matchCase":
                matchCase.value = !matchCase.value;
                break;
            case "wholeWord":
                wholeWord.value = !wholeWord.value;
                break;
            case "regex":
                regex.value = !regex.value;
                break;
            case "strictPunctuation":
                strictPunctuation.value = !strictPunctuation.value;
                break;
        }
        excludedChapterIds.value = new Set();
        excludedHitIds.value = new Set();
        invalidateReplacePlan();
        if (query.value.trim().length > 0) {
            void runSearch();
        }
    };

    const toggleAliasTerm = (rawOrTerm: string): void => {
        const term = parseAliasTerm(rawOrTerm).term;
        const entity = matchedEntity.value;
        if (entity === null) return;
        const next = new Set(excludedAliases.value);
        if (next.has(term)) {
            next.delete(term);
        } else {
            // 至少保留一个已选称呼（防止全部取消后无词可查）。
            const totalTerms = 1 + entity.aliases.length;
            if (next.size + 1 >= totalTerms) return;
            next.add(term);
        }
        excludedAliases.value = next;
        if (query.value.trim().length > 0) {
            void runSearch();
        }
    };

    const clearFilters = (): void => {
        activeDomain.value = "all";
        quoteMode.value = "all";
        scopeGroupPath.value = null;
        matchCase.value = false;
        wholeWord.value = false;
        regex.value = false;
        strictPunctuation.value = false;
        excludedAliases.value = new Set();
        excludedChapterIds.value = new Set();
        excludedHitIds.value = new Set();
        invalidateReplacePlan();
        if (query.value.trim().length > 0) {
            void runSearch();
        }
    };

    const loadMore = async (): Promise<void> => {
        if (disposed || loadingMore.value || nextCursor.value === null) return;
        const cursor = nextCursor.value;
        const seq = searchSeq;
        loadingMore.value = true;
        try {
            const scope = currentScope();
            const aliasTerms = activeAliasTermsForRequest(matchedEntity.value);
            const res = await client.query({
                query: query.value,
                matchCase: matchCase.value,
                wholeWord: wholeWord.value,
                regex: regex.value,
                strictPunctuation: strictPunctuation.value,
                quoteMode: quoteMode.value,
                ...(scope === undefined ? {} : {scope}),
                ...(aliasTerms !== undefined && aliasTerms.length > 0 ? {aliasTerms: [...aliasTerms]} : {}),
                cursor,
            });
            if (disposed || seq !== searchSeq) return;
            if (!res.ok) {
                if (res.code === "stale-cursor") {
                    await runSearch({keepActive: true});
                } else {
                    errorCode.value = res.code;
                    errorDetail.value = res.detail;
                }
                return;
            }
            applyQueryResponse(res.value, {append: true, keepActive: true});
        } finally {
            loadingMore.value = false;
        }
    };

    const jumpToChapter = async (chapterId: string): Promise<void> => {
        if (disposed || query.value.trim().length === 0) return;
        // 若该章命中已在当前列表里，直接定位选中；否则携带 jumpToChapterId 直跳后端物化！
        const existing = hits.value.find(
            (hit) => hit.meta.kind === "chapter" && hit.meta.chapterId === chapterId,
        );
        if (existing !== undefined) {
            if (activeDomain.value !== "all" && activeDomain.value !== SEARCH_DOMAIN_CHAPTERS) {
                activeDomain.value = SEARCH_DOMAIN_CHAPTERS;
            }
            await selectHit(existing.hitId);
            return;
        }
        if (activeDomain.value !== "all" && activeDomain.value !== SEARCH_DOMAIN_CHAPTERS) {
            activeDomain.value = SEARCH_DOMAIN_CHAPTERS;
        }
        await runSearch({jumpToChapterId: chapterId, keepActive: false});
    };

    const selectHit = async (hitId: string): Promise<void> => {
        activeHitId.value = hitId;
        const found = hits.value.find((h) => h.hitId === hitId) ?? null;
        await ensureContextForHit(found);
    };

    const stepActiveHit = async (delta: 1 | -1): Promise<void> => {
        const list = visibleHits.value;
        if (list.length === 0) return;
        const current = activeHitIndex.value < 0 ? 0 : activeHitIndex.value;
        const nextIdx = (current + delta + list.length) % list.length;
        const nextHit = list[nextIdx]!;
        await selectHit(nextHit.hitId);
    };

    const openHitTarget = async (
        target: SearchOpenTarget,
        opts?: {readonly closeModal?: boolean},
    ): Promise<boolean> => {
        rememberQuery();
        if (opts?.closeModal === true) {
            open.value = false;
        }
        const res = await client.openTarget(target);
        return res.ok;
    };

    const toggleHitExclusion = (hit: SearchHit): void => {
        if (!hit.replaceable || hit.meta.kind !== "chapter") return;
        const anchor = hit.meta.replaceHitId ?? hit.hitId;
        const chapterId = hit.meta.chapterId;

        // 若所在整章先前处于排除态，取消整章排除并把本章其他命中标为排除，唯独勾选当前处。
        if (chapterId !== undefined && excludedChapterIds.value.has(chapterId)) {
            const nextChapters = new Set(excludedChapterIds.value);
            nextChapters.delete(chapterId);
            excludedChapterIds.value = nextChapters;

            const nextHits = new Set(excludedHitIds.value);
            for (const other of hits.value) {
                if (other.meta.kind === "chapter" && other.meta.chapterId === chapterId && other.replaceable) {
                    const otherAnchor = other.meta.replaceHitId ?? other.hitId;
                    if (otherAnchor !== anchor) nextHits.add(otherAnchor);
                }
            }
            nextHits.delete(anchor);
            excludedHitIds.value = nextHits;
            return;
        }

        const nextHits = new Set(excludedHitIds.value);
        if (nextHits.has(anchor)) {
            nextHits.delete(anchor);
        } else {
            nextHits.add(anchor);
        }
        excludedHitIds.value = nextHits;
    };

    const toggleChapterExclusion = (chapterId: string, chapterHits: ReadonlyArray<SearchHit>): void => {
        const replaceableHits = chapterHits.filter((h) => h.replaceable && h.meta.kind === "chapter");
        const allSelected =
            !excludedChapterIds.value.has(chapterId) &&
            replaceableHits.every((h) => {
                const anchor = h.meta.kind === "chapter" ? (h.meta.replaceHitId ?? h.hitId) : h.hitId;
                return !excludedHitIds.value.has(anchor);
            });

        const nextChapters = new Set(excludedChapterIds.value);
        const nextHits = new Set(excludedHitIds.value);
        if (allSelected) {
            nextChapters.add(chapterId);
        } else {
            nextChapters.delete(chapterId);
            for (const h of replaceableHits) {
                const anchor = h.meta.kind === "chapter" ? (h.meta.replaceHitId ?? h.hitId) : h.hitId;
                nextHits.delete(anchor);
            }
        }
        excludedChapterIds.value = nextChapters;
        excludedHitIds.value = nextHits;
    };

    const toggleVolumeExclusion = (
        chapterIds: ReadonlyArray<string>,
        volumeHits: ReadonlyArray<SearchHit>,
    ): void => {
        const replaceableHits = volumeHits.filter((h) => h.replaceable && h.meta.kind === "chapter");
        const allSelected =
            chapterIds.every((id) => !excludedChapterIds.value.has(id)) &&
            replaceableHits.every((h) => {
                const anchor = h.meta.kind === "chapter" ? (h.meta.replaceHitId ?? h.hitId) : h.hitId;
                return !excludedHitIds.value.has(anchor);
            });

        const nextChapters = new Set(excludedChapterIds.value);
        const nextHits = new Set(excludedHitIds.value);
        if (allSelected) {
            for (const id of chapterIds) nextChapters.add(id);
        } else {
            for (const id of chapterIds) nextChapters.delete(id);
            for (const h of replaceableHits) {
                const anchor = h.meta.kind === "chapter" ? (h.meta.replaceHitId ?? h.hitId) : h.hitId;
                nextHits.delete(anchor);
            }
        }
        excludedChapterIds.value = nextChapters;
        excludedHitIds.value = nextHits;
    };

    const executeBatchReplace = async (): Promise<boolean> => {
        if (disposed || executingReplace.value) return false;
        // 立刻置执行锁再准备计划，防止 replacePlan 为空期间并发重入。
        executingReplace.value = true;
        replaceErrorCode.value = null;
        replaceErrorDetail.value = "";
        blockedDocuments.value = [];
        conflictChapters.value = [];
        undoState.value = {status: "idle", message: "", conflictPaths: []};

        try {
            clearReplaceTimer();
            if (replacePlan.value === null) {
                await prepareReplaceNow();
            }
            const plan = replacePlan.value;
            if (disposed || plan === null) return false;

            const executedQuery = query.value;
            const executedReplacement = replacement.value;
            const requestId = generateRequestId();

            const res = await client.executeReplace({
                planId: plan.planId,
                requestId,
                ...(excludedChapterIds.value.size > 0 ? {excludedChapterIds: [...excludedChapterIds.value]} : {}),
                ...(excludedHitIds.value.size > 0 ? {excludedHitIds: [...excludedHitIds.value]} : {}),
            });
            if (disposed) return false;
            if (!res.ok) {
                replaceErrorCode.value = res.code;
                replaceErrorDetail.value = res.detail;
                blockedDocuments.value = res.blockedDocuments ?? [];
                conflictChapters.value = res.conflictChapters ?? [];
                return false;
            }
            lastReport.value = res.value;
            lastReplaceQuery.value = executedQuery;
            lastReplaceText.value = executedReplacement;
            invalidateReplacePlan();
            excludedChapterIds.value = new Set();
            excludedHitIds.value = new Set();
            // 替换完成后重查最新正文（若替换词非空则继续保留当前视图并刷新结果）。
            await runSearch({keepActive: false});
            return true;
        } finally {
            executingReplace.value = false;
        }
    };

    const replaceSingleHit = async (hit: SearchHit): Promise<boolean> => {
        if (disposed || executingReplace.value || !hit.replaceable || hit.meta.kind !== "chapter" || hit.meta.chapterId === undefined) {
            return false;
        }
        // 立刻置执行锁，并在后端通过显式 onlyHitId 白名单精确只替本处，杜绝预览截断误替。
        executingReplace.value = true;
        replaceErrorCode.value = null;
        replaceErrorDetail.value = "";
        blockedDocuments.value = [];
        conflictChapters.value = [];
        undoState.value = {status: "idle", message: "", conflictPaths: []};

        try {
            clearReplaceTimer();
            if (replacePlan.value === null) {
                await prepareReplaceNow();
            }
            const plan = replacePlan.value;
            if (disposed || plan === null) return false;
            const targetAnchor = hit.meta.replaceHitId ?? hit.hitId;

            const executedQuery = query.value;
            const executedReplacement = replacement.value;
            const res = await client.executeReplace({
                planId: plan.planId,
                requestId: generateRequestId(),
                onlyHitId: targetAnchor,
            });
            if (disposed) return false;
            if (!res.ok) {
                replaceErrorCode.value = res.code;
                replaceErrorDetail.value = res.detail;
                blockedDocuments.value = res.blockedDocuments ?? [];
                conflictChapters.value = res.conflictChapters ?? [];
                return false;
            }
            lastReport.value = res.value;
            lastReplaceQuery.value = executedQuery;
            lastReplaceText.value = executedReplacement;
            invalidateReplacePlan();
            await runSearch({keepActive: false});
            return true;
        } finally {
            executingReplace.value = false;
        }
    };

    const undoLastReplace = async (undoOptions?: {readonly skipConflicts?: boolean}): Promise<RevertOutcome | null> => {
        if (disposed || undoState.value.status === "reverting") return null;
        const groupId = lastReport.value?.historyGroupId;
        if (groupId === null || groupId === undefined) return null;
        undoState.value = {status: "reverting", message: "", conflictPaths: []};
        let outcome: RevertOutcome;
        try {
            outcome = await client.revertReplaceGroup(
                groupId,
                undoOptions?.skipConflicts === true ? {skipConflicts: true} : undefined,
            );
        } catch (err) {
            if (!disposed) {
                undoState.value = {
                    status: "failed",
                    message: err instanceof Error ? err.message : String(err),
                    conflictPaths: [],
                };
            }
            return null;
        }
        if (disposed) return outcome;

        if (outcome.status === "reverted") {
            undoState.value = {status: "reverted", message: "", conflictPaths: []};
            lastReport.value = null;
            await runSearch({keepActive: false});
        } else if (outcome.status === "partial") {
            const skipped = outcome.files
                .filter((f) => f.result !== "reverted")
                .map((f) => f.path);
            undoState.value = {status: "partial", message: "", conflictPaths: skipped};
            lastReport.value = null;
            await runSearch({keepActive: false});
        } else if (outcome.status === "blocked") {
            const conflicts = outcome.files
                .filter((f) => f.result !== "reverted")
                .map((f) => f.path);
            undoState.value = {status: "blocked", message: "", conflictPaths: conflicts};
        } else {
            undoState.value = {
                status: "failed",
                message: outcome.status === "failed" ? outcome.code : outcome.status,
                conflictPaths: [],
            };
        }
        return outcome;
    };

    const dismissReport = (): void => {
        lastReport.value = null;
        undoState.value = {status: "idle", message: "", conflictPaths: []};
    };

    const dispose = (): void => {
        disposed = true;
        clearTimers();
    };

    return {
        open,
        openSeq,
        splitOpen,
        query,
        replacement,
        replaceMode,
        activeDomain,
        quoteMode,
        scopeGroupPath,
        matchCase,
        wholeWord,
        regex,
        strictPunctuation,
        entityCard,
        aliasLinkEnabled,
        excludedAliases,
        aliasCounts,
        loading,
        loadingMore,
        errorCode,
        errorDetail,
        hits,
        visibleHits,
        distribution,
        heatmap,
        providerStatuses,
        nextCursor,
        unsettledDocuments,
        elapsedMs,
        contextsByHitId,
        contextLoadingHitId,
        recentQueries,
        activeHitId,
        activeHit,
        activeHitIndex,
        domainCounts,
        availableVolumes,
        preparingReplace,
        replaceErrorCode,
        replaceErrorDetail,
        blockedDocuments,
        conflictChapters,
        replacePlan,
        excludedChapterIds,
        excludedHitIds,
        activePlanCounts,
        executingReplace,
        lastReport,
        lastReplaceQuery,
        lastReplaceText,
        undoState,
        openOverlay,
        closeOverlay,
        expandToSidePage,
        returnToOverlay,
        setQuery,
        setReplacement,
        setReplaceMode,
        setDomain,
        setQuoteMode,
        setScopeGroupPath,
        toggleFlag,
        toggleAliasTerm,
        clearFilters,
        runSearch,
        loadMore,
        jumpToChapter,
        selectHit,
        stepActiveHit,
        openHitTarget,
        toggleHitExclusion,
        toggleChapterExclusion,
        toggleVolumeExclusion,
        prepareReplaceNow,
        executeBatchReplace,
        replaceSingleHit,
        undoLastReplace,
        dismissReport,
        rememberQuery,
        dispose,
    };
}
