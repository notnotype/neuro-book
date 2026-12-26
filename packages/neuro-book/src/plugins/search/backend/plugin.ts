/**
 * `nbook.search` 的项目入口（docs/specs/search/search.md）：
 * - 拥有贡献点 `search.providers`，并向其贡献内置第一搜索域 `nbook.search.chapters`（`writing.chapters`）；
 * - 订阅 `projectFilesContract.events.changes` 维护正文卷章增量内存索引；
 * - 提供远程服务 `nbook.search/project`（严格 `callers: ["browser"]`）与项目内聚合服务 `searchProjectServiceKey`；
 * - 在浏览器客户端连接释放时自动清空该客户端的脏稿覆盖槽与替换计划缓存。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {canonProjectKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonProject} from "nbook/plugins/canon/shared/contracts";
import {projectFilesContract, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {historyInspectionKey} from "nbook/plugins/history/shared/contracts";
import type {HistoryInspection} from "nbook/plugins/history/shared/contracts";
import {dialectTable, MARKDOWN_DIALECTS_POINT} from "nbook/plugins/markdown/shared/contracts";
import type {DialectDeclaration} from "nbook/plugins/markdown/shared/contracts";
import {currentProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {
    CHAPTERS_SEARCH_PROVIDER_ID,
    encodedSearchBytes,
    SEARCH_BUDGET_BYTES,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_PROVIDERS_POINT,
    searchProjectContract,
    searchProjectServiceKey,
    searchProvidersPoint,
} from "../shared/contracts";
import type {
    SearchProviderDeclaration,
    SearchProviderImplementation,
    WrittenSearchProviderDeclaration,
} from "../shared/contracts";
import {ProjectChaptersSearchIndex} from "./chapters-index";
import {SearchCoordinator, StaleSearchCursorError} from "./coordinator";
import {ProjectReplaceEngine} from "./replace-engine";

const CHAPTERS_DECLARATION: WrittenSearchProviderDeclaration = {
    domain: SEARCH_DOMAIN_CHAPTERS,
    icon: "i-lucide-book-open-text",
    order: 10,
    replaceable: true,
    visibility: "all",
};

interface ActiveConsumerTag {
    readonly consumerId: string;
}

export const searchProjectPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [searchProvidersPoint],
    entries: [defineEntry({
        id: "project",
        location: "project",
        activationEvents: ["onStartup"],
        dependencies: [
            {key: diagnosticsKey},
            {key: currentProjectKey},
            {key: workspaceFilesKey},
            {key: canonProjectKey, required: false},
            {key: historyInspectionKey, required: false},
        ],
        receives: [SEARCH_PROVIDERS_POINT],
        provides: [searchProjectServiceKey],
        remoteProvides: [searchProjectContract],
        contributions: [
            {capability: SEARCH_PROVIDERS_POINT, id: CHAPTERS_SEARCH_PROVIDER_ID, declaration: CHAPTERS_DECLARATION},
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const project = context.services.require(currentProjectKey);
            const files = context.services.require(workspaceFilesKey);

            const [canonResolved, historyResolved] = await Promise.all([
                context.services.resolve(canonProjectKey),
                context.services.resolve(historyInspectionKey),
            ]);
            let canon: CanonProject | null = canonResolved.status === "resolved" ? canonResolved.instance : null;
            let history: HistoryInspection | null = historyResolved.status === "resolved" ? historyResolved.instance : null;
            if (canon === null) {
                void context.services.resolve(canonProjectKey, {signal: context.signal}).then((res) => {
                    if (res.status === "resolved" && !context.signal.aborted) canon = res.instance;
                });
            }
            if (history === null) {
                void context.services.resolve(historyInspectionKey, {signal: context.signal}).then((res) => {
                    if (res.status === "resolved" && !context.signal.aborted) history = res.instance;
                });
            }

            const recordWarn = (event: string, message: string, data?: Record<string, unknown>): void => {
                diagnostics.record({
                    level: "warn",
                    event,
                    message,
                    ...(data === undefined ? {} : {data}),
                    source: {plugin: descriptor.id},
                });
            };

            const currentDialects = () => dialectTable(context.declarations.list<DialectDeclaration>(MARKDOWN_DIALECTS_POINT));

            const chaptersIndex = new ProjectChaptersSearchIndex({
                projectRoot: project.root,
                files,
                dialects: currentDialects,
                onDiagnostic: recordWarn,
            });

            // 订阅项目文件变更流以增量失效章节散文缓存（订阅失败或未装远程节点时回退为无推送，不阻断启动）。
            try {
                const sub = await context.remote.use(projectFilesContract).events.changes.subscribe(
                    {},
                    (message) => chaptersIndex.onFilesMessage(message),
                );
                if (sub.ok) {
                    context.scope.register({
                        kind: "search-files-watch",
                        label: `${descriptor.id} files watch`,
                        value: sub.value,
                        release: (handle) => handle.release(),
                    });
                }
            } catch {
                // 单进程局部测试环境可能未接入完整文件事件总线。
            }

            const coordinator = new SearchCoordinator({onDiagnostic: recordWarn});
            const replaceEngine = new ProjectReplaceEngine({
                index: chaptersIndex,
                files,
                canon: () => canon,
                history: () => history,
                dialects: currentDialects,
                onDiagnostic: recordWarn,
            });

            const chaptersProvider: SearchProviderImplementation = {
                search: async (request, execContext, signal) => {
                    const consumerId = execContext.audience === "human" ? (execContext.consumerId ?? null) : null;
                    const outcome = await chaptersIndex.search(request, consumerId, signal);
                    if (!outcome.ok) {
                        if (outcome.code === "stale-cursor") {
                            throw new StaleSearchCursorError(outcome.detail);
                        }
                        return {hits: [], totalHits: 0, nextCursor: null};
                    }
                    return {
                        hits: outcome.hits,
                        totalHits: outcome.distribution.totalBinderHits + outcome.distribution.unarrangedHits,
                        inlineContexts: outcome.inlineContexts,
                        distribution: outcome.distribution,
                        nextCursor: outcome.nextCursor,
                        unsettledDocuments: outcome.unsettledDocuments,
                    };
                },
                readContext: async (hitIds, execContext) => {
                    const consumerId = execContext.audience === "human" ? (execContext.consumerId ?? null) : null;
                    return chaptersIndex.readContexts(hitIds, consumerId);
                },
            };

            const receiver: ContributionReceiver<SearchProviderDeclaration, SearchProviderImplementation> = {
                published: (handle) => coordinator.publish(handle),
                revoke: (handle) => coordinator.revoke(handle),
            };

            const consumerTags = new WeakMap<object, ActiveConsumerTag>();
            const remote = provideRemote(
                searchProjectContract,
                (consumer) => {
                    const consumerId = consumer.instanceId;
                    const implementation: RemoteImplementation<typeof searchProjectContract> = {
                        methods: {
                            providers: (_input, call) =>
                                call.ok({providers: [...coordinator.listProviders({audience: "human"})]}),
                            syncDirty: (input, call) => {
                                if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                                    return call.fail("payload-too-large", {detail: "syncDirty payload exceeds 384 KiB budget"});
                                }
                                const synced = chaptersIndex.syncClientDirty(consumerId, input);
                                if (!synced.ok) return call.fail("payload-too-large", {detail: synced.detail});
                                return call.ok({dirtyGeneration: synced.dirtyGeneration});
                            },
                            query: async (input, call) => {
                                if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                                    return call.fail("payload-too-large", {detail: "Search query request exceeds 384 KiB budget"});
                                }
                                const result = await coordinator.query(input, {audience: "human", consumerId}, call.signal);
                                if (!result.ok) {
                                    switch (result.code) {
                                        case "empty-query":
                                            return call.fail("empty-query", {detail: result.detail});
                                        case "invalid-regex":
                                            return call.fail("invalid-regex", {detail: result.detail});
                                        case "stale-cursor":
                                            return call.fail("stale-cursor", {detail: result.detail});
                                    }
                                }
                                return call.ok(result.value);
                            },
                            readContext: async (input, call) => {
                                if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                                    return call.fail("payload-too-large", {detail: "readContext request exceeds 384 KiB budget"});
                                }
                                const contexts = await coordinator.readContexts(
                                    input.hitIds,
                                    {audience: "human", consumerId},
                                    call.signal,
                                );
                                return call.ok({contexts: [...contexts]});
                            },
                            prepareReplace: async (input, call) => {
                                if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                                    return call.fail("payload-too-large", {detail: "prepareReplace input exceeds 384 KiB budget"});
                                }
                                const prepared = await replaceEngine.prepareReplace(consumerId, input, call.signal);
                                if (!prepared.ok) {
                                    switch (prepared.code) {
                                        case "empty-query":
                                            return call.fail("empty-query", {detail: prepared.detail});
                                        case "invalid-regex":
                                            return call.fail("invalid-regex", {detail: prepared.detail});
                                        case "empty-selection":
                                            return call.fail("empty-selection", {detail: prepared.detail});
                                        case "output-too-large":
                                            return call.fail("output-too-large", {detail: prepared.detail});
                                        case "too-many-edits":
                                            return call.fail("too-many-edits", {detail: prepared.detail});
                                        case "documents-blocked":
                                            return call.fail("documents-blocked", {
                                                detail: prepared.detail,
                                                blockedDocuments: [...(prepared.blockedDocuments ?? [])],
                                            });
                                        case "cancelled":
                                            // `call.signal` 已由路由层标为 cancelled，不会向客户端下发业务错误。
                                            return call.fail("empty-selection", {detail: prepared.detail});
                                    }
                                }
                                return call.ok(prepared.value);
                            },
                            executeReplace: async (input, call) => {
                                if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                                    return call.fail("payload-too-large", {detail: "executeReplace input exceeds 384 KiB budget"});
                                }
                                const executed = await replaceEngine.executeReplace(consumerId, input);
                                if (!executed.ok) {
                                    switch (executed.code) {
                                        case "preflight-conflict":
                                            return call.fail("preflight-conflict", {
                                                detail: executed.detail,
                                                chapters: [...(executed.chapters ?? [])],
                                                ...(executed.totalConflicts === undefined ? {} : {totalConflicts: executed.totalConflicts}),
                                                ...(executed.truncated === undefined ? {} : {truncated: executed.truncated}),
                                            });
                                        case "plan-not-found":
                                            return call.fail("plan-not-found", {detail: executed.detail});
                                        case "empty-selection":
                                            return call.fail("empty-selection", {detail: executed.detail});
                                        case "output-too-large":
                                            return call.fail("output-too-large", {detail: executed.detail});
                                        case "history-unavailable":
                                            return call.fail("history-unavailable", {detail: executed.detail});
                                    }
                                }
                                return call.ok(executed.value);
                            },
                            replaceOutcome: (input, call) => {
                                const report = replaceEngine.replaceOutcome(consumerId, input.requestId);
                                return call.ok({found: report !== null, report});
                            },
                        },
                    };
                    consumerTags.set(implementation, {consumerId});
                    return implementation;
                },
                {
                    release: (implementation) => {
                        const tag = consumerTags.get(implementation);
                        if (tag === undefined) return;
                        chaptersIndex.releaseClient(tag.consumerId);
                        replaceEngine.releaseClient(tag.consumerId);
                    },
                },
            );

            return {
                receivers: {[SEARCH_PROVIDERS_POINT]: receiver},
                contributions: {[SEARCH_PROVIDERS_POINT]: {[CHAPTERS_SEARCH_PROVIDER_ID]: chaptersProvider}},
                services: [
                    provideService(searchProjectServiceKey, {
                        providers: (execContext) => coordinator.listProviders(execContext),
                        query: (request, execContext, signal) =>
                            coordinator.query(request, execContext, signal ?? new AbortController().signal),
                    }),
                ],
                remote: [remote],
            };
        },
    })],
};
