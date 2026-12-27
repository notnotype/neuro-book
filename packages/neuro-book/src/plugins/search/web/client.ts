/**
 * 浏览器侧的 `SearchClient` 实现（docs/specs/search/search.md 输出 4、10、16、18、19）：
 * - 查询前读取 `DocumentCoordinator.snapshots()`，将本窗口打开且处于 `dirty` 或未结算状态的 `project://` 文档增量同步到项目端；
 * - 对 `SearchOpenTarget` 执行闭合只读校验，正文命中调用 `nbook.editor.open` 传入结构化 `reveal: EditorHitReveal`；
 * - `executeReplace` 前对涉及的全部章节地址执行三遍 `save → begin → affected` 收敛结算并持有保存租约，在 `finally` 中释放租约；
 * - `revertReplaceGroup` 直接衔接 `historyRevertKey.revert({groups: [historyGroupId]}, options)`。
 */

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {shallowRef} from "vue";
import type {ShallowRef} from "vue";
import {Value} from "typebox/value";

import {BINDER_DIR, OPEN_ENTRY_COMMAND} from "nbook/plugins/canon/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {OPEN_PAGE_COMMAND, settleDocumentsForBatch} from "nbook/plugins/editor/shared/contracts";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {encodedTextBytes, isBuiltinMountedScheme, parseFileAddress, TEXT_BUDGET_BYTES} from "nbook/plugins/files/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {HistoryRevert, RevertCallOptions, RevertOutcome} from "nbook/plugins/history/shared/contracts";
import {OPEN_CAUSAL_NET_COMMAND, OPEN_LEDGER_COMMAND} from "nbook/plugins/plot/shared/contracts";

import {
    encodedSearchBytes,
    SEARCH_BUDGET_BYTES,
    SearchOpenTargetSchema,
    searchProjectContract,
} from "../shared/contracts";
import type {
    DirtySnapshotItem,
    ExecuteReplaceInput,
    PrepareReplaceInput,
    PrepareReplaceOutput,
    ReplaceExecutionReport,
    SearchClient,
    SearchHit,
    SearchHitContext,
    SearchOpenTarget,
    SearchProviderInfo,
    SearchQueryRequest,
    SearchQueryResponse,
    SearchResult,
    SearchSessionSnapshot,
} from "../shared/contracts";

const PROJECT_PREFIX = "project://";
const BINDER_ADDRESS_PREFIX = `project://${BINDER_DIR}`;
const EDITOR_OPEN_COMMAND = "nbook.editor.open";
const PLOT_REVEAL_IN_ARRANGE_COMMAND = "nbook.plot.reveal-in-arrange";

interface SyncedOverlayRecord {
    readonly revision: number;
    readonly state: DirtySnapshotItem["state"];
    readonly baselineHash: string | null;
}

export interface SearchClientOptions {
    readonly remote: RemoteClient<typeof searchProjectContract>;
    readonly bound: boolean;
    readonly documents: DocumentCoordinator | null;
    readonly files: FilesService | null;
    readonly commands: CommandService | null;
    readonly historyRevert: HistoryRevert | null;
}

export interface CreatedSearchClient {
    readonly client: SearchClient;
    readonly hasSession: ShallowRef<boolean>;
    openSession(options: {readonly query?: string; readonly replace?: boolean; readonly domain?: string}): void;
}

function normalizeErrorCode(code: string): string {
    return code === "payload-too-large" ? "too-large" : code;
}

export function createBrowserSearchClient(options: SearchClientOptions): CreatedSearchClient {
    const {remote, bound, documents, files, commands, historyRevert} = options;
    const syncedOverlays = new Map<string, SyncedOverlayRecord>();
    const preparedTargetsByPlan = new Map<
        string,
        | {readonly kind: "exact"; readonly chapters: ReadonlyArray<{readonly chapterId: string; readonly address: string}>}
        | {readonly kind: "binder-prefix"}
    >();
    const unrecordedPathsByGroup = new Map<string, ReadonlyArray<string>>();
    const hasSession = shallowRef(false);

    const rememberReportUnrecorded = (report: ReplaceExecutionReport | null): void => {
        if (report === null || report.historyGroupId === null) return;
        const unrecorded = report.chapters
            .filter((ch) => ch.status === "written" && !ch.ledgerRecorded)
            .map((ch) => ch.path);
        if (unrecorded.length === 0 && report.revertibility !== "partial") return;
        if (unrecordedPathsByGroup.size >= 128) {
            const oldest = unrecordedPathsByGroup.keys().next().value;
            if (oldest !== undefined) unrecordedPathsByGroup.delete(oldest);
        }
        unrecordedPathsByGroup.set(report.historyGroupId, unrecorded);
    };

    let sessionState: SearchSessionSnapshot = {
        open: false,
        replaceMode: false,
        query: "",
        activeDomain: null,
        hits: [],
        activeIndex: -1,
        lastHistoryGroupId: null,
    };

    const updateSession = (patch: Partial<SearchSessionSnapshot>): void => {
        sessionState = {...sessionState, ...patch};
        hasSession.value = sessionState.hits.length > 0;
    };

    /** 将本窗口打开的 `project://` 脏文档与上次已同步状态做增量比对并分批同步至项目端。 */
    const syncDirtySnapshots = async (): Promise<SearchResult<null>> => {
        if (documents?.snapshots === undefined) return {ok: true, value: null};
        const currentSnapshots = documents.snapshots();
        const activeOverlayAddresses = new Set<string>();
        const upserts: DirtySnapshotItem[] = [];

        for (const snap of currentSnapshots) {
            if (!snap.address.startsWith(PROJECT_PREFIX)) continue;
            if (snap.state === "clean" || snap.state === "saving") continue;
            activeOverlayAddresses.add(snap.address);

            const prev = syncedOverlays.get(snap.address);
            if (
                prev !== undefined &&
                prev.revision === snap.revision &&
                prev.state === snap.state &&
                prev.baselineHash === snap.baselineHash
            ) {
                continue;
            }

            if (snap.state === "dirty" && encodedTextBytes(snap.text) > TEXT_BUDGET_BYTES) {
                return {
                    ok: false,
                    code: "too-large",
                    detail: `Unsaved buffer ${snap.address} exceeds TEXT_BUDGET_BYTES`,
                };
            }

            upserts.push({
                address: snap.address,
                revision: snap.revision,
                baselineHash: snap.baselineHash,
                ...(snap.state === "dirty" ? {text: snap.text} : {}),
                state: snap.state,
            });
        }

        const removals: string[] = [];
        for (const prevAddress of syncedOverlays.keys()) {
            if (!activeOverlayAddresses.has(prevAddress)) {
                removals.push(prevAddress);
            }
        }

        if (upserts.length === 0 && removals.length === 0) {
            return {ok: true, value: null};
        }

        // 按 384 KiB 帧预算分批发送，避免同时打开多章长文脏稿时单条 syncDirty 超预算。
        let pendingRemovals = removals;
        let batch: DirtySnapshotItem[] = [];

        const flushBatch = async (items: ReadonlyArray<DirtySnapshotItem>, rems: ReadonlyArray<string>): Promise<SearchResult<null>> => {
            const payload = {upserts: [...items], removals: [...rems]};
            if (encodedSearchBytes(payload) > SEARCH_BUDGET_BYTES) {
                return {ok: false, code: "too-large", detail: "Dirty buffer sync batch exceeds 384 KiB budget"};
            }
            const res = await remote.syncDirty(payload);
            if (!res.ok) {
                // 若连接曾重连导致项目端状态已清空，保留待同步状态供下次重试。
                return {ok: false, code: normalizeErrorCode(res.code), detail: String((res.detail as {detail?: string} | undefined)?.detail ?? res.code)};
            }
            for (const addr of rems) syncedOverlays.delete(addr);
            for (const item of items) {
                syncedOverlays.set(item.address, {
                    revision: item.revision,
                    state: item.state,
                    baselineHash: item.baselineHash,
                });
            }
            return {ok: true, value: null};
        };

        for (const item of upserts) {
            const candidate = {upserts: [...batch, item], removals: pendingRemovals};
            if (batch.length > 0 && encodedSearchBytes(candidate) > SEARCH_BUDGET_BYTES) {
                const flushed = await flushBatch(batch, pendingRemovals);
                if (!flushed.ok) return flushed;
                batch = [item];
                pendingRemovals = [];
            } else {
                batch.push(item);
            }
        }

        if (batch.length > 0 || pendingRemovals.length > 0) {
            const flushed = await flushBatch(batch, pendingRemovals);
            if (!flushed.ok) return flushed;
        }

        return {ok: true, value: null};
    };

    const isAllowedDocumentAddress = async (address: string): Promise<boolean> => {
        const parsed = parseFileAddress(address);
        if (!parsed.ok) return false;
        if (parsed.address.kind === "local") {
            return parsed.address.resource.scheme === "project" || parsed.address.resource.scheme === "user";
        }
        const scheme = parsed.address.scheme;
        if (isBuiltinMountedScheme(scheme)) return true;
        if (files === null) return false;
        const listed = await files.schemes();
        return listed.ok && listed.value.some((info) => info.name === scheme);
    };

    const openTarget = async (target: SearchOpenTarget): Promise<SearchResult<null>> => {
        if (!Value.Check(SearchOpenTargetSchema, target)) {
            return {ok: false, code: "invalid-target", detail: "Malformed search open target"};
        }
        if (commands === null) {
            return {ok: false, code: "unavailable", detail: "Command service is unavailable"};
        }

        switch (target.kind) {
            case "document": {
                if (!(await isAllowedDocumentAddress(target.address))) {
                    return {ok: false, code: "invalid-target", detail: `Unsupported document address: ${target.address}`};
                }
                const res = await commands.execute(EDITOR_OPEN_COMMAND, {
                    address: target.address,
                    mode: "permanent",
                    ...(target.reveal === undefined
                        ? {}
                        : {
                              revealHit: {
                                  rawStart: target.reveal.rawStart,
                                  rawEnd: target.reveal.rawEnd,
                                  ...(target.reveal.matchedText === undefined ? {} : {matchedText: target.reveal.matchedText}),
                                  ...(target.reveal.matchCase === undefined ? {} : {matchCase: target.reveal.matchCase}),
                              },
                          }),
                });
                return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
            }
            case "page": {
                const res = await commands.execute(OPEN_PAGE_COMMAND, {
                    id: target.pageId,
                    ...(target.arg === undefined ? {} : {arg: target.arg}),
                });
                return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
            }
            case "canon-entry": {
                const res = await commands.execute(OPEN_ENTRY_COMMAND, {id: target.entryId});
                return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
            }
            case "plot-beat": {
                if (target.foreshadowId !== undefined) {
                    const res = await commands.execute(OPEN_LEDGER_COMMAND, {});
                    return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
                }
                if (target.chapterId !== undefined && commands.get(PLOT_REVEAL_IN_ARRANGE_COMMAND).ok) {
                    const res = await commands.execute(PLOT_REVEAL_IN_ARRANGE_COMMAND, {chapter: target.chapterId});
                    return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
                }
                const res = await commands.execute(OPEN_CAUSAL_NET_COMMAND, {});
                return res.ok ? {ok: true, value: null} : {ok: false, code: res.code, detail: String(res.reason)};
            }
        }
    };

    const client: SearchClient = {
        providers: async (): Promise<SearchResult<ReadonlyArray<SearchProviderInfo>>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            const res = await remote.providers({});
            if (!res.ok) return {ok: false, code: normalizeErrorCode(res.code), detail: res.code};
            return {ok: true, value: res.value.providers};
        },

        query: async (request: SearchQueryRequest): Promise<SearchResult<SearchQueryResponse>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            if (encodedSearchBytes(request) > SEARCH_BUDGET_BYTES) {
                return {ok: false, code: "too-large", detail: "Search query request exceeds 384 KiB budget"};
            }
            const synced = await syncDirtySnapshots();
            if (!synced.ok) return synced;

            const res = await remote.query(request);
            if (!res.ok) {
                const detail = (res.detail as {detail?: string} | undefined)?.detail ?? res.code;
                return {ok: false, code: normalizeErrorCode(res.code), detail};
            }
            updateSession({
                query: request.query,
                hits: res.value.hits,
                activeIndex: res.value.hits.length > 0 ? 0 : -1,
            });
            return {ok: true, value: res.value};
        },

        readContext: async (hitIds: ReadonlyArray<string>): Promise<SearchResult<ReadonlyArray<SearchHitContext>>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            const payload = {hitIds: [...hitIds]};
            if (encodedSearchBytes(payload) > SEARCH_BUDGET_BYTES) {
                return {ok: false, code: "too-large", detail: "readContext request exceeds 384 KiB budget"};
            }
            const res = await remote.readContext(payload);
            if (!res.ok) {
                const detail = (res.detail as {detail?: string} | undefined)?.detail ?? res.code;
                return {ok: false, code: normalizeErrorCode(res.code), detail};
            }
            return {ok: true, value: res.value.contexts};
        },

        openTarget,

        prepareReplace: async (input: PrepareReplaceInput): Promise<SearchResult<PrepareReplaceOutput>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                return {ok: false, code: "too-large", detail: "prepareReplace input exceeds 384 KiB budget"};
            }
            // 仅将本窗口打开文档的脏稿与未结算状态同步至项目端预演，不强制写盘，避免无关废稿冲突拦死预演或取消预演仍误存其他草稿。
            const synced = await syncDirtySnapshots();
            if (!synced.ok) return synced;

            const res = await remote.prepareReplace(input);
            if (!res.ok) {
                const rawDetail = res.detail as {detail?: string; blockedDocuments?: ReadonlyArray<string>} | undefined;
                return {
                    ok: false,
                    code: normalizeErrorCode(res.code),
                    detail: rawDetail?.detail ?? res.code,
                    ...(rawDetail?.blockedDocuments === undefined ? {} : {blockedDocuments: rawDetail.blockedDocuments}),
                };
            }
            if (preparedTargetsByPlan.size >= 32) {
                const firstKey = preparedTargetsByPlan.keys().next().value;
                if (firstKey !== undefined) preparedTargetsByPlan.delete(firstKey);
            }
            // 章节列表完整时仅结算实际涉及且未在执行时豁免的正文章节地址；超千章导致章节列表截断时也仅收敛活页夹目录，不触碰活页夹外文档。
            preparedTargetsByPlan.set(
                res.value.planId,
                res.value.chapters.length === res.value.totalChapters
                    ? {
                          kind: "exact",
                          chapters: res.value.chapters.map((ch) => ({chapterId: ch.chapterId, address: ch.address})),
                      }
                    : {kind: "binder-prefix"},
            );
            return {ok: true, value: res.value};
        },

        executeReplace: async (input: ExecuteReplaceInput): Promise<SearchResult<ReplaceExecutionReport>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            if (encodedSearchBytes(input) > SEARCH_BUDGET_BYTES) {
                return {ok: false, code: "too-large", detail: "executeReplace input exceeds 384 KiB budget"};
            }

            const targetSpec = preparedTargetsByPlan.get(input.planId);
            const excludedSet = new Set(input.excludedChapterIds ?? []);
            const onlyChapterMatch = input.onlyHitId === undefined ? null : /^(?:rp|ch):([^:]+):/u.exec(input.onlyHitId);
            const onlyChapterId = onlyChapterMatch?.[1] ?? null;
            const settleTargets = targetSpec === undefined
                ? [BINDER_ADDRESS_PREFIX]
                : targetSpec.kind === "binder-prefix"
                  ? [BINDER_ADDRESS_PREFIX]
                  : onlyChapterId !== null
                    ? targetSpec.chapters.filter((ch) => ch.chapterId === onlyChapterId && !excludedSet.has(ch.chapterId)).map((ch) => ch.address)
                    : targetSpec.chapters.filter((ch) => !excludedSet.has(ch.chapterId)).map((ch) => ch.address);
            const settled = settleTargets.length === 0
                ? {ok: true as const, lease: null}
                : await settleDocumentsForBatch(documents, settleTargets);
            if (!settled.ok) {
                return {
                    ok: false,
                    code: "documents-blocked",
                    detail: "Documents could not be settled before batch replace",
                    blockedDocuments: settled.documents,
                };
            }

            try {
                await syncDirtySnapshots();
                const res = await remote.executeReplace(input);
                if (!res.ok) {
                    const rawDetail = res.detail as {detail?: string; chapters?: ReplaceConflictList} | undefined;
                    return {
                        ok: false,
                        code: normalizeErrorCode(res.code),
                        detail: rawDetail?.detail ?? res.code,
                        ...(rawDetail?.chapters === undefined ? {} : {conflictChapters: rawDetail.chapters}),
                    };
                }
                preparedTargetsByPlan.delete(input.planId);
                rememberReportUnrecorded(res.value);
                updateSession({lastHistoryGroupId: res.value.historyGroupId});
                return {ok: true, value: res.value};
            } finally {
                // 无论成功、失败或断线（unknown-outcome），必须释放保存租约以防永久挡住作者保存（Spec 时序与寿命）。
                settled.lease?.end({kind: "done"});
            }
        },

        replaceOutcome: async (requestId: string): Promise<SearchResult<ReplaceExecutionReport | null>> => {
            if (!bound) return {ok: false, code: "unavailable", detail: "Window is not bound to a project"};
            const res = await remote.replaceOutcome({requestId});
            if (!res.ok) return {ok: false, code: normalizeErrorCode(res.code), detail: res.code};
            rememberReportUnrecorded(res.value.report);
            return {ok: true, value: res.value.report};
        },

        revertReplaceGroup: async (historyGroupId: string, callOptions?: RevertCallOptions): Promise<RevertOutcome> => {
            if (historyRevert === null) return {status: "failed", code: "history-unavailable"};
            const outcome = await historyRevert.revert({groups: [historyGroupId]}, callOptions);
            const unrecorded = unrecordedPathsByGroup.get(historyGroupId);
            if (unrecorded === undefined || unrecorded.length === 0) {
                return outcome;
            }
            if (outcome.status === "reverted" || outcome.status === "partial" || outcome.status === "nothing") {
                const existingPaths = new Set(outcome.files.map((item) => item.path));
                const missingLedgerFiles = unrecorded
                    .filter((path) => !existingPaths.has(path))
                    .map((path) => ({path, result: "unavailable" as const}));
                const mergedFiles = [...outcome.files, ...missingLedgerFiles];
                if (outcome.status === "reverted") {
                    return {
                        status: "partial",
                        ...(outcome.group === undefined ? {} : {group: outcome.group}),
                        files: mergedFiles,
                    };
                }
                if (outcome.status === "nothing" && missingLedgerFiles.length > 0) {
                    return {
                        status: "blocked",
                        files: mergedFiles,
                    };
                }
                return {
                    ...outcome,
                    files: mergedFiles,
                };
            }
            return outcome;
        },

        session: () => sessionState,

        stepHit: async (delta: 1 | -1): Promise<SearchResult<SearchHit>> => {
            const total = sessionState.hits.length;
            if (total === 0) return {ok: false, code: "empty-selection", detail: "No search hits in session"};
            const current = sessionState.activeIndex < 0 ? 0 : sessionState.activeIndex;
            const nextIndex = (current + delta + total) % total;
            const hit = sessionState.hits[nextIndex]!;
            updateSession({activeIndex: nextIndex});
            const opened = await openTarget(hit.target);
            if (!opened.ok) return opened;
            return {ok: true, value: hit};
        },
    };

    return {
        client,
        hasSession,
        openSession: ({query, replace, domain}) => {
            updateSession({
                open: true,
                replaceMode: replace === true,
                ...(query !== undefined ? {query} : {}),
                ...(domain !== undefined ? {activeDomain: domain} : {}),
            });
        },
    };
}

type ReplaceConflictList = ReadonlyArray<{
    readonly chapterId: string;
    readonly address: string;
    readonly path: string;
    readonly reason: "baseline-changed" | "slice-mismatch" | "read-failed";
}>;
