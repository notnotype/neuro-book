/**
 * `nbook.plugins` 的远程服务合同（docs/specs/runtime/plugin-install.md）：列出插件，安装、启用、禁用与卸载第三方插件。
 *
 * 服务端拥有安装目录与登记表，窗口只经这份合同操作。所有操作都在下一次启动生效：插件集合在进程生命期内不变
 * （运行中即时生效归 docs/specs/runtime/plugin-hot-plug.md，尚未实现）；`restart` 让服务端立即重启，换上新的集合。业务失败码照 Spec 的失败码表，窗口按码显示
 * 文字；`detail` 是补充说明，文件系统错误只带错误码（例如 `EACCES`），完整错误记在服务端诊断里。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {textRef} from "@notnotype/nb-ui/text";
import type {TextRef} from "@notnotype/nb-ui/text";
import {Type} from "typebox";

import {OriginSchema} from "nbook/plugin-platform/shared/origin";
import {FailureDetail, installFailureDetails, InstallPreviewSchema, manageFailureDetails, PluginListItemSchema, PluginListSchema, sourceFailureDetails} from "nbook/plugin-platform/shared/types";
import {RunningWorkReportSchema} from "nbook/shared/running-work";

import {builtinPluginTextKey} from "./builtin-names";

export type {BlockedPlugin, InstallPreview, NotLoaded, PendingChange, PluginFailureCode, PluginList, PluginListEntry, PluginListItem, PluginProblem, RestartAvailability, SourceFailureCode, UpdateInfoWire} from "nbook/plugin-platform/shared/types";
export type {Origin} from "nbook/plugin-platform/shared/origin";

const IdInput = Type.Object({id: Type.String({minLength: 1})}, {additionalProperties: false});
/**
 * 安装的源（plugin-install 输出 11）：服务端可读的文件夹路径 `path`，或页面上传的文件夹 `upload`（`POST /api/nbook.plugins/uploads`
 * 交回的上传 id），二者给一个；两个都给或都不给，服务端以 `path-rejected` 拒绝。远程合同的输入必须是对象 schema，所以不写联合。
 */
const SourceInput = Type.Object({path: Type.Optional(Type.String({minLength: 1})), upload: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
/** `stage` 的输入：用户在安装输入框或命令行里写的那串来源写法（plugin-sources 输入里的“来源写法”）。 */
const StageInput = Type.Object({source: Type.String({minLength: 1, maxLength: 2048})}, {additionalProperties: false});
/**
 * `stage` 的结果（plugin-sources 输出 10）：非本地来源取得后在暂存区里，交回 `upload`，之后用 `inspect({upload})`、
 * `install({upload})`；本地来源（文件夹或插件包路径）不暂存，交回服务端认得的 `path`，之后用 `inspect({path})`、
 * `install({path})`。二者恰有一个。`origin` 是服务端得出的来源，只用来展示，安装时记下的来源以服务端暂存项为准。
 * `hint` 是解析时值得告诉用户的一句话（例如本机路径盖住了 `o/r` 的写法）。
 */
const StageOutput = Type.Object({
    upload: Type.Optional(Type.String({minLength: 1})),
    path: Type.Optional(Type.String({minLength: 1})),
    origin: OriginSchema,
    hint: Type.Optional(Type.String()),
}, {additionalProperties: false});
/**
 * `checkUpdates` 的结果（plugin-sources 输出 17）：`checkedAt` 是上次检查结束的时刻（毫秒），一次也没查成过为 null；`throttled`
 * 为真表示距上次手动检查不满一分钟，没有联网，各插件的结果以 `list` 为准。检查本身的失败记在各插件的结果里，不是这里的错误。
 */
const CheckUpdatesOutput = Type.Object({checkedAt: Type.Union([Type.Number(), Type.Null()]), throttled: Type.Boolean()}, {additionalProperties: false});
/**
 * `stageUpdate` 的结果（plugin-sources 输出 18）：重新求过最新兼容版本，没有比已装版本新的是 `upToDate: true`；否则已暂存，
 * 交回 `upload` 与 `origin`，之后用 `inspect({upload})` 取预览（只会是升级）、`install({upload})` 安装。
 */
const StageUpdateOutput = Type.Object({
    upToDate: Type.Boolean(),
    upload: Type.Optional(Type.String({minLength: 1})),
    origin: Type.Optional(OriginSchema),
}, {additionalProperties: false});
const SetPinnedInput = Type.Object({id: Type.String({minLength: 1}), pinned: Type.Boolean()}, {additionalProperties: false});
const stageUpdateFailureDetails = {...sourceFailureDetails, "not-installed": FailureDetail, "registry-failed": FailureDetail} as const;
const RestartInput = Type.Object({force: Type.Boolean()}, {additionalProperties: false});
/**
 * 立即重启的失败（plugin-install 的“失败与恢复”）：`restart-unavailable` 没有托管宿主或在安全模式（`list` 的 `restart.reason` 已说明，
 * 页面不会在这时给按钮，这里是防着页面的状态过期）；`work-running` 有在跑的工作且没有 `force`，详情带工作清单，与
 * `GET /api/runtime/work` 同一份汇总。
 */
const restartFailureDetails = {
    "restart-unavailable": FailureDetail,
    "work-running": Type.Object({work: RunningWorkReportSchema}, {additionalProperties: false}),
} as const;
const One = Type.Object({plugin: PluginListItemSchema}, {additionalProperties: false});
/**
 * 待通知的封禁（plugin-marketplace 输出 12）：某个已安装插件的某个版本被某个市场（本地名字）封禁，窗口据此发工作台通知。`notices`
 * 只交还没通知过的；窗口显示之后用同一组 `id`、`version`、`market` 调 `ackNotice`。
 */
const BanNoticeItem = Type.Object({
    id: Type.String({minLength: 1}),
    version: Type.String({minLength: 1}),
    market: Type.String({minLength: 1}),
    reason: Type.String(),
    at: Type.String(),
}, {additionalProperties: false});
const NoticesOutput = Type.Object({items: Type.Array(BanNoticeItem)}, {additionalProperties: false});
const AckNoticeInput = Type.Object({id: Type.String({minLength: 1}), version: Type.String({minLength: 1}), market: Type.String({minLength: 1})}, {additionalProperties: false});

/** 设置分区 id：内置插件以 `nbook.` 开头，点分小写段。插件页与封禁通知（要打开这一页）共用。 */
export const PLUGINS_SECTION = "nbook.plugins.installed";

export const pluginsRegistryContract = defineRemoteService({
    id: "nbook.plugins/registry",
    version: 9,
    provider: "server",
    callers: ["browser"],
    methods: {
        list: {input: Type.Object({}, {additionalProperties: false}), output: PluginListSchema, effect: "read", errors: {"registry-failed": FailureDetail}},
        inspect: {input: SourceInput, output: InstallPreviewSchema, effect: "read", errors: installFailureDetails},
        install: {input: SourceInput, output: One, effect: "write", errors: installFailureDetails},
        stage: {input: StageInput, output: StageOutput, effect: "write", errors: sourceFailureDetails},
        checkUpdates: {input: Type.Object({}, {additionalProperties: false}), output: CheckUpdatesOutput, effect: "write", errors: {"registry-failed": FailureDetail}},
        stageUpdate: {input: IdInput, output: StageUpdateOutput, effect: "write", errors: stageUpdateFailureDetails},
        setPinned: {input: SetPinnedInput, output: One, effect: "write", errors: manageFailureDetails},
        enable: {input: IdInput, output: One, effect: "write", errors: manageFailureDetails},
        disable: {input: IdInput, output: One, effect: "write", errors: manageFailureDetails},
        uninstall: {input: IdInput, output: One, effect: "write", errors: manageFailureDetails},
        restart: {input: RestartInput, output: Type.Object({}, {additionalProperties: false}), effect: "write", errors: restartFailureDetails},
        notices: {input: Type.Object({}, {additionalProperties: false}), output: NoticesOutput, effect: "read"},
        ackNotice: {input: AckNoticeInput, output: Type.Object({}, {additionalProperties: false}), effect: "write", errors: {"notices-failed": FailureDetail}},
    },
    events: {
        /** 刷新发现了新的封禁、窗口开着时推来：载荷是此刻还没通知过的全部项（同 `notices`）。 */
        noticesChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: NoticesOutput},
    },
});

/** 插件页用到的合同方法（浏览器入口经 `context.remote.use` 取得的客户端满足它）。 */
export type PluginsRegistry = Pick<RemoteClient<typeof pluginsRegistryContract>, "list" | "inspect" | "install" | "stage" | "checkUpdates" | "stageUpdate" | "setPinned" | "enable" | "disable" | "uninstall" | "restart">;

/**
 * 内置插件的显示名的文字引用（别的插件按提供者分组时用）；不是内置插件时交回 null，第三方的显示名在 `list` 的结果里。目录在窗口挂载界面前
 * 已经登记，不用激活本插件。
 */
export function builtinPluginNameRef(id: string): TextRef | null {
    const key = builtinPluginTextKey(id, "name");
    return key === null ? null : textRef(key, undefined, "nbook.plugins");
}
