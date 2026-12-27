/**
 * 多域检索聚合调度器（docs/specs/search/search.md 输出 1–3、11）：
 * - 维护已发布的 `search.providers` 贡献（按 `order` 升序、`id` 码元序排列），撤回时立即移出并推进代数作废旧游标；
 * - 执行 `SearchExecutionContext` 人机边界过滤（`audience: "agent"` 时跳过 `visibility: "human-only"` 的域）；
 * - 对每个搜索域施加强制超时隔离（缺省 1,500ms）与异常捕获，慢速或抛错域独立降级为 `timed-out` / `failed`；
 * - 对所有返回命中的 `snippet` 与 `matchRanges` 强制裁剪，并对最终回包执行 `384 KiB` UTF-8 字节预算收敛。
 */

import {createHash} from "node:crypto";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import {
    BEATS_SEARCH_PROVIDER_ID,
    CHAPTERS_SEARCH_PROVIDER_ID,
    compileSearchMatcher,
    encodedSearchBytes,
    ENTITIES_SEARCH_PROVIDER_ID,
    SEARCH_BUDGET_BYTES,
    SEARCH_INLINE_CONTEXT_HITS,
    SEARCH_PAGE_MAX_HITS,
    SEARCH_PROVIDER_TIMEOUT_MS,
    SEARCH_SNIPPET_MAX_CHARS,
} from "../shared/contracts";
import type {
    SearchDistribution,
    SearchExecutionContext,
    SearchHit,
    SearchHitContext,
    SearchProviderDeclaration,
    SearchProviderImplementation,
    SearchProviderInfo,
    SearchProviderResult,
    SearchProviderStatus,
    SearchQueryRequest,
    SearchQueryResponse,
} from "../shared/contracts";
import {clampProviderSnippet} from "../shared/snippets";
import {cursorAfterChapterHit} from "./chapters-index";

export class StaleSearchCursorError extends Error {
    constructor(detail = "Search cursor is stale") {
        super(detail);
        this.name = "StaleSearchCursorError";
    }
}

interface RegisteredProvider {
    readonly handle: ContributionHandle<SearchProviderDeclaration, SearchProviderImplementation>;
    readonly info: SearchProviderInfo;
}

interface ProviderCursorSlice {
    readonly providerId: string;
    readonly domainCursor: string | null;
    /** 自定义搜索域的游标对宿主不透明时，记录从当前 `domainCursor` 批次已消费需跳过的条数。 */
    readonly skip?: number;
    readonly exhausted: boolean;
}

interface AggregateCursorPayload {
    readonly providersGen: number;
    readonly querySig: string;
    readonly slices: ReadonlyArray<ProviderCursorSlice>;
}

function encodeAggregateCursor(payload: AggregateCursorPayload): string {
    return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeAggregateCursor(raw: string): AggregateCursorPayload | null {
    try {
        const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<AggregateCursorPayload>;
        if (
            typeof parsed.providersGen !== "number" ||
            typeof parsed.querySig !== "string" ||
            !Array.isArray(parsed.slices)
        ) {
            return null;
        }
        return parsed as AggregateCursorPayload;
    } catch {
        return null;
    }
}

function querySignatureOf(request: SearchQueryRequest, context: SearchExecutionContext): string {
    return createHash("sha256")
        .update(
            JSON.stringify({
                audience: context.audience,
                consumerId: context.audience === "human" ? (context.consumerId ?? null) : null,
                q: request.query,
                d: request.domains ?? null,
                mc: request.matchCase === true,
                ww: request.wholeWord === true,
                rx: request.regex === true,
                sp: request.strictPunctuation === true,
                qm: request.quoteMode ?? "all",
                sc: request.scope ?? null,
                al: request.aliasTerms ?? null,
                jmp: request.jumpToChapterId ?? null,
            }),
        )
        .digest("hex")
        .slice(0, 16);
}

type IsolatedProviderOutcome =
    | {readonly status: "ok"; readonly result: SearchProviderResult}
    | {readonly status: "timed-out"; readonly detail: string}
    | {readonly status: "failed"; readonly detail: string}
    | {readonly status: "stale-cursor"; readonly detail: string};

async function runProviderIsolated(
    entry: RegisteredProvider,
    request: SearchQueryRequest,
    context: SearchExecutionContext,
    parentSignal: AbortSignal,
    timeoutMs: number,
): Promise<IsolatedProviderOutcome> {
    if (parentSignal.aborted) {
        return {status: "ok", result: {hits: [], totalHits: 0, nextCursor: null}};
    }
    const controller = new AbortController();
    let timedOut = false;
    const onParentAbort = (): void => {
        controller.abort();
    };
    parentSignal.addEventListener("abort", onParentAbort, {once: true});

    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            resolve("timeout");
        }, timeoutMs);
    });

    try {
        const impl = entry.handle.implementation();
        const raced = await Promise.race([
            impl.search(request, context, controller.signal).then((result) => ({kind: "done" as const, result})),
            timeoutPromise.then(() => ({kind: "timeout" as const})),
        ]);
        if (raced.kind === "timeout" || timedOut) {
            return {status: "timed-out", detail: `Provider ${entry.info.id} timed out after ${String(timeoutMs)}ms`};
        }
        return {status: "ok", result: raced.result};
    } catch (error) {
        if (error instanceof StaleSearchCursorError) {
            return {status: "stale-cursor", detail: error.message};
        }
        if (timedOut) {
            return {status: "timed-out", detail: `Provider ${entry.info.id} timed out after ${String(timeoutMs)}ms`};
        }
        return {status: "failed", detail: error instanceof Error ? error.message : String(error)};
    } finally {
        if (timer !== null) clearTimeout(timer);
        parentSignal.removeEventListener("abort", onParentAbort);
    }
}

function sanitizeHit(hit: SearchHit, provider: SearchProviderInfo): SearchHit {
    const clamped = clampProviderSnippet(hit.snippet, hit.matchRanges, SEARCH_SNIPPET_MAX_CHARS);
    const title = hit.title.length <= 240 ? hit.title : `${hit.title.slice(0, 239)}…`;
    const subtitle = hit.subtitle === undefined
        ? undefined
        : hit.subtitle.length <= 240
          ? hit.subtitle
          : `${hit.subtitle.slice(0, 239)}…`;
    return {
        ...hit,
        providerId: provider.id,
        domain: provider.domain,
        title,
        ...(subtitle === undefined ? {} : {subtitle}),
        snippet: clamped.snippet,
        matchRanges: [...clamped.matchRanges],
        replaceable: provider.replaceable ? hit.replaceable : false,
    };
}

export class SearchCoordinator {
    readonly #onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;
    readonly #byHandle = new Map<
        ContributionHandle<SearchProviderDeclaration, SearchProviderImplementation>,
        RegisteredProvider
    >();
    #ordered: ReadonlyArray<RegisteredProvider> = [];
    #providersGeneration = 1;

    constructor(options?: {
        readonly onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;
    }) {
        this.#onDiagnostic = options?.onDiagnostic;
    }

    publish(handle: ContributionHandle<SearchProviderDeclaration, SearchProviderImplementation>): void {
        const decl = handle.declaration;
        const info: SearchProviderInfo = {
            id: handle.id,
            plugin: handle.plugin,
            domain: decl.domain,
            title: decl.title,
            icon: decl.icon,
            order: decl.order,
            replaceable: decl.replaceable === true,
            visibility: decl.visibility ?? "all",
        };
        this.#byHandle.set(handle, {handle, info});
        this.#rebuildOrder();
    }

    revoke(handle: ContributionHandle<SearchProviderDeclaration, SearchProviderImplementation>): void {
        if (this.#byHandle.delete(handle)) {
            this.#rebuildOrder();
        }
    }

    #rebuildOrder(): void {
        this.#ordered = [...this.#byHandle.values()].sort(
            (a, b) => a.info.order - b.info.order || (a.info.id < b.info.id ? -1 : a.info.id > b.info.id ? 1 : 0),
        );
        this.#providersGeneration += 1;
    }

    listProviders(context: SearchExecutionContext = {audience: "human"}): ReadonlyArray<SearchProviderInfo> {
        return this.#ordered
            .filter((item) => !(context.audience === "agent" && item.info.visibility === "human-only"))
            .map((item) => item.info);
    }

    async query(
        request: SearchQueryRequest,
        context: SearchExecutionContext,
        signal: AbortSignal,
    ): Promise<
        | {readonly ok: true; readonly value: SearchQueryResponse}
        | {readonly ok: false; readonly code: "empty-query" | "invalid-regex" | "stale-cursor"; readonly detail: string}
    > {
        const precheck = compileSearchMatcher({
            query: request.query,
            matchCase: request.matchCase,
            wholeWord: request.wholeWord,
            regex: request.regex,
            strictPunctuation: request.strictPunctuation,
            aliasTerms: request.aliasTerms,
        });
        if (!precheck.ok) return precheck;

        const querySig = querySignatureOf(request, context);
        let decodedCursor: AggregateCursorPayload | null = null;
        if (request.cursor !== undefined) {
            decodedCursor = decodeAggregateCursor(request.cursor);
            if (
                decodedCursor === null ||
                decodedCursor.providersGen !== this.#providersGeneration ||
                decodedCursor.querySig !== querySig
            ) {
                return {ok: false, code: "stale-cursor", detail: "Aggregate search cursor is stale or invalid"};
            }
        }

        const requestedDomains = request.domains === undefined ? null : new Set(request.domains);
        const activeProviders: RegisteredProvider[] = [];
        const skippedStatuses: SearchProviderStatus[] = [];

        for (const item of this.#ordered) {
            if (context.audience === "agent" && item.info.visibility === "human-only") {
                if (requestedDomains !== null && requestedDomains.has(item.info.domain)) {
                    skippedStatuses.push({
                        providerId: item.info.id,
                        domain: item.info.domain,
                        status: "skipped",
                        totalHits: 0,
                        hasMore: false,
                        detail: "human-only",
                    });
                }
                continue;
            }
            if (requestedDomains !== null && !requestedDomains.has(item.info.domain)) {
                continue;
            }
            activeProviders.push(item);
        }

        const sliceByProvider = new Map<string, ProviderCursorSlice>();
        if (decodedCursor !== null) {
            for (const slice of decodedCursor.slices) {
                sliceByProvider.set(slice.providerId, slice);
            }
        }

        const pageLimit = Math.min(SEARCH_PAGE_MAX_HITS, Math.max(1, request.limit ?? SEARCH_PAGE_MAX_HITS));
        const timeoutMs = request.providerTimeoutMs ?? SEARCH_PROVIDER_TIMEOUT_MS;

        // 并发扇出到所有活动搜索域（每个域独立超时与错误隔离）。
        const outcomes = await Promise.all(
            activeProviders.map(async (provider) => {
                const prevSlice = sliceByProvider.get(provider.info.id);
                if (prevSlice?.exhausted === true) {
                    return {
                        provider,
                        exhaustedBefore: true,
                        prevDomainCursor: prevSlice.domainCursor,
                        prevSkip: 0,
                        outcome: {
                            status: "ok" as const,
                            result: {hits: [], totalHits: 0, nextCursor: null},
                        },
                    };
                }
                const prevDomainCursor = prevSlice?.domainCursor ?? null;
                const prevSkip = Math.max(0, prevSlice?.skip ?? 0);
                const fetchLimit = Math.min(SEARCH_PAGE_MAX_HITS, Math.max(pageLimit, prevSkip + pageLimit));
                const domainRequest: SearchQueryRequest = {
                    ...request,
                    cursor: prevDomainCursor ?? undefined,
                    limit: fetchLimit,
                };
                const outcome = await runProviderIsolated(provider, domainRequest, context, signal, timeoutMs);
                return {provider, exhaustedBefore: false, prevDomainCursor, prevSkip, outcome};
            }),
        );

        for (const entry of outcomes) {
            if (entry.outcome.status === "stale-cursor") {
                return {ok: false, code: "stale-cursor", detail: entry.outcome.detail};
            }
        }

        const providerHitsList: Array<{
            readonly provider: RegisteredProvider;
            readonly prevDomainCursor: string | null;
            readonly prevSkip: number;
            readonly hits: ReadonlyArray<SearchHit>;
            readonly rawNextCursor: string | null;
            readonly statusIndex: number;
        }> = [];
        const inlineContextById = new Map<string, SearchHitContext>();
        const baseProviderStatuses: SearchProviderStatus[] = [...skippedStatuses];
        const unsettledSet = new Set<string>();
        let distribution: SearchDistribution | null = null;

        for (const {provider, exhaustedBefore, prevDomainCursor, prevSkip, outcome} of outcomes) {
            if (outcome.status === "timed-out" || outcome.status === "failed") {
                this.#onDiagnostic?.(
                    `search.provider.${outcome.status}`,
                    `Search provider ${provider.info.id} ${outcome.status}`,
                    {providerId: provider.info.id, domain: provider.info.domain, detail: outcome.detail},
                );
                baseProviderStatuses.push({
                    providerId: provider.info.id,
                    domain: provider.info.domain,
                    status: outcome.status,
                    totalHits: 0,
                    hasMore: false,
                    detail: outcome.detail,
                });
                continue;
            }
            if (outcome.status !== "ok") continue;

            const res = outcome.result;
            if (res.distribution !== undefined && res.distribution !== null && distribution === null) {
                distribution = res.distribution;
            }
            for (const doc of res.unsettledDocuments ?? []) {
                unsettledSet.add(doc);
            }
            for (const ctx of res.inlineContexts ?? []) {
                if (!inlineContextById.has(ctx.hitId)) inlineContextById.set(ctx.hitId, ctx);
            }

            const sanitizedAll = res.hits.map((hit) => sanitizeHit(hit, provider.info));
            const sanitized = prevSkip > 0 ? sanitizedAll.slice(prevSkip) : sanitizedAll;
            const rawNext = res.nextCursor ?? null;
            const totalHits = res.totalHits ?? (
                res.distribution !== undefined && res.distribution !== null
                    ? res.distribution.totalBinderHits + res.distribution.unarrangedHits
                    : sanitizedAll.length
            );
            const statusIndex = baseProviderStatuses.length;
            baseProviderStatuses.push({
                providerId: provider.info.id,
                domain: provider.info.domain,
                status: "ok",
                totalHits: exhaustedBefore ? 0 : totalHits,
                hasMore: rawNext !== null,
            });
            providerHitsList.push({
                provider,
                prevDomainCursor,
                prevSkip,
                hits: sanitized,
                rawNextCursor: rawNext,
                statusIndex,
            });
        }

        // 按搜索域优先级排列组装当页至多 maxHitsCount 条命中，并为未完全消费的域保留精确续查游标。
        const buildPage = (maxHitsCount: number, withInlineContexts: boolean): SearchQueryResponse => {
            const selectedHits: SearchHit[] = [];
            const nextSlices: ProviderCursorSlice[] = [];
            const providerStatuses = baseProviderStatuses.map((item) => ({...item}));
            let anyHasMore = false;

            for (const group of providerHitsList) {
                const remaining = Math.max(0, maxHitsCount - selectedHits.length);
                let slice: ProviderCursorSlice;

                if (group.hits.length <= remaining) {
                    selectedHits.push(...group.hits);
                    const exhausted = group.rawNextCursor === null;
                    slice = {
                        providerId: group.provider.info.id,
                        domainCursor: group.rawNextCursor,
                        exhausted,
                    };
                } else if (remaining === 0) {
                    // 前序搜索域已占满当页配额，本域尚未消费，原样保留起点游标与已跳过偏移留待下一页拉取。
                    slice = {
                        providerId: group.provider.info.id,
                        domainCursor: group.prevDomainCursor,
                        ...(group.prevSkip > 0 ? {skip: group.prevSkip} : {}),
                        exhausted: false,
                    };
                } else {
                    const taken = group.hits.slice(0, remaining);
                    selectedHits.push(...taken);
                    const providerId = group.provider.info.id;
                    if (providerId === CHAPTERS_SEARCH_PROVIDER_ID) {
                        const adjusted = cursorAfterChapterHit(taken[taken.length - 1]!, group.rawNextCursor);
                        slice = {
                            providerId,
                            domainCursor: adjusted,
                            exhausted: false,
                        };
                    } else if (providerId === ENTITIES_SEARCH_PROVIDER_ID || providerId === BEATS_SEARCH_PROVIDER_ID) {
                        const baseOffset = group.prevDomainCursor === null
                            ? 0
                            : Math.max(0, Number.parseInt(group.prevDomainCursor, 10) || 0);
                        slice = {
                            providerId,
                            domainCursor: String(baseOffset + group.prevSkip + taken.length),
                            exhausted: false,
                        };
                    } else {
                        // 第三方自定义搜索域的游标编码对宿主不透明：保持当前批次起点游标并累加批内已消费条数。
                        slice = {
                            providerId,
                            domainCursor: group.prevDomainCursor,
                            skip: group.prevSkip + taken.length,
                            exhausted: false,
                        };
                    }
                }

                if (!slice.exhausted) {
                    anyHasMore = true;
                }
                nextSlices.push(slice);
                providerStatuses[group.statusIndex] = {
                    ...providerStatuses[group.statusIndex]!,
                    hasMore: !slice.exhausted,
                };
            }

            const inlineContexts: SearchHitContext[] = [];
            if (withInlineContexts) {
                for (const hit of selectedHits) {
                    if (inlineContexts.length >= SEARCH_INLINE_CONTEXT_HITS) break;
                    const ctx = inlineContextById.get(hit.hitId);
                    if (ctx !== undefined) inlineContexts.push(ctx);
                }
            }

            const nextCursor = anyHasMore
                ? encodeAggregateCursor({
                      providersGen: this.#providersGeneration,
                      querySig,
                      slices: nextSlices,
                  })
                : null;

            return {
                hits: selectedHits,
                inlineContexts,
                distribution,
                providerStatuses,
                nextCursor,
                unsettledDocuments: [...unsettledSet],
            };
        };

        let response = buildPage(pageLimit, true);
        if (encodedSearchBytes(response) <= SEARCH_BUDGET_BYTES) {
            return {ok: true, value: response};
        }

        // 第 1 步收敛：移除内联预取语境（界面可按需调 readContext 单条拉取）。
        response = buildPage(pageLimit, false);
        if (encodedSearchBytes(response) <= SEARCH_BUDGET_BYTES) {
            return {ok: true, value: response};
        }

        // 第 2 步收敛：二分缩减当页返回的 hits 条数（保底至少返回 1 条并推进 cursor，绝不停滞）。
        let low = 1;
        let high = Math.max(1, response.hits.length - 1);
        let best = buildPage(1, false);
        while (low <= high) {
            const mid = (low + high) >> 1;
            const candidate = buildPage(mid, false);
            if (encodedSearchBytes(candidate) <= SEARCH_BUDGET_BYTES) {
                best = candidate;
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }
        response = best;

        // 极端兜底：若 1 条加超巨型 distribution 仍超预算，收缩单条片段。
        if (encodedSearchBytes(response) > SEARCH_BUDGET_BYTES && response.hits.length > 0) {
            const first = response.hits[0]!;
            const tiny = clampProviderSnippet(first.snippet, first.matchRanges, 80);
            response = {
                ...response,
                hits: [{...first, snippet: tiny.snippet, matchRanges: [...tiny.matchRanges]}],
            };
        }

        return {ok: true, value: response};
    }

    async readContexts(
        hitIds: ReadonlyArray<string>,
        context: SearchExecutionContext,
        signal: AbortSignal,
    ): Promise<ReadonlyArray<SearchHitContext>> {
        const out: SearchHitContext[] = [];
        for (const item of this.#ordered) {
            if (context.audience === "agent" && item.info.visibility === "human-only") continue;
            const impl = item.handle.implementation();
            if (impl.readContext === undefined) continue;
            try {
                const contexts = await impl.readContext(hitIds, context, signal);
                for (const ctx of contexts) {
                    out.push(ctx);
                }
                // 控制出站尺寸不超过 384 KiB。
                while (out.length > 1 && encodedSearchBytes({contexts: out}) > SEARCH_BUDGET_BYTES) {
                    out.pop();
                }
            } catch (error) {
                this.#onDiagnostic?.("search.provider.context-failed", `Provider ${item.info.id} failed in readContext`, {
                    providerId: item.info.id,
                    detail: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return out;
    }
}
