/**
 * `nbook.writing` 敏捷写作管线核心编排器（docs/specs/writing/pipeline.md 输出 1–12）：
 * - Level 0（`fast_single`）：走 `ephemeral-stream` 零多步账本直出快路径，过 `DeterministicHardGate` 产出 `v0` 快照；
 * - Level 1（`quality_review` / `refineFromSnapshot`）：默认 1 轮、硬顶 2 轮有界循环；
 *   先过 0 Token 硬门，再并行跑剧情承重墙尺与去 AI 味文风尺（默认 `["fast", "main"]` 单模型开箱友好回退），
 *   宿主纯代码核销引文唯一性，同一底稿邻段聚类（`<= 4` 段）送入 `Tune`（`ADHERENCE=STRICT`），
 *   纯代码逐字核验 `keepSpans` 存活（丢失至多重试 1 次，仍丢则保留原段）并倒序无损拼回（保留段首全角缩进），
 *   最后执行修补后硬门 + 同尺增量复核（硬门失败、出现新 blocker 或未严格减少则标为 `rolled_back` 并自动回退上一合规快照）；
 * - 账本瘦身：各 `durable` 步骤入参仅传递轻量 `{snapshotId, round, phase}` 引用，大文本全部存放在内容寻址快照表与外置大值仓；
 * - 单一写者落稿（严格核对运行绑定章节、运行完成终态、`selectedSnapshotId` 一致性及 `rolled_back` 禁写，支持 `history.latest` 整组撤回）与显式触发 `Write-After-Verify`。
 */

import {createHash, randomUUID} from "node:crypto";
import {join} from "node:path";

import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";
import {Value} from "typebox/value";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import type {PipelineInvariant} from "nbook/plugins/plot/shared/contracts";
import {FlowError} from "nbook/plugins/workflow/shared/contracts";
import type {
    FlowCatalogMetadata,
    FlowDefinition,
    FlowOutcome,
    FlowRunSummary,
    JsonValue,
    ModelStepContext,
    StepContext,
    WorkflowCandidateSnapshotRef,
    WorkflowHost,
    WorkflowStageUnit,
} from "nbook/plugins/workflow/shared/contracts";
import type {ProjectsService} from "nbook/shared/projects";
import {markdownBodyOffset} from "nbook/shared/prose-spans";

import {
    ContractOverridesSchema,
    WRITING_REVIEW_DEFAULT_ROUNDS,
    WRITING_REVIEW_HARD_CAP,
} from "../shared/contracts";
import type {
    CandidateExtraction,
    ChapterContract,
    ChapterSlots,
    CommitDraftInput,
    ContractOverrides,
    CommittedDraft,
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
import {WritingCommitStore} from "./commit-store";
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
const MAX_ACTIVE_PREPARED_CACHE = 64;

export interface PlotPipelineBriefPort {
    fetchPipelineBrief(input: {
        readonly project: string;
        readonly chapter: string;
        readonly outline: string;
        readonly targetWords: number;
    }): Promise<{readonly text: string; readonly invariants: readonly PipelineInvariant[]} | null>;
}

interface FlowStartPayload {
    readonly chapterId: string;
    readonly chapterPath: string;
    readonly outline: string;
    readonly targetWords: number;
    readonly maxRounds?: number;
    readonly sourceRunId?: string;
    readonly sourceSnapshotId?: string;
    readonly contractOverrides?: ContractOverrides;
    readonly explicitReviewerRole?: string | null;
    readonly lockedParagraphTexts?: readonly string[];
}

interface PreparedContextPayload {
    readonly runId: string;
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

/** 步骤间传递的轻量快照句柄（避免在 `workflow_runs.journal_json` 的步骤 `params` 中重复内联整章正文）。 */
interface SnapshotHandle {
    readonly runId: string;
    readonly projectId: string;
    readonly snapshotId: string;
    readonly contentHash: string;
    readonly round: number;
    readonly label: string;
}

interface StoredSnapshotMetadata {
    readonly snapshot: DraftSnapshot;
    readonly verdict: ReviewVerdict | null;
}

function sha256Hex(text: string | Uint8Array): string {
    return createHash("sha256").update(text).digest("hex");
}

/**
 * 规范化章节相对路径并拦截路径穿越或内部状态目录写入：
 * 统一分隔符为 `/`，剥除前导 `/`，拒绝空路径、`.`/`..` 段以及 `.nbook`/`.git` 前缀。
 */
export function normalizeChapterRelativePath(rawPath: string): string | null {
    const normalized = rawPath.trim().replace(/\\/gu, "/").replace(/^\/+/u, "").replace(/\/+/gu, "/");
    if (normalized === "") return null;
    const segments = normalized.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) return null;
    if (segments[0] === ".nbook" || segments[0] === ".git") return null;
    return normalized;
}

function failWriting<T>(code: WritingFailureCode, detail: string, run?: string): WritingOutcome<T> {
    return {ok: false, code, detail, ...(run === undefined ? {} : {run})};
}

function okWriting<T>(value: T): WritingOutcome<T> {
    return {ok: true, value};
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
}

export interface WritingPipelineCoreOptions {
    readonly workflow: WorkflowHost;
    readonly projects: ProjectsService;
    readonly models: ModelPort | null;
    readonly files: WorkspaceFiles | null;
    readonly plotBrief: PlotPipelineBriefPort | null;
    readonly stateRoot?: string;
    readonly now: () => number;
}

export class WritingPipelineCore implements WritingPipelineService {
    readonly #commitStore: WritingCommitStore;
    readonly #runChapters = new Map<string, {readonly chapterId: string; readonly preset: WritingPresetId}>();
    readonly #preparedByRun = new Map<string, PreparedContextPayload>();
    readonly #pendingSnapshots = new Map<string, DraftSnapshot>();
    readonly #stagedRoundVerdicts = new Map<string, ReviewVerdict>();
    readonly #stagedCommitVerdicts = new Map<string, ReviewVerdict | null>();
    readonly #disposers: Array<() => void> = [];
    readonly #commitListeners = new Set<(project: string) => void>();

    constructor(private readonly options: WritingPipelineCoreOptions) {
        const dbPath = options.stateRoot === undefined ? null : join(options.stateRoot, "writing", "commits.sqlite");
        this.#commitStore = new WritingCommitStore(dbPath);
        this.#registerFlows();
    }

    dispose(): void {
        for (const dispose of this.#disposers.splice(0)) dispose();
        this.#preparedByRun.clear();
        this.#pendingSnapshots.clear();
        this.#stagedRoundVerdicts.clear();
        this.#stagedCommitVerdicts.clear();
        this.#commitListeners.clear();
        this.#commitStore.close();
    }

    /** 这部作品里已经写进正文的运行，各取最近一次提交。 */
    committedDrafts(projectId: string): readonly CommittedDraft[] {
        return this.#commitStore.latestByRun(projectId);
    }

    projectIdOf(reference: string): Promise<WritingOutcome<string>> {
        return this.#resolveProjectId(reference);
    }

    /** 有一稿写进了正文；给的是作品 id。 */
    onCommitted(listener: (project: string) => void): () => void {
        this.#commitListeners.add(listener);
        return () => this.#commitListeners.delete(listener);
    }

    #recordCommit(receipt: DraftCommittedReceipt, nowMs: number): void {
        this.#commitStore.save(receipt, nowMs);
        for (const listener of this.#commitListeners) listener(receipt.project);
    }

    async start(input: StartWritingInput): Promise<WritingOutcome<FlowRunSummary>> {
        const normalizedPath = normalizeChapterRelativePath(input.chapterPath);
        if (normalizedPath === null) {
            return failWriting("project-unavailable", `invalid chapterPath: ${input.chapterPath}`);
        }
        const preset: WritingPresetId = input.preset ?? "fast_single";
        const maxRounds =
            preset === "fast_single"
                ? 0
                : Math.min(WRITING_REVIEW_HARD_CAP, Math.max(0, input.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS));

        const precheck = this.#precheckModelsAndSlots(
            input.contractOverrides,
            preset,
            maxRounds,
            input.explicitReviewerRole,
            input.outline.length,
        );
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
                chapterPath: normalizedPath,
                outline: input.outline,
                targetWords: input.targetWords ?? 3000,
                maxRounds,
                contractOverrides: (input.contractOverrides ?? {}) as unknown as JsonValue,
                explicitReviewerRole: input.explicitReviewerRole ?? null,
                lockedParagraphTexts: [...(input.lockedParagraphTexts ?? [])],
            },
        });
        if (!started.ok) return this.#mapFlowFailure(started);
        setBoundedMap(this.#runChapters, started.value.run, {chapterId: input.chapterId, preset}, MAX_ACTIVE_PREPARED_CACHE);
        return okWriting(started.value);
    }

    async refineFromSnapshot(input: RefineFromSnapshotInput): Promise<WritingOutcome<FlowRunSummary>> {
        const normalizedPath = normalizeChapterRelativePath(input.chapterPath);
        if (normalizedPath === null) {
            return failWriting("project-unavailable", `invalid chapterPath: ${input.chapterPath}`);
        }
        const maxRounds = Math.min(
            WRITING_REVIEW_HARD_CAP,
            Math.max(1, input.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS),
        );
        const precheck = this.#precheckModelsAndSlots(
            input.contractOverrides,
            "quality_review",
            maxRounds,
            input.explicitReviewerRole,
            input.outline.length,
        );
        if (!precheck.ok) return precheck;

        const loaded = await this.inspectSnapshot(input.project, input.sourceRunId, input.snapshotId);
        if (!loaded.ok) return loaded;
        if (!loaded.value.ref.gatePassed || loaded.value.ref.status === "rolled_back" || !loaded.value.snapshot.gate.hardPassed) {
            return failWriting(
                "hard-gate-failed",
                `snapshot "${input.snapshotId}" failed hard gate or was rolled back (${loaded.value.ref.status})`,
            );
        }

        // 仅写入轻量来源快照引用，不在运行入参或步骤入参中内联拷贝整章正文。
        const started = await this.options.workflow.start({
            flow: REFINE_SNAPSHOT_FLOW_ID,
            project: input.project,
            requestId: input.requestId,
            concurrencyKey: `writing:chapter:${input.chapterId}`,
            durability: "durable",
            limits: {calls: maxRounds * 8, cost: null},
            input: {
                chapterId: input.chapterId,
                chapterPath: normalizedPath,
                outline: input.outline,
                targetWords: input.targetWords ?? 3000,
                maxRounds,
                sourceRunId: input.sourceRunId,
                sourceSnapshotId: loaded.value.snapshot.snapshotId,
                contractOverrides: (input.contractOverrides ?? {}) as unknown as JsonValue,
                explicitReviewerRole: input.explicitReviewerRole ?? null,
                lockedParagraphTexts: [...(input.lockedParagraphTexts ?? [])],
            },
        });
        if (!started.ok) return this.#mapFlowFailure(started);
        setBoundedMap(this.#runChapters, started.value.run, {chapterId: input.chapterId, preset: "quality_review"}, MAX_ACTIVE_PREPARED_CACHE);
        return okWriting(started.value);
    }

    async commitDraft(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>> {
        const resolvedProject = await this.#resolveProjectId(input.project);
        if (!resolvedProject.ok) return resolvedProject;
        const projectId = resolvedProject.value;

        const requestedPath = normalizeChapterRelativePath(input.chapterPath);
        if (requestedPath === null) {
            return failWriting("write-failed", `invalid chapterPath: ${input.chapterPath}`);
        }

        // 1. 读取持久运行记录，强制校验运行归属作品、绑定目标章节路径、运行完成终态与已选快照一致性。
        const foundRun = await this.options.workflow.get(input.runId);
        if (!foundRun.ok || foundRun.value.summary.project !== projectId) {
            return failWriting("unknown-run", `no run ${input.runId} in project`);
        }
        const {summary, input: persistedInput} = foundRun.value;
        const bound = extractBoundChapter(persistedInput);
        if (
            bound === null
            || bound.chapterId !== input.chapterId
            || bound.chapterPath !== requestedPath
        ) {
            return failWriting(
                "write-failed",
                `commitDraft target (${input.chapterId} / ${requestedPath}) does not match run-bound chapter (${String(bound?.chapterId)} / ${String(bound?.chapterPath)})`,
            );
        }
        if (summary.state !== "completed") {
            return failWriting(
                "write-failed",
                `run "${input.runId}" is still "${summary.state}"; call workflow select to lock a snapshot and stop background execution before committing`,
            );
        }
        if (summary.selectedSnapshotId !== null && summary.selectedSnapshotId !== input.snapshotId) {
            return failWriting(
                "write-failed",
                `run "${input.runId}" already locked selectedSnapshotId "${summary.selectedSnapshotId}", cannot commit "${input.snapshotId}"`,
            );
        }

        // 2. 强制核对宿主快照引用层与快照硬门层均通过且未被复核退化回滚（阻断 rolled_back 废稿绕过落盘）。
        const loaded = await this.inspectSnapshot(projectId, input.runId, input.snapshotId);
        if (!loaded.ok) return loaded;
        const {ref, snapshot} = loaded.value;
        if (!ref.gatePassed || ref.status === "rolled_back" || !snapshot.gate.hardPassed) {
            return failWriting(
                "hard-gate-failed",
                `snapshot "${input.snapshotId}" failed hard gate or was rolled back (${ref.status}) and cannot be committed`,
            );
        }

        const nowMs = this.options.now();
        if (input.mode === "record_editor_save") {
            // 路径一（绑定编辑器单次 closeHistory 事务写入后登记回执）：不重复写文件，仅核对落盘哈希一致后签发持久凭据。
            if (input.savedBytesHash === undefined || input.savedBytesHash !== snapshot.contentHash) {
                return failWriting("baseline-changed", "savedBytesHash does not match the selected candidate snapshot contentHash");
            }
            const receipt: DraftCommittedReceipt = {
                commitId: `commit_${randomUUID()}`,
                project: projectId,
                runId: input.runId,
                chapterId: input.chapterId,
                chapterPath: requestedPath,
                snapshotId: snapshot.snapshotId,
                savedBytesHash: input.savedBytesHash,
                writerMode: "editor_transaction",
                historyGroupId: null,
                committedAt: new Date(nowMs).toISOString(),
            };
            this.#recordCommit(receipt, nowMs);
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
        const address = `projects://${projectId}/${requestedPath}`;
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

        // 候选只有正文：章节开头的属性（标题、状态、标签）不归模型写，原样留下；候选自己带了一份就按候选的。
        const before = current.ok ? new TextDecoder("utf-8", {ignoreBOM: true}).decode(current.value.bytes) : "";
        const head = before.slice(0, markdownBodyOffset(before));
        const text = head !== "" && markdownBodyOffset(snapshot.text) === 0 ? head + snapshot.text : snapshot.text;
        const title = input.groupTitle ?? `写作管线定稿（${snapshot.label}）`;
        const written = await files.group({title}, async (scoped, group) => {
            const res = await scoped.write(address, text, {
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
            chapterPath: requestedPath,
            snapshotId: snapshot.snapshotId,
            savedBytesHash: written.res.value.baseline.hash,
            writerMode: "server_grouped_file",
            historyGroupId: written.groupId,
            committedAt: new Date(nowMs).toISOString(),
        };
        this.#recordCommit(receipt, nowMs);
        return okWriting(receipt);
    }

    async verifyCommitStatus(
        project: string,
        commitId: string,
    ): Promise<WritingOutcome<{readonly commit: DraftCommittedReceipt; readonly stale: boolean}>> {
        const resolvedProject = await this.#resolveProjectId(project);
        if (!resolvedProject.ok) return resolvedProject;
        const commit = this.#commitStore.get(commitId);
        if (commit === null || commit.project !== resolvedProject.value) {
            return failWriting("unknown-commit", `no commit "${commitId}" in this project`);
        }
        const stale = await this.#isCommitStale(commit);
        return okWriting({commit, stale});
    }

    /**
     * 显式触发定稿后校验与候选提取（绝不静默直写 `nb-canon`）：
     * Phase 1 在核验 `commit-stale === false` 后返回段落锚点预览候选桩（`plotChecksTriggered: false`），
     * Phase 3 接入 `nb-canon` 候选抽取模型与世界预览确认面板。
     */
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
        const persistedBound = extractBoundChapter(found.value.input);
        return okWriting(
            this.#toToolReceipt(
                input.action,
                summary.value,
                meta?.chapterId ?? persistedBound?.chapterId ?? "unknown",
                meta?.preset,
            ),
        );
    }

    async inspectSnapshot(
        project: string,
        runId: string,
        snapshotId: string,
    ): Promise<WritingOutcome<{
        readonly ref: WorkflowCandidateSnapshotRef;
        readonly snapshot: DraftSnapshot;
        readonly verdict: ReviewVerdict | null;
    }>> {
        const resolvedProject = await this.#resolveProjectId(project);
        if (!resolvedProject.ok) return resolvedProject;
        const found = await this.options.workflow.get(runId);
        if (!found.ok || found.value.summary.project !== resolvedProject.value) {
            return failWriting("unknown-run", `no run ${runId} in project`);
        }

        let fullText = "";
        let cursor: number | null = 0;
        let metadata: StoredSnapshotMetadata | null = null;
        let ref: WorkflowCandidateSnapshotRef | null = null;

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
            return okWriting({
                ref,
                snapshot: {...metadata.snapshot, text: fullText},
                verdict: metadata.verdict ?? null,
            });
        }
        const paragraphs = buildParagraphSpans(fullText);
        return okWriting({
            ref,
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

    /* ---------- 轻量引用上下文与快照加载（防 journal_json 膨胀） ---------- */

    async #buildPreparedFromFlowInput(runId: string, projectId: string, input: FlowStartPayload): Promise<PreparedContextPayload> {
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

        return {
            runId,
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
    }

    async #ensurePreparedInStep(ctx: StepContext): Promise<PreparedContextPayload> {
        const cached = this.#preparedByRun.get(ctx.run);
        if (cached !== undefined) return cached;
        const found = await this.options.workflow.get(ctx.run);
        if (!found.ok || found.value.input === null || typeof found.value.input !== "object") {
            throw new FlowError("unknown-run", `cannot load flow input for run ${ctx.run}`);
        }
        const rawInput = found.value.input as unknown as FlowStartPayload;
        const built = await ctx.withBook((projectId) => this.#buildPreparedFromFlowInput(ctx.run, projectId, rawInput));
        setBoundedMap(this.#preparedByRun, ctx.run, built, MAX_ACTIVE_PREPARED_CACHE);
        return built;
    }

    async #loadSnapshotForStep(projectId: string, runId: string, snapshotId: string): Promise<DraftSnapshot> {
        const pending = this.#pendingSnapshots.get(snapshotId);
        if (pending !== undefined) return pending;
        const loaded = await this.inspectSnapshot(projectId, runId, snapshotId);
        if (!loaded.ok) {
            throw new FlowError(loaded.code === "unknown-snapshot" ? "unknown-snapshot" : "store-unavailable", loaded.detail);
        }
        return loaded.value.snapshot;
    }

    /* ---------- 流程定义与步骤实现 ---------- */

    #registerFlows(): void {
        const prepareStep = {
            kind: "read" as const,
            label: "备料与保密围栏",
            stageId: "prepare",
            redactPreview: true,
            run: async (_rawInput: JsonValue, ctx: StepContext): Promise<JsonValue> => {
                // 由 nb-workflow 将返回值单次锁存外置到 SqliteValueStore（state_json 仅存 ~80B ValueRef），
                // 保证暂停/限额/崩溃重启后即使作品子进程处于 stopped 无租约态，resume 重放也能精确还原同一份 invariants 与文风快照。
                const prepared = await this.#ensurePreparedInStep(ctx);
                return prepared as unknown as JsonValue;
            },
        };

        const writeDraftStep = {
            kind: "model" as const,
            label: "起草初稿",
            actorTag: "写手",
            stageId: "draft",
            run: async (_rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const prepared = await this.#ensurePreparedInStep(ctx);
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
                    artifactKind: "chapter_draft",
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
                const handle: SnapshotHandle = {
                    runId: ctx.run,
                    projectId: ctx.project,
                    snapshotId,
                    contentHash,
                    round: 0,
                    label: "v0",
                };
                return handle as unknown as JsonValue;
            },
        };

        const plotRulerStep = {
            kind: "model" as const,
            label: "剧情承重墙尺",
            actorTag: "剧情尺",
            stageId: "dual-rulers",
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {snapshotId} = rawInput as {readonly snapshotId: string};
                const [prepared, snapshot] = await Promise.all([
                    this.#ensurePreparedInStep(ctx),
                    this.#loadSnapshotForStep(ctx.project, ctx.run, snapshotId),
                ]);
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
            label: "文风去 AI 味尺",
            actorTag: "文风尺",
            stageId: "dual-rulers",
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {snapshotId} = rawInput as {readonly snapshotId: string};
                const [prepared, snapshot] = await Promise.all([
                    this.#ensurePreparedInStep(ctx),
                    this.#loadSnapshotForStep(ctx.project, ctx.run, snapshotId),
                ]);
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
            label: "局部修补",
            actorTag: "局部修补",
            stageId: "patch",
            run: async (rawInput: JsonValue, ctx: ModelStepContext): Promise<JsonValue> => {
                const {baseSnapshotId, round} = rawInput as {
                    readonly baseSnapshotId: string;
                    readonly round: number;
                };
                const [prepared, baseSnapshot] = await Promise.all([
                    this.#ensurePreparedInStep(ctx),
                    this.#loadSnapshotForStep(ctx.project, ctx.run, baseSnapshotId),
                ]);
                const verdict = this.#stagedRoundVerdicts.get(`${ctx.run}:r${String(round)}`);
                if (verdict === undefined) {
                    throw new FlowError("step-failed", `missing staged review verdict for ${ctx.run} round ${String(round)}`);
                }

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
                        candidate: null,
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
                        candidate: null,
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
                setBoundedMap(this.#pendingSnapshots, nextSnapshot.snapshotId, nextSnapshot, MAX_ACTIVE_PREPARED_CACHE * 2);

                return {
                    patched: true,
                    manualConflicts,
                    candidate: nextSnapshot,
                } as unknown as JsonValue;
            },
        };

        const commitRoundSnapshotStep = {
            kind: "read" as const,
            label: "轮次快照定格",
            stageId: "settle",
            run: async (rawInput: JsonValue, ctx: StepContext): Promise<JsonValue> => {
                const {snapshotId, regressed, finalNeedsReview} = rawInput as {
                    readonly snapshotId: string;
                    readonly regressed: boolean;
                    readonly finalNeedsReview: boolean;
                };
                const snapshot = await this.#loadSnapshotForStep(ctx.project, ctx.run, snapshotId);
                const verdict = this.#stagedCommitVerdicts.get(snapshotId) ?? null;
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
                    artifactKind: "chapter_draft",
                    metadata: {snapshot: {...snapshot, text: ""}, verdict} as unknown as JsonValue,
                });
                this.#pendingSnapshots.delete(snapshotId);
                this.#stagedCommitVerdicts.delete(snapshotId);
                return {status};
            },
        };

        const runDualRulersAndVerify = async (
            flow: Parameters<FlowDefinition["run"]>[0],
            prepared: PreparedContextPayload,
            handle: SnapshotHandle,
            round: number,
            phase: "review" | "reverify",
        ): Promise<ReviewVerdict> => {
            const stageId = phase === "reverify" ? "verify" : "dual-rulers";
            const [plotRes, styleRes] = await flow.all(
                [
                    () => flow.step<{status: RulerStatus; violations: Array<Record<string, unknown>>; spanIssues: Array<Record<string, unknown>>}>(
                        "plotRuler",
                        {snapshotId: handle.snapshotId, round, phase},
                        {
                            label: phase === "reverify" ? "剧情尺复核" : "剧情承重墙尺",
                            actorTag: "剧情尺",
                            stageId,
                            branchKey: "plot-ruler",
                        },
                    ),
                    () => flow.step<{status: RulerStatus; spanIssues: Array<Record<string, unknown>>; keepSpans: Array<Record<string, unknown>>}>(
                        "styleRuler",
                        {snapshotId: handle.snapshotId, round, phase},
                        {
                            label: phase === "reverify" ? "文风尺复核" : "文风去 AI 味尺",
                            actorTag: "文风尺",
                            stageId,
                            branchKey: "style-ruler",
                        },
                    ),
                ],
                {
                    label: phase === "reverify" ? "双尺增量复核" : "双尺并行审校",
                    stageId,
                    branchLabels: ["plot-ruler", "style-ruler"],
                },
            );

            const snapshot = await this.#loadSnapshotForStep(handle.projectId, handle.runId, handle.snapshotId);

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

        const commitRound = async (
            flow: Parameters<FlowDefinition["run"]>[0],
            snapshotId: string,
            verdict: ReviewVerdict | null,
            regressed: boolean,
            finalNeedsReview: boolean,
        ): Promise<void> => {
            setBoundedMap(this.#stagedCommitVerdicts, snapshotId, verdict, MAX_ACTIVE_PREPARED_CACHE * 2);
            try {
                await flow.step("commitRoundSnapshot", {
                    snapshotId,
                    regressed,
                    finalNeedsReview,
                });
            } finally {
                this.#stagedCommitVerdicts.delete(snapshotId);
            }
        };

        const executeReviewLoop = async (
            flow: Parameters<FlowDefinition["run"]>[0],
            prepared: PreparedContextPayload,
            initialHandle: SnapshotHandle,
            maxRounds: number,
        ): Promise<{readonly activeSnapshotId: string; readonly stopReason: string}> => {
            let cachedVerdict: ReviewVerdict | null = null;

            try {
                const loopResult = await flow.loop<SnapshotHandle, ReviewVerdict>(
                    {
                        id: "review-loop",
                        label: "双尺审修循环",
                        maxRounds,
                        hardCap: WRITING_REVIEW_HARD_CAP,
                        loopKind: "reflect",
                        initialSnapshot: initialHandle,
                    },
                    async ({round, currentSnapshot}) => {
                        flow.phase("review");
                        const verdict =
                            cachedVerdict !== null && cachedVerdict.round === round
                                ? cachedVerdict
                                : await runDualRulersAndVerify(flow, prepared, currentSnapshot, round, "review");

                        // 任一启用尺未核全：不自动升版，直接交作者裁决。
                        if (verdict.coverage === "incomplete") {
                            await commitRound(flow, currentSnapshot.snapshotId, verdict, false, true);
                            return {snapshot: currentSnapshot, report: verdict, converged: true};
                        }

                        // 无实锤 blocker：立即收敛早停！
                        if (verdict.blockerCount === 0) {
                            await commitRound(flow, currentSnapshot.snapshotId, verdict, false, verdict.manualConflicts.length > 0);
                            return {snapshot: currentSnapshot, report: verdict, converged: true};
                        }

                        flow.phase("tune");
                        setBoundedMap(this.#stagedRoundVerdicts, `${currentSnapshot.runId}:r${String(round)}`, verdict, MAX_ACTIVE_PREPARED_CACHE * 2);
                        const tuned = await flow.step<{
                            readonly patched: boolean;
                            readonly manualConflicts: readonly string[];
                            readonly candidate: DraftSnapshot | null;
                        }>(
                            "tuneAndPatch",
                            {
                                baseSnapshotId: currentSnapshot.snapshotId,
                                round,
                            },
                            {label: "局部修补", actorTag: "局部修补", stageId: "patch"},
                        );
                        this.#stagedRoundVerdicts.delete(`${currentSnapshot.runId}:r${String(round)}`);

                        if (!tuned.patched || tuned.candidate === null) {
                            const updatedVerdict: ReviewVerdict = {...verdict, manualConflicts: [...tuned.manualConflicts]};
                            await commitRound(flow, currentSnapshot.snapshotId, updatedVerdict, false, true);
                            return {snapshot: currentSnapshot, report: updatedVerdict, converged: true};
                        }

                        // 即使在崩溃后重放完 tuneAndPatch、尚未执行 reverify 时，也把外置 ValueStore 还原出的候选快照装回待核表。
                        const candidateSnapshot = tuned.candidate;
                        setBoundedMap(this.#pendingSnapshots, candidateSnapshot.snapshotId, candidateSnapshot, MAX_ACTIVE_PREPARED_CACHE * 2);
                        const candidateHandle: SnapshotHandle = {
                            runId: currentSnapshot.runId,
                            projectId: currentSnapshot.projectId,
                            snapshotId: candidateSnapshot.snapshotId,
                            contentHash: candidateSnapshot.contentHash,
                            round: candidateSnapshot.round,
                            label: candidateSnapshot.label,
                        };

                        // 修补后先过确定性硬门：硬门失败立即自动回滚至上一合规快照！
                        if (!candidateSnapshot.gate.hardPassed) {
                            await commitRound(flow, candidateHandle.snapshotId, null, true, false);
                            // 留下的上一稿还带着这轮没修成的硬伤：标成要作者过目，不冒充审过了。
                            await commitRound(flow, currentSnapshot.snapshotId, verdict, false, true);
                            return {snapshot: candidateHandle, report: verdict, converged: false, regressed: true};
                        }

                        // 末版同尺增量复核：严查是否出现新 blocker 或 blocker 数未严格下降（振荡）！
                        flow.phase("reverify");
                        const postVerdict = await runDualRulersAndVerify(flow, prepared, candidateHandle, round + 1, "reverify");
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
                            await commitRound(flow, candidateHandle.snapshotId, postVerdict, true, false);
                            await commitRound(flow, currentSnapshot.snapshotId, verdict, false, true);
                            return {snapshot: candidateHandle, report: postVerdict, converged: false, regressed: true};
                        }

                        cachedVerdict = postVerdict;
                        const converged = postVerdict.blockerCount === 0;
                        const reachedCapWithIssues = !converged && round === maxRounds;
                        await commitRound(
                            flow,
                            candidateHandle.snapshotId,
                            {
                                ...postVerdict,
                                manualConflicts: [...tuned.manualConflicts, ...postVerdict.manualConflicts],
                            },
                            false,
                            reachedCapWithIssues || tuned.manualConflicts.length > 0,
                        );

                        return {
                            snapshot: candidateHandle,
                            report: postVerdict,
                            converged,
                            ...(!converged && round < maxRounds
                                ? {loopBackLabel: `回修第 ${String(round)}/${String(maxRounds)} 轮 · 剩 ${String(postVerdict.blockerCount)} 处硬伤`}
                                : {}),
                        };
                    },
                );

                return {
                    activeSnapshotId: loopResult.activeSnapshot.snapshotId,
                    stopReason: loopResult.stopReason,
                };
            } finally {
                this.#preparedByRun.delete(initialHandle.runId);
            }
        };

        const reviewLoopStage: WorkflowStageUnit = {
            type: "bounded_loop",
            id: "review-loop",
            label: "双尺审修循环",
            maxRounds: WRITING_REVIEW_HARD_CAP,
            loopKind: "reflect",
            body: [
                {
                    type: "parallel",
                    id: "dual-rulers",
                    label: "双尺并行审校",
                    branches: [
                        {type: "action", id: "plotRuler", label: "剧情承重墙尺", kind: "model", actorTag: "剧情尺"},
                        {type: "action", id: "styleRuler", label: "文风去 AI 味尺", kind: "model", actorTag: "文风尺"},
                    ],
                },
                {type: "action", id: "patch", label: "局部修补", kind: "model", actorTag: "局部修补"},
                {
                    type: "parallel",
                    id: "verify",
                    label: "增量复核与硬门",
                    branches: [
                        {type: "action", id: "plotRulerVerify", label: "剧情尺复核", kind: "model", actorTag: "剧情尺"},
                        {type: "action", id: "styleRulerVerify", label: "文风尺复核", kind: "model", actorTag: "文风尺"},
                    ],
                },
            ],
        };

        const writingStartInputSchema: Readonly<Record<string, unknown>> = {
            type: "object",
            properties: {
                chapterId: {type: "string", minLength: 1, description: "目标章节稳定 ID"},
                chapterPath: {type: "string", minLength: 1, description: "章节相对路径（如 chapters/ch01.md）"},
                outline: {type: "string", description: "本章细纲与节拍要点"},
                targetWords: {type: "integer", minimum: 100, maximum: 50_000, description: "目标字数（默认 3000）"},
                maxRounds: {type: "integer", minimum: 1, maximum: WRITING_REVIEW_HARD_CAP, description: "精修循环最大轮数（1..2）"},
            },
            required: ["chapterId", "chapterPath", "outline"],
            additionalProperties: true,
        };

        const prepareCatalogWritingStart = (
            preset: WritingPresetId,
        ): NonNullable<FlowCatalogMetadata["prepareStart"]> => async ({input}) => {
            if (input === null || typeof input !== "object" || Array.isArray(input)) {
                return {ok: false, code: "invalid-input", detail: "writing workflow input must be a JSON object"};
            }
            const raw = input as Record<string, unknown>;
            const chapterId = typeof raw.chapterId === "string" ? raw.chapterId.trim() : "";
            const chapterPathRaw = typeof raw.chapterPath === "string" ? raw.chapterPath : "";
            const outline = typeof raw.outline === "string" ? raw.outline : "";
            if (chapterId === "" || chapterPathRaw.trim() === "") {
                return {ok: false, code: "invalid-input", detail: "chapterId and chapterPath are required"};
            }
            const normalizedPath = normalizeChapterRelativePath(chapterPathRaw);
            if (normalizedPath === null) {
                return {ok: false, code: "invalid-input", detail: `invalid chapterPath: ${chapterPathRaw}`};
            }
            let targetWords = 3000;
            if (raw.targetWords !== undefined) {
                if (
                    typeof raw.targetWords !== "number"
                    || !Number.isSafeInteger(raw.targetWords)
                    || raw.targetWords < 100
                    || raw.targetWords > 50_000
                ) {
                    return {ok: false, code: "invalid-input", detail: "targetWords must be an integer in [100, 50000]"};
                }
                targetWords = raw.targetWords;
            }
            let maxRounds: number;
            if (preset === "fast_single") {
                maxRounds = 0;
            } else if (raw.maxRounds === undefined) {
                maxRounds = WRITING_REVIEW_DEFAULT_ROUNDS;
            } else if (
                typeof raw.maxRounds !== "number"
                || !Number.isSafeInteger(raw.maxRounds)
                || raw.maxRounds < 1
                || raw.maxRounds > WRITING_REVIEW_HARD_CAP
            ) {
                return {
                    ok: false,
                    code: "invalid-input",
                    detail: `maxRounds must be an integer in [1, ${String(WRITING_REVIEW_HARD_CAP)}]`,
                };
            } else {
                maxRounds = raw.maxRounds;
            }
            let contractOverrides: ContractOverrides | undefined;
            if (raw.contractOverrides !== undefined) {
                if (
                    raw.contractOverrides === null
                    || typeof raw.contractOverrides !== "object"
                    || Array.isArray(raw.contractOverrides)
                    || !Value.Check(ContractOverridesSchema, raw.contractOverrides)
                ) {
                    return {ok: false, code: "invalid-input", detail: "contractOverrides does not match ContractOverridesSchema"};
                }
                contractOverrides = raw.contractOverrides;
            }
            const explicitReviewerRole =
                typeof raw.explicitReviewerRole === "string" && raw.explicitReviewerRole.trim() !== ""
                    ? raw.explicitReviewerRole.trim()
                    : undefined;
            const lockedParagraphTexts = Array.isArray(raw.lockedParagraphTexts)
                ? raw.lockedParagraphTexts.filter((item): item is string => typeof item === "string")
                : [];

            const precheck = this.#precheckModelsAndSlots(
                contractOverrides,
                preset,
                maxRounds,
                explicitReviewerRole,
                outline.length,
            );
            if (!precheck.ok) {
                return {ok: false, code: "invalid-input", detail: `${precheck.code}: ${precheck.detail}`};
            }

            const durability = preset === "fast_single" ? "ephemeral-stream" : "durable";
            const maxCalls = preset === "fast_single" ? 2 : 1 + maxRounds * 8;
            return {
                ok: true,
                value: {
                    concurrencyKey: `writing:chapter:${chapterId}`,
                    durability,
                    limits: {calls: maxCalls, cost: null},
                    input: {
                        chapterId,
                        chapterPath: normalizedPath,
                        outline,
                        targetWords,
                        maxRounds,
                        contractOverrides: (contractOverrides ?? {}) as unknown as JsonValue,
                        explicitReviewerRole: explicitReviewerRole ?? null,
                        lockedParagraphTexts,
                    },
                },
            };
        };

        const fastFlow: FlowDefinition = {
            id: FAST_WRITING_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "章节极速起草", "en-US": "Fast Chapter Draft"},
            defaultDurability: "ephemeral-stream",
            defaultMaxCalls: 2,
            capabilities: {subagent: false, tool: false},
            catalog: {
                title: {"zh-CN": "章节极速起草（Level 0）", "en-US": "Fast Chapter Draft (Level 0)"},
                summary: "单次无会话模型流式直出整章初稿并过确定性硬门，产出未落盘候选快照 v0 供作者审阅采纳。",
                whenToUse: "需要快速起草一章完整正文初稿、不开启多轮审修时使用。",
                inputSchema: writingStartInputSchema,
                agentAccess: "approval",
                prepareStart: prepareCatalogWritingStart("fast_single"),
            },
            stages: [
                {type: "action", id: "prepare", label: "备料与保密围栏", kind: "deterministic"},
                {type: "action", id: "draft", label: "起草初稿", kind: "model", actorTag: "写手"},
                {type: "action", id: "hard_gate", label: "0-Token 硬门校验", kind: "deterministic"},
                {type: "action", id: "settle", label: "候选快照定格", kind: "deterministic"},
            ],
            phases: {
                prepare: {"zh-CN": "备料", "en-US": "Preparing"},
                write: {"zh-CN": "起草初稿", "en-US": "Drafting"},
            },
            asks: {},
            steps: {prepare: prepareStep, writeDraft: writeDraftStep},
            run: async (flow, input) => {
                const typed = input as {readonly chapterId: string};
                flow.phase("prepare");
                const prepared = await flow.step<PreparedContextPayload>("prepare", {chapterId: typed.chapterId});
                setBoundedMap(this.#preparedByRun, prepared.runId, prepared, MAX_ACTIVE_PREPARED_CACHE);
                try {
                    flow.phase("write");
                    const v0 = await flow.step<SnapshotHandle>("writeDraft", {round: 0});
                    return {activeSnapshotId: v0.snapshotId, stopReason: "zero_rounds"};
                } finally {
                    this.#preparedByRun.delete(prepared.runId);
                }
            },
        };

        const qualityFlow: FlowDefinition = {
            id: QUALITY_WRITING_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "章节精修起草", "en-US": "Quality Reviewed Chapter Draft"},
            defaultDurability: "durable",
            defaultMaxCalls: 17,
            capabilities: {subagent: false, tool: false},
            catalog: {
                title: {"zh-CN": "章节精修起草（Level 1）", "en-US": "Quality Reviewed Chapter Draft (Level 1)"},
                summary: "流式起草初稿并通过确定性硬门后，进入 1–2 轮剧情尺/文风尺并行审校、局部修补与增量复核回滚闭环，产出候选快照等待作者采纳。",
                whenToUse: "需要高质量成章并进行剧情承重墙与去 AI 味双尺审修时使用。",
                inputSchema: writingStartInputSchema,
                agentAccess: "approval",
                prepareStart: prepareCatalogWritingStart("quality_review"),
            },
            stages: [
                {type: "action", id: "prepare", label: "备料与保密围栏", kind: "deterministic"},
                {type: "action", id: "draft", label: "起草初稿", kind: "model", actorTag: "写手"},
                {type: "action", id: "hard_gate", label: "0-Token 硬门校验", kind: "deterministic"},
                reviewLoopStage,
                {type: "action", id: "settle", label: "候选快照定格", kind: "deterministic"},
            ],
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
                const typed = input as {readonly chapterId: string; readonly maxRounds?: number};
                flow.phase("prepare");
                const prepared = await flow.step<PreparedContextPayload>("prepare", {chapterId: typed.chapterId});
                setBoundedMap(this.#preparedByRun, prepared.runId, prepared, MAX_ACTIVE_PREPARED_CACHE);
                flow.phase("write");
                const v0 = await flow.step<SnapshotHandle>("writeDraft", {round: 0});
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
            capabilities: {subagent: false, tool: false},
            catalog: {
                title: {"zh-CN": "既有初稿前向精修", "en-US": "Refine Existing Draft Snapshot"},
                summary: "基于既有合格候选快照直接进入 1–2 轮双尺并行审校与邻段聚类局部修补，不重跑写手初稿。",
                whenToUse: "已有合格初稿快照（如 Level 0 v0）需要进一步双尺精修时使用。",
                inputSchema: {
                    type: "object",
                    properties: {
                        sourceRunId: {type: "string", minLength: 1},
                        sourceSnapshotId: {type: "string", minLength: 1},
                        chapterId: {type: "string", minLength: 1},
                        chapterPath: {type: "string", minLength: 1},
                        outline: {type: "string"},
                        targetWords: {type: "integer", minimum: 100, maximum: 50_000},
                        maxRounds: {type: "integer", minimum: 1, maximum: WRITING_REVIEW_HARD_CAP},
                    },
                    required: ["sourceRunId", "sourceSnapshotId", "chapterId", "chapterPath", "outline"],
                    additionalProperties: true,
                },
                agentAccess: "approval",
                prepareStart: async ({project, input}) => {
                    if (input === null || typeof input !== "object" || Array.isArray(input)) {
                        return {ok: false, code: "invalid-input", detail: "refine input must be a JSON object"};
                    }
                    const raw = input as Record<string, unknown>;
                    const sourceRunId = typeof raw.sourceRunId === "string" ? raw.sourceRunId.trim() : "";
                    const sourceSnapshotId = typeof raw.sourceSnapshotId === "string" ? raw.sourceSnapshotId.trim() : "";
                    if (sourceRunId === "" || sourceSnapshotId === "") {
                        return {ok: false, code: "invalid-input", detail: "sourceRunId and sourceSnapshotId are required"};
                    }
                    const base = await prepareCatalogWritingStart("quality_review")({
                        project,
                        requestId: "catalog-refine",
                        input,
                    });
                    if (!base.ok) return base;
                    const loaded = await this.inspectSnapshot(project, sourceRunId, sourceSnapshotId);
                    if (!loaded.ok) {
                        return {ok: false, code: "unknown-snapshot", detail: loaded.detail};
                    }
                    if (!loaded.value.ref.gatePassed || loaded.value.ref.status === "rolled_back" || !loaded.value.snapshot.gate.hardPassed) {
                        return {ok: false, code: "invalid-input", detail: `source snapshot "${sourceSnapshotId}" did not pass hard gate`};
                    }
                    const baseObj = base.value.input as Record<string, JsonValue>;
                    const maxRounds = Number(baseObj.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS);
                    return {
                        ok: true,
                        value: {
                            concurrencyKey: base.value.concurrencyKey,
                            durability: "durable",
                            limits: {calls: maxRounds * 8, cost: null},
                            input: {
                                ...baseObj,
                                sourceRunId,
                                sourceSnapshotId: loaded.value.snapshot.snapshotId,
                            },
                        },
                    };
                },
            },
            stages: [
                {type: "action", id: "prepare", label: "备料与保密围栏", kind: "deterministic"},
                {type: "action", id: "seed", label: "加载既有基稿", kind: "deterministic"},
                reviewLoopStage,
                {type: "action", id: "settle", label: "候选快照定格", kind: "deterministic"},
            ],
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
                    label: "加载既有基稿",
                    stageId: "seed",
                    run: async (rawInput, ctx) => {
                        const {sourceRunId, sourceSnapshotId} = rawInput as {
                            readonly sourceRunId: string;
                            readonly sourceSnapshotId: string;
                        };
                        const [prepared, loaded] = await Promise.all([
                            this.#ensurePreparedInStep(ctx),
                            this.inspectSnapshot(ctx.project, sourceRunId, sourceSnapshotId),
                        ]);
                        if (!loaded.ok) {
                            throw new FlowError("unknown-snapshot", loaded.detail);
                        }
                        if (!loaded.value.ref.gatePassed || loaded.value.ref.status === "rolled_back" || !loaded.value.snapshot.gate.hardPassed) {
                            throw new FlowError("hard-gate-failed", `source snapshot "${sourceSnapshotId}" did not pass gate`);
                        }
                        const initialText = loaded.value.snapshot.text;
                        const paragraphs = buildParagraphSpans(initialText, new Set(prepared.lockedParagraphTexts));
                        const gate = evaluateDeterministicHardGate({
                            text: initialText,
                            stopReason: "stop",
                            endingAnchor: prepared.endingAnchor,
                            targetWords: prepared.targetWords,
                        });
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
                            status: gate.hardPassed ? "ready" : "rolled_back",
                            artifactKind: "chapter_draft",
                            metadata: {snapshot: {...snapshot, text: ""}, verdict: null} as unknown as JsonValue,
                        });
                        if (!gate.hardPassed) {
                            throw new FlowError("hard-gate-failed", `source snapshot "${sourceSnapshotId}" failed deterministic hard gate`);
                        }
                        const handle: SnapshotHandle = {
                            runId: ctx.run,
                            projectId: ctx.project,
                            snapshotId,
                            contentHash,
                            round: 0,
                            label: "v0",
                        };
                        return handle as unknown as JsonValue;
                    },
                },
                plotRuler: plotRulerStep,
                styleRuler: styleRulerStep,
                tuneAndPatch: tuneAndPatchStep,
                commitRoundSnapshot: commitRoundSnapshotStep,
            },
            run: async (flow, input) => {
                const typed = input as {
                    readonly chapterId: string;
                    readonly sourceRunId: string;
                    readonly sourceSnapshotId: string;
                    readonly maxRounds?: number;
                };
                flow.phase("prepare");
                const prepared = await flow.step<PreparedContextPayload>("prepare", {chapterId: typed.chapterId});
                setBoundedMap(this.#preparedByRun, prepared.runId, prepared, MAX_ACTIVE_PREPARED_CACHE);
                const v0 = await flow.step<SnapshotHandle>("seedInitialSnapshot", {
                    sourceRunId: typed.sourceRunId,
                    sourceSnapshotId: typed.sourceSnapshotId,
                });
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
            // 仅剥除首尾换行与行尾半角空格，保留中文小说段首常用的两格全角缩进（\u3000\u3000）。
            const cleaned = rawReplacement.replace(/^(?:\r?\n)+|(?:\r?\n|[ \t])+$/gu, "");
            if (cleaned.trim() === "") return null;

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
        outlineLength: number,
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
            computeWriterModelBudget(writerRes.info, 4000 + outlineLength);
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
        const address = `projects://${commit.project}/${commit.chapterPath}`;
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

function extractBoundChapter(persistedInput: JsonValue): {
    readonly chapterId: string;
    readonly chapterPath: string;
} | null {
    if (persistedInput === null || typeof persistedInput !== "object" || Array.isArray(persistedInput)) {
        return null;
    }
    const obj = persistedInput as Record<string, unknown>;
    if (typeof obj.chapterId !== "string" || typeof obj.chapterPath !== "string") return null;
    const normalizedPath = normalizeChapterRelativePath(obj.chapterPath);
    if (normalizedPath === null) return null;
    return {chapterId: obj.chapterId, chapterPath: normalizedPath};
}
