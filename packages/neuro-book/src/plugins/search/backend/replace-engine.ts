/**
 * 小说级安全逐章条件替换引擎（docs/specs/search/search.md 输出 14–17）：
 * - `prepareReplace`：只在 `binder.xml` 内的正文章节上收集 `replaceable: true` 的命中，按原版升序半开区间单遍 `slice` 拼接
 *   （字面模式严禁解析 `$1`/`$&`/`$$`，正则模式仅展开 `$1`..`$9`、`$&`、`$$`），校验替换后全文 `<= TEXT_BUDGET_BYTES`，
 *   并对受影响章节执行 `nb-canon` 讲述（`quote + nth`）错绑/失联预检与设定条目候选提示。
 * - `executeReplace`：按 `(consumerId, requestId)` 幂等；先核对 `nbook.history` 账本 `available === true`（fail-closed）；
 *   再对全部选中章节执行全量基线哈希与源码切片预检（任一不符零写入拒绝 `preflight-conflict`）；通过后在单个
 *   `WorkspaceFiles.group` 内逐章 `scoped.write(address, afterText, {expect: {hash: baselineHash}})`，遇首个失败立即停发；
 *   最后向 `nbook.history` 反查 `group.id` 真实入账路径集合，生成逐章 `ledgerRecorded` 收据与 `revertibility`。
 */

import {randomUUID} from "node:crypto";

import type {DialectTable} from "@notnotype/nb-markdown-core";
import {BUILTIN_DIALECT_TABLE} from "@notnotype/nb-markdown-core";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";
import {encodedTextBytes, TEXT_BUDGET_BYTES} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import type {HistoryInspection} from "nbook/plugins/history/shared/contracts";
import {resolveVisibleSpanToRaw} from "nbook/shared/prose-spans";

import {
    compileSearchMatcher,
    encodedSearchBytes,
    expandSearchReplacement,
    matchesQuoteMode,
    SEARCH_BUDGET_BYTES,
} from "../shared/contracts";
import type {
    ChapterReplaceReceipt,
    ExecuteReplaceInput,
    PreflightConflictChapter,
    PrepareReplaceInput,
    PrepareReplaceOutput,
    ReplaceChapterPreview,
    ReplaceEditPreview,
    ReplaceExecutionReport,
    SearchQuoteMode,
    TellingImpactItem,
} from "../shared/contracts";
import {buildBoundedSnippet} from "../shared/snippets";
import {createCompiledProseUnit} from "./chapters-index";
import type {BinderChapterDescriptor, ProjectChaptersSearchIndex} from "./chapters-index";
import {evaluateChapterTellingImpacts, extractWorldPreflightData} from "./telling-impact";

const MAX_PLANS_PER_CLIENT = 32;
const MAX_OUTCOMES_PER_CLIENT = 128;
const MAX_PREVIEW_EDITS_PER_CHAPTER = 40;
const GROUP_TITLE_MAX = 200;

interface PlannedEdit {
    readonly hitId: string;
    readonly blockIndex: number;
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly expectedText: string;
    readonly replacement: string;
    readonly beforeSnippet: string;
    readonly afterSnippet: string;
}

interface PlannedChapter {
    readonly descriptor: BinderChapterDescriptor;
    readonly address: string;
    readonly path: string;
    readonly expectedBaselineHash: string;
    readonly beforeRawText: string;
    readonly afterRawText: string;
    readonly skippedNonReplaceableCount: number;
    readonly edits: ReadonlyArray<PlannedEdit>;
}

interface StoredReplacePlan {
    readonly planId: string;
    readonly consumerId: string;
    readonly query: string;
    readonly replacement: string;
    readonly chapters: ReadonlyArray<PlannedChapter>;
}

export type PrepareReplaceResult =
    | {readonly ok: true; readonly value: PrepareReplaceOutput}
    | {
        readonly ok: false;
        readonly code: "empty-query" | "invalid-regex" | "empty-selection" | "output-too-large";
        readonly detail: string;
    };

export type ExecuteReplaceResult =
    | {readonly ok: true; readonly value: ReplaceExecutionReport}
    | {
        readonly ok: false;
        readonly code:
            | "plan-not-found"
            | "empty-selection"
            | "output-too-large"
            | "history-unavailable"
            | "preflight-conflict";
        readonly detail: string;
        readonly chapters?: ReadonlyArray<PreflightConflictChapter>;
    };

function decodeUtf8PreservingBom(bytes: Uint8Array): string | null {
    try {
        return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        return null;
    }
}

/**
 * 按严格升序互不重叠的 `[rawStart, rawEnd)` 在原始全文上单遍 `slice` 拼接，绝不在替换后文本上二次扫描。
 */
export function applyNonOverlappingEdits(
    rawText: string,
    edits: ReadonlyArray<{readonly rawStart: number; readonly rawEnd: number; readonly replacement: string}>,
): string {
    if (edits.length === 0) return rawText;
    const parts: string[] = [];
    let cursor = 0;
    for (const edit of edits) {
        if (edit.rawStart < cursor || edit.rawEnd < edit.rawStart || edit.rawEnd > rawText.length) {
            throw new Error(`Invalid or overlapping edit span [${String(edit.rawStart)}, ${String(edit.rawEnd)}) at cursor ${String(cursor)}`);
        }
        if (edit.rawStart > cursor) {
            parts.push(rawText.slice(cursor, edit.rawStart));
        }
        parts.push(edit.replacement);
        cursor = edit.rawEnd;
    }
    if (cursor < rawText.length) {
        parts.push(rawText.slice(cursor));
    }
    return parts.join("");
}

function formatReplaceGroupTitle(query: string, replacement: string): string {
    const cleanQuery = query.replace(/\s+/gu, " ").slice(0, 60);
    const cleanRep = replacement.replace(/\s+/gu, " ").slice(0, 60);
    const raw = `全书替换：${cleanQuery} → ${cleanRep}`;
    return raw.length <= GROUP_TITLE_MAX ? raw : `${raw.slice(0, GROUP_TITLE_MAX - 1)}…`;
}

export class ProjectReplaceEngine {
    readonly #index: ProjectChaptersSearchIndex;
    readonly #files: WorkspaceFiles;
    readonly #canon: () => CanonProject | null;
    readonly #history: () => HistoryInspection | null;
    readonly #dialects: () => DialectTable;
    readonly #onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;

    readonly #plansByClient = new Map<string, Map<string, StoredReplacePlan>>();
    readonly #outcomesByClient = new Map<string, Map<string, ReplaceExecutionReport>>();
    readonly #inFlightByClient = new Map<string, Map<string, Promise<ExecuteReplaceResult>>>();

    constructor(options: {
        readonly index: ProjectChaptersSearchIndex;
        readonly files: WorkspaceFiles;
        readonly canon?: () => CanonProject | null;
        readonly history?: () => HistoryInspection | null;
        readonly dialects?: () => DialectTable;
        readonly onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;
    }) {
        this.#index = options.index;
        this.#files = options.files;
        this.#canon = options.canon ?? (() => null);
        this.#history = options.history ?? (() => null);
        this.#dialects = options.dialects ?? (() => BUILTIN_DIALECT_TABLE);
        this.#onDiagnostic = options.onDiagnostic;
    }

    releaseClient(consumerId: string): void {
        this.#plansByClient.delete(consumerId);
        this.#outcomesByClient.delete(consumerId);
        this.#inFlightByClient.delete(consumerId);
    }

    replaceOutcome(consumerId: string, requestId: string): ReplaceExecutionReport | null {
        return this.#outcomesByClient.get(consumerId)?.get(requestId) ?? null;
    }

    async prepareReplace(consumerId: string, input: PrepareReplaceInput): Promise<PrepareReplaceResult> {
        const compiled = compileSearchMatcher({
            query: input.query,
            matchCase: input.matchCase,
            wholeWord: input.wholeWord,
            regex: input.regex,
            strictPunctuation: input.strictPunctuation,
        });
        if (!compiled.ok) return compiled;

        const layout = await this.#index.ensureLayout();
        const {binderUnits} = this.#index.selectScopeUnits(layout, input.scope);
        const excludedChapters = new Set(input.excludedChapterIds ?? []);
        const excludedHits = new Set(input.excludedHitIds ?? []);
        const quoteMode: SearchQuoteMode = input.quoteMode ?? "all";
        const isRegex = input.regex === true;
        const matcher = compiled.matcher;
        const dialects = this.#dialects();

        const plannedChapters: PlannedChapter[] = [];
        let totalEdits = 0;
        let totalSkippedNonReplaceable = 0;

        for (const descriptor of binderUnits) {
            if (excludedChapters.has(descriptor.chapterId)) continue;
            if (descriptor.path === null || descriptor.address === null) continue;

            const read = await this.#files.read(descriptor.address);
            if (!read.ok) continue;
            const rawText = decodeUtf8PreservingBom(read.value.bytes);
            if (rawText === null) continue;

            const unit = createCompiledProseUnit(rawText, read.value.baseline.hash, dialects);
            const blocks = unit.prose.blocks;
            const foldedBlocks = unit.foldedBlocks(matcher.foldOptions);
            const quoteMaps = quoteMode === "all" ? null : unit.quoteMaps();

            const chapterEdits: PlannedEdit[] = [];
            let chapterSkipped = 0;
            let lastAcceptedRawEnd = 0;

            for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
                const block = blocks[bIdx]!;
                const folded = foldedBlocks[bIdx]!;
                const quoteMap = quoteMaps === null ? null : quoteMaps[bIdx]!;
                const predicate = quoteMap === null ? undefined : (s: number, e: number) => matchesQuoteMode(quoteMap, s, e, quoteMode);
                const spans = matcher.findInBlock(block.visibleText, folded, {
                    withGroups: isRegex,
                    predicate,
                });

                for (const span of spans) {
                    if (span.zeroWidth) {
                        chapterSkipped += 1;
                        continue;
                    }
                    const rawSpan = resolveVisibleSpanToRaw(rawText, block, span.start, span.end);
                    if (!rawSpan.replaceable || rawSpan.rawStart < lastAcceptedRawEnd) {
                        chapterSkipped += 1;
                        continue;
                    }
                    const hitId = `rp:${descriptor.chapterId}:${String(rawSpan.rawStart)}:${String(rawSpan.rawEnd)}`;
                    if (excludedHits.has(hitId)) {
                        continue;
                    }

                    const expectedText = rawText.slice(rawSpan.rawStart, rawSpan.rawEnd);
                    const expanded = expandSearchReplacement(input.replacement, expectedText, {
                        regex: isRegex,
                        groups: span.groups,
                    });
                    const beforeBounded = buildBoundedSnippet(block.visibleText, span.start, span.end, 160);
                    const replacedBlockVisible = `${block.visibleText.slice(0, span.start)}${expanded}${block.visibleText.slice(span.end)}`;
                    const afterBounded = buildBoundedSnippet(
                        replacedBlockVisible,
                        span.start,
                        span.start + expanded.length,
                        160,
                    );

                    chapterEdits.push({
                        hitId,
                        blockIndex: block.index,
                        rawStart: rawSpan.rawStart,
                        rawEnd: rawSpan.rawEnd,
                        expectedText,
                        replacement: expanded,
                        beforeSnippet: beforeBounded.snippet,
                        afterSnippet: afterBounded.snippet,
                    });
                    lastAcceptedRawEnd = rawSpan.rawEnd;
                }
            }

            totalSkippedNonReplaceable += chapterSkipped;
            if (chapterEdits.length === 0) continue;

            const afterRawText = applyNonOverlappingEdits(rawText, chapterEdits);
            if (encodedTextBytes(afterRawText) > TEXT_BUDGET_BYTES) {
                return {
                    ok: false,
                    code: "output-too-large",
                    detail: `Replaced chapter ${descriptor.path} exceeds TEXT_BUDGET_BYTES`,
                };
            }

            plannedChapters.push({
                descriptor,
                address: descriptor.address,
                path: descriptor.path,
                expectedBaselineHash: read.value.baseline.hash,
                beforeRawText: rawText,
                afterRawText,
                skippedNonReplaceableCount: chapterSkipped,
                edits: chapterEdits,
            });
            totalEdits += chapterEdits.length;
        }

        const affectedIds = new Set(plannedChapters.map((ch) => ch.descriptor.chapterId));
        const worldData = await extractWorldPreflightData(
            this.#canon(),
            affectedIds,
            input.query,
            matcher.foldOptions,
        );

        const tellingImpacts: TellingImpactItem[] = [];
        for (const chapter of plannedChapters) {
            const chapterTellings = worldData.tellingsByChapter.get(chapter.descriptor.chapterId) ?? [];
            const evaluated = evaluateChapterTellingImpacts(
                chapter.beforeRawText,
                chapter.afterRawText,
                chapter.edits,
                chapterTellings,
            );
            for (const item of evaluated) {
                // 只把失联与错绑（以及重绑定）作为显著影响回传，避免几百条未受影响的讲述挤占回包预算。
                if (item.status === "lost" || item.status === "misbound" || item.status === "rebound") {
                    tellingImpacts.push(item);
                }
            }
        }

        const planId = `plan_${randomUUID()}`;
        let clientPlans = this.#plansByClient.get(consumerId);
        if (clientPlans === undefined) {
            clientPlans = new Map();
            this.#plansByClient.set(consumerId, clientPlans);
        }
        if (clientPlans.size >= MAX_PLANS_PER_CLIENT) {
            const oldest = clientPlans.keys().next().value;
            if (oldest !== undefined) clientPlans.delete(oldest);
        }
        clientPlans.set(planId, {
            planId,
            consumerId,
            query: input.query,
            replacement: input.replacement,
            chapters: plannedChapters,
        });

        let previewTruncated = false;
        const buildPreviews = (perChapterLimit: number): ReplaceChapterPreview[] =>
            plannedChapters.map((ch) => {
                if (ch.edits.length > perChapterLimit) previewTruncated = true;
                const slice = ch.edits.slice(0, perChapterLimit);
                const edits: ReplaceEditPreview[] = slice.map((e) => ({
                    hitId: e.hitId,
                    blockIndex: e.blockIndex,
                    rawStart: e.rawStart,
                    rawEnd: e.rawEnd,
                    beforeText: e.expectedText,
                    afterText: e.replacement,
                    beforeSnippet: e.beforeSnippet,
                    afterSnippet: e.afterSnippet,
                }));
                return {
                    chapterId: ch.descriptor.chapterId,
                    chapterNumber: ch.descriptor.chapterNumber,
                    chapterTitle: ch.descriptor.chapterTitle,
                    groupPath: [...ch.descriptor.groupPath],
                    address: ch.address,
                    path: ch.path,
                    baselineHash: ch.expectedBaselineHash,
                    editCount: ch.edits.length,
                    skippedNonReplaceableCount: ch.skippedNonReplaceableCount,
                    edits,
                };
            });

        // 自适应收敛预览明细，严守 384 KiB 帧上限，同时项目端完整持有全部 edits。
        let limit = MAX_PREVIEW_EDITS_PER_CHAPTER;
        let output: PrepareReplaceOutput = {
            planId,
            totalChapters: plannedChapters.length,
            totalEdits,
            skippedNonReplaceable: totalSkippedNonReplaceable,
            previewTruncated: false,
            chapters: buildPreviews(limit),
            tellingImpacts,
            entityHints: [...worldData.entityHints],
        };
        output = {...output, previewTruncated};

        while (encodedSearchBytes(output) > SEARCH_BUDGET_BYTES && limit > 0) {
            previewTruncated = true;
            limit = limit === 1 ? 0 : Math.floor(limit / 2);
            output = {
                ...output,
                previewTruncated: true,
                chapters: buildPreviews(limit),
            };
        }
        if (encodedSearchBytes(output) > SEARCH_BUDGET_BYTES) {
            // 极端超多章时进一步裁剪章节预览列表至装得下 384 KiB（服务端 StoredReplacePlan 仍保留完整章节）。
            let chapterSliceLen = Math.max(1, Math.floor(output.chapters.length / 2));
            while (chapterSliceLen > 1) {
                const candidate: PrepareReplaceOutput = {
                    ...output,
                    previewTruncated: true,
                    chapters: output.chapters.slice(0, chapterSliceLen),
                    tellingImpacts: output.tellingImpacts.slice(0, 100),
                };
                if (encodedSearchBytes(candidate) <= SEARCH_BUDGET_BYTES) {
                    output = candidate;
                    break;
                }
                chapterSliceLen = Math.floor(chapterSliceLen / 2);
            }
        }

        return {ok: true, value: output};
    }

    async executeReplace(consumerId: string, input: ExecuteReplaceInput): Promise<ExecuteReplaceResult> {
        const cachedOutcome = this.#outcomesByClient.get(consumerId)?.get(input.requestId);
        if (cachedOutcome !== undefined) {
            return {ok: true, value: cachedOutcome};
        }

        let inFlightMap = this.#inFlightByClient.get(consumerId);
        if (inFlightMap === undefined) {
            inFlightMap = new Map();
            this.#inFlightByClient.set(consumerId, inFlightMap);
        }
        const existingFlight = inFlightMap.get(input.requestId);
        if (existingFlight !== undefined) return existingFlight;

        const run = this.#executeReplaceOnce(consumerId, input).finally(() => {
            inFlightMap.delete(input.requestId);
        });
        inFlightMap.set(input.requestId, run);
        return run;
    }

    async #executeReplaceOnce(consumerId: string, input: ExecuteReplaceInput): Promise<ExecuteReplaceResult> {
        const plan = this.#plansByClient.get(consumerId)?.get(input.planId);
        if (plan === undefined || plan.consumerId !== consumerId) {
            return {ok: false, code: "plan-not-found", detail: `Replace plan ${input.planId} not found or expired`};
        }

        // Fail-closed 核查改动账本可用性（输出 17、失败 9）。
        const historyInspection = this.#history();
        if (historyInspection === null || !historyInspection.available()) {
            return {ok: false, code: "history-unavailable", detail: "Workspace history ledger is unavailable"};
        }

        const excludedChapters = new Set(input.excludedChapterIds ?? []);
        const excludedHits = new Set(input.excludedHitIds ?? []);
        const selectedChapters: Array<{
            readonly planned: PlannedChapter;
            readonly edits: ReadonlyArray<PlannedEdit>;
            readonly afterRawText: string;
        }> = [];

        for (const chapter of plan.chapters) {
            if (excludedChapters.has(chapter.descriptor.chapterId)) continue;
            const activeEdits = excludedHits.size === 0
                ? chapter.edits
                : chapter.edits.filter((edit) => !excludedHits.has(edit.hitId));
            if (activeEdits.length === 0) continue;

            const afterRawText = activeEdits.length === chapter.edits.length
                ? chapter.afterRawText
                : applyNonOverlappingEdits(chapter.beforeRawText, activeEdits);
            if (encodedTextBytes(afterRawText) > TEXT_BUDGET_BYTES) {
                return {
                    ok: false,
                    code: "output-too-large",
                    detail: `Replaced chapter ${chapter.path} exceeds TEXT_BUDGET_BYTES`,
                };
            }
            selectedChapters.push({planned: chapter, edits: activeEdits, afterRawText});
        }

        if (selectedChapters.length === 0) {
            return {ok: false, code: "empty-selection", detail: "No replaceable edits remain after exclusions"};
        }

        // ==================== 全量基线与切片预检（任一不符零写入） ====================
        const conflicts: PreflightConflictChapter[] = [];
        for (const item of selectedChapters) {
            const read = await this.#files.read(item.planned.address);
            if (!read.ok) {
                conflicts.push({
                    chapterId: item.planned.descriptor.chapterId,
                    address: item.planned.address,
                    path: item.planned.path,
                    reason: "read-failed",
                });
                continue;
            }
            if (read.value.baseline.hash !== item.planned.expectedBaselineHash) {
                conflicts.push({
                    chapterId: item.planned.descriptor.chapterId,
                    address: item.planned.address,
                    path: item.planned.path,
                    reason: "baseline-changed",
                });
                continue;
            }
            const currentText = decodeUtf8PreservingBom(read.value.bytes);
            if (currentText === null) {
                conflicts.push({
                    chapterId: item.planned.descriptor.chapterId,
                    address: item.planned.address,
                    path: item.planned.path,
                    reason: "read-failed",
                });
                continue;
            }
            const sliceMismatch = item.edits.some(
                (edit) => currentText.slice(edit.rawStart, edit.rawEnd) !== edit.expectedText,
            );
            if (sliceMismatch) {
                conflicts.push({
                    chapterId: item.planned.descriptor.chapterId,
                    address: item.planned.address,
                    path: item.planned.path,
                    reason: "slice-mismatch",
                });
            }
        }

        if (conflicts.length > 0) {
            return {
                ok: false,
                code: "preflight-conflict",
                detail: `${String(conflicts.length)} chapter(s) changed since replace plan was prepared`,
                chapters: conflicts,
            };
        }

        // ==================== 逐章条件写（单组追踪、遇首个失败即停） ====================
        const title = formatReplaceGroupTitle(plan.query, plan.replacement);
        const rawReceipts: Array<{
            readonly chapterId: string;
            readonly address: string;
            readonly path: string;
            readonly status: "written" | "conflict" | "failed" | "skipped";
            readonly editsApplied: number;
            readonly errorCode?: string;
        }> = [];
        let stoppedAtFailure = false;

        const groupId = await this.#files.group({title}, async (scoped, group) => {
            for (const item of selectedChapters) {
                if (stoppedAtFailure) {
                    rawReceipts.push({
                        chapterId: item.planned.descriptor.chapterId,
                        address: item.planned.address,
                        path: item.planned.path,
                        status: "skipped",
                        editsApplied: 0,
                    });
                    continue;
                }
                const written = await scoped.write(item.planned.address, item.afterRawText, {
                    expect: {hash: item.planned.expectedBaselineHash},
                });
                if (written.ok) {
                    rawReceipts.push({
                        chapterId: item.planned.descriptor.chapterId,
                        address: item.planned.address,
                        path: item.planned.path,
                        status: "written",
                        editsApplied: item.edits.length,
                    });
                } else {
                    stoppedAtFailure = true;
                    rawReceipts.push({
                        chapterId: item.planned.descriptor.chapterId,
                        address: item.planned.address,
                        path: item.planned.path,
                        status: written.code === "conflict" ? "conflict" : "failed",
                        editsApplied: 0,
                        errorCode: written.code,
                    });
                }
            }
            return group.id;
        });

        // ==================== 改动账本到账核对（Receipt Verification） ====================
        const writtenCount = rawReceipts.filter((r) => r.status === "written").length;
        const recordedPaths = writtenCount > 0 ? await historyInspection.recordedPathsInGroup(groupId) : new Set<string>();

        let recordedWrittenCount = 0;
        let totalReplacements = 0;
        const receipts: ChapterReplaceReceipt[] = rawReceipts.map((r) => {
            const ledgerRecorded = r.status === "written" && recordedPaths.has(r.path);
            if (r.status === "written") {
                totalReplacements += r.editsApplied;
                if (ledgerRecorded) {
                    recordedWrittenCount += 1;
                } else {
                    this.#onDiagnostic?.(
                        "search.replace.ledger-unrecorded",
                        "Chapter replace succeeded on disk but was not found in history ledger group",
                        {groupId, path: r.path},
                    );
                }
            }
            return {
                chapterId: r.chapterId,
                address: r.address,
                path: r.path,
                status: r.status,
                editsApplied: r.editsApplied,
                ledgerRecorded,
                ...(r.errorCode === undefined ? {} : {errorCode: r.errorCode}),
            };
        });

        const revertibility: ReplaceExecutionReport["revertibility"] =
            writtenCount === 0 || recordedWrittenCount === 0
                ? "unavailable"
                : recordedWrittenCount === writtenCount
                  ? "full"
                  : "partial";

        const report: ReplaceExecutionReport = {
            requestId: input.requestId,
            planId: plan.planId,
            status: !stoppedAtFailure && writtenCount === selectedChapters.length ? "completed" : "partial",
            historyGroupId: writtenCount > 0 && recordedWrittenCount > 0 ? groupId : null,
            revertibility,
            writtenChapters: writtenCount,
            totalReplacements,
            chapters: receipts,
        };

        // 计划一经执行即消费移除，防止重复拿旧基线计划二次提交；结果留存于 outcomes 表供同 requestId 幂等对账。
        this.#plansByClient.get(consumerId)?.delete(plan.planId);
        let clientOutcomes = this.#outcomesByClient.get(consumerId);
        if (clientOutcomes === undefined) {
            clientOutcomes = new Map();
            this.#outcomesByClient.set(consumerId, clientOutcomes);
        }
        if (clientOutcomes.size >= MAX_OUTCOMES_PER_CLIENT) {
            const oldest = clientOutcomes.keys().next().value;
            if (oldest !== undefined) clientOutcomes.delete(oldest);
        }
        clientOutcomes.set(input.requestId, report);

        return {ok: true, value: report};
    }
}
