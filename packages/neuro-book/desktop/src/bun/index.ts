/**
 * 桌面壳的 Electrobun 主进程（docs/specs/runtime/desktop-shell.md）：实现 `src/desktop/` 核心要的端口，把窗口事件送进去。
 * 流程与规则都在核心里（`DesktopShell`、`WindowCoordinator`），这里只做 Electrobun 能做的事：
 *
 * - 关窗：`will-close` 里同步设 `{allow: false}`（Electrobun 只在同步段里看这个应答）再交给协调器；真正关窗用 `win.close()`，
 *   它不经 `will-close`。窗口没了（`close` 事件）才告诉协调器。
 * - 退出：`before-quit` 一律同步否决，直到核心说可以退（`exit`）才放行一次；否决之后把这次退出请求交给协调器
 *   （`quitRequested`），由它像用户逐个关窗一样询问、停止（输出 19）。
 * - 对话框：壳自己开的小窗口，不用 `Utils.showMessageBox`（它在 Windows 上同步阻塞主线程）；只有缺 WebView2 时用它，那时什么
 *   都还没运行。
 * - 桥：产品窗口是沙箱网页视图（没有 RPC），页面经预加载脚本与 `__electrobunSendToHost` 发固定形状的消息；壳经
 *   `executeJavascript` 派发 `nbook-desktop` 事件。消息按网页视图 id 认窗口，按代次认询问；同一页面里的脚本都能发（插件完全信任）。
 * - 窗口外框（输出 10）：Windows 上 WebView2 够新时，产品窗口与启动页窗口没有系统标题栏（`hiddenInset`），页面自己画按钮、
 *   用 CSS `app-region` 标拖动区域，拖动、双击最大化、贴边分屏由 WebView2 与系统处理；这里补窗口样式与图标（`win32.ts`），
 *   接页面的 `window-control`，并把是否最大化推给页面。
 * - 托盘（输出 28 到 30）：要显示时新建一个 `Tray`（id 为 0 就是没建出来，丢掉、记诊断，核心按没有托盘处理），菜单与点击只在
 *   建成时设一次。Windows 上菜单与点击由我们自己的窗口过程处理（`tray-menu.ts`：Electrobun 2.0.8 的托盘菜单点了没有反应），装不上时
 *   把图标删掉、同样按没有托盘处理，不留一个点不动的图标；要隐藏时 `remove()` 并丢掉对象，下次要显示再新建。没用 `setVisible`（2.0.6 隐藏后再显示也沿用 id 与菜单，2.0.8 的 `setVisible` 逻辑没变）：
 *   删掉再建让“有对象”与“图标显示着”始终是一回事，核心的 `trayShown` 直接读它。建不出来之后只在托盘视图下一次变化时再试
 *   （例如开机自启时任务栏还没就绪），这一点要在 Windows 上验收（t13 切片 6）。
 * - 更新（docs/specs/runtime/desktop-update.md）：`UpdaterPort` 接 Electrobun 2.0.8 的 `Updater`，规则都在核心
 *   （`src/desktop/update.ts`、`update-install.ts`）。更新器的事件不用来判断结果（`error` 是检查、下载、换上共用的通道），每次调用
 *   之后读它的状态；`before-quit` 在取桌面锁之前放行（`DesktopShell.acceptsQuit`），换上要经它结束进程。
 * - 外部链接（`nbook://…`，t06）：Windows 经进程命令行（`processCommandLine` 加 `linkFromArgv`；Electrobun 2.0.8 起 launcher 才转发参数，
 *   且只转到主线程，见 `win32.ts`），macOS 经 `open-url`
 *   事件；两条路上来的都不可信，核心只做粗检，页面严格解析。协议在 Windows 上由壳自己登记（`url-scheme.ts`，第一个窗口建出之后异步写
 *   注册表）；macOS 由 Hutch 按 `electrobun.config.ts` 的 `app.urlSchemes` 写进应用包。
 */

import Electrobun, {ApplicationMenu, BrowserWindow, PATHS, Screen, Tray, Updater, Utils} from "electrobun/main";
import type {Pointer} from "bun:ffi";
import {spawnSync} from "node:child_process";
import {appendFileSync, mkdirSync} from "node:fs";
import {homedir, release} from "node:os";
import {dirname, join} from "node:path";

import {systemClock} from "../../../src/desktop/deadline";
import {DesktopShell} from "../../../src/desktop/shell";
import type {ShellPorts, ShellUpdates, StartupView} from "../../../src/desktop/shell";
import {createDesktopSettingsCacheWriter, DEFAULT_DESKTOP_SETTINGS, loginItemPlan, readDesktopSettingsCache, sameDesktopSettings} from "../../../src/desktop/desktop-settings";
import {createShortcutSync, desktopShortcutAction} from "../../../src/desktop/desktop-shortcut";
import type {ShortcutSync} from "../../../src/desktop/desktop-shortcut";
import {isInstalledRun, OFFICIAL_DESKTOP_IDENTIFIER} from "../../../src/desktop/install-facts";
import {linkFromArgv} from "../../../src/desktop/links";
import {EMPTY_LOCAL_INFO, parseLocalInfo} from "../../../src/desktop/local-info";
import type {LocalInfo} from "../../../src/desktop/local-info";
import {createManifestOnlyUpdater, MANIFEST_LIMIT_BYTES, parseBaseUrl, updateManifestUrl} from "../../../src/desktop/portable-update";
import {resolveDesktopStateRoot} from "../../../src/desktop/state-root";
import {TRAY_LABELS, trayCommand, traySignal} from "../../../src/desktop/tray";
import type {TraySignal, TrayView} from "../../../src/desktop/tray";
import {createTerminalCommandSync, expandEnvironment, launcherScripts, terminalCommandPlan, terminalCommandUnsupported} from "../../../src/desktop/terminal-command";
import type {TerminalCommandFacts, TerminalCommandSync} from "../../../src/desktop/terminal-command";
import {registersUrlScheme} from "../../../src/desktop/url-scheme";
import {scanApplyResults} from "../../../src/desktop/update-install";
import type {UpdaterPort} from "../../../src/desktop/update-install";
import type {OpenTarget, WindowId, WindowPort} from "../../../src/desktop/windows";
import {backdropFor} from "../../../src/desktop/backdrop";
import {centeredFrame, MIN_PAGE_SIZE, minimumFrame} from "../../../src/desktop/window-size";
import type {Size} from "../../../src/desktop/window-size";
import {DESKTOP_EVENT, DESKTOP_FRAME_NATIVE_CONTROLS, DESKTOP_FRAME_PAGE_CONTROLS, parsePageMessage} from "../../../src/shared/desktop-bridge";
import type {CloseReason, DesktopFrameKind, DesktopSettingValues, InstallFacts, ShellMessage, WindowControl} from "../../../src/shared/desktop-bridge";
import {PRODUCT_VERSION} from "../../../src/shared/product";
import {envTurnsOff, TELEMETRY_ENV} from "../../../src/shared/telemetry-env";

import {preloadScript} from "./preload";
import {createWindowsShortcutPort, shortcutFileName} from "./desktop-shortcut";
import {changeLoginItem, readLoginItem} from "./login-item";
import {createWindowsTerminalCommandPort, realPathOr} from "./terminal-command";
import {adoptTrayWindow, prepareTrayMenu, trayWindows} from "./tray-menu";
import {registerUrlScheme} from "./url-scheme";
import {adoptCustomFrame, applyBackdrop, processCommandLine, setBackdropDark, setMinimumSize, setWindowIcon} from "./win32";

const SHELL_VIEW = "views://shell/index.html";
const DEFAULT_SIZE = {width: 1600, height: 1000};
const WEBVIEW2_DOWNLOAD = "https://developer.microsoft.com/microsoft-edge/webview2/";
/** “打开下载页”（desktop-update 输出 10）：最新 Release 的页面。 */
const DOWNLOAD_PAGE = "https://github.com/notnotype/neuro-book/releases/latest";

/** 程序根目录：`Resources` 的上一层；便携包解压出来就是这一层，便携标记写在这里。 */
const programRoot = dirname(PATHS.RESOURCES_FOLDER);
const payload = join(PATHS.RESOURCES_FOLDER, "app", "neurobook");
/**
 * launcher 的路径：安装版里 `bun.exe` 与 `launcher.exe` 同在 `app\bin`，随更新不变（`install-facts.ts`）。开机自启与协议登记都指向它。
 */
const launcherExe = join(dirname(process.execPath), "launcher.exe");
/** 应用图标（`electrobun.config.ts` 的 `build.copy`）：窗口图标按 DPI 从这里加载，托盘图标也用它（Windows 上必须是 .ico）。 */
const iconFile = join(PATHS.RESOURCES_FOLDER, "app", "neurobook.ico");
/** 托盘图标的窗口过程（`tray-menu.ts` 运行时编译它，见源码开头）。 */
const trayMenuSource = join(PATHS.RESOURCES_FOLDER, "app", "tray-menu.c");
/** 托盘菜单两项的动作名（输出 30）；只有 Windows 以外的平台用 Electrobun 的菜单。 */
const TRAY_OPEN = "nbook.tray.open";
const TRAY_QUIT = "nbook.tray.quit";
/** 托盘图标在 100% 缩放下的边长；按建图标那一刻主显示器的缩放比例放大，之后不随缩放重建（已知限制）。 */
const TRAY_ICON_PX = 16;
/** 窗口外框纠偏与产品窗口最小尺寸共用的窗口过程（`win32.ts` 运行时编译它，见源码开头）。 */
const minSizeSource = join(PATHS.RESOURCES_FOLDER, "app", "min-size.c");
/**
 * 页面能自己画标题栏的 WebView2 最低主版本：WebView2 的非客户区支持（CSS `app-region` 成为系统标题栏命中）从 123 起才有，
 * 更旧的运行时里拖动区域不生效，窗口退回系统标题栏（输出 10）。
 */
const CUSTOM_FRAME_MIN_WEBVIEW2 = 123;
/**
 * macOS 的红绿灯（`hiddenInset` 保留它们）相对系统缺省位置的偏移，单位 pt：缺省位置是 28pt 高的标题栏里垂直居中，我们的标题栏
 * 是 36px 高，向下 4 把它们移到正中；向右 8 让左缘离窗口边 15 左右。页面给它们留的宽度 `--nb-window-controls-start`（`src/web/styles.css`）
 * 按这个位置定，改这里时一起改。
 */
const TRAFFIC_LIGHT_OFFSET = {x: 8, y: 4};

/**
 * macOS 的 `open-url`（冷启动时系统先交链接再让应用就绪）：监听在模块加载时就装上，`main()` 里 `shell` 要在好几个 await 之后才建好，
 * 之前到的先存着（按到达顺序，最多留最近 16 条），建好后依次交给 `shell.openLink`（它只留最后一个挂起的，Spec 输出 38、40）。Electrobun 自己对没有监听的 URL 有缓存，但这里监听是早装的，缓存帮不上。
 */
let openUrlSink: ((link: string) => void) | null = null;
let openUrlEarly: string[] = [];
Electrobun.events.on("open-url", (event: {data?: {url?: unknown}}) => {
    const url = event.data?.url;
    if (typeof url !== "string") {
        // 事件形状取自 Electrobun 的文档而不是类型：它变了时 macOS 的链接会无声丢失，所以记一条（只记形状，不记内容）。
        log(`desktop.link.open-url-unexpected-shape type=${typeof url}`);
        return;
    }
    if (openUrlSink === null) openUrlEarly = [...openUrlEarly, url].slice(-16);
    else openUrlSink(url);
});

let logFile: string | null = null;
function log(event: string, error?: unknown): void {
    if (logFile === null) return;
    const detail = error === undefined ? "" : ` ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
    try {
        appendFileSync(logFile, `${new Date().toISOString()} ${event}${detail}\n`);
    } catch {
        // 日志写不了没有别处可报；壳照常运行。
    }
}

/**
 * WebView2 运行时（输出 20）：读 EdgeUpdate 登记的 WebView2 客户端键，机器级与用户级各看一处。`null` 是没装；装了时交回最高的
 * 主版本，登记了却读不出版本号时主版本为 null（窗口退回系统标题栏，不当作没装）。不是 Windows 时当作够新（壳只在 Windows 上
 * 发布，这里只让开发运行不卡住）。
 */
function webView2Runtime(): {major: number | null} | null {
    if (process.platform !== "win32") return {major: Number.POSITIVE_INFINITY};
    const key = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    const places = [`HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\${key}`, `HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\${key}`, `HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients\\${key}`];
    let installed = false;
    let major: number | null = null;
    for (const place of places) {
        const result = spawnSync("reg", ["query", place, "/v", "pv"], {encoding: "utf8", windowsHide: true});
        const version = /pv\s+REG_SZ\s+(\S+)/u.exec(result.stdout)?.[1];
        if (result.status !== 0 || version === undefined || version === "0.0.0.0") continue;
        installed = true;
        const parsed = Number.parseInt(version.split(".")[0] ?? "", 10);
        if (Number.isFinite(parsed)) major = Math.max(major ?? 0, parsed);
    }
    return installed ? {major} : null;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * 本地版本信息，以及更新器能不能用。
 *
 * Electrobun 2.0.8 的 `Updater.getLocalInfo()` 要先让原生更新器配置成功，配置不成功就抛错（2.0.6 只读文件、读不到给空字段，不抛）：
 * 程序不在 `%LOCALAPPDATA%\<identifier>\<channel>\app\` 下又不是 dev 通道时配置会失败，便携包正是这样（读上游源码推断，
 * 便携包上的实测另算）。此时更新器整个不可用（检查、下载、换上都经它），壳自己读 `Resources/version.json`：标识、通道与名字
 * 不依赖更新器；读不到时给空字段，与 2.0.6 的“读不到本地信息”相同，调用方照常按空字段处理。`baseUrl` 是更新源，只在更新器
 * 不可用时读出来给便携版的检查用（`desktopUpdates`），更新器可用时为空串。
 */
async function readLocalInfo(): Promise<{info: LocalInfo; updaterUsable: boolean; baseUrl: string}> {
    try {
        return {info: await Updater.getLocalInfo(), updaterUsable: true, baseUrl: ""};
    } catch (error) {
        log("update.updater-unavailable", error);
    }
    try {
        const text = await Bun.file(join(PATHS.RESOURCES_FOLDER, "version.json")).text();
        return {info: parseLocalInfo(text), updaterUsable: false, baseUrl: parseBaseUrl(text)};
    } catch (error) {
        log("update.version-json-unreadable", error);
        return {info: EMPTY_LOCAL_INFO, updaterUsable: false, baseUrl: ""};
    }
}

/** 便携版取更新清单：只认 200，正文不超过 `MANIFEST_LIMIT_BYTES`；失败抛错，由 `createManifestOnlyUpdater` 转成检查失败（只记日志）。 */
async function fetchManifestText(url: string): Promise<string> {
    const response = await fetch(url, {signal: AbortSignal.timeout(30_000), cache: "no-store"});
    if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`HTTP ${String(response.status)}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MANIFEST_LIMIT_BYTES) throw new Error(`the update manifest is ${String(bytes.length)} bytes, over the ${String(MANIFEST_LIMIT_BYTES)} limit`);
    return new TextDecoder().decode(bytes);
}

/**
 * 接 Electrobun 的更新器。读不到 `Resources/version.json`（开发运行）时不给更新。更新器不可用（`readLocalInfo`：2.0.8 上的便携包）时，
 * 壳自己取更新清单读版本、只给“有新版本”的提示（`createManifestOnlyUpdater`，desktop-update 输出 10 的便携部分）；下载与换上照旧不可用，
 * 这时没有通道根，核心只提示、不建安装级文件。更新器可用时通道根取不到则 `channelRoot` 为 null，同样只提示。
 */
async function desktopUpdates(local: {info: LocalInfo; updaterUsable: boolean; baseUrl: string}): Promise<ShellUpdates | undefined> {
    const {info} = local;
    const openDownloadPage = () => void Utils.openExternal(DOWNLOAD_PAGE);
    if (!local.updaterUsable) {
        const manifestUrl = updateManifestUrl({baseUrl: local.baseUrl, channel: info.channel}, process.platform, process.arch);
        if (info.version === "" || manifestUrl === null) {
            log("update.disabled the updater is unavailable and the update source is unknown");
            return undefined;
        }
        log(`update.manifest-only url=${manifestUrl}`);
        const updater = createManifestOnlyUpdater({local: {version: info.version, hash: info.hash}, manifestUrl, readManifest: fetchManifestText});
        return {updater, channelRoot: null, openDownloadPage};
    }
    if (info.version === "" || info.hash === "") {
        log("update.disabled version.json is unavailable");
        return undefined;
    }
    let channelRoot: string | null = null;
    try {
        // 2.0.8：`getLocalInfo()` 成功就说明原生更新器已配置好，这里不会再抛；留着当保险，取不到就按没有通道根处理。
        channelRoot = await Updater.appDataFolder();
    } catch (error) {
        log("update.not-managed-install", error);
    }
    const identity = {identifier: info.identifier, channel: info.channel};
    const updater: UpdaterPort = {
        local: {version: info.version, hash: info.hash},
        async check() {
            try {
                // 不看 `updateAvailable`：它只比哈希，只升不降由核心按版本判断。
                const checked = await Updater.checkForUpdate();
                return checked.error === "" ? {ok: true, version: checked.version, hash: checked.hash} : {ok: false, error: checked.error};
            } catch (error) {
                return {ok: false, error: describe(error)};
            }
        },
        async download(target) {
            try {
                // 成功、失败都 resolve 为 undefined（失败被它自己写进 `updateInfo.error`），所以之后读状态判断。
                await Updater.downloadUpdate();
            } catch (error) {
                return {ok: false, error: describe(error)};
            }
            const state = Updater.updateInfo();
            if (state.updateReady && state.error === "" && state.hash === target.hash) return {ok: true};
            return {ok: false, error: state.error !== "" ? state.error : `prepared ${state.hash || "nothing"} instead of ${target.hash}`};
        },
        async apply() {
            // 只看这次调用之后新增的状态记录：走到“正在启动新版本”就是更新器已在结束进程；不按英文文字分支。
            const before = Updater.getStatusHistory().length;
            try {
                await Updater.applyUpdate();
            } catch (error) {
                return {failed: describe(error)};
            }
            const added = Updater.getStatusHistory().slice(before);
            if (added.some((entry) => entry.status === "launching-new-version")) return "exiting";
            return {failed: added.map((entry) => `${entry.status}: ${entry.message}`).join("; ") || "the updater did not start the update"};
        },
        async results() {
            if (channelRoot === null) return [];
            const results = await scanApplyResults(channelRoot, identity);
            if (results === null) log(`update.results-unreadable channelRoot=${channelRoot}`);
            return results;
        },
        helperRunning: updateHelperRunning,
    };
    return {updater, channelRoot, openDownloadPage};
}

/**
 * 更新器的换上程序还在不在：它被复制成 `%TEMP%\electrobun-update-<事务号>.exe` 运行（Electrobun 2.0.8 `package/src/core/updater_handoff.zig` 的 `copyHelper`；2.0.6 在 `Updater.ts` 的 `copyUpdateHelper`，名字与位置没变）。
 * 用 `tasklist` 的 CSV（第一列是映像名，不随系统语言变），不经 PowerShell。查不了时 null，核心按“还在”处理。
 */
async function updateHelperRunning(): Promise<boolean | null> {
    if (process.platform !== "win32") return null;
    try {
        const child = Bun.spawn(["tasklist", "/fo", "csv", "/nh"], {stdout: "pipe", stderr: "ignore", windowsHide: true});
        const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
        if (code !== 0) {
            log(`update.tasklist-failed exit=${String(code)}`);
            return null;
        }
        return output.split(/\r?\n/u).some((line) => /^"electrobun-update-/iu.test(line));
    } catch (error) {
        log("update.tasklist-failed", error);
        return null;
    }
}

interface ManagedWindow {
    readonly win: BrowserWindow;
    kind: "shell" | "page";
    /** 窗口建出时的磨砂背景（输出 32）；没有为 null。`transparent` 只能在创建时设，之后不变。 */
    readonly backdrop: "mica" | "acrylic" | null;
}

/**
 * 启动时带来的链接（docs/specs/runtime/desktop-shell.md 输出 38）。Windows 读进程命令行：本模块跑在 Electrobun 的 Worker 里，
 * `process.argv` 看不到 launcher 转来的参数（`win32.ts` 的 `processCommandLine`）。读不到时记日志、当作没有链接；别的平台
 * 不经启动参数送链接，`process.argv` 只是兜底。
 */
function launchLink(): string | null {
    if (process.platform !== "win32") return linkFromArgv(process.argv);
    const args = processCommandLine();
    if (typeof args === "string") {
        log(`desktop.link.command-line-failed ${args}`);
        return null;
    }
    return linkFromArgv(args);
}

async function main(): Promise<void> {
    const webView2 = webView2Runtime();
    if (webView2 === null) {
        const {response} = await Utils.showMessageBox({type: "error", title: "NeuroBook", message: "需要 Microsoft Edge WebView2 运行时", detail: "这台电脑没有装 WebView2，NeuroBook 的窗口打不开。装好之后再打开 NeuroBook。", buttons: ["打开下载页", "退出"], defaultId: 0, cancelId: 1});
        if (response === 0) Utils.openExternal(WEBVIEW2_DOWNLOAD);
        Utils.quit(1);
        return;
    }

    const root = await resolveDesktopStateRoot({env: process.env, programRoot, platform: process.platform, home: homedir()});
    if (root.ok) {
        const dir = join(root.stateRoot, "logs", "desktop");
        mkdirSync(dir, {recursive: true});
        logFile = join(dir, "shell.log");
    }
    // webview2Args：环境变量 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS 有没有传到壳（冒烟靠它打开调试端口；只记有没有，不记值）。
    // telemetry：壳的环境里 NBOOK_TELEMETRY 是不是关（服务端继承壳的环境，同样按它关掉遥测）；更新冒烟据此核对更新器拉起的那次也是关的。
    // 窗口没有系统标题栏时的外框种类：Windows 页面自己画窗口按钮；macOS 保留系统的红绿灯，页面只画标题栏（Spec 输出 10）。
    const frameKind: DesktopFrameKind | null = process.platform === "darwin"
        ? DESKTOP_FRAME_NATIVE_CONTROLS
        : process.platform === "win32" && webView2.major !== null && webView2.major >= CUSTOM_FRAME_MIN_WEBVIEW2 ? DESKTOP_FRAME_PAGE_CONTROLS : null;
    const customFrame = frameKind !== null;
    const pageControls = frameKind === DESKTOP_FRAME_PAGE_CONTROLS;
    log(`start version=${PRODUCT_VERSION} bun=${Bun.version} programRoot=${programRoot} webview2=${String(webView2.major)} customFrame=${String(frameKind)} webview2Args=${process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS ? "set" : "none"} telemetry=${envTurnsOff(process.env[TELEMETRY_ENV]) ? "off" : "on"} root=${JSON.stringify(root)}`);

    // 桌面专属设置（输出“桌面专属设置”）：值由页面交来，壳只缓存最后收到的值，下次启动时在页面交来之前先用它。
    const settingsCache = root.ok ? join(root.stateRoot, "logs", "desktop", "settings-cache.json") : null;
    const cacheWriter = settingsCache === null ? null : createDesktopSettingsCacheWriter(settingsCache, (error) => log("desktop.settings.cache-write-failed", error));
    let desktopValues: DesktopSettingValues = DEFAULT_DESKTOP_SETTINGS;
    if (settingsCache !== null) {
        const cached = await readDesktopSettingsCache(settingsCache);
        if (cached.problem !== null) log(`desktop.settings.cache-unreadable ${cached.problem}`);
        if (cached.values !== null) desktopValues = cached.values;
    }

    const windows = new Map<WindowId, ManagedWindow>();
    const dialogs = new Map<string, BrowserWindow>();
    let view: StartupView = {kind: "starting"};
    let serverOrigin: string | null = null;
    let quitAllowed = false;
    let shell!: DesktopShell;

    const render = (win: BrowserWindow, state: unknown): void => {
        win.webview.executeJavascript(`window.__nbookShell && window.__nbookShell.render(${JSON.stringify(state)})`);
    };
    const dispatch = (win: BrowserWindow, detail: ShellMessage): void => {
        win.webview.executeJavascript(`window.dispatchEvent(new CustomEvent(${JSON.stringify(DESKTOP_EVENT)}, {detail: ${JSON.stringify(detail)}}))`);
    };
    const parse = (event: unknown): Record<string, unknown> | null => {
        const detail = (event as {data?: {detail?: unknown}}).data?.detail;
        if (typeof detail === "object" && detail !== null) return detail as Record<string, unknown>;
        if (typeof detail !== "string") return null;
        try {
            const parsed: unknown = JSON.parse(detail);
            return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
        } catch {
            return null;
        }
    };
    /**
     * 页面要去别处的地址（输出 11、12）：服务端的精确来源交 `sameOrigin`，`http`、`https` 的外部地址交系统浏览器，别的不理。
     * 整页导航被导航规则拦下后、页面请求新窗口时都走这里。
     */
    const routeAway = (raw: unknown, sameOrigin: (url: string) => void): void => {
        if (typeof raw !== "string") return;
        let url: URL;
        try {
            url = new URL(raw);
        } catch {
            return;
        }
        if (serverOrigin !== null && url.origin === serverOrigin) sameOrigin(url.href);
        else if (url.protocol === "http:" || url.protocol === "https:") Utils.openExternal(url.href);
    };

    /** 窗口的图标（所有窗口）与无标题栏窗口的样式及 WM_NCCALCSIZE 纠偏（输出 10）；没做成的写日志，窗口照常可用。 */
    const adoptWindow = (win: BrowserWindow, label: WindowId | string, frame: boolean): void => {
        const hwnd = win.ptr as Pointer | null;
        const problems = [...(frame ? adoptCustomFrame(hwnd, minSizeSource) : []), ...setWindowIcon(hwnd, iconFile)];
        if (problems.length > 0) log(`desktop.frame.adopt-failed window=${String(label)} ${problems.join("; ")}`);
    };

    /**
     * 窗口成为产品窗口时设最小尺寸（输出 10）：直接开产品页时，与启动页窗口换成产品页时。启动页阶段与对话框不设。编译失败只在第一个
     * 窗口交回一次（`win32.ts`）。
     */
    const adoptPageWindow = (win: BrowserWindow, id: WindowId): void => {
        const problems = setMinimumSize(win.ptr as Pointer | null, MIN_PAGE_SIZE, minSizeSource);
        if (problems.length > 0) log(`desktop.window.min-size-unavailable window=${String(id)} ${problems.join("; ")}`);
    };

    /**
     * 是否最大化推给窗口（输出 10）：`resize` 时与上一次发给这个窗口的相同就不发；页面查询、报就绪时照发（页面换了文档，上一次
     * 发的已经不在它那里）。记录随窗口关掉删除。
     */
    const sentMaximized = new Map<WindowId, boolean>();
    const pushWindowState = (id: WindowId, always: boolean): void => {
        const managed = windows.get(id);
        if (managed === undefined || !pageControls) return;
        const maximized = managed.win.isMaximized();
        if (!always && sentMaximized.get(id) === maximized) return;
        sentMaximized.set(id, maximized);
        dispatch(managed.win, {type: "window-state", maximized});
    };
    // 一个全局监听按窗口 id 查表：Electrobun 的 `win.on` 没有解绑（2.0.6、2.0.8 都是），每个窗口挂一个会随开关窗累积。
    Electrobun.events.on("resize", (event: {data?: {id?: number}}) => {
        if (typeof event.data?.id === "number") pushWindowState(event.data.id as WindowId, false);
    });

    /** 产品窗口与启动页窗口：沙箱、预加载、导航规则、窗口外框；事件接到协调器。 */
    const openManaged = (target: OpenTarget): WindowId => {
        const url = target.kind === "page" ? target.url : SHELL_VIEW;
        if (target.kind === "page") serverOrigin = new URL(target.url).origin;
        // 启动页窗口之后会换成产品页，打开时就按产品窗口的下限摆。
        // 窗口背景（输出 32）：按建这个窗口时的设置值定；启动页窗口也一样，它之后会换成产品页，`transparent` 创建后改不了。
        const backdrop = backdropFor(desktopValues.windowBackdrop, {platform: process.platform, release: release(), customFrame: pageControls});
        const win = new BrowserWindow({title: "NeuroBook", url, frame: centered(DEFAULT_SIZE, minimumFrame(customFrame)), sandbox: true, preload: preloadScript(frameKind, backdrop), titleBarStyle: customFrame ? "hiddenInset" : "default", ...(frameKind === DESKTOP_FRAME_NATIVE_CONTROLS ? {trafficLightOffset: TRAFFIC_LIGHT_OFFSET} : {}), transparent: backdrop !== null, navigationRules: JSON.stringify(navigationRules())});
        const id = win.id as WindowId;
        windows.set(id, {win, kind: target.kind === "page" ? "page" : "shell", backdrop});
        adoptWindow(win, id, pageControls);
        if (target.kind === "page") adoptPageWindow(win, id);
        if (backdrop !== null) {
            const problems = applyBackdrop(win.ptr as Pointer | null, backdrop, null);
            log(problems.length === 0 ? `desktop.backdrop.applied window=${String(id)} kind=${backdrop}` : `desktop.backdrop.failed window=${String(id)} kind=${backdrop} ${problems.join("; ")}`);
        }
        win.on("will-close", (event: {response?: {allow: boolean}}) => {
            event.response = {allow: false};
            shell.windows.closeRequested(id);
        });
        win.on("close", () => {
            windows.delete(id);
            sentMaximized.delete(id);
            shell.windows.closed(id);
        });
        win.on("focus", () => shell.windows.focused(id));
        win.webview.on("host-message", (event: unknown) => {
            const message = parse(event);
            if (message === null) return;
            onWindowMessage(id, win, message);
        });
        // Electrobun 的 will-navigate 载荷（2.0.6、2.0.8 都）是 JSON 字符串 `{url, allowed}`（SDK 不替它解析），new-window-open 已由 SDK 解成
        // `{url, isCmdClick, ...}`（解析失败时仍是字符串）；`parse` 两种都收。被导航规则放行的整页导航（同源、启动页）不用处理。
        win.webview.on("will-navigate", (event: unknown) => {
            const detail = parse(event);
            if (detail === null || detail.allowed === true) return;
            routeAway(detail.url, () => undefined);
        });
        // Ctrl 点击链接（SDK 自己的预加载在捕获阶段截下）与 WebView2 的新窗口请求（2.0.8 起 Windows 原生层吞掉弹窗请求后发这个事件，
        // 内嵌页面里的弹窗也走这里）：都发 new-window-open（输出 12）。2.0.6 的 WebView2 导航事件里“按住 Ctrl 就发”这一条 2.0.8 删了，
        // 按住 Ctrl 的 `location` 赋值、表单提交现在按普通导航处理；“按住 Ctrl 的前端路由跳转”两版是否曾被截住没查到，要 Windows 上手测。
        win.webview.on("new-window-open", (event: unknown) => {
            routeAway(parse(event)?.url, (url) => void shell.windows.pageWindowRequested(url));
        });
        return id;
    };

    /**
     * 开机自启的登记（`loginItemPlan`）：按页面交来的值同步，不按缓存与缺省同步（那可能是旧的）。应用标识与通道根在更新器
     * 准备好之后才有，见下面 `loginIdentity`。
     */
    let loginIdentity: {readonly name: string; readonly managed: boolean} | null = null;
    /** 安装事实（输出 34）：取得版本信息与通道根之后算一次，页面就绪时交给窗口。 */
    let installFacts: InstallFacts | null = null;
    /** 桌面快捷方式（输出 33）：只在安装版、缺省状态根的运行里建；`shortcutPrevious` 是本进程里上一次收到的页面值。 */
    let shortcutSync: ShortcutSync | null = null;
    let shortcutPrevious: boolean | null = null;
    /** 终端里的 nbook（输出 41）：生效条件成立时才建；`terminalPrevious` 是本进程里上一次收到的页面值。 */
    let terminalSync: (TerminalCommandSync & {launcherPresent(): boolean}) | null = null;
    let terminalFacts: TerminalCommandFacts | null = null;
    let terminalPrevious: boolean | null = null;
    const syncLoginItem = (openAtLogin: boolean): void => {
        if (loginIdentity === null || !root.ok) return;
        const existing = readLoginItem(loginIdentity.name);
        // 读不出现状时不按“没有登记”行事：开着时可能重复写，关着时会漏删。只记诊断，下次值变化再试。
        if (existing.problem !== null) {
            log(`desktop.login-item.unreadable ${existing.problem}`);
            return;
        }
        const command = `"${launcherExe}"`;
        const plan = loginItemPlan({openAtLogin, managed: loginIdentity.managed, defaultStateRoot: root.source === "default", existing: existing.command, command});
        if (plan.action === "none") {
            if (plan.reason !== null) log(`desktop.login-item.skipped ${plan.reason}`);
            return;
        }
        const failure = changeLoginItem(loginIdentity.name, plan.action === "add" ? command : null);
        log(failure === null ? `desktop.login-item.${plan.action} ${loginIdentity.name}` : `desktop.login-item.failed ${failure}`);
    };

    /**
     * 页面交来的桌面专属设置：与上次相同就不动（几个窗口各交一次）；否则缩放应用到所有产品窗口，关窗去向交给核心，写缓存。开机自启在这次运行
     * 第一次收到页面的值时同步一次，之后随值变化同步。
     */
    let fromPage = false;
    const onDesktopSettings = (values: DesktopSettingValues): void => {
        const first = !fromPage;
        fromPage = true;
        const same = sameDesktopSettings(values, desktopValues);
        if (first || values.openAtLogin !== desktopValues.openAtLogin) syncLoginItem(values.openAtLogin);
        // 第一次收到值、或值变了才判：几个窗口各交一次同样的值不重复起 PowerShell。第一次为关时删掉更新换上后又出现的那个。
        if (shortcutSync !== null && (first || values.desktopShortcut !== shortcutPrevious)) {
            const action = desktopShortcutAction({value: values.desktopShortcut, previous: shortcutPrevious, applies: true});
            if (action !== null) shortcutSync.request(action);
        }
        shortcutPrevious = values.desktopShortcut;
        if (terminalFacts !== null && (first || values.terminalCommand !== terminalPrevious)) {
            // 条件成立但没建出同步（拿不到 LOCALAPPDATA 或通道根）时，按“不处理”记原因，与别的不满足条件一样。
            const plan = terminalCommandPlan({value: values.terminalCommand, previous: terminalPrevious, facts: terminalFacts, launcherPresent: terminalSync?.launcherPresent() ?? false});
            if (plan.skipped !== null) log(`desktop.terminal-command.skipped ${plan.skipped}`);
            if (plan.action !== null) {
                if (terminalSync === null) log("desktop.terminal-command.skipped no LOCALAPPDATA or channel root");
                else terminalSync.request(plan.action);
            }
        }
        terminalPrevious = values.terminalCommand;
        if (same) return;
        if (values.closeLastWindow !== desktopValues.closeLastWindow) shell.setCloseLastWindow(values.closeLastWindow);
        desktopValues = values;
        for (const managed of windows.values()) if (managed.kind === "page") managed.win.setPageZoom(values.zoom);
        void cacheWriter?.write(values);
    };

    /** 窗口按钮（输出 10）：两种窗口都有；关闭与系统的关闭同一条路（输出 14、17）。 */
    const onWindowControl = (id: WindowId, win: BrowserWindow, action: WindowControl): void => {
        switch (action) {
            case "minimize":
                win.minimize();
                return;
            case "toggle-maximize":
                if (win.isMaximized()) win.unmaximize();
                else win.maximize();
                return;
            case "close":
                shell.windows.closeRequested(id);
                return;
        }
    };

    const onWindowMessage = (id: WindowId, win: BrowserWindow, raw: Record<string, unknown>): void => {
        // 窗口关掉之后还可能有排队的消息到达：只处理仍在表里的同一个窗口，不对已关的窗口调原生方法。
        if (windows.get(id)?.win !== win) return;
        // 启动页（壳自己的页面）的两种消息。
        if (raw.type === "shell-ready") {
            if (windows.get(id)?.kind === "shell") render(win, view);
            pushWindowState(id, true);
            return;
        }
        if (raw.type === "action") {
            if (typeof raw.action === "string") shell.startupAction(raw.action as never);
            return;
        }
        // 产品页面的消息：形状在共用的桥模块里校验。
        const message = parsePageMessage(raw);
        if (message === null) return;
        switch (message.type) {
            case "title":
                win.setTitle(message.title === "" ? "NeuroBook" : message.title);
                return;
            case "open-window":
                routeAway(message.url, (url) => void shell.windows.pageWindowRequested(url));
                return;
            case "close-ack":
                shell.windows.pageAcked(id, message.generation);
                return;
            case "close-answer":
                shell.windows.pageAnswered(id, message.generation, message.answer);
                return;
            case "page-ready":
                shell.windows.pageReady(id);
                pushWindowState(id, true);
                if (installFacts !== null) dispatch(win, {type: "install-facts", facts: installFacts});
                // 每次页面就绪都按当前值重设，不依赖 WebView2 的缩放跨整页导航保持。
                win.setPageZoom(desktopValues.zoom);
                return;
            case "desktop-settings":
                onDesktopSettings(message.values);
                return;
            case "window-control":
                onWindowControl(id, win, message.action);
                return;
            case "window-appearance": {
                // 页面的明暗变了：磨砂的底色跟着变。没有磨砂的窗口不理。
                const managed = windows.get(id);
                if (managed?.backdrop === null || managed === undefined) return;
                const problems = setBackdropDark(managed.win.ptr as Pointer | null, message.dark);
                if (problems.length > 0) log(`desktop.backdrop.dark-failed window=${String(id)} ${problems.join("; ")}`);
                return;
            }
            case "window-state-query":
                pushWindowState(id, true);
                return;
            case "open-state-root":
                // 状态根在壳启动时已建出 logs\desktop，一定是目录；打不开只记日志（输出 34）。
                if (root.ok && !Utils.openPath(root.stateRoot)) log(`desktop.state-root.open-failed ${root.stateRoot}`);
                return;
            case "adopt-server":
                void shell.adoptServer({
                    force: message.force === true,
                    ...(message.expectedRunId === undefined ? {} : {expectedRunId: message.expectedRunId}),
                }).then(
                    (result) => {
                        if (windows.get(id)?.win === win) dispatch(win, {type: "adopt-server-result", requestId: message.requestId, result});
                    },
                    (error: unknown) => {
                        const detail = error instanceof Error ? error.message : String(error);
                        log(`desktop.adopt.unhandled-error window=${String(id)} ${detail}`);
                        if (windows.get(id)?.win === win) {
                            dispatch(win, {type: "adopt-server-result", requestId: message.requestId, result: {ok: false, code: "failed", detail}});
                        }
                    },
                );
                return;
            case "page-gone":
                shell.windows.pageGone(id);
                return;
            case "update-choice":
                shell.updates?.choose(message.id, message.choice);
                return;
            case "update-hint-shown":
                shell.updates?.shown(message.id);
                return;
            case "update-check":
                void (shell.updates === null ? Promise.resolve({status: "unavailable" as const}) : shell.updates.checkNow()).then((result) => {
                    if (windows.get(id)?.win !== win) return;
                    shell.windows.claimUpdateHint(id);
                    dispatch(win, {type: "update-check-result", requestId: message.requestId, result});
                });
                return;
        }
    };

    /** 对话框：壳的小窗口，按钮的结果交给 `onAction`；用户直接关掉它算 `onDismiss`。 */
    const openDialog = (key: string, state: unknown, onAction: (action: string) => void, onDismiss: () => void): void => {
        const existing = dialogs.get(key);
        if (existing !== undefined) {
            render(existing, state);
            bringToFront(existing);
            return;
        }
        const win = new BrowserWindow({title: "NeuroBook", url: SHELL_VIEW, frame: centered({width: 480, height: 260}), sandbox: true});
        dialogs.set(key, win);
        adoptWindow(win, key, false);
        let handled = false;
        win.webview.on("host-message", (event: unknown) => {
            const message = parse(event);
            if (message?.type === "shell-ready") render(win, state);
            if (message?.type === "action" && typeof message.action === "string" && !handled) {
                handled = true;
                onAction(message.action);
            }
        });
        win.on("close", () => {
            dialogs.delete(key);
            if (!handled) {
                handled = true;
                onDismiss();
            }
        });
    };
    const closeDialog = (key: string): void => {
        const win = dialogs.get(key);
        dialogs.delete(key);
        win?.close();
    };

    /** 置前窗口：Electrobun（2.0.6、2.0.8 都）的 activate 不还原最小化的窗口，所以先还原。 */
    const bringToFront = (win: BrowserWindow): void => {
        if (win.isMinimized()) win.unminimize();
        win.activate();
    };
    const focusManaged = (id: WindowId): void => {
        const managed = windows.get(id);
        if (managed !== undefined) bringToFront(managed.win);
    };

    const windowPort: WindowPort = {
        open: openManaged,
        load(id, url) {
            const managed = windows.get(id);
            if (managed === undefined) return;
            serverOrigin = new URL(url).origin;
            managed.win.webview.setNavigationRules(navigationRules());
            managed.kind = "page";
            adoptPageWindow(managed.win, id);
            managed.win.webview.loadURL(url);
        },
        commitClose: (id) => windows.get(id)?.win.close(),
        askPage(id, generation, reason: CloseReason) {
            const managed = windows.get(id);
            if (managed !== undefined) dispatch(managed.win, {type: "close-query", generation, reason});
        },
        endAsk(id, generation) {
            const managed = windows.get(id);
            if (managed !== undefined) dispatch(managed.win, {type: "close-end", generation});
        },
        showNotResponding(id) {
            openDialog(`not-responding:${String(id)}`, {kind: "not-responding"}, (action) => {
                closeDialog(`not-responding:${String(id)}`);
                shell.windows.dialogChose(id, action === "force" ? "force" : action === "cancel" ? "cancel" : "wait");
            }, () => shell.windows.dialogChose(id, "wait"));
        },
        closeNotResponding: (id) => closeDialog(`not-responding:${String(id)}`),
        sendNotice(id, notice) {
            const managed = windows.get(id);
            if (managed !== undefined) dispatch(managed.win, {type: "terminal-command-failed", reason: notice.reason, directory: notice.directory});
        },
        sendServerOwnership(id, owned, info) {
            const managed = windows.get(id);
            if (managed !== undefined) {
                dispatch(managed.win, {
                    type: "server-ownership",
                    owned,
                    ...(info === undefined ? {} : {mode: info.mode, targetRunId: info.targetRunId}),
                });
            }
        },
        sendHint(id, hintId, hint) {
            const managed = windows.get(id);
            // 托盘图标显示着，关掉最后一个窗口就会留在后台：页面把“下次打开时安装”换成从托盘退出（desktop-update 输出 6）。
            if (managed !== undefined) dispatch(managed.win, {type: "update-hint", id: hintId, hint, tray: tray !== null});
        },
        endHint(id, hintId) {
            const managed = windows.get(id);
            if (managed !== undefined) dispatch(managed.win, {type: "update-hint-end", id: hintId});
        },
        focus: focusManaged,
        // 链接只经这条派发出壳，从不导航窗口；Windows 的前台限制下窗口可能只在任务栏闪烁（已知限制）。
        sendLink(id, link) {
            const managed = windows.get(id);
            if (managed !== undefined) dispatch(managed.win, {type: "link", link});
        },
    };

    /** 托盘图标；null 是没有显示（不需要，或没建出来）。 */
    let tray: Tray | null = null;
    let trayTooltip = "";
    /** macOS 没有托盘图标：留在后台就是应用留在 Dock 里（没有窗口、点 Dock 图标回来），这里记它此刻该不该这样。 */
    let dockResident = false;
    /**
     * 托盘上的一次操作：先记日志再做。在原生回调里同步执行，不能抛错；开窗、开对话框放到下一轮事件循环，不在回调里操作窗口。
     */
    const onTraySignal = (signal: TraySignal): void => {
        const command = trayCommand(signal);
        log(`desktop.tray.signal ${signal} shown=${String(tray !== null)}`);
        // 菜单开着时图标被删掉（设置改了、开始停止）：之后选的不算。
        if (command === null || tray === null) return;
        setImmediate(() => {
            try {
                if (command === "open") shell.trayOpen();
                else shell.trayQuit();
            } catch (error) {
                log(`desktop.tray.${command}-failed`, error);
            }
        });
    };
    /** 建一个能点的托盘图标；建不出来、或 Windows 上装不上菜单时记诊断、交回 null。 */
    const createTray = (tooltip: string): Tray | null => {
        const windowsMenu = process.platform === "win32";
        const unavailable = windowsMenu ? prepareTrayMenu(trayMenuSource, TRAY_LABELS, (code) => onTraySignal(traySignal(code))) : null;
        if (unavailable !== null) {
            log(`desktop.tray.menu-unavailable ${unavailable}`);
            return null;
        }
        const before = trayWindows();
        const size = Math.round(TRAY_ICON_PX * (Screen.getPrimaryDisplay().scaleFactor || 1));
        const created = new Tray({title: tooltip, image: iconFile, template: false, width: size, height: size});
        if (created.id === 0) {
            log(`desktop.tray.create-failed icon=${iconFile}`);
            return null;
        }
        if (windowsMenu) {
            const problem = adoptTrayWindow(before);
            if (problem !== null) {
                created.remove();
                log(`desktop.tray.menu-unavailable ${problem}`);
                return null;
            }
        } else {
            created.setMenu([{type: "normal", label: TRAY_LABELS.open, action: TRAY_OPEN}, {type: "divider"}, {type: "normal", label: TRAY_LABELS.quit, action: TRAY_QUIT}]);
            created.on("tray-clicked", (event: unknown) => {
                const action = (event as {data?: {action?: unknown}}).data?.action;
                onTraySignal(action === TRAY_OPEN ? "menu-open" : action === TRAY_QUIT ? "menu-quit" : "icon");
            });
        }
        log(`desktop.tray.created size=${String(size)}`);
        return created;
    };
    const setTray = (next: TrayView): void => {
        if (process.platform === "darwin") {
            if (dockResident !== next.visible) log(next.visible ? "desktop.dock.resident" : "desktop.dock.resident-ended");
            dockResident = next.visible;
            return;
        }
        if (!next.visible) {
            if (tray === null) return;
            tray.remove();
            tray = null;
            log("desktop.tray.removed");
            return;
        }
        if (tray !== null) {
            if (trayTooltip !== next.tooltip) tray.setTitle(next.tooltip);
            trayTooltip = next.tooltip;
            return;
        }
        tray = createTray(next.tooltip);
        trayTooltip = next.tooltip;
    };

    let pendingRestartFailure: {readonly detail: string; readonly planned: boolean} | null = null;
    const ports: ShellPorts = {
        windows: windowPort,
        startupView(next) {
            view = next;
            for (const managed of windows.values()) if (managed.kind === "shell") render(managed.win, next);
        },
        askServerExited(exitCode, logDir, background) {
            const state = pendingRestartFailure === null ? {kind: "server-exited", exitCode, logDir, background} : {kind: "restart-failed", detail: pendingRestartFailure.detail, planned: pendingRestartFailure.planned, logDir};
            pendingRestartFailure = null;
            return new Promise((resolve) => {
                openDialog("server-exited", state, (action) => {
                    closeDialog("server-exited");
                    resolve(action === "restart" ? "restart" : "later");
                }, () => resolve("later"));
            });
        },
        tellRestartFailed(detail, planned) {
            pendingRestartFailure = {detail, planned};
        },
        openPath: (path) => void Utils.openPath(path),
        setTray,
        trayShown: () => (process.platform === "darwin" ? dockResident : tray !== null),
        focusWindow: focusManaged,
        showQuitWork(work) {
            // 已开着时 openDialog 重画并置前它。
            openDialog("quit-work", {kind: "quit-work", count: work.count, uncertain: work.uncertain}, (action) => {
                closeDialog("quit-work");
                shell.quitWorkChose(action === "open" ? "open" : action === "quit-anyway" ? "quit" : "cancel");
            }, () => shell.quitWorkChose("cancel"));
        },
        closeQuitWork: () => closeDialog("quit-work"),
        exit(code) {
            log(`exit ${String(code)}`);
            quitAllowed = true;
            // 先删图标：进程结束时 Electrobun 不删，通知区域会留下残影，直到指针划过。
            tray?.remove();
            tray = null;
            Utils.quit(code);
        },
    };

    // macOS 点 Dock 图标：应用在后台、没有窗口时开回一个（托盘“打开”同一条路）。有窗口时系统自己把它带到前台。
    Electrobun.events.on("reopen", () => {
        if (windows.size === 0) setImmediate(() => shell.trayOpen());
    });

    Electrobun.events.on("before-quit", (event: {response?: {allow: boolean}}) => {
        // 取桌面锁之前放行：那时没有服务端与页面，启动时换上要经这里结束进程（desktop-update 输出 8）。
        if (quitAllowed || shell.acceptsQuit) return;
        event.response = {allow: false};
        // SDK 只在这个同步段里看应答；发起关闭（询问页面、关启动页）放到下一轮事件循环，不在它的退出流程里操作窗口。
        setImmediate(() => shell.windows.quitRequested());
    });

    if (process.platform === "darwin") ApplicationMenu.setApplicationMenu(macApplicationMenu());

    const env = {...process.env};
    const local = await readLocalInfo();
    const updates = await desktopUpdates(local);
    // 开机自启的值名是应用标识（测试标识不碰正式安装的项）；安装版才登记（通道根取得到）。
    const localInfo = local.info;
    const installed = isInstalledRun({channel: localInfo.channel, portable: root.ok && root.portable, channelRoot: updates?.channelRoot ?? null, execPath: process.execPath, platform: process.platform});
    loginIdentity = localInfo.identifier === "" ? null : {name: localInfo.identifier, managed: installed};
    terminalFacts = {platform: process.platform, installed, defaultStateRoot: root.ok && root.source === "default", official: localInfo.identifier === OFFICIAL_DESKTOP_IDENTIFIER};
    const terminalSupported = terminalCommandUnsupported(terminalFacts) === null;
    if (root.ok) installFacts = {installed, defaultStateRoot: root.source === "default", terminalCommand: terminalSupported, stateRoot: root.stateRoot};
    if (process.platform === "win32" && installed && root.ok && root.source === "default") {
        shortcutSync = createShortcutSync(createWindowsShortcutPort(shortcutFileName(localInfo.name, localInfo.channel), process.execPath), log);
    }
    const localAppData = process.env.LOCALAPPDATA;
    const terminalChannelRoot = updates?.channelRoot ?? null;
    if (terminalSupported && root.ok && terminalChannelRoot !== null && localAppData !== undefined && localAppData !== "") {
        const directory = join(root.stateRoot, "bin");
        const port = createWindowsTerminalCommandPort({directory, scripts: launcherScripts({channelRoot: terminalChannelRoot, localAppData, resolve: realPathOr})});
        terminalSync = {
            ...createTerminalCommandSync(port, {
                directory,
                expand: (text) => expandEnvironment(text, process.env),
                report: log,
                onFailure: (reason) => shell.noticeTerminalCommandFailed(reason, directory),
            }),
            launcherPresent: port.launcherPresent,
        };
    }
    log(`install-facts ${JSON.stringify(installFacts)}`);
    log(`update setup=${updates === undefined ? "none" : `channelRoot=${String(updates.channelRoot)} local=${updates.updater.local.version}/${updates.updater.local.hash}`}`);
    shell = new DesktopShell({
        root,
        version: PRODUCT_VERSION,
        server: {bun: process.execPath, entry: join(payload, "server", "main.js"), webRoot: join(payload, "web"), env},
        ports,
        clock: systemClock,
        report: log,
        updates,
        closeLastWindow: desktopValues.closeLastWindow,
        ...(shortcutSync === null ? {} : {shortcuts: shortcutSync}),
        ...(terminalSync === null ? {} : {terminalCommand: terminalSync}),
        initialLink: launchLink(),
    });
    // macOS：壳建好之前到的 `open-url` 交给它，之后的直接交。
    openUrlSink = (link) => shell.openLink(link);
    for (const link of openUrlEarly) shell.openLink(link);
    openUrlEarly = [];
    // `run()` 的第一步同步开出第一个窗口；协议登记（异步 spawn `reg`）排在它之后，不挡窗口显示。
    const running = shell.run();
    if (registersUrlScheme({platform: process.platform, installed, identifier: localInfo.identifier})) {
        void registerUrlScheme(launcherExe).then((problem) => log(problem === null ? "desktop.url-scheme.registered" : `desktop.url-scheme.failed ${problem}`));
    }
    await running;

    /** 输出 11：先拦住全部（`^*`），再放行启动页与当前服务端的精确来源；最后匹配到的那条生效。 */
    function navigationRules(): string[] {
        return serverOrigin === null ? ["^*", "views://*"] : ["^*", "views://*", `${serverOrigin}/*`];
    }
}

/**
 * macOS 的应用菜单（输出 35）：没有它，WKWebView 里的复制、粘贴、全选等系统快捷键不生效，Cmd+Q、Cmd+W、Cmd+H 也没有着落。
 * 条目都是系统的角色（`role`），标签由系统按语言给；只有“编辑”“窗口”两个分组名没有角色可借，写中文（壳没有页面的文字目录）。
 * 撤销与重做也在：页面里的编辑器自己处理 Cmd+Z 的按键，页面不处理时才落到系统的撤销。退出走系统的 terminate，经
 * `before-quit` 回到关闭流程；关闭窗口（Cmd+W）经 `will-close` 回到关闭前询问。
 */
function macApplicationMenu(): Parameters<typeof ApplicationMenu.setApplicationMenu>[0] {
    return [
        {label: "NeuroBook", submenu: [{role: "hide"}, {role: "hideOthers"}, {role: "showAll"}, {type: "separator"}, {role: "quit"}]},
        {label: "编辑", submenu: [{role: "undo"}, {role: "redo"}, {type: "separator"}, {role: "cut"}, {role: "copy"}, {role: "paste"}, {role: "pasteAndMatchStyle"}, {role: "delete"}, {role: "selectAll"}]},
        {label: "窗口", submenu: [{role: "minimize"}, {role: "zoom"}, {role: "toggleFullScreen"}, {type: "separator"}, {role: "close"}]},
    ];
}

/** 在主显示器的工作区里居中（输出 10）；`minimum` 是外框的下限，只有产品窗口与启动页传。规则在核心的 `centeredFrame`。 */
function centered(size: Size, minimum?: Size): {x: number; y: number; width: number; height: number} {
    return centeredFrame(Screen.getPrimaryDisplay().workArea, size, minimum);
}

void main().catch((error: unknown) => {
    log("fatal", error);
    Utils.quit(1);
});
