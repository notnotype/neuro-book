/**
 * `nbook.writing` 敏捷写作管线核心编排器（docs/specs/writing/pipeline.md 输出 1–12）：
 * - Level 0（`fast_single`）：走 `ephemeral-stream` 零多步账本直出快路径，过 `DeterministicHardGate` 产出 `v0` 快照；
 * - Level 1（`quality_review` / `refineFromSnapshot`）：默认 1 轮、硬顶 2 轮有界循环；
 *   先过 0 Token 硬门，再并行跑剧情承重墙尺与去 AI 味文风尺（默认 `["fast", "main"]` 单模型开箱友好回退），
 *   宿主纯代码核销引文唯一性，同一底稿邻段聚类（`<= 4` 段）送入 `Tune`（`ADHERENCE=STRICT`），
 *   纯代码逐字核验 `keepSpans` 存活（丢失至多重试 1 次，仍丢则保留原段）并倒序无损拼回（保留段首全角缩进），
 *   最后执行修补后硬门 + 同尺增量复核（硬门失败、出现新 blocker 或未严格减少则标为 `rolled_back` 并自动回退上一合规快照）；
 * - 账本瘦身：各 `durable` 步骤入参仅传递轻量 `{snapshotId, round, phase}` 引用，大文本全部存放在内容寻址快照表与外置大值仓；
 * - 收下一稿是一件事：选定、写进正文、记下来都在 `commitDraft` 里，同一章排队做，只有这里写文件；停下或断掉的半截稿也能收。
 */

import {createHash, randomUUID} from "node:crypto";
import {join} from "node:path";

import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";
import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {Value} from "typebox/value";

import {baselineOf} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import type {PipelineInvariant} from "nbook/plugins/plot/shared/contracts";
import {FlowError} from "nbook/plugins/workflow/shared/contracts";
import type {
    CandidateSnapshotInput,
    FlowCatalogMetadata,
    FlowDefinition,
    FlowOutcome,
    FlowRetentionPolicy,
    FlowRunSummary,
    JsonValue,
    ModelStepContext,
    StepContext,
    WorkflowCandidateSnapshotRef,
    WorkflowHost,
    WorkflowStageUnit,
} from "nbook/plugins/workflow/shared/contracts";
import type {ProjectsService} from "nbook/shared/projects";
import {
    ContractOverridesSchema,
    WRITING_KEEP_PER_CHAPTER,
    WRITING_MAX_KEPT_PER_PROJECT,
    WRITING_REVIEW_DEFAULT_ROUNDS,
    WRITING_REVIEW_HARD_CAP,
} from "../shared/contracts";
import type {
    CandidateExtraction,
    ChapterContract,
    ChapterSlots,
    ChapterVersionOrigin,
    ChapterVersionSummary,
    CommitDraftInput,
    ContractOverrides,
    DismissDraftInput,
    DraftCommittedReceipt,
    DraftJoin,
    DraftPlacement,
    DraftSnapshot,
    PostVerifyInput,
    RefineFromSnapshotInput,
    ReplacedSpan,
    ReviewVerdict,
    RulerStatus,
    SettledDraft,
    StartWritingInput,
    StyleSpec,
    WriteAfterVerify,
    WrittenBeat,
    WritingFailureCode,
    WritingOutcome,
    WritingPipelineService,
    WritingPresetId,
    WritingToolReceipt,
} from "../shared/contracts";
import {buildParagraphSpans, evaluateDeterministicHardGate} from "../shared/hard-gate";
import {
    anchorAt,
    authoredIn,
    cutSnapshotId,
    draftKnown,
    draftLeft,
    draftMarkdown,
    draftTail,
    landDraft,
    locateLanded,
    openingSentence,
    replaceSpan,
    splitChapter,
    stopsAt,
    unfinishedIn,
} from "../shared/landing";
import type {LocateResult} from "../shared/landing";
import {
    applyWindowPatchesReverse,
    buildAuthoritativeReviewVerdict,
    clusterTuneWindows,
    verifiedBlockerSignatures,
    verifyWindowKeepSpans,
} from "../shared/patcher";
import type {AcceptedWindowPatch, RawRulerOutput, TuneWindow} from "../shared/patcher";
import {chapterFile, namesChapter} from "./chapter-file";
import {WritingCommitStore} from "./commit-store";
import type {Sighting, StoredCommit, WritingIntent} from "./commit-store";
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
        readonly title?: string;
        /** 不给时从节拍现算，带作者的注释。 */
        readonly outline?: string;
        /** 接着正文往后写：写过的节拍不再给。 */
        readonly rest?: boolean;
        /** 写前交代的一句话：走同一道保密与马甲关卡核查。 */
        readonly writingInstruction?: string;
        readonly targetWords: number;
    }): Promise<{
        readonly text: string;
        readonly invariants: readonly PipelineInvariant[];
        /** 这一章的节拍与原话，没过保密：只记在稿子与收下的记录里，不进提示词。 */
        readonly beats?: readonly WrittenBeat[];
        /** 写前交代命中保密或马甲关卡时为 true，不得发给写手。 */
        readonly writingInstructionWithheld?: boolean;
    } | null>;
}

interface FlowStartPayload {
    readonly chapterId: string;
    readonly chapterPath: string;
    readonly outline?: string;
    readonly targetWords: number;
    /** 早先的运行没有这两项：按换掉整章。 */
    readonly placement?: DraftPlacement;
    readonly join?: DraftJoin;
    readonly instruction?: string;
    readonly revises?: {readonly run: string; readonly snapshotId: string};
    readonly alternativeOf?: {readonly run: string};
    /** 所属候选批次：同批版本可互相原位替换，续写另起一批。 */
    readonly batchId?: string;
    /** 开写时就查过：交代的话碰着这一章的保密，没发给写手。 */
    readonly instructionWithheld?: boolean;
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
    /** 稿子接在它后面的那段正文；换掉整章的为空串。 */
    readonly written?: string;
    readonly join?: DraftJoin;
    readonly instruction?: string;
    readonly instructionWithheld?: boolean;
    readonly batchId?: string;
    readonly previousDraft?: string;
    readonly beats?: readonly WrittenBeat[];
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
/** 章节文件名里的章名：`00003-旧信.md` 是“旧信”；没起名的没有。 */
function chapterNameOf(path: string): string | undefined {
    const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/u, "").replace(/^\d+-?/u, "").trim();
    return name === "" ? undefined : name;
}

export function normalizeChapterRelativePath(rawPath: string): string | null {
    const normalized = rawPath.trim().replace(/\\/gu, "/").replace(/^\/+/u, "").replace(/\/+/gu, "/");
    if (normalized === "") return null;
    const segments = normalized.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) return null;
    if (segments[0] === ".nbook" || segments[0] === ".git") return null;
    return normalized;
}

function failWriting<T>(code: WritingFailureCode, detail: string, extra?: string | {readonly run?: string; readonly role?: string}): WritingOutcome<T> {
    const run = typeof extra === "string" ? extra : extra?.run;
    const role = typeof extra === "string" ? undefined : extra?.role;
    return {ok: false, code, detail, ...(run === undefined ? {} : {run}), ...(role === undefined ? {} : {role})};
}

function okWriting<T>(value: T): WritingOutcome<T> {
    return {ok: true, value};
}

/** 要先问作者：交出要删的原话，点头时带着它的指纹回来。 */
function askFirst<T>(detail: string, span: ReplacedSpan): WritingOutcome<T> {
    return {ok: false, code: "draft-edited", detail, span};
}

/** 一章里此刻在用的一版，与它在正文里的位置。 */
interface InUse {
    readonly commit: StoredCommit;
    readonly batch: string | null;
    readonly location: Exclude<LocateResult, {readonly status: "gone"}>;
    /** 它的字一个没动（位置说不准也可能是这样）。 */
    readonly intact: boolean;
}

const neighbours = (body: string, span: {readonly start: number; readonly end: number}): Pick<Sighting, "beforeTail" | "afterHead"> => {
    const {beforeTail, afterHead} = anchorAt(body, span, "paragraph");
    return {beforeTail, afterHead};
};

/** 能收下的稿：过了硬门、没被回退，或停在半截但写出来的部分没有毛病。 */
const acceptable = (ref: WorkflowCandidateSnapshotRef, snapshot: DraftSnapshot): boolean =>
    ref.gatePassed && ref.status !== "rolled_back" && (snapshot.gate.hardPassed || snapshot.cut === true);

const chapterKey = (chapterId: string): string => `writing:chapter:${chapterId}`;

/** 停着、只能接着做或放弃的运行。 */
const STUCK: ReadonlySet<FlowRunSummary["state"]> = new Set(["paused", "failed", "interrupted", "incompatible"]);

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
    /** 可选覆盖每部作品非受保护已结束写作版本的总上限（默认 200，供测试验证封顶）。 */
    readonly maxKeptPerProject?: number;
}

export class WritingPipelineCore implements WritingPipelineService {
    readonly #commitStore: WritingCommitStore;
    readonly #runChapters = new Map<string, {readonly chapterId: string; readonly preset: WritingPresetId}>();
    readonly #preparedByRun = new Map<string, PreparedContextPayload>();
    readonly #pendingSnapshots = new Map<string, DraftSnapshot>();
    readonly #stagedRoundVerdicts = new Map<string, ReviewVerdict>();
    readonly #stagedCommitVerdicts = new Map<string, ReviewVerdict | null>();
    readonly #disposers: Array<() => void> = [];
    readonly #settledListeners = new Set<(project: string) => void>();
    readonly #acceptedListeners = new Set<(receipt: DraftCommittedReceipt) => void>();
    /** 一章同时只收一稿：后来的等前一个写完、记完，再看还要不要写。 */
    readonly #committing = new Map<string, Promise<unknown>>();
    /** 正在写文件的运行：它们的意图还没结，不算断了。 */
    readonly #landing = new Set<string>();
    readonly #recovering = new Map<string, Promise<void>>();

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
        this.#settledListeners.clear();
        this.#acceptedListeners.clear();
        this.#commitStore.close();
    }

    /** 作者对这部作品里每次运行最近的决定；给的是作品 id。 */
    settledDrafts(projectId: string): readonly SettledDraft[] {
        return this.#commitStore.settled(projectId);
    }

    projectIdOf(reference: string): Promise<WritingOutcome<string>> {
        return this.#resolveProjectId(reference);
    }

    /** 有一稿收下或退回了；给的是作品 id。 */
    onSettled(listener: (project: string) => void): () => void {
        this.#settledListeners.add(listener);
        return () => this.#settledListeners.delete(listener);
    }

    onAccepted(listener: (receipt: DraftCommittedReceipt) => void): () => void {
        this.#acceptedListeners.add(listener);
        return () => this.#acceptedListeners.delete(listener);
    }

    async acceptedDrafts(project: string, options: {readonly since?: number} = {}): Promise<WritingOutcome<readonly DraftCommittedReceipt[]>> {
        const resolved = await this.#resolveProjectId(project);
        if (!resolved.ok) return resolved;
        await this.recover(resolved.value);
        return okWriting(this.#commitStore.commits(resolved.value).filter((item) => item.at > (options.since ?? -Infinity)).map((item) => item.receipt));
    }

    /** 这一章此刻的正文；没有文件服务或没有这个文件时为空串。 */
    async #bodyOf(projectId: string, chapterId: string, known: string): Promise<string> {
        return (await this.#chapterNow(projectId, chapterId, known))?.body ?? "";
    }

    async #chapterNow(projectId: string, chapterId: string, ...known: readonly string[]): Promise<{readonly body: string; readonly hash: string} | null> {
        const {files} = this.options;
        const path = files === null || known.length === 0 ? null : await chapterFile(files, projectId, chapterId, known);
        const found = path === null ? null : await files!.read(`projects://${projectId}/${path}`);
        return found?.ok === true ? {body: splitChapter(decode(found.value.bytes)).body, hash: found.value.baseline.hash} : null;
    }

    /**
     * 上一次写文件写到一半断了（断电、进程没了）的，看文件里有没有那一稿：有就补上收下的记录，没有就当没写过。每部作品开头做一次，赶在窗口
     * 打开、作者接着改之前；同一次运行再收下时也先做。
     */
    async recover(projectId: string): Promise<void> {
        const running = this.#recovering.get(projectId) ?? this.#recoverAll(projectId).finally(() => this.#recovering.delete(projectId));
        this.#recovering.set(projectId, running);
        await running;
    }

    async #recoverAll(projectId: string): Promise<void> {
        const {files} = this.options;
        if (files === null) return;
        for (const intent of this.#commitStore.intents(projectId)) {
            const {receipt} = intent.commit;
            // 正在写的那一次不算断了。
            if (this.#landing.has(receipt.runId)) continue;
            const path = await chapterFile(files, projectId, receipt.chapterId, [receipt.chapterPath]);
            const found = path === null ? null : await files.read(`projects://${projectId}/${path}`);
            if (found?.ok === false && found.code !== "not-found") continue;
            if (found?.ok === true && await this.#landedAs(intent, found.value)) this.#record(projectId, {...intent.commit, receipt: {...receipt, chapterPath: path!}});
            else this.#commitStore.forget(receipt.runId);
        }
    }

    async #landedAs({commit, beforeHash, beforeBody}: WritingIntent, now: {readonly bytes: Uint8Array; readonly baseline: {readonly hash: string}}): Promise<boolean> {
        const {hash} = now.baseline;
        if (hash === commit.receipt.savedBytesHash) return true;
        if (hash === beforeHash) return false;
        // 之后又被改过，两个哈希都对不上：看这一稿带来的句子还有没有。
        const loaded = await this.inspectSnapshot(commit.receipt.project, commit.receipt.runId, commit.receipt.snapshotId);
        return loaded.ok && draftLeft(loaded.value.snapshot.text, splitChapter(decode(now.bytes)).body, beforeBody) !== "none";
    }

    /** 收下的这一条算数了：记下来，告诉订阅者。 */
    #record(projectId: string, commit: StoredCommit): void {
        this.#commitStore.save(commit);
        for (const listener of this.#settledListeners) listener(projectId);
        for (const listener of this.#acceptedListeners) listener(commit.receipt);
    }

    /**
     * 稿子放在哪。接在后面时，正文还停在上一稿断掉的那一句，就接在同一段里，从断的地方往下写。
     */
    async #landingFor(projectId: string, chapterId: string, path: string, wanted: DraftPlacement | undefined): Promise<{readonly placement: DraftPlacement; readonly join: DraftJoin}> {
        const body = await this.#bodyOf(projectId, chapterId, path);
        const placement = wanted ?? (body.trim() === "" ? "append" : "replace");
        return placement === "append" ? {placement, join: this.#joinAt(projectId, chapterId, body)} : {placement, join: "paragraph"};
    }

    /** 看正文末尾，不看最近收下的是哪一条：接在半句后面的那一稿撤回以后，最近一条是它自己，正文却又停回那半句上。 */
    #joinAt(projectId: string, chapterId: string, body: string): DraftJoin {
        return this.#commitStore.commits(projectId, chapterId).some(({receipt, tail}) => receipt.cut && stopsAt(body, tail)) ? "sentence" : "paragraph";
    }

    /**
     * 开始之前腾出这一章：停着的运行，作者要另写一版、已经退回，或一个字都没留下的，不再接着做。别的留给 `already-active`。只是这次运行到头了，写出来的那份半截稿
     * 还等作者定，照样能收下。
     */
    async #clearStuck(projectId: string, chapterId: string, supersede: string | undefined): Promise<void> {
        const listed = await this.options.workflow.list(projectId);
        const stuck = listed.ok ? listed.value.find((run) => run.concurrencyKey === chapterKey(chapterId) && STUCK.has(run.state)) : undefined;
        if (stuck === undefined) return;
        const dismissed = this.#commitStore.settled(projectId).some((item) => item.run === stuck.run && item.snapshotId === null);
        const empty = !stuck.snapshots.some((ref) => ref.gatePassed && ref.status !== "rolled_back");
        if (stuck.run === supersede || dismissed || empty) await this.options.workflow.abandon(stuck.run);
    }

    /**
     * 计算一次开写归属的候选批次：
     * - 指定 `revises` 或 `alternativeOf` 时沿用目标运行的批次（与它同批互换）；
     * - 否则若当前正文里没有在用稿、且该章存在最近未定稿运行，则沿用该运行批次；
     * - 若正文里已有在用稿且未指定 `revises`/`alternativeOf`，视为“继续写正文”，新开一批。
     */
    async #resolveBatchId(projectId: string, chapterId: string, chapterPath: string, anchorRunId: string | undefined): Promise<string> {
        if (anchorRunId !== undefined) {
            const known = this.#commitStore.versionOf(anchorRunId)?.batchId;
            if (known !== undefined && known !== null) return known;
            const run = await this.options.workflow.get(anchorRunId);
            const fromInput = run.ok ? boundBatchId(run.value.input) : null;
            return fromInput ?? anchorRunId;
        }
        const body = await this.#bodyOf(projectId, chapterId, chapterPath);
        if ((await this.#inUse(projectId, chapterId, body)).length > 0) return `batch_${randomUUID()}`;

        const commits = this.#commitStore.commits(projectId, chapterId);
        const lastCommitAt = commits.length === 0 ? -Infinity : Math.max(...commits.map((c) => c.at));
        const listed = await this.options.workflow.list(projectId);
        if (listed.ok) {
            const sibling = listed.value
                .filter((run) => run.concurrencyKey === chapterKey(chapterId) && isWritingFlow(run.flow) && run.createdAt > lastCommitAt)
                .sort((a, b) => b.createdAt - a.createdAt)[0];
            if (sibling !== undefined) {
                const known = this.#commitStore.versionOf(sibling.run)?.batchId;
                if (known !== undefined && known !== null) return known;
                const got = await this.options.workflow.get(sibling.run);
                const fromInput = got.ok ? boundBatchId(got.value.input) : null;
                if (fromInput !== null) return fromInput;
            }
        }
        return `batch_${randomUUID()}`;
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
            input.outline?.length ?? 0,
            input.targetWords,
        );
        if (!precheck.ok) return precheck;
        if (input.outline === undefined && this.options.plotBrief === null) return failWriting("outline-missing", "no outline was given and the plot plugin is not available");

        const resolvedProject = await this.#resolveProjectId(input.project);
        if (!resolvedProject.ok) return resolvedProject;
        const instruction = input.instruction === undefined || input.instruction.trim() === "" ? undefined : input.instruction.trim();
        const anchorRunId = input.revises?.run ?? input.alternativeOf?.run;
        const batchId = await this.#resolveBatchId(resolvedProject.value, input.chapterId, normalizedPath, anchorRunId);
        const landing = await this.#landingFor(resolvedProject.value, input.chapterId, normalizedPath, input.placement);
        const instructionWithheld = instruction !== undefined && await this.#withholds(resolvedProject.value, input, instruction);
        await this.#clearStuck(resolvedProject.value, input.chapterId, input.supersede);

        const flowId = preset === "fast_single" || maxRounds === 0 ? FAST_WRITING_FLOW_ID : QUALITY_WRITING_FLOW_ID;
        const durability = flowId === FAST_WRITING_FLOW_ID ? "ephemeral-stream" : "durable";
        const maxCalls = flowId === FAST_WRITING_FLOW_ID ? 2 : 1 + maxRounds * 8;

        const started = await this.options.workflow.start({
            flow: flowId,
            project: input.project,
            requestId: input.requestId,
            concurrencyKey: chapterKey(input.chapterId),
            durability,
            limits: {calls: maxCalls, cost: null},
            origin: input.origin,
            note: input.chapterName ?? chapterNameOf(normalizedPath),
            input: {
                chapterId: input.chapterId,
                chapterPath: normalizedPath,
                ...(input.outline === undefined ? {} : {outline: input.outline}),
                targetWords: input.targetWords ?? 3000,
                ...landing,
                batchId,
                ...(instruction === undefined ? {} : {instruction}),
                ...(instructionWithheld ? {instructionWithheld: true} : {}),
                ...(input.revises === undefined ? {} : {revises: {...input.revises}}),
                ...(input.alternativeOf === undefined ? {} : {alternativeOf: {...input.alternativeOf}}),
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

    /**
     * 交代的话要不要扣下：开写之前先查一遍，界面不用等写完才说。核不了（简报拼不出来、剧情那边没回话）也扣下。真正发出去之前备料时还会再查
     * 一次，这里查完到那时之间设定可能变了。
     */
    async #withholds(project: string, input: StartWritingInput, writingInstruction: string): Promise<boolean> {
        if (this.options.plotBrief === null) return false;
        const brief = await this.options.plotBrief.fetchPipelineBrief({
            project,
            chapter: input.chapterId,
            ...(input.outline === undefined ? {} : {outline: input.outline}),
            writingInstruction,
            targetWords: input.targetWords ?? 3000,
        }).catch(() => null);
        return brief === null || brief.writingInstructionWithheld === true;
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
            input.outline?.length ?? 0,
            input.targetWords,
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

        // 精修的是同一稿，放的地方与候选批次跟着它。
        const source = await this.options.workflow.get(input.sourceRunId);
        const landing = boundLanding(source.ok ? source.value.input : null);
        const batchId = this.#commitStore.versionOf(input.sourceRunId)?.batchId ?? (source.ok ? boundBatchId(source.value.input) : null) ?? input.sourceRunId;
        if (source.ok && source.value.summary.project !== null) await this.#clearStuck(source.value.summary.project, input.chapterId, undefined);

        // 仅写入轻量来源快照引用，不在运行入参或步骤入参中内联拷贝整章正文。
        const started = await this.options.workflow.start({
            flow: REFINE_SNAPSHOT_FLOW_ID,
            project: input.project,
            requestId: input.requestId,
            concurrencyKey: chapterKey(input.chapterId),
            durability: "durable",
            limits: {calls: maxRounds * 8, cost: null},
            note: input.chapterName ?? chapterNameOf(normalizedPath),
            input: {
                chapterId: input.chapterId,
                chapterPath: normalizedPath,
                ...(input.outline === undefined ? {} : {outline: input.outline}),
                targetWords: input.targetWords ?? 3000,
                ...landing,
                batchId,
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

    commitDraft(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>> {
        // 按章排队：章会改名，不按路径。
        const key = `${input.project} ${input.chapterId}`;
        const before = this.#committing.get(key) ?? Promise.resolve();
        const mine = before.then(() => this.#commit(input));
        const settled = mine.catch(() => undefined).then(() => {
            if (this.#committing.get(key) === settled) this.#committing.delete(key);
        });
        this.#committing.set(key, settled);
        return mine;
    }

    async #commit(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>> {
        const found = await this.#boundRun(input);
        if (!found.ok) return found;
        const {projectId, summary, landing, batchId, source, revises} = found.value;
        const files = this.options.files;
        if (files === null) return failWriting("write-failed", "workspaceFiles service is not available");
        if (summary.selectedSnapshotId !== null && summary.selectedSnapshotId !== input.snapshotId) {
            return failWriting("write-failed", `run "${input.runId}" already locked "${summary.selectedSnapshotId}", cannot commit "${input.snapshotId}"`);
        }
        const loaded = await this.inspectSnapshot(projectId, input.runId, input.snapshotId);
        if (!loaded.ok) return loaded;
        const {ref, snapshot} = loaded.value;
        if (!acceptable(ref, snapshot)) return failWriting("hard-gate-failed", `snapshot "${input.snapshotId}" failed the hard gate or was rolled back (${ref.status})`);
        if (input.contentHash !== undefined && input.contentHash !== ref.contentHash) return failWriting("baseline-changed", "the snapshot is not the one the author was looking at");

        // 章认章号：写的时候、写完以后改了名、挪了卷，写到它此刻的文件里。开写时本来就没有文件的，照作者看着的路径新建。
        const wanted = normalizeChapterRelativePath(input.chapterPath);
        if (wanted === null || (wanted !== found.value.path && !namesChapter(wanted, input.chapterId))) {
            return failWriting("unknown-run", `run ${input.runId} writes ${found.value.path}, not ${input.chapterPath}`);
        }
        await this.recover(projectId);
        const path = await chapterFile(files, projectId, input.chapterId, [wanted, found.value.path]) ?? wanted;
        const address = `projects://${projectId}/${path}`;
        const current = await files.read(address);
        if (!current.ok && current.code !== "not-found") return failWriting("write-failed", `${current.code}: ${current.detail}`);
        if (!current.ok && input.expectedBaselineHash !== "absent") return failWriting("chapter-missing", `${path} is not there any more`);
        const currentHash = current.ok ? current.value.baseline.hash : "absent";
        const {head, body} = splitChapter(current.ok ? decode(current.value.bytes) : "");

        const mode = input.mode ?? "adopt";
        const targetMd = draftMarkdown(snapshot.text);
        const {placement} = landing;
        const isTarget = ({receipt}: StoredCommit): boolean => receipt.runId === input.runId && receipt.snapshotId === input.snapshotId;

        const segments = await this.#inUse(projectId, input.chapterId, body);
        const own = segments.find(({commit}) => isTarget(commit));
        // 这一版就在正文里、一字没动：交回原来的回执，不写第二遍。
        if (own?.location.status === "exact") return okWriting(own.commit.receipt);
        if (input.expectedBaselineHash !== undefined && input.expectedBaselineHash !== currentHash) return failWriting("baseline-changed", "the chapter on disk is not the one the author confirmed");

        /** 换掉正文里的哪一段；接在后面、换掉整章的为 null。 */
        let replacing: InUse | null = null;
        if (mode !== "append") {
            replacing = this.#toReplace(segments, {run: input.runId, batchId, source, revises});
            // 平常的收下遇到自己写进去过、后来变了样的：上次写到一半断的也是这样，由作者看过再定。
            if (mode === "adopt" && replacing !== null && isTarget(replacing.commit)) return failWriting("partly-there", "the draft was accepted before and part of it is still in the chapter");
            if (replacing?.location.status === "unsure" || (replacing === null && mode === "switch")) return failWriting("draft-missing", "cannot tell which part of the chapter to replace");
        }
        const span = replacing === null || replacing.location.status === "unsure" ? null : {start: replacing.location.start, end: replacing.location.end};

        // 这一版整份已经在别处（接在后面过）：再写就成了两份，也不能说换成了。
        const outside = span === null ? body : `${body.slice(0, span.start)}\n\n${body.slice(span.end)}`;
        const earlier = this.#commitStore.commits(projectId, input.chapterId).findLast(isTarget);
        if (earlier !== undefined && mode !== "append") {
            const left = draftLeft(snapshot.text, outside, earlier.known);
            if (span !== null && left === "whole") return failWriting("already-there", "the draft is already in the chapter");
            if (span === null && left !== "none" && earlier.withdrawn !== true) return failWriting("partly-there", "the draft was accepted before and part of it is still in the chapter");
        }

        if (span !== null && replacing !== null && replacing.location.status !== "exact") {
            const removed = body.slice(span.start, span.end);
            const fingerprint = sha256Hex(removed);
            if (input.confirmed !== fingerprint) return askFirst("the part to be replaced was edited by the author", {removed, authored: authoredIn(removed, await this.#landedText(projectId, replacing.commit)), fingerprint, whole: false});
        }
        const wholeChapter = span === null && mode !== "append" && placement === "replace" && body.trim() !== "";
        if (wholeChapter) {
            // 一律先让作者看着会删掉什么：各版一直留在清单里，几天后点“用这一版”的人不会记得它当初是要换整章的。
            const fingerprint = sha256Hex(body);
            if (input.confirmed !== fingerprint) return askFirst("the whole chapter would be replaced", {removed: body, authored: authoredIn(body, ""), fingerprint, whole: true});
        }

        const selected = await this.#lockSelection(summary, ref);
        if (!selected.ok) return selected;

        // 章节开头的属性（标题、状态、标签）不归模型写，原样留下；换掉整章的稿自己带了一份就按它的。
        // 作者选了另接到最后的是另一版，不接进断掉的那半句里。
        const joined: DraftJoin = span !== null ? (replacing!.commit.joinedPrefix ?? "") === "" ? "paragraph" : "sentence" : mode !== "append" && landing.join === "sentence" ? this.#joinAt(projectId, input.chapterId, body) : "paragraph";
        const nextBody = span !== null ? replaceSpan(body, span, snapshot.text) : landDraft(body, snapshot.text, {placement: mode === "append" ? "append" : placement, join: joined});
        const text = wholeChapter && splitChapter(snapshot.text).head !== "" ? snapshot.text : head + nextBody;
        // 写进去以后它在哪：换掉一段的从那一段开头起，接在后面的在最后。
        const written = body.includes("\r\n") ? targetMd.replaceAll("\n", "\r\n") : targetMd;
        const start = span?.start ?? nextBody.lastIndexOf(written);

        const at = this.options.now();
        const cut = snapshot.cut === true;
        // 另接在后面的自成一段，以后只和照它写的几版互换。
        const effectiveBatchId = mode === "append" ? `batch_${randomUUID()}` : replacing?.batch ?? batchId ?? `batch_${randomUUID()}`;
        const anchor = anchorAt(nextBody, {start, end: start + written.length}, joined);

        const planned: DraftCommittedReceipt = {
            commitId: `commit_${randomUUID()}`,
            project: projectId,
            runId: input.runId,
            chapterId: input.chapterId,
            chapterPath: path,
            snapshotId: snapshot.snapshotId,
            savedBytesHash: (await baselineOf(new TextEncoder().encode(text))).hash,
            historyGroupId: null,
            committedAt: new Date(at).toISOString(),
            placement,
            cut,
            beats: [...snapshot.beats ?? []],
        };
        const commit: StoredCommit = {
            receipt: planned,
            at,
            tail: cut && !/\n\s*$/u.test(snapshot.text) ? draftTail(snapshot.text) : "",
            known: draftKnown(snapshot.text, outside),
            landedText: targetMd,
            batchId: effectiveBatchId,
            ...anchor,
        };
        // 先记下正要写什么：写成以后没来得及记（断电），照它补，不写第二遍。这一条都记不下就不动文件。
        this.#landing.add(input.runId);
        try {
            this.#commitStore.intend({commit, beforeHash: current.ok ? current.value.baseline.hash : null, beforeBody: body});
        } catch (error) {
            this.#landing.delete(input.runId);
            return failWriting("write-failed", `cannot record the pending write: ${error instanceof Error ? error.message : String(error)}`);
        }
        try {
            const title = input.groupTitle ?? (span !== null ? `切换稿件版本（${snapshot.label}）` : `写作管线定稿（${snapshot.label}）`);
            const saved = await files.group({title}, async (scoped, group) => ({
                result: await scoped.write(address, text, {expect: current.ok ? {hash: current.value.baseline.hash} : "absent", createParents: true}),
                group: group.id,
            }));
            if (!saved.result.ok) {
                this.#commitStore.forget(input.runId);
                const {code, detail} = saved.result;
                return failWriting(code === "conflict" ? "baseline-changed" : "write-failed", `${code}: ${detail}`);
            }
            const receipt: DraftCommittedReceipt = {...planned, savedBytesHash: saved.result.value.baseline.hash, historyGroupId: saved.group};
            this.#commitStore.ensureVersion(projectId, input.chapterId, input.runId, {batchId: effectiveBatchId});
            this.#record(projectId, {...commit, receipt});
            // 换下去的那一版此刻在哪、作者改成了什么样：撤回这次换版，就照它认回来。
            if (replacing !== null && span !== null) this.#commitStore.sighted(new Map([[replacing.commit.receipt.commitId, {...neighbours(body, span), ...(replacing.location.status === "exact" ? {} : {lastSeen: body.slice(span.start, span.end).replaceAll("\r\n", "\n")})}]]));
            return okWriting(receipt);
        } finally {
            this.#landing.delete(input.runId);
        }
    }

    /** 列出这一章的全部可用版本（含用过的与此刻正用在正文里的那一版），按版号升序。 */
    async listVersions(project: string, chapterId: string, chapterPath?: string, unsaved?: string): Promise<WritingOutcome<readonly ChapterVersionSummary[]>> {
        const resolved = await this.#resolveProjectId(project);
        if (!resolved.ok) return resolved;
        const projectId = resolved.value;
        await this.recover(projectId);

        const listed = await this.options.workflow.list(projectId);
        if (!listed.ok) return this.#mapFlowFailure(listed);

        const chapterRuns = listed.value
            .filter((run) => run.concurrencyKey === chapterKey(chapterId) && isWritingFlow(run.flow))
            .sort((a, b) => a.createdAt - b.createdAt || a.run.localeCompare(b.run));

        const commits = this.#commitStore.commits(projectId, chapterId);
        const usedRuns = new Set(commits.map((c) => c.receipt.runId));

        // 找到本章此刻的正文文件（含改名/挪卷后的新路径），用来准确识别当前在用版与段内改过标记。
        const knownPaths: string[] = [];
        if (chapterPath !== undefined) {
            const norm = normalizeChapterRelativePath(chapterPath);
            if (norm !== null) knownPaths.push(norm);
        }
        for (let i = commits.length - 1; i >= 0; i--) knownPaths.push(commits[i]!.receipt.chapterPath);

        interface CandidateEntry {
            readonly summary: FlowRunSummary;
            readonly ref: WorkflowCandidateSnapshotRef;
            readonly input: JsonValue;
            readonly snapshot: DraftSnapshot;
        }
        const candidates: CandidateEntry[] = [];
        for (const summary of chapterRuns) {
            const chosenRef = (summary.selectedSnapshotId === null
                ? null
                : summary.snapshots.find((s) => s.snapshotId === summary.selectedSnapshotId && s.gatePassed && s.status !== "rolled_back"))
                ?? summary.snapshots.findLast((s) => s.gatePassed && s.status !== "rolled_back");
            if (chosenRef === undefined) continue;
            const [got, inspected] = await Promise.all([
                this.options.workflow.get(summary.run),
                this.inspectSnapshot(projectId, summary.run, chosenRef.snapshotId),
            ]);
            if (!got.ok || !inspected.ok) continue;
            const bound = extractBoundChapter(got.value.input);
            if (bound !== null) knownPaths.push(bound.chapterPath);
            candidates.push({summary, ref: chosenRef, input: got.value.input, snapshot: inspected.value.snapshot});
        }

        // 先按时间先后确保每版都有稳定单调版号，再解析相互引用的 `origin.version`。
        const metas = new Map<string, ReturnType<WritingCommitStore["ensureVersion"]>>();
        for (const item of candidates) {
            const batch = boundBatchId(item.input);
            // 接到后面、换进别的一段以后记下的那一批更准，不拿开写时的盖掉。
            const moved = this.#commitStore.versionOf(item.summary.run)?.batchId ?? null;
            const meta = this.#commitStore.ensureVersion(projectId, chapterId, item.summary.run, ...(batch === null || moved !== null ? [] : [{batchId: batch}]));
            metas.set(item.summary.run, meta);
        }

        // 编辑器里还没存的字也算：按它看哪一版在用、改过没有，只是不据此记下撤回。
        const now = unsaved === undefined ? await this.#chapterNow(projectId, chapterId, ...knownPaths) : null;
        const body = unsaved === undefined ? now?.body ?? null : splitChapter(unsaved).body;
        const segments = body === null ? [] : await this.#inUse(projectId, chapterId, body, {observe: unsaved === undefined});

        const versionOfRun = (runId: string): number | null =>
            metas.get(runId)?.version ?? this.#commitStore.versionOf(runId)?.version ?? null;

        const out: ChapterVersionSummary[] = candidates.map(({summary, ref, input, snapshot}) => {
            const meta = metas.get(summary.run)!;
            const source = boundSource(input);
            const revises = boundRevises(input);
            const origin: ChapterVersionOrigin = source !== null
                ? {kind: "refine", runId: source.run, snapshotId: source.snapshotId, version: versionOfRun(source.run)}
                : revises !== null
                    ? {kind: "revise", runId: revises.run, snapshotId: revises.snapshotId, version: versionOfRun(revises.run)}
                    : {kind: "beats"};
            const cut = snapshot.cut === true;
            const polished = (summary.flow === QUALITY_WRITING_FLOW_ID || summary.flow === REFINE_SNAPSHOT_FLOW_ID)
                && !cut
                && (summary.state === "completed" || snapshot.round > 0);
            const unchecked = !cut && (ref.status === "needs_review" || (summary.flow !== FAST_WRITING_FLOW_ID && summary.state !== "completed"));
            const active = segments.find(({commit: {receipt}}) => receipt.runId === summary.run && receipt.snapshotId === ref.snapshotId);
            const createdMs = Date.parse(snapshot.createdAt);
            const swaps = active === undefined ? this.#toReplace(segments, {run: summary.run, batchId: meta.batchId, source, revises}) : null;

            return {
                version: meta.version,
                runId: summary.run,
                snapshotId: ref.snapshotId,
                contentHash: ref.contentHash,
                batchId: meta.batchId,
                wordCount: countWords(draftMarkdown(snapshot.text), BUILTIN_DIALECT_TABLE),
                createdAt: Number.isFinite(createdMs) ? createdMs : summary.updatedAt,
                opening: openingSentence(snapshot.text),
                origin,
                instruction: boundInstruction(input),
                instructionWithheld: meta.instructionWithheld,
                cut,
                polished,
                unchecked,
                used: usedRuns.has(summary.run),
                active: active !== undefined,
                editedInChapter: active !== undefined && !active.intact,
                swapsVersion: swaps === null ? null : versionOfRun(swaps.commit.receipt.runId),
                lands: active !== undefined ? null : swaps !== null ? "swap" : boundLanding(input).placement === "replace" && body !== null && body.trim() !== "" ? "whole" : "append",
                inProse: body === null || active === undefined || (active.location.status !== "exact" && active.location.status !== "edited")
                    ? null
                    : {start: active.location.start, text: body.slice(active.location.start, active.location.end)},
                placement: boundLanding(input).placement,
            };
        });

        out.sort((a, b) => a.version - b.version);
        return okWriting(out);
    }

    /** 收下时写进去的 Markdown；早先的记录没有记，从快照里读。 */
    async #landedText(projectId: string, commit: StoredCommit): Promise<string> {
        if (commit.landedText !== undefined) return commit.landedText;
        const loaded = await this.inspectSnapshot(projectId, commit.receipt.runId, commit.receipt.snapshotId);
        return loaded.ok ? draftMarkdown(loaded.value.snapshot.text) : "";
    }

    /**
     * 这一章此刻在用的几版，新收下的在前：同一批里至多一版（同批的几版互相换），前半段与接着写的后半段各是一批。
     *
     * 一批里以最后一次收下的为准。它后来被撤回、退到更早的一版，要那一版整份回到原处才认；光剩一些相似的字不算。看见哪一版不在了就记下
     * “撤回过”（`observe`），作者之后自己写出同样的话，也不会再当成它；看见它原样在，就记下此刻前后是什么，以后前后再变也认得。
     */
    async #inUse(projectId: string, chapterId: string, body: string, {observe = true}: {readonly observe?: boolean} = {}): Promise<readonly InUse[]> {
        // `again`：同一版后来又写进去过一次。更早的那一次只有原样回到当初的位置才算，平常以最后一次为准。
        const batches = new Map<string, {readonly batch: string | null; readonly commits: {readonly commit: StoredCommit; readonly again: boolean}[]}>();
        const seen = new Set<string>();
        for (const commit of [...this.#commitStore.commits(projectId, chapterId)].reverse()) {
            const {receipt} = commit;
            const key = `${receipt.runId}\n${receipt.snapshotId}`;
            const again = seen.has(key);
            seen.add(key);
            const batch = commit.batchId ?? this.#commitStore.versionOf(receipt.runId)?.batchId ?? null;
            const group = batches.get(batch ?? "") ?? {batch, commits: []};
            group.commits.push({commit, again});
            batches.set(batch ?? "", group);
        }
        const sightings = new Map<string, Sighting>();
        const mark = (commit: StoredCommit, seen: Sighting): void => {
            if ((commit.withdrawn === true) !== (seen.withdrawn === true) || seen.beforeTail !== undefined) sightings.set(commit.receipt.commitId, seen);
        };
        const out: InUse[] = [];
        for (const {batch, commits} of batches.values()) {
            const located: {readonly commit: StoredCommit; readonly text: string; readonly location: LocateResult; readonly intact: boolean}[] = [];
            for (const {commit, again} of commits) {
                const text = await this.#landedText(projectId, commit);
                const location = body.trim() === "" ? {status: "gone"} as const : locateLanded(body, {...commit, text, ...(again ? {withdrawn: true} : {})});
                if (again && location.status === "gone") continue;
                located.push({commit, text, location, intact: body.replaceAll("\r\n", "\n").includes(text)});
            }
            const wide = ({location}: {readonly location: LocateResult}): number => (location.status === "exact" ? location.end - location.start : -1);
            /** 整份回到原处，前后也对得上；作者改过字以后换掉的，照换掉时的样子认。 */
            const back = ({commit, location}: {readonly commit: StoredCommit; readonly location: LocateResult}): boolean => {
                if (location.status === "exact") return location.settled;
                if (commit.lastSeen === undefined || location.status === "gone" && body.trim() === "") return false;
                const seen = locateLanded(body, {...commit, text: commit.lastSeen});
                return seen.status === "exact" && seen.settled;
            };
            // 回到原处的里面挑最长的：半截稿是写完那一版的开头，两版都对得上时在用的是写完的那一版。
            const settled = located.filter((item) => item.location.status !== "gone" && back(item)).reduce<(typeof located)[number] | null>((best, item) => (best === null || wide(item) > wide(best) ? item : best), null);
            const latest = located.find(({location}) => location.status !== "gone") ?? null;
            /** 更早的一版整份原样在，除它以外找不到最近那一版的话：撤回过了，剩下的相似只是两版共有的句子。 */
            const explained = ({location}: (typeof located)[number]): boolean => location.status === "exact" && latest !== null
                && draftLeft(latest.text, `${body.slice(0, location.start)}\n\n${body.slice(location.end)}`, latest.commit.known) === "none";
            const chosen = settled ?? (latest === null || latest.location.status === "exact" ? latest : located.find(explained) ?? latest);
            for (const item of located) {
                if (item === chosen) {
                    const {location} = item;
                    mark(item.commit, {withdrawn: false, ...(location.status === "exact" && !location.settled ? neighbours(body, location) : {})});
                    break;
                }
                // 撤回到这一版头一次写进去的样子：以后仍按最后一次的记录认它，把前后改记成此刻的。
                const sameVersion = chosen?.location.status === "exact" && item.commit.receipt.runId === chosen.commit.receipt.runId && item.commit.receipt.snapshotId === chosen.commit.receipt.snapshotId;
                mark(item.commit, sameVersion ? {withdrawn: false, ...neighbours(body, chosen.location)} : {withdrawn: true});
            }
            if (chosen !== null && chosen.location.status !== "gone") out.push({commit: chosen.commit, batch, location: chosen.location, intact: chosen.intact});
        }
        if (observe && sightings.size > 0) this.#commitStore.sighted(sightings);
        // 同一版写进去过两次，两批都认得出同一段：算前后也对得上的那一批，都对得上时算后一次的。
        const claims = new Map<number, InUse>();
        for (const item of out) {
            if (item.location.status !== "exact") continue;
            const held = claims.get(item.location.start);
            if (held === undefined || (item.location.settled && held.location.status === "exact" && !held.location.settled)) claims.set(item.location.start, item);
        }
        return out.filter((item) => item.location.status !== "exact" || claims.get(item.location.start) === item);
    }

    /** 换掉哪一段：和这一版同一批、或它照着改、精修的那一版所在的批，此刻在用的那一版；没有为 null。别的批（前半段、接着写的后半段）不碰。 */
    #toReplace(segments: readonly InUse[], target: {readonly run: string; readonly batchId: string | null; readonly source: {readonly run: string} | null; readonly revises: {readonly run: string} | null}): InUse | null {
        const runs = [target.run, target.source?.run, target.revises?.run].filter((run) => run !== undefined);
        // 早先的运行都不知道自己是哪一批，合成一批算。
        const batches = new Set([target.batchId, ...runs.slice(1).map((run) => this.#commitStore.versionOf(run)?.batchId ?? target.batchId)]);
        return segments.find(({commit, batch}) => runs.includes(commit.receipt.runId) || batches.has(batch)) ?? null;
    }

    /** 运行、它绑定的章与请求里说的是同一处。 */
    async #boundRun(input: {readonly project: string; readonly runId: string; readonly chapterId: string}): Promise<WritingOutcome<{
        readonly projectId: string;
        /** 开写时这一章的文件在哪。 */
        readonly path: string;
        readonly summary: FlowRunSummary;
        readonly landing: {readonly placement: DraftPlacement; readonly join: DraftJoin};
        /** 精修的是哪一稿；别的写法为 null。 */
        readonly source: {readonly run: string; readonly snapshotId: string} | null;
        readonly revises: {readonly run: string; readonly snapshotId: string} | null;
        readonly batchId: string | null;
    }>> {
        const project = await this.#resolveProjectId(input.project);
        if (!project.ok) return project;
        const found = await this.options.workflow.get(input.runId);
        if (!found.ok || found.value.summary.project !== project.value) return failWriting("unknown-run", `no run ${input.runId} in project`);
        const bound = extractBoundChapter(found.value.input);
        if (bound === null || bound.chapterId !== input.chapterId) return failWriting("unknown-run", `run ${input.runId} writes ${String(bound?.chapterId)}, not ${input.chapterId}`);
        const batchId = this.#commitStore.versionOf(input.runId)?.batchId ?? boundBatchId(found.value.input);
        return okWriting({
            projectId: project.value,
            path: bound.chapterPath,
            summary: found.value.summary,
            landing: boundLanding(found.value.input),
            source: boundSource(found.value.input),
            revises: boundRevises(found.value.input),
            batchId,
        });
    }

    /** 锁定作者要收的那一稿；还在写的运行到此停下。已经锁定过它的不用再锁。 */
    async #lockSelection(summary: FlowRunSummary, ref: WorkflowCandidateSnapshotRef): Promise<WritingOutcome<null>> {
        // 让位给下一版的运行已经到头，没有要停下的；收没收下以这里的记录为准，不靠运行上的选定。
        if (summary.selectedSnapshotId === ref.snapshotId || summary.state === "abandoned") return okWriting(null);
        let revision = summary.revision;
        for (let attempt = 0; ; attempt += 1) {
            const selected = await this.options.workflow.select({run: summary.run, snapshotId: ref.snapshotId, contentHash: ref.contentHash, expectedRevision: revision, commandId: `writing:commit:${ref.snapshotId}`});
            if (selected.ok) return okWriting(null);
            // 还在写的运行修订号一直在涨；稿子的哈希对得上，就是作者看着的那一稿。
            if (selected.code !== "stale-revision" || attempt >= 3) return failWriting("write-failed", `${selected.code}: ${selected.detail}`);
            const again = await this.options.workflow.get(summary.run);
            if (!again.ok) return this.#mapFlowFailure(again);
            revision = again.value.summary.revision;
        }
    }

    async dismissDraft(input: DismissDraftInput): Promise<WritingOutcome<SettledDraft>> {
        const found = await this.#boundRun(input);
        if (!found.ok) return found;
        const settled: SettledDraft = {run: input.runId, chapterId: input.chapterId, snapshotId: null, at: this.options.now(), cut: false};
        this.#commitStore.dismiss(found.value.projectId, settled);
        for (const listener of this.#settledListeners) listener(found.value.projectId);
        return okWriting(settled);
    }

    async verifyCommitStatus(
        project: string,
        commitId: string,
    ): Promise<WritingOutcome<{readonly commit: DraftCommittedReceipt; readonly stale: boolean}>> {
        const resolvedProject = await this.#resolveProjectId(project);
        if (!resolvedProject.ok) return resolvedProject;
        const commit = this.#commitStore.get(commitId)?.receipt ?? null;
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

    /** 收下的一稿在正文里读起来是什么：接在半句后面的，头一句从那半句算起，撤回以后再用一次才认得出它又写了一遍。没收下过、读不到的为空串。 */
    async acceptedText(project: string, runId: string, snapshotId: string): Promise<string> {
        const resolved = await this.#resolveProjectId(project);
        const commit = resolved.ok ? this.#commitStore.commits(resolved.value).findLast(({receipt}) => receipt.runId === runId && receipt.snapshotId === snapshotId) : undefined;
        return resolved.ok && commit !== undefined ? unfinishedIn(commit.joinedPrefix ?? "") + await this.#landedText(resolved.value, commit) : "";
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
        let written = input.placement === "append" ? await this.#bodyOf(projectId, input.chapterId, input.chapterPath) : "";
        // 照旧版改、同批再写一版时，那一批已经用在正文里的一版从前文里拿掉（只是不给写手看，正文不动），免得他当成已经写过的接着往下写。
        if (written.trim() !== "" && (input.revises !== undefined || input.alternativeOf !== undefined)) {
            const wanted = new Set([input.batchId, input.revises?.run, input.alternativeOf?.run]);
            const mine = (await this.#inUse(projectId, input.chapterId, written)).find(({commit, batch}) => wanted.has(batch ?? undefined) || wanted.has(commit.receipt.runId));
            if (mine !== undefined && mine.location.status !== "unsure") written = `${written.slice(0, mine.location.start)}${written.slice(mine.location.end)}`.trim();
        }
        const trimmedInstruction = input.instruction === undefined || input.instruction.trim() === "" ? undefined : input.instruction.trim();
        const title = chapterNameOf(input.chapterPath);
        const plotBrief =
            this.options.plotBrief === null
                ? null
                : await this.options.plotBrief.fetchPipelineBrief({
                    project: projectId,
                    chapter: input.chapterId,
                    ...(title === undefined ? {} : {title}),
                    ...(input.outline === undefined ? {} : {outline: input.outline}),
                    ...(written.trim() === "" ? {} : {rest: true}),
                    ...(trimmedInstruction === undefined ? {} : {writingInstruction: trimmedInstruction}),
                    targetWords: input.targetWords,
                });

        // 没给细纲又拼不出来时不开写：空手写出来的稿与这一章无关。
        if (plotBrief === null && input.outline === undefined) throw new FlowError("outline-missing", `no brief for chapter ${input.chapterId}`);
        const previous = input.revises === undefined ? null : await this.inspectSnapshot(projectId, input.revises.run, input.revises.snapshotId);
        // 有剧情简报这个口、却没拼出简报：没核过的话不发出去。
        const instructionWithheld = trimmedInstruction !== undefined
            && (input.instructionWithheld === true || (this.options.plotBrief !== null && (plotBrief === null || plotBrief.writingInstructionWithheld === true)));
        const safeInstruction = instructionWithheld ? undefined : trimmedInstruction;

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
                : ["fast"];

        return {
            runId,
            chapterId: input.chapterId,
            chapterPath: input.chapterPath,
            outline: input.outline ?? "",
            targetWords: input.targetWords,
            written,
            join: input.join ?? "paragraph",
            ...(safeInstruction === undefined ? {} : {instruction: safeInstruction}),
            ...(instructionWithheld ? {instructionWithheld: true} : {}),
            ...(input.batchId === undefined ? {} : {batchId: input.batchId}),
            ...(previous?.ok === true ? {previousDraft: previous.value.snapshot.text} : {}),
            beats: [...plotBrief?.beats ?? []],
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
                const writerRole = ctx.resolveRole(["prose"]);
                if (!writerRole.ok) throw new FlowError(writerRole.code);

                const compiled = compileWriterPrompt({
                    contract: prepared.contract,
                    styleSpec: prepared.styleSpec,
                    charterSummary: prepared.charterSummary,
                    pipelineBriefText: prepared.pipelineBriefText,
                    outline: prepared.outline,
                    written: prepared.written ?? "",
                    join: prepared.join ?? "paragraph",
                    instruction: prepared.instruction,
                    previousDraft: prepared.previousDraft,
                    aiNotes: prepared.aiNotes,
                    targetWords: prepared.targetWords,
                    endingAnchor: prepared.endingAnchor,
                    maxContextWindow: writerRole.info.contextWindow,
                });
                const budget = computeWriterModelBudget(
                    writerRole.info,
                    compiled.system.length + compiled.user.length,
                    prepared.targetWords,
                );

                const lockedSet = new Set(prepared.lockedParagraphTexts);
                /** 停在半截的稿：写出来的部分没有复读、没漏思考，就留给作者决定；有毛病的不留。 */
                const draftOf = (text: string, stopReason: DraftSnapshot["gate"]["stopReason"], thinkLeak: boolean): {readonly snapshot: DraftSnapshot; readonly input: CandidateSnapshotInput} => {
                    const gate = evaluateDeterministicHardGate({
                        text,
                        stopReason,
                        thinkLeakFromStream: thinkLeak,
                        endingAnchor: prepared.endingAnchor,
                        targetWords: prepared.targetWords,
                    });
                    const cut = stopReason !== "stop" && text.trim() !== "" && !gate.thinkLeak && gate.rep12Ok && !gate.periodicLoop;
                    const contentHash = sha256Hex(text);
                    const snapshot: DraftSnapshot = {
                        snapshotId: stopReason === "stop" ? `${ctx.run}:v0` : cutSnapshotId(ctx.run, ctx.execution),
                        parentSnapshotId: null,
                        round: 0,
                        label: "v0",
                        contentHash,
                        text,
                        paragraphs: buildParagraphSpans(text, lockedSet),
                        gate,
                        ...(cut ? {cut: true} : {}),
                        beats: [...prepared.beats ?? []],
                        createdAt: new Date(this.options.now()).toISOString(),
                    };
                    return {
                        snapshot,
                        input: {
                            snapshotId: snapshot.snapshotId,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: text,
                            contentHash,
                            gatePassed: gate.hardPassed || cut,
                            status: gate.hardPassed ? "ready" : cut ? "needs_review" : "rolled_back",
                            artifactKind: "chapter_draft",
                            metadata: {snapshot: {...snapshot, text: ""}, verdict: null} as unknown as JsonValue,
                        },
                    };
                };

                const reply = await ctx.generate({
                    role: "prose",
                    cacheScope: "writer",
                    system: compiled.system,
                    user: compiled.user,
                    maxTokens: budget.maxTokens,
                    disableReasoning: budget.disableReasoning,
                    effort: budget.effort,
                    returnOnLength: true,
                    stream: {channel: "prose", round: 0, stripThinkTags: true},
                    salvage: ({text, thinkLeak, reason}) => {
                        const {snapshot, input} = draftOf(text, reason === "stopped" ? "aborted" : "error", thinkLeak);
                        if (snapshot.cut === true) {
                            this.#commitStore.ensureVersion(ctx.project, prepared.chapterId, ctx.run, {
                                batchId: prepared.batchId ?? null,
                                instructionWithheld: prepared.instructionWithheld === true,
                            });
                            return input;
                        }
                        return null;
                    },
                });

                const {snapshot, input} = draftOf(reply.text, reply.stopReason, reply.thinkLeak);
                const {snapshotId, contentHash, gate} = snapshot;
                await ctx.putSnapshot(input);
                if (gate.hardPassed || snapshot.cut === true) {
                    this.#commitStore.ensureVersion(ctx.project, prepared.chapterId, ctx.run, {
                        batchId: prepared.batchId ?? null,
                        instructionWithheld: prepared.instructionWithheld === true,
                    });
                }
                // 写到长度上限的稿留着给作者决定，不接着送审。
                if (snapshot.cut === true) throw new FlowError("model-length", "the draft hit the output limit");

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
                    written: prepared.written ?? "",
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
                    ...(baseSnapshot.beats === undefined ? {} : {beats: baseSnapshot.beats}),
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
                outline: {type: "string", description: "只在作者另外给了细纲时传；不传时用这一章节拍现算的细纲，带作者的注释"},
                targetWords: {type: "integer", minimum: 100, maximum: 50_000, description: "目标字数（默认 3000）"},
                maxRounds: {type: "integer", minimum: 1, maximum: WRITING_REVIEW_HARD_CAP, description: "精修循环最大轮数（1..2）"},
            },
            required: ["chapterId", "chapterPath"],
            additionalProperties: true,
        };

        const prepareCatalogWritingStart = (
            preset: WritingPresetId,
        ): NonNullable<FlowCatalogMetadata["prepareStart"]> => async ({project, input}) => {
            if (input === null || typeof input !== "object" || Array.isArray(input)) {
                return {ok: false, code: "invalid-input", detail: "writing workflow input must be a JSON object"};
            }
            const raw = input as Record<string, unknown>;
            const chapterId = typeof raw.chapterId === "string" ? raw.chapterId.trim() : "";
            const chapterPathRaw = typeof raw.chapterPath === "string" ? raw.chapterPath : "";
            const outline = typeof raw.outline === "string" && raw.outline.trim() !== "" ? raw.outline : undefined;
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
                outline?.length ?? 0,
                targetWords,
            );
            if (!precheck.ok) {
                return {ok: false, code: "invalid-input", detail: `${precheck.code}: ${precheck.detail}`};
            }
            if (outline === undefined && this.options.plotBrief === null) {
                return {ok: false, code: "invalid-input", detail: "outline-missing: the plot plugin is not available, pass an outline"};
            }
            const resolvedProject = await this.#resolveProjectId(project);
            if (!resolvedProject.ok) return {ok: false, code: "invalid-input", detail: resolvedProject.detail};
            const landing = await this.#landingFor(resolvedProject.value, chapterId, normalizedPath, undefined);

            const durability = preset === "fast_single" ? "ephemeral-stream" : "durable";
            const maxCalls = preset === "fast_single" ? 2 : 1 + maxRounds * 8;
            return {
                ok: true,
                value: {
                    concurrencyKey: chapterKey(chapterId),
                    durability,
                    limits: {calls: maxCalls, cost: null},
                    input: {
                        chapterId,
                        chapterPath: normalizedPath,
                        ...(outline === undefined ? {} : {outline}),
                        targetWords,
                        ...landing,
                        maxRounds,
                        contractOverrides: (contractOverrides ?? {}) as unknown as JsonValue,
                        explicitReviewerRole: explicitReviewerRole ?? null,
                        lockedParagraphTexts,
                    },
                },
            };
        };

        /** 写作三条流程共用按章留存策略：每章至少留最近 8 版、当前在用版永不清理、每部作品总量封顶。 */
        const writingRetention: FlowRetentionPolicy = {
            group: "nbook.writing.chapter",
            perKey: WRITING_KEEP_PER_CHAPTER,
            maxPerProject: this.options.maxKeptPerProject ?? WRITING_MAX_KEPT_PER_PROJECT,
            isPinned: (run) => this.#commitStore.pinnedRuns(run.project).has(run.run),
        };

        const fastFlow: FlowDefinition = {
            id: FAST_WRITING_FLOW_ID,
            version: FLOW_VERSION,
            title: {"zh-CN": "写正文", "en-US": "Write chapter"},
            defaultDurability: "ephemeral-stream",
            defaultMaxCalls: 2,
            retention: writingRetention,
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
            title: {"zh-CN": "写正文并审修", "en-US": "Write and review chapter"},
            defaultDurability: "durable",
            defaultMaxCalls: 17,
            retention: writingRetention,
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
            title: {"zh-CN": "精修正文", "en-US": "Refine chapter"},
            defaultDurability: "durable",
            defaultMaxCalls: 16,
            retention: writingRetention,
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
                    required: ["sourceRunId", "sourceSnapshotId", "chapterId", "chapterPath"],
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
                    const source = await this.options.workflow.get(sourceRunId);
                    const maxRounds = Number(baseObj.maxRounds ?? WRITING_REVIEW_DEFAULT_ROUNDS);
                    return {
                        ok: true,
                        value: {
                            concurrencyKey: base.value.concurrencyKey,
                            durability: "durable",
                            limits: {calls: maxRounds * 8, cost: null},
                            input: {
                                ...baseObj,
                                ...boundLanding(source.ok ? source.value.input : null),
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
                            beats: [...prepared.beats ?? []],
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
                role: "prose",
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
        targetWords: number | undefined,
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
        const writerRes = port.resolve({settings, purpose: "background", profile: QUALITY_WRITING_FLOW_ID, role: "prose"});
        if (!writerRes.ok) {
            return failWriting(writerRes.code as WritingFailureCode, `writer role "prose" unavailable: ${writerRes.code}`, {role: writerRes.role ?? "prose"});
        }
        try {
            computeWriterModelBudget(writerRes.info, 4000 + outlineLength, targetWords ?? 3000);
        } catch (error) {
            if (error instanceof FlowError) {
                return failWriting(error.code as WritingFailureCode, error.detail, {role: "prose"});
            }
            throw error;
        }

        if (preset === "quality_review" && maxRounds > 0) {
            const reviewerChain = explicitReviewerRole !== undefined ? [explicitReviewerRole] : ["fast"];
            let reviewerOk = false;
            let lastCode: WritingFailureCode = "role-unbound";
            let lastRole: string = reviewerChain[0]!;
            for (const role of reviewerChain) {
                const res = port.resolve({settings, purpose: "background", profile: QUALITY_WRITING_FLOW_ID, role});
                if (res.ok) {
                    reviewerOk = true;
                    break;
                }
                lastCode = res.code as WritingFailureCode;
                lastRole = res.role ?? role;
            }
            if (!reviewerOk) {
                return failWriting(lastCode, `reviewer role (${reviewerChain.join(" -> ")}) unavailable: ${lastCode}`, {role: lastRole});
            }
        }

        return okWriting(null);
    }

    async #isCommitStale(commit: DraftCommittedReceipt): Promise<boolean> {
        const files = this.options.files;
        if (files === null) return false;
        const path = await chapterFile(files, commit.project, commit.chapterId, [commit.chapterPath]);
        const read = path === null ? null : await files.read(`projects://${commit.project}/${path}`);
        if (read?.ok !== true) return true;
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

function decode(bytes: Uint8Array): string {
    return new TextDecoder("utf-8", {ignoreBOM: true}).decode(bytes);
}

/** 启动时定下的放法；早先的运行没有记，按换掉整章。 */
function boundLanding(input: JsonValue): {readonly placement: DraftPlacement; readonly join: DraftJoin} {
    const bound = input !== null && typeof input === "object" && !Array.isArray(input) ? input as {readonly [key: string]: JsonValue} : {};
    return {placement: bound["placement"] === "append" ? "append" : "replace", join: bound["join"] === "sentence" ? "sentence" : "paragraph"};
}

function boundSource(input: JsonValue): {readonly run: string; readonly snapshotId: string} | null {
    const bound = input !== null && typeof input === "object" && !Array.isArray(input) ? input as {readonly [key: string]: JsonValue} : {};
    const [run, snapshotId] = [bound["sourceRunId"], bound["sourceSnapshotId"]];
    return typeof run === "string" && typeof snapshotId === "string" ? {run, snapshotId} : null;
}

function boundRevises(input: JsonValue): {readonly run: string; readonly snapshotId: string} | null {
    const bound = input !== null && typeof input === "object" && !Array.isArray(input) ? input as {readonly [key: string]: JsonValue} : {};
    const raw = bound["revises"];
    if (raw === null || raw === undefined || typeof raw !== "object" || Array.isArray(raw)) return null;
    const obj = raw as {readonly [key: string]: JsonValue};
    return typeof obj["run"] === "string" && typeof obj["snapshotId"] === "string" ? {run: obj["run"], snapshotId: obj["snapshotId"]} : null;
}

function boundBatchId(input: JsonValue): string | null {
    const bound = input !== null && typeof input === "object" && !Array.isArray(input) ? input as {readonly [key: string]: JsonValue} : {};
    return typeof bound["batchId"] === "string" && bound["batchId"] !== "" ? bound["batchId"] : null;
}

function boundInstruction(input: JsonValue): string {
    const bound = input !== null && typeof input === "object" && !Array.isArray(input) ? input as {readonly [key: string]: JsonValue} : {};
    return typeof bound["instruction"] === "string" ? bound["instruction"] : "";
}

function isWritingFlow(flow: string): boolean {
    return flow === FAST_WRITING_FLOW_ID || flow === QUALITY_WRITING_FLOW_ID || flow === REFINE_SNAPSHOT_FLOW_ID;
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
