/**
 * 工作台的布局记录（docs/specs/ui/workbench-layout.md“状态与转换”）：都是 `local`，经 `nbook.storage` 保存。
 *
 * - `workbench.layout`：一棵树的布局文档，按窗口是否绑定项目取 project 或 user 分区。同一 schema 定义两份，窗口一生
 *   只绑定一个项目，不会中途换分区。
 * - `workbench.layout-template`：新项目的初始布局，在 user 分区。
 *
 * 旧外壳的 `layout-sizes-side`、`layout-sizes-panel` 与 `views-customizations` 三条记录不再定义：它们留在用户的
 * 存储里，既不读也不写也不删。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRecord, MAX_RECORD_MAX_BYTES} from "nbook/shared/storage";
import type {RecordDefinition} from "nbook/shared/storage";

/**
 * 一棵树的布局文档。形状的权威是 nb-workbench-layout 的 `validateLayoutDoc`，这里的 schema 只管外层：同一个形状不写两份。显式取 1MiB 上限，
 * 16 组、每组 200 标签时约 250KB，缺省的 64KiB 不够。
 */
const LayoutDocSchema = Type.Object({doc: Type.Unknown(), placement: Type.Optional(Type.Integer({minimum: 1}))}, {additionalProperties: false});

export type LayoutDocRecord = Static<typeof LayoutDocSchema>;

/**
 * 写进记录的 `placement`：记录里的摆放按哪一版缺省落位整理过。缺这一项的记录是 2026-12-30 之前写的，读入时做一次旧右栏视图的迁出
 * （`default-tree.ts` 的 `moveLegacyAuxiliaryViews`）；每次保存都写上，所以之后用户自己拖回右栏的视图不会再被移走。
 */
export const LAYOUT_PLACEMENT = 1;

export const LAYOUT_DOC_RECORDS: Readonly<Record<"user" | "project", RecordDefinition<LayoutDocRecord>>> = {
    user: defineRecord({key: "workbench.layout", scope: "user", locality: "local", version: 1, schema: LayoutDocSchema, maxBytes: MAX_RECORD_MAX_BYTES}),
    project: defineRecord({key: "workbench.layout", scope: "project", locality: "local", version: 1, schema: LayoutDocSchema, maxBytes: MAX_RECORD_MAX_BYTES}),
};

/** 新项目的初始布局：去掉动态标签的文档。 */
export const LAYOUT_TEMPLATE_RECORD: RecordDefinition<LayoutDocRecord> = defineRecord({key: "workbench.layout-template", scope: "user", locality: "local", version: 1, schema: LayoutDocSchema, maxBytes: MAX_RECORD_MAX_BYTES});

/** 工作台双维状态（场景 / IDE 与当前选中场景）：经 `nbook.storage` 持久化，按是否绑定项目落盘到 project 或 user 分区。保持字段最小且不加新键，确保旧版本回退可读。 */
const SceneStateSchema = Type.Object({
    mode: Type.Union([Type.Literal("scene"), Type.Literal("ide")]),
    activeSceneId: Type.String({minLength: 1, maxLength: 160}),
}, {additionalProperties: false});

export type SceneStateRecord = Static<typeof SceneStateSchema>;

/** 场景模式自己的底部面板状态（`workbench.scene-panel`）：独立于 `workbench.layout` 与 `workbench.scene`，仅记场景的开合、高度与当前容器，切景共用同一份，不影响旧版本读取 `workbench.scene`。 */
const ScenePanelStateSchema = Type.Object({
    open: Type.Boolean(),
    height: Type.Optional(Type.Number({minimum: 80, maximum: 2000})),
    container: Type.Optional(Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 320})])),
}, {additionalProperties: false});

export type ScenePanelStateRecord = Static<typeof ScenePanelStateSchema>;

export const SCENE_PANEL_RECORDS: Readonly<Record<"user" | "project", RecordDefinition<ScenePanelStateRecord>>> = {
    user: defineRecord({key: "workbench.scene-panel", scope: "user", locality: "local", version: 1, schema: ScenePanelStateSchema}),
    project: defineRecord({key: "workbench.scene-panel", scope: "project", locality: "local", version: 1, schema: ScenePanelStateSchema}),
};

/**
 * 写作搭子浮层的形态（`workbench.companions`）：三态与浮窗位置，按是否绑定项目落盘。`restore` 是收起前的展开形态，
 * 收起后再点标题栏或胶囊回到它；`position` 为 null 时浮窗停在默认的右下角。
 */
const CompanionStateSchema = Type.Object({
    mode: Type.Union([Type.Literal("float"), Type.Literal("dock"), Type.Literal("collapsed")]),
    restore: Type.Union([Type.Literal("float"), Type.Literal("dock")]),
    position: Type.Union([Type.Null(), Type.Object({x: Type.Number(), y: Type.Number()}, {additionalProperties: false})]),
    // 拖出来的大小；没有（早先的记录）或为 null 时按缺省画。
    size: Type.Optional(Type.Union([Type.Null(), Type.Object({width: Type.Number(), height: Type.Number()}, {additionalProperties: false})])),
}, {additionalProperties: false});

export type CompanionStateRecord = Static<typeof CompanionStateSchema>;

export const COMPANION_STATE_RECORDS: Readonly<Record<"user" | "project", RecordDefinition<CompanionStateRecord>>> = {
    user: defineRecord({key: "workbench.companion", scope: "user", locality: "local", version: 1, schema: CompanionStateSchema}),
    project: defineRecord({key: "workbench.companion", scope: "project", locality: "local", version: 1, schema: CompanionStateSchema}),
};

/**
 * 场景自己的摆法（`workbench.scene-arrangement`，docs/specs/ui/workbench-shell.md 输出 46 的“场景自己的摆法”）：键是场景 id，只记用户摆过的场景。
 * 和 `workbench.layout` 各是各的：IDE 布局不读也不写它。
 */
const SceneFloatFields = {
    /** 浮窗的左上角（相对画布）；null 是没动过，停在哪由 `scene-floats.ts` 按画布现算。 */
    position: Type.Union([Type.Null(), Type.Object({x: Type.Number(), y: Type.Number()}, {additionalProperties: false})]),
    /** 浮窗的大小；没缩放过时没有。 */
    size: Type.Optional(Type.Object({width: Type.Number(), height: Type.Number()}, {additionalProperties: false})),
};
/** 从右侧视图里分出来的一面怎么摆。叠回去也留着位置与比例，再拿出来时还在原处。 */
const ScenePartSchema = Type.Object({
    form: Type.Union([Type.Literal("stacked"), Type.Literal("island"), Type.Literal("float")]),
    position: SceneFloatFields.position,
    /** 作者缩放过的大小。只拉过高时没有 `width`：宽照旧跟着它叠着时的那一栏。 */
    size: Type.Optional(Type.Object({width: Type.Optional(Type.Number()), height: Type.Number()}, {additionalProperties: false})),
    /** 上下摆时占右岛多高（0 到 1）；没拖过分隔线时没有。 */
    ratio: Type.Optional(Type.Number({minimum: 0, maximum: 1})),
    /** 用手从主视图里拿出来时那张卡多大：没缩放过时窗跟着内容长、至少能长到它那么高。宽只给没声明 `inset` 的用，别的一律照那一栏此刻的宽。 */
    card: Type.Optional(Type.Object({width: Type.Number(), height: Type.Number()}, {additionalProperties: false})),
}, {additionalProperties: false});
export type ScenePartPlacement = Static<typeof ScenePartSchema>;

const SceneArrangementSchema = Type.Object({
    /** 右侧按需打开的视图摆成右岛还是浮着。 */
    aux: Type.Object({form: Type.Union([Type.Literal("island"), Type.Literal("float")]), ...SceneFloatFields}, {additionalProperties: false}),
    /** 分出来的几面，键是视图 id；没有这一键就是叠着。 */
    parts: Type.Optional(Type.Record(Type.String({minLength: 1, maxLength: 160}), ScenePartSchema)),
}, {additionalProperties: false});

export type SceneArrangement = Static<typeof SceneArrangementSchema>;

const SceneArrangementsSchema = Type.Object({scenes: Type.Record(Type.String({minLength: 1, maxLength: 160}), SceneArrangementSchema)}, {additionalProperties: false});

export type SceneArrangementsRecord = Static<typeof SceneArrangementsSchema>;

export const SCENE_ARRANGEMENT_RECORDS: Readonly<Record<"user" | "project", RecordDefinition<SceneArrangementsRecord>>> = {
    user: defineRecord({key: "workbench.scene-arrangement", scope: "user", locality: "local", version: 1, schema: SceneArrangementsSchema}),
    project: defineRecord({key: "workbench.scene-arrangement", scope: "project", locality: "local", version: 1, schema: SceneArrangementsSchema}),
};

export const SCENE_STATE_RECORDS: Readonly<Record<"user" | "project", RecordDefinition<SceneStateRecord>>> = {
    user: defineRecord({key: "workbench.scene", scope: "user", locality: "local", version: 1, schema: SceneStateSchema}),
    project: defineRecord({key: "workbench.scene", scope: "project", locality: "local", version: 1, schema: SceneStateSchema}),
};

/** 右栏顶头里钉着的容器（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：个人习惯，跨作品一份。 */
const AuxiliaryHeaderSchema = Type.Object({pinned: Type.Array(Type.String({minLength: 1, maxLength: 320}), {maxItems: 64})}, {additionalProperties: false});

export type AuxiliaryHeaderRecord = Static<typeof AuxiliaryHeaderSchema>;

export const AUXILIARY_HEADER_RECORD: RecordDefinition<AuxiliaryHeaderRecord> = defineRecord({key: "workbench.auxiliary-header", scope: "user", locality: "local", version: 1, schema: AuxiliaryHeaderSchema});
