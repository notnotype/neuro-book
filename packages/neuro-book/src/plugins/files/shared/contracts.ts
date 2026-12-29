/**
 * `nbook.files` 的服务键与远程服务合同（docs/specs/workspace/resources.md、folder-kinds.md、files.md）。
 *
 * 两份远程合同的方法、事件与业务失败码相同，只是方案不同：`nbook.files/project` 由项目实例提供（`project://`），
 * `nbook.files/user` 由服务端实例提供（`user://`）。服务端与项目实例里的插件直接用这两份合同；浏览器里的插件经
 * `filesKey` 按资源地址取用，不直接调用合同。写入来源由提供者按内核填写的调用方身份确定，输入里没有来源字段。
 */

import {RPC_MAX_MESSAGE_BYTES} from "@notnotype/nb-host/socket";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {RemoteCause, RemoteFailureCode} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {FILES_FAILURES} from "./failures";
import type {UploadExists, UploadResult} from "./upload";
// 写入图片的规则（四种类型、32 MiB）：别的插件在发请求前先拦一遍时用。
export {UPLOAD_EXTENSIONS, UPLOAD_MAX_BYTES} from "./upload";
import type {FilesFailureCode} from "./failures";
import {parseFileAddress, parseResource} from "./resource";
import type {Scheme, WatchUnit} from "./resource";

export {FILES_FAILURES};
export type {FilesFailureCode};
export {ADDRESS_PATTERN, basenameOf, formatFileAddress, formatResource, joinResource, MAX_PATH_BYTES, parentOf, parseFileAddress, parseResource, pathProblem, RESOURCE_PATH_PATTERN, SCHEMES, watchUnitKey, watchUnitOf} from "./resource";
export type {Address, FileAddress, Resource, Scheme, WatchUnit} from "./resource";
export {parseAddress} from "./resource";
// 方案注册与写入接口：别的插件只能经本文件导入（跨插件的运行时导入只指向对方的 shared/contracts.ts）。
export {SCHEMES_POINT, writesTo} from "./schemes";
// 虚拟根的文字与文字的解码规则只有一份，在 Agent 的宿主套件里：文件服务与 Agent 对“是不是文字”“虚拟根读出来是什么”不会分叉。
export {decodeText, renderVirtual} from "@notnotype/nb-harness/kit/files";
export type {AgentOnBehalf, AuthorizeResult, MountDeclaration, MountedSchemeSpec, SchemeCaller, SchemeOperation, SchemePresentation, SchemeRoot, ServerFilesResult, VirtualEntry, VirtualListing} from "./schemes";
// 写入接口（docs/specs/workspace/resources.md 的“写入接口”）。
export {baselineOf, workspaceFilesKey} from "./workspace-files";
// 记账槽（docs/specs/workspace/resources.md 的“记账槽”）：给 `nbook.history` 用，形状还会随记账改，不进插件 SDK。
export {LEDGER_POINT} from "./ledger";
export type {Ledger, LedgerContent, LedgerEntry} from "./ledger";
export type {CallOptions, CommitOptions, ReadPath, StagedSink, WorkspaceFiles} from "./workspace-files";

/**
 * 正文按 JSON 编码后的字节上限：保存请求要装进一条 RPC 消息（超过时连接被断开、写请求成为结果未知），余下 64 KiB
 * 留给地址、基线与帧包络（docs/specs/workspace/files.md 的“读取与保存”）。
 */
export const TEXT_BUDGET_BYTES = RPC_MAX_MESSAGE_BYTES - 64 * 1024;

/** 正文经 JSON 编码后的 UTF-8 字节数；浏览器在发出保存前、提供者在读取与保存时用同一个算法。 */
export function encodedTextBytes(text: string): number {
    return encodedBytes(text);
}

/** 任意请求或结果经 JSON 编码后的 UTF-8 字节数：批量与身份查询的输入、批量结果都按它核对预算。 */
export function encodedBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length;
}

const BaselineSchema = Type.Object({hash: Type.String()}, {additionalProperties: false});
export type Baseline = Static<typeof BaselineSchema>;

const FolderSchema = Type.Union([Type.Literal("plain"), Type.Literal("content"), Type.Literal("binder")]);
export type FolderKind = Static<typeof FolderSchema>;

/**
 * 目录项。`kind` 是目录项本身的类型（符号链接不跟随）；`missing` 是清单里有、磁盘上没有的条目。
 * - `folder`：目录按名字后缀的类型；
 * - `title`、`icon`：清单给的展示名与图标；
 * - `listed`：内容文件夹里是否列在清单中（未列入项为 false）；
 * - `body`：内容树里的子目录有没有正文（`index.md` 是普通文件）；
 * - `leaf`：内容树里的子目录除了 `index.md` 没有别的目录项（视图不给展开控件）；只在为真时给出；
 * - `role`：内容节点自己的 `index.md` 为 `body`，内容根上的 `content.xml` 为 `manifest`。
 */
const EntrySchema = Type.Object({
    name: Type.String(),
    kind: Type.Union([Type.Literal("file"), Type.Literal("directory"), Type.Literal("link"), Type.Literal("other"), Type.Literal("missing")]),
    folder: Type.Optional(FolderSchema),
    title: Type.Optional(Type.String()),
    icon: Type.Optional(Type.String()),
    listed: Type.Optional(Type.Boolean()),
    body: Type.Optional(Type.Boolean()),
    leaf: Type.Optional(Type.Boolean()),
    role: Type.Optional(Type.Union([Type.Literal("body"), Type.Literal("manifest")])),
}, {additionalProperties: false});
export type DirectoryEntry = Static<typeof EntrySchema>;

/** 清单的状态：内容文件夹按它显示；不是 `ok` 时退回普通文件夹的排序与名字。 */
const ManifestStateSchema = Type.Union([
    Type.Object({status: Type.Literal("ok")}, {additionalProperties: false}),
    Type.Object({status: Type.Union([Type.Literal("absent"), Type.Literal("unreadable"), Type.Literal("invalid")]), detail: Type.String()}, {additionalProperties: false}),
]);
export type ManifestState = Static<typeof ManifestStateSchema>;

/** 一层目录：自身的类型、所属内容根（相对方案根的路径）与清单状态，以及排好序的目录项。 */
const ListingSchema = Type.Object({
    folder: FolderSchema,
    contentRoot: Type.Union([Type.String(), Type.Null()]),
    manifest: Type.Optional(ManifestStateSchema),
    entries: Type.Array(EntrySchema),
}, {additionalProperties: false});
export type Listing = Static<typeof ListingSchema>;

/** `find` 的结果：`truncated` 表示目录太大、只看了一部分，或者命中的比 `limit` 多。 */
const FindResultSchema = Type.Object({
    items: Type.Array(Type.Object({path: Type.String(), name: Type.String(), title: Type.Optional(Type.String())}, {additionalProperties: false})),
    truncated: Type.Boolean(),
}, {additionalProperties: false});
export type FindResult = Static<typeof FindResultSchema>;

/** `modifiedAt`：读到的那个文件在磁盘上的修改时刻（毫秒）；虚拟根没有文件，不给。只作展示，判断冲突看 `baseline`。 */
const FileTextSchema = Type.Object({text: Type.String(), baseline: BaselineSchema, modifiedAt: Type.Optional(Type.Number())}, {additionalProperties: false});
export type FileText = Static<typeof FileTextSchema>;

/** 保存回执：`identity` 是替换前后目录项的身份令牌（与 `identify` 同一算法），冻结了旧令牌的调用方据此换成新的。 */
const SavedIdentitySchema = Type.Object({before: Type.String(), after: Type.String()}, {additionalProperties: false});
export type SavedIdentity = Static<typeof SavedIdentitySchema>;

const Saved = Type.Object({baseline: BaselineSchema, identity: Type.Optional(SavedIdentitySchema)}, {additionalProperties: false});
export type SavedText = Static<typeof Saved>;

const Detail = Type.Object({detail: Type.String()}, {additionalProperties: false});
/** 保存冲突带回磁盘上的当前基线；文件操作的冲突（目标已存在）不带。 */
const ConflictDetail = Type.Object({detail: Type.String(), current: Type.Optional(BaselineSchema)}, {additionalProperties: false});

/** 每个业务失败码的详情；`unknown-scheme` 只由客户端在发出前给出。 */
const errors = {
    "invalid-address": Detail,
    "root-gone": Detail,
    "outside-root": Detail,
    "protected-path": Detail,
    "permission-denied": Detail,
    "not-found": Detail,
    "not-a-file": Detail,
    "not-a-directory": Detail,
    "not-text": Detail,
    "too-large": Detail,
    "conflict": ConflictDetail,
    "into-itself": Detail,
    "source-changed": Detail,
    "unsupported": Detail,
    "invalid-order": Detail,
    "busy": Detail,
    "io-failed": Detail,
} as const satisfies Record<Exclude<FilesFailureCode, "unknown-scheme">, TSchema>;

const PathInput = Type.Object({path: Type.String()}, {additionalProperties: false});

/** 一次批量或身份查询最多这么多项（另受编码后的字节预算约束，见 `TEXT_BUDGET_BYTES`）。 */
export const MAX_OPERATION_ITEMS = 1000;

const IdentifySchema = Type.Object({
    items: Type.Array(Type.Union([
        Type.Object({kind: Type.Union([Type.Literal("file"), Type.Literal("directory"), Type.Literal("link"), Type.Literal("other")]), token: Type.String()}, {additionalProperties: false}),
        Type.Object({code: Type.String(), detail: Type.String()}, {additionalProperties: false}),
    ])),
}, {additionalProperties: false});
export type Identified = Static<typeof IdentifySchema>;

/** 文件已改而清单没改成（docs/specs/workspace/folder-kinds.md 的“失败与恢复”）：哪份清单、为什么。 */
const ManifestIssueSchema = Type.Object({path: Type.String(), status: Type.Union([Type.Literal("failed"), Type.Literal("invalid")]), detail: Type.String()}, {additionalProperties: false});
export type ManifestIssue = Static<typeof ManifestIssueSchema>;

/** 单项操作的成功值：清单都改成了时为空对象。 */
const DoneSchema = Type.Object({manifests: Type.Optional(Type.Array(ManifestIssueSchema, {maxItems: 2}))}, {additionalProperties: false});
export type OperationDone = Static<typeof DoneSchema>;

/** 部分完成的范围：路径装不下一条消息时清空并标 `truncated`，调用方重新列出核对。 */
const RangeSchema = Type.Object({paths: Type.Array(Type.String()), truncated: Type.Boolean()}, {additionalProperties: false});
/** 这一项涉及的、没改成的清单：批量结果里清单表的下标。 */
const Manifests = Type.Optional(Type.Array(Type.Integer({minimum: 0}), {maxItems: 2}));

/** 批量的一项结果，与输入按下标对齐（docs/specs/workspace/files.md 的“逐项结果”）。 */
const ItemResultSchema = Type.Union([
    Type.Object({status: Type.Literal("done"), manifests: Manifests}, {additionalProperties: false}),
    Type.Object({
        status: Type.Literal("failed"),
        code: Type.String(),
        detail: Type.String(),
        partial: Type.Optional(Type.Object({removed: Type.Optional(RangeSchema), residual: Type.Optional(RangeSchema)}, {additionalProperties: false})),
        manifests: Manifests,
    }, {additionalProperties: false}),
    Type.Object({status: Type.Literal("skipped"), reason: Type.Union([Type.Literal("duplicate"), Type.Literal("covered")])}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("not-run"), reason: Type.Union([Type.Literal("root-gone"), Type.Literal("stopped")])}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("cancelled")}, {additionalProperties: false}),
]);
export type ItemResult = Static<typeof ItemResultSchema>;

/**
 * 批量结果：逐项结果，加上没改成的清单表（按清单去重，项里只放下标）。`truncated` 表示结果装不进一条消息、清单表被省略，
 * 调用方重新列出核对。
 */
const BatchSchema = Type.Object({items: Type.Array(ItemResultSchema), manifests: Type.Array(ManifestIssueSchema), truncated: Type.Optional(Type.Literal(true))}, {additionalProperties: false});
export type BatchResult = Static<typeof BatchSchema>;

const Expected = Type.Optional(Type.String());
const Operation = Type.String({minLength: 1, maxLength: 64});
const Name = Type.String();
const Display = Type.Optional(Type.Union([Type.String(), Type.Null()]));

/** 写入来源（docs/specs/workspace/resources.md 的“写入来源”）。`agent` 只由服务端文件服务替 `nbook.agent` 写上。 */
const SourceSchema = Type.Union([
    // `restore`：作者经历史撤回或恢复（`nbook.history` 经写入接口的 `as: {restore: true}` 写上，docs/specs/workspace/history.md）。
    Type.Object({kind: Type.Literal("user"), plugin: Type.Union([Type.String(), Type.Null()]), restore: Type.Optional(Type.Literal(true))}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("system"), plugin: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false}),
    // `entry`：经写入接口按一次工具调用绑定时，这次调用的条目 id（docs/specs/agent/resources.md 输出 10）。
    Type.Object({kind: Type.Literal("agent"), session: Type.String(), entry: Type.Optional(Type.String())}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("external")}, {additionalProperties: false}),
]);
export type ChangeSource = Static<typeof SourceSchema>;

/**
 * 写方法的 `as`：服务端文件服务经 `projects://` 转发时带上原调用方的来源。只接受服务端位置的 `nbook.files`，别的调用方
 * 带了按输入不合法拒绝（docs/specs/workspace/resources.md 的“写入来源”）。
 */
const As = Type.Optional(SourceSchema);

/** 操作分组（docs/specs/workspace/resources.md 的“操作分组”）：一次逻辑操作里的写入与文件操作带同一个组，不保证原子。 */
const GroupSchema = Type.Object({id: Type.String({minLength: 1, maxLength: 64}), title: Type.String({maxLength: 200}), note: Type.Optional(Type.String({maxLength: 2000}))}, {additionalProperties: false});
export type ChangeGroup = Static<typeof GroupSchema>;
const Group = Type.Optional(GroupSchema);

/** 提交的期望：基线是条件写，`absent` 只在不存在时新建，`any` 不论现状。 */
const ExpectSchema = Type.Union([BaselineSchema, Type.Literal("absent"), Type.Literal("any")]);
export type CommitExpect = Static<typeof ExpectSchema>;

/** 暂存文件在根的暂存目录里的名字（写入方建，见 `backend/staging.ts`）。 */
export const STAGE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.stage$/u;

const methods = {
    list: {input: PathInput, output: ListingSchema, effect: "read", errors},
    /** 按名字或标题找文件（docs/specs/workspace/resources.md 的“找文件”）。 */
    /** `extensions`（可选，w00025 t09 加，版本不变：旧调用方不传，行为照旧）：小写、不带点的扩展名，至多 16 个，只找名字带这些扩展名的文件。 */
    find: {input: Type.Object({query: Type.String(), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 100})), extensions: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 16, pattern: "^[a-z0-9]+$"}), {maxItems: 16}))}, {additionalProperties: false}), output: FindResultSchema, effect: "read", errors},
    read: {input: PathInput, output: FileTextSchema, effect: "read", errors},
    /** `follow`：跟随链接到最终目标（根外也给），只接受服务端的 `nbook.files`（写入接口的 `readPath`）。 */
    realPath: {input: Type.Object({path: Type.String(), follow: Type.Optional(Type.Literal(true))}, {additionalProperties: false}), output: Type.Object({path: Type.String(), kind: Type.Union([Type.Literal("file"), Type.Literal("directory"), Type.Literal("other")])}, {additionalProperties: false}), effect: "read", errors},
    /** 提交写入方放在本根暂存目录里的暂存文件（docs/specs/workspace/resources.md 的“暂存与提交”）；只接受服务端的 `nbook.files`。 */
    commit: {input: Type.Object({stage: Type.String(), hash: Type.String(), path: Type.String(), expect: ExpectSchema, createParents: Type.Optional(Type.Boolean()), as: As, group: Group}, {additionalProperties: false}), output: Type.Object({baseline: BaselineSchema}, {additionalProperties: false}), effect: "write", errors},
    write: {input: Type.Object({path: Type.String(), text: Type.String(), baseline: BaselineSchema, as: As, group: Group}, {additionalProperties: false}), output: Saved, effect: "write", errors},
    identify: {input: Type.Object({paths: Type.Array(Type.String(), {maxItems: MAX_OPERATION_ITEMS})}, {additionalProperties: false}), output: IdentifySchema, effect: "read", errors},
    create: {input: Type.Object({path: Type.String(), kind: Type.Union([Type.Literal("file"), Type.Literal("directory")]), before: Type.Optional(Name), as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    createContent: {input: Type.Object({path: Type.String(), as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    rename: {input: Type.Object({path: Type.String(), name: Name, expected: Expected, as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    convert: {input: Type.Object({path: Type.String(), to: Type.Union([Type.Literal("content"), Type.Literal("plain")]), expected: Expected, as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    reorder: {input: Type.Object({directory: Type.String(), names: Type.Array(Name, {maxItems: MAX_OPERATION_ITEMS}), as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    display: {input: Type.Object({path: Type.String(), title: Display, icon: Display, as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    include: {input: Type.Object({path: Type.String(), before: Type.Optional(Name), as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    drop: {input: Type.Object({path: Type.String(), as: As, group: Group}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors},
    move: {input: Type.Object({operation: Operation, items: Type.Array(Type.Object({source: Type.String(), target: Type.String(), expected: Expected, before: Type.Optional(Type.Union([Name, Type.Null()]))}, {additionalProperties: false}), {maxItems: MAX_OPERATION_ITEMS}), as: As, group: Group}, {additionalProperties: false}), output: BatchSchema, effect: "write", errors},
    copy: {input: Type.Object({operation: Operation, items: Type.Array(Type.Object({source: Type.String(), target: Type.String(), expected: Expected}, {additionalProperties: false}), {maxItems: MAX_OPERATION_ITEMS}), as: As, group: Group}, {additionalProperties: false}), output: BatchSchema, effect: "write", errors},
    delete: {input: Type.Object({operation: Operation, items: Type.Array(Type.Object({path: Type.String(), expected: Expected}, {additionalProperties: false}), {maxItems: MAX_OPERATION_ITEMS}), as: As, group: Group}, {additionalProperties: false}), output: BatchSchema, effect: "write", errors},
    /** 只命中同一调用方在途的批量；不等批量结束。 */
    cancel: {input: Type.Object({operation: Operation}, {additionalProperties: false}), output: Type.Object({found: Type.Boolean()}, {additionalProperties: false}), effect: "write", errors},
} as const;


/**
 * 外部变化只有 `changed`（路径现在存在）与 `deleted`；经文件服务的操作给精确类型。`renamed` 与 `deleted` 对路径本身及
 * 按段边界的全部后代生效。
 */
const ChangeSchema = Type.Union([
    Type.Object({type: Type.Union([Type.Literal("created"), Type.Literal("changed"), Type.Literal("deleted")]), path: Type.String(), source: SourceSchema, group: Group}, {additionalProperties: false}),
    Type.Object({type: Type.Literal("renamed"), path: Type.String(), from: Type.String(), source: SourceSchema, group: Group}, {additionalProperties: false}),
]);
export type FileChange = Static<typeof ChangeSchema>;

/**
 * 订阅先推 `ready`，之后成批推变化；`resync` 表示有变化可能漏掉，订阅方按当前状态重新核对；`ended` 是提供方结束了
 * 这个订阅（例如根目录不在），之后不再推送。远程事件的提供方只能推送、不能结束订阅，所以结束也是一条消息。
 */
const ChangesPayload = Type.Union([
    Type.Object({kind: Type.Literal("ready")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("batch"), events: Type.Array(ChangeSchema)}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("resync")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("ended"), reason: Type.String()}, {additionalProperties: false}),
]);
export type ChangesMessage = Static<typeof ChangesPayload>;

const events = {changes: {filter: Type.Object({}, {additionalProperties: false}), payload: ChangesPayload}} as const;

const CALLERS = ["browser", "tui", "project", "server"];

/**
 * 版本 2：t69 加了文件操作与 `renamed` 事件（版本 1 的订阅方会丢掉改名事件）。版本 3：t71 的保存回执带目录项身份。版本 4：t86 加了
 * `realPath` 与目录项的 `leaf`。版本 6：w00032 t08 的事件来源加了 `agent`（旧订阅方校验不过会静默丢掉这些事件，所以两份合同
 * 一起升），写方法加了 `as`。版本 7：w00032 t26 加了 `commit` 与 `realPath` 的 `follow`、全部写方法的 `as` 与 `group`，事件带
 * `group`、Agent 来源带 `entry`。版本 8：w00032 t28 加了 `find`。版本 9：w00048 t01 的用户来源加了 `restore`（旧订阅方校验不过会丢掉
 * 撤回产生的事件）。版本 10：w00076 t07 的 `read` 交回 `modifiedAt`。
 */
export const projectFilesContract = defineRemoteService({id: "nbook.files/project", version: 10, provider: "project", callers: CALLERS, methods, events});

export const userFilesContract = defineRemoteService({id: "nbook.files/user", version: 10, provider: "server", callers: CALLERS, methods, events});

/**
 * 浏览器访问已注册的方案（docs/specs/workspace/resources.md 的“浏览器访问已注册的方案”）：方法与 `user://` 合同同名同形状，
 * 输入多一个 `scheme`，路径相对方案根（第一段是挂载点）。没有活页夹与内容文件夹的方法，也没有 `as`、`group`：调用方只有窗口，
 * 来源一律是写作者。
 */
const SchemeField = {scheme: Type.String({minLength: 1, maxLength: 64})};
const VirtualEntrySchema = Type.Object({
    name: Type.String(),
    title: Type.Optional(Type.String()),
    meta: Type.Optional(Type.Record(Type.String(), Type.String())),
    origin: Type.Optional(Type.Union([Type.Literal("builtin"), Type.Literal("plugin"), Type.Literal("user")])),
    address: Type.String(),
}, {additionalProperties: false});
/** 列出虚拟根：说明与条目，条目带全局地址与注册方给的标题、元数据（会话的 Profile 与更新时间）。 */
const VirtualListingSchema = Type.Object({kind: Type.Literal("virtual"), description: Type.String(), entries: Type.Array(VirtualEntrySchema)}, {additionalProperties: false});
export type SchemeVirtualListing = Static<typeof VirtualListingSchema>;

const SchemeInfoSchema = Type.Object({
    name: Type.String(),
    capabilities: Type.Array(Type.Union([Type.Literal("read"), Type.Literal("write"), Type.Literal("list"), Type.Literal("realPath")])),
    /** 没有写能力：资源管理器在根上画锁，菜单里不出现改动的项。 */
    readOnly: Type.Boolean(),
    group: Type.Union([Type.Literal("agent"), Type.Literal("reference")]),
    order: Type.Number(),
    /** 挂载点里的重点子目录（`SchemePresentation.focus`）；没有为 null。 */
    focus: Type.Union([Type.String(), Type.Null()]),
    /** 挂载点按什么起名（`SchemePresentation.mounts`）；没有为 null。 */
    mounts: Type.Union([Type.Literal("session"), Type.Literal("profile"), Type.Null()]),
}, {additionalProperties: false});
export type SchemeInfo = Static<typeof SchemeInfoSchema>;

/** 方案在请求途中撤回时由提供方给出 `unknown-scheme`；不在同一挂载点的复制、移动为 `outside-root`。 */
const schemeErrors = {...errors, "unknown-scheme": Detail} as const satisfies Record<FilesFailureCode, TSchema>;
const ItemsOf = <T extends TSchema>(item: T) => Type.Array(item, {maxItems: MAX_OPERATION_ITEMS});
const Transfer = Type.Object({...SchemeField, operation: Operation, items: ItemsOf(Type.Object({source: Type.String(), target: Type.String(), expected: Expected}, {additionalProperties: false}))}, {additionalProperties: false});

const schemeMethods = {
    /** 已注册的方案，按组与组内顺序排好；集合变了推 `schemesChanged` 事件。 */
    schemes: {input: Type.Object({}, {additionalProperties: false}), output: Type.Array(SchemeInfoSchema), effect: "read"},
    list: {input: Type.Object({...SchemeField, path: Type.String()}, {additionalProperties: false}), output: Type.Union([ListingSchema, VirtualListingSchema]), effect: "read", errors: schemeErrors},
    read: {input: Type.Object({...SchemeField, path: Type.String()}, {additionalProperties: false}), output: FileTextSchema, effect: "read", errors: schemeErrors},
    /** 在挂载点里的一个目录（`path`，不能是虚拟根）下按名字与路径找文件；结果的路径相对方案根。规则同 `project://` 的 `find`。 */
    find: {input: Type.Object({...SchemeField, path: Type.String(), query: Type.String(), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 100}))}, {additionalProperties: false}), output: FindResultSchema, effect: "read", errors: schemeErrors},
    /** 不建目录：挂载点或声明的子目录还没建时为 `not-found`。 */
    realPath: {input: Type.Object({...SchemeField, path: Type.String()}, {additionalProperties: false}), output: Type.Object({path: Type.String(), kind: Type.Union([Type.Literal("file"), Type.Literal("directory"), Type.Literal("other")])}, {additionalProperties: false}), effect: "read", errors: schemeErrors},
    write: {input: Type.Object({...SchemeField, path: Type.String(), text: Type.String(), baseline: BaselineSchema}, {additionalProperties: false}), output: Saved, effect: "write", errors: schemeErrors},
    identify: {input: Type.Object({...SchemeField, paths: ItemsOf(Type.String())}, {additionalProperties: false}), output: IdentifySchema, effect: "read", errors: schemeErrors},
    create: {input: Type.Object({...SchemeField, path: Type.String(), kind: Type.Union([Type.Literal("file"), Type.Literal("directory")])}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors: schemeErrors},
    rename: {input: Type.Object({...SchemeField, path: Type.String(), name: Name, expected: Expected}, {additionalProperties: false}), output: DoneSchema, effect: "write", errors: schemeErrors},
    move: {input: Transfer, output: BatchSchema, effect: "write", errors: schemeErrors},
    copy: {input: Transfer, output: BatchSchema, effect: "write", errors: schemeErrors},
    delete: {input: Type.Object({...SchemeField, operation: Operation, items: ItemsOf(Type.Object({path: Type.String(), expected: Expected}, {additionalProperties: false}))}, {additionalProperties: false}), output: BatchSchema, effect: "write", errors: schemeErrors},
    cancel: {input: Type.Object({operation: Operation}, {additionalProperties: false}), output: Type.Object({found: Type.Boolean()}, {additionalProperties: false}), effect: "write", errors: schemeErrors},
} as const;

/** 根的变化：先推 `ready`，条目变了推 `changed`（只说变了，订阅方重列），方案撤回时 `ended`。 */
const RootsPayload = Type.Union([
    Type.Object({kind: Type.Literal("ready")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("changed")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("ended"), reason: Type.String()}, {additionalProperties: false}),
]);
export type RootsMessage = Static<typeof RootsPayload>;

const schemeEvents = {
    /**
     * 一个挂载点的变化，载荷同 `changes`，路径相对方案根（带挂载点名）。每条事件按字面路径判读权限，不露出的路径不推；
     * 挂载点还没建时订阅照样建立（`ready`），建出之后推 `resync`；方案撤回、挂载点的目录被整个换掉时 `ended`。
     */
    changes: {filter: Type.Object({...SchemeField, mount: Type.String({minLength: 1})}, {additionalProperties: false}), payload: ChangesPayload},
    roots: {filter: Type.Object(SchemeField, {additionalProperties: false}), payload: RootsPayload},
    /** 方案集合变了（注册、撤回）：订阅方重取 `schemes`。事件名不能与方法同名。 */
    schemesChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({}, {additionalProperties: false})},
} as const;

/** 版本 3：虚拟根的条目带 `origin`。版本 4：`read` 交回 `modifiedAt`。结果按调用方自己那份合同核对、多出的字段不收，升版本让没刷新的窗口整个得 `version-changed`、提示刷新。 */
export const schemesFilesContract = defineRemoteService({id: "nbook.files/schemes", version: 4, provider: "server", callers: ["browser", "tui"], methods: schemeMethods, events: schemeEvents});

/** 已注册方案里一个文件的字节地址（只读，`GET`、`HEAD`）；`path` 相对方案根，第一段是挂载点。 */
export function schemeRawUrlOf(scheme: string, path: string): string {
    return `/api/nbook.files/raw/scheme/${encodeURIComponent(scheme)}/${path.split("/").map((segment) => encodeURIComponent(segment)).join("/")}`;
}

/**
 * 预览的受限读取（docs/specs/workspace/files.md 的“预览的受限读取”）：签发只放行这部作品这一代的只读令牌，HTML 预览在沙箱里
 * 按 `base` 拼出相对引用的地址。调用方的门面释放（窗口断开、入口停止）时它签发的令牌全部作废。
 */
/**
 * 预览页的内容安全策略（docs/specs/workspace/files.md 的“预览的受限读取”，docs/specs/workbench/html-preview.md 输出 5）：
 * 默认只放行令牌下的地址与 `data:`、`blob:`、内联脚本与样式，页面读得到作品里的文件，却发不到外网；`network` 为真时只去掉
 * 网络限制。两种都不让提交表单、不让嵌套框架。`base` 是令牌的 URL 前缀，带应用源、以 `/` 结尾。
 *
 * 两处用它：预览控件注入 `srcdoc` 的 meta，与预览路由的响应头（页面在 iframe 里导航到作品里别的 HTML 时，加载的是路由给的
 * 原文，没有注入的 meta）。
 */
export function previewContentSecurityPolicy(base: string, network: boolean): string {
    if (network) return "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; form-action 'none'; frame-src 'none'";
    const own = `${base} data: blob:`;
    return [
        "default-src 'none'",
        `script-src ${own} 'unsafe-inline' 'unsafe-eval'`,
        `style-src ${own} 'unsafe-inline'`,
        `img-src ${own}`,
        `font-src ${own}`,
        `connect-src ${own}`,
        `media-src ${own}`,
        "worker-src blob:",
        "frame-src 'none'",
        "form-action 'none'",
        `base-uri ${base}`,
    ].join("; ");
}

export const filesPreviewContract = defineRemoteService({
    id: "nbook.files/preview",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        open: {
            /** `network`：这个令牌下的响应放不放行外网（预览的“允许联网”，默认开）；切换时换令牌。 */
            input: Type.Object({project: Type.String({minLength: 1}), generation: Type.Integer({minimum: 1}), network: Type.Boolean()}, {additionalProperties: false}),
            output: Type.Object({token: Type.String(), base: Type.String()}, {additionalProperties: false}),
            effect: "read",
            errors: {"generation-gone": Detail, "unavailable-project": Detail},
        },
        close: {
            input: Type.Object({token: Type.String()}, {additionalProperties: false}),
            output: Type.Object({}, {additionalProperties: false}),
            effect: "read",
        },
    },
});

export type FilesContract = typeof projectFilesContract | typeof userFilesContract;

export function contractOf(scheme: Scheme): FilesContract {
    return scheme === "project" ? projectFilesContract : userFilesContract;
}

/** 浏览器文件客户端的结果：业务失败与路由层失败都原样带码，路由层的中断原因（`cause`）也原样带出，不转成空结果。 */
export type FilesResult<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: FilesFailureCode | RemoteFailureCode; readonly detail: string; readonly current?: Baseline; readonly cause?: RemoteCause};

/**
 * `watch` 的监听者收到的消息。`resync` 另包括同一项目代次内断线重连（断线期间的事件不补发）；`ended` 另包括订阅建立
 * 失败与内核结束订阅（提供者停止、项目代次结束等），原因原样带出；`ended` 之后不再有回调。
 */
export type WatchMessage = ChangesMessage;

export interface BatchTransfer {
    readonly source: string;
    readonly target: string;
    /** `identify` 的令牌：源被替换或移走时该项为 `source-changed`。 */
    readonly expected?: string;
    /**
     * 只用于移动：目标在内容树里时，清单条目插到同层这一项之前，`null` 为放到末尾（docs/specs/workspace/files.md 的
     * “移动到指定位置”）；缺省不指定位置。复制不看它。
     */
    readonly before?: string | null;
}

/**
 * 一次批量：`result` 是逐项结果；`cancel` 让它在项与项之间停下（正在执行的项做完，已完成的不回滚），回答是否命中了
 * 在途的批量。操作 id 与方案都在句柄里。
 */
export interface BatchHandle {
    readonly result: Promise<FilesResult<BatchResult>>;
    cancel(): Promise<FilesResult<{readonly found: boolean}>>;
}

/**
 * 按地址的文件客户端。地址可以是本地方案（`project://`、`user://`）或已注册的挂载方案（`sessions://` 等，经
 * `schemesFilesContract`）；挂载方案没有活页夹与内容文件夹的方法（`createContent`、`convert`、`reorder`、`display`、`include`、
 * `drop`）与上传，调用得 `unsupported`。
 */
export interface FilesService {
    /** 一层目录。挂载方案的根是虚拟目录，用 `listRoot`；这里给它 `unsupported`。 */
    list(address: string, options?: {readonly signal?: AbortSignal}): Promise<FilesResult<Listing>>;
    /** 挂载方案的虚拟根：说明与条目（会话的标题、Profile 与更新时间）。 */
    listRoot(scheme: string, options?: {readonly signal?: AbortSignal}): Promise<FilesResult<SchemeVirtualListing>>;
    /**
     * 在一个目录下按名字与路径找文件（前缀优先、子串次之；`@` 引用用）。本地方案只能从根找（`project://`、`user://`），挂载方案
     * 从挂载点里的任一目录找；结果带完整地址。别的目录为 `unsupported`。
     */
    find(directory: string, query: string, options?: {readonly limit?: number; readonly signal?: AbortSignal}): Promise<FilesResult<FoundFiles>>;
    /** 已注册的挂载方案，按组与组内顺序排好。 */
    schemes(): Promise<FilesResult<readonly SchemeInfo[]>>;
    /** 方案集合变了（注册、撤回）时回调；返回释放函数（幂等）。 */
    watchSchemes(listener: () => void): () => void;
    /** 挂载方案的根变了（新会话、改标题）时回调；`ended` 之后不再回调。返回释放函数（幂等）。 */
    watchRoot(scheme: string, listener: (message: RootsMessage) => void): () => void;
    read(address: string, options?: {readonly signal?: AbortSignal}): Promise<FilesResult<FileText>>;
    /** 只保存已有文件；正文超过上限时不发出请求，直接 `too-large`。 */
    write(address: string, text: string, baseline: Baseline): Promise<FilesResult<SavedText>>;
    /** 冻结一组目录项的身份（剪贴板、拖动）；地址必须同一方案。结果与输入按下标对齐。 */
    identify(addresses: ReadonlyArray<string>): Promise<FilesResult<Identified>>;
    /** 资源在服务端机器上的绝对路径（“复制路径”用）；跨机器访问时是服务端的路径。 */
    realPath(address: string): Promise<FilesResult<string>>;
    /** 排他新建空文件或目录；`before` 是内容文件夹里同层另一项的名字。 */
    create(address: string, kind: "file" | "directory", options?: {readonly before?: string}): Promise<FilesResult<OperationDone>>;
    /** 在内容文件夹的节点目录里排他新建空白 `index.md`。 */
    createContent(address: string): Promise<FilesResult<OperationDone>>;
    /** 同目录改名；`expected` 是 `identify` 的令牌。 */
    rename(address: string, name: string, options?: {readonly expected?: string}): Promise<FilesResult<OperationDone>>;
    /** 普通文件夹与内容文件夹互转（加或去 `.content` 后缀）。 */
    convert(address: string, to: "content" | "plain", options?: {readonly expected?: string}): Promise<FilesResult<OperationDone>>;
    /** 只改清单：一层的顺序（恰好是这一层清单里的全部条目）。 */
    reorder(directory: string, names: ReadonlyArray<string>): Promise<FilesResult<OperationDone>>;
    /** 只改清单：展示名与图标，`null` 去掉。 */
    display(address: string, display: {readonly title?: string | null; readonly icon?: string | null}): Promise<FilesResult<OperationDone>>;
    /** 只改清单：把未列入的项加入清单。 */
    include(address: string, options?: {readonly before?: string}): Promise<FilesResult<OperationDone>>;
    /** 只改清单：移除一个条目，不动磁盘。 */
    drop(address: string): Promise<FilesResult<OperationDone>>;
    /** 批量移动：源与目标是完整地址，必须同一方案；目标已存在为该项冲突，不覆盖、不合并。立即返回句柄。 */
    move(items: ReadonlyArray<BatchTransfer>): BatchHandle;
    /** 批量复制，规则同移动；源不变。 */
    copy(items: ReadonlyArray<BatchTransfer>): BatchHandle;
    /** 批量删除。 */
    delete(items: ReadonlyArray<{readonly address: string; readonly expected?: string}>): BatchHandle;
    /**
     * 订阅一个单位的变更（本地方案是整个根，挂载方案是一个挂载点，见 `watchUnitOf`）：同一窗口同一单位共用一条远程订阅。事件路径
     * 都相对方案根。返回释放函数（幂等），释放后不再有回调。
     */
    watch(unit: WatchUnit, listener: (message: WatchMessage) => void): () => void;
    /** 按地址读取字节的 URL（docs/specs/workspace/files.md 的“按地址读取字节”），本页面同源；没有绑定项目时 `project://` 为 null。 */
    rawUrl(address: string): string | null;
    /**
     * 往作品里写一张图片（docs/specs/workspace/files.md 的“写入图片”）：`project://` 地址、`PUT` 原始字节，只新建不覆盖；
     * `exists` 缺省 `fail`（已存在为 `conflict`），`rename` 时取第一个空着的 `名字 N`。没有绑定项目或地址不是 `project://` 时
     * 不发出请求、结果是 `unavailable`。
     */
    upload(address: string, body: Blob | Uint8Array, options?: {readonly exists?: UploadExists; readonly signal?: AbortSignal}): Promise<UploadResult>;
}

/** `FilesService.find` 的结果：`truncated` 表示目录太大只看了一部分，或命中的比 `limit` 多。 */
export interface FoundFiles {
    readonly items: ReadonlyArray<{readonly address: string; readonly name: string; readonly title?: string}>;
    readonly truncated: boolean;
}

/** 上传主题场景素材：`PUT` 原始字节，成功回 `{address}`，失败回 `{code, detail}`（docs/specs/theme/editor.md 的“写场景素材”）。 */
export const THEME_ASSET_UPLOAD_URL = "/api/nbook.files/theme-assets";
/** 设置页发请求前也比一次：太大的文件到不了路由，HTTP 层直接断开，页面拿不到原因。 */
export const THEME_ASSET_MAX_BYTES = 20 * 1024 * 1024;
/** 上传主题图标（SVG）：规则同上，只收通过严格检查的 SVG（docs/specs/theme/editor.md 的“写图标素材”）。 */
export const THEME_ICON_UPLOAD_URL = "/api/nbook.files/theme-icons";
/** 图标 SVG 的体积上限；浏览器发请求前也比一次。 */
export const THEME_ICON_MAX_BYTES = 16 * 1024;
/** 主题场景素材所在的目录，文件名是内容摘要。 */
export const THEME_ASSET_DIRECTORY_ADDRESS = "user://theme-assets";
/** 目录里素材的文件名：内容的 SHA-256 加按字节判定的扩展名（位图与 SVG）。清理只认这个名字。 */
export const THEME_ASSET_FILE_NAME = /^[0-9a-f]{64}\.(?:png|jpg|webp|svg)$/u;

/**
 * 清理没人引用的主题素材：`POST` JSON `{keep, names?}`（docs/specs/theme/editor.md 的“清理未使用素材”）。没有 `names` 是统计，回
 * `{removable}`；有 `names` 是真删，只删 `names` 里的，回 `{removed, skipped}`。
 */
export const THEME_ASSET_SWEEP_URL = "/api/nbook.files/theme-assets/sweep";
/** `keep` 与 `names` 各自至多这么多项。`user-themes` 记录至多 512 KiB、一个素材名至少约 70 字节，唯一引用至多约 7500 个，装得下。 */
export const THEME_ASSET_SWEEP_MAX_NAMES = 8192;
/** 清理请求体的上限：超过 `keep` 与 `names` 都装满的体积。 */
export const THEME_ASSET_SWEEP_MAX_BYTES = 1024 * 1024;

export interface ThemeAssetSweepRequest {
    /** 仍被引用的素材文件名。 */
    readonly keep: ReadonlyArray<string>;
    /** 要删的素材文件名（用户确认过的那份统计）；不给就只统计。 */
    readonly names?: ReadonlyArray<string>;
}
export interface ThemeAssetSweepStats {
    readonly removable: ReadonlyArray<{readonly name: string; readonly bytes: number}>;
    /** 候选超过一次统计的上限（`THEME_ASSET_SWEEP_MAX_NAMES`）：只列了前面一批，清理掉之后再统计看后面的。 */
    readonly truncated?: true;
}
export type ThemeAssetSweepSkipReason = "recent" | "kept" | "not-file" | "failed";
export interface ThemeAssetSweepResult {
    readonly removed: ReadonlyArray<string>;
    readonly skipped: ReadonlyArray<{readonly name: string; readonly reason: ThemeAssetSweepSkipReason; readonly code?: string}>;
}

/** 字节路由的 URL：`project://` 带窗口绑定的作品与代次；地址不合法或没有绑定项目时为 null。 */
export function rawUrlOf(address: string, project: {readonly id: string; readonly generation: number} | null): string | null {
    const parsed = parseFileAddress(address);
    if (!parsed.ok) return null;
    const target = parsed.address;
    switch (target.kind) {
        case "mounted":
            // 挂载方案的根是虚拟目录，没有字节。
            return target.mount === "" ? null : schemeRawUrlOf(target.scheme, target.path);
        case "local": {
            const path = target.resource.path.split("/").map((segment) => encodeURIComponent(segment)).join("/");
            if (target.resource.scheme === "user") return `/api/nbook.files/raw/user/${path}`;
            return project === null ? null : `/api/nbook.files/raw/project/${encodeURIComponent(project.id)}/${String(project.generation)}/${path}`;
        }
    }
}

/** 上传的 URL：与读取同一个地址，只有 `project://`；地址不合法、不是 `project://` 或没有绑定项目时为 null。 */
export function uploadUrlOf(address: string, project: {readonly id: string; readonly generation: number} | null, exists: UploadExists = "fail"): string | null {
    const parsed = parseResource(address);
    if (!parsed.ok || parsed.resource.scheme !== "project") return null;
    const url = rawUrlOf(address, project);
    return url === null ? null : `${url}${exists === "rename" ? "?exists=rename" : ""}`;
}

/** 浏览器里的插件依赖它取得按调用方的文件客户端。 */
export const filesKey: ServiceKey<FilesService> = defineServiceKey<FilesService>("nbook.files/files");

/**
 * 挂载方案的根在界面上的名字（资源管理器的根、编辑器的面包屑与标签提示共用这一份，docs/specs/workbench/files-explorer.md）；
 * 没登记的方案显示方案名。本地方案的根名各处另有（作品名、“用户资产”）。表的键同时是“内置的挂载方案”（`isBuiltinMountedScheme`）：
 * 加一个名字也就让 Markdown 把它的地址当文件。
 */
const SCHEME_TITLES: Readonly<Record<string, {readonly "zh-CN": string; readonly "en-US": string}>> = {
    sessions: {"zh-CN": "会话", "en-US": "Sessions"},
    profiles: {"zh-CN": "Profile 笔记", "en-US": "Profile notes"},
    temps: {"zh-CN": "临时文件", "en-US": "Temporary files"},
    bots: {"zh-CN": "Bot", "en-US": "Bots"},
    skills: {"zh-CN": "Skill", "en-US": "Skills"},
    stickers: {"zh-CN": "表情", "en-US": "Stickers"},
    docs: {"zh-CN": "文档", "en-US": "Docs"},
};

export function schemeTitle(scheme: string): {readonly "zh-CN": string; readonly "en-US": string} | string {
    return Object.hasOwn(SCHEME_TITLES, scheme) ? (SCHEME_TITLES[scheme] as {readonly "zh-CN": string; readonly "en-US": string}) : scheme;
}

/**
 * 内置插件注册的挂载方案。只给拿不到方案表、又要同步判断的地方用（Markdown 的目标分类）：第三方插件注册的方案在那里归“其它”，
 * 这是已知限制；能异步取方案表的地方（资源管理器、编辑器打开）以 `schemes()` 为准。
 */
export function isBuiltinMountedScheme(scheme: string): boolean {
    return Object.hasOwn(SCHEME_TITLES, scheme);
}
