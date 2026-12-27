/**
 * 桌面壳与页面之间的桥（docs/specs/runtime/desktop-shell.md 输出 10、13 到 15，docs/specs/runtime/browser-host.md 输出 9 到 11
 * 与“窗口外框”）。壳一侧（`desktop/src/bun/`）与页面一侧（`src/web/host/close-query.ts`、`desktop-updates.ts`、`desktop-frame.ts`）
 * 都从这里取消息形状与校验，两边不各写一份。
 *
 * 通道是 Electrobun 的事件桥：壳经 `executeJavascript` 在页面里派发 `nbook-desktop` 事件（`detail` 是壳的消息）；页面经
 * 预加载脚本留下的 `window.__electrobunSendToHost(message)` 回消息。同一页面里的脚本都能发（插件完全信任，ADR 0022），所以
 * 壳只按网页视图、代次与形状认消息，不认发送方。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {RunningWorkReportSchema} from "./running-work";

/** 关窗的原因：`quit` 是关掉以后自有服务端会停止（最后一次关闭）；`external-server` 是连着外部启动的服务端时关掉最后一个桌面窗口。 */
export const CloseReasonSchema = Type.Union([
    Type.Literal("window"),
    Type.Literal("quit"),
    Type.Literal("external-server"),
]);
export type CloseReason = Static<typeof CloseReasonSchema>;

/** 页面对关闭前询问的回答：`allow-and-stop-server` 只在 `external-server` 下表示关掉最后一个窗口并一并有序停止外部服务端。 */
export const CloseAnswerSchema = Type.Union([
    Type.Literal("allow"),
    Type.Literal("allow-and-stop-server"),
    Type.Literal("deny"),
]);
export type CloseAnswer = Static<typeof CloseAnswerSchema>;

/** 桌面壳当前的服务端归属模式：自有托管、附着外部已运行实例，或自有服务端崩溃后用户选了“稍后”（未附着任何实例）。 */
export const ServerOwnershipModeSchema = Type.Union([
    Type.Literal("owned"),
    Type.Literal("external"),
    Type.Literal("abandoned"),
]);
export type ServerOwnershipMode = Static<typeof ServerOwnershipModeSchema>;

export interface ServerOwnershipInfo {
    readonly owned: boolean;
    readonly mode: ServerOwnershipMode;
    readonly targetRunId: string | null;
}

/** 桌面壳接管外部同版本服务端（`adopt-server`）的结果。 */
export const AdoptServerResultSchema = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Union([Type.Literal("already-owned"), Type.Literal("instance-changed"), Type.Literal("failed")]),
        detail: Type.Optional(Type.String({maxLength: 1000})),
    }, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Literal("work-running"),
        work: RunningWorkReportSchema,
    }, {additionalProperties: false}),
]);
export type AdoptServerResult = Static<typeof AdoptServerResultSchema>;

/** 壳在页面里派发的事件名。 */
export const DESKTOP_EVENT = "nbook-desktop";

/**
 * 外部链接（`nbook://…`，docs/specs/runtime/desktop-shell.md）：壳只做粗检，前缀对、不超长、没有控制字符就当作链接转交；认哪些路径与参数、
 * 收哪些来源由页面一侧的插件管理严格解析（`plugins/shared/plugin-link.ts`）。系统交来的参数一律不可信。
 */
export const APP_LINK_SCHEME = "nbook:";
export const APP_LINK_MAX = 2048;

/** 控制字符与双向控制字符（U+202A–U+202E、U+2066–U+2069）：链接里出现就不收，后者能让显示的文字与实际内容不同。 */
const LINK_FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

/** 粗检：以 `nbook:` 开头（不区分大小写）、不超过上限、没有控制字符。壳收参数、页面收事件都先过它。 */
export function isAppLinkCandidate(text: string): boolean {
    return text.length <= APP_LINK_MAX && text.slice(0, APP_LINK_SCHEME.length).toLowerCase() === APP_LINK_SCHEME && !LINK_FORBIDDEN.test(text);
}

const Generation = Type.Integer({minimum: 0});

/**
 * 一条升级结果（“已更新”“更新没有完成”）的身份：壳写下这条结果时随机生成，跨运行不变（`desktop/update-install.ts` 的 `pendingNotice`）。
 * 更早的版本写下的结果没有它，壳读时由种类、版本与构建哈希算出一个（`desktop/update.ts` 的 `noticeOutcomeId`），长度同样在上限之内。
 */
export const UpdateOutcomeIdSchema = Type.String({minLength: 1, maxLength: 128});

/**
 * 更新提示（docs/specs/runtime/desktop-update.md 输出 3 到 10）：壳至多持有一条，按种类决定页面怎么显示、收什么选择。
 * `envRoot` 只在 `notify-only` 上：这次启动设了 `NBOOK_STATE_ROOT`，正文另说明不设时可以自动更新。`terminal` 只在 `downloaded` 上：
 * 这次启动没换上，因为终端里的 `nbook` 在用这份安装（desktop-update 输出 12），正文换成“关掉它以后再打开时安装”。`outcomeId` 只在 `updated`、
 * `update-failed` 上：这条结果的身份（`UpdateOutcomeIdSchema`），与提示自己的编号无关；遥测按它认出同一条结果的重交。
 */
export const UpdateHintSchema = Type.Object({
    kind: Type.Union([
        Type.Literal("available"),
        Type.Literal("notify-only"),
        Type.Literal("downloading"),
        Type.Literal("download-failed"),
        Type.Literal("downloaded"),
        Type.Literal("updated"),
        Type.Literal("update-failed"),
    ]),
    version: Type.String({minLength: 1}),
    envRoot: Type.Optional(Type.Boolean()),
    outcomeId: Type.Optional(UpdateOutcomeIdSchema),
    terminal: Type.Optional(Type.Boolean()),
});
export type UpdateHint = Static<typeof UpdateHintSchema>;
export type UpdateHintKind = UpdateHint["kind"];

/** 窗口按钮（desktop-shell 输出 10）：最小化、在最大化与还原之间切换、关闭（与系统的关闭同一条路）。 */
export const WindowControlSchema = Type.Union([Type.Literal("minimize"), Type.Literal("toggle-maximize"), Type.Literal("close")]);
export type WindowControl = Static<typeof WindowControlSchema>;

/**
 * 预加载脚本在没有系统标题栏的窗口里定义的能力标记（只读）：页面据此自己画标题栏。它只是渲染信号，不是安全边界。
 * 值说明窗口按钮归谁：`DESKTOP_FRAME_PAGE_CONTROLS`（1，Windows）页面自己画最小化、最大化、关闭；
 * `DESKTOP_FRAME_NATIVE_CONTROLS`（2，macOS）系统的红绿灯留在窗口左上角，页面不画按钮、只给红绿灯留位。
 */
export const DESKTOP_FRAME_MARKER = "__nbookDesktopFrame";
export const DESKTOP_FRAME_PAGE_CONTROLS = 1;
export const DESKTOP_FRAME_NATIVE_CONTROLS = 2;
export type DesktopFrameKind = typeof DESKTOP_FRAME_PAGE_CONTROLS | typeof DESKTOP_FRAME_NATIVE_CONTROLS;

/**
 * 桌面专属设置的有效值（desktop-shell 的“桌面专属设置”）：`nbook.desktop` 的页面入口从配置服务读出、经 `windowDesktopKey` 交给壳。
 * 设置的拥有者是服务端的 `nbook.settings`，壳只拿这份值、缓存上一次的。
 */
/** 界面缩放的档位（沿用 Chromium 的一组）：桥消息、壳的缓存与 `nbook.desktop` 的配置声明共用这一份。 */
export const ZoomLevelSchema = Type.Union([
    Type.Literal(0.5), Type.Literal(0.67), Type.Literal(0.75), Type.Literal(0.8), Type.Literal(0.9), Type.Literal(1),
    Type.Literal(1.1), Type.Literal(1.25), Type.Literal(1.5), Type.Literal(1.75), Type.Literal(2),
]);
export type ZoomLevel = Static<typeof ZoomLevelSchema>;

/** 关掉最后一个窗口时（desktop-shell 输出 28、29）：退出 NeuroBook，或留在系统托盘、服务继续运行。 */
export const CloseLastWindowSchema = Type.Union([Type.Literal("quit"), Type.Literal("tray")]);
export type CloseLastWindow = Static<typeof CloseLastWindowSchema>;

/**
 * 窗口背景（desktop-shell 输出 32）：`off` 是普通窗口；`mica` 是 Windows 11 的 Mica（壁纸色调的底，不随背后的窗口变），`acrylic`
 * 是 Acrylic（背后的内容模糊着透出来）。窗口建立时才定（Electrobun 的 `transparent` 只能在创建时设），所以改了只对新开的窗口生效。
 */
export const WindowBackdropSchema = Type.Union([Type.Literal("off"), Type.Literal("mica"), Type.Literal("acrylic")]);
export type WindowBackdrop = Static<typeof WindowBackdropSchema>;

export const DesktopSettingValuesSchema = Type.Object({
    zoom: ZoomLevelSchema,
    openAtLogin: Type.Boolean(),
    closeLastWindow: CloseLastWindowSchema,
    windowBackdrop: WindowBackdropSchema,
    /** 在桌面放快捷方式（desktop-shell 输出 33）。 */
    desktopShortcut: Type.Boolean(),
    /** 在终端里使用 nbook（desktop-shell 输出 41）：缺省关；只在 Windows 的正式安装版、缺省状态根里生效。 */
    terminalCommand: Type.Boolean(),
}, {additionalProperties: false});
export type DesktopSettingValues = Static<typeof DesktopSettingValuesSchema>;

/**
 * 这次运行的安装事实（desktop-shell 输出 34）：壳启动时算一次，页面就绪时交给那个窗口。`installed` 与 `defaultStateRoot` 都成立
 * 时开机自启与桌面快捷方式才生效；`stateRoot` 是这次运行的状态根，首次启动向导显示它。
 */
export const InstallFactsSchema = Type.Object({
    installed: Type.Boolean(),
    defaultStateRoot: Type.Boolean(),
    stateRoot: Type.String({minLength: 1}),
    /** “在终端里使用 nbook”的生效条件成立（输出 41：Windows、正式标识、安装版、缺省状态根）：向导的那一行据此出现。 */
    terminalCommand: Type.Boolean(),
}, {additionalProperties: false});
export type InstallFacts = Static<typeof InstallFactsSchema>;

/** 页面交回的选择：动作按钮（下载、重试、打开下载页）或关掉通知（“以后”）。 */
export const UpdateChoiceSchema = Type.Union([Type.Literal("download"), Type.Literal("retry"), Type.Literal("open-page"), Type.Literal("later")]);
export type UpdateChoice = Static<typeof UpdateChoiceSchema>;

/** 页面在“关于”页手动触发检查更新的结果：不接受外部地址，由壳自己的更新器核对。 */
export const ManualUpdateCheckResultSchema = Type.Union([
    Type.Object({status: Type.Literal("up-to-date"), version: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("available"), version: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("notify-only"), version: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("downloaded"), version: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("failed")}, {additionalProperties: false}),
    Type.Object({status: Type.Literal("unavailable")}, {additionalProperties: false}),
]);
export type ManualUpdateCheckResult = Static<typeof ManualUpdateCheckResultSchema>;

const ShellMessageSchema = Type.Union([
    Type.Object({type: Type.Literal("close-query"), generation: Generation, reason: CloseReasonSchema}),
    Type.Object({type: Type.Literal("close-end"), generation: Generation}),
    /**
     * 壳的当前更新提示交给这个窗口；同一个 `id` 可能再来（转交、刷新后重发）。`tray` 为真时关掉最后一个窗口会留在系统托盘
     * （desktop-shell 输出 29），“下次打开时安装”的文字改写成从托盘退出（desktop-update 输出 6）；没有这个字段当作假。
     */
    Type.Object({type: Type.Literal("update-hint"), id: Generation, hint: UpdateHintSchema, tray: Type.Optional(Type.Boolean())}),
    /** 这条提示已被新阶段取代或转给了别的窗口：收起它，连通知中心里的记录。 */
    Type.Object({type: Type.Literal("update-hint-end"), id: Generation}),
    /** 窗口是不是最大化：严格等于 Win32 的 IsZoomed，贴边分屏不算（desktop-shell 输出 10）。 */
    Type.Object({type: Type.Literal("window-state"), maximized: Type.Boolean()}),
    /** 这次运行的安装事实；壳在这个窗口每次 `page-ready` 时发。 */
    Type.Object({type: Type.Literal("install-facts"), facts: InstallFactsSchema}),
    /** 壳当前连接的服务端是不是壳自己拉起的自有服务端；每次 `page-ready` 及接管状态变化时发。 */
    Type.Object({
        type: Type.Literal("server-ownership"),
        owned: Type.Boolean(),
        mode: Type.Optional(ServerOwnershipModeSchema),
        targetRunId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
    }),
    /** 页面请求“切换为桌面托管”（`adopt-server`）的完成结果。 */
    Type.Object({type: Type.Literal("adopt-server-result"), requestId: Generation, result: AdoptServerResultSchema}),
    /**
     * 把 `nbook` 放上 PATH 没成功（desktop-shell 输出 41“失败的反馈”）：壳每次运行至多发一条，页面发成一条工作台通知。`reason` 是
     * 给人看的原因（英文诊断原文），`directory` 是可以手动加进 PATH 的目录。
     */
    Type.Object({type: Type.Literal("terminal-command-failed"), reason: Type.String({maxLength: 1000}), directory: Type.String({maxLength: 1000})}),
    /** 一条外部链接（`nbook://…`，`APP_LINK_SCHEME`）：壳已粗检；页面一侧收下前仍过 `isAppLinkCandidate`，认哪些链接由插件管理严格解析。 */
    Type.Object({type: Type.Literal("link"), link: Type.String({maxLength: APP_LINK_MAX})}),
    /** 页面手动请求检查更新的回执；`requestId` 对应发起时的请求编号。 */
    Type.Object({type: Type.Literal("update-check-result"), requestId: Generation, result: ManualUpdateCheckResultSchema}, {additionalProperties: false}),
]);

/**
 * 页面能发给壳的消息：关闭前询问的回答；更新提示的选择、“已显示”，页面就绪与离开就绪（壳据此交付、转交提示，
 * desktop-update 输出 3）；窗口按钮与窗口状态的查询；接管外部服务端请求；加上预加载脚本自己发的标题与新窗口请求。
 */
const PageMessageSchema = Type.Union([
    Type.Object({type: Type.Literal("close-ack"), generation: Generation}),
    Type.Object({type: Type.Literal("close-answer"), generation: Generation, answer: CloseAnswerSchema}),
    Type.Object({type: Type.Literal("update-choice"), id: Generation, choice: UpdateChoiceSchema}),
    Type.Object({type: Type.Literal("update-hint-shown"), id: Generation}),
    /** 页面在“关于”页主动点击检查更新；不传更新源地址，由壳按内置更新源检查。 */
    Type.Object({type: Type.Literal("update-check"), requestId: Generation}, {additionalProperties: false}),
    Type.Object({type: Type.Literal("page-ready")}),
    Type.Object({type: Type.Literal("page-gone")}),
    Type.Object({type: Type.Literal("window-control"), action: WindowControlSchema}),
    /** 外框一建立就问一次当前的窗口状态：整页导航之后、壳下一次推送之前，按钮不该显示错的字形。 */
    Type.Object({type: Type.Literal("window-state-query")}),
    Type.Object({type: Type.Literal("desktop-settings"), values: DesktopSettingValuesSchema}),
    /** 窗口带磨砂背景时，页面当前的明暗：壳据此设 DWM 的明暗标志，磨砂的底色与页面同向（desktop-shell 输出 32）。 */
    Type.Object({type: Type.Literal("window-appearance"), dark: Type.Boolean()}),
    /** 用系统的文件管理器打开这次运行的状态根（首次启动向导第四步，desktop-shell 输出 34）；壳自己知道路径，页面不给路径。 */
    Type.Object({type: Type.Literal("open-state-root")}, {additionalProperties: false}),
    /** 连着外部同版本服务端时，请壳温和停止它并在原端口拉起桌面自有服务端接管。 */
    Type.Object({
        type: Type.Literal("adopt-server"),
        requestId: Generation,
        force: Type.Optional(Type.Boolean()),
        expectedRunId: Type.Optional(Type.String({minLength: 1})),
    }, {additionalProperties: false}),
    Type.Object({type: Type.Literal("title"), title: Type.String()}),
    Type.Object({type: Type.Literal("open-window"), url: Type.String()}),
]);

export type ShellMessage = Static<typeof ShellMessageSchema>;
export type PageMessage = Static<typeof PageMessageSchema>;
/** 页面里的宿主发的消息（标题与新窗口请求只由预加载脚本发）。 */
export type HostReply = Exclude<PageMessage, {type: "title" | "open-window"}>;

/** 壳发来的消息；形状不对返回 null（页面里别的脚本也能派发同名事件）。 */
export function parseShellMessage(value: unknown): ShellMessage | null {
    return Value.Check(ShellMessageSchema, value) ? value : null;
}

/** 页面发来的消息；形状不对返回 null。 */
export function parsePageMessage(value: unknown): PageMessage | null {
    return Value.Check(PageMessageSchema, value) ? value : null;
}

/** 页面一侧的桥。 */
export interface DesktopBridge {
    /** 订阅壳的消息；形状不对的事件丢弃。 */
    listen(handler: (message: ShellMessage) => void): () => void;
    /** 回壳；没有壳的发送函数时返回 false。 */
    send(message: HostReply): boolean;
}

/** 页面的全局对象里桥用到的部分。 */
export interface BridgeGlobal {
    addEventListener(type: string, listener: (event: unknown) => void): void;
    removeEventListener(type: string, listener: (event: unknown) => void): void;
    __electrobunSendToHost?: (message: unknown) => void;
}

/**
 * 总是监听壳的事件（普通浏览器里不会有这个事件），发送时才取 `__electrobunSendToHost`：预加载脚本同样在调用时才取，它出现的
 * 时刻不由页面决定，启动时取一次不够。取不到时由调用方写诊断。
 */
export function createDesktopBridge(global: BridgeGlobal): DesktopBridge {
    return {
        listen(handler) {
            const listener = (event: unknown): void => {
                const message = parseShellMessage((event as {detail?: unknown} | null)?.detail);
                if (message !== null) handler(message);
            };
            global.addEventListener(DESKTOP_EVENT, listener);
            return () => global.removeEventListener(DESKTOP_EVENT, listener);
        },
        send(message) {
            const send = global.__electrobunSendToHost;
            if (typeof send !== "function") return false;
            send(message);
            return true;
        },
    };
}
