/**
 * `nbook.writing` 敏捷写作管线核心编排器（docs/specs/writing/pipeline.md 输出 1–12）：
 * - Level 0（`fast_single`）：走 `ephemeral-stream` 零多步账本直出快路径，过 `DeterministicHardGate` 产出 `v0` 快照；
 * - Level 1（`quality_review` / `refineFromSnapshot`）：默认 1 轮、硬顶 2 轮有界循环；
 *   先过 0 Token 硬门，再并行跑剧情承重墙尺与去 AI 味文风尺（默认 `["fast", "main"]` 单模型开箱友好回退），
 *   宿主纯代码核销引文唯一性，同一底稿邻段聚类（`<= 4` 段）送入 `Tune`（`ADHERENCE=STRICT`），
 *   纯代码逐字核验 `keepSpans` 存活（丢失至多重试 1 次，仍丢则保留原段）并倒序无损拼回，
 *   最后执行修补后硬门 + 同尺增量复核（硬门失败、出现新 blocker 或未严格减少则自动回退上一合规快照）；
 * - 单一写者落稿（`record_editor_save` vs `server_file_commit` 基线核验与 `nbook.writing` 分组写入）与显式触发 `Write-After-Verify`（自动校验 `commit-stale`，绝不后台静默重跑）。
 */

import {createHash, randomUUID} from "node:crypto";

import {runBoundedLoop} from "@notnotype/nb-workflow";
import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import type {PipelineInvariant} from "nbook/plugins/plot/shared/contracts";
import {FlowError} from "nbook/plugins/workflow/shared/contracts";
import type {
    FlowDefinition,
    FlowOutcome,
    FlowRunSummary,
    JsonValue,
    ModelStepContext,
    WorkflowHost,
} from "nbook/plugins/workflow/shared/contracts";
import type {ProjectsService} from "nbook/shared/projects";

import {
    WRITING_REVIEW_DEFAULT_ROUNDS,
    WRITING_REVIEW_HARD_CAP,
} from "../shared/contracts";
import type {
    CandidateExtraction,
    ChapterContract,
    ChapterSlots,
    CommitDraftInput,
    ContractOverrides,
    DraftCommittedReceipt,
    DraftSnapshot,
    PostVerifyInput,
    RefineFromSnapshotInput,
    ReviewVerdict,
    RulerStatus,
    StartWritingInput,
    StyleSpec,
    WriteAfterVerify,
    WritingFailureCode,
    WritingOutcome,
    WritingPipelineService,
    WritingPresetId,
    WritingToolReceipt,
} from "../shared/contracts";
import {buildParagraphSpans, evaluateDeterministicHardGate} from "../shared/hard-gate";
import {
    applyWindowPatchesReverse,
    buildAuthoritativeReviewVerdict,
    clusterTuneWindows,
    verifiedBlockerSignatures,
    verifyWindowKeepSpans,
} from "../shared/patcher";
import type {AcceptedWindowPatch, RawRulerOutput, TuneWindow} from "../shared/patcher";
import {readNarrowWritingAssets} from "./context-reader";
import type {AiWritingNote} from "./context-reader";
import {
    compilePlotRulerPrompt,
    compileStyleRulerPrompt,
    compileTuneWindowPrompt,
    compileWriterPrompt,
    computeWriterModelBudget,
    normalizeAndValidateStyleSlots,
    PlotRulerAnswerSchema,
    StyleRulerAnswerSchema,
    TuneWindowAnswerSchema,
} from "./prompt-compiler";

export const FAST_WRITING_FLOW_ID = "nbook.writing.fast";
export const QUALITY_WRITING_FLOW_ID = "nbook.writing.quality";
export const REFINE_SNAPSHOT_FLOW_ID = "nbook.writing.refine-snapshot";

const FLOW_VERSION = 1;
const RULER_MAX_TOKENS = 2048;
const TUNE_MAX_TOKENS = 4096;
const TOOL_SUMMARY_MAX_BYTES = 1800;

export interface PlotPipelineBriefPort {
    fetchPipelineBrief(input: {
        readonly project: string;
        readonly chapter: string;
        readonly outline: string;
        readonly targetWords: number;
    }): Promise<{readonly text: string; readonly invariants: readonly PipelineInvariant[]} | null>;
}

interface PreparedContextPayload {
    readonly chapterId: string;
    readonly chapterPath: string;
    readonly outline: string;
    readonly targetWords: number;
    readonly endingAnchor?: string;
    readonly contract: ChapterContract;
    readonly styleSpec: StyleSpec;
    readonly charterSummary: string;
    readonly pipelineBriefText: string;
    readonly aiNotes: readonly AiWritingNote[];
    readonly reviewerRoles: readonly string[];
    readonly lockedParagraphTexts: readonly string[];
}

interface StoredSnapshotMetadata {
    readonly snapshot: DraftSnapshot;
    readonly verdict: ReviewVerdict | null;
}

function sha256Hex(text: string | Uint8Array): string {
    return createHash("sha256").update(text).digest("hex");
}

function failWriting<T>(code: WritingFailureCode, detail: string, run?: string): WritingOutcome<T> {
    return {ok: false, code, detail, ...(run === undefined ? {} : {run})};
}

function okWriting<T>(value: T): WritingOutcome<T> {
    return {ok: true, value};
}

export interface WritingPipelineCoreOptions {
    readonly workflow: WorkflowHost;
    readonly projects: ProjectsService;
    readonly models: ModelPort | null;
    readonly files: WorkspaceFiles | null;
    readonly plotBrief: PlotPipelineBriefPort | null;
    readonly now: () => number;
}

export class WritingPipelineCore implements WritingPipelineService {
    readonly #commits = new Map<string, DraftCommittedReceipt>();
    readonly #runChapters = new Map<string, {readonly chapterId: string; readonly preset: WritingPresetId}>();
    readonly #disposers: Array<() => void> = [];

    constructor(private readonly options: WritingPipelineCoreOptions) {
        this.#registerFlows();
    }

    dispose(): void {
        for (const dispose of this.#disposers.splice(0)) dispose();
    }

    async start(input: StartWritingInput): Promise<WritingOutcome<FlowRunSummary>> {
        const preset: WritingPresetId = input.preset ?? "fast_single";
        const maxRounds =
            preset === "fast_single"
                ? 0
                : Math.min(WRITING_REVIEW_HARD_CAP, Math.max(0, input.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS));

        const precheck = this.#precheckModelsAndSlots(input.contractOverrides, preset, maxRounds, input.explicitReviewerRole);
        if (!precheck.ok) return precheck;

        const flowId = preset === "fast_single" || maxRounds === 0 ? FAST_WRITING_FLOW_ID : QUALITY_WRITING_FLOW_ID;
        const durability = flowId === FAST_WRITING_FLOW_ID ? "ephemeral-stream" : "durable";
        const maxCalls = flowId === FAST_WRITING_FLOW_ID ? 2 : 1 + maxRounds * 8;

        const started = await this.options.workflow.start({
            flow: flowId,
            project: input.project,
            requestId: input.requestId,
            concurrencyKey: `writing:chapter:${input.chapterId}`,
            durability,
            limits: {calls: maxCalls, cost: null},
            origin: input.origin,
            input: {
                chapterId: input.chapterId,
                chapterPath: input.chapterPath,
                outline: input.outline,
                targetWords: input.targetWords ?? 3000,
                maxRounds,
                contractOverrides: (input.contractOverrides ?? {}) as unknown as JsonValue,
                explicitReviewerRole: input.explicitReviewerRole ?? null,
                lockedParagraphTexts: [...(input.lockedParagraphTexts ?? [])],
            },
        });
        if (!started.ok) return this.#mapFlowFailure(started);
        this.#runChapters.set(started.value.run, {chapterId: input.chapterId, preset});
        return okWriting(started.value);
    }

    async refineFromSnapshot(input: RefineFromSnapshotInput): Promise<WritingOutcome<FlowRunSummary>> {
        const maxRounds = Math.min(
            WRITING_REVIEW_HARD_CAP,
            Math.max(1, input.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS),
        );
        const precheck = this.#precheckModelsAndSlots(input.contractOverrides, "quality_review", maxRounds, input.explicitReviewerRole);
        if (!precheck.ok) return precheck;

        const loaded = await this.inspectSnapshot(input.project, input.sourceRunId, input.snapshotId);
        if (!loaded.ok) return loaded;
        if (!loaded.value.snapshot.gate.hardPassed) {
            return failWriting("hard-gate-failed", `snapshot "${input.snapshotId}" did not pass deterministic hard gate`);
        }

        const started = await this.options.workflow.start({
            flow: REFINE_SNAPSHOT_FLOW_ID,
            project: input.project,
            requestId: input.requestId,
            concurrencyKey: `writing:chapter:${input.chapterId}`,
            durability: "durable",
            limits: {calls: maxRounds * 8, cost: null},
            input: {
                chapterId: input.chapterId,
                chapterPath: input.chapterPath,
                outline: input.outline,
                targetWords: input.targetWords ?? 3000,
                maxRounds,
                initialText: loaded.value.snapshot.text,
                initialSnapshotId: loaded.value.snapshot.snapshotId,
                contractOverrides: (input.contractOverrides ?? {}) as unknown as JsonValue,
                explicitReviewerRole: input.explicitReviewerRole ?? null,
                lockedParagraphTexts: [...(input.lockedParagraphTexts ?? [])],
            },
        });
        if (!started.ok) return this.#mapFlowFailure(started);
        this.#runChapters.set(started.value.run, {chapterId: input.chapterId, preset: "quality_review"});
        return okWriting(started.value);
    }

    async commitDraft(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>> {
        const resolvedProject = await this.#resolveProjectId(input.project);
        if (!resolvedProject.ok) return resolvedProject;
        const projectId = resolvedProject.value;

        const loaded = await this.inspectSnapshot(projectId, input.runId, input.snapshotId);
        if (!loaded.ok) return loaded;
        const {snapshot} = loaded.value;
        if (!snapshot.gate.hardPassed) {
            return failWriting("hard-gate-failed", `snapshot "${input.snapshotId}" failed deterministic hard gate and cannot be committed`);
        }

        if (input.mode === "record_editor_save") {
            // 路径一（绑定编辑器单次 closeHistory 事务写入后登记回执）：不重复写文件，仅核对落盘哈希一致后签发凭据。
            if (input.savedBytesHash === undefined || input.savedBytesHash !== snapshot.contentHash) {
                return failWriting("baseline-changed", "savedBytesHash does not match the selected candidate snapshot contentHash");
            }
            const receipt: DraftCommittedReceipt = {
                commitId: `commit_${randomUUID()}`,
                project: projectId,
                runId: input.runId,
                chapterId: input.chapterId,
                chapterPath: input.chapterPath,
                snapshotId: snapshot.snapshotId,
                savedBytesHash: input.savedBytesHash,
                writerMode: "editor_transaction",
                historyGroupId: null,
                committedAt: new Date(this.options.now()).toISOString(),
            };
            this.#commits.set(receipt.commitId, receipt);
            return okWriting(receipt);
        }

        // 路径二（跨页/后台受控文件提交）：核对磁盘基线哈希（偏离则报 baseline-changed 绝不盲写），带操作分组单点写入并由 history.latest 认领。
        const expectedBaselineHash = input.expectedBaselineHash;
        if (expectedBaselineHash === undefined) {
            return failWriting("write-failed", "expectedBaselineHash is required for server_file_commit");
        }
        const files = this.options.files;
        if (files === null) {
            return failWriting("write-failed", "workspaceFiles service is not available");
        }
        const address = `projects://${projectId}/${input.chapterPath.replace(/^\/+/u, "")}`;
        const current = await files.read(address);
        if (!current.ok && current.code !== "not-found") {
            return failWriting("write-failed", `${current.code}: ${current.detail}`);
        }
        if (expectedBaselineHash === "absent") {
            if (current.ok) {
                return failWriting("baseline-changed", "expected absent chapter file, but file already exists on disk");
            }
        } else {
            if (!current.ok || current.value.baseline.hash !== expectedBaselineHash) {
                return failWriting("baseline-changed", "chapter baseline hash on disk has diverged from drafting baseline");
            }
        }

        const title = input.groupTitle ?? `写作管线定稿（${snapshot.label}）`;
        const written = await files.group({title}, async (scoped, group) => {
            const res = await scoped.write(address, snapshot.text, {
                expect: expectedBaselineHash === "absent" ? "absent" : {hash: expectedBaselineHash},
                createParents: true,
            });
            return {res, groupId: group.id};
        });

        if (!written.res.ok) {
            if (written.res.code === "conflict") {
                return failWriting("baseline-changed", written.res.detail);
            }
            return failWriting("write-failed", `${written.res.code}: ${written.res.detail}`);
        }

        const receipt: DraftCommittedReceipt = {
            commitId: `commit_${randomUUID()}`,
            project: projectId,
            runId: input.runId,
            chapterId: input.chapterId,
            chapterPath: input.chapterPath,
            snapshotId: snapshot.snapshotId,
            savedBytesHash: written.res.value.baseline.hash,
            writerMode: "server_grouped_file",
            historyGroupId: written.groupId,
            committedAt: new Date(this.options.now()).toISOString(),
        };
        this.#commits.set(receipt.commitId, receipt);
        return okWriting(receipt);
    }

    async verifyCommitStatus(
        project: string,
        commitId: string,
    ): Promise<WritingOutcome<{readonly commit: DraftCommittedReceipt; readonly stale: boolean}>> {
        const resolvedProject = await this.#resolveProjectId(project);
        if (!resolvedProject.ok) return resolvedProject;
        const commit = this.#commits.get(commitId);
        if (commit === undefined || commit.project !== resolvedProject.value) {
            return failWriting("unknown-commit", `no commit "${commitId}" in this project`);
        }
        const stale = await this.#isCommitStale(commit);
        return okWriting({commit, stale});
    }

    async triggerPostVerify(input: PostVerifyInput): Promise<WritingOutcome<WriteAfterVerify>> {
        const status = await this.verifyCommitStatus(input.project, input.commitId);
        if (!status.ok) return status;
        if (status.value.stale) {
            return failWriting("commit-stale", "chapter file was modified or reverted after commit; re-confirm on current text");
        }
        const {commit} = status.value;
        const candidateExtractions: CandidateExtraction[] = [];

        if (input.extractCandidates === true) {
            const loaded = await this.inspectSnapshot(commit.project, commit.runId, commit.snapshotId);
            if (loaded.ok) {
                const {snapshot} = loaded.value;
                for (const span of snapshot.paragraphs.slice(0, 3)) {
                    const quote = snapshot.text.slice(span.startOffset, Math.min(span.endOffset, span.startOffset + 60)).trim();
                    if (quote !== "") {
                        candidateExtractions.push({
                            id: `cand_${span.paraId}`,
                            summary: `章节 ${commit.chapterId} 已落盘段落候选事实（待作者经 canon 预览确认后发布）`,
                            quote,
                            paraId: span.paraId,
                        });
                    }
                }
            }
        }

        return okWriting({
            commit,
            stale: false,
            plotChecksTriggered: false,
            candidateExtractions,
        });
    }

    async executeToolAction(
        input:
            | ({readonly action: "start"} & StartWritingInput)
            | {readonly action: "status" | "stop"; readonly project: string; readonly runId: string},
    ): Promise<WritingOutcome<WritingToolReceipt>> {
        if (input.action === "start") {
            const started = await this.start(input);
            if (!started.ok) return started;
            return okWriting(this.#toToolReceipt("start", started.value, input.chapterId, input.preset ?? "fast_single"));
        }

        const resolvedProject = await this.#resolveProjectId(input.project);
        if (!resolvedProject.ok) return resolvedProject;
        const found = await this.options.workflow.get(input.runId);
        if (!found.ok || found.value.summary.project !== resolvedProject.value) {
            return failWriting("unknown-run", `no writing run ${input.runId} in this project`);
        }

        const summary =
            input.action === "stop"
                ? await this.options.workflow.stop(input.runId)
                : ({ok: true, value: found.value.summary} as const);
        if (!summary.ok) return this.#mapFlowFailure(summary);
        const meta = this.#runChapters.get(input.runId);
        return okWriting(this.#toToolReceipt(input.action, summary.value, meta?.chapterId ?? "unknown", meta?.preset));
    }

    async inspectSnapshot(
        project: string,
        runId: string,
        snapshotId: string,
    ): Promise<WritingOutcome<{readonly snapshot: DraftSnapshot; readonly verdict: ReviewVerdict | null}>> {
        const resolvedProject = await this.#resolveProjectId(project);
        if (!resolvedProject.ok) return resolvedProject;
        const found = await this.options.workflow.get(runId);
        if (!found.ok || found.value.summary.project !== resolvedProject.value) {
            return failWriting("unknown-run", `no run ${runId} in project`);
        }

        let fullText = "";
        let cursor: number | null = 0;
        let metadata: StoredSnapshotMetadata | null = null;
        let ref: FlowRunSummary["snapshots"][number] | null = null;

        while (cursor !== null) {
            const page = await this.options.workflow.readSnapshot({
                run: runId,
                snapshotId,
                offsetChars: cursor,
            });
            if (!page.ok) {
                return page.code === "unknown-snapshot"
                    ? failWriting("unknown-snapshot", page.detail)
                    : failWriting("store-unavailable", page.detail);
            }
            ref = page.value.snapshot;
            fullText += page.value.slice;
            if (metadata === null && page.value.metadata !== undefined && page.value.metadata !== null) {
                metadata = page.value.metadata as unknown as StoredSnapshotMetadata;
            }
            cursor = page.value.nextOffsetChars;
        }

        if (ref === null) {
            return failWriting("unknown-snapshot", `no snapshot ${snapshotId}`);
        }
        if (metadata !== null && metadata.snapshot !== undefined) {
            return okWriting({snapshot: {...metadata.snapshot, text: fullText}, verdict: metadata.verdict ?? null});
        }
        const paragraphs = buildParagraphSpans(fullText);
        return okWriting({
            snapshot: {
                snapshotId: ref.snapshotId,
                parentSnapshotId: ref.parentSnapshotId,
                round: ref.round,
                label: ref.label,
                contentHash: ref.contentHash,
                text: fullText,
                paragraphs,
                gate: evaluateDeterministicHardGate({text: fullText, stopReason: "stop"}),
                createdAt: ref.createdAt,
            },
            verdict: null,
        });
    }

    /* ---------- 流程定义与步骤实现 ---------- */

    #registerFlows(): void {
        const prepareStep = {
            kind: "read" as const,
            run: async (rawInput: JsonValue, ctx: Parameters<FlowDefinition["steps"][string]["run"]>[1]): Promise<JsonValue> => {
                const input = rawInput as {
                    readonly chapterId: string;
                    readonly chapterPath: string;
                    readonly outline: string;
                    readonly targetWords: number;
                    readonly contractOverrides?: ContractOverrides;
                    readonly explicitReviewerRole?: string | null;
                    readonly lockedParagraphTexts?: readonly string[];
                };
                return await ctx.withBook(async (projectId) => {
                    const resolved = await this.options.projects.resolve(projectId);
                    if (!resolved.ok || resolved.value === null) {
                        throw new FlowError("project-unavailable", `no project ${projectId}`);
                    }
                    const assets = await readNarrowWritingAssets({
                        projectRoot: resolved.value.path,
                        chapterId: input.chapterId,
                        renderTarget: input.contractOverrides?.renderTarget,
                    });
                    const plotBrief =
                        this.options.plotBrief === null
                            ? null
                            : await this.options.plotBrief.fetchPipelineBrief({
                                project: projectId,
                                chapter: input.chapterId,
                                outline: input.outline,
                                targetWords: input.targetWords,
                            });

                    const styleTags = normalizeAndValidateStyleSlots(
                        input.contractOverrides?.style ?? assets.defaultStyles,
                    );
                    const slots: ChapterSlots = {
                        mode: "EXPAND",
                        genre: input.contractOverrides?.genre ?? assets.genre,
                        style: styleTags,
                        pace: input.contractOverrides?.pace ?? "MEDIUM",
                        dialogue: input.contractOverrides?.dialogue ?? "BALANCED",
                        humor: input.contractOverrides?.humor ?? 0,
                        adherence: input.contractOverrides?.adherence ?? "BALANCED",
                    };
                    const contract: ChapterContract = {
                        slots,
                        ...(input.contractOverrides?.beatRole === undefined ? {} : {beatRole: input.contractOverrides.beatRole}),
                        invariants: (plotBrief?.invariants ?? []).map((inv) => ({
                            id: inv.id,
                            kind: inv.kind,
                            statement: inv.statement,
                            ...(inv.forbiddenTerms === undefined ? {} : {forbiddenTerms: [...inv.forbiddenTerms]}),
                        })),
                    };
                    const reviewerRoles =
                        input.explicitReviewerRole !== undefined && input.explicitReviewerRole !== null
                            ? [input.explicitReviewerRole]
                            : ["fast", "main"];

                    const prepared: PreparedContextPayload = {
                        chapterId: input.chapterId,
                        chapterPath: input.chapterPath,
                        outline: input.outline,
                        targetWords: input.targetWords,
                        ...(input.contractOverrides?.endingAnchor === undefined
                            ? {}
                            : {endingAnchor: input.contractOverrides.endingAnchor}),
                        contract,
                        styleSpec: assets.styleSpec,
                        charterSummary: assets.charterSummary,
                        pipelineBriefText: plotBrief?.text ?? "",
                        aiNotes: assets.aiNotes,
                        reviewerRoles,
                        lockedParagraphTexts: input.lockedParagraphTexts ?? [],
                    };
                    return prepared as unknown as JsonValue;
                });
            },
        };

        const writeDraftStep = {
            kind: "model" as const,
            run: async (rawPrepared: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const prepared = rawPrepared as unknown as PreparedContextPayload;
                const writerRole = ctx.resolveRole(["main"]);
                if (!writerRole.ok) throw new FlowError(writerRole.code);

                const compiled = compileWriterPrompt({
                    contract: prepared.contract,
                    styleSpec: prepared.styleSpec,
                    charterSummary: prepared.charterSummary,
                    pipelineBriefText: prepared.pipelineBriefText,
                    outline: prepared.outline,
                    aiNotes: prepared.aiNotes,
                    targetWords: prepared.targetWords,
                    endingAnchor: prepared.endingAnchor,
                    maxContextWindow: writerRole.info.contextWindow,
                });
                const budget = computeWriterModelBudget(
                    writerRole.info,
                    compiled.system.length + compiled.user.length,
                );

                const reply = await ctx.generate({
                    role: "main",
                    cacheScope: "writer",
                    system: compiled.system,
                    user: compiled.user,
                    maxTokens: budget.maxTokens,
                    disableReasoning: budget.disableReasoning,
                    effort: budget.effort,
                    returnOnLength: true,
                    stream: {channel: "prose", round: 0, stripThinkTags: true},
                });

                const lockedSet = new Set(prepared.lockedParagraphTexts);
                const paragraphs = buildParagraphSpans(reply.text, lockedSet);
                const gate = evaluateDeterministicHardGate({
                    text: reply.text,
                    stopReason: reply.stopReason,
                    thinkLeakFromStream: reply.thinkLeak,
                    endingAnchor: prepared.endingAnchor,
                    targetWords: prepared.targetWords,
                });
                const contentHash = sha256Hex(reply.text);
                const snapshotId = `${ctx.run}:v0`;
                const snapshot: DraftSnapshot = {
                    snapshotId,
                    parentSnapshotId: null,
                    round: 0,
                    label: "v0",
                    contentHash,
                    text: reply.text,
                    paragraphs,
                    gate,
                    createdAt: new Date(this.options.now()).toISOString(),
                };

                await ctx.putSnapshot({
                    snapshotId,
                    parentSnapshotId: null,
                    round: 0,
                    label: "v0",
                    content: reply.text,
                    contentHash,
                    gatePassed: gate.hardPassed,
                    status: gate.hardPassed ? "ready" : "rolled_back",
                    metadata: {snapshot: {...snapshot, text: ""}, verdict: null} as unknown as JsonValue,
                });

                if (!gate.hardPassed) {
                    const reasons: string[] = [];
                    if (!gate.stopReasonOk) reasons.push(`stopReason=${gate.stopReason}`);
                    if (gate.thinkLeak) reasons.push("thinkLeak");
                    if (!gate.rep12Ok) reasons.push(`rep12=${String(gate.rep12)}`);
                    if (gate.periodicLoop) reasons.push("periodicLoop");
                    if (!gate.endingAnchorOk) reasons.push("endingAnchor");
                    throw new FlowError("hard-gate-failed", `v0 failed deterministic hard gate (${reasons.join(", ")})`);
                }
                return snapshot as unknown as JsonValue;
            },
        };

        const plotRulerStep = {
            kind: "model" as const,
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {prepared, snapshot} = rawInput as unknown as {
                    readonly prepared: PreparedContextPayload;
                    readonly snapshot: DraftSnapshot;
                };
                const compiled = compilePlotRulerPrompt({
                    invariants: prepared.contract.invariants,
                    pipelineBriefText: prepared.pipelineBriefText,
                    outline: prepared.outline,
                    text: snapshot.text,
                    paragraphs: snapshot.paragraphs,
                });
                try {
                    const reply = await ctx.generate({
                        roles: prepared.reviewerRoles,
                        cacheScope: "plot-ruler",
                        system: compiled.system,
                        user: compiled.user,
                        maxTokens: RULER_MAX_TOKENS,
                        answer: {description: "交回剧情承重墙审校结果", schema: PlotRulerAnswerSchema},
                    });
                    if (reply.answer === null || typeof reply.answer !== "object" || Array.isArray(reply.answer)) {
                        return {status: "invalid" as RulerStatus, violations: [], spanIssues: []};
                    }
                    const ans = reply.answer as {
                        invariantViolations?: unknown[];
                        spanIssues?: unknown[];
                    };
                    return {
                        status: "complete" as RulerStatus,
                        violations: (ans.invariantViolations ?? []) as JsonValue[],
                        spanIssues: (ans.spanIssues ?? []) as JsonValue[],
                    };
                } catch (error) {
                    if (error instanceof FlowError && error.code === "limit-reached") throw error;
                    return {status: "unavailable" as RulerStatus, violations: [], spanIssues: []};
                }
            },
        };

        const styleRulerStep = {
            kind: "model" as const,
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {prepared, snapshot} = rawInput as unknown as {
                    readonly prepared: PreparedContextPayload;
                    readonly snapshot: DraftSnapshot;
                };
                const compiled = compileStyleRulerPrompt({
                    slots: prepared.contract.slots,
                    styleSpec: prepared.styleSpec,
                    text: snapshot.text,
                    paragraphs: snapshot.paragraphs,
                });
                try {
                    const reply = await ctx.generate({
                        roles: prepared.reviewerRoles,
                        cacheScope: "style-ruler",
                        system: compiled.system,
                        user: compiled.user,
                        maxTokens: RULER_MAX_TOKENS,
                        answer: {description: "交回文风与去 AI 味审校结果", schema: StyleRulerAnswerSchema},
                    });
                    if (reply.answer === null || typeof reply.answer !== "object" || Array.isArray(reply.answer)) {
                        return {status: "invalid" as RulerStatus, spanIssues: [], keepSpans: []};
                    }
                    const ans = reply.answer as {spanIssues?: unknown[]; keepSpans?: unknown[]};
                    return {
                        status: "complete" as RulerStatus,
                        spanIssues: (ans.spanIssues ?? []) as JsonValue[],
                        keepSpans: (ans.keepSpans ?? []) as JsonValue[],
                    };
                } catch (error) {
                    if (error instanceof FlowError && error.code === "limit-reached") throw error;
                    return {status: "unavailable" as RulerStatus, spanIssues: [], keepSpans: []};
                }
            },
        };

        const tuneAndPatchStep = {
            kind: "model" as const,
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {prepared, baseSnapshot, verdict, round} = rawInput as unknown as {
                    readonly prepared: PreparedContextPayload;
                    readonly baseSnapshot: DraftSnapshot;
                    readonly verdict: ReviewVerdict;
                    readonly round: number;
                };

                for (const v of verdict.invariantViolations) {
                    if (!v.quoteVerified) continue;
                    ctx.emitFinding({
                        round,
                        findingId: v.id,
                        severity: v.severity,
                        category: "plot_invariant",
                        verified: true,
                        summary: v.summary,
                    });
                }
                for (const s of verdict.spanIssues) {
                    if (!s.quoteVerified) continue;
                    ctx.emitFinding({
                        round,
                        findingId: s.id,
                        severity: s.severity,
                        category: s.category,
                        verified: true,
                        summary: s.summary,
                    });
                }

                const clustered = clusterTuneWindows({
                    text: baseSnapshot.text,
                    paragraphs: baseSnapshot.paragraphs,
                    verdict,
                });
                const manualConflicts = [...verdict.manualConflicts, ...clustered.skippedConflicts];
                if (clustered.windows.length === 0) {
                    return {
                        patched: false,
                        manualConflicts,
                        snapshot: baseSnapshot,
                    } as unknown as JsonValue;
                }

                const acceptedPatches: AcceptedWindowPatch[] = [];
                for (const win of clustered.windows) {
                    const replacement = await this.#tuneSingleWindowWithKeepCheck(ctx, prepared, win, manualConflicts);
                    if (replacement !== null && replacement !== win.selectionText) {
                        acceptedPatches.push({
                            startOffset: win.startOffset,
                            endOffset: win.endOffset,
                            replacement,
                        });
                    }
                }

                if (acceptedPatches.length === 0) {
                    return {
                        patched: false,
                        manualConflicts,
                        snapshot: baseSnapshot,
                    } as unknown as JsonValue;
                }

                const patchedText = applyWindowPatchesReverse(baseSnapshot.text, acceptedPatches);
                const lockedSet = new Set(prepared.lockedParagraphTexts);
                const nextParagraphs = buildParagraphSpans(patchedText, lockedSet);
                const nextGate = evaluateDeterministicHardGate({
                    text: patchedText,
                    stopReason: "stop",
                    endingAnchor: prepared.endingAnchor,
                    targetWords: prepared.targetWords,
                });
                const nextSnapshot: DraftSnapshot = {
                    snapshotId: `${ctx.run}:v${String(round)}`,
                    parentSnapshotId: baseSnapshot.snapshotId,
                    round,
                    label: `v${String(round)}`,
                    contentHash: sha256Hex(patchedText),
                    text: patchedText,
                    paragraphs: nextParagraphs,
                    gate: nextGate,
                    createdAt: new Date(this.options.now()).toISOString(),
                };

                return {
                    patched: true,
                    manualConflicts,
                    snapshot: nextSnapshot,
                } as unknown as JsonValue;
            },
        };

        const commitRoundSnapshotStep = {
            kind: "read" as const,
            run: async (rawInput: JsonValue, ctx: Parameters<FlowDefinition["steps"][string]["run"]>[1]): Promise<JsonValue> => {
                const {snapshot, verdict, regressed, finalNeedsReview} = rawInput as unknown as {
                    readonly snapshot: DraftSnapshot;
                    readonly verdict: ReviewVerdict | null;
                    readonly regressed: boolean;
                    readonly finalNeedsReview: boolean;
                };
                const status = regressed || !snapshot.gate.hardPassed
                    ? "rolled_back"
                    : finalNeedsReview
                        ? "needs_review"
                        : "ready";
                await ctx.putSnapshot({
                    snapshotId: snapshot.snapshotId,
                    parentSnapshotId: snapshot.parentSnapshotId,
                    round: snapshot.round,
                    label: snapshot.label,
                    content: snapshot.text,
                    contentHash: snapshot.contentHash,
                    gatePassed: snapshot.gate.hardPassed && !regressed,
                    status,
                    metadata: {snapshot: {...snapshot, text: ""}, verdict} as unknown as JsonValue,
                });
                return {status};
            },
        };

        const runDualRulersAndVerify = async (
            flow: Parameters<FlowDefinition["run"]>[0],
            prepared: PreparedContextPayload,
            snapshot: DraftSnapshot,
            round: number,
        ): Promise<ReviewVerdict> => {
            const [plotRes, styleRes] = await flow.all([
                () => flow.step<{status: RulerStatus; violations: Array<Record<string, unknown>>; spanIssues: Array<Record<string, unknown>>}>(
                    "plotRuler",
                    {prepared, snapshot} as unknown as JsonValue,
                ),
                () => flow.step<{status: RulerStatus; spanIssues: Array<Record<string, unknown>>; keepSpans: Array<Record<string, unknown>>}>(
                    "styleRuler",
                    {prepared, snapshot} as unknown as JsonValue,
                ),
            ]);

            const raw: RawRulerOutput = {
                plotRulerStatus: plotRes.status,
                styleRulerStatus: styleRes.status,
                rawViolations: plotRes.violations.map((v, idx) => ({
                    id: `r${String(round)}_pv_${String(idx + 1)}`,
                    invariantId: String(v.invariantId ?? ""),
                    severity: (v.severity as "blocker" | "major" | "minor") ?? "major",
                    kind: (v.kind as "positive_conflict" | "missing_fact") ?? "positive_conflict",
                    ...(typeof v.paraId === "string" ? {paraId: v.paraId} : {}),
                    ...(typeof v.quote === "string" ? {quote: v.quote} : {}),
                    summary: String(v.summary ?? ""),
                    fixInstruction: String(v.fixInstruction ?? ""),
                })),
                rawSpanIssues: [...plotRes.spanIssues, ...styleRes.spanIssues].map((s, idx) => ({
                    id: `r${String(round)}_si_${String(idx + 1)}`,
                    category: String(s.category ?? "style"),
                    severity: (s.severity as "blocker" | "major" | "minor") ?? "minor",
                    paraId: String(s.paraId ?? ""),
                    quote: String(s.quote ?? ""),
                    summary: String(s.summary ?? ""),
                    fixInstruction: String(s.fixInstruction ?? ""),
                })),
                rawKeepSpans: styleRes.keepSpans.map((k, idx) => ({
                    id: `r${String(round)}_ks_${String(idx + 1)}`,
                    paraId: String(k.paraId ?? ""),
                    quote: String(k.quote ?? ""),
                    reason: String(k.reason ?? ""),
                })),
            };

            return buildAuthoritativeReviewVerdict({
                round,
                text: snapshot.text,
                paragraphs: snapshot.paragraphs,
                invariants: prepared.contract.invariants,
                raw,
            });
        };

        const executeReviewLoop = async (
            flow: Parameters<FlowDefinition["run"]>[0],
            prepared: PreparedContextPayload,
            initialSnapshot: DraftSnapshot,
            maxRounds: number,
        ): Promise<{readonly activeSnapshotId: string; readonly stopReason: string}> => {
            let cachedVerdict: ReviewVerdict | null = null;

            const loopResult = await runBoundedLoop<DraftSnapshot, ReviewVerdict>({
                initialSnapshot,
                maxRounds,
                hardCap: WRITING_REVIEW_HARD_CAP,
                executeRound: async ({round, currentSnapshot}) => {
                    flow.phase("review");
                    const verdict =
                        cachedVerdict !== null && cachedVerdict.round === round
                            ? cachedVerdict
                            : await runDualRulersAndVerify(flow, prepared, currentSnapshot, round);

                    // 任一启用尺未核全：不自动升版，直接交作者裁决。
                    if (verdict.coverage === "incomplete") {
                        await flow.step("commitRoundSnapshot", {
                            snapshot: currentSnapshot,
                            verdict,
                            regressed: false,
                            finalNeedsReview: true,
                        } as unknown as JsonValue);
                        return {snapshot: currentSnapshot, report: verdict, converged: true};
                    }

                    // 无实锤 blocker：立即收敛早停！
                    if (verdict.blockerCount === 0) {
                        await flow.step("commitRoundSnapshot", {
                            snapshot: currentSnapshot,
                            verdict,
                            regressed: false,
                            finalNeedsReview: verdict.manualConflicts.length > 0,
                        } as unknown as JsonValue);
                        return {snapshot: currentSnapshot, report: verdict, converged: true};
                    }

                    flow.phase("tune");
                    const tuned = await flow.step<{
                        readonly patched: boolean;
                        readonly manualConflicts: readonly string[];
                        readonly snapshot: DraftSnapshot;
                    }>("tuneAndPatch", {
                        prepared,
                        baseSnapshot: currentSnapshot,
                        verdict,
                        round,
                    } as unknown as JsonValue);

                    if (!tuned.patched) {
                        const updatedVerdict: ReviewVerdict = {...verdict, manualConflicts: [...tuned.manualConflicts]};
                        await flow.step("commitRoundSnapshot", {
                            snapshot: currentSnapshot,
                            verdict: updatedVerdict,
                            regressed: false,
                            finalNeedsReview: true,
                        } as unknown as JsonValue);
                        return {snapshot: currentSnapshot, report: updatedVerdict, converged: true};
                    }

                    const candidateSnapshot = tuned.snapshot;
                    // 修补后先过确定性硬门：硬门失败立即自动回滚至上一合规快照！
                    if (!candidateSnapshot.gate.hardPassed) {
                        await flow.step("commitRoundSnapshot", {
                            snapshot: candidateSnapshot,
                            verdict: null,
                            regressed: true,
                            finalNeedsReview: false,
                        } as unknown as JsonValue);
                        return {snapshot: candidateSnapshot, report: verdict, converged: false, regressed: true};
                    }

                    // 末版同尺增量复核：严查是否出现新 blocker 或 blocker 数未严格下降（振荡）！
                    flow.phase("reverify");
                    const postVerdict = await runDualRulersAndVerify(flow, prepared, candidateSnapshot, round + 1);
                    const beforeBlockers = verifiedBlockerSignatures(verdict);
                    const afterBlockers = verifiedBlockerSignatures(postVerdict);
                    let introducedNewBlocker = false;
                    for (const sig of afterBlockers) {
                        if (!beforeBlockers.has(sig)) {
                            introducedNewBlocker = true;
                            break;
                        }
                    }

                    const regressed =
                        postVerdict.coverage === "incomplete"
                        || introducedNewBlocker
                        || postVerdict.blockerCount >= verdict.blockerCount;

                    if (regressed) {
                        await flow.step("commitRoundSnapshot", {
                            snapshot: candidateSnapshot,
                            verdict: postVerdict,
                            regressed: true,
                            finalNeedsReview: false,
                        } as unknown as JsonValue);
                        return {snapshot: candidateSnapshot, report: postVerdict, converged: false, regressed: true};
                    }

                    cachedVerdict = postVerdict;
                    const converged = postVerdict.blockerCount === 0;
                    const reachedCapWithIssues = !converged && round === maxRounds;
                    await flow.step("commitRoundSnapshot", {
                        snapshot: candidateSnapshot,
                        verdict: {
                            ...postVerdict,
                            manualConflicts: [...tuned.manualConflicts, ...postVerdict.manualConflicts],
                        },
                        regressed: false,
                        finalNeedsReview: reachedCapWithIssues || tuned.manualConflicts.length > 0,
                    } as unknown as JsonValue);

                    return {
                        snapshot: candidateSnapshot,
                        report: postVerdict,
                        converged,
                    };
                },
            });

            return {
                activeSnapshotId: loopResult.activeSnapshot.snapshotId,
                stopReason: loopResult.stopReason,
            };
        };

        const fastFlow: FlowDefinition = {
            id: FAST_WRITING_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "章节极速起草", "en-US": "Fast Chapter Draft"},
            defaultDurability: "ephemeral-stream",
            defaultMaxCalls: 2,
            phases: {
                prepare: {"zh-CN": "备料", "en-US": "Preparing"},
                write: {"zh-CN": "起草初稿", "en-US": "Drafting"},
            },
            asks: {},
            steps: {prepare: prepareStep, writeDraft: writeDraftStep},
            run: async (flow, input) => {
                flow.phase("prepare");
                const prepared = await flow.step<JsonValue>("prepare", input);
                flow.phase("write");
                const v0 = await flow.step<DraftSnapshot & JsonValue>("writeDraft", prepared);
                return {activeSnapshotId: v0.snapshotId, stopReason: "zero_rounds"};
            },
        };

        const qualityFlow: FlowDefinition = {
            id: QUALITY_WRITING_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "章节精修起草", "en-US": "Quality Reviewed Chapter Draft"},
            defaultDurability: "durable",
            defaultMaxCalls: 17,
            phases: {
                prepare: {"zh-CN": "备料", "en-US": "Preparing"},
                write: {"zh-CN": "起草初稿", "en-US": "Drafting"},
                review: {"zh-CN": "双尺审校", "en-US": "Dual-ruler review"},
                tune: {"zh-CN": "局部精修", "en-US": "Span patching"},
                reverify: {"zh-CN": "增量复核", "en-US": "Re-verifying"},
            },
            asks: {},
            steps: {
                prepare: prepareStep,
                writeDraft: writeDraftStep,
                plotRuler: plotRulerStep,
                styleRuler: styleRulerStep,
                tuneAndPatch: tuneAndPatchStep,
                commitRoundSnapshot: commitRoundSnapshotStep,
            },
            run: async (flow, input) => {
                const typed = input as {readonly maxRounds?: number};
                flow.phase("prepare");
                const preparedRaw = await flow.step<JsonValue>("prepare", input);
                const prepared = preparedRaw as unknown as PreparedContextPayload;
                flow.phase("write");
                const v0Raw = await flow.step<JsonValue>("writeDraft", preparedRaw);
                const v0 = v0Raw as unknown as DraftSnapshot;
                const maxRounds = Math.min(
                    WRITING_REVIEW_HARD_CAP,
                    Math.max(1, typed.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS),
                );
                return (await executeReviewLoop(flow, prepared, v0, maxRounds)) as unknown as JsonValue;
            },
        };

        const refineSnapshotFlow: FlowDefinition = {
            id: REFINE_SNAPSHOT_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "既有初稿精修", "en-US": "Refine Existing Snapshot"},
            defaultDurability: "durable",
            defaultMaxCalls: 16,
            phases: {
                prepare: {"zh-CN": "备料", "en-US": "Preparing"},
                review: {"zh-CN": "双尺审校", "en-US": "Dual-ruler review"},
                tune: {"zh-CN": "局部精修", "en-US": "Span patching"},
                reverify: {"zh-CN": "增量复核", "en-US": "Re-verifying"},
            },
            asks: {},
            steps: {
                prepare: prepareStep,
                seedInitialSnapshot: {
                    kind: "read",
                    run: async (rawInput, ctx) => {
                        const {initialText, lockedParagraphTexts} = rawInput as {
                            readonly initialText: string;
                            readonly lockedParagraphTexts: readonly string[];
                        };
                        const paragraphs = buildParagraphSpans(initialText, new Set(lockedParagraphTexts));
                        const gate = evaluateDeterministicHardGate({text: initialText, stopReason: "stop"});
                        const contentHash = sha256Hex(initialText);
                        const snapshotId = `${ctx.run}:v0`;
                        const snapshot: DraftSnapshot = {
                            snapshotId,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            contentHash,
                            text: initialText,
                            paragraphs,
                            gate,
                            createdAt: new Date(this.options.now()).toISOString(),
                        };
                        await ctx.putSnapshot({
                            snapshotId,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: initialText,
                            contentHash,
                            gatePassed: gate.hardPassed,
                            status: "ready",
                            metadata: {snapshot: {...snapshot, text: ""}, verdict: null} as unknown as JsonValue,
                        });
                        return snapshot as unknown as JsonValue;
                    },
                },
                plotRuler: plotRulerStep,
                styleRuler: styleRulerStep,
                tuneAndPatch: tuneAndPatchStep,
                commitRoundSnapshot: commitRoundSnapshotStep,
            },
            run: async (flow, input) => {
                const typed = input as {
                    readonly initialText: string;
                    readonly maxRounds?: number;
                    readonly lockedParagraphTexts?: readonly string[];
                };
                flow.phase("prepare");
                const preparedRaw = await flow.step<JsonValue>("prepare", input);
                const prepared = preparedRaw as unknown as PreparedContextPayload;
                const seededRaw = await flow.step<JsonValue>("seedInitialSnapshot", {
                    initialText: typed.initialText,
                    lockedParagraphTexts: typed.lockedParagraphTexts ?? [],
                } as unknown as JsonValue);
                const v0 = seededRaw as unknown as DraftSnapshot;
                const maxRounds = Math.min(
                    WRITING_REVIEW_HARD_CAP,
                    Math.max(1, typed.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS),
                );
                return (await executeReviewLoop(flow, prepared, v0, maxRounds)) as unknown as JsonValue;
            },
        };

        this.#disposers.push(
            this.options.workflow.register(fastFlow),
            this.options.workflow.register(qualityFlow),
            this.options.workflow.register(refineSnapshotFlow),
        );
    }

    async #tuneSingleWindowWithKeepCheck(
        ctx: ModelStepContext,
        prepared: PreparedContextPayload,
        win: TuneWindow,
        manualConflicts: string[],
    ): Promise<string | null> {
        let missingOnRetry: readonly string[] | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
            const compiled = compileTuneWindowPrompt({
                slots: prepared.contract.slots,
                styleSpec: prepared.styleSpec,
                invariants: prepared.contract.invariants,
                window: win,
                missingKeepQuotesOnRetry: missingOnRetry,
            });
            const reply = await ctx.generate({
                role: "main",
                cacheScope: "tune",
                system: compiled.system,
                user: compiled.user,
                maxTokens: TUNE_MAX_TOKENS,
                answer: {description: "交回局部窗口修补后的正文", schema: TuneWindowAnswerSchema},
            });

            const rawReplacement =
                reply.answer !== null && typeof reply.answer === "object" && !Array.isArray(reply.answer) && typeof (reply.answer as {replacement?: unknown}).replacement === "string"
                    ? ((reply.answer as {replacement: string}).replacement)
                    : reply.text;
            const cleaned = rawReplacement.trim();
            if (cleaned === "") return null;

            const keepCheck = verifyWindowKeepSpans(cleaned, win.requiredKeepQuotes);
            if (keepCheck.ok) {
                return cleaned;
            }
            missingOnRetry = keepCheck.missingQuotes;
        }

        // 重试 1 次仍弄丢 keepSpans：放弃该窗口补丁，100% 保留原段并标待人工处理。
        manualConflicts.push(
            `窗口 ${win.windowId} 修补后丢失高光保留句（${(missingOnRetry ?? []).join("、")}），已自动保留原段`,
        );
        return null;
    }

    #precheckModelsAndSlots(
        overrides: ContractOverrides | undefined,
        preset: WritingPresetId,
        maxRounds: number,
        explicitReviewerRole: string | undefined,
    ): WritingOutcome<null> {
        try {
            if (overrides?.style !== undefined) {
                normalizeAndValidateStyleSlots(overrides.style);
            }
        } catch (error) {
            if (error instanceof FlowError) {
                return failWriting(error.code as WritingFailureCode, error.detail);
            }
            throw error;
        }

        const port = this.options.models;
        if (port === null) return failWriting("no-model", "models service is not available");

        const settings = {model: null, effort: null, approvalMode: "ask" as const, readOnly: true};
        const writerRes = port.resolve({settings, purpose: "background", profile: QUALITY_WRITING_FLOW_ID, role: "main"});
        if (!writerRes.ok) {
            return failWriting(writerRes.code as WritingFailureCode, `writer role "main" unavailable: ${writerRes.code}`);
        }
        try {
            computeWriterModelBudget(writerRes.info, 4000);
        } catch (error) {
            if (error instanceof FlowError) {
                return failWriting(error.code as WritingFailureCode, error.detail);
            }
            throw error;
        }

        if (preset === "quality_review" && maxRounds > 0) {
            const reviewerChain = explicitReviewerRole !== undefined ? [explicitReviewerRole] : ["fast", "main"];
            let reviewerOk = false;
            let lastCode: WritingFailureCode = "role-unbound";
            for (const role of reviewerChain) {
                const res = port.resolve({settings, purpose: "background", profile: QUALITY_WRITING_FLOW_ID, role});
                if (res.ok) {
                    reviewerOk = true;
                    break;
                }
                lastCode = res.code as WritingFailureCode;
            }
            if (!reviewerOk) {
                return failWriting(lastCode, `reviewer role (${reviewerChain.join(" -> ")}) unavailable: ${lastCode}`);
            }
        }

        return okWriting(null);
    }

    async #isCommitStale(commit: DraftCommittedReceipt): Promise<boolean> {
        const files = this.options.files;
        if (files === null) return false;
        const address = `projects://${commit.project}/${commit.chapterPath.replace(/^\/+/u, "")}`;
        const read = await files.read(address);
        if (!read.ok) return true;
        return read.value.baseline.hash !== commit.savedBytesHash;
    }

    async #resolveProjectId(reference: string): Promise<WritingOutcome<string>> {
        const resolved = await this.options.projects.resolve(reference);
        if (!resolved.ok) return failWriting("project-unavailable", resolved.detail);
        if (resolved.value === null) return failWriting("project-unavailable", `no project ${reference}`);
        return okWriting(resolved.value.id);
    }

    #mapFlowFailure(failure: Extract<FlowOutcome<never>, {readonly ok: false}>): WritingOutcome<never> {
        const mapped: WritingFailureCode =
            failure.code === "already-active"
            || failure.code === "request-conflict"
            || failure.code === "unknown-run"
            || failure.code === "unknown-snapshot"
            || failure.code === "project-unavailable"
            || failure.code === "store-unavailable"
                ? failure.code
                : "store-unavailable";
        return failWriting(mapped, failure.detail, failure.run);
    }

    #toToolReceipt(
        action: "start" | "status" | "stop",
        summary: FlowRunSummary,
        chapterId: string,
        preset?: WritingPresetId,
    ): WritingToolReceipt {
        const snapshotLabels = summary.snapshots.filter((s) => s.gatePassed).map((s) => s.label);
        const rawText = `章节 ${chapterId} 写作管线（${summary.state}）：已生成合规候选 [${snapshotLabels.join(", ") || "无"}]，等待作者在稿纸审阅采纳。`;
        const summaryText = rawText.length <= TOOL_SUMMARY_MAX_BYTES ? rawText : `${rawText.slice(0, TOOL_SUMMARY_MAX_BYTES)}…`;
        return {
            action,
            runId: summary.run,
            chapterId,
            state: summary.state,
            ...(preset === undefined ? {} : {preset}),
            snapshotLabels,
            selectedSnapshotId: summary.selectedSnapshotId,
            summaryText,
        };
    }
}
