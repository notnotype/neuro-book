/**
 * 把一章的粗纲拆成节拍（docs/specs/plot/split.md）的共用形状与远程合同。
 *
 * 拆是 `nbook.workflow` 里的一条流程：运行、停止、进度与后台任务那一行都归它管，这里不另存一份状态。流程走到最后停在提问 `apply` 上，
 * 等一个窗口把节拍写进世界：由窗口写，才进得了作者的撤销栈。
 *
 * - `nbook.plot/split`（窗口调服务端）：开始、停下、取结果、写完收掉，与拆出了哪几条。
 * - `nbook.plot/split-work`（流程的步骤调项目）：读世界组提示词，照世界核对模型回的话。
 */

import {PatchSchema} from "@notnotype/nb-canon/schema";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static} from "typebox";

import {DRAFT_TEXT_MAX} from "./chapter-draft";
import {DRAFT_QUOTE_MAX, PLOT_PLUGIN_ID} from "./declarations";

export const SPLIT_FLOW = `${PLOT_PLUGIN_ID}.split`;
/** 流程最后停下来等窗口写进去的那个提问。 */
export const SPLIT_ASK = "apply";
const KEY_PREFIX = `${SPLIT_FLOW}:`;
/** 一章同时只拆一次：互斥键带着章，窗口也从运行摘要的键上认出是哪一章。 */
export const splitKey = (chapter: string): string => `${KEY_PREFIX}${chapter}`;
export const chapterOfSplit = (run: {readonly flow: string; readonly concurrencyKey: string}): string | null => (run.flow === SPLIT_FLOW && run.concurrencyKey.startsWith(KEY_PREFIX) ? run.concurrencyKey.slice(KEY_PREFIX.length) : null);

const Id = Type.String({minLength: 1, maxLength: 200});
const Name = Type.String({minLength: 1, maxLength: 200});

/** 一条拆出来的节拍：条目与节拍的号都核对过，对不上的只剩文字。 */
export const SplitBeatSchema = Type.Object({
    quote: Type.String({minLength: 1, maxLength: DRAFT_QUOTE_MAX}),
    /** 这句话在粗纲里写了几遍时，拆的是第几遍（从 0 起）；没有就是第一遍。 */
    copy: Type.Optional(Type.Integer({minimum: 1})),
    text: Type.String({minLength: 1, maxLength: 200}),
    cast: Type.Array(Type.Object({who: Type.Optional(Id), label: Type.Optional(Name), role: Type.Union([Type.Literal("present"), Type.Literal("mentioned")])})),
    place: Type.Union([Type.Object({entry: Id}), Type.Object({label: Name}), Type.Null()]),
    /** 前因：已有的节拍，或这一次拆出来的第几条（从 0 起，总在它前面）。 */
    causes: Type.Array(Type.Union([Type.Object({change: Id}), Type.Object({nth: Type.Integer({minimum: 0})})])),
    /** 设定变化。知情与关系一律写成“改那一行”，写入时再看那一行此刻在不在（`core/split/settings.ts`）。 */
    patches: Type.Array(PatchSchema),
    seeds: Type.Array(Type.Object({foreshadow: Id, role: Type.Union([Type.Literal("plant"), Type.Literal("echo"), Type.Literal("mislead"), Type.Literal("partial"), Type.Literal("payoff")])})),
    /** 模型说这就是哪条已有的节拍；算不算数由写入时定。 */
    same: Type.Union([Id, Type.Null()]),
});
export type SplitBeat = Static<typeof SplitBeatSchema>;

const Beats = {
    beats: Type.Array(SplitBeatSchema),
    /** 只回了一半：先问作者要不要用。 */
    half: Type.Boolean(),
    /** 交去拆了、没拆出东西的几段，只留字的写法；只回了一半时不知道，是空的。 */
    passed: Type.Array(Type.String()),
    /**
     * 这几处变化动到的列表行，在这一章开头有没有：`条目|know.知情[秘密]`。窗口读不到条目的值，由核对的这一步带过去；没有这一行时，写入的是
     * 新加一行，不是改一行。
     */
    rows: Type.Array(Type.Object({row: Type.String(), there: Type.Boolean()})),
};
const Again = {
    /** 作者点了“再拆一遍”：看过、没拆出东西的也拆；这一章一条拆出来的都不剩时，删掉过的也重新拆。 */
    again: Type.Boolean(),
};
/** 拆好、等着写进世界的一份。`seen` 是开拆时在场的节拍：拆的途中才删掉的，不算作者不要新的这句。 */
export const SplitResultSchema = Type.Object({chapter: Id, line: Id, seen: Type.Array(Id), ...Again, ...Beats});
export type SplitResult = Static<typeof SplitResultSchema>;

/** 流程的输入：开拆那一刻的粗纲，与上次没拆出东西、这次也不拆的几段。 */
export const SplitInputSchema = Type.Object({chapter: Id, line: Id, text: Type.String({minLength: 1, maxLength: DRAFT_TEXT_MAX}), passed: Type.Array(Type.String()), ...Again});
export type SplitInput = Static<typeof SplitInputSchema>;

/** 流程自己的失败码；模型那边的照搬 `nbook.workflow` 的（`model-network`、`role-unbound` 等）。 */
export const SPLIT_FAILURES = {unreadable: "split-unreadable", empty: "split-empty", world: "split-world", model: "split-model"} as const;

const Project = Type.String({minLength: 1});
const Run = {project: Project, run: Id};
const Code = Type.Object({code: Type.String()});

const methods = {
    /** 开始拆。这一章正在拆、或拆好还没写进去时交回那一次；没有可用的模型时回 `unconfigured`，不留下一条失败的运行。 */
    start: {
        /** `name` 是这一章在窗口里的名字，写在后台任务与模型请求的记录上；不给就写“第几章”。 */
        input: Type.Object({project: Project, requestId: Id, window: Id, name: Type.Optional(Type.String({maxLength: 200})), ...SplitInputSchema.properties}),
        output: Type.Object({run: Id}),
        effect: "write",
        errors: {unconfigured: Code, refused: Code},
    },
    /** 停下并收掉：什么都不写。已经结束的不动。 */
    stop: {input: Type.Object(Run), output: Type.Null(), effect: "write", errors: {refused: Code}},
    /** 等着写的那一份；别的窗口已经写完、或作者停下了时为 null。 */
    result: {input: Type.Object(Run), output: Type.Union([SplitResultSchema, Type.Null()]), effect: "read", errors: {refused: Code}},
    /** 这一次拆出了哪几条，给运行页看：写完收掉以后也读得到。还没拆完、没拆成的为 null。 */
    lines: {input: Type.Object(Run), output: Type.Union([Type.Array(Type.String()), Type.Null()]), effect: "read", errors: {refused: Code}},
    /** 写进去了：这次运行就此完成。已经被别的窗口收掉时也算成。 */
    finish: {input: Type.Object(Run), output: Type.Null(), effect: "write", errors: {refused: Code}},
} as const;

export const plotSplitContract = defineRemoteService({id: `${PLOT_PLUGIN_ID}/split`, version: 1, provider: "server", callers: ["browser"], methods, events: {}});
export type SplitMethod = keyof typeof methods;
export type SplitCallInput<M extends SplitMethod> = Static<(typeof methods)[M]["input"]>;
export type SplitCallOutput<M extends SplitMethod> = Static<(typeof methods)[M]["output"]>;

/** 提示词里的代号各指哪个条目、哪条节拍，与交去拆的是哪几段：核对时世界可能已经变了，仍按发出去那一刻的认。 */
export const SplitRefsSchema = Type.Object({entries: Type.Array(Id), beats: Type.Array(Id), sent: Type.Array(Type.Integer({minimum: 0}))});
export type SplitRefs = Static<typeof SplitRefsSchema>;
export const SplitPromptSchema = Type.Object({system: Type.String(), user: Type.String(), maxTokens: Type.Integer({minimum: 1}), refs: SplitRefsSchema});
export type SplitPrompt = Static<typeof SplitPromptSchema>;

export const plotSplitWorkContract = defineRemoteService({
    id: `${PLOT_PLUGIN_ID}/split-work`,
    version: 1,
    provider: "project",
    callers: ["server"],
    methods: {
        /** 没有要拆的时回 null。 */
        prompt: {input: SplitInputSchema, output: Type.Union([SplitPromptSchema, Type.Null()]), effect: "read", errors: {plot: Code}},
        /** `reply` 是模型回的全文；`cut` 为真是撞上长度上限断的。一行都认不出时 `readable` 为假。 */
        check: {
            input: Type.Object({...SplitInputSchema.properties, refs: SplitRefsSchema, reply: Type.String(), cut: Type.Boolean()}),
            output: Type.Object({readable: Type.Boolean(), seen: Type.Array(Id), ...Beats}),
            effect: "read",
            errors: {plot: Code},
        },
    },
    events: {},
});
