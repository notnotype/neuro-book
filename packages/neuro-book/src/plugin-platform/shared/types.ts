/**
 * 插件管理交给界面的数据与失败码（docs/specs/runtime/plugin-install.md）：列表、待生效变化、没有登记的原因、安装预览。
 * 应用的插件管理界面用它们定义自己的远程合同，通用的安装与启动代码直接产出它们。
 */

import {ContributionSummarySchema} from "@notnotype/nb-plugin-format/package";
import {Type} from "typebox";
import type {Static} from "typebox";

import {OriginSchema} from "./origin";

/** 待生效变化：已写入登记表、下一次启动才生效（plugin-install 输出 9）。 */
export const PendingChangeSchema = Type.Union([
    Type.Object({kind: Type.Literal("install")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("uninstall")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("enable")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("disable")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("upgrade"), version: Type.String({minLength: 1})}, {additionalProperties: false}),
]);

export type PendingChange = Static<typeof PendingChangeSchema>;

/**
 * 一条命中这个插件的封禁（plugin-marketplace 输出 9）：哪个市场（本地名字）封的、写的原因。
 */
export const BanSchema = Type.Object({
    market: Type.String({minLength: 1}),
    reason: Type.String(),
}, {additionalProperties: false});

export type Ban = Static<typeof BanSchema>;

/**
 * 本次启动没有登记的原因（plugin-install 输出 1、6、7）：清单无效、入口文件缺失、安装目录读不了、不兼容、安全模式、被市场封禁
 * （plugin-marketplace 输出 10；`bans` 列出命中的全部封禁）。
 */
export const NotLoadedSchema = Type.Object({
    code: Type.Union([Type.Literal("manifest-invalid"), Type.Literal("entry-missing"), Type.Literal("unreadable"), Type.Literal("incompatible-engine"), Type.Literal("safe-mode"), Type.Literal("banned")]),
    detail: Type.String(),
    bans: Type.Optional(Type.Array(BanSchema)),
}, {additionalProperties: false});

export type NotLoaded = Static<typeof NotLoadedSchema>;

export const PluginListItemSchema = Type.Object({
    id: Type.String({minLength: 1}),
    /** 当前版本；内置插件是产品版本。 */
    version: Type.String({minLength: 1}),
    source: Type.Union([Type.Literal("builtin"), Type.Literal("third-party")]),
    /** 用户状态；内置插件恒为 `enabled`。 */
    state: Type.Union([Type.Literal("enabled"), Type.Literal("disabled"), Type.Literal("uninstalling")]),
    pending: Type.Array(PendingChangeSchema),
    /** 本次启动没有登记的原因；登记了为 null。 */
    notLoaded: Type.Union([NotLoadedSchema, Type.Null()]),
    /**
     * 第三方插件的来源记录（目标版本的）与是否固定（plugin-sources 输出 12、边界与兼容）；内置插件没有这两项。检查结果 `update`
     * 只在 `list` 的条目上有（`PluginListEntrySchema`）。
     */
    origin: Type.Optional(OriginSchema),
    pinned: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export type PluginListItem = Static<typeof PluginListItemSchema>;

/**
 * 一个插件此刻在某个运行实例里的问题（plugin-install 的插件页）：入口激活失败、入口受阻、贡献被拒、消息目录没有取到。纯
 * JSON，按码给，界面按语言翻译固定的部分；`message` 是激活时抛出的错误消息，插件自己的文字（信任所有插件，不脱敏）。
 */
export const PluginProblemSchema = Type.Union([
    Type.Object({
        kind: Type.Literal("entry-failed"),
        plugin: Type.String({minLength: 1}),
        entry: Type.String({minLength: 1}),
        location: Type.String({minLength: 1}),
        /** 内核的激活阶段与原因，例如 `activate`、`activation-threw`。 */
        stage: Type.String({minLength: 1}),
        reason: Type.String({minLength: 1}),
        message: Type.Union([Type.String(), Type.Null()]),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("entry-blocked"),
        plugin: Type.String({minLength: 1}),
        entry: Type.String({minLength: 1}),
        location: Type.String({minLength: 1}),
        reason: Type.Union([Type.Literal("missing-service"), Type.Literal("location-mismatch"), Type.Literal("provider-blocked"), Type.Literal("provider-failed"), Type.Literal("dependency-cycle"), Type.Literal("version-mismatch")]),
        /** 受阻牵涉的服务键或插件。 */
        key: Type.String(),
    }, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("contribution-rejected"),
        plugin: Type.String({minLength: 1}),
        /** 顶层声明为 null。 */
        entry: Type.Union([Type.String({minLength: 1}), Type.Null()]),
        location: Type.String({minLength: 1}),
        capability: Type.String({minLength: 1}),
        id: Type.String({minLength: 1}),
        reason: Type.Union([Type.Literal("invalid-declaration"), Type.Literal("implementation-required"), Type.Literal("implementation-not-accepted"), Type.Literal("duplicate-contribution")]),
        detail: Type.Union([Type.String(), Type.Null()]),
    }, {additionalProperties: false}),
    /**
     * 窗口没有取到某种语言的目录（docs/specs/runtime/browser-host.md 的非致命目录问题）：只由窗口产生，插件照常登记，文字按
     * 回退链显示。`not-found` 端点 404（文件没了或摘要不是当前的）；`invalid` 取到了但不合目录规则；`fetch-failed` 连不上或
     * 端点出错。
     */
    Type.Object({
        kind: Type.Literal("catalog-unavailable"),
        plugin: Type.String({minLength: 1}),
        location: Type.String({minLength: 1}),
        locale: Type.String({minLength: 1}),
        reason: Type.Union([Type.Literal("not-found"), Type.Literal("invalid"), Type.Literal("fetch-failed")]),
        detail: Type.Union([Type.String(), Type.Null()]),
    }, {additionalProperties: false}),
]);

export type PluginProblem = Static<typeof PluginProblemSchema>;

/**
 * 列表里的一项：插件管理的条目加上给人看的名字、说明与此刻的问题。只有 `list` 返回它；安装、启停、卸载的结果下一次启动才
 * 生效，它们返回不带运行状态的 `PluginListItem`。
 */
/** 一个插件的检查结果：最新兼容版本、比已装版本新的最新不兼容版本、检查时刻（毫秒）与失败（码与说明）。 */
export const UpdateInfoSchema = Type.Object({
    latest: Type.Union([Type.String({minLength: 1}), Type.Null()]),
    newestIncompatible: Type.Union([Type.String({minLength: 1}), Type.Null()]),
    checkedAt: Type.Number(),
    error: Type.Union([Type.Object({code: Type.String(), detail: Type.String()}, {additionalProperties: false}), Type.Null()]),
}, {additionalProperties: false});

export type UpdateInfoWire = Static<typeof UpdateInfoSchema>;

export const PluginListEntrySchema = Type.Object({
    ...PluginListItemSchema.properties,
    /** 清单的显示名与说明；内置插件没有清单，为 null。 */
    displayName: Type.Union([Type.String(), Type.Null()]),
    description: Type.Union([Type.String(), Type.Null()]),
    /**
     * 第三方插件行上那个版本的清单里的发布者段、代码仓库地址与贡献摘要，取法与 `InstallPreview` 相同（plugin-sources 输出 12 的
     * 插件页详情用）；清单读不了时没有这三项，内置插件也没有。
     */
    publisher: Type.Optional(Type.String({minLength: 1})),
    repository: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    contributes: Type.Optional(ContributionSummarySchema),
    /** 服务端实例里的问题（浏览器一侧的由窗口自己查）；按入口、贡献点与 id 排好。 */
    problems: Type.Array(PluginProblemSchema),
    /**
     * 第三方插件的检查更新结果（plugin-sources 输出 16）：没有检查（本地来源、已固定、卸载中）、还没查过或目标版本与来源已变而
     * 结果作废时为 null。内置插件没有这一项。
     */
    update: Type.Optional(Type.Union([UpdateInfoSchema, Type.Null()])),
    /**
     * 目标版本（下次启动要加载的）现在被哪些市场封禁（plugin-marketplace 输出 9、13）；只在被封禁时出现。与 `notLoaded` 的
     * `banned` 不同：封禁是刷新时发现的，运行中的插件在重启之前不会有 `notLoaded`，这里先有。
     */
    banned: Type.Optional(Type.Array(BanSchema)),
}, {additionalProperties: false});

export type PluginListEntry = Static<typeof PluginListEntrySchema>;

/**
 * 服务端能不能立即重启（plugin-install 输出 9）：`available` 为假时 `reason` 说明原因，`not-supervised` 没有托管它的宿主，
 * `safe-mode` 重启沿用安全模式、待生效的变化仍不生效。
 */
export const RestartAvailabilitySchema = Type.Object({
    available: Type.Boolean(),
    reason: Type.Optional(Type.Union([Type.Literal("not-supervised"), Type.Literal("safe-mode")])),
}, {additionalProperties: false});

export type RestartAvailability = Static<typeof RestartAvailabilitySchema>;

export const PluginListSchema = Type.Object({
    /** 本次启动是否为安全模式（plugin-install 输出 7）。 */
    safeMode: Type.Boolean(),
    /** 立即重启可不可用；插件管理（`inventory`）不知道，由插件的服务端入口按宿主能力补上。 */
    restart: RestartAvailabilitySchema,
    /** 上次检查更新结束的时刻（毫秒）；没查过为 null。插件管理（`inventory`）不知道，由插件的服务端入口补上。 */
    checkedAt: Type.Union([Type.Number(), Type.Null()]),
    /** 内置插件在前、第三方插件在后，各自按 id 排序；界面照这个顺序画。 */
    plugins: Type.Array(PluginListEntrySchema),
}, {additionalProperties: false});

export type PluginList = Static<typeof PluginListSchema>;

/** 插件管理（`inventory.list`）交回的列表：不含 `restart` 与 `checkedAt`，那是宿主的事。 */
export type InventoryList = Omit<PluginList, "restart" | "checkedAt">;

/**
 * 换版本之后、重启时会受阻的插件入口（plugin-install.md 输出 8.1）：版本不在别的插件 `pluginVersions` 的范围里，或经必需依赖
 * 传递受阻。只是说明，安装照常可以确认。
 */
export const BlockedPluginSchema = Type.Object({
    plugin: Type.String({minLength: 1}),
    entries: Type.Array(Type.String({minLength: 1})),
    /**
     * `version-mismatch` 版本不在范围里；`missing-service` 新版本不再在这个位置提供它要的服务；`dependency-cycle` 依赖成环；
     * `provider-blocked` 经别的插件传递受阻。
     */
    reason: Type.Union([Type.Literal("version-mismatch"), Type.Literal("missing-service"), Type.Literal("dependency-cycle"), Type.Literal("provider-blocked")]),
    /** `version-mismatch`：这个插件要求的版本范围。 */
    range: Type.Optional(Type.String({minLength: 1})),
    /** `missing-service`：不再提供的服务 id。 */
    service: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});

export type BlockedPlugin = Static<typeof BlockedPluginSchema>;

const Count = Type.Integer({minimum: 0});

/**
 * 安装前的预览（plugin-install 输出 8.1）：确认界面据此区分首次安装、升级与降级，降级时提示数据可能已被新版本迁移。
 * `installed` 是已安装的当前版本，没有安装为 null。
 */
export const InstallPreviewSchema = Type.Object({
    id: Type.String({minLength: 1}),
    version: Type.String({minLength: 1}),
    installed: Type.Union([Type.String({minLength: 1}), Type.Null()]),
    /**
     * `same-content`：版本相同、来源不同，但暂存内容与已装目录的内容相同；安装只改登记表里的来源与固定，不复制文件
     * （plugin-sources 输出 13）。内容不同的同版本仍是 `already-installed` 失败。
     */
    relation: Type.Union([Type.Literal("install"), Type.Literal("upgrade"), Type.Literal("downgrade"), Type.Literal("same-content")]),
    blocked: Type.Array(BlockedPluginSchema),
    /** 清单读不了、没参与预览的已安装插件。 */
    unchecked: Type.Array(Type.String({minLength: 1})),
    /** 清单的发布者段（id 里点之前的部分）。 */
    publisher: Type.String({minLength: 1}),
    displayName: Type.Union([Type.String(), Type.Null()]),
    /** 清单里的代码仓库地址；没写为 null。 */
    repository: Type.Union([Type.String(), Type.Null()]),
    /** 这个版本带了什么（plugin-sources 的“贡献摘要”）。 */
    contributes: ContributionSummarySchema,
    /** 这次安装的来源，由服务端得出。 */
    origin: OriginSchema,
    /** 已装的目标版本（`pendingVersion ?? version`）的来源；首次安装为 null。 */
    originFrom: Type.Union([OriginSchema, Type.Null()]),
    /** 被替换的已装目录现在的指纹与安装时登记的不符（plugin-sources 输出 14）；登记的指纹是 null、没有已装版本时为 false。 */
    modified: Type.Boolean(),
    /** 已装版本写了代码仓库地址，这个版本的地址与它不同（含去掉了地址）。 */
    repositoryChanged: Type.Boolean(),
    /** 已装目标版本清单里的代码仓库地址，确认框写“原地址与新地址”用；没写、没有已装版本或已装清单读不了时为 null。可选：老服务端不带。 */
    previousRepository: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    /** 比已装版本新增的服务端代码（已装版本没有、这个版本有）与 Agent 工具个数；首次安装或已装清单读不了时为没有。 */
    addedContributions: Type.Object({serverCode: Type.Boolean(), agentTools: Count}),
    /**
     * 来源是市场时（plugin-marketplace 输出 7）：市场的 key 与显示名、是否官方；`marketPublisher` 是索引自称的发布者，只在与
     * 清单的发布者段（`publisher`）不同时给。由服务端按来源记录里的索引地址查出，不是安装源自己带的。
     */
    market: Type.Optional(Type.Object({
        key: Type.String({minLength: 1}),
        displayName: Type.Union([Type.String(), Type.Null()]),
        official: Type.Boolean(),
        marketPublisher: Type.Optional(Type.String({minLength: 1})),
    }, {additionalProperties: false})),
}, {additionalProperties: false});

export type InstallPreview = Static<typeof InstallPreviewSchema>;

export const FailureDetail = Type.Object({detail: Type.String()}, {additionalProperties: false});
/** 清单或消息目录无效时另带逐条问题（`entries.ui.main：……`、`locales/en-US.json：menu.open：……`）。 */
export const ManifestFailureDetail = Type.Object({detail: Type.String(), problems: Type.Array(Type.String())}, {additionalProperties: false});

/**
 * 业务失败码与详情（plugin-install 的“失败与恢复”），按方法分组：安装与预览、启停与卸载各自只会返回自己那一组，调用方的
 * 联合类型里没有不可能的分支。
 */
export const installFailureDetails = {
    "manifest-invalid": ManifestFailureDetail,
    "catalog-invalid": ManifestFailureDetail,
    "incompatible-engine": FailureDetail,
    "already-installed": FailureDetail,
    "uninstall-pending": FailureDetail,
    "path-rejected": FailureDetail,
    "entry-missing": FailureDetail,
    "copy-failed": FailureDetail,
    "registry-failed": FailureDetail,
    /** 插件包不合格：路径、上限、加密、损坏等（plugin-sources 输出 6）。 */
    "package-invalid": FailureDetail,
    /** 要装的版本被市场封禁（plugin-marketplace 输出 11）。 */
    "plugin-banned": FailureDetail,
} as const;

/** 限流：`retryAt` 是恢复时刻（ISO 8601），应答没说时为 null。 */
const RateLimitedDetail = Type.Object({detail: Type.String(), retryAt: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false});

/**
 * 按来源写法取得插件（`stage`）的失败（plugin-sources 的“失败与恢复”）。`git-*` 与 `source-not-built` 由切片 5 的 git 来源产生，
 * 码先在合同里定下，免得接上时再升合同版本。
 */
export const sourceFailureDetails = {
    "source-invalid": FailureDetail,
    "source-not-found": FailureDetail,
    "source-unreachable": FailureDetail,
    "rate-limited": RateLimitedDetail,
    "no-compatible-version": FailureDetail,
    "checksum-mismatch": FailureDetail,
    "package-invalid": FailureDetail,
    "git-unavailable": FailureDetail,
    "git-failed": FailureDetail,
    "source-not-built": FailureDetail,
    /** 市场（plugin-marketplace 的“失败与恢复”）：取不到索引、索引不合格、来源市场已被移除、几个第三方市场都有这个 id。 */
    "market-unreachable": FailureDetail,
    "index-invalid": FailureDetail,
    "index-signature-invalid": FailureDetail,
    "index-expired": FailureDetail,
    "market-missing": FailureDetail,
    "source-ambiguous": FailureDetail,
    "markets-file-failed": FailureDetail,
    /** 指定的版本被市场封禁（plugin-marketplace 输出 11）。 */
    "plugin-banned": FailureDetail,
    /** 暂存区的名额满了、写盘失败或服务端在停止（码同上传的路由）。 */
    "upload-busy": FailureDetail,
    "upload-failed": FailureDetail,
} as const;

export const manageFailureDetails = {
    "builtin-fixed": FailureDetail,
    "not-installed": FailureDetail,
    "uninstall-pending": FailureDetail,
    "registry-failed": FailureDetail,
} as const;

export type InstallFailureCode = keyof typeof installFailureDetails;
export type ManageFailureCode = keyof typeof manageFailureDetails;
export type SourceFailureCode = keyof typeof sourceFailureDetails;
export type PluginFailureCode = InstallFailureCode | ManageFailureCode;
