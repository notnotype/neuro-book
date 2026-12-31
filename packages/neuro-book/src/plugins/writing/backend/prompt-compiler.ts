/**
 * 四区缓存安全提示词编译器、防指令打架校验器与自适应 `reasoning.off` 输出预算计算器
 * （docs/specs/writing/pipeline.md 输出 3）：
 *
 * - `STYLE` 标签去重后严格限制为 `1..2` 个互容标签，互斥组合（如 `MINIMALIST` 与 `ORNATE`）或超 2 标签直接拒绝；
 * - 幽默条款仅在 `mode === "EXPAND" && (humor >= 2 || style 含 LIGHTHEARTED)` 时条件渲染；严肃章、双尺 Reviewer 与 Tune 零注入；
 * - 文风尺只收 `<= 400 tok` 的紧凑审校规约与同步的 `scenePatch` 临时切风豁免，绝不吞长范文；
 * - 按 `ModelInfo.reasoning.off`（`disable / lowest / none`）自适应推理开关与 `maxTokens`（`6144 / 12288 / 16384`），不足 `4096` 可用输出空间时前置拒绝为 `context-insufficient`。
 */

import type {ModelInfo} from "@notnotype/nb-harness/kernel/contracts";
import {Type} from "typebox";
import type {TSchema} from "typebox";

import {FlowError} from "nbook/plugins/workflow/shared/contracts";

import {WRITING_MIN_OUTPUT_TOKENS} from "../shared/contracts";
import type {
    ChapterContract,
    ChapterSlots,
    DraftJoin,
    ParagraphSpan,
    PipelineInvariant,
    StyleSpec,
} from "../shared/contracts";
import type {TuneWindow} from "../shared/patcher";
import type {AiWritingNote} from "./context-reader";

const INCOMPATIBLE_STYLE_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ["MINIMALIST", "ORNATE"],
    ["COLD_HARD", "COZY_HEALING"],
    ["SOLEMN", "LIGHTHEARTED"],
];

const LIGHTHEARTED_TAGS = new Set(["LIGHTHEARTED", "COMEDIC", "WITTY", "轻快", "幽默"]);

/** 校验并归一化 `1..2` 个互容文风标签。 */
export function normalizeAndValidateStyleSlots(rawTags: readonly string[]): string[] {
    const deduped: string[] = [];
    for (const raw of rawTags) {
        const tag = raw.trim().toUpperCase();
        if (tag === "") continue;
        if (!deduped.includes(tag)) deduped.push(tag);
    }
    if (deduped.length === 0) return ["NATURAL"];
    if (deduped.length > 2) {
        throw new FlowError(
            "invalid-style-slots",
            `STYLE slots allow at most 2 compatible tags, got ${String(deduped.length)} (${deduped.join(", ")})`,
        );
    }
    if (deduped.length === 2) {
        const [a, b] = [deduped[0]!, deduped[1]!];
        for (const [left, right] of INCOMPATIBLE_STYLE_PAIRS) {
            if ((a === left && b === right) || (a === right && b === left)) {
                throw new FlowError("invalid-style-slots", `incompatible STYLE tags: ${a} + ${b}`);
            }
        }
    }
    return deduped;
}

export function formatControlHeader(slots: ChapterSlots): string {
    return [
        `[MODE:${slots.mode}]`,
        `[GENRE:${slots.genre}]`,
        `[STYLE:${slots.style.join("+")}]`,
        `[PACE:${slots.pace}]`,
        `[DIALOGUE:${slots.dialogue}]`,
        `[HUMOR:${String(slots.humor)}]`,
        `[ADHERENCE:${slots.adherence}]`,
    ].join(" ");
}

export function shouldInjectHumorClause(slots: ChapterSlots): boolean {
    if (slots.mode !== "EXPAND") return false;
    if (slots.humor >= 2) return true;
    return slots.style.some((tag) => LIGHTHEARTED_TAGS.has(tag));
}

export interface AdaptiveModelBudget {
    readonly maxTokens: number;
    readonly disableReasoning?: boolean;
    readonly effort?: string;
}

/** 按模型 `reasoning.off` 能力计算写手自适应输出预算，并核验正文空间不少于 `4096` token。 */
export function computeWriterModelBudget(
    info: ModelInfo,
    estimatedPromptChars: number,
    targetWords: number,
): AdaptiveModelBudget {
    const maxOutput = info.maxOutput ?? 16_384;
    if (maxOutput < WRITING_MIN_OUTPUT_TOKENS) {
        throw new FlowError(
            "context-insufficient",
            `model ${info.id} maxOutput (${String(maxOutput)}) is below minimum required ${String(WRITING_MIN_OUTPUT_TOKENS)}`,
        );
    }

    const reasoning = info.reasoning;
    const offMode =
        reasoning === undefined || reasoning.kind === "none"
            ? "disable"
            : reasoning.kind === "fixed"
                ? "none"
                : reasoning.off;
    let targetMaxTokens: number;
    let disableReasoning: boolean | undefined;
    let effort: string | undefined;

    // 一个汉字最多约两个 token；写长章时预算跟着字数走，不让正文写到一半被截断。
    const prose = targetWords * 2;
    if (offMode === "disable") {
        disableReasoning = true;
        targetMaxTokens = Math.min(Math.max(6144, prose), maxOutput);
    } else if (offMode === "lowest") {
        effort = reasoning?.kind === "levels" ? reasoning.levels[0] : info.efforts[0];
        targetMaxTokens = Math.min(Math.max(12_288, prose + 4096), maxOutput);
    } else {
        // off === "none" 或 reasoning.kind === "fixed"：强制思考模型不传 disableReasoning，抬升总预算以防思考吃光正文。
        targetMaxTokens = Math.min(Math.max(16_384, prose + 8192), maxOutput);
    }

    // 粗略按 1 中文字符 ≈ 1 token 估算输入占用，确保上下文窗口留足 >= 4096 正文生成空间。
    const estimatedInputTokens = Math.ceil(estimatedPromptChars * 0.85);
    const minNeededOutput = offMode === "none" ? WRITING_MIN_OUTPUT_TOKENS + 2048 : WRITING_MIN_OUTPUT_TOKENS;
    if (info.contextWindow > 0 && info.contextWindow - estimatedInputTokens < minNeededOutput) {
        throw new FlowError(
            "context-insufficient",
            `model ${info.id} contextWindow (${String(info.contextWindow)}) leaves fewer than ${String(minNeededOutput)} output tokens`,
        );
    }

    return {
        maxTokens: Math.max(WRITING_MIN_OUTPUT_TOKENS, targetMaxTokens),
        ...(disableReasoning === true ? {disableReasoning: true} : {}),
        ...(effort !== undefined ? {effort} : {}),
    };
}

export interface CompiledPrompt {
    readonly system: string;
    readonly user: string;
}

/** 四区缓存安全编译 Writer 提示词（通用模型档 vs Cadenza/LoRA 专精档）。 */
export function compileWriterPrompt(input: {
    readonly contract: ChapterContract;
    readonly styleSpec: StyleSpec;
    readonly charterSummary: string;
    readonly pipelineBriefText: string;
    readonly outline: string;
    /** 这一章已经写好的正文；稿子接在它后面。 */
    readonly written?: string;
    readonly join?: DraftJoin;
    /** 再写一版：作者的要求与他看过的那一稿。 */
    readonly instruction?: string;
    readonly previousDraft?: string;
    readonly aiNotes: readonly AiWritingNote[];
    readonly targetWords: number;
    readonly endingAnchor?: string;
    readonly maxContextWindow?: number;
}): CompiledPrompt {
    const {contract, styleSpec} = input;
    const controlHeader = formatControlHeader(contract.slots);

    if (styleSpec.renderTarget === "cadenza_lora") {
        // Cadenza / LoRA 专精分布：~120 tok 极简系统词 + 7 槽位连续控制头 + <= 3 句微锚句（零长范文）。
        const anchors = styleSpec.microSentences.slice(0, 3);
        const system = [
            "你是长篇小说章节写手。严格遵循控制槽位与剧情承重墙直接写出章节正文，不输出标题说明、大纲复述、总结陈词或任何自陈报告。",
            anchors.length > 0 ? `语感锚句：\n${anchors.map((s) => `- ${s}`).join("\n")}` : "",
        ].filter(Boolean).join("\n\n");

        const user = [
            controlHeader,
            renderInvariantsSection(ownInvariants(contract.invariants, input.pipelineBriefText)),
            input.pipelineBriefText || `## 细纲\n${input.outline}`,
            renderVolatileTail(contract.slots, styleSpec, input.aiNotes),
            renderWritten(input),
            renderZone3Command(input),
        ].filter(Boolean).join("\n\n");

        return {system, user};
    }

    // 通用模型四区装配：若上下文窗口吃紧，优先裁剪 excerpts 例文，绝不丢弃承重墙不变量。
    const baseSystemParts = [
        "你是长篇小说主笔。只输出纯净的小说章节正文，严禁在开头或结尾输出“好的”“以下是正文”、分栏自陈报告、字数统计或创作解释。",
        `## 叙事立场\n${styleSpec.stance}`,
        styleSpec.axes.length > 0 ? `## 叙事维度与手法\n${styleSpec.axes.map((a) => `- ${a}`).join("\n")}` : "",
        styleSpec.taboos.length > 0
            ? `## 忌讳红线与替代写法\n${styleSpec.taboos.map((t) => `- 忌：${t.forbid} → 改用：${t.replaceWith}`).join("\n")}`
            : "",
    ].filter(Boolean);

    let excerptsBlock =
        styleSpec.excerpts.length > 0
            ? `## 语感范文（仅体会句法呼吸，严禁照抄人名与情节）\n${styleSpec.excerpts.join("\n\n---\n\n")}`
            : "";

    const zone1 = [
        controlHeader,
        input.charterSummary !== "" ? `## 作品基调摘要\n${input.charterSummary}` : "",
        input.pipelineBriefText || `## 细纲\n${input.outline}`,
        renderInvariantsSection(ownInvariants(contract.invariants, input.pipelineBriefText)),
    ].filter(Boolean).join("\n\n");

    const zone2 = [renderVolatileTail(contract.slots, styleSpec, input.aiNotes), renderWritten(input)].filter(Boolean).join("\n\n");
    const zone3 = renderZone3Command(input);
    const user = [zone1, zone2, zone3].filter(Boolean).join("\n\n");

    if (
        excerptsBlock !== ""
        && input.maxContextWindow !== undefined
        && input.maxContextWindow > 0
        && baseSystemParts.join("\n\n").length + excerptsBlock.length + user.length > input.maxContextWindow * 0.65
    ) {
        excerptsBlock = "";
    }

    const system = [...baseSystemParts, excerptsBlock].filter(Boolean).join("\n\n");
    return {system, user};
}

/** 秘密在简报里讲过一遍、说清了是要守住的：写手的承重墙里不再列，免得读成必须写出来。审稿尺照旧逐条核。 */
const ownInvariants = (invariants: readonly PipelineInvariant[], brief: string): readonly PipelineInvariant[] =>
    invariants.filter((inv) => inv.kind !== "secrecy_gate" || !inv.statement.split("；").every((line) => brief.includes(line)));

function renderInvariantsSection(invariants: readonly PipelineInvariant[]): string {
    if (invariants.length === 0) return "";
    const lines = invariants.map((inv) => `- [${inv.id}] (${inv.kind}) ${inv.statement}`);
    return `## 本章不可违背承重墙\n${lines.join("\n")}`;
}

function renderVolatileTail(
    slots: ChapterSlots,
    styleSpec: StyleSpec,
    aiNotes: readonly AiWritingNote[],
): string {
    const parts: string[] = [];
    if (styleSpec.scenePatch !== null && styleSpec.scenePatch !== "") {
        parts.push(`## 本章临时切风增量\n${styleSpec.scenePatch}`);
    }
    if (aiNotes.length > 0) {
        parts.push(`## 作者创作便签\n${aiNotes.map((n) => `- ${n.content}`).join("\n")}`);
    }
    // 幽默条款严格条件渲染：严肃章零注入！
    if (shouldInjectHumorClause(slots)) {
        parts.push(
            `## 轻快幽默节奏（HUMOR=${String(slots.humor)}）\n利用人物性格反差、冷面吐槽或错位反应自然制造轻快感，禁止生硬谐音梗、网络烂梗或破坏主线悬念。`,
        );
    }
    return parts.join("\n\n");
}

interface WrittenSoFar {
    readonly written?: string;
    readonly join?: DraftJoin;
    readonly instruction?: string;
    readonly previousDraft?: string;
}

/** 已有正文与上一稿各最多给这么多字；太长时留末尾，接着写最要紧的是停在哪。 */
const WRITTEN_MAX_CHARS = 16_000;

const tailOf = (text: string): string => (text.length > WRITTEN_MAX_CHARS ? `（前面的略）\n${text.slice(-WRITTEN_MAX_CHARS)}` : text);

function renderWritten({written, instruction, previousDraft}: WrittenSoFar): string {
    const parts: string[] = [];
    if (written !== undefined && written.trim() !== "") parts.push(`## 这一章已经写好的正文\n${tailOf(written.trim())}`);
    if (previousDraft !== undefined) parts.push(`## 上一稿（作者看过，没有收下）\n${tailOf(previousDraft.trim())}`);
    if (instruction !== undefined) parts.push(`## 作者对这一稿的要求\n${instruction}`);
    return parts.join("\n\n");
}

function renderZone3Command(input: WrittenSoFar & {readonly targetWords: number; readonly endingAnchor?: string}): string {
    const {written, join, endingAnchor} = input;
    const lines = [`## 本轮起稿指令\n目标字数约 ${String(input.targetWords)} 字。保持场景连贯、段落有呼吸感，直接从正文第一句开始写。`];
    if (written !== undefined && written.trim() !== "") {
        lines.push("这一章已经写了一部分，见“这一章已经写好的正文”。从它停下的地方往后写：先对照细纲看写到了哪一拍，写过的情节、对话和描写不要再写一遍，也不要概括前文，只写还没写到的。");
        if (join === "sentence") lines.push("已有正文停在半句上。第一个字就接在它最后一个字后面，先把这一句写完，再往下写；不要重复那半句，不要另起一段重讲。");
    }
    if (input.previousDraft !== undefined) lines.push("上一稿作者没有收下。按作者的要求重新写一稿完整的，不要只交回改动的地方，也不要解释改了什么。");
    if (endingAnchor !== undefined && endingAnchor.trim() !== "") {
        lines.push(`章末停顿落点要求：${endingAnchor.trim()}（写到此处即收束留白，之后不再续写）。`);
    }
    return lines.join("\n");
}

/* ---------- 双尺审稿与聚类局部修稿（Tune）提示词与结构化 Schema ---------- */

export const PlotRulerAnswerSchema = Type.Object({
    invariantViolations: Type.Array(
        Type.Object({
            invariantId: Type.String(),
            severity: Type.Union([Type.Literal("blocker"), Type.Literal("major"), Type.Literal("minor")]),
            kind: Type.Union([Type.Literal("positive_conflict"), Type.Literal("missing_fact")]),
            paraId: Type.Optional(Type.String()),
            quote: Type.Optional(Type.String()),
            summary: Type.String(),
            fixInstruction: Type.String(),
        }, {additionalProperties: false}),
    ),
    spanIssues: Type.Array(
        Type.Object({
            category: Type.String(),
            severity: Type.Union([Type.Literal("blocker"), Type.Literal("major"), Type.Literal("minor")]),
            paraId: Type.String(),
            quote: Type.String(),
            summary: Type.String(),
            fixInstruction: Type.String(),
        }, {additionalProperties: false}),
    ),
}, {additionalProperties: false});

export const StyleRulerAnswerSchema = Type.Object({
    spanIssues: Type.Array(
        Type.Object({
            category: Type.String(),
            severity: Type.Union([Type.Literal("blocker"), Type.Literal("major"), Type.Literal("minor")]),
            paraId: Type.String(),
            quote: Type.String(),
            summary: Type.String(),
            fixInstruction: Type.String(),
        }, {additionalProperties: false}),
    ),
    keepSpans: Type.Array(
        Type.Object({
            paraId: Type.String(),
            quote: Type.String(),
            reason: Type.String(),
        }, {additionalProperties: false}),
    ),
}, {additionalProperties: false});

export const TuneWindowAnswerSchema: TSchema = Type.Object({
    replacement: Type.String(),
}, {additionalProperties: false});

function renderNumberedParagraphs(text: string, paragraphs: readonly ParagraphSpan[]): string {
    return paragraphs
        .map((p) => `[${p.paraId}] ${text.slice(p.startOffset, p.endOffset)}`)
        .join("\n\n");
}

export function compilePlotRulerPrompt(input: {
    readonly invariants: readonly PipelineInvariant[];
    readonly pipelineBriefText: string;
    readonly outline: string;
    /** 草稿接在它后面；不在待审之列。 */
    readonly written: string;
    readonly text: string;
    readonly paragraphs: readonly ParagraphSpan[];
}): CompiledPrompt {
    const system =
        "你是剧情承重墙审稿尺。只检查草稿是否违反给定的承重墙不变量（人物知情越界、马甲称谓穿帮、漏写关键伏笔、违反章末落点）或出现严重逻辑硬伤。secrecy_gate 是要守住的秘密，没写出来不算漏写。"
        + "严禁打总分，严禁挑剔修辞偏好；所有正事实问题必须原样摘录对应 `[paraId]` 中的原文短句（不少于 4 个汉字），没有实锤问题返回空数组。";

    const user = [
        renderInvariantsSection(input.invariants) || "## 本章不可违背承重墙\n无额外特殊禁令",
        input.pipelineBriefText || `## 细纲\n${input.outline}`,
        ...(input.written.trim() === "" ? [] : [`## 这一章已经写好的正文（草稿接在它后面；只用来看前情，写过的内容不算草稿漏写）\n${tailOf(input.written.trim())}`]),
        `## 待审草稿段落\n${renderNumberedParagraphs(input.text, input.paragraphs)}`,
    ].join("\n\n");

    return {system, user};
}

/**
 * 编译 `[MODE:DETECT_AI]` 瘦身文风尺提示词：
 * 只注入紧凑 `StyleAuditRubric`（`<= 400 tok`）与同步的 `scenePatch` 临时切风豁免，绝不注入长范文 `excerpts`，也绝不注入幽默条款。
 */
export function compileStyleRulerPrompt(input: {
    readonly slots: ChapterSlots;
    readonly styleSpec: StyleSpec;
    readonly text: string;
    readonly paragraphs: readonly ParagraphSpan[];
}): CompiledPrompt {
    const rubricLines = [
        `[MODE:DETECT_AI] [GENRE:${input.slots.genre}] [STYLE:${input.slots.style.join("+")}]`,
        "你是去 AI 味与文风审稿尺。只做两件事：① 抓出明显的 AI 总结腔、陈词滥调与违反忌讳红线的原句病灶（非严重毁文气的瑕疵只标 minor/major，只有严重总结腔、明显 AI 套话或硬碰忌讳红线才标 blocker）；② 标出写得鲜活有留白、后续修稿绝对不许破坏的高光原句（keepSpans）。",
        `立场基准：${input.styleSpec.stance.slice(0, 220)}`,
        input.styleSpec.taboos.length > 0
            ? `忌讳红线：${input.styleSpec.taboos.map((t) => `${t.forbid}（应改用${t.replaceWith}）`).join("；")}`
            : "",
        input.styleSpec.scenePatch !== null && input.styleSpec.scenePatch !== ""
            ? `本章生效的临时切风豁免（凡符合此切风要求的写法一律放行，不得判错）：${input.styleSpec.scenePatch}`
            : "",
        "每条引文必须逐字摘自目标 `[paraId]` 且不少于 4 个有效汉字，严禁输出模糊总分。",
    ].filter(Boolean);

    return {
        system: rubricLines.join("\n"),
        user: `## 待审草稿段落\n${renderNumberedParagraphs(input.text, input.paragraphs)}`,
    };
}

/** 编译邻段聚类窗口局部外科修稿（Tune，`ADHERENCE=STRICT`）提示词：零幽默注入，最小保密禁令。 */
export function compileTuneWindowPrompt(input: {
    readonly slots: ChapterSlots;
    readonly styleSpec: StyleSpec;
    readonly invariants: readonly PipelineInvariant[];
    readonly window: TuneWindow;
    readonly missingKeepQuotesOnRetry?: readonly string[];
}): CompiledPrompt {
    const tuneHeader = formatControlHeader({...input.slots, mode: "REWRITE", adherence: "STRICT"});
    const forbiddenTerms = [
        ...new Set(input.invariants.flatMap((inv) => inv.forbiddenTerms ?? [])),
    ];

    const system = [
        "你是局部外科修稿师（ADHERENCE=STRICT）。只针对 <SELECTION> 窗口内列出的具体病灶做最小必要句段修补，保持原有叙事口吻、人物动作衔接与段落结构，严禁大段扩写或替作者加戏总结。",
        `文风立场：${input.styleSpec.stance.slice(0, 240)}`,
        input.styleSpec.scenePatch !== null ? `临时切风遵循：${input.styleSpec.scenePatch}` : "",
        forbiddenTerms.length > 0 ? `绝对禁止出现的称呼或词项：${forbiddenTerms.join("、")}` : "",
    ].filter(Boolean).join("\n");

    const issuesText = input.window.issues
        .map((iss, idx) => `${String(idx + 1)}. 病灶${iss.quote === undefined ? "" : `“${iss.quote}”`}：${iss.summary} → 修改要求：${iss.fixInstruction}`)
        .join("\n");

    const keepText =
        input.window.requiredKeepQuotes.length > 0
            ? `## 必须逐字一字不差保留的高光原句（keepSpans）\n${input.window.requiredKeepQuotes.map((q) => `- 「${q}」`).join("\n")}`
            : "";

    const retryAlert =
        input.missingKeepQuotesOnRetry !== undefined && input.missingKeepQuotesOnRetry.length > 0
            ? `## 警告：上一版修补弄丢了以下必须逐字保留的原句，本次必须在 replacement 中原封不动包含它们\n${input.missingKeepQuotesOnRetry.map((q) => `- ${q}`).join("\n")}`
            : "";

    const user = [
        tuneHeader,
        `<BEFORE>\n${input.window.beforeContext || "（章首）"}\n</BEFORE>`,
        `<SELECTION>\n${input.window.selectionText}\n</SELECTION>`,
        `<AFTER>\n${input.window.afterContext || "（章末）"}\n</AFTER>`,
        `## 待修病灶清单\n${issuesText}`,
        keepText,
        retryAlert,
        "只交回修补后的 `<SELECTION>` 对应正文字符串（填入 `replacement`），不要包含 `<BEFORE>`、`<AFTER>` 或任何 XML 标签。",
    ].filter(Boolean).join("\n\n");

    return {system, user};
}
