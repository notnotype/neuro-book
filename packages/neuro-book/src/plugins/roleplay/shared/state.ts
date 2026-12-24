/**
 * 一局的状态（docs/specs/roleplay/trial.md 输出 26 到 28）：场景的时间、地点、气氛，在场的人，以及谁的哪一项是多少。每一段只存这一段带来的
 * 变化，某一刻的状态从走向上的变化从头算出来，所以分支之间不串，撤销就是去掉变化。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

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

export const StateChangeSchema = Type.Union([
    Type.Object({kind: Type.Literal("scene"), field: SceneFieldSchema, value: Type.String({maxLength: STATE_TEXT_MAX})}, strict),
    Type.Object({kind: Type.Literal("cast"), who: Name, present: Type.Boolean()}, strict),
    Type.Object({kind: Type.Literal("set"), who: Name, key: Name, group: StateGroupSchema, value: StateValueSchema, max: Type.Optional(Type.Number())}, strict),
    Type.Object({kind: Type.Literal("add"), who: Name, key: Name, group: StateGroupSchema, amount: Type.Number()}, strict),
    Type.Object({kind: Type.Literal("drop"), who: Name, key: Name}, strict),
]);
export type StateChange = Static<typeof StateChangeSchema>;

/** 撤销哪一项：场景的一栏、一个人在不在场、谁的哪一项。 */
export const StateTargetSchema = Type.Union([
    Type.Object({field: SceneFieldSchema}, strict),
    Type.Object({who: Name}, strict),
    Type.Object({who: Name, key: Name}, strict),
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
export const StateViewSchema = Type.Object({
    scene: Type.Object({time: SceneCellSchema, place: SceneCellSchema, mood: SceneCellSchema}, strict),
    cast: Type.Array(ActorViewSchema),
    /** `idle` 这一段没有记过，`running` 正在记，`ready` 记好了还没认下，`failed` 没记成，`settled` 已认下。 */
    status: Type.Union([Type.Literal("idle"), Type.Literal("running"), Type.Literal("ready"), Type.Literal("failed"), Type.Literal("settled")]),
    code: Type.String(),
    /** 当前这一段能不能（重新）记。 */
    canSettle: Type.Boolean(),
    /** 回复完成后自动记。 */
    auto: Type.Boolean(),
}, strict);
export type StateView = Static<typeof StateViewSchema>;
