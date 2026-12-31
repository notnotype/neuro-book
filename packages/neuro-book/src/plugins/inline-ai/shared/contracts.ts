/**
 * `nbook.inline-ai` 的合同（docs/specs/workbench/inline-ai.md）：正文里按选区改写、接着写。服务端只做一件事：收下这次要的原文、前后文与
 * 本章参考，调一次模型，把文字流回来；它不建会话、不记历史、不读作品文件。浏览器服务 `inlineAiKey` 给正文编辑器用，剧情插件把
 * “这一章的拍、知情与伏笔”登记进来，两边互不认识。两端共用，不碰 DOM、Bun 与 Node API。
 */

import type {Ref} from "@vue/reactivity";
import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {HistoryRevert} from "nbook/plugins/history/shared/contracts";
import type {AiAssist} from "nbook/plugins/onboarding/shared/contracts";

export type {AiAssist};

export const INLINE_AI_PLUGIN = "nbook.inline-ai";

/** 一次最多改这么多字，几处一起改时合起来算：再长就该交给写作助手，逐字对照也看不过来。 */
export const INLINE_SELECTION_MAX = 4000;
/** 带给模型的前文与后文各多少字。 */
export const INLINE_BEFORE_CHARS = 3000;
export const INLINE_AFTER_CHARS = 800;
/** 一次最多圈这么多处；两处之间最多带多少字，再长去掉中间。 */
export const INLINE_PLACES_MAX = 10;
export const INLINE_BETWEEN_CHARS = 600;
export const INLINE_INSTRUCTION_MAX = 1000;

const NOTES = {maxItems: 40};
const PlaceSchema = Type.Object({
    /** 要改的原文；写新稿时为空。 */
    selection: Type.String({maxLength: INLINE_SELECTION_MAX}),
    /** 第一处是它前面的正文；后面的各处是与上一处之间的正文。 */
    before: Type.String({maxLength: INLINE_BEFORE_CHARS}),
}, {additionalProperties: false});
const InlineRequestSchema = Type.Object({
    /** `rewrite` 改写各处的 `selection`；`continue` 接在 `before` 后面写一段；`beat` 按 `beat` 这一拍写。 */
    task: Type.Union([Type.Literal("rewrite"), Type.Literal("continue"), Type.Literal("beat")]),
    /** 作者写的要求；可以为空。 */
    instruction: Type.String({maxLength: INLINE_INSTRUCTION_MAX}),
    /** 一句要求管的几处，按正文里的先后。写新稿、换一版与接着改时只有一处。 */
    places: Type.Array(PlaceSchema, {minItems: 1, maxItems: INLINE_PLACES_MAX}),
    /** 最后一处后面的正文。 */
    after: Type.String({maxLength: INLINE_AFTER_CHARS}),
    beat: Type.String({maxLength: 1000}),
    /** 本章参考：这一章的拍、在场人物各知道什么、伏笔。没有的是空数组。 */
    beats: Type.Array(Type.String({maxLength: 400}), NOTES),
    knowing: Type.Array(Type.String({maxLength: 400}), NOTES),
    foreshadows: Type.Array(Type.String({maxLength: 400}), NOTES),
    /** 这一处的上一版；第一次写、几处一起写时为空。 */
    previous: Type.String({maxLength: INLINE_SELECTION_MAX * 3}),
    /** 为真是在上一版上按 `instruction` 接着改（“继续微调”），为假是照原来的要求另写一版。 */
    refine: Type.Boolean(),
    /** 绑定窗口所属作品 id：仅用于隔离提示词缓存分片键；未绑定作品时省略，不跨无项目窗口共享。 */
    project: Type.Optional(Type.String({minLength: 1, maxLength: 200})),
}, {additionalProperties: false});
export type InlineRequest = Static<typeof InlineRequestSchema>;

/**
 * 没写成的几类原因：`unconfigured` 是还没有能用的模型（没选、没密钥、角色没绑），界面引导去设置；`auth`、`quota`、`rate-limit`、`network` 各自有
 * 不同的下一步；其余归 `provider`。
 */
const FailureSchema = Type.Union([Type.Literal("unconfigured"), Type.Literal("auth"), Type.Literal("quota"), Type.Literal("rate-limit"), Type.Literal("network"), Type.Literal("provider")]);
export type InlineFailure = Static<typeof FailureSchema>;

const InlineResultSchema = Type.Union([
    /** 与请求里的几处一一对应；模型漏掉的那一处为 null。`cut`：撞上输出上限，这一处的文字停在半截。 */
    Type.Object({outcome: Type.Literal("text"), texts: Type.Array(Type.Union([Type.Object({text: Type.String(), cut: Type.Boolean()}, {additionalProperties: false}), Type.Null()]))}, {additionalProperties: false}),
    Type.Object({outcome: Type.Literal("failed"), reason: FailureSchema}, {additionalProperties: false}),
    Type.Object({outcome: Type.Literal("aborted")}, {additionalProperties: false}),
]);
export type InlineResult = Static<typeof InlineResultSchema>;

/** 认一次生成：窗口自己取，方法与事件用同一个。 */
const GenerationId = Type.String({pattern: "^[A-Za-z0-9-]{8,64}$"});

export const inlineAiContract = defineRemoteService({
    id: "nbook.inline-ai/writer",
    version: 2,
    provider: "server",
    callers: ["browser"],
    methods: {
        /** 写一次，几处合成一次请求。返回的是完整的稿，事件只是边写边看；断线重连后事件可能缺一截，以返回的为准。取消经调用的 `signal`。 */
        generate: {input: Type.Object({id: GenerationId, request: InlineRequestSchema}, {additionalProperties: false}), output: InlineResultSchema, effect: "write"},
    },
    events: {
        /** 新来的一截；`place` 是第几处（从 0 起），`at` 是它在那一处的稿里从第几个字符开始，对不上的（漏过一截）丢掉。 */
        delta: {filter: Type.Object({id: GenerationId}, {additionalProperties: false}), payload: Type.Object({id: GenerationId, place: Type.Integer({minimum: 0, maximum: INLINE_PLACES_MAX - 1}), at: Type.Integer({minimum: 0}), text: Type.String()}, {additionalProperties: false})},
    },
});

// ── 浏览器服务 ──

/** 本章的一拍，作者给起稿菜单与续写用。 */
export interface InlineBeat {
    readonly id: string;
    /** 在本章里第几拍，从 1 起。 */
    readonly order: number;
    readonly text: string;
    /** 交给模型的完整说法（带人物、地点、说明）。 */
    readonly detail: string;
    /** 正文里已经有它（或写过、对应的正文挪走了）：起稿菜单与续写不再提它。 */
    readonly written: boolean;
    /** 写过的拍在正文里的原句，拍标按它找段落；没写过为 null。 */
    readonly quote: string | null;
}

/** 在场的某人还不知道（或误信、起疑）的一件事：写的时候不能让他露出知道的样子。 */
export interface InlineKnowing {
    readonly id: string;
    /** 一句给作者看的话，例如“林汐还不知道灯塔是谁点的”。 */
    readonly text: string;
    /** 作者标了保密的排在前面，提醒那一行优先写它。 */
    readonly guarded: boolean;
    /** 讲到它的拍（`InlineBeat.id`）：文末那条带子摆着其中一拍时提醒。 */
    readonly beats: readonly string[];
}

/** 正在写的这一章的参考；不是一章、作品没有剧情数据时各项为空。 */
export interface InlineChapter {
    readonly beats: Readonly<Ref<readonly InlineBeat[]>>;
    readonly knowing: Readonly<Ref<readonly InlineKnowing[]>>;
    readonly foreshadows: Readonly<Ref<readonly string[]>>;
}

/** 剧情插件登记的一份来源：`open` 在组件的 `setup`（或 effect 作用域）里调用，监听跟着它一起停。 */
export interface InlineChapterSource {
    open(address: Readonly<Ref<string | null>>): InlineChapter;
}

export interface InlineAiService {
    /** 作者选的 AI 辅助程度；没装引导插件时是缺省的“轻量协作”。 */
    readonly assist: Readonly<Ref<AiAssist>>;
    readonly chapterSource: Readonly<Ref<InlineChapterSource | null>>;
    /** 登记章的参考来源，返回撤下它的函数；只认最后登记的一份。 */
    registerChapterSource(source: InlineChapterSource): () => void;
    /** 撤回写作助手落盘的改动（docs/specs/workspace/history.md 输出 14、16）；没装历史插件时为 null。 */
    readonly history: Readonly<Ref<HistoryRevert | null>>;
    /** 历史插件把撤回登记进来，返回撤下它的函数。 */
    registerHistory(history: HistoryRevert): () => void;
    /** 写一次；`onText` 收到第几处（从 0 起）与它此刻为止的全文。连不上服务端时算 `network`。 */
    generate(request: InlineRequest, options: {readonly signal: AbortSignal; readonly onText: (place: number, text: string) => void}): Promise<InlineResult>;
}

export const inlineAiKey: ServiceKey<InlineAiService> = defineServiceKey<InlineAiService>("nbook.inline-ai/inline-ai");
