/**
 * 桌面壳的流程（docs/specs/runtime/desktop-shell.md 输出 1 到 24、28 到 31）：取桌面锁 → 问状态根上的服务端 → 拉起或连接 →
 * 开窗 → 关窗 → 停止 → 放锁退出；设置为 `tray` 时关掉最后一个窗口之后留在后台，由托盘菜单打开或退出。只依赖端口与时钟，Electrobun 的适配层（`packages/neuro-book/desktop/`）实现端口、把窗口事件送进来。
 *
 * 启动页与对话框都是壳自己的小窗口，开着时壳照常应答锁上的请求、计时与收页面的回答（审查过：系统消息框会同步阻塞主线程）。
 *
 * 更新（docs/specs/runtime/desktop-update.md）：取桌面锁之前先换上（`applyAtStartup`）、登记在用这份安装（共享锁，到进程退出）；
 * 取锁之后对账；进入运行中启动更新控制器，进入停止中封住它，放锁之前关掉它（`update.ts` 的模块头）。退出请求只在取桌面锁
 * 之前放行（`acceptsQuit`）：更新器换上时要经正常的退出流程结束进程。
 */

import {existsSync} from "node:fs";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {RESTART_EXIT_CODE} from "@notnotype/nb-host/server";
import type {ClaimResult} from "@notnotype/nb-host/server";
import {Value} from "typebox/value";

import {queryNeuroBook, requestNeuroBookStop} from "../server/instance";
import type {StopRequestReply} from "../server/instance";
import {writeRestartMarker} from "../server/restart-marker";
import {isAppLinkCandidate} from "../shared/desktop-bridge";
import type {AdoptServerResult, CloseLastWindow} from "../shared/desktop-bridge";
import {RunningWorkReportSchema} from "../shared/running-work";
import {decideConnection} from "./connect";
import {at} from "./deadline";
import type {DeadlineClock} from "./deadline";
import {acquireDesktopLock, askRunningShell} from "./lock";
import {startOwnedServer} from "./owned-server";
import type {OwnedServer, OwnedServerOptions} from "./owned-server";
import type {DesktopStateRoot} from "./state-root";
import {checkRunningWork, trayView} from "./tray";
import type {TrayView, WorkCheck} from "./tray";
import {isNewer, UpdateController} from "./update";
import type {UpdateMode} from "./update";
import {acquireInstallUse, applyAtStartup, fileUpdateState, reconcileAtStartup} from "./update-install";
import type {UpdaterPort, UpdateStatePort} from "./update-install";
import {WindowCoordinator} from "./windows";
import type {WindowPort} from "./windows";

/** 启动页显示什么（输出 3、4、5、19、23、24）；`actions` 是可点的按钮。 */
export type StartupView =
    | {readonly kind: "starting"}
    | {readonly kind: "waiting-instance"; readonly status: "starting" | "stopping"}
    | {readonly kind: "waiting-close"}
    | {readonly kind: "waiting-exit"}
    | {readonly kind: "updating"; readonly version: string}
    | {readonly kind: "unclean-stop"; readonly logDir: string}
    | {readonly kind: "error"; readonly reason: StartupError; readonly detail: string; readonly actions: ReadonlyArray<StartupAction>};

export type StartupError =
    | "portable-unwritable"
    | "state-root-relative"
    | "version-mismatch-shell"
    | "shell-unresponsive"
    | "version-mismatch-server"
    | "version-mismatch-work"
    | "stop-server-failed"
    | "not-product"
    | "server-unresponsive"
    | "wait-timeout"
    | "server-failed"
    | "lock-failed"
    | "install-busy";
export type StartupAction = "retry" | "exit" | "open-logs" | "continue" | "stop-server" | "force-stop-server";

export interface ShellPorts {
    readonly windows: WindowPort;
    /** 让所有显示启动页的窗口显示这个状态。 */
    startupView(view: StartupView): void;
    /**
     * 自有服务端意外退出（输出 21）：在壳的对话框里问，交回用户的选择。`background` 为真时此刻没有窗口（输出 31），正文说
     * “现在没有打开的窗口”而不是“窗口保持离线”。
     */
    askServerExited(exitCode: number | null, logDir: string, background: boolean): Promise<"restart" | "later">;
    /**
     * 重新启动失败时在同一个对话框里说明，用户关掉为止。`planned` 为真是服务端为说好的重启（输出 36）退出之后的重新拉起失败：
     * 标题改成“NeuroBook 重启没有成功”，不是用户点“重新启动服务”那一次。
     */
    tellRestartFailed(detail: string, planned: boolean): void;
    openPath(path: string): void;
    /**
     * 托盘图标（输出 28）：`visible` 为真时显示（还没有就建），为假时删掉；提示文字变了就换。同样的值可能再来。
     */
    setTray(view: TrayView): void;
    /** 托盘图标此刻是不是真的显示着：建不出来时为假，协调器按没有托盘处理（输出 29）。 */
    trayShown(): boolean;
    /** 托盘“打开”置前这个窗口：最小化的先还原。 */
    focusWindow(id: number): void;
    /**
     * 托盘退出遇到在跑的工作或取不到（输出 30）：显示壳的“有工作在跑”对话框，已开着时置前它。选择经
     * `DesktopShell.quitWorkChose` 交回，关掉对话框（X）交回 `"cancel"`。
     */
    showQuitWork(work: WorkCheck): void;
    /** 这次托盘退出作废（开出了窗口、进入停止中）：关掉“有工作在跑”对话框，不交回选择。 */
    closeQuitWork(): void;
    /** 进程退出：之前已放下锁。适配层先删掉托盘图标再退出。 */
    exit(code: number): void;
}

export interface ShellOptions {
    readonly root: DesktopStateRoot;
    readonly version: string;
    readonly server: Omit<OwnedServerOptions, "stateRoot" | "ports" | "report" | "clock">;
    readonly ports: ShellPorts;
    readonly clock: DeadlineClock;
    /**
     * 诊断出口（适配层写进 `logs/desktop/shell.log`）：失败时第二个参数是 Error；`desktop.server.ready`、`desktop.server.stopped`、
     * `desktop.server.exited` 这类记录事实的条目是 `key=value` 的文字，发布流水线的冒烟按它们判断服务端有没有有序以 0 停止。
     */
    readonly report: (event: string, error: unknown) => void;
    /** 没有更新器的构建（开发构建）不给。 */
    readonly updates?: ShellUpdates;
    /** 设置“关掉最后一个窗口时”在页面交来值之前用的值（壳的缓存）；缺省 `quit`。 */
    readonly closeLastWindow?: CloseLastWindow;
    /** 托盘退出取在跑的工作；缺省向服务端的宿主接口取（`checkRunningWork`）。 */
    readonly runningWork?: (serverUrl: string) => Promise<WorkCheck>;
    /**
     * 桌面快捷方式的同步（输出 33，`desktop-shortcut.ts`）：只在安装版、缺省状态根的运行里给。进入停止中时封住、开始收尾，
     * 放桌面锁之前等它结束：下一个壳取到锁时，旧壳不会还有一次删、建在做。
     */
    readonly shortcuts?: {close(deadlineMs: number): Promise<void>};
    /** “在终端里使用 nbook”的同步（输出 41，`terminal-command.ts`）：给的条件同 `shortcuts`，另要求正式标识；收尾的规则相同。 */
    readonly terminalCommand?: {close(deadlineMs: number): Promise<void>};
    /**
     * 启动时系统交来的外部链接（Windows 的启动参数，`linkFromArgv`），没有为 null。取到桌面锁就交给协调器；锁在别的壳手里就
     * 经 `open-link` 转交，转交前一直留着，包括等对方关闭、等对方停止的几轮（输出 3）。
     */
    readonly initialLink?: string | null;
}

/** 停止时桌面快捷方式与“终端里的 nbook”在做的那一次至多各等多久（输出 33、41）。 */
const SHORTCUT_DEADLINE_MS = 5_000;

/** 托盘退出的进行状态：取工作中，或“有工作在跑”对话框开着。对象本身当作这一次的标识，作废时换掉。 */
type TrayQuit = {readonly phase: "checking"} | {readonly phase: "dialog"; readonly work: WorkCheck};

export interface ShellUpdates {
    readonly updater: UpdaterPort;
    /** 受管安装的通道根（更新器的 `%LOCALAPPDATA%\<identifier>\<channel>\`）；不是受管安装（便携、开发构建）时 null，不建安装级文件。 */
    readonly channelRoot: string | null;
    readonly openDownloadPage: () => void;
    /** 共享锁拿不到时等多久（缺省 30 秒）。 */
    readonly installWaitMs?: number;
}

/** 等待已有实例或旧壳的截止（输出 3、4）。 */
const WAIT_MS = 60_000;
const POLL_MS = 1_000;
/** 托盘“退出”之后页面还没回答，过多久把那个窗口置前（输出 30）。 */
const SURFACE_QUIT_MS = 1_000;
/** “没有正常停止”的记录（输出 19）。 */
const UNCLEAN_MARKER = "unclean-stop.json";

interface AttachedExternalTarget {
    readonly stateRoot: string;
    readonly runId: string | null;
    readonly pid: number;
    readonly version: string;
    readonly host: string;
    readonly ports: {readonly http: number; readonly rpc: number};
    readonly origin: string;
}

interface PendingAdoptHandover {
    readonly runId: string | null;
    readonly host: string;
    readonly ports: {readonly http: number; readonly rpc: number};
    readonly origin: string;
}

export class DesktopShell {
    readonly #options: ShellOptions;
    readonly #coordinator: WindowCoordinator;
    #lock: Extract<ClaimResult<Record<string, never>>, {ok: true}>["claim"] | null = null;
    /**
     * 壳拥有的服务端：拉起（含重新启动）时在创建租约的同一个同步段里登记，停止路径随时都能取到还在拉起中的那一个。拉起它的
     * 续体等完 `started` 之后核对它还是不是这一个（`#isCurrent`）、壳是否已开始停止，不是就不再登记或重试。
     */
    #server: OwnedServer | null = null;
    #lastHost: string | undefined;
    #lastPorts: {http: number; rpc: number} | undefined;
    #startupAction: ((action: StartupAction) => void) | null = null;
    /** 启动作废（启动中关掉了最后一个窗口，输出 23）或已开始退出。 */
    #finishing = false;
    #shortcutsClosed: Promise<void> | null = null;
    /** 这次启动本来要换上、但终端里的 `nbook` 在用安装：控制器进入运行中后通知（desktop-update 输出 12）。值是版本。 */
    #deferredByTerminal: string | undefined;
    /** 取到桌面锁之后为真：从此退出请求一律交给协调器询问（`acceptsQuit`）。 */
    #locked = false;
    /** 在用这份安装的登记（共享锁）；放桌面锁之后才放。 */
    #installUse: {release(): void} | null = null;
    #updates: UpdateController | null = null;
    /**
     * 还在进行的启动时换上（`applyAtStartup`）或启动对账（`reconcileAtStartup`）：它们在锁下读写状态文件，放锁之前要等它们
     * 结算（单写者，`update-install.ts` 的模块头）。两者都不等用户操作，很快结算；等用户点按钮的启动错误不在内，否则从错误页
     * 点“退出”会等自己。
     */
    #updateStartupStep: Promise<unknown> = Promise.resolve();
    #closeLastWindow: CloseLastWindow;
    /** 自有服务端就绪过、还没在意外退出后选“稍后”：托盘图标的前提（输出 28）。 */
    #owned = false;
    /** 自有服务端的地址：托盘退出向它取在跑的工作。 */
    #serverUrl: string | null = null;
    /** 当前附着的外部同版本服务端快照（含 `runId`、`pid`、主机与端口）：末窗停服与两阶段强制接管只认被确认的那一代。 */
    #attachedTarget: AttachedExternalTarget | null = null;
    /** 第一轮 `adoptServer({force: false})` 收到 `work-running` 时锁定的目标代次；第二轮 `force: true` 必须与它一致。 */
    #confirmedAdoptTarget: AttachedExternalTarget | null = null;
    /** 接管已停掉外部服务、尚未成功拉起桌面自有服务期间保留的交接信息（供端口被占后重试，保留原主机端口与 `restartedFrom`）。 */
    #pendingHandover: PendingAdoptHandover | null = null;
    #adopting: Promise<AdoptServerResult> | null = null;
    #windowCount = 0;
    #trayQuit: TrayQuit | null = null;
    /** 取消还没到时的“把等回答的窗口置前”（`#surfaceQuitQuestion`）。 */
    #cancelSurface: () => void = () => undefined;
    /** 上一次交给适配层的托盘视图，相同就不再交。 */
    #lastTrayView: TrayView | null = null;
    /**
     * 取到桌面锁之前拿到的外部链接：`#takeLock` 的每一轮都带着它去问对方，取到锁时才交给协调器（挂起或派发）。只留最后一个。
     * 版本不同、对方没有响应时它随启动页的错误一起丢掉（输出 3 的已知限制）。
     */
    #link: string | null;

    constructor(options: ShellOptions) {
        this.#options = options;
        this.#link = options.initialLink !== undefined && options.initialLink !== null && isAppLinkCandidate(options.initialLink) ? options.initialLink : null;
        this.#closeLastWindow = options.closeLastWindow ?? "quit";
        this.#coordinator = new WindowCoordinator({
            port: options.ports.windows,
            clock: options.clock,
            onQuit: (context) => void this.#stopAndExit(context?.externalTargetRunId),
            onAllClosed: () => void this.#allClosed(),
            closeLastWindow: () => this.#closeLastWindow,
            trayShown: () => options.ports.trayShown(),
            onWindowsChanged: (count) => this.#windowsChanged(count),
            report: this.#options.report,
        });
    }

    /** 页面交来的设置“关掉最后一个窗口时”（适配层在收到桌面设置时调用）。 */
    setCloseLastWindow(mode: CloseLastWindow): void {
        this.#closeLastWindow = mode;
        this.#refreshTray();
    }

    /**
     * 壳建好之后来的外部链接（macOS 的 `open-url`；系统把它交给已运行的应用，不经桌面锁）。还没取到桌面锁时留给 `#takeLock`，
     * 取到之后交协调器；停止中或关闭进行中协调器不收，记一条。
     */
    openLink(link: string): void {
        if (!isAppLinkCandidate(link)) {
            this.#options.report("desktop.link.rejected", `length=${String(link.length)}`);
            return;
        }
        if (!this.#locked) {
            if (this.#link !== null) this.#options.report("desktop.link.replaced", `dropped-length=${String(this.#link.length)}`);
            this.#link = link;
            return;
        }
        const delivery = this.#coordinator.deliverLink(link);
        if (!delivery.ok) this.#options.report("desktop.link.dropped", `reason=${delivery.code} length=${String(link.length)}`);
    }

    /** 取锁阶段留着的链接不再有机会送出（对方版本不同、没有应答，只剩错误页）：丢掉并记一条，只记原因与长度。 */
    #dropHeldLink(reason: string): void {
        const link = this.#link;
        if (link === null) return;
        this.#link = null;
        this.#options.report("desktop.link.dropped", `reason=${reason} length=${String(link.length)}`);
    }

    /** 托盘的“打开”（左键点图标或菜单项，输出 30）：作废进行中的托盘退出，再置前或开窗。每次都记结果，真机上据此看卡在哪一步。 */
    trayOpen(): void {
        this.#voidTrayQuit();
        const result = this.#coordinator.openFromTray();
        this.#options.report("desktop.tray.open", result === null ? `refused stopping=${String(this.#coordinator.stopping)} windows=${String(this.#windowCount)}` : "focus" in result ? `focus window=${String(result.focus)}` : `opened window=${String(result.opened)}`);
        if (result !== null && "focus" in result) this.#options.ports.focusWindow(result.focus);
    }

    /**
     * 托盘菜单的“退出”（输出 30）：有窗口时是应用级退出；没有窗口、服务端已意外退出时直接退出；否则先取在跑的工作。取的
     * 过程中再点不理，对话框开着时再点把它置前。每次都记走了哪一支。
     */
    trayQuit(): void {
        const branch = (name: string): void => this.#options.report("desktop.tray.quit", `${name} windows=${String(this.#windowCount)}`);
        const current = this.#trayQuit;
        if (current?.phase === "checking") return branch("already-checking");
        if (current?.phase === "dialog") {
            branch("dialog-open");
            this.#options.ports.showQuitWork(current.work);
            return;
        }
        const result = this.#coordinator.quitFromTray();
        if (result === "quitting") this.#surfaceQuitQuestion();
        if (result !== "check-work") return branch(result);
        if (this.#server === null || this.#serverUrl === null) {
            branch("server-gone");
            this.#coordinator.quitRequested();
            return;
        }
        branch("check-work");
        void this.#checkWorkThenQuit(this.#serverUrl);
    }

    /**
     * 托盘“退出”之后页面要问用户（未保存的内容、在跑的工作）时，窗口可能最小化着或被别的程序挡着，用户只看到“点了退出没反应”：
     * 过一会儿还没回答就把它置前。不立刻置前，免得不用问的窗口在关掉之前闪一下。
     */
    #surfaceQuitQuestion(): void {
        this.#cancelSurface();
        this.#cancelSurface = at(this.#options.clock, this.#options.clock.now() + SURFACE_QUIT_MS, () => {
            const waiting = this.#coordinator.quitAwaiting;
            if (waiting === null) return;
            this.#options.report("desktop.tray.quit", `waiting-for-answer window=${String(waiting)}`);
            this.#options.ports.focusWindow(waiting);
        });
    }

    /** “有工作在跑”对话框里的选择；对话框已因作废关掉时不理。 */
    quitWorkChose(choice: "cancel" | "open" | "quit"): void {
        if (this.#trayQuit?.phase !== "dialog") return;
        this.#trayQuit = null;
        this.#options.ports.closeQuitWork();
        if (choice === "open") this.trayOpen();
        else if (choice === "quit" && this.#windowCount === 0) this.#coordinator.quitRequested();
    }

    async #checkWorkThenQuit(serverUrl: string): Promise<void> {
        const checking: TrayQuit = {phase: "checking"};
        this.#trayQuit = checking;
        this.#refreshTray();
        const runningWork = this.#options.runningWork ?? ((url: string) => checkRunningWork(url, {clock: this.#options.clock, report: this.#options.report}));
        const work = await runningWork(serverUrl);
        this.#options.report("desktop.tray.quit-check", `count=${String(work.count)} uncertain=${String(work.uncertain)} voided=${String(this.#trayQuit !== checking)}`);
        // 取的过程中点了“打开”、开窗转交开出了窗口或进入了停止中：这次退出已作废。
        if (this.#trayQuit !== checking) return;
        this.#trayQuit = null;
        this.#refreshTray();
        if (this.#windowCount > 0 || this.#coordinator.stopping) return;
        // 取的过程中服务端意外退出了：没有工作可中断，与一开始就退出了一样直接退出（输出 30）。
        if (this.#server === null) {
            this.#coordinator.quitRequested();
            return;
        }
        if (work.count === 0 && !work.uncertain) {
            this.#coordinator.quitRequested();
            return;
        }
        this.#trayQuit = {phase: "dialog", work};
        this.#options.ports.showQuitWork(work);
    }

    /** 作废进行中的托盘退出：取工作的结果回来后不再用，对话框关掉。 */
    #voidTrayQuit(): void {
        const current = this.#trayQuit;
        if (current === null) return;
        this.#trayQuit = null;
        if (current.phase === "dialog") this.#options.ports.closeQuitWork();
        this.#refreshTray();
    }

    #windowsChanged(count: number): void {
        this.#windowCount = count;
        if (count > 0) this.#voidTrayQuit();
        this.#refreshTray();
    }

    #refreshTray(): void {
        const view = trayView({
            owned: this.#owned,
            mode: this.#closeLastWindow,
            stopping: this.#coordinator.stopping || this.#finishing,
            windows: this.#windowCount,
            checking: this.#trayQuit?.phase === "checking",
        });
        const previous = this.#lastTrayView;
        if (previous !== null && previous.visible === view.visible && previous.tooltip === view.tooltip) return;
        this.#lastTrayView = view;
        this.#options.ports.setTray(view);
    }

    get windows(): WindowCoordinator {
        return this.#coordinator;
    }

    /** 更新控制器：页面交回的选择与“已显示”交给它。进入运行中之前是 null。 */
    get updates(): UpdateController | null {
        return this.#updates;
    }

    /**
     * 框架的退出请求能不能直接放行：取桌面锁之前可以（那时没有服务端、没有页面；换上时更新器要经它结束进程），之后一律否决、
     * 交给协调器询问（输出 19）。
     */
    get acceptsQuit(): boolean {
        return !this.#locked;
    }

    /** 启动页或对话框上的按钮。 */
    startupAction(action: StartupAction): void {
        this.#startupAction?.(action);
    }

    async run(): Promise<void> {
        const root = this.#options.root;
        this.#coordinator.openWindow();
        if (!root.ok) {
            await this.#fail(root.reason === "env-relative" ? "state-root-relative" : "portable-unwritable", root.path, ["exit"]);
            return;
        }
        if (!(await this.#prepareInstall(root.source))) return;
        if (!(await this.#takeLock(root.stateRoot))) return;
        await this.#setUpUpdates(root.source);
        if (this.#finishing) return;
        await this.#noticeUncleanStop(root.stateRoot);
        if (this.#finishing) return;
        await this.#connect(root.stateRoot);
    }

    /** 取桌面锁；被同版本的壳持有时转交后退出（交回 false）。 */
    async #takeLock(stateRoot: string): Promise<boolean> {
        let waitedSince: number | null = null;
        // 显示“正在确认关闭”期间用户点了“退出”（输出 3、场景 5）。按钮在等待的任何时刻都可能来，包括一次询问还没返回时，
        // 所以从进入这个状态起一直接着，每次 await 之后都看它。
        let exitWhileClosing = false;
        let wakeClosingPoll: (() => void) | null = null;
        /** 离开“正在确认关闭”：不再由它接按钮（之后的错误页由 `#fail` 自己接）。 */
        const leaveClosing = (): void => {
            this.#startupAction = null;
        };
        for (;;) {
            if (this.#finishing) return false;
            if (exitWhileClosing) {
                this.#exit(0);
                return false;
            }
            const claimed = await acquireDesktopLock({stateRoot, version: this.#options.version, report: this.#options.report, onOpenWindow: () => this.#coordinator.openWindowRequested(), onOpenLink: (link) => this.#coordinator.deliverLink(link)});
            if (claimed.ok) {
                this.#locked = true;
                leaveClosing();
                if (this.#finishing || exitWhileClosing) {
                    // 取锁的同时已决定退出：放下刚取到的锁再走。
                    await claimed.claim.release();
                    if (!this.#finishing) this.#exit(0);
                    return false;
                }
                this.#lock = claimed.claim;
                // 自己成了持有者：启动时带来（或等对方停止、关闭期间留着）的链接交给协调器，它挂到第一个页面窗口就绪。
                const link = this.#link;
                this.#link = null;
                if (link !== null) {
                    const delivery = this.#coordinator.deliverLink(link);
                    if (!delivery.ok) this.#options.report("desktop.link.dropped", `reason=${delivery.code} length=${String(link.length)}`);
                }
                return true;
            }
            if (claimed.reason !== "running") {
                leaveClosing();
                // 取锁在途时用户已点了“退出”：不再转成错误页让他再点一次。
                if (this.#finishing) return false;
                if (exitWhileClosing) {
                    this.#exit(0);
                    return false;
                }
                const action = await this.#fail(claimed.reason === "unresponsive" ? "shell-unresponsive" : "lock-failed", claimed.detail, ["retry", "exit"]);
                if (action !== "retry") return false;
                continue;
            }
            const answer = await askRunningShell(stateRoot, this.#options.version, this.#link);
            if (this.#finishing) return false;
            if (exitWhileClosing) continue;
            if (answer.kind !== "closing" && answer.kind !== "lock-free") leaveClosing();
            switch (answer.kind) {
                case "handed-off":
                    this.#exit(0);
                    return false;
                case "lock-free":
                    continue;
                case "closing":
                    this.#options.ports.startupView({kind: "waiting-close"});
                    waitedSince = null;
                    this.#startupAction = (action) => {
                        if (action !== "exit") return;
                        exitWhileClosing = true;
                        wakeClosingPoll?.();
                    };
                    await new Promise<void>((resolve) => {
                        const cancel = at(this.#options.clock, this.#options.clock.now() + POLL_MS, resolve);
                        wakeClosingPoll = () => {
                            cancel();
                            resolve();
                        };
                    });
                    wakeClosingPoll = null;
                    continue;
                case "stopping":
                    this.#options.ports.startupView({kind: "waiting-exit"});
                    waitedSince ??= this.#options.clock.now();
                    if (this.#options.clock.now() - waitedSince > WAIT_MS) {
                        const action = await this.#fail("wait-timeout", "上一个 NeuroBook 在 60 秒内没有退出", ["retry", "exit"]);
                        if (action !== "retry") return false;
                        waitedSince = null;
                        continue;
                    }
                    await this.#sleep(POLL_MS);
                    continue;
                case "version-mismatch":
                    this.#dropHeldLink("version-mismatch");
                    await this.#fail("version-mismatch-shell", answer.running, ["exit"]);
                    return false;
                case "unresponsive":
                    this.#dropHeldLink("unresponsive");
                    await this.#fail("shell-unresponsive", answer.detail, ["exit"]);
                    return false;
            }
        }
    }

    /** 自动更新只在受管安装、没设 `NBOOK_STATE_ROOT` 时（便携标记与环境变量都没有，状态根取缺省）。 */
    #autoUpdates(source: "env" | "portable" | "default"): {readonly channelRoot: string; readonly state: UpdateStatePort} | null {
        const channelRoot = this.#options.updates?.channelRoot ?? null;
        if (channelRoot === null || source !== "default") return null;
        return {channelRoot, state: fileUpdateState(channelRoot, this.#options.report)};
    }

    /**
     * 取桌面锁之前（desktop-update 输出 8）：`auto` 模式先看要不要换上；受管安装再登记在用（共享锁）。共享锁拿不到说明别人
     * 正在发起换上，等至多 30 秒，还拿不到就报启动错误（不无锁启动）。交回 false 时这次启动到此为止（在换上或用户点了退出）。
     */
    async #prepareInstall(source: "env" | "portable" | "default"): Promise<boolean> {
        const updates = this.#options.updates;
        const channelRoot = updates?.channelRoot ?? null;
        if (updates === undefined || channelRoot === null) return true;
        const auto = this.#autoUpdates(source);
        if (auto !== null) {
            const applying = applyAtStartup({
                channelRoot,
                updater: updates.updater,
                state: auto.state,
                newer: isNewer,
                now: () => this.#options.clock.now(),
                // 启动中关掉了启动页（输出 23）：这次启动已作废，还没交给更新器的就不再交。
                cancelled: () => this.#finishing,
                onApplying: (version) => this.#options.ports.startupView({kind: "updating", version}),
                onDeferredByTerminal: (version) => {
                    this.#deferredByTerminal = version;
                },
                report: this.#options.report,
            });
            this.#updateStartupStep = applying;
            const outcome = await applying;
            if (outcome === "exiting") {
                // 更新器正在结束这个进程，由它启动新版本接着完成这次启动；壳什么都不再做。
                this.#finishing = true;
                return false;
            }
        }
        for (;;) {
            if (this.#finishing) return false;
            const lease = await acquireInstallUse({channelRoot, clock: this.#options.clock, waitMs: updates.installWaitMs, report: this.#options.report});
            if (this.#finishing) {
                lease?.release();
                return false;
            }
            if (lease !== null) {
                this.#installUse = lease;
                return true;
            }
            const action = await this.#fail("install-busy", "", ["retry", "exit"]);
            if (action !== "retry") return false;
        }
    }

    /** 取桌面锁之后：`auto` 模式对账（单写者从这里开始），再建更新控制器，进入运行中时启动。 */
    async #setUpUpdates(source: "env" | "portable" | "default"): Promise<void> {
        const updates = this.#options.updates;
        if (updates === undefined) return;
        const auto = this.#autoUpdates(source);
        let mode: UpdateMode = {kind: "notify-only", envRoot: source === "env"};
        if (auto !== null) {
            const reconciling = reconcileAtStartup(auto.state, updates.updater, this.#options.clock.now(), this.#options.report);
            this.#updateStartupStep = reconciling;
            mode = {kind: "auto", state: auto.state, initial: await reconciling};
        }
        // 对账期间已开始退出：放锁之后不能再有写状态文件的控制器。
        if (this.#finishing) return;
        this.#updates = new UpdateController({
            mode,
            updater: updates.updater,
            clock: this.#options.clock,
            onHint: (current, endPrevious) => this.#coordinator.setUpdateHint(current, endPrevious),
            openDownloadPage: updates.openDownloadPage,
            ...(this.#deferredByTerminal === undefined ? {} : {deferredByTerminal: this.#deferredByTerminal}),
            report: this.#options.report,
        });
    }

    async #noticeUncleanStop(stateRoot: string): Promise<void> {
        const logDir = join(stateRoot, "logs", "desktop");
        const marker = join(logDir, UNCLEAN_MARKER);
        if (!existsSync(marker)) return;
        for (;;) {
            this.#options.ports.startupView({kind: "unclean-stop", logDir});
            const action = await this.#waitAction();
            if (action === "open-logs") {
                this.#options.ports.openPath(logDir);
                continue;
            }
            break;
        }
        await rm(marker, {force: true});
    }

    async #connect(stateRoot: string): Promise<void> {
        let waitedSince: number | null = null;
        for (;;) {
            if (this.#finishing) return;
            const decision = decideConnection(await queryNeuroBook(stateRoot), this.#options.version);
            if (decision.kind === "connect") {
                const endpoint = parseInstanceEndpoint(decision.url, decision.instance.rpcUrl);
                const liveRunId = typeof decision.instance.runId === "string" && decision.instance.runId.length > 0 ? decision.instance.runId : null;
                if (endpoint !== null) {
                    this.#lastHost = endpoint.host;
                    this.#lastPorts = endpoint.ports;
                    this.#attachedTarget = {
                        stateRoot,
                        runId: liveRunId,
                        pid: decision.instance.pid,
                        version: decision.instance.version,
                        host: endpoint.host,
                        ports: endpoint.ports,
                        origin: endpoint.origin,
                    };
                }
                this.#confirmedAdoptTarget = null;
                this.#pendingHandover = null;
                this.#lock?.publish({url: null, rpcUrl: null, extra: {}});
                this.#coordinator.serverReady(decision.url, false, liveRunId);
                this.#updates?.start();
                return;
            }
            if (decision.kind === "wait") {
                this.#options.ports.startupView({kind: "waiting-instance", status: decision.status});
                waitedSince ??= this.#options.clock.now();
                if (this.#options.clock.now() - waitedSince > WAIT_MS) {
                    const action = await this.#fail("wait-timeout", `状态根上的实例 60 秒内没有${decision.status === "starting" ? "就绪" : "停完"}`, ["retry", "exit"]);
                    if (action !== "retry") return;
                    waitedSince = null;
                    continue;
                }
                await this.#sleep(POLL_MS);
                continue;
            }
            if (decision.kind === "refuse") {
                if (decision.reason === "version-mismatch") {
                    const action = await this.#fail("version-mismatch-server", `${decision.running}|${decision.installed}`, ["stop-server", "exit"]);
                    if (action !== "stop-server") return;
                    if (!(await this.#stopMismatchedServer(stateRoot, decision.running, decision.instance.pid, decision.instance.runId ?? undefined))) return;
                    waitedSince = null;
                    continue;
                }
                const detail = decision.reason === "unresponsive" ? decision.detail : decision.instance.kind;
                await this.#fail(decision.reason === "unresponsive" ? "server-unresponsive" : "not-product", detail, ["exit"]);
                return;
            }
            this.#options.ports.startupView({kind: "starting"});
            if (await this.#spawn(stateRoot)) return;
        }
    }

    /**
     * 异版本启动页的“停止旧服务并打开”：先不带 `force` 经 `server.sock` 请求有序停止；有在跑的工作时在启动页列出项数、由用户二次确认
     * `force-stop-server`；旧版（`<= 0.21.4`）不认识 `stop` 请求或不应答时说明进程号并给“重试 / 退出”。停止请求被受理后在函数内持续
     * 显示“正在停止”并按目标代次等旧实例真正释放状态根（至多 60 秒），不会在排空期间退回异版本错误页，也不会在换代后沿用强制确认。
     */
    async #stopMismatchedServer(stateRoot: string, runningVersion: string, pid: number, runId: string | undefined): Promise<boolean> {
        let force = false;
        const matchesOldTarget = (livePid: number, liveRunId: string | undefined): boolean =>
            runId !== undefined && liveRunId !== undefined ? liveRunId === runId : livePid === pid;

        const waitOldStopped = async (): Promise<boolean> => {
            let waitedSince = this.#options.clock.now();
            for (;;) {
                if (this.#finishing) return false;
                this.#options.ports.startupView({kind: "waiting-instance", status: "stopping"});
                const current = await queryNeuroBook(stateRoot);
                if (this.#finishing) return false;
                if (current.state === "none") return true;
                if (current.state === "running" && !matchesOldTarget(current.instance.pid, current.instance.runId ?? undefined)) {
                    // 旧实例已退出、状态根上换成了另一代实例：回 #connect 按全新实例重新判定，不沿用上次确认。
                    return true;
                }
                if (this.#options.clock.now() - waitedSince > WAIT_MS) {
                    const detail = `进程号 ${String(pid)} 的旧服务（${runningVersion}）60 秒内仍未完成退出，请在启动它的终端按 Ctrl-C 或结束进程 ${String(pid)} 后点“重试”。`;
                    const action = await this.#fail("stop-server-failed", detail, ["retry", "exit"]);
                    if (action !== "retry") return false;
                    waitedSince = this.#options.clock.now();
                    continue;
                }
                await this.#sleep(200);
            }
        };

        for (;;) {
            if (this.#finishing) return false;
            this.#options.ports.startupView({kind: "waiting-instance", status: "stopping"});
            const before = await queryNeuroBook(stateRoot);
            if (this.#finishing) return false;
            if (before.state === "none") return true;
            if (before.state === "running") {
                if (!matchesOldTarget(before.instance.pid, before.instance.runId ?? undefined)) return true;
                if (before.instance.status === "stopping") return await waitOldStopped();
            }
            const stopped = await requestNeuroBookStop(stateRoot, {force, ...(runId === undefined ? {} : {runId})});
            if (this.#finishing) return false;
            if (stopped.state === "none") return true;
            if (stopped.state === "unresponsive") {
                const detail = `进程号 ${String(pid)} 的旧服务（${runningVersion}）没有响应（${stopped.detail}），请在启动它的终端按 Ctrl-C 或结束进程 ${String(pid)} 后点“重试”。`;
                const retry = await this.#fail("stop-server-failed", detail, ["retry", "exit"]);
                return retry === "retry";
            }
            const reply = parseStopReply(stopped.reply);
            if (reply?.ok === true) return await waitOldStopped();
            if (reply !== null && !reply.ok && reply.code === "instance-changed") return true;
            if (reply !== null && !reply.ok && reply.code === "work-running") {
                const count = reply.work.items.length;
                const uncertain = reply.work.failed.length > 0 ? "1" : "0";
                const choice = await this.#fail("version-mismatch-work", `${runningVersion}|${String(count)}|${uncertain}`, ["force-stop-server", "exit"]);
                if (choice !== "force-stop-server") return false;
                force = true;
                continue;
            }
            const detail = reply !== null && !reply.ok && reply.code === "not-ready"
                ? "旧服务正在启动中，稍后点“重试”。"
                : `进程号 ${String(pid)} 的旧服务（${runningVersion}）不支持自动停止，请在启动它的终端按 Ctrl-C 或结束进程 ${String(pid)} 后点“重试”。`;
            const action = await this.#fail("stop-server-failed", detail, ["retry", "exit"]);
            return action === "retry";
        }
    }

    /**
     * 连着外部启动的同版本服务端（`!#owned`）时，温和停止被确认的那一代外部实例并在原来源（主机+端口）拉起桌面自有服务端无缝接管
     * （恢复系统托盘与末窗托管）。写下 `restart.json` 并以 `--restarted` 拉起，使已打开的桌面窗口识别说好的交接并平滑重连。
     */
    adoptServer(options: {readonly force?: boolean; readonly expectedRunId?: string} = {}): Promise<AdoptServerResult> {
        if (this.#adopting !== null) return this.#adopting;
        const task = this.#runAdoptServer(options.force === true, options.expectedRunId).finally(() => {
            if (this.#adopting === task) this.#adopting = null;
        });
        this.#adopting = task;
        return task;
    }

    async #runAdoptServer(force: boolean, expectedRunId?: string): Promise<AdoptServerResult> {
        try {
            if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "desktop shell is stopping"};
            if (this.#owned && this.#server !== null) return {ok: false, code: "already-owned"};
            const root = this.#options.root;
            if (!root.ok) return {ok: false, code: "failed", detail: "state root unavailable"};
            const stateRoot = root.stateRoot;
            const found = await queryNeuroBook(stateRoot);
            if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "desktop shell is stopping"};
            if (found.state === "unresponsive") return {ok: false, code: "failed", detail: found.detail};

            let handover: PendingAdoptHandover | null = null;

            if (found.state === "none") {
                if (this.#pendingHandover !== null) {
                    if (expectedRunId !== undefined && this.#pendingHandover.runId !== null && this.#pendingHandover.runId !== expectedRunId) {
                        return {ok: false, code: "instance-changed", detail: "target server instance changed"};
                    }
                    handover = this.#pendingHandover;
                } else {
                    const fallback = this.#confirmedAdoptTarget ?? this.#attachedTarget;
                    if (fallback === null) {
                        return {ok: false, code: "failed", detail: "no external server is running on the state root"};
                    }
                    if (expectedRunId !== undefined && fallback.runId !== null && fallback.runId !== expectedRunId) {
                        return {ok: false, code: "instance-changed", detail: "target server instance changed"};
                    }
                    handover = {runId: fallback.runId, host: fallback.host, ports: fallback.ports, origin: fallback.origin};
                    this.#pendingHandover = handover;
                }
            } else {
                const live = found.instance;
                const liveRunId = typeof live.runId === "string" && live.runId.length > 0 ? live.runId : null;
                const validSameVersion =
                    live.kind === "product" &&
                    live.version === this.#options.version &&
                    live.status === "ready" &&
                    live.url !== null &&
                    live.rpcUrl !== null;
                const endpoint = validSameVersion ? parseInstanceEndpoint(live.url!, live.rpcUrl!) : null;

                const syncAttached = (): void => {
                    if (endpoint !== null) {
                        this.#attachedTarget = {
                            stateRoot,
                            runId: liveRunId,
                            pid: live.pid,
                            version: live.version,
                            host: endpoint.host,
                            ports: endpoint.ports,
                            origin: endpoint.origin,
                        };
                        this.#lastHost = endpoint.host;
                        this.#lastPorts = endpoint.ports;
                        this.#coordinator.updateExternalTarget(liveRunId);
                    }
                };

                if (this.#pendingHandover !== null) {
                    // 上一轮接管已停掉原实例，但绑定失败后又有另一个外部实例认领了状态根：不自动停止后来者，清除旧交接状态并告知实例已变更。
                    this.#pendingHandover = null;
                    this.#confirmedAdoptTarget = null;
                    syncAttached();
                    return {ok: false, code: "instance-changed", detail: "another server claimed the state root before takeover completed"};
                }

                if (!validSameVersion || endpoint === null) {
                    this.#confirmedAdoptTarget = null;
                    return {ok: false, code: "failed", detail: "running server is not a ready same-version product instance"};
                }

                if (expectedRunId !== undefined && liveRunId !== expectedRunId) {
                    this.#confirmedAdoptTarget = null;
                    syncAttached();
                    return {ok: false, code: "instance-changed", detail: "target server instance changed"};
                }

                if (force) {
                    const bound = this.#confirmedAdoptTarget ?? this.#attachedTarget;
                    const matchesBound =
                        bound !== null &&
                        bound.stateRoot === stateRoot &&
                        (bound.runId !== null ? liveRunId === bound.runId : live.pid === bound.pid && liveRunId === null);
                    if (!matchesBound) {
                        this.#confirmedAdoptTarget = null;
                        syncAttached();
                        return {ok: false, code: "instance-changed", detail: "target server instance changed before confirmation"};
                    }
                } else {
                    syncAttached();
                }

                if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "desktop shell is stopping"};
                const stopped = await requestNeuroBookStop(stateRoot, {force, ...(liveRunId === null ? {} : {runId: liveRunId})});
                if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "desktop shell is stopping"};
                if (stopped.state === "unresponsive") return {ok: false, code: "failed", detail: stopped.detail};
                if (stopped.state === "answered") {
                    const reply = parseStopReply(stopped.reply);
                    if (reply?.ok === false && reply.code === "work-running") {
                        this.#confirmedAdoptTarget = this.#attachedTarget;
                        return {ok: false, code: "work-running", work: reply.work};
                    }
                    if (reply?.ok === false && reply.code === "instance-changed") {
                        this.#confirmedAdoptTarget = null;
                        return {ok: false, code: "instance-changed", detail: "target server instance changed"};
                    }
                    if (reply === null || reply.ok !== true) {
                        return {ok: false, code: "failed", detail: "the external server refused the stop request"};
                    }
                }

                const waitOutcome = await this.#waitForTargetToRelease(stateRoot, liveRunId, live.pid);
                if (waitOutcome === "cancelled") return {ok: false, code: "failed", detail: "desktop shell is stopping"};
                if (waitOutcome === "timeout") return {ok: false, code: "failed", detail: "timed out waiting for the external server to stop"};
                if (waitOutcome === "replaced") {
                    this.#confirmedAdoptTarget = null;
                    return {ok: false, code: "instance-changed", detail: "another server claimed the state root after external server stopped"};
                }

                handover = {runId: liveRunId, host: endpoint.host, ports: endpoint.ports, origin: endpoint.origin};
                this.#pendingHandover = handover;
                this.#confirmedAdoptTarget = null;
                this.#attachedTarget = null;
                this.#lastHost = endpoint.host;
                this.#lastPorts = endpoint.ports;
            }

            if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "cancelled"};
            let markerOk = false;
            if (handover.runId !== null) {
                const written = await writeRestartMarker(stateRoot, handover.runId, new Date(this.#options.clock.now()), (event, error) => this.#options.report(`desktop.adopt.marker.${event}`, error));
                markerOk = written.ok;
                if (!written.ok) this.#options.report("desktop.adopt.marker-failed", written.detail);
            }
            if (this.#finishing || this.#coordinator.stopping) return {ok: false, code: "failed", detail: "cancelled"};

            this.#lastHost = handover.host;
            this.#lastPorts = handover.ports;
            const server = this.#startServer(stateRoot, handover.runId !== null && markerOk);
            if (server === null) return {ok: false, code: "failed", detail: "cancelled"};
            const started = await server.started;
            if (this.#finishing || !this.#isCurrent(server)) return {ok: false, code: "failed", detail: "cancelled"};
            if (started.kind !== "ready") {
                this.#server = null;
                if (started.kind === "taken") {
                    this.#pendingHandover = null;
                    const taker = started.instance;
                    const takerEndpoint =
                        taker.kind === "product" && taker.version === this.#options.version && taker.status === "ready" && taker.url !== null && taker.rpcUrl !== null
                            ? parseInstanceEndpoint(taker.url, taker.rpcUrl)
                            : null;
                    if (takerEndpoint !== null) {
                        const takerRunId = typeof taker.runId === "string" && taker.runId.length > 0 ? taker.runId : null;
                        this.#attachedTarget = {stateRoot, runId: takerRunId, pid: taker.pid, version: taker.version, host: takerEndpoint.host, ports: takerEndpoint.ports, origin: takerEndpoint.origin};
                        this.#coordinator.updateExternalTarget(takerRunId);
                    }
                    return {ok: false, code: "instance-changed", detail: "state root was claimed by another instance"};
                }
                // 保留 #pendingHandover（含原 runId 与主机端口）：端口占用排除后再次点击接管仍可写入 restart.json 带 --restarted 恢复窗口。
                return {ok: false, code: "failed", detail: `external server stopped, but desktop server failed to start: ${started.detail}`};
            }

            if (new URL(started.url).origin !== handover.origin) {
                this.#options.report("desktop.adopt.origin-mismatch", `expected=${handover.origin} actual=${started.url}`);
            }
            this.#pendingHandover = null;
            this.#confirmedAdoptTarget = null;
            this.#attachedTarget = null;
            this.#lastHost = started.host;
            this.#lastPorts = started.ports;
            this.#options.report("desktop.server.ready", `pid=${String(started.pid)} adopted=true`);
            server.onUnexpectedExit((code) => void this.#serverExited(stateRoot, code));
            this.#serverUrl = started.url;
            this.#owned = true;
            this.#coordinator.adoptServerReady(started.url);
            this.#refreshTray();
            return {ok: true};
        } catch (error) {
            this.#options.report("desktop.adopt.failed", error);
            return {ok: false, code: "failed", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    async #waitForTargetToRelease(stateRoot: string, targetRunId: string | null, targetPid: number): Promise<"freed" | "replaced" | "timeout" | "cancelled"> {
        const startedAt = this.#options.clock.now();
        while (!this.#finishing && !this.#coordinator.stopping) {
            const current = await queryNeuroBook(stateRoot);
            if (current.state === "none") return "freed";
            if (current.state === "running") {
                const same =
                    targetRunId !== null && typeof current.instance.runId === "string" && current.instance.runId.length > 0
                        ? current.instance.runId === targetRunId
                        : current.instance.pid === targetPid;
                if (!same) return "replaced";
            }
            if (this.#options.clock.now() - startedAt > WAIT_MS) return "timeout";
            await this.#sleep(200);
        }
        return "cancelled";
    }

    /** 拉起自有服务端；就绪或交给外部实例时交回 true，被抢先时交回 false 让调用方重问。 */
    async #spawn(stateRoot: string): Promise<boolean> {
        const server = this.#startServer(stateRoot);
        if (server === null) return true;
        const started = await server.started;
        // 等待期间已开始停止：这个服务端归停止路径收尾。
        if (this.#finishing || !this.#isCurrent(server)) return true;
        if (started.kind === "taken") {
            this.#server = null;
            return false;
        }
        if (started.kind === "failed") {
            this.#server = null;
            const action = await this.#fail("server-failed", `退出码 ${String(started.exitCode)}：${started.detail}`, ["retry", "open-logs", "exit"]);
            return action !== "retry";
        }
        this.#lastHost = started.host;
        this.#lastPorts = started.ports;
        this.#options.report("desktop.server.ready", `pid=${String(started.pid)}`);
        this.#lock?.publish({url: null, rpcUrl: null, extra: {}});
        server.onUnexpectedExit((code) => void this.#serverExited(stateRoot, code));
        this.#serverUrl = started.url;
        this.#owned = true;
        this.#attachedTarget = null;
        this.#confirmedAdoptTarget = null;
        this.#pendingHandover = null;
        this.#coordinator.serverReady(started.url, true);
        this.#refreshTray();
        this.#updates?.start();
        return true;
    }

    /** 拉起自有服务端，并在同一个同步段里登记为壳拥有的那一个；已进入退出收尾时不再创建新租约。 */
    #startServer(stateRoot: string, restarted = false): OwnedServer | null {
        if (this.#finishing || this.#coordinator.stopping) return null;
        const server = startOwnedServer({
            ...this.#options.server,
            stateRoot,
            ...(this.#lastHost === undefined ? {} : {host: this.#lastHost}),
            ports: this.#lastPorts,
            restarted,
            report: this.#options.report,
            clock: this.#options.clock,
        });
        this.#server = server;
        return server;
    }

    /** 拉起 `server` 的续体在 await 之后用它核对自己还是不是壳拥有的那一个。 */
    #isCurrent(server: OwnedServer): boolean {
        return this.#server === server;
    }

    /**
     * 自有服务端退出了而壳没有请求停止：退出码 77 是说好的重启（输出 36），不问用户，直接用同一组端口再拉起一个（带
     * `--restarted`）；别的退出是意外退出，问用户（输出 21）。重启拉起失败时落到同一个对话框，只是正文说“重启没有成功”。
     */
    async #serverExited(stateRoot: string, exitCode: number | null): Promise<void> {
        this.#server = null;
        // 意外退出不经停止路径，也不写异常标记：没有这一条，壳之后照样以 0 退出，看不出服务端不是有序停的。
        this.#options.report("desktop.server.exited", `exitCode=${String(exitCode)}`);
        const logDir = join(stateRoot, "logs", "desktop");
        let planned = exitCode === RESTART_EXIT_CODE;
        for (;;) {
            if (!planned) {
                const choice = await this.#options.ports.askServerExited(exitCode, logDir, this.#windowCount === 0);
                if (choice === "later" || this.#finishing) {
                    // 先收起托盘：没有窗口时协调器紧接着调 onAllClosed，壳退出（输出 31）。
                    this.#owned = false;
                    this.#refreshTray();
                    this.#coordinator.serverAbandoned();
                    return;
                }
            } else if (this.#finishing) {
                return;
            }
            const server = this.#startServer(stateRoot, planned);
            if (server === null) return;
            const started = await server.started;
            // 重新启动还在拉起中时最后一次关闭被同意：这个服务端已由停止路径收尾，不再登记或重试（输出 18、19）。
            if (this.#finishing || !this.#isCurrent(server)) return;
            if (started.kind === "ready") {
                this.#lastHost = started.host;
                this.#lastPorts = started.ports;
                this.#serverUrl = started.url;
                this.#options.report("desktop.server.ready", `pid=${String(started.pid)}`);
                server.onUnexpectedExit((code) => void this.#serverExited(stateRoot, code));
                return;
            }
            this.#server = null;
            this.#options.ports.tellRestartFailed(started.kind === "failed" ? started.detail : "状态根已被别的实例认领", planned);
            // 说好的重启没有接上：之后与崩溃一样问用户，选“重新启动服务”那一次不带 `--restarted`。
            planned = false;
        }
    }

    /** 最后一次关闭被同意：先等在途接管交回创建权，再停自有服务端（或用户确认的那一代外部服务端），等真实结束、放锁、退出（输出 18、19）。 */
    async #stopAndExit(confirmedExternalRunId?: string | null): Promise<void> {
        if (this.#finishing) return;
        this.#finishing = true;
        this.#cancelSurface();
        void this.#closeShortcuts();
        this.#voidTrayQuit();
        this.#refreshTray();
        this.#updates?.stop();
        if (this.#adopting !== null) {
            await this.#adopting.catch(() => undefined);
        }
        if (this.#server !== null) {
            await this.#stopOwnedServer();
        } else if (this.#attachedTarget !== null) {
            this.#lock?.stopping();
            await this.#stopExternalServerOnQuit(this.#attachedTarget, confirmedExternalRunId);
        }
        await this.#releaseAndExit(0);
    }

    async #stopExternalServerOnQuit(attached: AttachedExternalTarget, confirmedExternalRunId: string | null | undefined): Promise<void> {
        // 若询问发起时记录了具体目标 runId 且与当前附着目标不符，绝不向别代发停止请求。
        if (confirmedExternalRunId !== undefined && confirmedExternalRunId !== attached.runId) {
            this.#options.report("desktop.external-server.changed", `confirmed=${String(confirmedExternalRunId)} attached=${String(attached.runId)}`);
            return;
        }
        const live = await queryNeuroBook(attached.stateRoot);
        if (live.state === "none") return;
        if (live.state === "unresponsive") {
            this.#options.report("desktop.external-server.stop-failed", live.detail);
            return;
        }
        const liveRunId = typeof live.instance.runId === "string" && live.instance.runId.length > 0 ? live.instance.runId : null;
        const matchesTarget =
            attached.runId !== null
                ? liveRunId === attached.runId
                : liveRunId === null && live.instance.pid === attached.pid && live.instance.version === attached.version;
        if (!matchesTarget) {
            this.#options.report("desktop.external-server.changed", `expectedPid=${String(attached.pid)} expectedRunId=${String(attached.runId)} livePid=${String(live.instance.pid)} liveRunId=${String(liveRunId)}`);
            return;
        }
        const stopped = await requestNeuroBookStop(attached.stateRoot, {
            force: true,
            ...(attached.runId === null ? {} : {runId: attached.runId}),
        });
        if (stopped.state === "none") return;
        if (stopped.state === "unresponsive") {
            this.#options.report("desktop.external-server.stop-failed", stopped.detail);
            return;
        }
        const reply = parseStopReply(stopped.reply);
        if (reply?.ok === false && reply.code === "instance-changed") {
            this.#options.report("desktop.external-server.changed", `currentRunId=${reply.currentRunId}`);
            return;
        }
        if (reply?.ok === true) {
            const freed = await this.#waitForExternalTargetStoppedOnQuit(attached);
            this.#options.report("desktop.external-server.stopped", `freed=${String(freed)} pid=${String(reply.pid)}`);
        } else {
            this.#options.report("desktop.external-server.stop-refused", JSON.stringify(stopped.reply));
        }
    }

    async #waitForExternalTargetStoppedOnQuit(attached: AttachedExternalTarget): Promise<boolean> {
        const startedAt = this.#options.clock.now();
        for (;;) {
            const current = await queryNeuroBook(attached.stateRoot);
            if (current.state === "none") return true;
            if (current.state === "running") {
                const liveRunId = typeof current.instance.runId === "string" && current.instance.runId.length > 0 ? current.instance.runId : null;
                const same = attached.runId !== null ? liveRunId === attached.runId : current.instance.pid === attached.pid;
                if (!same) return true;
            }
            if (this.#options.clock.now() - startedAt > WAIT_MS) return false;
            await this.#sleep(200);
        }
    }

    async #allClosed(): Promise<void> {
        if (this.#coordinator.stopping || this.#finishing) return;
        // 没有经最后一次关闭就关完了：启动中关掉（输出 23）、服务端不归壳、自有服务端已放弃（“稍后”，后台时也是），或窗口
        // 没经提交自己没了。先置 #finishing 再等在途接管交回创建权，保证任何已创建的自有服务端租约都经 #stopOwnedServer 等到 ended。
        this.#finishing = true;
        void this.#closeShortcuts();
        this.#voidTrayQuit();
        this.#refreshTray();
        this.#updates?.stop();
        this.#startupAction?.("exit");
        if (this.#adopting !== null) {
            await this.#adopting.catch(() => undefined);
        }
        await this.#stopOwnedServer();
        await this.#releaseAndExit(0);
    }

    /**
     * 停止壳拥有的服务端（含还在拉起中的），等进程树真实结束；超时、强制结束或非 0 退出都记“没有正常停止”（输出 19、23），
     * 不论它有没有就绪过：还在拉起中的服务端也可能已经写过设置、登记表。
     */
    async #stopOwnedServer(): Promise<void> {
        this.#lock?.stopping();
        const server = this.#server;
        if (server === null) return;
        const outcome = await server.stop();
        this.#options.report("desktop.server.stopped", `forced=${String(outcome.forced)} exitCode=${String(outcome.exitCode)}`);
        // 77 是服务端为说好的重启有序退出：用户在它排空时退出壳，停止请求与它的退出撞在一起，不算没有正常停止（输出 36）。
        if (outcome.forced || (outcome.exitCode !== 0 && outcome.exitCode !== RESTART_EXIT_CODE)) await this.#recordUnclean(outcome.forced, outcome.exitCode);
    }

    async #recordUnclean(forced: boolean, exitCode: number | null): Promise<void> {
        const root = this.#options.root;
        if (!root.ok) return;
        const dir = join(root.stateRoot, "logs", "desktop");
        try {
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, UNCLEAN_MARKER), `${JSON.stringify({at: new Date(this.#options.clock.now()).toISOString(), forced, exitCode})}\n`);
        } catch (error) {
            this.#options.report("desktop.unclean-stop.write-failed", error);
        }
    }

    /**
     * 先等启动时的换上与对账、关更新控制器（它们在锁下写状态文件），再放桌面锁，最后放安装的登记（共享锁要比桌面锁持有得久，
     * 见 `update-install.ts`）。
     */
    async #releaseAndExit(code: number): Promise<void> {
        await this.#updateStartupStep;
        await this.#updates?.close();
        await this.#closeShortcuts();
        await this.#lock?.release();
        this.#lock = null;
        this.#installUse?.release();
        this.#installUse = null;
        this.#exit(code);
    }

    /** 封住快捷方式与“终端里的 nbook”的同步、等在做的那一次（有截止）；几条停止的路共用一次。 */
    #closeShortcuts(): Promise<void> {
        this.#shortcutsClosed ??= Promise.all([this.#options.shortcuts?.close(SHORTCUT_DEADLINE_MS), this.#options.terminalCommand?.close(SHORTCUT_DEADLINE_MS)]).then(() => undefined);
        return this.#shortcutsClosed;
    }

    /** 把 `nbook` 放上 PATH 没成功：在第一个就绪的产品窗口发一条工作台通知（输出 41“失败的反馈”）；调用方保证每次运行至多一次。 */
    noticeTerminalCommandFailed(reason: string, directory: string): void {
        // 页面一侧的消息合同限 1000 个字符，超出的整条会被丢掉，这里截断。原因保留尾部：长原因的实质多在后面（前面是“cannot write Path:”这类
        // 固定前缀）；目录保留开头。
        this.#coordinator.deliverNotice({kind: "terminal-command-failed", reason: reason.slice(-900), directory: directory.slice(0, 900)});
    }

    #exit(code: number): void {
        this.#finishing = true;
        this.#options.ports.exit(code);
    }

    /** 启动页显示错误、等用户点按钮；点“退出”时放锁退出。 */
    async #fail(reason: StartupError, detail: string, actions: ReadonlyArray<StartupAction>): Promise<StartupAction> {
        for (;;) {
            this.#options.ports.startupView({kind: "error", reason, detail, actions});
            const action = await this.#waitAction();
            if (action === "open-logs" && this.#options.root.ok) {
                this.#options.ports.openPath(join(this.#options.root.stateRoot, "logs"));
                continue;
            }
            if (action === "exit" || this.#finishing) {
                // 窗口都关掉时（`#allClosed`）也会送来“退出”，那时由它负责停服务端、放锁，这里不再退一次。
                if (!this.#finishing) await this.#releaseAndExit(0);
                return "exit";
            }
            return action;
        }
    }

    #waitAction(): Promise<StartupAction> {
        return new Promise((resolve) => {
            this.#startupAction = (action) => {
                this.#startupAction = null;
                resolve(action);
            };
        });
    }

    #sleep(ms: number): Promise<void> {
        return new Promise((resolve) => at(this.#options.clock, this.#options.clock.now() + ms, resolve));
    }
}

function parseInstanceEndpoint(url: string, rpcUrl: string | null): {host: string; ports: {http: number; rpc: number}; origin: string} | null {
    if (rpcUrl === null) return null;
    try {
        const parsedHttp = new URL(url);
        const parsedRpc = new URL(rpcUrl);
        const http = Number(parsedHttp.port);
        const rpc = Number(parsedRpc.port);
        if (!Number.isInteger(http) || http <= 0 || !Number.isInteger(rpc) || rpc <= 0) return null;
        const rawHost = parsedHttp.hostname;
        const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
        if (host.length === 0) return null;
        return {host, ports: {http, rpc}, origin: parsedHttp.origin};
    } catch {
        return null;
    }
}

function parseStopReply(raw: unknown): StopRequestReply | null {
    if (typeof raw !== "object" || raw === null || !("ok" in raw)) return null;
    const record = raw as Record<string, unknown>;
    if (record.ok === true && typeof record.pid === "number" && typeof record.runId === "string") {
        return {ok: true, pid: record.pid, runId: record.runId};
    }
    if (record.ok === false && record.code === "not-ready") return {ok: false, code: "not-ready"};
    if (record.ok === false && record.code === "instance-changed" && typeof record.currentRunId === "string") {
        return {ok: false, code: "instance-changed", currentRunId: record.currentRunId};
    }
    if (record.ok === false && record.code === "work-running" && Value.Check(RunningWorkReportSchema, record.work)) {
        return {ok: false, code: "work-running", work: record.work};
    }
    return null;
}

/** 读回“没有正常停止”的记录（测试与诊断用）。 */
export async function readUncleanStop(stateRoot: string): Promise<unknown> {
    const path = join(stateRoot, "logs", "desktop", UNCLEAN_MARKER);
    return existsSync(path) ? (JSON.parse(await readFile(path, "utf8")) as unknown) : null;
}
