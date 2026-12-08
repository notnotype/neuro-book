/**
 * `nbook.plot/author`（docs/specs/plot/author-ui.md 的“输入与前置条件”）：作者界面用的剧情读取，项目实例提供。现有的
 * `nbook.plot/world`、`nbook.plot/checks` 给写手上下文、检查与 Agent 工具用，口径不同，不动。
 *
 * 每个方法用同一份读取输入算出一个页面块要的全部东西；结果都带 `version`、`inputDigest`、实际读的线 `line` 与名字表 `names`
 * （结果里引用到的条目在同一线、位置、模式上的名字）。读取结果的形状由 `core/author/` 给出，链路上不逐字段核对（同 canon 的远程合同）。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {ReadPositionSchema} from "@notnotype/nb-canon/schema";
import {Type} from "typebox";
import type {Static} from "typebox";

const Mode = Type.Union([Type.Literal("actual"), Type.Literal("planned")]);
const Out = Type.Unknown();
const errors = {plot: Type.Object({code: Type.String()})};
const At = {position: Type.Optional(ReadPositionSchema), mode: Type.Optional(Mode)};
/** 列表的一页（同 canon.project 输出 18）：一页至多 200 条。 */
const Page = {cursor: Type.Optional(Type.String()), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 200}))};

const WorkshopCarrierSchema = Type.Union([
    Type.Object({kind: Type.Literal("prehistory")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("unscheduled")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("orphaned")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("chapter"), chapter: Type.String({minLength: 1})}, {additionalProperties: false}),
]);

const DecisionAboutFilterSchema = Type.Object({
    kind: Type.Union([Type.Literal("entry"), Type.Literal("change"), Type.Literal("chapter"), Type.Literal("decision")]),
    id: Type.String({minLength: 1}),
}, {additionalProperties: false});

const methods = {
    /** 双树故事编排工作台有界视图（plot/author-ui.md 输出 7–9）：卷章承载树、全量有效图因果计数与分页轻量摘要拍。 */
    workshop: {
        input: Type.Object({
            ...At,
            carrier: Type.Optional(WorkshopCarrierSchema),
            plotline: Type.Optional(Type.String({minLength: 1})),
            causal: Type.Optional(Type.Union([Type.Literal("unlinked"), Type.Literal("rootless"), Type.Literal("dangling"), Type.Literal("inverted")])),
            includeInactive: Type.Optional(Type.Boolean()),
            ...Page,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /** 人物页：他的知情（plot/knowledge.md 输出 16）、目标与态度（plot/goals.md 输出 6）。 */
    person: {input: Type.Object({person: Type.String(), ...At}), output: Out, effect: "read", errors},
    /** 秘密的“谁知道”（plot/knowledge.md 输出 15）。 */
    point: {input: Type.Object({point: Type.String(), ...At}), output: Out, effect: "read", errors},
    /** 保密表的一页、全表的分段条数、候选的人与主要角色（plot/knowledge.md 输出 14）；`people` 是表的列。 */
    secrets: {
        input: Type.Object({
            ...At,
            segment: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("readerOnly"), Type.Literal("readerUnaware"), Type.Literal("noPlan")])),
            people: Type.Optional(Type.Array(Type.String(), {maxItems: 12})),
            ...Page,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /** 作者用的目标表（plot/goals.md 输出 6）：主要角色一组一组；`finished` 时另列达成与放弃的。 */
    goals: {input: Type.Object({...At, holder: Type.Optional(Type.String()), finished: Type.Optional(Type.Boolean()), ...Page}), output: Out, effect: "read", errors},
    /** 作者用的伏笔账本（plot/foreshadowing.md 输出 9）：一页、全表的分段条数。 */
    ledger: {
        input: Type.Object({...At, segment: Type.Optional(Type.Union([Type.Literal("unpaid"), Type.Literal("silent"), Type.Literal("unplanned"), Type.Literal("dropped"), Type.Literal("all")])), ...Page}),
        output: Out,
        effect: "read",
        errors,
    },
    /** 待定与约束决策列表（plot/author-ui.md 输出 14–15）：按紧迫度排序并分页。 */
    decisions: {
        input: Type.Object({
            ...At,
            segment: Type.Optional(Type.Union([Type.Literal("pending"), Type.Literal("decided"), Type.Literal("closed"), Type.Literal("all")])),
            status: Type.Optional(Type.Union([Type.Literal("pending"), Type.Literal("decided"), Type.Literal("superseded"), Type.Literal("dropped")])),
            about: Type.Optional(DecisionAboutFilterSchema),
            ...Page,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /** 剧情线列表（plot/author-ui.md 输入表）：种类为“剧情线”的条目，含 `plotline` 字段与节拍数。 */
    plotLines: {input: Type.Object({...At}), output: Out, effect: "read", errors},
    /** 作者用的经历（plot/knowledge.md 输出 17）：从新到旧分页；无章作品未传 `position` 或传 `includePrehistory: true` 时涵盖前史。 */
    experience: {input: Type.Object({person: Type.String(), ...At, includePrehistory: Type.Optional(Type.Boolean()), ...Page}), output: Out, effect: "read", errors},
} as const;

export const plotAuthorContract = defineRemoteService({id: "nbook.plot/author", version: 1, provider: "project", callers: ["browser", "server"], methods, events: {}});
export type PlotAuthorMethod = keyof typeof methods;
export type PlotAuthorInput<M extends PlotAuthorMethod> = Static<(typeof methods)[M]["input"]>;
