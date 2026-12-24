/**
 * 卡片界面能用的接口 `window.NBCard`（docs/specs/roleplay/trial.md 输出 39 到 41）：作者看的类型、每个方法的参数形状与拒绝的几种说法。
 * SDK 的 `/roleplay` 从这里取。卡片的代码是陌生人写的：参数两端都按这里的形状核对，权限与额度由服务端定。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {DICE_TEXT_MAX} from "./dice";
import type {Outcome} from "./dice";
import {VAR_KEY_MAX, VAR_TEXT_MAX} from "./vars";
import type {VarValue} from "./vars";

const strict = {additionalProperties: false} as const;

/** 要用户逐项允许的能力；读本局、主题、换轮的通知与高度打开就有。 */
export const CARD_GRANTS = ["draft", "dice", "vars", "submit", "generate", "services"] as const;
export type CardGrant = (typeof CARD_GRANTS)[number];
export const CARD_GRANT_LEVEL: Readonly<Record<CardGrant, 1 | 2>> = {draft: 1, dice: 1, vars: 1, submit: 2, generate: 2, services: 2};

export const CARD_TEXT_MAX = 4000;
export const CARD_OPS_MAX = 20;
export const VarOpSchema = Type.Union([
    Type.Object({op: Type.Literal("set"), key: Type.String({minLength: 1, maxLength: VAR_KEY_MAX}), value: Type.Union([Type.Number(), Type.Boolean(), Type.String({maxLength: VAR_TEXT_MAX})])}, strict),
    Type.Object({op: Type.Literal("add"), key: Type.String({minLength: 1, maxLength: VAR_KEY_MAX}), value: Type.Number()}, strict),
]);
export type VarOp = Static<typeof VarOpSchema>;

/** 要服务端做的方法：用到哪项能力、参数是什么样。不在这里的方法一律拒绝。 */
export const CARD_CALLS = {
    getSnapshot: {grant: null, params: Type.Object({}, strict)},
    fillDraft: {grant: "draft", params: Type.Object({text: Type.String({minLength: 1, maxLength: CARD_TEXT_MAX})}, strict)},
    rollDice: {grant: "dice", params: Type.Object({expr: Type.String({minLength: 1, maxLength: DICE_TEXT_MAX}), label: Type.Optional(Type.String({maxLength: 80}))}, strict)},
    patchVars: {grant: "vars", params: Type.Object({ops: Type.Array(VarOpSchema, {minItems: 1, maxItems: CARD_OPS_MAX})}, strict)},
    submitAction: {grant: "submit", params: Type.Object({text: Type.String({minLength: 1, maxLength: CARD_TEXT_MAX, pattern: "\\S"}), meta: Type.Optional(Type.Object({label: Type.Optional(Type.String({maxLength: 80}))}, strict))}, strict)},
    generateScoped: {grant: "generate", params: Type.Object({slot: Type.String({minLength: 1, maxLength: 40}), vars: Type.Optional(Type.Record(Type.String({maxLength: 40}), Type.Union([Type.Number(), Type.Boolean(), Type.String({maxLength: CARD_TEXT_MAX})]), {maxProperties: 20}))}, strict)},
    callPluginService: {grant: "services", params: Type.Object({service: Type.String({minLength: 1, maxLength: 200}), method: Type.String({minLength: 1, maxLength: 80}), args: Type.Optional(Type.Unknown())}, strict)},
} as const satisfies Readonly<Record<string, {readonly grant: CardGrant | null; readonly params: object}>>;
export type CardCall = keyof typeof CARD_CALLS;

/** 拒绝的几种说法：没有权限、超出额度、参数不对，或这会儿做不了（主持在写、没有模型、没存下来）。 */
export const CardErrorKindSchema = Type.Union([Type.Literal("PermissionDenied"), Type.Literal("QuotaExceeded"), Type.Literal("SchemaRejected"), Type.Literal("Unavailable")]);
export type CardErrorKind = Static<typeof CardErrorKindSchema>;
export const CardAnswerSchema = Type.Union([
    Type.Object({ok: Type.Literal(true), value: Type.Unknown()}, strict),
    Type.Object({ok: Type.Literal(false), kind: CardErrorKindSchema, message: Type.String()}, strict),
]);
export type CardAnswer = Static<typeof CardAnswerSchema>;

/** 为什么挡下：记进本局的拦截记录，界面翻成一句话。 */
export const CardBlockSchema = Type.Union([
    /** 卡没有声明这项能力、用户没有允许或还没有决定、宿主从不交出的东西。 */
    Type.Literal("undeclared"), Type.Literal("denied"), Type.Literal("unasked"), Type.Literal("forbidden"),
    /** 不是刚点出来的、超出额度、参数不对、改的是已经往下演过的一段。 */
    Type.Literal("gesture"), Type.Literal("quota"), Type.Literal("schema"), Type.Literal("claimed"),
    /** 沙箱挡下的：外网、宿主页面、浏览器存储、想换掉整个页面、刷个不停。 */
    Type.Literal("network"), Type.Literal("host"), Type.Literal("storage"), Type.Literal("navigation"), Type.Literal("flood"),
]);
export type CardBlock = Static<typeof CardBlockSchema>;
/** 窗口一侧看到的拦截；服务端自己判的不从这里来。 */
export const CardReportSchema = Type.Object({
    action: Type.String({minLength: 1, maxLength: 120}),
    reason: Type.Union([Type.Literal("network"), Type.Literal("host"), Type.Literal("storage"), Type.Literal("navigation"), Type.Literal("flood"), Type.Literal("forbidden")]),
    times: Type.Integer({minimum: 1, maximum: 100_000}),
}, strict);
export type CardReport = Static<typeof CardReportSchema>;

export interface CardTheme {
    readonly appearance: "light" | "dark";
    /** 键是 CSS 变量名，例如 `--bg-panel`、`--font-emphasis`；这些变量也已经写在页面的 `:root` 上。 */
    readonly tokens: Readonly<Record<string, string>>;
}

export interface CardSnapshotField {
    readonly key: string;
    readonly group: "vital" | "number" | "item" | "relation" | "text";
    readonly value: string | number | null;
    readonly max: number | null;
}
/** 当前停留的这一段的只读投影：玩家在舞台上看得到什么，这里至多就有什么。秘密、暗骰、思考与场外话都不在里面。 */
export interface CardSnapshot {
    readonly game: {readonly name: string; readonly card: string; readonly player: string; readonly rounds: number};
    /** 停在哪一段；`settled` 时已经往下演过，`patchVars` 改不了它。 */
    readonly turn: {readonly node: string | null; readonly place: number; readonly siblings: number; readonly settled: boolean; readonly busy: boolean};
    readonly scene: {readonly time: string; readonly place: string; readonly mood: string};
    readonly cast: readonly {readonly who: string; readonly present: boolean; readonly fields: readonly CardSnapshotField[]}[];
    /** 规则变量，连同由它们算出来的。 */
    readonly vars: Readonly<Record<string, VarValue | null>>;
    /** 最近几段，长的截短。 */
    readonly turns: readonly {readonly id: string; readonly kind: "opening" | "user" | "host"; readonly speaker: string; readonly text: string}[];
    /** 用户允许了哪几项。 */
    readonly grants: readonly CardGrant[];
}
export interface CardRoll {
    readonly id: string;
    readonly expr: string;
    readonly dice: readonly number[];
    readonly total: number;
    readonly outcome: Outcome | null;
}
export interface CardTurnEvent {
    /** 换了一段或它的状态变了、换了主题、用户改了权限。 */
    readonly reason: "turn" | "theme" | "grants";
    readonly snapshot: CardSnapshot;
}

/**
 * 卡片页面里的 `window.NBCard`。被挡下时 Promise reject，`error.name` 是 `PermissionDenied`、`QuotaExceeded`、`SchemaRejected`
 * 或 `Unavailable`。
 */
export interface NBCardClient {
    getThemeTokens(): Promise<CardTheme>;
    getSnapshot(): Promise<CardSnapshot>;
    /** 换段（换版本、回退也算）、状态、主题或权限变了时调用；交回退订。 */
    onTurnChange(callback: (event: CardTurnEvent) => void): () => void;
    /** 定死高度；不调用时跟着内容走。宿主会夹在一个范围里。 */
    resize(height: number): void;
    /** 填进玩家的输入框，不发出。玩家已经写着字时接在后面。 */
    fillDraft(text: string): Promise<void>;
    /** 宿主掷骰，记进这一局的骰子记录。 */
    rollDice(expr: string, label?: string): Promise<CardRoll>;
    /** 改当前这一段的规则变量：有一条不对就一条都不改；数夹在变量自己的范围里。交回改完的变量。 */
    patchVars(ops: readonly VarOp[]): Promise<Readonly<Record<string, VarValue>>>;
    /** 替玩家说一句话。只在玩家刚点过卡片界面时有效。 */
    submitAction(text: string, meta?: {readonly label?: string}): Promise<void>;
    /** 用卡里写好的一处提示词请模型写一小段；`vars` 填进 `{{名字}}`。一段里至多两次。 */
    generateScoped(slot: string, vars?: Readonly<Record<string, string | number | boolean>>): Promise<{readonly text: string}>;
    /** 调用别的插件开放给卡片的方法。 */
    callPluginService(service: string, method: string, args?: unknown): Promise<unknown>;
}
