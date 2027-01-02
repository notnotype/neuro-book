/**
 * `nbook.inline-ai` 的合同（docs/specs/workbench/inline-ai.md）：正文里按选区改写、接着写。每部作品一场对话：窗口把一句话连同它管的几处原文、
 * 前后文与本章参考交给服务端，服务端送进自己的 Agent 会话，再把回复按号分回那几处。服务端不读作品文件，也不写：稿由编辑器画成草稿。浏览器服务
 * `inlineAiKey` 给正文编辑器用，剧情插件把“这一章的拍、知情与伏笔”登记进来，两边互不认识。两端共用，不碰 DOM、Bun 与 Node API。
 */

import type {ComposerEffortView, ComposerGroupView, ComposerModelView, ComposerRoleView} from "@notnotype/nb-agent-ui";
import type {Ref} from "@vue/reactivity";
import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {HistoryRevert} from "nbook/plugins/history/shared/contracts";
import type {AiAssist} from "nbook/plugins/onboarding/shared/contracts";

export type {AiAssist};

export const INLINE_AI_PLUGIN = "nbook.inline-ai";

/** 一次最多改这么多字，几处一起改时合起来算：再长就该交给写作助手，逐字对照也看不过来。 */
export const INLINE_SELECTION_MAX = 4000;
/** 带给模型的前文与后文各多少字（后文留足 2400 字，光标在章首提问“这一章写了什么”也能看清整章脉络）。 */
export const INLINE_BEFORE_CHARS = 3000;
export const INLINE_AFTER_CHARS = 2400;
/** 一次最多圈这么多处；两处之间最多带多少字，再长去掉中间。 */
export const INLINE_PLACES_MAX = 10;
export const INLINE_BETWEEN_CHARS = 600;
export const INLINE_INSTRUCTION_MAX = 1000;
/** 前端随请求注入的 `@` 引用与技能上限：保持后端不读作品文件、无工具低延迟不变量。 */
export const INLINE_REFERENCES_MAX = 8;
export const INLINE_REFERENCE_EXCERPT_MAX = 6000;
export const INLINE_SKILLS_MAX = 8;
export const INLINE_SKILL_INSTRUCTIONS_MAX = 6000;
/** 会话用的岗位（Profile）：不给人选，没有工具。 */
export const INLINE_PROFILE = "nbook.inline-ai.writer";
/** 一处的号：窗口取，同一场对话里不重复。模型照抄它，所以短、只有小写字母与数字。 */
export const INLINE_KEY_PATTERN = "^[a-z0-9]{2,12}$";
/**
 * 窗口在 `sessionStorage` 里记没收下的稿用的键前缀，后面接文档地址。稿纸（`nbook.markdown`）照它写；复制出来的标签页由这里按它清掉带过来的稿。
 */
export const INLINE_KEPT_PREFIX = "nbook.inline-ai/draft:";

const NOTES = {maxItems: 40};
const PlaceSchema = Type.Object({
    key: Type.String({pattern: INLINE_KEY_PATTERN}),
    /** 原文开头几个字，往回看时认它。 */
    quote: Type.String({maxLength: 60}),
    /** 说的是这场对话里正在写的同一处：前后文不重发。补充说明在同一轮里答，`selection` 也为空；稍后发送到了下一轮，带上原文。 */
    again: Type.Optional(Type.Literal(true)),
    /** 要改的原文（批注只标几个字时带上了所在的整句）；写新稿时为空。 */
    selection: Type.String({maxLength: INLINE_SELECTION_MAX}),
    /** 第一处是它前面的正文；后面的各处是与上一处之间的正文。 */
    before: Type.String({maxLength: INLINE_BEFORE_CHARS}),
    /** 这一处自己的修改意见（来自批注）；没有时省略。 */
    note: Type.Optional(Type.String({maxLength: INLINE_INSTRUCTION_MAX})),
    /** 批注实际标出的局部字词（`selection` 扩成了整句时告诉模型重点改哪里）；与 `selection` 相同时省略。 */
    focus: Type.Optional(Type.String({maxLength: INLINE_SELECTION_MAX})),
}, {additionalProperties: false});
const ReferenceSchema = Type.Object({
    label: Type.String({minLength: 1, maxLength: 160}),
    address: Type.Optional(Type.String({maxLength: 2000})),
    excerpt: Type.String({maxLength: INLINE_REFERENCE_EXCERPT_MAX}),
}, {additionalProperties: false});
export type InlineReference = Static<typeof ReferenceSchema>;

const SkillRefSchema = Type.Object({
    id: Type.String({minLength: 1, maxLength: 160}),
    name: Type.String({minLength: 1, maxLength: 160}),
    instructions: Type.String({maxLength: INLINE_SKILL_INSTRUCTIONS_MAX}),
}, {additionalProperties: false});
export type InlineSkillRef = Static<typeof SkillRefSchema>;

export const InlineTaskSchema = Type.Union([
    Type.Literal("chat"),
    Type.Literal("rewrite"),
    Type.Literal("polish"),
    Type.Literal("expand"),
    Type.Literal("shorten"),
    Type.Literal("continue"),
    Type.Literal("bridge"),
    Type.Literal("beat"),
]);
export type InlineTaskKind = Static<typeof InlineTaskSchema>;

export const InlineRequestSchema = Type.Object({
    /** `chat` 舱内纯问答；`rewrite`/`polish`/`expand`/`shorten` 改写各处；`continue` 续写；`bridge` 两段承接过渡；`beat` 按拍起稿。 */
    task: InlineTaskSchema,
    /** 作者写的要求；可以为空。 */
    instruction: Type.String({maxLength: INLINE_INSTRUCTION_MAX}),
    /** 一句要求管的几处，按正文里的先后；`chat` 与无选区审改可为空数组。 */
    places: Type.Array(PlaceSchema, {minItems: 0, maxItems: INLINE_PLACES_MAX}),
    /** 最后一处后面的正文。 */
    after: Type.String({maxLength: INLINE_AFTER_CHARS}),
    beat: Type.String({maxLength: 1000}),
    /** 本章参考：这一章的拍、在场人物各知道什么、伏笔。没有的是空数组。 */
    beats: Type.Array(Type.String({maxLength: 400}), NOTES),
    knowing: Type.Array(Type.String({maxLength: 400}), NOTES),
    foreshadows: Type.Array(Type.String({maxLength: 400}), NOTES),
    /** 前端按需读取并限长传入的 `@` 引用片段（设定/人物/章节）；服务端不读作品文件。 */
    references: Type.Optional(Type.Array(ReferenceSchema, {maxItems: INLINE_REFERENCES_MAX})),
    /** 前端按需传入的本轮技能约束。 */
    skills: Type.Optional(Type.Array(SkillRefSchema, {maxItems: INLINE_SKILLS_MAX})),
    /** 这一处的上一版；第一次写、几处一起写时为空。 */
    previous: Type.String({maxLength: INLINE_SELECTION_MAX * 3}),
    /** 为真是在上一版上按 `instruction` 接着改（“继续微调”），为假是照原来的要求另写一版。 */
    refine: Type.Boolean(),
    /** 上一句话以来作者对那几处稿的决定，告诉模型哪种写法合意。 */
    outcomes: Type.Array(Type.Object({quote: Type.String({maxLength: 60}), kept: Type.Union([Type.Literal("all"), Type.Literal("some"), Type.Literal("none")])}, {additionalProperties: false}), {maxItems: 40}),
}, {additionalProperties: false});
export type InlineRequest = Static<typeof InlineRequestSchema>;

/**
 * 没写成的几类原因：`unconfigured` 是主力还没选模型，别的角色没单独选时都跟着它；`unusable` 是选了、但那个模型停用了或没了；`auth` 是密钥没填或
 * 不对；`quota`、`rate-limit`、`network` 各自有不同的下一步；`too-many` 是一句话管的处数超过 `INLINE_PLACES_MAX`，没进会话；`no-agent` 是
 * Agent 插件没装或关掉了，对话建不起来；其余归 `provider`。
 */
const FailureSchema = Type.Union([Type.Literal("unconfigured"), Type.Literal("unusable"), Type.Literal("auth"), Type.Literal("quota"), Type.Literal("rate-limit"), Type.Literal("network"), Type.Literal("too-many"), Type.Literal("no-agent"), Type.Literal("provider")]);
export type InlineFailure = Static<typeof FailureSchema>;

export type InlineDelivery = "prompt" | "steer" | "followup";
const MessageId = Type.String({pattern: "^[A-Za-z0-9-]{8,64}$"});
const WindowId = Type.String({pattern: "^[A-Za-z0-9-]{4,64}$"});

/** 送进会话的结构化数据：排队、留着、重启之后，哪句话管哪几处都从这里读。 */
export const InlinePayloadSchema = Type.Object({
    id: MessageId,
    /** 哪个窗口说的：稿只画在它那里。 */
    window: WindowId,
    /** 说的是哪份文档；窗口刷新后据此把排着的几处找回来。 */
    address: Type.Union([Type.String({maxLength: 2000}), Type.Null()]),
    request: InlineRequestSchema,
}, {additionalProperties: false});
export type InlinePayload = Static<typeof InlinePayloadSchema>;
/** `say` 在线上收的处数最多到这里：再多就是坏请求了。 */
const SAY_PLACES_MAX = INLINE_PLACES_MAX * 10;
/**
 * `say` 收的那一份：只有处数比 `InlinePayloadSchema` 宽。超了 `INLINE_PLACES_MAX` 的由服务端照实交回 `too-many`；在线上就卡掉的话，窗口只拿到一个校验失败，
 * 作者看到的会是“连不上”。进会话的仍是 `InlinePayloadSchema`。
 */
const SayPayloadSchema = Type.Object({
    ...InlinePayloadSchema.properties,
    request: Type.Object({...InlineRequestSchema.properties, places: Type.Array(PlaceSchema, {minItems: 0, maxItems: SAY_PLACES_MAX})}, {additionalProperties: false}),
}, {additionalProperties: false});

const SaidPlaceSchema = Type.Object({
    key: Type.String(),
    quote: Type.String(),
    /** 写出来的稿，此刻为止的全文；还没写到、漏掉的为 null。 */
    text: Type.Union([Type.String(), Type.Null()]),
    /** 撞上输出上限，停在半截。 */
    cut: Type.Boolean(),
}, {additionalProperties: false});
/** 说过的一句话与它的回音。`queued` 会被取走，`held` 要作者点继续，`writing` 是模型正在答。 */
const SaidSchema = Type.Object({
    id: Type.String(),
    window: Type.String(),
    address: Type.Union([Type.String(), Type.Null()]),
    text: Type.String(),
    task: InlineTaskSchema,
    delivery: Type.Union([Type.Literal("steer"), Type.Literal("followup")]),
    state: Type.Union([Type.Literal("queued"), Type.Literal("held"), Type.Literal("writing"), Type.Literal("done"), Type.Literal("failed"), Type.Literal("stopped")]),
    failure: Type.Union([FailureSchema, Type.Null()]),
    places: Type.Array(SaidPlaceSchema),
    /** `chat` 模式的舱内回复正文、非 `chat` 模式下通过 `<reply>` 直接回答作者的纯回复正文，或改写类回复里可选 `<summary>` 剥离出的修改说明；没有时为 null。 */
    reply: Type.Union([Type.String(), Type.Null()]),
    /** 模型思考过程（`thinking` 块与思考流）；无思考输出时为 null。 */
    thinking: Type.Union([Type.String(), Type.Null()]),
    /** 本次思考耗时（毫秒）；无思考输出时为 null。 */
    thinkingMs: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
    /** 这句话发出的时刻（毫秒时间戳）。 */
    createdAt: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type InlineSaid = Static<typeof SaidSchema>;
export type InlineSaidPlace = Static<typeof SaidPlaceSchema>;

const OverrideSchema = Type.Object({
    /** 显式覆写的模型键（`role:xxx` 或 `<provider>/<model>`）；null 表示跟随任务默认角色。 */
    model: Type.Union([Type.String(), Type.Null()]),
    /** 显式覆写的思考档（如 `low`/`medium`/`high`/`off`）；null 表示跟随角色/模型默认。 */
    effort: Type.Union([Type.String(), Type.Null()]),
}, {additionalProperties: false});
export type InlineModelOverride = Static<typeof OverrideSchema>;

const ReasoningSchema = Type.Union([
    Type.Object({kind: Type.Literal("none")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("fixed")}, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("levels"),
        levels: Type.Array(Type.String()),
        off: Type.Union([Type.Literal("disable"), Type.Literal("lowest"), Type.Literal("none")]),
        unset: Type.Union([Type.String(), Type.Null()]),
        verified: Type.Boolean(),
    }, {additionalProperties: false}),
]);
const EffortSourceSchema = Type.Union([Type.Literal("session"), Type.Literal("role"), Type.Literal("model")]);

const ResolvedModelSchema = Type.Object({
    model: Type.Union([Type.String(), Type.Null()]),
    role: Type.Union([Type.String(), Type.Null()]),
    effort: Type.Union([Type.String(), Type.Null()]),
    effortSource: Type.Union([EffortSourceSchema, Type.Null()]),
    defaultEffort: Type.Union([Type.String(), Type.Null()]),
    reasoning: Type.Union([ReasoningSchema, Type.Null()]),
}, {additionalProperties: false});
export type InlineResolvedModel = Static<typeof ResolvedModelSchema>;

/** 一场对话此刻的样子：说过的话按先后，排着的在最后。 */
const TalkSchema = Type.Object({
    /** 每次变化加一；断线重连、换话题后据此认出新旧。 */
    revision: Type.Integer({minimum: 0}),
    running: Type.Boolean(),
    said: Type.Array(SaidSchema),
    /** 当前激活的行内会话 id；尚未建会话时为 null。 */
    sessionId: Type.Union([Type.String(), Type.Null()]),
    /** 当前行内会话标题。 */
    title: Type.String(),
    /** 行内模型与思考档覆写。 */
    override: OverrideSchema,
    /** 当前实际解析到的模型与思考能力，供 `AgentRoleModelPicker` 显示。 */
    resolved: Type.Union([ResolvedModelSchema, Type.Null()]),
}, {additionalProperties: false});
export type InlineTalkState = Static<typeof TalkSchema>;

const SessionSummarySchema = Type.Object({
    id: Type.String(),
    title: Type.String(),
    updatedAt: Type.Integer({minimum: 0}),
    turns: Type.Integer({minimum: 0}),
    preview: Type.String(),
}, {additionalProperties: false});
export type InlineSessionSummary = Static<typeof SessionSummarySchema>;

/** 作品 id；没有绑定作品的窗口为 null。 */
const Project = Type.Union([Type.String({minLength: 1, maxLength: 128}), Type.Null()]);
const InProject = Type.Object({project: Project}, {additionalProperties: false});
const OneMessage = Type.Object({project: Project, id: MessageId}, {additionalProperties: false});
const Done = Type.Object({ok: Type.Boolean()}, {additionalProperties: false});
const SayResult = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({ok: Type.Literal(false), reason: FailureSchema}, {additionalProperties: false}),
]);
export type InlineSayResult = Static<typeof SayResult>;

const PromoteResult = Type.Union([
    Type.Object({ok: Type.Literal(true), sessionId: Type.String()}, {additionalProperties: false}),
    Type.Object({ok: Type.Literal(false), reason: FailureSchema}, {additionalProperties: false}),
]);
export type InlinePromoteResult = Static<typeof PromoteResult>;

const DeltaPayloadSchema = Type.Object({
    project: Project,
    kind: Type.Union([Type.Literal("place"), Type.Literal("thinking"), Type.Literal("reply")]),
    id: Type.String(),
    key: Type.Optional(Type.String()),
    at: Type.Integer({minimum: 0}),
    text: Type.String(),
}, {additionalProperties: false});
export type InlineDeltaPayload = Static<typeof DeltaPayloadSchema>;

export const inlineAiContract = defineRemoteService({
    id: "nbook.inline-ai/writer",
    version: 4,
    provider: "server",
    callers: ["browser"],
    methods: {
        talk: {input: InProject, output: TalkSchema, effect: "read"},
        /** 说一句。`steer`、`followup` 在没有运行时等同 `prompt`。交回只表示收下了，稿从 `changed`、`delta` 来。 */
        say: {input: Type.Object({project: Project, delivery: Type.Union([Type.Literal("prompt"), Type.Literal("steer"), Type.Literal("followup")]), payload: SayPayloadSchema}, {additionalProperties: false}), output: SayResult, effect: "write"},
        /** 从排队里拿掉一句；已经被取走的为 `ok: false`。取出来改、删都是它。 */
        take: {input: OneMessage, output: Done, effect: "write"},
        /** 换掉排着的一句管的几处（其中一处的原文没了）；已经被取走的为 `ok: false`。 */
        revise: {input: Type.Object({project: Project, payload: InlinePayloadSchema}, {additionalProperties: false}), output: Done, effect: "write"},
        /** 停下正在写的；排着的留着。 */
        stop: {input: InProject, output: Done, effect: "write"},
        /** 放行留着的。 */
        resume: {input: InProject, output: Done, effect: "write"},
        /** 新建并切入一条行内会话，保留旧会话在历史列表里可切回；正在写、有话排着时为 `ok: false`。 */
        renew: {input: InProject, output: Done, effect: "write"},
        /** 设置或恢复默认的行内模型与思考档覆写。 */
        configure: {
            input: Type.Object({
                project: Project,
                patch: Type.Object({
                    model: Type.Optional(Type.Union([Type.String({maxLength: 256}), Type.Null()])),
                    effort: Type.Optional(Type.Union([Type.String({maxLength: 64}), Type.Null()])),
                }, {additionalProperties: false}),
            }, {additionalProperties: false}),
            output: TalkSchema,
            effect: "write",
        },
        /** 列出这部作品保留的行内会话列表（按最近更新倒序）。 */
        sessions: {input: InProject, output: Type.Array(SessionSummarySchema), effect: "read"},
        /** 切回指定保留的行内会话；正在写、有话排着或目标不在本书列表里时为 `ok: false`。 */
        switch: {input: Type.Object({project: Project, sessionId: Type.String({minLength: 1, maxLength: 128})}, {additionalProperties: false}), output: Done, effect: "write"},
        /** 用 `MAIN_PROFILE` 新建标准前台会话并迁入当前行内对话历史，供打开到右侧对话面板（绝不暴露隐藏的 writer 会话）。 */
        promote: {input: Type.Object({project: Project, sessionId: Type.Optional(Type.String({minLength: 1, maxLength: 128}))}, {additionalProperties: false}), output: PromoteResult, effect: "write"},
    },
    events: {
        changed: {filter: InProject, payload: Type.Object({project: Project, talk: TalkSchema}, {additionalProperties: false})},
        /** 新来的一截：`place` 是第 `id` 句话的 `key` 那一处；`thinking` 是思考流；`reply` 是对话回复流。对不上的丢掉，等 `changed` 带来全文。 */
        delta: {filter: InProject, payload: DeltaPayloadSchema},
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

// ── 整章的稿 ──

/** 没写成、没收下的原因，写在稿纸底部的框里。 */
export interface ChapterDraftFailure {
    readonly text: TextRef;
    /** 要去设置里才解决得了的：选模型，或填密钥。 */
    readonly settings: "roles" | "providers" | null;
    /** `settings === "roles"` 时要定位到的角色 id（例如 `prose`、`fast`、`plot`、`main`）。 */
    readonly focus?: string | null;
    /** 还没给角色选模型；区别于额度用完、模型不可用等同样引去角色设置的原因。 */
    readonly unbound?: boolean;
    /** 这一稿放不进正文了，给作者一个复制它的按钮。 */
    readonly copy: boolean;
}

/**
 * 稿纸上画着一稿时，正文里让开的是哪里：`part` 是在用的那一版此刻那一段，`text` 是它的原文（连作者改过的字），`start` 是它在去掉章节属性
 * 以后的正文里从第几个字符起；`whole` 是整章。
 */
export type ChapterDraftCover = {readonly kind: "part"; readonly start: number; readonly text: string} | {readonly kind: "whole"};

/**
 * 此刻画在稿纸上的一稿（docs/specs/writing/pipeline.md 输出 13 到 21）：正在写的，写好了还没定的，或作者翻看的别的版。正文里的那一版不用画，
 * 为 null；只剩“没写成”要说时 `text` 为空。它跟着作品走，不跟着窗口：刷新、换章、另开一个窗口看到的是同一份。
 */
export interface ChapterDraftState {
    /** 哪一次写的；点下去还没开始的那一小会儿是 `starting`。 */
    readonly id: string;
    /** `reviewing`：初稿写完了，还在审修。`text` 为空的 `ready` 是一个字也没写成，原因在 `failure`。 */
    readonly phase: "writing" | "reviewing" | "ready";
    /** 到此刻为止的 Markdown，一行一段、段间空一行，收下时写进去的就是它。 */
    readonly text: string;
    /** 停在半截。 */
    readonly cut: boolean;
    /** 没审完、有一处没修成，要作者自己过目。 */
    readonly unchecked: boolean;
    /** 它占着正文里哪一段的位置，用它换掉的就是这里；接在正文后面的为 null。 */
    readonly covers: ChapterDraftCover | null;
    /** 上一稿断在这几个字上（Markdown）：正文还停在这里时，头一行接在同一段里。另起一段的为 null。 */
    readonly joinsAfter: string | null;
    /** 作者这次说的要求；照细纲写时为空。 */
    readonly request: string;
    /** 这句要求碰到了要保密的事，没有发给模型；一开始写就知道。 */
    readonly requestWithheld: boolean;
    /** 第几版，同 `ChapterDraftVersion` 的号；正在写的是下一个号。 */
    readonly version: number;
    /** 正在写进正文、退回或停下。 */
    readonly busy: boolean;
    readonly failure: ChapterDraftFailure | null;
}

/** 这一章写成过的一版（docs/specs/writing/pipeline.md 输出 16）：写成了就一直在，用没用过都在。 */
export interface ChapterDraftVersion {
    readonly run: string;
    /** 本章里第几版；早先的版清掉以后，后面的号不变。 */
    readonly version: number;
    /** 开头一句。 */
    readonly opening: string;
    readonly words: number;
    /** 写完的时刻（毫秒）。 */
    readonly createdAt: number;
    /** 怎么来的：照节拍写、照某一版改、把某一版再润一遍；那一版的号说不出时为 null。 */
    readonly origin: {readonly kind: "beats"} | {readonly kind: "revise" | "refine"; readonly version: number | null};
    /** 作者那时说的要求；没说为空。`requestWithheld` 同 `ChapterDraftState` 的。 */
    readonly request: string;
    readonly requestWithheld: boolean;
    /** 写到一半停下。 */
    readonly cut: boolean;
    /** 写完润过。 */
    readonly polished: boolean;
    /** 没审完、有一处没修成，要作者自己过目。 */
    readonly unchecked: boolean;
    /** 写进过正文。 */
    readonly used: boolean;
    /** 此刻正在正文里；`edited`：作者在那一段里改过字，编辑器里没存的也算。 */
    readonly active: boolean;
    readonly edited: boolean;
    /** 此刻用它会怎么落：原位换掉在用的第几版（号说不出时为 null）；换掉整章，一律先问；接在正文最后。自己就在用时为 null。 */
    readonly lands: {readonly kind: "swap"; readonly version: number | null} | {readonly kind: "whole"} | {readonly kind: "append"} | null;
}

/**
 * 换之前要作者拿主意，正文还一个字没动：
 * - `edited`：会删掉 `removed` 这些字，其中 `authored` 是他自己写的、改过的几处；`whole` 是整章正文都换掉。点头只对他看到的这些字算数，
 *   又变了会重新问；
 * - `missing`：说不准原来那一段在哪，换不了。点头是把这一版接到正文最后，原来的都留着。
 */
export type ChapterDraftAsking =
    | {readonly kind: "edited"; readonly run: string; readonly removed: string; readonly authored: readonly string[]; readonly whole: boolean}
    | {readonly kind: "missing"; readonly run: string};

/** 点了“用这一版”的结果：写进去了；正文没动，要作者在 `asking` 里拿主意；没成，原因在这里；正在办别的，没有办这一次。 */
export type ChapterDraftUsed =
    | {readonly status: "used"; readonly run: string}
    | {readonly status: "asking"}
    | {readonly status: "failed"; readonly failure: ChapterDraftFailure}
    | {readonly status: "busy"};

/** 这一章的正文此刻写到哪了，按磁盘上的文件算。 */
export interface ChapterProse {
    readonly empty: boolean;
}

/** 一条节拍自己说的写没写到。 */
export interface BeatInProse {
    readonly id: string;
    readonly written: boolean;
    /** 写到过，后来那一句从正文里没了。 */
    readonly retired: boolean;
    /** 写到了，挂着的设定变化还没生效。 */
    readonly stuck: boolean;
}

/** 正文和节拍还没对上（docs/specs/writing/record.md 输出 7）：正在对，或正文里有没对过的字；`reading` 是还不知道对没对过。 */
export interface ChapterMatching {
    readonly phase: "reading" | "running" | "needed";
    /** 上一次为什么没对成；没试过、作者自己停的为 null。 */
    readonly failure: ChapterDraftFailure | null;
}

/** 最近一次把节拍对上正文的结果（docs/specs/writing/record.md 输出 8）：正文没再变过时一直在。 */
export interface ChapterMatched {
    readonly run: string;
    readonly text: TextRef;
    /** 有设定变化没生效。 */
    readonly stuck: boolean;
    /** 撤回这一次；什么都没记下的为 null。 */
    readonly undo: (() => Promise<void>) | null;
    readonly undoing: boolean;
}

/** 在这个窗口里刚用了的一版；撤回了、又写了别的为 null。 */
export interface ChapterDraftApplied {
    readonly run: string;
    readonly version: number;
    /** 把正文退回用它之前的样子，别处后来写的字留着；账本没记下这一次时为 null。 */
    readonly undo: (() => Promise<void>) | null;
    readonly undoing: boolean;
    /** 没撤成的原因。 */
    readonly failure: TextRef | null;
}

export interface ChapterDraft {
    readonly state: Readonly<Ref<ChapterDraftState | null>>;
    /** 写成过的各版，早的在前；还没读到时为 null。写成一版、用了、换了、撤回了、作者改了字并存下以后自己跟着变。 */
    readonly versions: Readonly<Ref<readonly ChapterDraftVersion[] | null>>;
    /** 作者在编辑器里停下了手：没存的字也算，重看哪一版在用、改过没有。 */
    touched(): void;
    /** 某一版的全文（Markdown，写进正文的就是它）；只读，不动正文。读不到为 null。 */
    read(run: string): Promise<string | null>;
    /** 作者正看着哪一版：没挑过时是写好了还没定的最新一版，没有就是在用的那一版；正在写时、一版都没看着时为 null。 */
    readonly viewing: Readonly<Ref<string | null>>;
    /** 翻看某一版，画在稿纸上，不动正文；为 null 时不翻了。正在写时不换。 */
    view(run: string | null): void;
    /** 有写好了还没定的：没用，也没说不要。 */
    readonly undecided: Readonly<Ref<boolean>>;
    /** 还没读到时为 null。 */
    readonly prose: Readonly<Ref<ChapterProse | null>>;
    /** 照这些节拍看，这一章要不要先对上正文；不用时为 null。在响应式的计算里调用。 */
    matching(beats: readonly BeatInProse[]): ChapterMatching | null;
    /** 最近一次对完的结果；没对过、撤回了、正文后来又变了为 null。 */
    readonly matched: Readonly<Ref<ChapterMatched | null>>;
    /** 照此刻的正文，把没写到的节拍重对一遍；上次没生效的设定变化也再试一次。 */
    match(): Promise<void>;
    /** 照细纲写：空章从头写，有正文的接着往后写。`targetWords` 是整章的目标，已经写了的自己减掉；没定过为 null。`review`：写完再审修。`instruction`：写前临时交代的一句话（纯空白等同未写）。 */
    start(input: {readonly targetWords: number | null; readonly review: boolean; readonly instruction?: string}): Promise<void>;
    /** 停下：写出来的留着，等作者收下或退回；一个字还没写的就当没开始过。 */
    stop(): Promise<void>;
    /** 另写一版，换的是看着的那一版所在的那一段；给了 `instruction` 是在看着的这一版上改。上一次没写成的，空着就是照原话再试。 */
    again(instruction: string): Promise<void>;
    /**
     * 用某一版：照它的 `lands` 落。没用成的原因交回来，同时留在 `state.failure`，直到下一个动作。
     */
    use(run: string): Promise<ChapterDraftUsed>;
    /** 正在写进正文的是哪一版。 */
    readonly using: Readonly<Ref<string | null>>;
    readonly applied: Readonly<Ref<ChapterDraftApplied | null>>;
    /** 各处看到的是同一份，只由右栏的“稿子”页画出来问。 */
    readonly asking: Readonly<Ref<ChapterDraftAsking | null>>;
    /** 作者拿了主意，交回的同 `use`；`go` 为假是不换了，交回 null。 */
    answer(go: boolean): Promise<ChapterDraftUsed | null>;
    /** 写好了还没定的都不要了，正文不动；各版还在 `versions` 里。 */
    reject(): Promise<void>;
    /** 没写成的原因看过了，不用再说。 */
    dismiss(): Promise<void>;
    /** 打开这一次的运行图。 */
    details(): void;
}

export interface ChapterDraftOptions {
    /** 稿子就画在这里：这一章写完了不用另外通知作者。 */
    readonly paper?: boolean;
    /** 要告诉作者对上了几条时来问：这里正露着、说得出，就不另外通知。 */
    readonly dock?: () => boolean;
}
/** 写作插件登记的一份来源：`open` 在 effect 作用域里调用，监听跟着它一起停。 */
export interface ChapterDraftSource {
    open(address: Readonly<Ref<string | null>>, options?: ChapterDraftOptions): ChapterDraft;
}

/** 浏览器侧响应式模型选择器视图：供轻舱嵌入共用 `AgentRoleModelPicker`，避免跨插件导入 `nbook.agent`。 */
export interface InlineModelPicker {
    /** 尚未配置任何可用模型时为 true，供空舱前置引导卡片展示。 */
    readonly needsModel: Readonly<Ref<boolean>>;
    /** 模型快照与启用模型行是否已就绪。 */
    readonly ready: Readonly<Ref<boolean>>;
    /** 全部模型角色（按当前语言翻译）。 */
    readonly roles: Readonly<Ref<readonly ComposerRoleView[]>>;
    /** 按当前任务默认角色（例如 `"fast"` / `"main"`）标记 `isDefault: true` 的角色列表。 */
    rolesFor(defaultRole: string): readonly ComposerRoleView[];
    /** 全部可选与不可用模型（首项含 `key: ""` 跟随默认项）。 */
    readonly models: Readonly<Ref<readonly ComposerModelView[]>>;
    /** 服务商分组（含图标与不可用原因）。 */
    readonly groups: Readonly<Ref<readonly ComposerGroupView[]>>;
    /** 本插件独立存储的标星与最近用过模型（`inline-ai.model-picks`）。 */
    readonly handy: Readonly<Ref<{readonly starred: readonly string[]; readonly recent: readonly string[]}>>;
    /** 按当前任务默认角色与覆写实时算出有效模型与思考能力（响应式，随模型设置与任务切换即时更新）。 */
    resolveFor(options: {readonly taskRole: string; readonly override: InlineModelOverride}): InlineResolvedModel | null;
    /** 按模型全名（`<provider>/<id>`）取界面显示名；查不到时原样交回或返回 null。 */
    effectiveModelName(modelId: string | null): string | null;
    /** 按解析结果算出供 `AgentRoleModelPicker` 消费的思考档视图。 */
    effortFor(resolved: InlineResolvedModel | null): ComposerEffortView | null;
    /** 标星或取消标星某个模型。 */
    star(key: string, starred: boolean): void;
    /** 记下最近用过的模型。 */
    used(key: string): void;
    /** 懒加载模型快照与选用数据；多次调用幂等。 */
    ensure(): void;
    /** 主动重拉模型快照（用于报错引导卡“重新检测”）。 */
    refresh(): Promise<void>;
}

export interface InlineAiService {
    /** 作者选的 AI 辅助程度；没装引导插件时是缺省的“轻量协作”。 */
    readonly assist: Readonly<Ref<AiAssist>>;
    readonly chapterSource: Readonly<Ref<InlineChapterSource | null>>;
    /** 登记章的参考来源，返回撤下它的函数；只认最后登记的一份。 */
    registerChapterSource(source: InlineChapterSource): () => void;
    /** 这个地址的那一章的稿：稿纸画它，细纲页从它开始写。在组件的 `setup` 里调用；没装写作插件时为 null。 */
    chapterDraft(address: Readonly<Ref<string | null>>, options?: ChapterDraftOptions): Readonly<Ref<ChapterDraft | null>>;
    /** 登记整章的稿，返回撤下它的函数；只认最后登记的一份。 */
    registerChapterDrafts(source: ChapterDraftSource): () => void;
    /** 撤回写作助手落盘的改动（docs/specs/workspace/history.md 输出 14、16）；没装历史插件时为 null。 */
    readonly history: Readonly<Ref<HistoryRevert | null>>;
    /** 历史插件把撤回登记进来，返回撤下它的函数。 */
    registerHistory(history: HistoryRevert): () => void;
    /** 这部作品的那场对话，整个窗口共用一份。 */
    readonly talk: InlineTalk;
    /** 响应式模型选择器数据，供嵌入共用 `AgentRoleModelPicker`；未装配模型服务的替身可省略。 */
    readonly picker?: InlineModelPicker;
}

/** 正文里的那场对话。话说给服务端，稿从 `said` 里读；断线重连后以服务端的为准。 */
export interface InlineTalk {
    /** 这个窗口的号；`said` 里 `window` 与它相同的才是这里说的。刷新后不变。 */
    readonly window: string;
    /** 按先后，排着的在最后；写着的几处边写边长。 */
    readonly said: Readonly<Ref<readonly InlineSaid[]>>;
    readonly running: Readonly<Ref<boolean>>;
    /** 当前激活的行内会话 id；尚未建会话时为 null。 */
    readonly sessionId: Readonly<Ref<string | null>>;
    /** 当前行内会话标题。 */
    readonly title: Readonly<Ref<string>>;
    /** 行内模型与思考档覆写。 */
    readonly override: Readonly<Ref<InlineModelOverride>>;
    /** 当前实际解析到的模型与思考能力。 */
    readonly resolved: Readonly<Ref<InlineResolvedModel | null>>;
    /** 连不上服务端时算 `network`；管的处数超了是 `too-many`；没装或关掉 Agent 插件是 `no-agent`。 */
    say(message: {readonly id: string; readonly address: string | null; readonly request: InlineRequest}, delivery: InlineDelivery): Promise<InlineSayResult>;
    take(id: string): Promise<boolean>;
    revise(message: {readonly id: string; readonly address: string | null; readonly request: InlineRequest}): Promise<boolean>;
    stop(): Promise<boolean>;
    resume(): Promise<boolean>;
    renew(): Promise<boolean>;
    configure(patch: {readonly model?: string | null; readonly effort?: string | null}): Promise<boolean>;
    sessions(): Promise<readonly InlineSessionSummary[]>;
    switch(sessionId: string): Promise<boolean>;
    promote(sessionId?: string): Promise<InlinePromoteResult>;
}

export const inlineAiKey: ServiceKey<InlineAiService> = defineServiceKey<InlineAiService>("nbook.inline-ai/inline-ai");
