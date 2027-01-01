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
import type {TextRef} from "@notnotype/nb-ui/text";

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

// ── 整章的稿 ──

/** 没写成、没收下的原因，写在稿纸底部的框里。 */
export interface ChapterDraftFailure {
    readonly text: TextRef;
    /** 要去设置里才解决得了的：选模型，或填密钥、看额度。 */
    readonly settings: "roles" | "providers" | null;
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
    /** 写一次；`onText` 收到第几处（从 0 起）与它此刻为止的全文。连不上服务端时算 `network`。 */
    generate(request: InlineRequest, options: {readonly signal: AbortSignal; readonly onText: (place: number, text: string) => void}): Promise<InlineResult>;
}

export const inlineAiKey: ServiceKey<InlineAiService> = defineServiceKey<InlineAiService>("nbook.inline-ai/inline-ai");
