/**
 * 清洗与排版规则的形状与上限（docs/specs/roleplay/trial.md 输出 23 到 25）。预设只记“关了哪些”，以后多出来的预设缺省就是开的。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {Outcome} from "./dice";

const strict = {additionalProperties: false} as const;

export const PRESETS = ["think", "ooc", "status", "layout", "tail", "names", "spoiler", "dice"] as const;
export type PresetId = (typeof PRESETS)[number];

/** 一张酒馆卡常带十几到几十条，长的一条上千字；会不会太慢由引擎按展开后的大小判，不靠字数。 */
export const RULES_MAX = 50;
export const ALIASES_MAX = 20;
export const PATTERN_MAX = 2000;
export const REPLACE_MAX = 2000;
export const SAMPLE_MAX = 2000;

const PresetSchema = Type.Unsafe<PresetId>(Type.Union(PRESETS.map((id) => Type.Literal(id))));
export const RuleStageSchema = Type.Union([Type.Literal("input"), Type.Literal("reply"), Type.Literal("display")]);
/** `input` 发给主持之前、`reply` 存下回复之前、`display` 只在显示时。 */
export type RuleStage = Static<typeof RuleStageSchema>;

export const CustomRuleSchema = Type.Object({
    id: Type.String({minLength: 1, maxLength: 64}),
    name: Type.String({minLength: 1, maxLength: 80, pattern: "\\S"}),
    /** RE2 的语法：没有环视与反向引用，任何规则都在线性时间内跑完。 */
    pattern: Type.String({minLength: 1, maxLength: PATTERN_MAX}),
    /** `$1` 到 `$9` 是分组，`$&` 是整个命中，`$$` 是一个 `$`。 */
    replace: Type.String({maxLength: REPLACE_MAX}),
    ignoreCase: Type.Boolean(),
    stage: RuleStageSchema,
    on: Type.Boolean(),
}, strict);
export type CustomRule = Static<typeof CustomRuleSchema>;

export const RulesSchema = Type.Object({
    off: Type.Array(PresetSchema, {maxItems: PRESETS.length}),
    /** 主持叫错的称呼换成对的。 */
    aliases: Type.Array(Type.Object({from: Type.String({minLength: 1, maxLength: 40, pattern: "\\S"}), to: Type.String({maxLength: 40})}, strict), {maxItems: ALIASES_MAX}),
    custom: Type.Array(CustomRuleSchema, {maxItems: RULES_MAX}),
    /** 这一局关掉的规则包（别的插件带来的，缺省都开）；是贡献 id。 */
    offPacks: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 200}), {maxItems: 100})),
}, strict);
export type Rules = Static<typeof RulesSchema>;

export const NO_RULES: Rules = {off: [], aliases: [], custom: []};

/** `public` 都看得到；`blind` 玩家只知道掷了一次；`whisper` 只有掷的人知道；`dm_only` 玩家不知道掷过。主持总是知道。 */
export const VisibilitySchema = Type.Union([Type.Literal("public"), Type.Literal("blind"), Type.Literal("whisper"), Type.Literal("dm_only")]);
export type Visibility = Static<typeof VisibilitySchema>;
export const OutcomeSchema = Type.Unsafe<Outcome>(Type.Union((["critical", "success", "tie", "failure", "fumble"] as const).map((outcome) => Type.Literal(outcome))));

export const RollSchema = Type.Object({
    text: Type.String(),
    dice: Type.Array(Type.Integer()),
    bonus: Type.Integer(),
    total: Type.Integer(),
    // 下面几项是后加的，旧局的骰子没有。
    /** `dice` 里没有取的是第几颗。 */
    dropped: Type.Optional(Type.Array(Type.Integer())),
    /** 对抗时对方的总数。 */
    against: Type.Optional(Type.Integer()),
    outcome: Type.Optional(OutcomeSchema),
    visibility: Type.Optional(VisibilitySchema),
    /** 这一局骰子记录里的编号与校验值。 */
    id: Type.Optional(Type.String()),
    hash: Type.Optional(Type.String()),
    /** 只在给窗口时有：和骰子记录对不上，被改过。 */
    forged: Type.Optional(Type.Boolean()),
}, strict);
/** 程序掷出的一次检定；`text` 是写法，例如 `2d6+3`。 */
export type Roll = Static<typeof RollSchema>;

/** 一条规则为什么用不了：写法不对、太复杂、换出来的字太多。 */
export const RuleProblemSchema = Type.Union([Type.Literal("syntax"), Type.Literal("too-complex"), Type.Literal("too-long")]);
export type RuleProblem = Static<typeof RuleProblemSchema>;
