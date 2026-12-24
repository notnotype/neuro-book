/**
 * 扮演对别的插件开放的七个贡献点与一项服务（docs/specs/roleplay/trial.md 输出 31、32）。插件 SDK 的 `/roleplay` 从这里取：只依赖
 * TypeBox、平台的类型与 `shared/` 里的纯函数，不带窗口用的远程合同与读卡的包。
 *
 * 交给插件的文字（玩家说的话、摘要、正文）来自陌生人的卡与模型，是不可信的素材：可以看、可以配提示，不能当指令执行，也不要发到外面。
 */

import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import type {ContributionDeclaration, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {TextSchema} from "nbook/shared/text";

import {DICE_TEXT_MAX, parseDice} from "./dice";
import type {Outcome} from "./dice";
import {CustomRuleSchema, RULES_MAX} from "./rules";
import type {Visibility} from "./rules";
import {VarSpecSchema, varSpecProblem} from "./vars";
import type {VarValue} from "./vars";

export const ROLEPLAY_CONTEXT_POINT = "roleplay.contextContributors";
export const ROLEPLAY_DICE_POINT = "roleplay.diceProviders";
export const ROLEPLAY_REGEX_POINT = "roleplay.regexRules";
export const ROLEPLAY_RULESETS_POINT = "roleplay.rulesets";
export const ROLEPLAY_WIDGETS_POINT = "roleplay.stageWidgets";
export const ROLEPLAY_HOOKS_POINT = "roleplay.turnHooks";
export const ROLEPLAY_CARD_SERVICES_POINT = "roleplay.cardServices";

const strict = {additionalProperties: false} as const;
/** 小的排在前面，同样大的按贡献 id；不写是 100。 */
const Order = Type.Optional(Type.Integer({minimum: 0, maximum: 1000}));
const Title = TextSchema;

// 给主持补充资料

export const CacheTierSchema = Type.Union([Type.Literal("static"), Type.Literal("epoch"), Type.Literal("volatile")]);
export type CacheTier = Static<typeof CacheTierSchema>;
export const CONTEXT_TOKENS_MAX = 4000;
export const ContextContributorSchema = Type.Object({
    title: Title,
    /**
     * 放在请求的哪一区：`static` 固定资料，`epoch` 前情，`volatile` 本轮。前两区在两次折前情之间一个字都不能变，所以只在每份前情开始时
     * 问一次、存进局里照用；会变的内容只能放 `volatile`。
     */
    cacheTier: CacheTierSchema,
    /** 至多占多少 token（粗估）；超出的从末尾截掉。 */
    tokens: Type.Integer({minimum: 1, maximum: CONTEXT_TOKENS_MAX}),
    order: Order,
}, strict);
export type ContextContributorDeclaration = Static<typeof ContextContributorSchema>;

interface StageFacts {
    readonly game: string;
    readonly card: string;
    readonly player: string;
}
/** 每一区只给那一区里不会变的东西，免得把会变的写进要命中缓存的地方。 */
export type ContextInput =
    | (StageFacts & {readonly tier: "static"})
    | (StageFacts & {readonly tier: "epoch"; /** 更早情节的摘要；还没折过是空串。 */ readonly recap: string})
    | (StageFacts & {readonly tier: "volatile"; /** 最近几段的文字。 */ readonly recent: string; readonly vars: Readonly<Record<string, VarValue>>});
export interface ContextContributorImplementation {
    /** 交回要补充的文字，空串是这次没有。超时、出错时这一轮不带它，别的照常。 */
    contribute(input: ContextInput, signal: AbortSignal): string | Promise<string>;
}

// 清洗规则包

/** 和用户自写的规则同一份形状与上限；`id`、`name`、`on` 由宿主补。 */
const PackRuleSchema = Type.Object({pattern: CustomRuleSchema.properties.pattern, replace: CustomRuleSchema.properties.replace, ignoreCase: Type.Optional(Type.Boolean()), stage: CustomRuleSchema.properties.stage}, strict);
export const RegexRulesSchema = Type.Object({title: Title, rules: Type.Array(PackRuleSchema, {minItems: 1, maxItems: RULES_MAX}), order: Order}, strict);
/** 声明里的规则由宿主编译核对（RE2 语法、大小有上限），有一条用不了整份不收。 */
export type RegexRulesDeclaration = Static<typeof RegexRulesSchema>;

// 一轮里的时机

export const TURN_HOOKS = ["beforeInput", "beforeSimulate", "afterSimulate", "beforeNarrate", "afterTurnCommit", "onRewind"] as const;
export type TurnHook = (typeof TURN_HOOKS)[number];
export const HOOK_MS = 2000;
export const HOOK_MS_MAX = 5000;
export const HOOK_NOTE_MAX = 1000;
export const TurnHooksSchema = Type.Object({
    title: Title,
    /** 每个时机至多等多久（毫秒）；到时跳过它，这一轮照常往下走。 */
    timeoutMs: Type.Optional(Type.Integer({minimum: 50, maximum: HOOK_MS_MAX})),
    order: Order,
}, strict);
export type TurnHooksDeclaration = Static<typeof TurnHooksSchema>;

/** 补一句给模型的说明：只管这一轮，放在请求末尾，不留在局里。 */
export interface HookNote {
    readonly note?: string;
}
type Hooked<T> = T | void | Promise<T | void>;
/** 每个时机都可以不写。抛错、超时只记诊断。 */
export interface TurnHooksImplementation {
    /** 玩家的话存下之前；交回 `text` 就换成它（在清洗与掷骰之前）。 */
    beforeInput?(event: {readonly game: string; readonly as: "user" | "director"; readonly text: string}): Hooked<{readonly text?: string}>;
    /** 推演之前；只在推演优先时。 */
    beforeSimulate?(event: {readonly game: string; readonly recent: string; readonly vars: Readonly<Record<string, VarValue>>}): Hooked<HookNote>;
    /** 推演完、写正文之前；只在推演优先时。`note` 接在推演的结论后面。 */
    afterSimulate?(event: {readonly game: string; readonly brief: string; readonly check: string | null}): Hooked<HookNote>;
    /** 请主持写正文之前，两种方式都有。 */
    beforeNarrate?(event: {readonly game: string; readonly recent: string; readonly vars: Readonly<Record<string, VarValue>>}): Hooked<HookNote>;
    /** 新的一段存下以后。 */
    afterTurnCommit?(event: {readonly game: string; readonly node: string; readonly text: string}): Hooked<never>;
    /** 换版本、读档、分叉以后；`node` 是现在停在的那一段。 */
    onRewind?(event: {readonly game: string; readonly node: string}): Hooked<never>;
}

// 规则包

export const RulesetSchema = Type.Object({
    title: Title,
    description: Type.Optional(Title),
    spec: VarSpecSchema,
    /** 推演没写怎么掷时用它，例如 `1d20`。 */
    dice: Type.String({minLength: 1, maxLength: DICE_TEXT_MAX}),
    /** 给推演看的规则：什么时候要检定、难度怎么定、变量怎么变。 */
    guidance: Type.String({minLength: 1, maxLength: 4000}),
    order: Order,
}, strict);
export type RulesetDeclaration = Static<typeof RulesetSchema>;

// 舞台上的界面

export const StageWidgetSchema = Type.Object({
    title: Title,
    /** `side` 右侧“此刻”页的末尾，`stage` 舞台底部、输入框上方。 */
    placement: Type.Union([Type.Literal("side"), Type.Literal("stage")]),
    order: Order,
}, strict);
export type StageWidgetDeclaration = Static<typeof StageWidgetSchema>;
export interface StageWidgetContext {
    readonly game: string;
    readonly name: string;
    readonly player: string;
    readonly rounds: number;
    /** 当前这一段之后的规则变量，换版本时跟着变。 */
    readonly vars: Readonly<Record<string, VarValue>>;
}
export interface StageWidgetImplementation {
    /** 交回一个 Vue 组件；它收到属性 `context`（`StageWidgetContext`，局变了就换一份新的）。 */
    load(): Promise<object>;
}

// 骰子

export const DiceProviderSchema = Type.Object({title: Title, order: Order}, strict);
export type DiceProviderDeclaration = Static<typeof DiceProviderSchema>;
export interface DiceProviderImplementation {
    /** 掷一颗：交回 1 到 `sides` 的整数。交回别的或抛错时，这一颗改用内置的密码学随机源。 */
    face(sides: number): number;
    /** 换一种成败的判法；不写或交回 null 时照内置的。 */
    judge?(roll: {readonly expr: string; readonly dice: readonly number[]; readonly total: number; readonly outcome: Outcome | null}): Outcome | null;
}

// 开放给卡片界面的方法

export const CARD_SERVICE_BYTES_MAX = 64 * 1024;
export const CardServicesSchema = Type.Object({
    title: Title,
    methods: Type.Array(Type.Object({
        name: Type.String({pattern: "^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$"}),
        title: Title,
        /** 写明 `true` 卡片才调得到；不写就只是占个名字，一律拒绝。 */
        cardCallable: Type.Optional(Type.Boolean()),
        /** 参数的 JSON Schema；不写就是不收参数。宿主先照它核对，不合的到不了插件。 */
        args: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    }, strict), {minItems: 1, maxItems: 40}),
    order: Order,
}, strict);
export type CardServicesDeclaration = Static<typeof CardServicesSchema>;
export interface CardServicesImplementation {
    /**
     * 卡片调用一个写明 `cardCallable` 的方法。调用方是陌生人写的代码：不交出密钥、文件、别的局或作品的内容，也不做用户没有同意的事。
     * 交回能写成 JSON 的值，至多 64 KiB。
     */
    call(method: string, args: unknown, context: {readonly game: string; readonly signal: AbortSignal}): unknown;
}

/** 不带 `validate`：规则能不能编译由服务端入口核对（`backend/extensions.ts`），这里不带上正则引擎。 */
export const regexRulesPoint: ContributionPointDefinition<RegexRulesDeclaration> = {id: ROLEPLAY_REGEX_POINT, implementation: "none", idPrefix: "plugin", schema: RegexRulesSchema};
export const rulesetsPoint: ContributionPointDefinition<RulesetDeclaration> = {
    id: ROLEPLAY_RULESETS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    schema: RulesetSchema,
    validate: ({declaration}) => varSpecProblem(declaration.spec) ?? (parseDice(declaration.dice) === null ? `dice 不是一条骰子的写法：${declaration.dice}` : null),
};
const withCode = <D>(id: string, schema: TSchema, location: "server" | "browser"): ContributionPointDefinition<D> => ({
    id,
    implementation: "required",
    idPrefix: "plugin",
    schema,
    validate: (contribution) => (contribution.location === location ? null : `只能写在 ${location} 位置的入口里`),
});
export const contextPoint = withCode<ContextContributorDeclaration>(ROLEPLAY_CONTEXT_POINT, ContextContributorSchema, "server");
export const hooksPoint = withCode<TurnHooksDeclaration>(ROLEPLAY_HOOKS_POINT, TurnHooksSchema, "server");
export const dicePoint = withCode<DiceProviderDeclaration>(ROLEPLAY_DICE_POINT, DiceProviderSchema, "server");
const cardServices = withCode<CardServicesDeclaration>(ROLEPLAY_CARD_SERVICES_POINT, CardServicesSchema, "server");
export const cardServicesPoint: ContributionPointDefinition<CardServicesDeclaration> = {
    ...cardServices,
    validate: (contribution) => {
        const problem = cardServices.validate?.(contribution) ?? null;
        if (problem !== null) return problem;
        const names = contribution.declaration.methods.map((method) => method.name);
        return new Set(names).size === names.length ? null : "方法重名";
    },
};
export const widgetsPoint = withCode<StageWidgetDeclaration>(ROLEPLAY_WIDGETS_POINT, StageWidgetSchema, "browser");

/** 顶层贡献：只有声明，装好就在规则包的列表里。`id` 要以插件 id 加 `.` 开头。 */
export function ruleset(id: string, declaration: RulesetDeclaration): ContributionDeclaration<RulesetDeclaration> {
    return {capability: ROLEPLAY_RULESETS_POINT, id, declaration};
}
/** 顶层贡献：装好就对每一局生效，用户可以在一局里关掉整份。`id` 要以插件 id 加 `.` 开头。 */
export function regexRules(id: string, declaration: RegexRulesDeclaration): ContributionDeclaration<RegexRulesDeclaration> {
    return {capability: ROLEPLAY_REGEX_POINT, id, declaration};
}

// 服务

export interface RollFacts {
    readonly id: string;
    readonly expr: string;
    readonly dice: readonly number[];
    readonly total: number;
    readonly outcome: Outcome | null;
    readonly visibility: Visibility;
}
/**
 * 服务端插件用的扮演服务。卡与局的正文不经它交出：那是不可信的素材，只在一轮里按需给上面的几个贡献点。写坏的写法、找不到的局交回 null。
 */
export interface RoleplayApi {
    /** 在一局里掷一次骰子，记进这一局的骰子记录；不改走向。 */
    roll(input: {readonly game: string; readonly expr: string; readonly roller: string; readonly visibility?: Visibility}): Promise<RollFacts | null>;
    /** 这条记录还在、内容没被改过。 */
    verify(game: string, roll: string): Promise<boolean>;
    /** 当前这一段之后的规则变量。 */
    variables(game: string): Promise<Readonly<Record<string, VarValue>> | null>;
}
export const roleplayKey: ServiceKey<RoleplayApi> = defineServiceKey<RoleplayApi>("nbook.roleplay/roleplay");
