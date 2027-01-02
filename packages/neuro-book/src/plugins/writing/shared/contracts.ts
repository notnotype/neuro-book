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
/** 再写一版时作者说的要求最多这么多字。 */
export const WRITING_INSTRUCTION_MAX = 2000;
/** 正文生成所需的最低可用输出预算（token）。 */
export const WRITING_MIN_OUTPUT_TOKENS = 4096;
/** 每章至少保留的最近可用版本数（docs/specs/writing/pipeline.md 输出 16）。 */
export const WRITING_KEEP_PER_CHAPTER = 8;
/** 每章保底以外的旧版与没写成的运行，一部作品一共留这么多；保底的不占也不清。 */
export const WRITING_MAX_KEPT_PER_PROJECT = 200;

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

/** 写这一稿时细纲里的一拍：id 与当时的原话。只记在本机的稿子与收下的记录里，不进提示词（没过保密）。 */
export const WrittenBeatSchema = Type.Object({id: Type.String({minLength: 1}), text: Type.String()}, {additionalProperties: false});
export type WrittenBeat = Static<typeof WrittenBeatSchema>;

export const DraftSnapshotSchema = Type.Object({
    snapshotId: Type.String({minLength: 1}),
    parentSnapshotId: Nullable(Type.String({minLength: 1})),
    round: Type.Integer({minimum: 0}),
    label: Type.String({minLength: 1}),
    contentHash: Type.String({minLength: 1}),
    text: Type.String(),
    paragraphs: Type.Array(ParagraphSpanSchema),
    gate: DeterministicGateResultSchema,
    /** 停在半截，但写出来的部分没有复读、没有漏出思考：能收下，不能送审。 */
    cut: Type.Optional(Type.Boolean()),
    /** 写它时细纲里的节拍。 */
    beats: Type.Optional(Type.Array(WrittenBeatSchema)),
    createdAt: Type.String(),
}, {additionalProperties: false});
export type DraftSnapshot = Static<typeof DraftSnapshotSchema>;

/** 稿子与已有正文怎么放：接在后面，或换掉整章。 */
export const DraftPlacementSchema = Type.Union([Type.Literal("append"), Type.Literal("replace")]);
export type DraftPlacement = Static<typeof DraftPlacementSchema>;

/** 接在后面时：另起一段，或接在同一段里（正文停在上一稿断掉的那一句）。 */
export const DraftJoinSchema = Type.Union([Type.Literal("paragraph"), Type.Literal("sentence")]);
export type DraftJoin = Static<typeof DraftJoinSchema>;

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
    historyGroupId: Nullable(Type.String()),
    committedAt: Type.String(),
    placement: DraftPlacementSchema,
    /** 这一稿停在半截（停下、断线、写到长度上限）。 */
    cut: Type.Boolean(),
    /** 写这一稿时细纲里的节拍，给记账用。停在半截的稿不保证都写到了。 */
    beats: Type.Array(WrittenBeatSchema),
}, {additionalProperties: false});
export type DraftCommittedReceipt = Static<typeof DraftCommittedReceiptSchema>;

/**
 * 作者对一次运行的决定：收下了哪一稿，或退回（`snapshotId` 为 null）。收没收下以它为准，运行上的“已选定”只说明锁定了哪一稿。
 * 同一次运行只留最近一次决定。
 */
export const SettledDraftSchema = Type.Object({
    run: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    snapshotId: Nullable(Type.String({minLength: 1})),
    /** 毫秒。比它早结束的运行都不再等作者决定。 */
    at: Type.Number(),
    cut: Type.Boolean(),
    /** 停在半截的稿末尾的几个字：正文还停在这里，下一稿就接在同一句里。 */
    tail: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type SettledDraft = Static<typeof SettledDraftSchema>;

/** 一版稿子是怎么来的（docs/specs/writing/pipeline.md 输出 16）。 */
export const ChapterVersionOriginSchema = Type.Union([
    Type.Object({kind: Type.Literal("beats")}, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("revise"),
        runId: Type.String({minLength: 1}),
        snapshotId: Type.String({minLength: 1}),
        /** 照第几版改的；源版本已不在列表且早先未登记版号时为 null。 */
        version: Nullable(Type.Integer({minimum: 1})),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("refine"),
        runId: Type.String({minLength: 1}),
        snapshotId: Type.String({minLength: 1}),
        /** 从第几版精修而来；源版本早先未登记版号时为 null。 */
        version: Nullable(Type.Integer({minimum: 1})),
    }, {additionalProperties: false}),
]);
export type ChapterVersionOrigin = Static<typeof ChapterVersionOriginSchema>;

/** 一章里产出可用稿的一版：认得出、列得全、含用过的那一版。 */
export const ChapterVersionSummarySchema = Type.Object({
    /** 本章内单调递增的版号（从 1 起），旧版被清不改变已有版号。 */
    version: Type.Integer({minimum: 1}),
    runId: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
    contentHash: Type.String({minLength: 1}),
    /** 所属候选批次（同批互换，续写另起一批）；旧记录可为 null。 */
    batchId: Nullable(Type.String({minLength: 1})),
    /** 正文字数（与编辑器状态栏同源 `countWords`）。 */
    wordCount: Type.Integer({minimum: 0}),
    /** 写完时刻（毫秒时间戳）。 */
    createdAt: Type.Number(),
    /** 开头一句（纯正文首句，零额外模型调用）。 */
    opening: Type.String(),
    /** 怎么来的。 */
    origin: ChapterVersionOriginSchema,
    /** 写前交代或照上一版改时作者说的要求；未写为空串。 */
    instruction: Type.String(),
    /** 交代的话命中本章保密或马甲关卡而被扣下，未发给写手。 */
    instructionWithheld: Type.Boolean(),
    /** 写到一半停下（手动停下、断线、撞输出上限）。 */
    cut: Type.Boolean(),
    /** 写完润过（走过审修且完成审修或已修补）。 */
    polished: Type.Boolean(),
    /** 没审完或留有需人工过目的冲突。 */
    unchecked: Type.Boolean(),
    /** 曾写进过正文。 */
    used: Type.Boolean(),
    /** 此刻正用在稿纸正文里（含段内被手改过的）；撤回或换成别版后为 false。 */
    active: Type.Boolean(),
    /** `active` 为真时，这一段在正文里是否被作者改过字。 */
    editedInChapter: Type.Boolean(),
    /** 用它会原位换掉在用的第几版；自己就在用、正文里没有同一段的别的版时为 null。 */
    swapsVersion: Nullable(Type.Integer({minimum: 1})),
    /** 此刻用它会怎么落：`swap` 原位换掉第 `swapsVersion` 版，`whole` 换掉整章（一律先问），`append` 接在正文最后。自己就在用时为 null。 */
    lands: Nullable(Type.Union([Type.Literal("swap"), Type.Literal("whole"), Type.Literal("append")])),
    /**
     * `active` 为真时它此刻在正文里的那一段，连作者改过的字：`text` 是原文，`start` 是它在去掉章节属性以后的正文里从第几个字符起。稿纸上看别的
     * 版时藏起来的就是这一段。说不准在哪时为 null。
     */
    inProse: Nullable(Type.Object({start: Type.Integer({minimum: 0}), text: Type.String()}, {additionalProperties: false})),
    placement: DraftPlacementSchema,
}, {additionalProperties: false});
export type ChapterVersionSummary = Static<typeof ChapterVersionSummarySchema>;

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
    endingAnchor: Type.Optional(Type.String({maxLength: 200})),
    renderTarget: Type.Optional(Type.Union([Type.Literal("general"), Type.Literal("cadenza_lora")])),
}, {additionalProperties: false});
export type ContractOverrides = Static<typeof ContractOverridesSchema>;

export const StartWritingInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    requestId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    /** 不给时用现算的细纲，带作者的注释、过保密；给了就照写。 */
    outline: Type.Optional(Type.String({maxLength: 200_000})),
    targetWords: Type.Optional(Type.Integer({minimum: 100, maximum: 50_000})),
    preset: Type.Optional(WritingPresetIdSchema),
    /** Level 1 最大审修轮次（默认 1，硬顶 2）。 */
    maxRounds: Type.Optional(Type.Integer({minimum: 0, maximum: WRITING_REVIEW_HARD_CAP})),
    contractOverrides: Type.Optional(ContractOverridesSchema),
    /** 用户显式锁定的审稿角色名（若显式锁定未绑定角色则严格报 `role-unbound`；省略时走 `["fast", "main"]` 单模型友好回退）。 */
    explicitReviewerRole: Type.Optional(Type.String({minLength: 1})),
    /** 作者手改锁定的段落原句集合（命中段标为 `lockedBy: "human"`，Tune 绝不覆写）。 */
    lockedParagraphTexts: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 200})),
    /** 不给时：空章接在后面，已经有正文的换掉整章。 */
    placement: Type.Optional(DraftPlacementSchema),
    /** 写前交代或再写一版时作者说的要求（纯空白等同未写）。 */
    instruction: Type.Optional(Type.String({maxLength: WRITING_INSTRUCTION_MAX})),
    /** 按哪一稿改：写手看得到它。 */
    revises: Type.Optional(Type.Object({run: Type.String({minLength: 1}), snapshotId: Type.String({minLength: 1})}, {additionalProperties: false})),
    /** 再写一版（与某次已有运行同批互换，而非续写在其后）：写手不把该批已落盘正文当成既成前文。 */
    alternativeOf: Type.Optional(Type.Object({run: Type.String({minLength: 1})}, {additionalProperties: false})),
    /** 这一章停着没做完的那次运行，作者决定不要了：先放弃它再开始。不给时遇到它就拒绝为 `already-active`。 */
    supersede: Type.Optional(Type.String({minLength: 1})),
    /** 章名，写在后台任务与工作流列表里；不给时用文件名里的那一段。 */
    chapterName: Type.Optional(Type.String({maxLength: 200})),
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
    /** 不给时用现算的细纲，带作者的注释、过保密；给了就照写。 */
    outline: Type.Optional(Type.String({maxLength: 200_000})),
    targetWords: Type.Optional(Type.Integer({minimum: 100, maximum: 50_000})),
    maxRounds: Type.Optional(Type.Integer({minimum: 1, maximum: WRITING_REVIEW_HARD_CAP})),
    contractOverrides: Type.Optional(ContractOverridesSchema),
    explicitReviewerRole: Type.Optional(Type.String({minLength: 1})),
    lockedParagraphTexts: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 200})),
    /** 同启动时的一样。 */
    chapterName: Type.Optional(Type.String({maxLength: 200})),
}, {additionalProperties: false});
export type RefineFromSnapshotInput = Static<typeof RefineFromSnapshotInputSchema>;

export const CommitDraftInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    runId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
    chapterPath: Type.String({minLength: 1}),
    snapshotId: Type.String({minLength: 1}),
    /** 作者看着的那一稿的哈希；给了就要对得上。 */
    contentHash: Type.Optional(Type.String({minLength: 1})),
    /**
     * 作者看过的那份正文的哈希，或 `"absent"`（没有这个文件）。换掉整章时必给，磁盘上不是它就拒绝；接在后面的不用给，
     * 前面的字不会动，按磁盘此刻的接。
     */
    expectedBaselineHash: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Literal("absent")])),
    /** 操作历史分组标题。 */
    groupTitle: Type.Optional(Type.String({minLength: 1, maxLength: 200})),
    /**
     * `adopt`（缺省）：收下；同一批已经有一版在正文里的，换掉那一版。`switch`：只换掉在用的那一版，找不到就什么也不做。
     * `append`：不管在用的那一版，接在正文最后（作者在“找不到原来那段”以后自己选的）。
     */
    mode: Type.Optional(Type.Union([Type.Literal("adopt"), Type.Literal("switch"), Type.Literal("append")])),
    /** 作者看过、同意删掉的那段原文的指纹（`draft-edited` 交回的 `span.fingerprint`）；那一段后来又变了就重新问。 */
    confirmed: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
export type CommitDraftInput = Static<typeof CommitDraftInputSchema>;

/** 换掉之前要作者点头的那一段。 */
export const ReplacedSpanSchema = Type.Object({
    /** 要删掉的全部原文。 */
    removed: Type.String(),
    /** 其中不是这一版稿子原话的：作者加的、改过的几处，按先后。 */
    authored: Type.Array(Type.String()),
    /** 点头时带回来。 */
    fingerprint: Type.String({minLength: 1}),
    /** 要删的是整章正文，不只是一版稿。 */
    whole: Type.Boolean(),
}, {additionalProperties: false});
export type ReplacedSpan = Static<typeof ReplacedSpanSchema>;

export const DismissDraftInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    runId: Type.String({minLength: 1}),
    chapterId: Type.String({minLength: 1}),
}, {additionalProperties: false});
export type DismissDraftInput = Static<typeof DismissDraftInputSchema>;

export const PostVerifyInputSchema = Type.Object({
    project: Type.String({minLength: 1}),
    commitId: Type.String({minLength: 1}),
    extractCandidates: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type PostVerifyInput = Static<typeof PostVerifyInputSchema>;

export type WritingFailureCode =
    | "role-unbound"
    | "unknown-model"
    | "no-model"
    | "no-credentials"
    | "context-insufficient"
    | "invalid-style-slots"
    | "hard-gate-failed"
    | "review-incomplete"
    | "patch-conflict"
    | "baseline-changed"
    | "draft-edited"
    | "draft-missing"
    | "already-there"
    | "chapter-missing"
    | "partly-there"
    | "outline-missing"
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
    | {readonly ok: false; readonly code: WritingFailureCode; readonly detail: string; readonly run?: string; readonly role?: string; /** 只有 `draft-edited` 有。 */ readonly span?: ReplacedSpan};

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
    /**
     * 收下一稿：选定它、写进正文、记下来，是一件事。同一次运行重复收下、那一稿还在正文里时交回原来的回执，不写第二遍；写成了没来得及记
     * （正好断电）的，补上记录，也不写第二遍。
     */
    commitDraft(input: CommitDraftInput): Promise<WritingOutcome<DraftCommittedReceipt>>;
    /** 退回：这一章此刻等着决定的稿都不要了。运行与各稿留着，从运行图里还能看。 */
    dismissDraft(input: DismissDraftInput): Promise<WritingOutcome<SettledDraft>>;
    /**
     * 一稿写进正文并记下以后调用一次；重复收下交回原回执的那次不调。给记账用：回执里有运行、章、稿子、是不是停在半截与写稿时的节拍。
     * 监听之前收下的用 `acceptedDrafts` 补读。
     */
    onAccepted(listener: (receipt: DraftCommittedReceipt) => void): () => void;
    /** 一部作品里收下过的稿，早的在前；`since` 只要这个时刻（毫秒）之后的。 */
    acceptedDrafts(project: string, options?: {readonly since?: number}): Promise<WritingOutcome<readonly DraftCommittedReceipt[]>>;
    /**
     * 列出这一章的全部可用版本（含用过的与当前正用在正文里的那一版），按版号升序。`unsaved` 是编辑器里还没存盘的整份文件：给了就按它看哪一版
     * 在用、改过没有。
     */
    listVersions(project: string, chapterId: string, chapterPath?: string, unsaved?: string): Promise<WritingOutcome<readonly ChapterVersionSummary[]>>;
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

const Detail = Type.Object({detail: Type.String(), run: Type.Optional(Type.String()), role: Type.Optional(Type.String())}, {additionalProperties: false});

const startErrors = {
    "role-unbound": Detail,
    "unknown-model": Detail,
    "no-model": Detail,
    "no-credentials": Detail,
    "context-insufficient": Detail,
    "invalid-style-slots": Detail,
    "already-active": Detail,
    "request-conflict": Detail,
    "outline-missing": Detail,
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
                "draft-edited": Type.Object({detail: Type.String(), span: ReplacedSpanSchema}, {additionalProperties: false}),
                "draft-missing": Detail,
                "already-there": Detail,
                "chapter-missing": Detail,
                "partly-there": Detail,
                "project-unavailable": Detail,
                "store-unavailable": Detail,
                "write-failed": Detail,
            },
        },
        listVersions: {
            input: Type.Object({
                project: Type.String({minLength: 1}),
                chapterId: Type.String({minLength: 1}),
                chapterPath: Type.Optional(Type.String({minLength: 1})),
                /** 编辑器里还没存盘的整份文件：给了就按它看哪一版在用、改过没有。 */
                unsaved: Type.Optional(Type.String()),
            }, {additionalProperties: false}),
            output: Type.Array(ChapterVersionSummarySchema),
            effect: "read",
            errors: {"project-unavailable": Detail, "store-unavailable": Detail},
        },
        dismissDraft: {
            input: DismissDraftInputSchema,
            output: SettledDraftSchema,
            effect: "write",
            errors: {"unknown-run": Detail, "project-unavailable": Detail, "store-unavailable": Detail},
        },
        listSettled: {
            input: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
            output: Type.Array(SettledDraftSchema),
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
                "unknown-model": Detail,
                "no-credentials": Detail,
                "project-unavailable": Detail,
            },
        },
    },
    events: {
        /** 这部作品里作者决定过的运行；订阅时先交一份，之后每次收下、退回再交整份。 */
        settled: {
            filter: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
            payload: Type.Array(SettledDraftSchema),
        },
    },
});

export type {FlowOutcome};
