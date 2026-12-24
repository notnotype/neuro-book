/**
 * 清洗与排版规则的形状与上限（docs/specs/roleplay/trial.md 输出 23 到 25）。预设只记“关了哪些”，以后多出来的预设缺省就是开的。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

const strict = {additionalProperties: false} as const;

export const PRESETS = ["think", "ooc", "status", "layout", "tail", "names", "spoiler", "dice"] as const;
export type PresetId = (typeof PRESETS)[number];

export const RULES_MAX = 20;
export const ALIASES_MAX = 20;
export const PATTERN_MAX = 300;
export const REPLACE_MAX = 300;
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
}, strict);
export type Rules = Static<typeof RulesSchema>;

export const NO_RULES: Rules = {off: [], aliases: [], custom: []};

export const RollSchema = Type.Object({text: Type.String(), dice: Type.Array(Type.Integer()), bonus: Type.Integer(), total: Type.Integer()}, strict);
/** 程序掷出的一次检定；`text` 是写法，例如 `2d6+3`。 */
export type Roll = Static<typeof RollSchema>;

/** 一条规则为什么用不了：写法不对、太复杂、换出来的字太多。 */
export const RuleProblemSchema = Type.Union([Type.Literal("syntax"), Type.Literal("too-complex"), Type.Literal("too-long")]);
export type RuleProblem = Static<typeof RuleProblemSchema>;
