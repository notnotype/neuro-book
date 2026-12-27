/**
 * `nbook.writing` 公开领域合同与远程服务契约（docs/specs/writing/pipeline.md）：
 * 冻结 5 大核心领域对象（`ChapterContract`、`StyleSpec`、`DraftSnapshot`、`ReviewVerdict`、`WriteAfterVerify`），
 * 对齐 StyleLab `contract-v1` 7 槽位控制串与四层文风结构，跨端共享，零 `node:*`、`bun:*` 与 DOM 依赖。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {PipelineInvariantSchema} from "nbook/plugins/plot/shared/contracts";
import type {PipelineInvariant} from "nbook/plugins/plot/shared/contracts";
import {FlowRunSummarySchema} from "nbook/plugins/workflow/shared/contracts";
import type {FlowOutcome, FlowRunSummary, WorkflowCandidateSnapshotRef} from "nbook/plugins/workflow/shared/contracts";

export type {PipelineInvariant};

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

/** Level 1 有界审修循环的全局硬上限（严禁 > 2 轮自动循环）。 */
export const WRITING_REVIEW_HARD_CAP = 2;
/** Level 1 开启时的默认审修轮数。 */
export const WRITING_REVIEW_DEFAULT_ROUNDS = 1;
/** 正文生成所需的最低可用输出预算（token）。 */
export const WRITING_MIN_OUTPUT_TOKENS = 4096;

/* ---------- 1. ChapterContract（章节控制契约） ---------- */

export const ContractModeSchema = Type.Union([
    Type.Literal("EXPAND"),
    Type.Literal("REWRITE"),
    Type.Literal("DETECT_AI"),
]);
export type ContractMode = Static<typeof ContractModeSchema>;

export const ContractGenreSchema = Type.Union([
    Type.Literal("XUANHUAN"),
    Type.Literal("XIANXIA"),
    Type.Literal("SCIFI"),
    Type.Literal("MYSTERY"),
    Type.Literal("ROMANCE"),
    Type.Literal("HISTORICAL"),
    Type.Literal("URBAN"),
    Type.Literal("SUSPENSE"),
    Type.Literal("LIGHT_NOVEL"),
    Type.Literal("GENERAL"),
]);
export type ContractGenre = Static<typeof ContractGenreSchema>;

export const ContractPaceSchema = Type.Union([
    Type.Literal("SLOW"),
    Type.Literal("MEDIUM"),
    Type.Literal("FAST"),
    Type.Literal("BLITZ"),
]);
export type ContractPace = Static<typeof ContractPaceSchema>;

export const ContractDialogueSchema = Type.Union([
    Type.Literal("SPARSE"),
    Type.Literal("BALANCED"),
    Type.Literal("DENSE"),
]);
export type ContractDialogue = Static<typeof ContractDialogueSchema>;

export const ContractHumorSchema = Type.Union([
    Type.Literal(0),
    Type.Literal(1),
    Type.Literal(2),
    Type.Literal(3),
]);
export type ContractHumor = Static<typeof ContractHumorSchema>;

export const ContractAdherenceSchema = Type.Union([
    Type.Literal("STRICT"),
    Type.Literal("BALANCED"),
    Type.Literal("LOOSE"),
]);
export type ContractAdherence = Static<typeof ContractAdherenceSchema>;

export const BeatRoleSchema = Type.Union([
    Type.Literal("action"),
    Type.Literal("dialogue"),
    Type.Literal("atmosphere"),
    Type.Literal("reveal"),
    Type.Literal("setup"),
]);
export type BeatRole = Static<typeof BeatRoleSchema>;

export const ChapterSlotsSchema = Type.Object({
    mode: ContractModeSchema,
    genre: ContractGenreSchema,
    /** 合并去重后严格限制 1..2 个互容文风标签（防 >2 标签注意力稀释与指令打架）。 */
    style: Type.Array(Type.String({minLength: 1, maxLength: 48}), {minItems: 1, maxItems: 2}),
    pace: ContractPaceSchema,
    dialogue: ContractDialogueSchema,
    humor: ContractHumorSchema,
    adherence: ContractAdherenceSchema,
}, {additionalProperties: false});
export type ChapterSlots = Static<typeof ChapterSlotsSchema>;

export const ChapterContractSchema = Type.Object({
    slots: ChapterSlotsSchema,
    beatRole: Type.Optional(BeatRoleSchema),
    invariants: Type.Array(PipelineInvariantSchema),
}, {additionalProperties: false});
export type ChapterContract = Static<typeof ChapterContractSchema>;

/** 存量作品题材或中文题材名到 `contract-v1` 正交题材槽位的安全映射；未知或非虚构统一落入 `"GENERAL"`，绝不强填玄幻。 */
export function mapBookGenreToContractGenre(raw?: string | null): ContractGenre {
    if (raw === undefined || raw === null) return "GENERAL";
    const upper = raw.trim().toUpperCase();
    const table: Readonly<Record<string, ContractGenre>> = {
        XUANHUAN: "XUANHUAN",
        玄幻: "XUANHUAN",
        奇幻: "XUANHUAN",
        XIANXIA: "XIANXIA",
        仙侠: "XIANXIA",
        武侠: "XIANXIA",
        SCIFI: "SCIFI",
        "SCI-FI": "SCIFI",
        科幻: "SCIFI",
        MYSTERY: "MYSTERY",
        推理: "MYSTERY",
        刑侦: "MYSTERY",
        ROMANCE: "ROMANCE",
        言情: "ROMANCE",
        情感: "ROMANCE",
        HISTORICAL: "HISTORICAL",
        历史: "HISTORICAL",
        古风: "HISTORICAL",
        URBAN: "URBAN",
        都市: "URBAN",
        现实: "URBAN",
        SUSPENSE: "SUSPENSE",
        悬疑: "SUSPENSE",
        惊悚: "SUSPENSE",
        LIGHT_NOVEL: "LIGHT_NOVEL",
        轻小说: "LIGHT_NOVEL",
        二次元: "LIGHT_NOVEL",
        GENERAL: "GENERAL",
        非虚构: "GENERAL",
    };
    return table[upper] ?? table[raw.trim()] ?? "GENERAL";
}

/* ---------- 2. StyleSpec（四层结构化文风规格） ---------- */

export const StyleTabooSchema = Type.Object({
    forbid: Type.String({minLength: 1}),
    replaceWith: Type.String({minLength: 1}),
}, {additionalProperties: false});
export type StyleTaboo = Static<typeof StyleTabooSchema>;

export const StyleSpecSchema = Type.Object({
    renderTarget: Type.Union([Type.Literal("general"), Type.Literal("cadenza_lora")]),
    stance: Type.String(),
    axes: Type.Array(Type.String({minLength: 1}), {maxItems: 10}),
    /** 锁定于整次运行的临时切风增量（防止首请求后复原导致审稿尺错判）。 */
    scenePatch: Nullable(Type.String()),
    taboos: Type.Array(StyleTabooSchema, {maxItems: 6}),
    /** 通用模型精选范文（仅在 Writer 注入，文风 Reviewer 剥离）。 */
    excerpts: Type.Array(Type.String()),
    /** Cadenza / LoRA 极短语感锚句（至多 3 句，Zero Few-Shot）。 */
    microSentences: Type.Array(Type.String(), {maxItems: 3}),
}, {additionalProperties: false});
export type StyleSpec = Static<typeof StyleSpecSchema>;

/* ---------- 3. DraftSnapshot（候选草稿快照与确定性硬门） ---------- */

export const ParagraphSpanSchema = Type.Object({
    paraId: Type.String({minLength: 1}),
    index: Type.Integer({minimum: 0}),
    startOffset: Type.Integer({minimum: 0}),
    endOffset: Type.Integer({minimum: 0}),
    hash: Type.String({minLength: 1}),
    lockedBy: Type.Optional(Type.Literal("human")),
}, {additionalProperties: false});
export type ParagraphSpan = Static<typeof ParagraphSpanSchema>;

export const DeterministicGateResultSchema = Type.Object({
    stopReason: Type.Union([
        Type.Literal("stop"),
        Type.Literal("length"),
        Type.Literal("tool"),
        Type.Literal("error"),
        Type.Literal("aborted"),
    ]),
    stopReasonOk: Type.Boolean(),
    thinkLeak: Type.Boolean(),
    rep12: Type.Number({minimum: 0}),
    rep12Ok: Type.Boolean(),
    periodicLoop: Type.Boolean(),
    endingAnchorOk: Type.Boolean(),
    hardPassed: Type.Boolean(),
    charCount: Type.Integer({minimum: 0}),
    charRangeStatus: Type.Union([Type.Literal("ok"), Type.Literal("needs_author_decision")]),
}, {additionalProperties: false});
export type DeterministicGateResult = Static<typeof DeterministicGateResultSchema>;

export const DraftSnapshotSchema = Type.Object({
    snapshotId: Type.String({minLength: 1}),
    parentSnapshotId: Nullable(Type.String({minLength: 1})),
    round: Type.Integer({minimum: 0}),
    label: Type.String({minLength: 1}),
    contentHash: Type.String({minLength: 1}),
    text: Type.String(),
    paragraphs: Type.Array(ParagraphSpanSchema),
    gate: DeterministicGateResultSchema,
    createdAt: Type.String(),
}, {additionalProperties: false});
export type DraftSnapshot = Static<typeof DraftSnapshotSchema>;

/* ---------- 4. ReviewVerdict（双尺审稿结构化裁决） ---------- */

export const RulerStatusSchema = Type.Union([
    Type.Literal("complete"),
    Type.Literal("invalid"),
    Type.Literal("unavailable"),
    Type.Literal("skipped"),
]);
export type RulerStatus = Static<typeof RulerStatusSchema>;

export const IssueSeveritySchema = Type.Union([
    Type.Literal("blocker"),
    Type.Literal("major"),
    Type.Literal("minor"),
]);
export type IssueSeverity = Static<typeof IssueSeveritySchema>;

export const InvariantViolationSchema = Type.Object({
    id: Type.String({minLength: 1}),
    invariantId: Type.String({minLength: 1}),
    severity: IssueSeveritySchema,
    kind: Type.Union([Type.Literal("positive_conflict"), Type.Literal("missing_fact")]),
    paraId: Type.Optional(Type.String()),
    quote: Type.Optional(Type.String()),
    quoteVerified: Type.Boolean(),
    resolvedParaId: Type.Optional(Type.String()),
    resolvedStart: Type.Optional(Type.Integer({minimum: 0})),
    resolvedEnd: Type.Optional(Type.Integer({minimum: 0})),
    summary: Type.String(),
    fixInstruction: Type.String(),
}, {additionalProperties: false});
export type InvariantViolation = Static<typeof InvariantViolationSchema>;

export const SpanIssueSchema = Type.Object({
    id: Type.String({minLength: 1}),
    category: Type.String({minLength: 1}),
    severity: IssueSeveritySchema,
    paraId: Type.String({minLength: 1}),
    quote: Type.String(),
    quoteVerified: Type.Boolean(),
    ambiguous: Type.Optional(Type.Boolean()),
    resolvedParaId: Type.Optional(Type.String()),
    resolvedStart: Type.Optional(Type.Integer({minimum: 0})),
    resolvedEnd: Type.Optional(Type.Integer({minimum: 0})),
    summary: Type.String(),
    fixInstruction: Type.String(),
}, {additionalProperties: false});
export type SpanIssue = Static<typeof SpanIssueSchema>;

export const KeepSpanSchema = Type.Object({
    id: Type.String({minLength: 1}),
    paraId: Type.String({minLength: 1}),
    quote: Type.String({minLength: 1}),
    quoteVerified: Type.Boolean(),
    resolvedParaId: Type.Optional(Type.String()),
    resolvedStart: Type.Optional(Type.Integer({minimum: 0})),
    resolvedEnd: Type.Optional(Type.Integer({minimum: 0})),
    reason: Type.String(),
}, {additionalProperties: false});
export type KeepSpan = Static<typeof KeepSpanSchema>;

export const ReviewVerdictSchema = Type.Object({
    round: Type.Integer({minimum: 1}),
    plotRulerStatus: RulerStatusSchema,
    styleRulerStatus: RulerStatusSchema,
    coverage: Type.Union([Type.Literal("complete"), Type.Literal("incomplete")]),
    pass: Type.Boolean(),
    blockerCount: Type.Integer({minimum: 0}),
    invariantViolations: Type.Array(InvariantViolationSchema),
    spanIssues: Type.Array(SpanIssueSchema),
    keepSpans: Type.Array(KeepSpanSchema),
    manualConflicts: Type.Array(Type.String()),
}, {additionalProperties: false});
export type ReviewVerdict = Static<typeof ReviewVerdictSchema>;

/* ---------- 5. WriteAfterVerify（定稿保存凭据与显式写后核验） ---------- */

export const DraftCommittedReceiptSchema = Type.Object({
    commitId: Type.String({minLength: 1}),
    project: Type.String({minLength: 1}),
    runId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
    savedBytesHash: Type.String({minLength: 1}),
    writerMode: Type.Union([Type.Literal("editor_transaction"), Type.Literal("server_grouped_file")]),
    historyGroupId: Nullable(Type.String()),
    committedAt: Type.String(),
}, {additionalProperties: false});
export type DraftCommittedReceipt = Static<typeof DraftCommittedReceiptSchema>;

/** 一次运行写进正文的是哪一稿。运行清单里的“已选定”只说明锁定了哪稿，写没写进去以它为准。 */
export const CommittedDraftSchema = Type.Object({
    run: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
}, {additionalProperties: false});
export type CommittedDraft = Static<typeof CommittedDraftSchema>;

export const CandidateExtractionSchema = Type.Object({
    id: Type.String({minLength: 1}),
    summary: Type.String({minLength: 1}),
    quote: Type.String({minLength: 1}),
    paraId: Type.String({minLength: 1}),
}, {additionalProperties: false});
export type CandidateExtraction = Static<typeof CandidateExtractionSchema>;

export const WriteAfterVerifySchema = Type.Object({
    commit: DraftCommittedReceiptSchema,
    stale: Type.Boolean(),
    plotChecksTriggered: Type.Boolean(),
    candidateExtractions: Type.Array(CandidateExtractionSchema),
}, {additionalProperties: false});
export type WriteAfterVerify = Static<typeof WriteAfterVerifySchema>;

/* ---------- 服务与远程契约 ---------- */

export const WritingPresetIdSchema = Type.Union([
    Type.Literal("fast_single"),
    Type.Literal("quality_review"),
]);
export type WritingPresetId = Static<typeof WritingPresetIdSchema>;

export const ContractOverridesSchema = Type.Object({
    genre: Type.Optional(ContractGenreSchema),
    style: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 48}), {minItems: 1, maxItems: 4})),
    pace: Type.Optional(ContractPaceSchema),
    dialogue: Type.Optional(ContractDialogueSchema),
    humor: Type.Optional(ContractHumorSchema),
    adherence: Type.Optional(ContractAdherenceSchema),
    beatRole: Type.Optional(BeatRoleSchema),
    endingAnchor: Type.Optional(Type.String({maxLength: 200})),
    renderTarget: Type.Optional(Type.Union([Type.Literal("general"), Type.Literal("cadenza_lora")])),
}, {additionalProperties: false});
export type ContractOverrides = Static<typeof ContractOverridesSchema>;

export const StartWritingInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    requestId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    outline: Type.String({maxLength: 200_000}),
    targetWords: Type.Optional(Type.Integer({minimum: 100, maximum: 50_000})),
    preset: Type.Optional(WritingPresetIdSchema),
    /** Level 1 最大审修轮次（默认 1，硬顶 2）。 */
    maxRounds: Type.Optional(Type.Integer({minimum: 0, maximum: WRITING_REVIEW_HARD_CAP})),
    contractOverrides: Type.Optional(ContractOverridesSchema),
    /** 用户显式锁定的审稿角色名（若显式锁定未绑定角色则严格报 `role-unbound`；省略时走 `["fast", "main"]` 单模型友好回退）。 */
    explicitReviewerRole: Type.Optional(Type.String({minLength: 1})),
    /** 作者手改锁定的段落原句集合（命中段标为 `lockedBy: "human"`，Tune 绝不覆写）。 */
    lockedParagraphTexts: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 200})),
    origin: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type StartWritingInput = Static<typeof StartWritingInputSchema>;

export const RefineFromSnapshotInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    requestId: Type.String({minLength: 1}),
    sourceRunId: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    outline: Type.String({maxLength: 200_000}),
    targetWords: Type.Optional(Type.Integer({minimum: 100, maximum: 50_000})),
    maxRounds: Type.Optional(Type.Integer({minimum: 1, maximum: WRITING_REVIEW_HARD_CAP})),
    contractOverrides: Type.Optional(ContractOverridesSchema),
    explicitReviewerRole: Type.Optional(Type.String({minLength: 1})),
    lockedParagraphTexts: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 200})),
}, {additionalProperties: false});
export type RefineFromSnapshotInput = Static<typeof RefineFromSnapshotInputSchema>;

export const CommitDraftInputSchema = Type.Object({
    mode: Type.Union([Type.Literal("record_editor_save"), Type.Literal("server_file_commit")]),
    project: Type.String({minLength: 1}),
    runId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
    /** `mode === "record_editor_save"` 时必填：绑定编辑器单次事务保存后的落盘字节哈希。 */
    savedBytesHash: Type.Optional(Type.String({minLength: 1})),
    /** `mode === "server_file_commit"` 时必填：开写前磁盘基线哈希或 `"absent"`。 */
    expectedBaselineHash: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Literal("absent")])),
    /** `mode === "server_file_commit"` 时可选：操作历史分组标题。 */
    groupTitle: Type.Optional(Type.String({minLength: 1, maxLength: 200})),
}, {additionalProperties: false});
export type CommitDraftInput = Static<typeof CommitDraftInputSchema>;

export const PostVerifyInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    commitId: Type.String({minLength: 1}),
    extractCandidates: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type PostVerifyInput = Static<typeof PostVerifyInputSchema>;

export type WritingFailureCode =
    | "role-unbound"
    | "no-model"
    | "no-credentials"
    | "context-insufficient"
    | "invalid-style-slots"
    | "hard-gate-failed"
    | "review-incomplete"
    | "patch-conflict"
    | "baseline-changed"
    | "commit-stale"
    | "unknown-commit"
    | "unknown-run"
    | "unknown-snapshot"
    | "already-active"
    | "request-conflict"
    | "project-unavailable"
    | "store-unavailable"
    | "write-failed";

export type WritingOutcome<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: WritingFailureCode; readonly detail: string; readonly run?: string};

export interface WritingToolReceipt {
    readonly action: "start" | "status" | "stop";
    readonly runId: string;
    readonly chapterId: string;
    readonly state: FlowRunSummary["state"];
    readonly preset?: WritingPresetId;
    readonly snapshotLabels: readonly string[];
    readonly selectedSnapshotId: string | null;
    readonly summaryText: string;
}

export interface WritingPipelineService {
    start(input: StartWritingInput): Promise<WritingOutcome<FlowRunSummary>>;
    refineFromSnapshot(input: RefineFromSnapshotInput): Promise<WritingOutcome<FlowRunSummary>>;
    commitDraft(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>>;
    verifyCommitStatus(project: string, commitId: string): Promise<WritingOutcome<{readonly commit: DraftCommittedReceipt; readonly stale: boolean}>>;
    triggerPostVerify(input: PostVerifyInput): Promise<WritingOutcome<WriteAfterVerify>>;
    /** 供受限遥控回执（及旧入口测试）调用的写作管线动作接口（写作管线已接入 `nbook.workflow` 统一目录，仅允许启动、查看与停止，严禁直接写盘、代答人工门或调高预算）。 */
    executeToolAction(
        input:
            | ({readonly action: "start"} & StartWritingInput)
            | {readonly action: "status" | "stop"; readonly project: string; readonly runId: string},
    ): Promise<WritingOutcome<WritingToolReceipt>>;
    /** 测试与详情检视读取某次运行产出的完整结构化快照、宿主引用与审稿裁决。 */
    inspectSnapshot(
        project: string,
        runId: string,
        snapshotId: string,
    ): Promise<WritingOutcome<{
        readonly ref: WorkflowCandidateSnapshotRef;
        readonly snapshot: DraftSnapshot;
        readonly verdict: ReviewVerdict | null;
    }>>;
}

export const writingPipelineKey: ServiceKey<WritingPipelineService> = defineServiceKey<WritingPipelineService>("nbook.writing/pipeline");

const Detail = Type.Object({detail: Type.String(), run: Type.Optional(Type.String())}, {additionalProperties: false});

const startErrors = {
    "role-unbound": Detail,
    "no-model": Detail,
    "no-credentials": Detail,
    "context-insufficient": Detail,
    "invalid-style-slots": Detail,
    "already-active": Detail,
    "request-conflict": Detail,
    "unknown-run": Detail,
    "unknown-snapshot": Detail,
    "project-unavailable": Detail,
    "store-unavailable": Detail,
};

export const writingPipelineContract = defineRemoteService({
    id: "nbook.writing/pipeline",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        start: {
            input: StartWritingInputSchema,
            output: FlowRunSummarySchema,
            effect: "write",
            errors: startErrors,
        },
        refineFromSnapshot: {
            input: RefineFromSnapshotInputSchema,
            output: FlowRunSummarySchema,
            effect: "write",
            errors: startErrors,
        },
        commitDraft: {
            input: CommitDraftInputSchema,
            output: DraftCommittedReceiptSchema,
            effect: "write",
            errors: {
                "unknown-run": Detail,
                "unknown-snapshot": Detail,
                "hard-gate-failed": Detail,
                "baseline-changed": Detail,
                "project-unavailable": Detail,
                "store-unavailable": Detail,
                "write-failed": Detail,
            },
        },
        listCommitted: {
            input: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
            output: Type.Array(CommittedDraftSchema),
            effect: "read",
            errors: {"project-unavailable": Detail},
        },
        verifyCommitStatus: {
            input: Type.Object({project: Type.String({minLength: 1}), commitId: Type.String({minLength: 1})}, {additionalProperties: false}),
            output: Type.Object({commit: DraftCommittedReceiptSchema, stale: Type.Boolean()}, {additionalProperties: false}),
            effect: "read",
            errors: {"unknown-commit": Detail, "project-unavailable": Detail},
        },
        triggerPostVerify: {
            input: PostVerifyInputSchema,
            output: WriteAfterVerifySchema,
            effect: "write",
            errors: {
                "unknown-commit": Detail,
                "commit-stale": Detail,
                "no-model": Detail,
                "role-unbound": Detail,
                "no-credentials": Detail,
                "project-unavailable": Detail,
            },
        },
    },
    events: {
        /** 这部作品里写进了正文的运行；订阅时先交一份，之后每次提交再交整份。 */
        committed: {
            filter: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
            payload: Type.Array(CommittedDraftSchema),
        },
    },
});

export type {FlowOutcome};
