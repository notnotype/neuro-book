/**
 * `nbook.history` 对别的插件公开的合同（docs/specs/workspace/history.md）：项目实例提供的远程服务 `nbook.history/project`
 * （列出改动、按条目撤回），与浏览器里的撤回服务 `historyRevertKey`（先结算编辑器里的文档再撤回）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

/** 一次至多撤回或列出的条目数。 */
export const MAX_ENTRIES = 1000;

/**
 * 选哪些改动：会话与这一轮工具调用的 `invocation`（不给 `entries` 时是这个会话的全部改动，只能用来列出），或操作分组的 id。
 */
const SelectorSchema = Type.Union([
    Type.Object({session: Type.String({minLength: 1}), entries: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: MAX_ENTRIES}))}, {additionalProperties: false}),
    Type.Object({groups: Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: MAX_ENTRIES})}, {additionalProperties: false}),
]);
export type ChangeSelector = Static<typeof SelectorSchema>;

/** 谁改的：与 Files 的写入来源同一套词（docs/specs/workspace/resources.md 的“写入来源”）。 */
const SourceSchema = Type.Union([
    Type.Object({kind: Type.Literal("user"), restore: Type.Optional(Type.Literal(true))}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("agent"), session: Type.String(), entry: Type.Optional(Type.String())}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("system"), plugin: Type.String()}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("external")}, {additionalProperties: false}),
]);
export type ChangeSource = Static<typeof SourceSchema>;

const EntrySchema = Type.Object({
    /** 账本里的条目 id：`revert` 按它选。 */
    id: Type.Integer(),
    /** 相对作品根的路径。 */
    path: Type.String(),
    op: Type.Union([Type.Literal("created"), Type.Literal("edited"), Type.Literal("deleted"), Type.Literal("other")]),
    reverted: Type.Boolean(),
}, {additionalProperties: false});
export type ChangeEntry = Static<typeof EntrySchema>;

const GroupSchema = Type.Object({
    /** 操作分组 id；不在任何组里的条目各成一组，id 为 null。 */
    id: Type.Union([Type.String(), Type.Null()]),
    title: Type.String(),
    source: SourceSchema,
    /** 组里第一条改动的时刻（ISO 8601）。 */
    at: Type.String(),
    reverted: Type.Boolean(),
    entries: Type.Array(EntrySchema),
}, {additionalProperties: false});
export type ChangeGroup = Static<typeof GroupSchema>;

const ChangesSchema = Type.Object({
    /** 本实例没有接管账本时为 false（docs/specs/workspace/history.md 输出 12），这时 `groups` 为空：不是“没有改动”。 */
    available: Type.Boolean(),
    groups: Type.Array(GroupSchema),
}, {additionalProperties: false});
export type Changes = Static<typeof ChangesSchema>;

/** 本实例没有接管账本的原因：`locked` 表示另一进程（例如另一个运行中的 NeuroBook 实例）正持有 `history.lock`。 */
export const HistoryUnavailableReasonSchema = Type.Union([
    Type.Literal("locked"),
    Type.Literal("format"),
    Type.Literal("failed"),
]);
export type HistoryUnavailableReason = Static<typeof HistoryUnavailableReasonSchema>;

export const HistoryStatusSchema = Type.Union([
    Type.Object({available: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({available: Type.Literal(false), reason: HistoryUnavailableReasonSchema}, {additionalProperties: false}),
]);
export type HistoryStatus = Static<typeof HistoryStatusSchema>;

const FileResultSchema = Type.Object({
    path: Type.String(),
    result: Type.Union([
        Type.Literal("reverted"),
        Type.Literal("deleted"),
        Type.Literal("unchanged"),
        Type.Literal("conflict"),
        Type.Literal("missing"),
        Type.Literal("unavailable"),
        Type.Literal("failed"),
    ]),
    /** `failed` 时写入接口的失败码。 */
    code: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type FileRevertResult = Static<typeof FileResultSchema>;

const RevertSchema = Type.Object({
    /** `blocked`：预检有文件撤不了，一个都没写；`partial`：提交时有文件没撤成，已撤的不回滚。 */
    status: Type.Union([Type.Literal("reverted"), Type.Literal("nothing"), Type.Literal("blocked"), Type.Literal("partial")]),
    /** 这次撤回自成的组（`reverted`、`partial` 时有），可以再撤回（重做）。 */
    group: Type.Optional(Type.String()),
    files: Type.Array(FileResultSchema),
}, {additionalProperties: false});
export type RevertResult = Static<typeof RevertSchema>;

/** 一次至多列出多少个版本；更早的账本里还在，只是不列。 */
export const MAX_VERSIONS = 200;

/** 一个文件的一个版本：账本里某一条改动之后（`after`）的内容；`before` 只用于最早那一条，是开始记账之前的样子。 */
const VersionRefSchema = Type.Object({entry: Type.Integer({minimum: 1}), side: Type.Union([Type.Literal("after"), Type.Literal("before")])}, {additionalProperties: false});
export type VersionRef = Static<typeof VersionRefSchema>;

const VersionSchema = Type.Object({
    ref: VersionRefSchema,
    at: Type.String(),
    source: SourceSchema,
    /** 写作字数，与编辑器状态栏同一个算法。 */
    words: Type.Integer({minimum: 0}),
    /** 磁盘上现在就是这一版。 */
    current: Type.Boolean(),
}, {additionalProperties: false});
export type FileVersion = Static<typeof VersionSchema>;

const VersionsSchema = Type.Object({
    available: Type.Boolean(),
    /** 新的在前。 */
    versions: Type.Array(VersionSchema, {maxItems: MAX_VERSIONS}),
}, {additionalProperties: false});
export type FileVersions = Static<typeof VersionsSchema>;

const FilePath = Type.String({minLength: 1});
const Empty = Type.Object({}, {additionalProperties: false});
const Detail = Type.Object({detail: Type.String()}, {additionalProperties: false});

const RevertInputSchema = Type.Object({
    entries: Type.Optional(Type.Array(Type.Integer({minimum: 1}), {minItems: 1, maxItems: MAX_ENTRIES})),
    groups: Type.Optional(Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: MAX_ENTRIES})),
    skipConflicts: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type RevertInput = Static<typeof RevertInputSchema>;

const methods = {
    /** 当前作品历史账本在本实例是否已接管；未接管时给出原因（如 `locked`），供工作台状态栏非阻断提示。 */
    status: {input: Empty, output: HistoryStatusSchema, effect: "read", errors: {}},
    changes: {input: Type.Object({selector: SelectorSchema}, {additionalProperties: false}), output: ChangesSchema, effect: "read", errors: {}},
    /**
     * 这份文件最近一次还没撤回的 AI 改动：至多一组，带它这一轮里别的文件。改名之前的不算：账本不记改名，撤回也找不到原来那份。新建的不算：撤回它等于删掉整份文件，那要在
     * 能看清后果的地方做。
     */
    latest: {input: Type.Object({path: Type.String({minLength: 1})}, {additionalProperties: false}), output: ChangesSchema, effect: "read", errors: {}},
    versions: {input: Type.Object({path: FilePath}, {additionalProperties: false}), output: VersionsSchema, effect: "read", errors: {}},
    /** 一个版本的全文；`ref` 为 null 是磁盘上现在的正文。`content-missing`：这一版的内容没存或已按保留策略清掉。 */
    version: {
        input: Type.Object({path: FilePath, ref: Type.Union([VersionRefSchema, Type.Null()])}, {additionalProperties: false}),
        output: Type.Object({text: Type.String()}, {additionalProperties: false}),
        effect: "read",
        errors: {"history-unavailable": Detail, "not-found": Empty, "content-missing": Empty},
    },
    /** 把文件改回这一版。它自己也记一条，恢复之前的样子仍在列表里。 */
    restore: {
        input: Type.Object({path: FilePath, ref: VersionRefSchema}, {additionalProperties: false}),
        output: Type.Object({status: Type.Union([Type.Literal("restored"), Type.Literal("unchanged")])}, {additionalProperties: false}),
        effect: "write",
        errors: {"history-unavailable": Detail, "not-found": Empty, "content-missing": Empty, conflict: Empty, failed: Type.Object({code: Type.String()}, {additionalProperties: false})},
    },
    revert: {
        input: RevertInputSchema,
        output: RevertSchema,
        effect: "write",
        errors: {"history-unavailable": Detail, "bad-selector": Detail, "not-found": Type.Object({ids: Type.Array(Type.Integer())}, {additionalProperties: false})},
    },
} as const;

/** 只开放给浏览器：服务端与外部 Agent 发起的撤回不经编辑器的结算，本片不开。 */
export const historyProjectContract = defineRemoteService({id: "nbook.history/project", version: 1, provider: "project", callers: ["browser"], methods});

/** 浏览器里的撤回只接受明确的一轮（会话加这一轮的调用）或几个分组；不接受整个会话。 */
export type RevertSelector = {readonly session: string; readonly entries: ReadonlyArray<string>} | {readonly groups: ReadonlyArray<string>};

export type RevertOutcome =
    | RevertResult
    /** 编辑器里有文档挡着（保存失败、未裁决输入、写不出、磁盘冲突），没有发出撤回。 */
    | {readonly status: "documents-blocked"; readonly documents: ReadonlyArray<string>}
    /** 没撤成：本实例没接管账本、远程调用失败等；`code` 是失败码。 */
    | {readonly status: "failed"; readonly code: string};

export interface RevertCallOptions {
    /** 预检遇到冲突、缺失或不可用文件时跳过它们，只提交其余可撤回文件（docs/specs/workspace/history.md 输出 23）。 */
    readonly skipConflicts?: boolean;
}

export interface HistoryRevert {
    /** 这份作品文件最近一次还没撤回的 AI 改动；没有、不是作品里的文件、账本不可用或读不到时为 null。 */
    latest(address: string): Promise<ChangeGroup | null>;
    /** 撤回选中的改动：先保存并挡住窗口里开着的这些文件的文档，撤回结束（含失败）后放开。 */
    revert(selector: RevertSelector, options?: RevertCallOptions): Promise<RevertOutcome>;
    /** 把作品文件改回某个版本：同样先保存并挡住窗口里开着的这份文档，没保存的字先成为一个版本。 */
    restore(address: string, ref: VersionRef): Promise<RestoreOutcome>;
}

export type RestoreOutcome =
    | {readonly status: "restored" | "unchanged"}
    | {readonly status: "documents-blocked"; readonly documents: ReadonlyArray<string>}
    | {readonly status: "failed"; readonly code: string};

/** 打开“版本历史”窗口；不给 `address` 时是编辑器里当前的文档。 */
export const OPEN_VERSIONS_COMMAND = "nbook.history.open-versions";

export const historyRevertKey: ServiceKey<HistoryRevert> = defineServiceKey<HistoryRevert>("nbook.history/revert");

/** 项目实例内的只读账本核账接口：供全书批量替换在执行前确认账本已接管、写入后核对分组实际入账路径。 */
export interface HistoryInspection {
    available(): boolean;
    recordedPathsInGroup(groupId: string): Promise<ReadonlySet<string>>;
}

export const historyInspectionKey: ServiceKey<HistoryInspection> = defineServiceKey<HistoryInspection>("nbook.history/inspection");
