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

import {createHash, randomUUID} from "node:crypto";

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
    formatReplaceHitId,
    matchesQuoteMode,
    SEARCH_BUDGET_BYTES,
    SEARCH_MAX_REPLACE_EDITS,
} from "../shared/contracts";
import type {
    ChapterReplaceReceipt,
    ExecuteReplaceInput,
    PreflightConflictChapter,
    PrepareReplaceInput,
    PrepareReplaceOutput,
    ReplaceChapterPreview,
    ReplaceEditPreview,
    ReplaceEntityHint,
    ReplaceExecutionReport,
    SearchQuoteMode,
    TellingImpactItem,
} from "../shared/contracts";
import {buildBoundedSnippet} from "../shared/snippets";
import {toReplaceHitIdFromAnyHitId} from "./chapters-index";
import type {BinderChapterDescriptor, ProjectChaptersSearchIndex} from "./chapters-index";
import {evaluateChapterTellingImpacts, extractWorldPreflightData} from "./telling-impact";

const MAX_PLANS_PER_CLIENT = 32;
const MAX_OUTCOMES_PER_CLIENT = 128;
const MAX_PREVIEW_EDITS_PER_CHAPTER = 40;
const MAX_PREFLIGHT_CONFLICTS_REPORTED = 200;
const GROUP_TITLE_MAX = 200;
const YIELD_PREPARE_CHAPTER_INTERVAL = 32;
const YIELD_PREPARE_BUDGET_MS = 6;

interface StoredPlannedEdit {
    readonly hitId: string;
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly expectedText: string;
    readonly replacement: string;
}

interface PlannedChapter {
    readonly descriptor: BinderChapterDescriptor;
    readonly address: string;
    readonly path: string;
    readonly expectedBaselineHash: string;
    readonly beforeRawText: string;
    readonly afterRawText: string;
    readonly skippedNonReplaceableCount: number;
    readonly edits: ReadonlyArray<StoredPlannedEdit>;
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
        readonly code:
            | "empty-query"
            | "invalid-regex"
            | "empty-selection"
            | "output-too-large"
            | "too-many-edits"
            | "documents-blocked"
            | "cancelled";
        readonly detail: string;
        readonly blockedDocuments?: ReadonlyArray<string>;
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
        readonly totalConflicts?: number;
        readonly truncated?: boolean;
    };

function decodeUtf8PreservingBom(bytes: Uint8Array): string | null {
    try {
        return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        return null;
    }
}

function yieldEventLoop(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

function sha256HexOfUtf8(text: string): string {
    return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function normalizeExcludedHitSet(rawIds: ReadonlyArray<string> | undefined): Set<string> {
    const out = new Set<string>();
    for (const id of rawIds ?? []) {
        const normalized = toReplaceHitIdFromAnyHitId(id);
        if (normalized !== null) {
            out.add(normalized);
        } else {
            out.add(id);
        }
    }
    return out;
}

/** 只围绕命中窗口局部构造替换后预览片段，避免为每处预览复制整段长自然段。 */
function buildAfterPreviewSnippet(
    visibleText: string,
    matchStart: number,
    matchEnd: number,
    replacement: string,
    maxChars = 160,
): string {
    const pad = maxChars;
    const prefixStart = Math.max(0, matchStart - pad);
    const suffixEnd = Math.min(visibleText.length, matchEnd + pad);
    const localPrefix = visibleText.slice(prefixStart, matchStart);
    const localSuffix = visibleText.slice(matchEnd, suffixEnd);
    const leadingTrimmed = prefixStart > 0 ? "…" : "";
    const trailingTrimmed = suffixEnd < visibleText.length ? "…" : "";
    const localBlock = `${leadingTrimmed}${localPrefix}${replacement}${localSuffix}${trailingTrimmed}`;
    const repStart = leadingTrimmed.length + localPrefix.length;
    return buildBoundedSnippet(localBlock, repStart, repStart + replacement.length, maxChars).snippet;
}

/** 将 `ReplaceExecutionReport` 收敛至 `384 KiB` 以内，异常与未记账收据始终排在前面完整保留。 */
function fitExecutionReportToBudget(report: ReplaceExecutionReport): ReplaceExecutionReport {
    if (encodedSearchBytes(report) <= SEARCH_BUDGET_BYTES) {
        return report;
    }
    const abnormal: ChapterReplaceReceipt[] = [];
    const normal: ChapterReplaceReceipt[] = [];
    for (const item of report.chapters) {
        if (item.status !== "written" || !item.ledgerRecorded) {
            abnormal.push(item);
        } else {
            normal.push(item);
        }
    }
    const prioritized = [...abnormal, ...normal];
    let low = 0;
    let high = prioritized.length;
    let best: ReplaceExecutionReport = {...report, receiptsTruncated: true, chapters: []};
    while (low <= high) {
        const mid = (low + high) >> 1;
        const candidate: ReplaceExecutionReport = {
            ...report,
            receiptsTruncated: true,
            chapters: prioritized.slice(0, mid),
        };
        if (encodedSearchBytes(candidate) <= SEARCH_BUDGET_BYTES) {
            best = candidate;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return best;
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

    async prepareReplace(
        consumerId: string,
        input: PrepareReplaceInput,
        signal?: AbortSignal,
    ): Promise<PrepareReplaceResult> {
        const isAborted = (): boolean => signal?.aborted === true;
        if (isAborted()) {
            return {ok: false, code: "cancelled", detail: "Replace preparation was cancelled"};
        }
        const compiled = compileSearchMatcher({
            query: input.query,
            matchCase: input.matchCase,
            wholeWord: input.wholeWord,
            regex: input.regex,
            strictPunctuation: input.strictPunctuation,
        });
        if (!compiled.ok) return compiled;

        const layout = await this.#index.ensureLayout();
        if (isAborted()) {
            return {ok: false, code: "cancelled", detail: "Replace preparation was cancelled"};
        }
        const {binderUnits} = this.#index.selectScopeUnits(layout, input.scope);
        const excludedChapters = new Set(input.excludedChapterIds ?? []);
        const excludedHits = normalizeExcludedHitSet(input.excludedHitIds);
        const quoteMode: SearchQuoteMode = input.quoteMode ?? "all";
        const isRegex = input.regex === true;
        const matcher = compiled.matcher;

        const plannedChapters: PlannedChapter[] = [];
        const previewEditsByChapter: Array<ReadonlyArray<ReplaceEditPreview>> = [];
        const blockedDocuments: string[] = [];
        let totalEdits = 0;
        let totalSkippedNonReplaceable = 0;

        let sliceStart = performance.now();
        let scannedSinceYield = 0;

        for (const descriptor of binderUnits) {
            if (isAborted()) {
                return {ok: false, code: "cancelled", detail: "Replace preparation was cancelled"};
            }
            if (excludedChapters.has(descriptor.chapterId)) continue;
            if (descriptor.path === null || descriptor.address === null) continue;

            const overlay = this.#index.inspectClientOverlay(consumerId, descriptor.address);
            if (
                overlay !== null &&
                (overlay.state === "unresolved" || overlay.state === "unrepresentable" || overlay.state === "conflict")
            ) {
                blockedDocuments.push(descriptor.address);
                continue;
            }

            const read = await this.#files.read(descriptor.address);
            if (!read.ok) continue;

            let rawText: string;
            let expectedBaselineHash: string;
            let unit;

            if (overlay !== null && overlay.state === "dirty" && overlay.compiled !== null) {
                if (overlay.baselineHash !== null && overlay.baselineHash !== read.value.baseline.hash) {
                    blockedDocuments.push(descriptor.address);
                    continue;
                }
                rawText = overlay.compiled.rawText;
                // 执行阶段浏览器会先将该脏稿保存落盘，落盘后的文件服务基线即为当前脏稿 UTF-8 字节的 SHA-256。
                expectedBaselineHash = sha256HexOfUtf8(rawText);
                unit = overlay.compiled;
            } else {
                const decoded = decodeUtf8PreservingBom(read.value.bytes);
                if (decoded === null) continue;
                rawText = decoded;
                expectedBaselineHash = read.value.baseline.hash;
                unit = this.#index.getOrCompileDiskUnit(descriptor.path, expectedBaselineHash, rawText);
            }

            const blocks = unit.prose.blocks;
            const foldedBlocks = unit.foldedBlocks(matcher.foldOptions);
            const quoteMaps = quoteMode === "all" ? null : unit.quoteMaps();

            const chapterEdits: StoredPlannedEdit[] = [];
            const chapterPreviews: ReplaceEditPreview[] = [];
            let chapterSkipped = 0;
            let lastAcceptedRawEnd = 0;

            for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
                const block = blocks[bIdx]!;
                const folded = foldedBlocks[bIdx]!;
                const quoteMap = quoteMaps === null ? null : quoteMaps[bIdx]!;
                const predicate = quoteMap === null ? undefined : (s: number, e: number) => matchesQuoteMode(quoteMap, s, e, quoteMode);
                const remainingBeforeCap = SEARCH_MAX_REPLACE_EDITS - (totalEdits + chapterEdits.length);
                const blockSpanCap = Math.max(1, remainingBeforeCap + excludedHits.size + 64);
                const spans = matcher.findInBlock(block.visibleText, folded, {
                    limit: blockSpanCap,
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
                    const hitId = formatReplaceHitId(descriptor.chapterId, rawSpan.rawStart, rawSpan.rawEnd);
                    if (excludedHits.has(hitId)) {
                        continue;
                    }

                    if (totalEdits + chapterEdits.length + 1 > SEARCH_MAX_REPLACE_EDITS) {
                        return {
                            ok: false,
                            code: "too-many-edits",
                            detail: `Replace plan exceeds ${String(SEARCH_MAX_REPLACE_EDITS)} edits limit; narrow the scope or refine the query`,
                        };
                    }

                    const expectedText = rawText.slice(rawSpan.rawStart, rawSpan.rawEnd);
                    const expanded = expandSearchReplacement(input.replacement, expectedText, {
                        regex: isRegex,
                        groups: span.groups,
                    });

                    chapterEdits.push({
                        hitId,
                        rawStart: rawSpan.rawStart,
                        rawEnd: rawSpan.rawEnd,
                        expectedText,
                        replacement: expanded,
                    });

                    // 仅为每章进入预览上限的前 40 处分配前后片段字符串，后续编辑只保留轻量执行区间。
                    if (chapterPreviews.length < MAX_PREVIEW_EDITS_PER_CHAPTER) {
                        const beforeBounded = buildBoundedSnippet(block.visibleText, span.start, span.end, 160);
                        const afterSnippet = buildAfterPreviewSnippet(
                            block.visibleText,
                            span.start,
                            span.end,
                            expanded,
                            160,
                        );
                        chapterPreviews.push({
                            hitId,
                            blockIndex: block.index,
                            rawStart: rawSpan.rawStart,
                            rawEnd: rawSpan.rawEnd,
                            beforeText: expectedText,
                            afterText: expanded,
                            beforeSnippet: beforeBounded.snippet,
                            afterSnippet,
                        });
                    }
                    lastAcceptedRawEnd = rawSpan.rawEnd;
                }
            }

            totalSkippedNonReplaceable += chapterSkipped;
            if (chapterEdits.length > 0) {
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
                    expectedBaselineHash,
                    beforeRawText: rawText,
                    afterRawText,
                    skippedNonReplaceableCount: chapterSkipped,
                    edits: chapterEdits,
                });
                previewEditsByChapter.push(chapterPreviews);
                totalEdits += chapterEdits.length;
            }

            scannedSinceYield += 1;
            if (scannedSinceYield >= YIELD_PREPARE_CHAPTER_INTERVAL || performance.now() - sliceStart >= YIELD_PREPARE_BUDGET_MS) {
                scannedSinceYield = 0;
                await yieldEventLoop();
                sliceStart = performance.now();
            }
        }

        if (blockedDocuments.length > 0) {
            return {
                ok: false,
                code: "documents-blocked",
                detail: "Target binder chapters have unsettled or conflicting edits in editor",
                blockedDocuments,
            };
        }

        if (isAborted()) {
            return {ok: false, code: "cancelled", detail: "Replace preparation was cancelled"};
        }

        const affectedIds = new Set(plannedChapters.map((ch) => ch.descriptor.chapterId));
        const worldData = await extractWorldPreflightData(
            this.#canon(),
            affectedIds,
            input.query,
            matcher.foldOptions,
        );
        if (isAborted()) {
            return {ok: false, code: "cancelled", detail: "Replace preparation was cancelled"};
        }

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
                // 只把失联与错绑（以及重绑定）作为显著影响回传，并对超长引文裁剪以保护回包预算。
                if (item.status === "lost" || item.status === "misbound" || item.status === "rebound") {
                    const boundedQuote = item.quote.length <= 300 ? item.quote : `${item.quote.slice(0, 299)}…`;
                    tellingImpacts.push(boundedQuote === item.quote ? item : {...item, quote: boundedQuote});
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
            plannedChapters.map((ch, idx) => {
                if (ch.edits.length > perChapterLimit) previewTruncated = true;
                const edits = previewEditsByChapter[idx]!.slice(0, perChapterLimit);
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

        // 自适应收敛预览明细，严守 384 KiB 帧上限，同时项目端 StoredReplacePlan 完整持有全部紧凑 edits。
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
            // 二分收敛章节预览条数（涵盖 chapterSliceLen = 1 与 0 的边界）。
            let low = 0;
            let high = output.chapters.length;
            let bestChapters: ReadonlyArray<ReplaceChapterPreview> = [];
            while (low <= high) {
                const mid = (low + high) >> 1;
                const candidate: PrepareReplaceOutput = {
                    ...output,
                    previewTruncated: true,
                    chapters: output.chapters.slice(0, mid),
                };
                if (encodedSearchBytes(candidate) <= SEARCH_BUDGET_BYTES) {
                    bestChapters = candidate.chapters;
                    low = mid + 1;
                } else {
                    high = mid - 1;
                }
            }
            output = {
                ...output,
                previewTruncated: true,
                chapters: [...bestChapters],
            };
        }

        if (encodedSearchBytes(output) > SEARCH_BUDGET_BYTES) {
            // 若大量 tellingImpacts 或 entityHints 本身超过 384 KiB，继续对称裁剪直至严格 <= 384 KiB。
            let impacts: ReadonlyArray<TellingImpactItem> = output.tellingImpacts;
            let hints: ReadonlyArray<ReplaceEntityHint> = output.entityHints;
            while (encodedSearchBytes({...output, previewTruncated: true, tellingImpacts: [...impacts], entityHints: [...hints]}) > SEARCH_BUDGET_BYTES) {
                if (impacts.length > 0) {
                    impacts = impacts.length === 1 ? [] : impacts.slice(0, Math.floor(impacts.length / 2));
                } else if (hints.length > 0) {
                    hints = hints.length === 1 ? [] : hints.slice(0, Math.floor(hints.length / 2));
                } else {
                    break;
                }
            }
            output = {
                ...output,
                previewTruncated: true,
                tellingImpacts: [...impacts],
                entityHints: [...hints],
            };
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
        const excludedHits = normalizeExcludedHitSet(input.excludedHitIds);
        const onlyHitTarget = input.onlyHitId === undefined
            ? null
            : (toReplaceHitIdFromAnyHitId(input.onlyHitId) ?? input.onlyHitId);
        const selectedChapters: Array<{
            readonly planned: PlannedChapter;
            readonly edits: ReadonlyArray<StoredPlannedEdit>;
            readonly afterRawText: string;
        }> = [];

        for (const chapter of plan.chapters) {
            if (excludedChapters.has(chapter.descriptor.chapterId)) continue;
            let activeEdits: ReadonlyArray<StoredPlannedEdit>;
            if (onlyHitTarget !== null) {
                activeEdits = chapter.edits.filter((edit) => edit.hitId === onlyHitTarget && !excludedHits.has(edit.hitId));
            } else {
                activeEdits = excludedHits.size === 0
                    ? chapter.edits
                    : chapter.edits.filter((edit) => !excludedHits.has(edit.hitId));
            }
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
            const totalConflicts = conflicts.length;
            let cappedConflicts = conflicts.slice(0, MAX_PREFLIGHT_CONFLICTS_REPORTED);
            let truncated = cappedConflicts.length < totalConflicts;
            const detail = `${String(totalConflicts)} chapter(s) changed since replace plan was prepared`;
            while (
                cappedConflicts.length > 1 &&
                encodedSearchBytes({detail, chapters: cappedConflicts, totalConflicts, truncated: true}) > SEARCH_BUDGET_BYTES
            ) {
                truncated = true;
                cappedConflicts = cappedConflicts.slice(0, Math.floor(cappedConflicts.length / 2));
            }
            return {
                ok: false,
                code: "preflight-conflict",
                detail,
                chapters: cappedConflicts,
                totalConflicts,
                truncated,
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

        const rawReport: ReplaceExecutionReport = {
            requestId: input.requestId,
            planId: plan.planId,
            status: !stoppedAtFailure && writtenCount === selectedChapters.length ? "completed" : "partial",
            historyGroupId: writtenCount > 0 && recordedWrittenCount > 0 ? groupId : null,
            revertibility,
            writtenChapters: writtenCount,
            totalReplacements,
            chapters: receipts,
        };
        const report = fitExecutionReportToBudget(rawReport);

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
