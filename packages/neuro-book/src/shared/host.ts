/**
 * 宿主提供给插件的本地能力（docs/adr/0026-plugin-definitions-as-constants.md）：插件要宿主的东西时，在入口的
 * `dependencies` 里声明这里的键，不经工厂参数。和项目有关的能力（`projectsKey`、`windowProjectKey`、
 * `currentProjectKey`）在 `projects.ts`。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {EntryRef, EntryState} from "@notnotype/nb-runtime/plugins";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {PluginProblem} from "nbook/plugin-platform/shared/types";
import type {AdoptServerResult, CloseReason, DesktopSettingValues, InstallFacts, ManualUpdateCheckResult, ServerOwnershipInfo, UpdateChoice, UpdateHint} from "nbook/shared/desktop-bridge";
import type {DisplayText} from "nbook/shared/localized-text";
import type {InstanceRunForm} from "nbook/shared/run-form";
import type {RunningWorkReport} from "nbook/shared/running-work";

/** 服务端的状态根。宿主拥有根的位置，根下的布局归各插件（例如 Storage 的 `storage/user.sqlite`）。 */
export interface StateRoot {
    /** 宿主已解析的绝对路径（不保证是 realpath）；首次启动时目录可能还不存在，用到的插件自己建。 */
    readonly path: string;
}

/** 服务端宿主提供；状态根不发给浏览器。 */
export const stateRootKey: ServiceKey<StateRoot> = defineServiceKey<StateRoot>("nbook/state-root");

/**
 * 服务端进程启动时的环境（`env:<变量名>` 只认它，docs/specs/models/service.md 输出 1）：任何导入 OMP 的模块求值之前拍下的
 * `process.env`，之后进程里再改的不算。只在服务端提供，不发给浏览器。
 */
export interface StartupEnvironment {
    readonly env: Readonly<Record<string, string | undefined>>;
}

export const startupEnvKey: ServiceKey<StartupEnvironment> = defineServiceKey<StartupEnvironment>("nbook/startup-env");

/**
 * 服务端进程所属用户的目录（docs/specs/runtime/projects.md 输出第 19 条）：`~` 按 `home` 展开；缺省作品目录建在
 * `documents`（解析不到系统文档目录时为 null，退到 `home`）下。只在服务端提供。
 */
export interface UserDirectories {
    readonly home: string;
    readonly documents: string | null;
}

export const userDirectoriesKey: ServiceKey<UserDirectories> = defineServiceKey<UserDirectories>("nbook/user-directories");

/**
 * 本窗口的整页导航（docs/specs/runtime/browser-host.md 启动序列第 5 步）。三者都只发出请求：页面已有的离开保护
 * （编辑器的 beforeunload）照常生效，用户取消时什么都不变。
 */
export interface WindowNavigation {
    /** 整页加载到 `href`（生产是 `location.assign`）。 */
    navigateDocument(href: string): void;
    /** 重新载入当前文档，地址不变（生产是 `location.reload`）。 */
    reloadDocument(): void;
    /** 在新标签页打开外部地址；浏览器拦截了弹出窗口时为 `blocked`。 */
    openExternal(href: string): "opened" | "blocked";
    /** 当前文档的地址（生产是 `location.href`）；一次性的地址参数（例如继续写作的 `open`、`at`）从这里读。 */
    currentUrl(): string;
    /** 不导航地替换地址栏（生产是 `history.replaceState`）：读过一次性参数后去掉它们。 */
    replaceUrl(href: string): void;
}

/** 浏览器宿主提供给本窗口的插件。 */
export const windowNavigationKey: ServiceKey<WindowNavigation> = defineServiceKey<WindowNavigation>("nbook/window-navigation");

/**
 * 宿主的时钟：插件的计时、合并与截止经它（例如配置文件变化后的合并重读）。三个宿主都提供系统时钟；测试场地换成
 * `ManualClock`，不用固定等待。
 */
export const clockKey: ServiceKey<RuntimeClock> = defineServiceKey<RuntimeClock>("nbook/clock");

/** 本窗口远程服务链路的在线状态。首连成功之前是 `offline`；服务端换进程、项目代次结束这类终态之后窗口整体失效。 */
export type WindowConnectionState = "online" | "offline";

export interface WindowConnection {
    state(): WindowConnectionState;
    /** 状态变化时调用；返回取消函数。监听抛错只记诊断，不影响其它监听与链路。 */
    onChange(listener: (state: WindowConnectionState) => void): () => void;
}

/** 浏览器宿主提供给本窗口的插件；建立失败的远程订阅不会被内核重建，插件据此在回到在线时重新订阅。 */
export const windowConnectionKey: ServiceKey<WindowConnection> = defineServiceKey<WindowConnection>("nbook/window-connection");

/** `WindowPlugins.retry` 的结果：恢复并重新激活了，或为什么没有。 */
export type WindowPluginRetry =
    | {readonly status: "activated"}
    | {readonly status: "not-failed"}
    | {readonly status: "failed"; readonly reason: string};

/**
 * 本窗口的插件入口状态（docs/specs/workbench/views.md 输出 8）：工作台据此原位显示视图所属入口的受阻、失败与停止，并对
 * 激活失败的入口提供“重试”。插件管理实现后这些职责并入它的服务。
 */
export interface WindowPlugins {
    /** 入口当前状态；未登记、或运行实例还没建立时为 null。 */
    entryState(ref: EntryRef): EntryState | null;
    /** 入口状态可能变了（激活开始、失败、停止、恢复）时调用；返回取消函数。监听抛错只记诊断。 */
    onChange(listener: () => void): () => void;
    /** 只对激活失败的入口：恢复后重新激活。 */
    retry(ref: EntryRef): Promise<WindowPluginRetry>;
    /** 入口声明的激活事件；未登记、或运行实例还没建立时为 null。按需激活前用它判断某个入口会不会被这个事件激活。 */
    activationEvents(ref: EntryRef): ReadonlyArray<string> | null;
    /** 本窗口此刻的插件问题（入口激活失败、受阻、被拒的贡献、没取到的消息目录），插件页用；运行实例还没建立时只有目录问题。 */
    problems(): ReadonlyArray<PluginProblem>;
}

/** 一份没保存的正文：文件地址与正文。 */
export interface RescuedText {
    readonly path: string;
    readonly text: string;
    /**
     * 这份正文与用户看到的不完全一样时的说明（例如有一块只留下了文字）；没有为 undefined。文字值：终态页经窗口的翻译端口
     * 翻译，插件的目录在终态时仍登记着。
     */
    readonly note?: DisplayText;
}

/**
 * 终态时的抢救（docs/specs/runtime/browser-host.md 的“失败呈现”）：插件登记提供者，宿主转入服务端已重启、项目已关闭或
 * 版本不一致的终态时，在停止插件之前同步调用它们，把未保存的正文列在终态页上。提供者必须同步返回，不能依赖远程调用。
 */
export interface WindowRescue {
    register(provider: () => ReadonlyArray<RescuedText>): () => void;
}

export const windowRescueKey: ServiceKey<WindowRescue> = defineServiceKey<WindowRescue>("nbook/window-rescue");

/**
 * 关闭前询问的参与方（docs/specs/runtime/browser-host.md 输出 9）：桌面壳关窗之前，宿主按登记顺序逐个调用。`allow` 只是同意，
 * 这时还不能丢弃任何东西；`signal` 在这次询问结束时 abort，参与方收起自己的对话框、不再发起新的保存，之后交回的结果不被采用。
 */
export type CloseParticipant = (request: {readonly reason: CloseReason; readonly signal: AbortSignal}) => Promise<"allow" | "deny">;

/** 浏览器宿主提供给本窗口的插件；没有桌面壳时登记照常可用，只是不会被调用。 */
export interface WindowClose {
    participate(participant: CloseParticipant): () => void;
    /**
     * 参与方都已同意这次关闭、窗口正在关（“正在关闭”层还盖着，页面不接受输入）。页面在这期间卸载不必再请求浏览器的离开确认：
     * 同一件事已经问过。询问以不关结束或被壳结束时回到 false。没有桌面壳时总是 false。
     */
    agreed(): boolean;
}

export const windowCloseKey: ServiceKey<WindowClose> = defineServiceKey<WindowClose>("nbook/window-close");

/** 一项在跑的工作：停止服务端会中断它。文字值，页面按窗口的语言显示。 */
export interface RunningWorkItem {
    readonly text: DisplayText;
}

/**
 * 在跑的工作（docs/specs/runtime/server-host.md）：服务端与项目两个位置的宿主能力。插件的入口登记报告方，`reporter()` 同步交回此刻
 * 在跑、停止服务端会中断的工作，没有时交空列表；入口停止时它的登记随之撤下。
 */
export interface RunningWork {
    register(reporter: () => ReadonlyArray<RunningWorkItem>): () => void;
}

export const runningWorkKey: ServiceKey<RunningWork> = defineServiceKey<RunningWork>("nbook/running-work");

/**
 * 停止的通知（docs/specs/runtime/server-host.md）：只在服务端。服务端封闭接纳的同一个同步段里，每个监听者调一次；停止已经开始之后才
 * 登记的当场调用。给会长时间占着在途请求的插件提前收尾用（入口自己的停止排在请求排空之后，那时已经晚了）。
 */
export interface ServerStopping {
    onStopping(listener: () => void): () => void;
}

export const serverStoppingKey: ServiceKey<ServerStopping> = defineServiceKey<ServerStopping>("nbook/server-stopping");

/** 服务端对外的地址，给要连回本应用的子进程用（docs/specs/agent/external-sessions.md 输出 10）。 */
export interface ServerAddress {
    /** 形如 `http://127.0.0.1:3000`；还没开始监听时为 null。 */
    origin(): string | null;
}

/** 服务端宿主提供；开发与测试宿主可以不提供。 */
export const serverAddressKey: ServiceKey<ServerAddress> = defineServiceKey<ServerAddress>("nbook/server-address");

/** 插件的静态文件（docs/specs/theme/skins.md）：内置的随前端构建，第三方的经插件文件端点；不认识的插件或路径为 null。 */
export interface WindowPluginFiles {
    fileUrl(plugin: string, path: string): string | null;
}

export const windowPluginFilesKey: ServiceKey<WindowPluginFiles> = defineServiceKey<WindowPluginFiles>("nbook/window-plugin-files");

/** 浏览器宿主提供给本窗口的插件。 */
export const windowPluginsKey: ServiceKey<WindowPlugins> = defineServiceKey<WindowPlugins>("nbook/window-plugins");

/**
 * 壳交来的一条升级结果（docs/specs/runtime/desktop-update.md 输出 9 与“换上失败”）：“已更新”或“更新没有完成”。`id` 是壳给这条提示的
 * 编号（壳这一次运行里的计数，同一条提示转到别的窗口时不变，下一次运行又从 1 起）；`outcomeId` 是这条结果本身的身份，跨运行不变：
 * 上一次运行没显示出来的结果下一次启动重交时提示编号可能不同、它相同，同一版本两次独立的结果它不同（`shared/desktop-bridge.ts` 的
 * `UpdateOutcomeIdSchema`）。`version` 是提示里的版本。
 */
export interface UpdateOutcome {
    readonly id: number;
    readonly outcomeId: string;
    readonly kind: "updated" | "update-failed";
    readonly version: string;
}

/** 桌面壳当前交来的活跃更新提示（可供“关于”页同步展示状态与触发下载）。 */
export interface DesktopActiveUpdateHint {
    readonly id: number;
    readonly hint: UpdateHint;
    readonly tray: boolean;
}

/**
 * 桌面壳（docs/specs/runtime/browser-host.md 输出 11）：窗口在不在桌面壳里，插件经壳能做的唯一一件事（把桌面专属设置的有效值
 * 交给壳），以及壳交来的这次运行的安装事实（docs/specs/runtime/desktop-shell.md 输出 34，只读）与升级结果。浏览器里 `available` 为
 * false，`reportSettings` 什么都不做，`facts()` 一直是 null，`onUpdateOutcome` 的监听永远不被调。插件拿不到壳的其它能力。
 */
export interface WindowDesktop {
    /** 窗口在桌面壳里（页面里有壳的发送函数）；窗口启动时定下，之后不变。 */
    readonly available: boolean;
    reportSettings(values: DesktopSettingValues): void;
    /** 壳交来的安装事实；页面就绪后才到，之前为 null。 */
    facts(): InstallFacts | null;
    /** 安装事实到了或变了时通知；返回取消订阅。 */
    onFacts(listener: (facts: InstallFacts) => void): () => void;
    /**
     * 这一页收到壳的“已更新”“更新没有完成”提示时通知，每条（按 `id`）一次。订阅时先补交这一页已经收到的：插件入口可能晚于提示激活。
     * 返回取消订阅。
     */
    onUpdateOutcome(listener: (outcome: UpdateOutcome) => void): () => void;
    /** 请壳用系统的文件管理器打开这次运行的状态根；壳打不开只记日志，没有回音。浏览器里什么都不做。 */
    openStateRoot(): void;
    /**
     * 收壳送来的外部链接（`nbook://…`，docs/specs/runtime/browser-host.md 输出 11）：交一次。没有订阅者时存着，最多一条，新到的替换旧的；
     * 最早订阅且还在的那个监听拿走它，之后到的直接交给它。一条链接只触发一次动作，所以不分发给每个监听。返回取消订阅。
     * 只有窗口在壳里时接收：浏览器里监听永远不被调，页面里别的脚本派发同名消息也不算。
     */
    onLink(listener: (link: string) => void): () => void;
    /** 当前连接的服务端是否归桌面壳自有托管；页面就绪后由壳推来，尚未到达为 null，普通浏览器里不提供。 */
    serverOwned?(): boolean | null;
    /** 服务端托管归属到达或变化时调用；返回取消订阅。普通浏览器里不提供。 */
    onServerOwned?(listener: (owned: boolean) => void): () => void;
    /** 完整的服务端归属模式（区分自有托管、附着外部实例与崩溃后放弃）及当前附着的外部 `runId`；普通浏览器里不提供。 */
    serverOwnership?(): ServerOwnershipInfo | null;
    /** 完整服务端归属信息到达或变化时调用；返回取消订阅。普通浏览器里不提供。 */
    onServerOwnership?(listener: (info: ServerOwnershipInfo) => void): () => void;
    /** 连着外部同版本服务端时，请求桌面壳温和停止该实例并在原来源拉起自有服务端接管；普通浏览器里不提供。 */
    adoptServer?(options?: {readonly force?: boolean; readonly expectedRunId?: string}): Promise<AdoptServerResult>;
    /** 桌面壳此刻的活跃更新提示；没有或浏览器里为 null。 */
    currentUpdateHint?(): DesktopActiveUpdateHint | null;
    /** 活跃更新提示变化时通知；返回取消订阅。 */
    onUpdateHint?(listener: (hint: DesktopActiveUpdateHint | null) => void): () => void;
    /** 对当前更新提示提交用户选择（下载、重试、打开下载页）。 */
    chooseUpdate?(id: number, choice: UpdateChoice): void;
    /** 主动向桌面壳请求检查一次更新；浏览器或未接通更新器时返回 `unavailable`。 */
    checkForUpdates?(): Promise<ManualUpdateCheckResult>;
}

export const windowDesktopKey: ServiceKey<WindowDesktop> = defineServiceKey<WindowDesktop>("nbook/window-desktop");

/** 服务端不能重启的原因：没有托管它的宿主（`not-supervised`），或本次是安全模式（重启沿用安全模式，待生效的变化仍不生效）。 */
export type RestartUnavailableReason = "not-supervised" | "safe-mode";

/** `ServerRestart.request` 的结果：已受理（服务端稍后有序停止），或为什么没有。 */
export type ServerRestartResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "restart-unavailable"}
    /** 有在跑的工作（服务端自己的与各项目子进程的；取不到的项目也列出）且没有 `force`；`work` 与 `GET /api/runtime/work` 同一份汇总。 */
    | {readonly ok: false; readonly code: "work-running"; readonly work: RunningWorkReport};

/**
 * 立即重启服务端（docs/specs/runtime/plugin-install.md）：服务端有序停止、以退出码 77 结束，托管它的宿主在原端口拉起新进程。
 * 由服务端装配（`src/server/start.ts`）提供，因为只有那里同时拿得到在跑的工作的两半；只在服务端。
 */
export interface ServerRestart {
    /** 能不能重启：启动参数 `--restart-supervised` 说明有宿主托管，安全模式下不可。进程生命期内不变。 */
    readonly available: boolean;
    /** `available` 为假时的原因；否则为 null。 */
    readonly unavailableReason: RestartUnavailableReason | null;
    /**
     * 请求重启。受理时先写重启标记再交回，停止在下一轮事件循环才开始：调用方的应答能先发出去。已经在重启中时再请求照样受理，
     * 不重复写标记。
     */
    request(options: {readonly force: boolean}): Promise<ServerRestartResult>;
}

export const serverRestartKey: ServiceKey<ServerRestart> = defineServiceKey<ServerRestart>("nbook/server-restart");

/**
 * 当前服务端实例自身的运行身份、监听端点与有序停止入口，供本地服务管理插件向前端展示或响应停服请求。只在服务端提供。
 */
export interface ServerInstanceHost {
    readonly runId: string;
    readonly pid: number;
    readonly supervisorPid: number | null;
    readonly version: string;
    readonly kind: "product" | "development" | "fixture";
    readonly runForm: InstanceRunForm;
    readonly startedAt: number;
    readonly stateRoot: string;
    /** 当前状态根是否就是平台缺省状态根（即不传 `--state-root` / `NBOOK_STATE_ROOT` 时 `nbook` 默认访问的目录）。 */
    readonly defaultStateRoot: boolean;
    /** 本机同用户活跃实例发现目录；进程内 fixture 未显式配置时为 null。 */
    readonly instancesDir: string | null;
    /** 缺省端口（4217/4218）因被占用而自动顺延到了其它端口时为 true。 */
    portShifted(): boolean;
    url(): string | null;
    rpcUrl(): string;
    requestStop(options: {readonly force: boolean}): Promise<
        | {readonly ok: true}
        | {readonly ok: false; readonly code: "work-running"; readonly work: RunningWorkReport}
    >;
}

export const serverInstanceKey: ServiceKey<ServerInstanceHost> = defineServiceKey<ServerInstanceHost>("nbook/server-instance");
