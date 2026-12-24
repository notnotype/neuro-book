/**
 * 一局的状态（docs/specs/roleplay/trial.md 输出 26 到 28）：场景的时间、地点、气氛，在场的人，以及谁的哪一项是多少。每一段只存这一段带来的
 * 变化，某一刻的状态从走向上的变化从头算出来，所以分支之间不串，撤销就是去掉变化。规则变量（输出 33）、秘密与谁知道（输出 36）也是这里的
 * 变化，换版本、分叉、撤销时一起跟着走。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {VAR_KEY_MAX, VarDisplaySchema, VarValueSchema} from "./vars";

const strict = {additionalProperties: false} as const;
/** 和玩家名字的上限一样：玩家自己也是状态里的一个人。 */
export const STATE_NAME_MAX = 80;
const Name = Type.String({minLength: 1, maxLength: STATE_NAME_MAX, pattern: "\\S"});

export const STATE_TEXT_MAX = 120;

export const SceneFieldSchema = Type.Union([Type.Literal("time"), Type.Literal("place"), Type.Literal("mood")]);
export type SceneField = Static<typeof SceneFieldSchema>;
/** `vital` 有上限的条（生命、体力），`number` 别的数（金钱），`item` 物品与件数，`relation` 对谁的态度，`text` 其它文字。 */
export const StateGroupSchema = Type.Union([Type.Literal("vital"), Type.Literal("number"), Type.Literal("item"), Type.Literal("relation"), Type.Literal("text")]);
export type StateGroup = Static<typeof StateGroupSchema>;
export const StateValueSchema = Type.Union([Type.Number(), Type.String({maxLength: STATE_TEXT_MAX})]);
export type StateValue = Static<typeof StateValueSchema>;

/** 和作品里知识点的保密程度同一套（`plot.knowledge`）。 */
export const SECRECY = ["common", "trade", "secret", "topSecret"] as const;
export type Secrecy = (typeof SECRECY)[number];
export const SecrecySchema = Type.Unsafe<Secrecy>(Type.Union(SECRECY.map((level) => Type.Literal(level))));
/** 知道、误信（信了一个错的说法）、不知道。没记过的是不知道。 */
export const KNOWING = ["knows", "believes_false", "unaware"] as const;
export type Knowing = (typeof KNOWING)[number];
export const KnowingSchema = Type.Unsafe<Knowing>(Type.Union(KNOWING.map((state) => Type.Literal(state))));
export const SECRET_TEXT_MAX = 400;
const VarKey = Type.String({minLength: 1, maxLength: VAR_KEY_MAX});

export const StateChangeSchema = Type.Union([
    Type.Object({kind: Type.Literal("scene"), field: SceneFieldSchema, value: Type.String({maxLength: STATE_TEXT_MAX})}, strict),
    Type.Object({kind: Type.Literal("cast"), who: Name, present: Type.Boolean()}, strict),
    Type.Object({kind: Type.Literal("set"), who: Name, key: Name, group: StateGroupSchema, value: StateValueSchema, max: Type.Optional(Type.Number())}, strict),
    Type.Object({kind: Type.Literal("add"), who: Name, key: Name, group: StateGroupSchema, amount: Type.Number()}, strict),
    Type.Object({kind: Type.Literal("drop"), who: Name, key: Name}, strict),
    // 规则变量：类型与范围在折算时按这一局的定义收。
    Type.Object({kind: Type.Literal("var"), var: VarKey, value: VarValueSchema}, strict),
    Type.Object({kind: Type.Literal("varAdd"), var: VarKey, amount: Type.Number()}, strict),
    // 秘密以标题认；同名的再写一次是改内容，谁知道不变。
    Type.Object({kind: Type.Literal("secret"), secret: Name, text: Type.String({maxLength: SECRET_TEXT_MAX}), level: SecrecySchema}, strict),
    Type.Object({kind: Type.Literal("secretDrop"), secret: Name}, strict),
    Type.Object({kind: Type.Literal("know"), secret: Name, who: Name, state: KnowingSchema, /** 误信的是什么。 */ belief: Type.Optional(Type.String({maxLength: STATE_TEXT_MAX}))}, strict),
]);
export type StateChange = Static<typeof StateChangeSchema>;

/** 撤销哪一项：场景的一栏、一个人在不在场、谁的哪一项、一个变量、一条秘密（连同谁知道它）、某人知不知道它。 */
export const StateTargetSchema = Type.Union([
    Type.Object({field: SceneFieldSchema}, strict),
    Type.Object({who: Name}, strict),
    Type.Object({who: Name, key: Name}, strict),
    Type.Object({var: VarKey}, strict),
    Type.Object({secret: Name}, strict),
    Type.Object({secret: Name, who: Name}, strict),
]);
export type StateTarget = Static<typeof StateTargetSchema>;

const Nullable = <T extends Parameters<typeof Type.Union>[0][number]>(schema: T) => Type.Union([schema, Type.Null()]);
/** `was` 是这一段之前的样子；没有变过是 null，以前没有这一项是空串。 */
const SceneCellSchema = Type.Object({value: Type.String(), was: Nullable(Type.String())}, strict);
const FieldViewSchema = Type.Object({
    key: Type.String(),
    group: StateGroupSchema,
    /** 这一段里没了的一项是 null。 */
    value: Nullable(StateValueSchema),
    max: Nullable(Type.Number()),
    was: Nullable(StateValueSchema),
}, strict);
export type FieldView = Static<typeof FieldViewSchema>;
const ActorViewSchema = Type.Object({who: Type.String(), present: Type.Boolean(), /** 这一段里才来或才走的。 */ moved: Type.Boolean(), fields: Type.Array(FieldViewSchema)}, strict);
export type ActorView = Static<typeof ActorViewSchema>;
/** 一个规则变量现在的样子；算出来的（`type` 是 `derived`）改不了。 */
const VarViewSchema = Type.Object({
    key: Type.String(),
    label: Type.String(),
    type: Type.Union([Type.Literal("number"), Type.Literal("boolean"), Type.Literal("enum"), Type.Literal("string"), Type.Literal("derived")]),
    display: VarDisplaySchema,
    /** 算不出来是 null。 */
    value: Nullable(VarValueSchema),
    /** 这一段之前的值；没变过是 null。 */
    was: Nullable(VarValueSchema),
    min: Nullable(Type.Number()),
    max: Nullable(Type.Number()),
    options: Type.Array(Type.String()),
}, strict);
export type VarView = Static<typeof VarViewSchema>;
const SecretViewSchema = Type.Object({
    title: Type.String(),
    text: Type.String(),
    level: SecrecySchema,
    /** 这一段里才有或改过内容的。 */
    changed: Type.Boolean(),
    /** 场上记过的人与玩家，各自知不知道；`was` 是这一段之前的，没变是 null。 */
    people: Type.Array(Type.Object({who: Type.String(), state: KnowingSchema, belief: Type.String(), was: Nullable(KnowingSchema)}, strict)),
}, strict);
export type SecretView = Static<typeof SecretViewSchema>;
export const StateViewSchema = Type.Object({
    scene: Type.Object({time: SceneCellSchema, place: SceneCellSchema, mood: SceneCellSchema}, strict),
    cast: Type.Array(ActorViewSchema),
    vars: Type.Array(VarViewSchema),
    secrets: Type.Array(SecretViewSchema),
    /** `idle` 这一段没有记过，`running` 正在记，`ready` 记好了还没认下，`failed` 没记成，`settled` 已认下。 */
    status: Type.Union([Type.Literal("idle"), Type.Literal("running"), Type.Literal("ready"), Type.Literal("failed"), Type.Literal("settled")]),
    code: Type.String(),
    /** 当前这一段能不能（重新）记。 */
    canSettle: Type.Boolean(),
    /** 回复完成后自动记。 */
    auto: Type.Boolean(),
}, strict);
export type StateView = Static<typeof StateViewSchema>;
