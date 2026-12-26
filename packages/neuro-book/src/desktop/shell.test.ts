/**
 * 桌面壳的流程（docs/specs/runtime/desktop-shell.md 输出 1 到 5、16 到 19、21、23、28 到 31）：真实的桌面锁与真实服务端（源码的产品入口）；
 * 停止卡住、重启中、停在启动中这几种情形用经产品认领档案认领的脚本入口（`testing/scripted-server.ts`）。窗口端口是替身：
 * `commitClose` 之后下一轮事件循环送 `closed`，页面的回答由测试送。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {existsSync} from "node:fs";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {bindStopRequest, claimNeuroBook, queryNeuroBook} from "../server/instance";
import {requestRestart} from "../server/testing/restart-client";
import {BROWSER_BOOTSTRAP_PATH} from "../shared/browser-bootstrap";
import {PRODUCT_VERSION} from "../shared/product";
import {systemClock} from "./deadline";
import {acquireDesktopLock, askRunningShell} from "./lock";
import type {OpenWindowReply} from "./lock";
import {DesktopShell, readUncleanStop} from "./shell";
import type {ShellUpdates, StartupView} from "./shell";
import type {TrayView, WorkCheck} from "./tray";
import {EMPTY_UPDATE_STATE, UPDATE_STATE_FILE, fileUpdateState} from "./update-install";
import type {ApplyResult, UpdaterPort, UpdateState} from "./update-install";
import type {CloseLastWindow} from "../shared/desktop-bridge";
import type {CloseReason, WindowId, WindowPort} from "./windows";

const ENTRY = join(import.meta.dir, "..", "server", "main.ts");
const SCRIPTED = join(import.meta.dir, "testing", "scripted-server.ts");
const HOLDER = join(import.meta.dir, "testing", "install-holder.ts");
let tmp = "";
let sequence = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-desktop", "shell");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});
const nextRoot = () => join(tmp, `state-${String((sequence += 1))}`);

interface FakeShellOptions {
    readonly version?: string;
    /** 换成脚本入口（`SCRIPTED`）与它的环境变量。 */
    readonly entry?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly stopDeadlineMs?: number;
    /** 自有服务端意外退出时用户的选择；缺省“稍后”；`hold` 是对话框一直开着。 */
    readonly onServerExited?: "restart" | "later" | "hold";
    /** 状态根从哪来；缺省 `env`（与更新无关的用例）。 */
    readonly source?: "env" | "portable" | "default";
    readonly updates?: ShellUpdates;
    readonly closeLastWindow?: CloseLastWindow;
    /** 适配层建不出托盘图标。 */
    readonly trayFails?: boolean;
    readonly runningWork?: (serverUrl: string) => Promise<WorkCheck>;
    readonly shortcuts?: {close(deadlineMs: number): Promise<void>};
    readonly terminalCommand?: {close(deadlineMs: number): Promise<void>};
    readonly initialLink?: string | null;
}

function fakeShell(stateRoot: string, options: FakeShellOptions = {}) {
    const views: StartupView[] = [];
    const loaded: Array<[WindowId, string]> = [];
    const asks: Array<[WindowId, number, CloseReason]> = [];
    const open = new Set<WindowId>();
    let nextId = 0;
    let exitCode: number | null = null;
    const events: string[] = [];
    /** 记录事实的诊断（`key=value` 的文字），按“事件 文字”记。 */
    const facts: string[] = [];
    /** 交给适配层的托盘视图、置前的窗口、“有工作在跑”对话框的显示与关闭（`close`），按先后记。 */
    const trays: TrayView[] = [];
    const focused: WindowId[] = [];
    /** 派发给页面的外部链接。 */
    const links: Array<[WindowId, string]> = [];
    const ownerships: Array<[WindowId, boolean]> = [];
    const quitWork: Array<WorkCheck | "close"> = [];
    /** 每次服务端意外退出对话框的 `background`。 */
    const exitedAsks: boolean[] = [];
    /** 每次重新拉起失败交给对话框的说明。 */
    const restartFailures: Array<{detail: string; planned: boolean}> = [];
    let shell!: DesktopShell;
    const windows: WindowPort = {
        open() {
            nextId += 1;
            open.add(nextId);
            return nextId;
        },
        load: (id, url) => void loaded.push([id, url]),
        commitClose(id) {
            setImmediate(() => {
                open.delete(id);
                shell.windows.closed(id);
            });
        },
        askPage: (id, generation, reason) => void asks.push([id, generation, reason]),
        endAsk: () => undefined,
        showNotResponding: () => undefined,
        closeNotResponding: () => undefined,
        sendHint: () => undefined,
        endHint: () => undefined,
        focus: (id) => void focused.push(id),
        sendLink: (id, link) => void links.push([id, link]),
        sendNotice: () => undefined,
        sendServerOwnership: (id, owned) => void ownerships.push([id, owned]),
    };
    shell = new DesktopShell({
        root: {ok: true, stateRoot, portable: options.source === "portable", source: options.source ?? "env"},
        version: options.version ?? PRODUCT_VERSION,
        server: {bun: process.execPath, entry: options.entry ?? ENTRY, webRoot: null, env: {...process.env, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", ...options.env}, stopDeadlineMs: options.stopDeadlineMs},
        ports: {
            windows,
            startupView: (view) => void views.push(view),
            askServerExited: (_code, _logDir, background) => {
                exitedAsks.push(background);
                const choice = options.onServerExited ?? "later";
                return choice === "hold" ? new Promise(() => undefined) : Promise.resolve(choice);
            },
            tellRestartFailed: (detail, planned) => void restartFailures.push({detail, planned}),
            openPath: () => undefined,
            setTray: (view) => void trays.push(view),
            trayShown: () => options.trayFails !== true && trays.at(-1)?.visible === true,
            focusWindow: (id) => void focused.push(id),
            showQuitWork: (work) => void quitWork.push(work),
            closeQuitWork: () => void quitWork.push("close"),
            exit: (code) => {
                exitCode = code;
            },
        },
        clock: systemClock,
        report: (event, detail) => {
            events.push(event);
            if (typeof detail === "string") facts.push(`${event} ${detail}`);
        },
        updates: options.updates,
        closeLastWindow: options.closeLastWindow,
        runningWork: options.runningWork,
        ...(options.shortcuts === undefined ? {} : {shortcuts: options.shortcuts}),
        ...(options.terminalCommand === undefined ? {} : {terminalCommand: options.terminalCommand}),
        initialLink: options.initialLink,
    });
    /** 用户关一个窗口，页面接下并同意。 */
    const closeAndAllow = (id: WindowId) => {
        shell.windows.closeRequested(id);
        const ask = asks.filter((entry) => entry[0] === id).at(-1);
        if (ask === undefined) throw new Error("没有询问");
        shell.windows.pageAcked(id, ask[1]);
        shell.windows.pageAnswered(id, ask[1], "allow");
        return ask[2];
    };
    /** 开窗转交开的、托盘打开开的最近一个窗口。 */
    const newest = () => Math.max(...open);
    return {shell, views, loaded, asks, open, events, facts, trays, focused, links, ownerships, quitWork, exitedAsks, restartFailures, closeAndAllow, newest, exitCode: () => exitCode};
}

/** 脚本入口在状态根上记下的各代（`testing/scripted-server.ts`）。 */
async function records(stateRoot: string, file: "targets.jsonl" | "stopped.jsonl"): Promise<Array<{generation: number; pid?: number; supervisor?: number; args?: string[]; ports?: {http: string | null; rpc: string | null}}>> {
    const path = join(stateRoot, file);
    if (!existsSync(path)) return [];
    return (await readFile(path, "utf8")).split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as {generation: number; pid?: number; supervisor?: number; args?: string[]; ports?: {http: string | null; rpc: string | null}});
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

describe("桌面壳的流程", () => {
    it("拉起自有服务端、窗口加载页面；关最后一个窗口以 quit 询问，同意后服务端有序停止、放锁、以 0 退出", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        expect((await queryNeuroBook(root)).state).toBe("running");
        expect(a.closeAndAllow(1)).toBe("quit");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
        expect(a.exitCode()).toBe(0);
        expect((await queryNeuroBook(root)).state).toBe("none");
        expect(await readUncleanStop(root)).toBeNull();
        // 正向证据：就绪时记下服务端的 PID，经停止路径停完记下没有强制结束、退出码 0。
        expect(a.facts.filter((fact) => fact.startsWith("desktop.server."))).toEqual([expect.stringMatching(/^desktop\.server\.ready pid=\d+$/), "desktop.server.stopped forced=false exitCode=0"]);
        // 锁放下了：再取得到。
        const again = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: true})});
        expect(again.ok).toBe(true);
        if (again.ok) await again.claim.release();
    }, 90_000);

    it("输出 33：进入停止中就封住快捷方式的同步；它还在收尾时桌面锁不放，收尾完才放锁退出", async () => {
        const root = nextRoot();
        const closes: number[] = [];
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const a = fakeShell(root, {shortcuts: {close: (deadlineMs) => {
            closes.push(deadlineMs);
            return finished;
        }}});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("服务端停完", () => a.facts.some((fact) => fact.startsWith("desktop.server.stopped")), {timeoutMs: 60_000, intervalMs: 50});
        expect(closes).toEqual([5_000]);
        const held = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: true})});
        expect(held.ok).toBe(false);
        expect(a.exitCode()).toBeNull();
        finish();
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
        expect(closes).toEqual([5_000]);
        const again = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: true})});
        expect(again.ok).toBe(true);
        if (again.ok) await again.claim.release();
    }, 90_000);

    it("输出 41：终端里的 nbook 的同步与快捷方式一样，进入停止中就封住，它还在收尾时桌面锁不放", async () => {
        const root = nextRoot();
        const closes: number[] = [];
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const a = fakeShell(root, {terminalCommand: {close: (deadlineMs) => {
            closes.push(deadlineMs);
            return finished;
        }}});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("服务端停完", () => a.facts.some((fact) => fact.startsWith("desktop.server.stopped")), {timeoutMs: 60_000, intervalMs: 50});
        expect(closes).toEqual([5_000]);
        expect(a.exitCode()).toBeNull();
        finish();
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("同版本的壳在运行时再启动：后来者转交开窗、以 0 退出，不开自己的服务端；先来的多出一个窗口", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        const b = fakeShell(root);
        await b.shell.run();
        expect(b.exitCode()).toBe(0);
        expect(a.open.size).toBe(2);
        // 关掉 a 的两个窗口：第一个是 window，第二个是 quit。
        expect(a.closeAndAllow(1)).toBe("window");
        await waitUntil("第一个窗口关掉", () => !a.open.has(1));
        expect(a.closeAndAllow(2)).toBe("quit");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("锁被不同版本的壳持有：启动页说明，只给退出；点退出后退出，不碰那个壳", async () => {
        const root = nextRoot();
        const other = await acquireDesktopLock({stateRoot: root, version: "0.0.1", report: () => undefined, onOpenWindow: () => ({ok: true})});
        if (!other.ok) throw new Error(other.reason);
        const b = fakeShell(root);
        const running = b.shell.run();
        await waitUntil("版本不同的说明", () => b.views.some((view) => view.kind === "error" && view.reason === "version-mismatch-shell"));
        expect(b.views.at(-1)).toMatchObject({kind: "error", detail: "0.0.1", actions: ["exit"]});
        b.shell.startupAction("exit");
        await running;
        expect(b.exitCode()).toBe(0);
        expect((await queryNeuroBook(root)).state).toBe("none");
        await other.claim.release();
    });

    it("启动中关掉启动页：启动作废，已经拉起的服务端停掉，放锁退出", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("开始拉起服务端", () => a.views.some((view) => view.kind === "starting"), {timeoutMs: 30_000});
        a.shell.windows.closeRequested(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
        expect(a.loaded).toEqual([]);
        await waitUntil("没有残留的服务端", async () => (await queryNeuroBook(root)).state === "none", {timeoutMs: 30_000, intervalMs: 100});
    }, 90_000);

    it("上次没有正常停止：启动页先说明，点继续后清掉记录、照常启动", async () => {
        const root = nextRoot();
        await mkdir(join(root, "logs", "desktop"), {recursive: true});
        await writeFile(join(root, "logs", "desktop", "unclean-stop.json"), "{}\n");
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("说明上次没有正常停止", () => a.views.some((view) => view.kind === "unclean-stop"));
        a.shell.startupAction("continue");
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        expect(await readUncleanStop(root)).toBeNull();
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("场景 5：另一个壳在确认关闭时点“退出”：新进程以 0 退出，之后不再转交、不再取锁或开窗", async () => {
        const root = nextRoot();
        const other = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: false, code: "closing"})});
        if (!other.ok) throw new Error(other.reason);
        try {
            const b = fakeShell(root);
            const running = b.shell.run();
            await waitUntil("正在确认关闭", () => b.views.some((view) => view.kind === "waiting-close"));
            b.shell.startupAction("exit");
            // run 交回说明取锁与重问的循环已经结束：之后那边取消关闭或放锁，这个进程都不会再来问、再取锁或开窗。
            await running;
            expect(b.exitCode()).toBe(0);
            expect(b.views.at(-1)).toEqual({kind: "waiting-close"});
        } finally {
            await other.claim.release();
        }
    });

    it.skipIf(process.platform === "win32")("监督进程停住、确认不了服务端已结束：壳停在停止中，不退出、不放锁；监督进程恢复、树结束后才记录、放锁、退出", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, env: {NBOOK_TEST_TARGET_STOP: "ignore"}, stopDeadlineMs: 100});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        const [target] = await records(root, "targets.jsonl");
        const supervisor = target?.supervisor ?? 0;
        const pid = target?.pid ?? 0;
        try {
            process.kill(supervisor, "SIGSTOP");
            expect(a.closeAndAllow(1)).toBe("quit");
            await waitUntil("owned-process 报告确认不了收口", () => a.events.includes("desktop.server.completion-failed"), {timeoutMs: 20_000, intervalMs: 50});
            expect(a.exitCode()).toBeNull();
            expect(await askRunningShell(root)).toEqual({kind: "stopping"});
            expect(alive(pid)).toBe(true);
            process.kill(supervisor, "SIGCONT");
            await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 20_000, intervalMs: 50});
            expect(alive(pid)).toBe(false);
            expect(await askRunningShell(root)).toEqual({kind: "lock-free"});
            expect(await readUncleanStop(root)).toMatchObject({forced: true});
        } finally {
            if (alive(supervisor)) process.kill(supervisor, "SIGCONT");
            if (alive(pid)) process.kill(-pid, "SIGKILL");
        }
    }, 60_000);

    it("自有服务端意外退出、重新启动还在拉起中时关掉最后一个窗口：以 quit 询问，第二代收到 stop、有序停止，壳以 0 退出", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, env: {NBOOK_TEST_TARGET_HOLD: "2"}, onServerExited: "restart"});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        const first = (await records(root, "targets.jsonl"))[0]?.pid ?? 0;
        let second = 0;
        try {
            process.kill(first, "SIGKILL");
            await waitUntil("第二代认领、停在启动中", async () => (await records(root, "targets.jsonl")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
            second = (await records(root, "targets.jsonl"))[1]?.pid ?? 0;
            expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: second, status: "starting"}});
            expect(a.closeAndAllow(1)).toBe("quit");
            await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
            expect(a.exitCode()).toBe(0);
            expect(await records(root, "stopped.jsonl")).toEqual([{generation: 2}]);
            expect(alive(second)).toBe(false);
            // 第一代意外退出有记录（它不经停止路径，也不写异常标记）；第二代经停止路径以 0 停完。
            expect(a.facts.filter((fact) => fact.startsWith("desktop.server."))).toEqual([`desktop.server.ready pid=${String(first)}`, expect.stringMatching(/^desktop\.server\.exited exitCode=/), "desktop.server.stopped forced=false exitCode=0"]);
            expect((await queryNeuroBook(root)).state).toBe("none");
            expect(await readUncleanStop(root)).toBeNull();
        } finally {
            if (second !== 0 && alive(second)) process.kill(second, "SIGKILL");
        }
    }, 60_000);

    it("场景 14：启动中关掉启动页、自有服务端停止超时被强制结束：记“没有正常停止”，下一次启动先提示", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, env: {NBOOK_TEST_TARGET_STOP: "ignore", NBOOK_TEST_TARGET_HOLD: "1"}, stopDeadlineMs: 100});
        void a.shell.run();
        await waitUntil("自有服务端认领、停在启动中", async () => (await queryNeuroBook(root)).state === "running", {timeoutMs: 30_000, intervalMs: 50});
        a.shell.windows.closeRequested(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.loaded).toEqual([]);
        expect((await queryNeuroBook(root)).state).toBe("none");
        expect(await readUncleanStop(root)).toMatchObject({forced: true});
        expect(a.facts).toContainEqual(expect.stringMatching(/^desktop\.server\.stopped forced=true exitCode=/));

        const b = fakeShell(root);
        const running = b.shell.run();
        await waitUntil("说明上次没有正常停止", () => b.views.length > 0);
        expect(b.views[0]?.kind).toBe("unclean-stop");
        b.shell.windows.closeRequested(1);
        await running;
        await waitUntil("壳退出", () => b.exitCode() !== null);
    }, 60_000);
});

describe("外部链接（desktop-shell.md 输出 38 到 40）", () => {
    const LINK = "nbook://install?source=github%3Ao%2Fr";
    const LATER = "nbook://market/add?url=https%3A%2F%2Fexample.com%2Findex.json";

    it("锁在同版本的壳手里：后来者带着启动参数里的链接转交（open-link）后以 0 退出；先来的把它置前、派发给就绪的窗口，不另开窗口", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        a.shell.windows.pageReady(1);
        const b = fakeShell(root, {initialLink: LINK});
        await b.shell.run();
        expect(b.exitCode()).toBe(0);
        expect(a.links).toEqual([[1, LINK]]);
        expect(a.focused).toContain(1);
        expect(a.open.size).toBe(1);
        expect(b.loaded).toEqual([]);
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("对方在确认关闭、再在停止：每一轮都带着同一条链接去问；对方放锁后自己取到锁，链接挂起，页面就绪时派发", async () => {
        const root = nextRoot();
        const received: string[] = [];
        const replies: OpenWindowReply[] = [{ok: false, code: "closing"}, {ok: false, code: "stopping"}];
        const other = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: true}), onOpenLink: (link) => {
            received.push(link);
            return replies[received.length - 1] ?? {ok: false, code: "stopping"};
        }});
        if (!other.ok) throw new Error(other.reason);
        const b = fakeShell(root, {initialLink: LINK});
        const running = b.shell.run();
        await waitUntil("两轮都问过", () => received.length >= 2, {timeoutMs: 30_000, intervalMs: 50});
        expect(received.every((link) => link === LINK)).toBe(true);
        expect(b.views.map((view) => view.kind)).toEqual(expect.arrayContaining(["waiting-close", "waiting-exit"]));
        await other.claim.release();
        await waitUntil("自己取到锁、窗口加载了页面", () => b.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        expect(b.links).toEqual([]);
        b.shell.windows.pageReady(1);
        expect(b.links).toEqual([[1, LINK]]);
        b.closeAndAllow(1);
        await running;
        await waitUntil("壳退出", () => b.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("取到锁之后收到的链接（macOS 的 open-url）：取锁之前到的留到取到锁、就绪时派发；之后到的直接派发；不合格的不收；停止中记一条", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        a.shell.openLink(LINK);
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        expect(a.links).toEqual([]);
        a.shell.windows.pageReady(1);
        expect(a.links).toEqual([[1, LINK]]);
        a.shell.openLink(LATER);
        expect(a.links).toEqual([[1, LINK], [1, LATER]]);
        a.shell.openLink("https://example.com");
        a.shell.openLink("nbook://x\u202ey");
        expect(a.links).toHaveLength(2);
        expect(a.events.filter((event) => event === "desktop.link.rejected")).toHaveLength(2);
        a.closeAndAllow(1);
        a.shell.openLink(LINK);
        expect(a.events).toContain("desktop.link.dropped");
        expect(a.links).toHaveLength(2);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
    }, 90_000);

    it("取锁之前到的链接被后来的覆盖：记一条 replaced（只记长度，不记链接）", () => {
        const a = fakeShell(nextRoot(), {initialLink: LINK});
        a.shell.openLink(LATER);
        expect(a.facts).toEqual([`desktop.link.replaced dropped-length=${String(LINK.length)}`]);
        a.shell.openLink(LINK);
        expect(a.facts.at(-1)).toBe(`desktop.link.replaced dropped-length=${String(LATER.length)}`);
        expect(a.facts.join("\n")).not.toContain("nbook://");
    });

    it("锁在不同版本的壳手里、带着链接：链接不会送出，记一条 dropped（只记原因与长度）", async () => {
        const root = nextRoot();
        const other = await acquireDesktopLock({stateRoot: root, version: "0.0.1", report: () => undefined, onOpenWindow: () => ({ok: true})});
        if (!other.ok) throw new Error(other.reason);
        const b = fakeShell(root, {initialLink: LINK});
        const running = b.shell.run();
        await waitUntil("版本不同的说明", () => b.views.some((view) => view.kind === "error" && view.reason === "version-mismatch-shell"));
        expect(b.facts).toContain(`desktop.link.dropped reason=version-mismatch length=${String(LINK.length)}`);
        b.shell.startupAction("exit");
        await running;
        await other.claim.release();
    });

    it("锁在同版本、却不认 open-link 的壳手里（没有应答）：链接丢掉，记一条 dropped", async () => {
        const root = nextRoot();
        const other = await acquireDesktopLock({stateRoot: root, report: () => undefined, onOpenWindow: () => ({ok: true})});
        if (!other.ok) throw new Error(other.reason);
        const b = fakeShell(root, {initialLink: LINK});
        const running = b.shell.run();
        await waitUntil("没有应答的说明", () => b.views.some((view) => view.kind === "error" && view.reason === "shell-unresponsive"));
        expect(b.facts).toContain(`desktop.link.dropped reason=unresponsive length=${String(LINK.length)}`);
        b.shell.startupAction("exit");
        await running;
        await other.claim.release();
    });
});

describe("桌面壳的更新（desktop-update 输出 8 到 10）", () => {
    const A = {version: "0.90.1", hash: "hasha"};
    const B = {version: "0.90.2", hash: "hashb"};
    /** 更新器替身：检查一律失败（不打扰），换上的结果由用例给。 */
    const fakeUpdater = (apply: UpdaterPort["apply"] = () => Promise.resolve({failed: "not expected"})): UpdaterPort & {checks: () => number} => {
        let checks = 0;
        return {
            local: A,
            check: () => ((checks += 1), Promise.resolve({ok: false, error: "offline"})),
            download: () => Promise.resolve({ok: false, error: "not expected"}),
            apply,
            results: () => Promise.resolve([]),
            helperRunning: () => Promise.resolve(false),
            checks: () => checks,
        };
    };
    const channel = async () => {
        const path = join(tmp, `channel-${String((sequence += 1))}`);
        await mkdir(path, {recursive: true});
        return path;
    };
    const writeState = (channelRoot: string, state: UpdateState) => fileUpdateState(channelRoot, () => undefined).write(state);
    const stateText = async (channelRoot: string) => (existsSync(join(channelRoot, UPDATE_STATE_FILE)) ? await readFile(join(channelRoot, UPDATE_STATE_FILE), "utf8") : null);
    const scripted = {entry: SCRIPTED};

    it("有可换的、没人在用：取桌面锁之前显示“正在更新”并交给更新器，不取锁、不拉起服务端；退出请求在这段放行", async () => {
        const root = nextRoot();
        const channelRoot = await channel();
        await writeState(channelRoot, {...EMPTY_UPDATE_STATE, downloaded: B});
        let applied!: () => void;
        const applying = new Promise<void>((resolve) => (applied = resolve));
        const updater = fakeUpdater(() => {
            applied();
            return Promise.resolve("exiting");
        });
        const a = fakeShell(root, {...scripted, source: "default", updates: {updater, channelRoot, openDownloadPage: () => undefined}});
        expect(a.shell.acceptsQuit).toBe(true);
        const running = a.shell.run();
        await applying;
        await running;
        expect(a.views).toContainEqual({kind: "updating", version: B.version});
        expect(a.shell.acceptsQuit).toBe(true);
        expect((await askRunningShell(root)).kind).toBe("lock-free");
        expect((await queryNeuroBook(root)).state).toBe("none");
        expect(a.exitCode()).toBeNull();
    }, 30_000);

    it("取到桌面锁之后退出请求不再放行；运行中检查更新", async () => {
        const root = nextRoot();
        const channelRoot = await channel();
        const updater = fakeUpdater();
        const a = fakeShell(root, {...scripted, source: "default", updates: {updater, channelRoot, openDownloadPage: () => undefined}});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
        expect(a.shell.acceptsQuit).toBe(false);
        await waitUntil("检查了一次", () => updater.checks() === 1);
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
    }, 60_000);

    it("别人持独占在发起换上：每秒重试；一直拿不到就报“另一个 NeuroBook 正在更新”，服务端与页面都没起来；持有者退出后“重试”就能启动", async () => {
        const root = nextRoot();
        const channelRoot = await channel();
        const child = Bun.spawn([process.execPath, HOLDER, channelRoot, "exclusive"], {stdin: "pipe", stdout: "pipe", stderr: "inherit"});
        try {
            const reader = child.stdout.getReader();
            expect(new TextDecoder().decode((await reader.read()).value).trim()).toBe("held");
            reader.releaseLock();
            const a = fakeShell(root, {...scripted, source: "env", updates: {updater: fakeUpdater(), channelRoot, openDownloadPage: () => undefined, installWaitMs: 1_200}});
            void a.shell.run();
            await waitUntil("启动错误", () => a.views.some((view) => view.kind === "error" && view.reason === "install-busy"), {timeoutMs: 10_000, intervalMs: 20});
            expect(a.views.at(-1)).toEqual({kind: "error", reason: "install-busy", detail: "", actions: ["retry", "exit"]});
            expect((await queryNeuroBook(root)).state).toBe("none");
            expect(a.loaded).toEqual([]);
            child.stdin.end();
            await child.exited;
            a.shell.startupAction("retry");
            await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
            a.closeAndAllow(1);
            await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
        } finally {
            child.kill();
        }
    }, 60_000);

    it("取锁后对账还在读结果时关掉启动页：等对账写完才放锁、退出，之后不建控制器、不检查", async () => {
        const root = nextRoot();
        const channelRoot = await channel();
        await writeState(channelRoot, {...EMPTY_UPDATE_STATE, downloaded: B, attempt: {version: B.version, hash: B.hash, from: A.hash, at: 0}});
        let answerResults!: (results: ReadonlyArray<ApplyResult>) => void;
        let asked = false;
        const updater = {...fakeUpdater(), results: () => ((asked = true), new Promise<ReadonlyArray<ApplyResult>>((resolve) => (answerResults = resolve)))};
        let checks = 0;
        updater.check = () => ((checks += 1), Promise.resolve({ok: false, error: "offline"}));
        const a = fakeShell(root, {...scripted, source: "default", updates: {updater, channelRoot, openDownloadPage: () => undefined}});
        void a.shell.run();
        await waitUntil("对账在读结果", () => asked, {timeoutMs: 10_000});
        a.shell.windows.closeRequested(1);
        await waitUntil("启动页关掉", () => a.open.size === 0);
        expect(a.exitCode()).toBeNull();
        expect((await askRunningShell(root)).kind).not.toBe("lock-free");
        answerResults([{version: B.version, hash: B.hash, success: false, phase: "swapping", modifiedAt: 1}]);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 10_000});
        expect(JSON.parse((await stateText(channelRoot)) ?? "null")).toMatchObject({attempt: null, failed: [B.hash], pendingNotice: {kind: "update-failed"}});
        expect(a.shell.updates).toBeNull();
        expect(checks).toBe(0);
    }, 30_000);

    it("单写者：设了 NBOOK_STATE_ROOT 的壳与缺省状态根的壳共用一份安装，只有后者读写状态文件；退出后共享锁放下", async () => {
        const channelRoot = await channel();
        // 上一次换上已成功（本地就是目标）：缺省状态根的壳对账时会写回。
        await writeState(channelRoot, {...EMPTY_UPDATE_STATE, downloaded: {version: "0.90.1", hash: "hasha"}, attempt: {version: A.version, hash: A.hash, from: "hashz", at: 0}});
        const before = await stateText(channelRoot);
        const envShell = fakeShell(nextRoot(), {...scripted, source: "env", updates: {updater: fakeUpdater(), channelRoot, openDownloadPage: () => undefined}});
        void envShell.shell.run();
        await waitUntil("设了环境变量的壳加载了页面", () => envShell.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
        expect(await stateText(channelRoot)).toBe(before);
        const defaultShell = fakeShell(nextRoot(), {...scripted, source: "default", updates: {updater: fakeUpdater(), channelRoot, openDownloadPage: () => undefined}});
        void defaultShell.shell.run();
        await waitUntil("缺省状态根的壳加载了页面", () => defaultShell.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
        expect(JSON.parse((await stateText(channelRoot)) ?? "null")).toEqual({...EMPTY_UPDATE_STATE, pendingNotice: {kind: "updated", version: A.version, forHash: A.hash, outcomeId: expect.any(String)}});
        envShell.closeAndAllow(1);
        defaultShell.closeAndAllow(1);
        await waitUntil("两个壳都退出", () => envShell.exitCode() !== null && defaultShell.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
        const probe = Bun.spawn([process.execPath, HOLDER, channelRoot, "exclusive"], {stdin: "pipe", stdout: "pipe", stderr: "inherit"});
        const reader = probe.stdout.getReader();
        expect(new TextDecoder().decode((await reader.read()).value).trim()).toBe("held");
        probe.stdin.end();
        await probe.exited;
    }, 90_000);
});

describe("托盘与后台（输出 28 到 31）", () => {
    /** 托盘退出取在跑的工作的替身：每次调用排一个，由测试交回结果。 */
    function manualWork() {
        const pending: Array<(work: WorkCheck) => void> = [];
        return {
            runningWork: () => new Promise<WorkCheck>((resolve) => void pending.push(resolve)),
            calls: () => pending.length,
            answer: (work: WorkCheck) => pending.at(-1)?.(work),
        };
    }
    const lastTray = (a: ReturnType<typeof fakeShell>) => a.trays.at(-1);

    it("设置是 tray：关最后一个窗口以 window 询问、留在后台，服务端还在；托盘退出向真实服务端取到没有工作，有序停止、以 0 退出", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {closeLastWindow: "tray"});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook"});
        expect(a.closeAndAllow(1)).toBe("window");
        await waitUntil("窗口关掉", () => a.open.size === 0);
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook（在后台运行）"});
        expect((await queryNeuroBook(root)).state).toBe("running");
        expect(a.exitCode()).toBeNull();
        a.shell.trayQuit();
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook（正在检查在跑的工作）"});
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
        expect(a.exitCode()).toBe(0);
        expect(a.quitWork).toEqual([]);
        expect(lastTray(a)?.visible).toBe(false);
        expect(a.facts).toContain("desktop.server.stopped forced=false exitCode=0");
        expect(a.facts.filter((fact) => fact.startsWith("desktop.tray."))).toEqual(["desktop.tray.quit check-work windows=0", "desktop.tray.quit-check count=0 uncertain=false voided=false"]);
        expect((await queryNeuroBook(root)).state).toBe("none");
    }, 90_000);

    it("有窗口时托盘退出：页面要问用户就把那个窗口置前，用户不同意则照常运行、还能再退出；日志写明每次点击走到哪一步", async () => {
        const a = fakeShell(nextRoot(), {entry: SCRIPTED, closeLastWindow: "tray"});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        const trayFacts = () => a.facts.filter((fact) => fact.startsWith("desktop.tray."));

        a.shell.trayQuit();
        const [id, generation, reason] = a.asks.at(-1)!;
        expect(reason).toBe("quit");
        a.shell.windows.pageAcked(id, generation);
        expect(a.focused).toEqual([]);
        await waitUntil("等回答的窗口被置前", () => a.focused.length === 1, {timeoutMs: 10_000, intervalMs: 50});
        expect(a.focused).toEqual([id]);
        // 问着的时候点“打开”仍能找到这个窗口。
        a.shell.trayOpen();
        expect(a.focused).toEqual([id, id]);
        expect(trayFacts()).toEqual([
            "desktop.tray.quit quitting windows=1",
            `desktop.tray.quit waiting-for-answer window=${String(id)}`,
            `desktop.tray.open focus window=${String(id)}`,
        ]);

        a.shell.windows.pageAnswered(id, generation, "deny");
        expect(a.shell.windows.stopping).toBe(false);
        a.shell.trayQuit();
        const again = a.asks.at(-1)!;
        a.shell.windows.pageAcked(again[0], again[1]);
        a.shell.windows.pageAnswered(again[0], again[1], "allow");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        a.shell.trayOpen();
        expect(trayFacts().at(-1)).toBe("desktop.tray.open refused stopping=true windows=0");
        expect(a.focused).toHaveLength(2);
    }, 60_000);

    it("托盘退出遇到在跑的工作：取的过程中再点不理；对话框的取消、打开、仍然退出各走一遍，开出窗口时对话框关掉、退出作废", async () => {
        const root = nextRoot();
        const work = manualWork();
        const a = fakeShell(root, {entry: SCRIPTED, closeLastWindow: "tray", runningWork: work.runningWork});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("进后台", () => a.open.size === 0);

        // 取消：对话框关掉，照旧在后台；对话框开着时再点“退出”把它置前（再显示一次）。
        a.shell.trayQuit();
        a.shell.trayQuit();
        expect(work.calls()).toBe(1);
        work.answer({count: 2, uncertain: false});
        await waitUntil("显示对话框", () => a.quitWork.length === 1);
        a.shell.trayQuit();
        expect(a.quitWork).toEqual([{count: 2, uncertain: false}, {count: 2, uncertain: false}]);
        a.shell.quitWorkChose("cancel");
        expect(a.quitWork.at(-1)).toBe("close");
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook（在后台运行）"});

        // 打开：取不到时也给对话框；点“打开 NeuroBook”开一个窗口，不退出。
        a.shell.trayQuit();
        work.answer({count: 0, uncertain: true});
        await waitUntil("显示对话框", () => a.quitWork.at(-1) !== "close");
        a.shell.quitWorkChose("open");
        expect(a.open.size).toBe(1);
        a.closeAndAllow(a.newest());
        await waitUntil("回到后台", () => a.open.size === 0);

        // 对话框开着时开窗转交开出了窗口：对话框关掉，之后的选择不理。
        a.shell.trayQuit();
        work.answer({count: 1, uncertain: false});
        await waitUntil("显示对话框", () => a.quitWork.at(-1) !== "close");
        expect(a.shell.windows.openWindowRequested()).toEqual({ok: true});
        expect(a.quitWork.at(-1)).toBe("close");
        a.shell.quitWorkChose("quit");
        expect(a.exitCode()).toBeNull();
        a.closeAndAllow(a.newest());
        await waitUntil("回到后台", () => a.open.size === 0);

        // 取的过程中点托盘“打开”：开出窗口，取回的“没有工作”不再用。
        a.shell.trayQuit();
        a.shell.trayOpen();
        expect(a.open.size).toBe(1);
        work.answer({count: 0, uncertain: false});
        await Bun.sleep(0);
        expect(a.exitCode()).toBeNull();
        expect(a.shell.windows.stopping).toBe(false);
        a.shell.trayOpen();
        expect(a.focused).toEqual([a.newest()]);
        a.closeAndAllow(a.newest());
        await waitUntil("回到后台", () => a.open.size === 0);

        // 仍然退出：有序停止、以 0 退出。
        a.shell.trayQuit();
        work.answer({count: 3, uncertain: true});
        await waitUntil("显示对话框", () => a.quitWork.at(-1) !== "close");
        a.shell.quitWorkChose("quit");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(await records(root, "stopped.jsonl")).toEqual([{generation: 1}]);
    }, 60_000);

    it("取在跑的工作的过程中：开窗转交开出窗口则作废；服务端意外退出则取回后直接退出，不弹对话框", async () => {
        const root = nextRoot();
        const work = manualWork();
        const a = fakeShell(root, {entry: SCRIPTED, closeLastWindow: "tray", onServerExited: "hold", runningWork: work.runningWork});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("进后台", () => a.open.size === 0);

        a.shell.trayQuit();
        expect(a.shell.windows.openWindowRequested()).toEqual({ok: true});
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook"});
        work.answer({count: 0, uncertain: false});
        await Bun.sleep(0);
        expect(a.shell.windows.stopping).toBe(false);
        a.closeAndAllow(a.newest());
        await waitUntil("回到后台", () => a.open.size === 0);

        a.shell.trayQuit();
        process.kill((await records(root, "targets.jsonl"))[0]?.pid ?? 0, "SIGKILL");
        await waitUntil("问用户", () => a.exitedAsks.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        work.answer({count: 0, uncertain: true});
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.quitWork).toEqual([]);
    }, 60_000);

    it("后台时自有服务端意外退出：对话框说没有窗口；对话框开着时点托盘退出，不取工作、直接退出", async () => {
        const root = nextRoot();
        const work = manualWork();
        const a = fakeShell(root, {entry: SCRIPTED, closeLastWindow: "tray", onServerExited: "hold", runningWork: work.runningWork});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("进后台", () => a.open.size === 0);
        process.kill((await records(root, "targets.jsonl"))[0]?.pid ?? 0, "SIGKILL");
        await waitUntil("问用户", () => a.exitedAsks.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.exitedAsks).toEqual([true]);
        expect(lastTray(a)?.visible).toBe(true);
        a.shell.trayQuit();
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(work.calls()).toBe(0);
    }, 60_000);

    it("后台时自有服务端意外退出：选“重新启动服务”后仍在后台，托盘退出停的是第二代；选“稍后”时壳退出", async () => {
        const restartRoot = nextRoot();
        const work = manualWork();
        const a = fakeShell(restartRoot, {entry: SCRIPTED, closeLastWindow: "tray", onServerExited: "restart", runningWork: work.runningWork});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        a.closeAndAllow(1);
        await waitUntil("进后台", () => a.open.size === 0);
        process.kill((await records(restartRoot, "targets.jsonl"))[0]?.pid ?? 0, "SIGKILL");
        await waitUntil("第二代就绪", () => a.facts.filter((fact) => fact.startsWith("desktop.server.ready")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.exitCode()).toBeNull();
        expect(lastTray(a)).toEqual({visible: true, tooltip: "NeuroBook（在后台运行）"});
        a.shell.trayQuit();
        work.answer({count: 0, uncertain: false});
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(await records(restartRoot, "stopped.jsonl")).toEqual([{generation: 2}]);

        const laterRoot = nextRoot();
        const b = fakeShell(laterRoot, {entry: SCRIPTED, closeLastWindow: "tray", onServerExited: "later"});
        void b.shell.run();
        await waitUntil("窗口加载了页面", () => b.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        b.closeAndAllow(1);
        await waitUntil("进后台", () => b.open.size === 0);
        process.kill((await records(laterRoot, "targets.jsonl"))[0]?.pid ?? 0, "SIGKILL");
        await waitUntil("壳退出", () => b.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(lastTray(b)?.visible).toBe(false);
    }, 90_000);

    it("设置是 tray 而托盘图标建不出来：关最后一个窗口以 quit 询问、停止；设置是 quit 时没有图标", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, closeLastWindow: "tray", trayFails: true});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        a.shell.setCloseLastWindow("quit");
        expect(lastTray(a)?.visible).toBe(false);
        a.shell.setCloseLastWindow("tray");
        expect(a.closeAndAllow(1)).toBe("quit");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
    }, 60_000);
});

describe("说好的重启（输出 36）", () => {
    it("服务端以 77 退出：不弹对话框，用上一次的端口带 --restarted 再拉起；之后退出壳，第二代经停止路径以 0 停完，不记没有正常停止", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        await waitUntil("第一代就绪", async () => (await queryNeuroBook(root)).state === "running", {timeoutMs: 30_000, intervalMs: 50});
        await writeFile(join(root, "exit-1"), "77");
        await waitUntil("第二代认领", async () => (await records(root, "targets.jsonl")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
        await waitUntil("第二代就绪", () => a.facts.filter((fact) => fact.startsWith("desktop.server.ready")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
        const [first, second] = await records(root, "targets.jsonl");
        // 第一次拉起带 --restart-supervised（服务端才肯接受重启请求），第二代另带一次性的 --restarted 与第一代报来的端口。
        expect(first?.args).toEqual(["--stop-stdin", "--restart-supervised"]);
        expect(second?.args).toEqual(["--stop-stdin", "--restart-supervised", "--restarted"]);
        expect(second?.ports).toEqual({http: "1", rpc: "2"});
        expect(a.exitedAsks).toEqual([]);
        expect(a.restartFailures).toEqual([]);

        expect(a.closeAndAllow(1)).toBe("quit");
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.exitCode()).toBe(0);
        expect(await records(root, "stopped.jsonl")).toEqual([{generation: 2}]);
        expect(await readUncleanStop(root)).toBeNull();
    }, 60_000);

    it("真实服务端：插件管理请求重启，壳不弹框、原端口拉起新进程，页面引导交出 restartedFrom；再退出壳不记没有正常停止", async () => {
        const root = nextRoot();
        const a = fakeShell(root);
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 60_000, intervalMs: 50});
        const url = a.loaded[0]![1];
        const bootstrap = async () => (await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, url))).json()) as {runId: string; restartedFrom: string | null};
        const before = await bootstrap();
        const first = await queryNeuroBook(root);
        if (first.state !== "running") throw new Error("没有实例");
        expect(await requestRestart(url)).toEqual({ok: true, value: {}});
        const next = await waitUntil("新服务端就绪", async () => {
            const found = await queryNeuroBook(root);
            return found.state === "running" && found.instance.pid !== first.instance.pid && found.instance.status === "ready" ? found.instance : undefined;
        }, {timeoutMs: 60_000, intervalMs: 50});
        expect({url: next.url, rpcUrl: next.rpcUrl}).toEqual({url: first.instance.url, rpcUrl: first.instance.rpcUrl});
        const after = await bootstrap();
        expect(after.restartedFrom).toBe(before.runId);
        expect(after.runId).not.toBe(before.runId);
        expect(a.exitedAsks).toEqual([]);
        expect(a.facts.filter((fact) => fact.startsWith("desktop.server.exited"))).toEqual(["desktop.server.exited exitCode=77"]);

        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 60_000, intervalMs: 50});
        expect(a.exitCode()).toBe(0);
        expect(await readUncleanStop(root)).toBeNull();
        expect((await queryNeuroBook(root)).state).toBe("none");
    }, 120_000);

    it("崩溃后选“重新启动服务”：不带 --restarted（窗口照旧停在“服务端已重启”页）", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, onServerExited: "restart"});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        process.kill((await records(root, "targets.jsonl"))[0]?.pid ?? 0, "SIGKILL");
        await waitUntil("第二代认领", async () => (await records(root, "targets.jsonl")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
        expect((await records(root, "targets.jsonl"))[1]?.args).toEqual(["--stop-stdin", "--restart-supervised"]);
        expect(a.exitedAsks).toEqual([false]);
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
    }, 60_000);

    it("77 之后拉起失败：用单独的文案（planned）弹一次对话框，之后的选择与崩溃相同；选“重新启动服务”那一次不带 --restarted", async () => {
        const root = nextRoot();
        const a = fakeShell(root, {entry: SCRIPTED, env: {NBOOK_TEST_TARGET_FAIL: "2"}, onServerExited: "restart"});
        void a.shell.run();
        await waitUntil("窗口加载了页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        await waitUntil("第一代就绪", async () => (await queryNeuroBook(root)).state === "running", {timeoutMs: 30_000, intervalMs: 50});
        await writeFile(join(root, "exit-1"), "77");
        // 第二代（带 --restarted）起不来，对话框才出现；选“重新启动服务”后第三代就绪。
        await waitUntil("第三代就绪", () => a.facts.filter((fact) => fact.startsWith("desktop.server.ready")).length === 2, {timeoutMs: 30_000, intervalMs: 50});
        expect(a.restartFailures).toEqual([{detail: "服务端在就绪前退出", planned: true}]);
        expect(a.exitedAsks).toEqual([false]);
        const generations = await records(root, "targets.jsonl");
        expect(generations.map((entry) => entry.args?.includes("--restarted"))).toEqual([false, true, false]);
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
    }, 60_000);

    it("其它退出码照旧弹意外退出的对话框；用户退出壳时服务端以 77 结束（撞在重启的排空上）不算没有正常停止", async () => {
        const root = nextRoot();
        const crashed = fakeShell(root, {entry: SCRIPTED, onServerExited: "hold"});
        void crashed.shell.run();
        await waitUntil("窗口加载了页面", () => crashed.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        await waitUntil("第一代就绪", async () => (await queryNeuroBook(root)).state === "running", {timeoutMs: 30_000, intervalMs: 50});
        await writeFile(join(root, "exit-1"), "3");
        await waitUntil("问用户", () => crashed.exitedAsks.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        expect((await records(root, "targets.jsonl")).length).toBe(1);

        const drainRoot = nextRoot();
        const draining = fakeShell(drainRoot, {entry: SCRIPTED, env: {NBOOK_TEST_TARGET_STOP_EXIT: "77"}});
        void draining.shell.run();
        await waitUntil("窗口加载了页面", () => draining.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 50});
        draining.closeAndAllow(1);
        await waitUntil("壳退出", () => draining.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 50});
        expect(draining.facts).toContain("desktop.server.stopped forced=false exitCode=77");
        expect(await readUncleanStop(drainRoot)).toBeNull();
    }, 60_000);
});

describe("外部 CLI 服务协同：异版本自救、同版本接管与末窗停服", () => {
    it("异版本服务端占着状态根：启动页提供 stop-server；有在跑工作时二次确认 force-stop-server，停完旧服务后自动拉起自有服务端", async () => {
        const root = nextRoot();
        const external = await claimNeuroBook({stateRoot: root, kind: "product", version: "0.20.0", report: () => undefined});
        if (!external.ok) throw new Error(external.reason);
        external.claim.publish({
            url: "http://127.0.0.1:4317/",
            rpcUrl: "ws://127.0.0.1:4318/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "old-run-1", runForm: "cli"},
        });
        const stopCalls: boolean[] = [];
        bindStopRequest(external.claim, ({force}) => {
            stopCalls.push(force === true);
            if (force !== true) {
                return {ok: false, code: "work-running", work: {items: [{plugin: "nbook.agent", project: null, text: "后台写作会话"}], failed: []}};
            }
            setImmediate(() => void external.claim.release());
            return {ok: true, pid: process.pid, runId: "old-run-1"};
        });

        const a = fakeShell(root, {entry: SCRIPTED});
        void a.shell.run();
        await waitUntil("显示异版本错误页", () => a.views.some((view) => view.kind === "error" && view.reason === "version-mismatch-server"));
        expect(a.views.at(-1)).toEqual({
            kind: "error",
            reason: "version-mismatch-server",
            detail: `0.20.0|${PRODUCT_VERSION}`,
            actions: ["stop-server", "exit"],
        });

        a.shell.startupAction("stop-server");
        await waitUntil("提示旧服务有工作在跑", () => a.views.some((view) => view.kind === "error" && view.reason === "version-mismatch-work"));
        expect(stopCalls).toEqual([false]);
        expect(a.views.at(-1)).toEqual({
            kind: "error",
            reason: "version-mismatch-work",
            detail: "0.20.0|1|0",
            actions: ["force-stop-server", "exit"],
        });

        a.shell.startupAction("force-stop-server");
        await waitUntil("自有服务端就绪并加载页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
        expect(stopCalls).toEqual([false, true]);
        a.shell.windows.pageReady(1);
        expect(a.ownerships).toEqual([[1, true]]);
        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
    }, 60_000);

    it("同版本外部 CLI 服务端：无感进入并通知 owned=false；adoptServer 先检在跑工作，force 接管后写 restart.json、原端口拉起自有服务端并恢复托盘", async () => {
        const root = nextRoot();
        const external = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!external.ok) throw new Error(external.reason);
        external.claim.publish({
            url: "http://127.0.0.1:4517/",
            rpcUrl: "ws://127.0.0.1:4518/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "cli-run-99", runForm: "cli"},
        });
        let blockWork = true;
        bindStopRequest(external.claim, ({force}) => {
            if (blockWork && force !== true) {
                return {ok: false, code: "work-running", work: {items: [{plugin: "nbook.agent", project: null, text: "Claude Code 工具调用"}], failed: []}};
            }
            setImmediate(() => void external.claim.release());
            return {ok: true, pid: process.pid, runId: "cli-run-99"};
        });

        const a = fakeShell(root, {entry: SCRIPTED, closeLastWindow: "tray"});
        void a.shell.run();
        await waitUntil("窗口直接连上外部同版本服务", () => a.loaded.length === 1, {timeoutMs: 10_000, intervalMs: 20});
        a.shell.windows.pageReady(1);
        expect(a.ownerships).toEqual([[1, false]]);
        expect(a.trays.at(-1)?.visible ?? false).toBe(false);

        const blocked = await a.shell.adoptServer({force: false});
        expect(blocked).toMatchObject({ok: false, code: "work-running"});
        blockWork = false;
        const adopted = await a.shell.adoptServer({force: true});
        expect(adopted).toEqual({ok: true});
        expect(a.ownerships).toEqual([[1, false], [1, true]]);
        expect(a.trays.at(-1)).toEqual({visible: true, tooltip: "NeuroBook"});
        const [spawned] = await records(root, "targets.jsonl");
        expect(spawned?.ports).toEqual({http: "4517", rpc: "4518"});
        expect(spawned?.args).toContain("--restarted");

        // 接管后已是桌面自有托管且设置为 tray：关窗留在后台，再从托盘退出有序停止自有服务端。
        expect(a.closeAndAllow(1)).toBe("window");
        await waitUntil("窗口关闭留在托盘", () => a.open.size === 0);
        expect(a.exitCode()).toBeNull();
        a.shell.windows.quitRequested();
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
        expect((await queryNeuroBook(root)).state).toBe("none");
    }, 60_000);

    it("同版本外部 CLI 服务端关最后一个窗口：选 allow-and-stop-server 时一并有序停止外部服务并退出壳", async () => {
        const root = nextRoot();
        const external = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!external.ok) throw new Error(external.reason);
        external.claim.publish({
            url: "http://127.0.0.1:4617/",
            rpcUrl: "ws://127.0.0.1:4618/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "cli-run-quit", runForm: "cli"},
        });
        let externalStopped = false;
        bindStopRequest(external.claim, () => {
            externalStopped = true;
            setImmediate(() => void external.claim.release());
            return {ok: true, pid: process.pid, runId: "cli-run-quit"};
        });

        const a = fakeShell(root, {entry: SCRIPTED});
        void a.shell.run();
        await waitUntil("窗口连上外部服务", () => a.loaded.length === 1, {timeoutMs: 10_000, intervalMs: 20});
        a.shell.windows.closeRequested(1);
        const ask = a.asks.at(-1)!;
        expect(ask[2]).toBe("external-server");
        a.shell.windows.pageAcked(1, ask[1]);
        a.shell.windows.pageAnswered(1, ask[1], "allow-and-stop-server");
        await waitUntil("壳退出且外部服务已释放", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
        expect(externalStopped).toBe(true);
        expect((await queryNeuroBook(root)).state).toBe("none");
    }, 60_000);

    it("阻断 #1 回归：末窗停服确认与强制接管确认均严格绑定原目标 runId，确认期间换上新实例 B 时绝不误停 B", async () => {
        // (1a) 末窗 allow-and-stop-server 期间原外部实例 A 退出、同根换上新实例 B：B 不被停掉，壳干净退出
        const quitRoot = nextRoot();
        const extA = await claimNeuroBook({stateRoot: quitRoot, kind: "product", report: () => undefined});
        if (!extA.ok) throw new Error(extA.reason);
        extA.claim.publish({
            url: "http://127.0.0.1:4627/",
            rpcUrl: "ws://127.0.0.1:4628/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "cli-gen-a", runForm: "cli"},
        });
        bindStopRequest(extA.claim, () => ({ok: true, pid: process.pid, runId: "cli-gen-a"}));

        const shellQuit = fakeShell(quitRoot, {entry: SCRIPTED});
        void shellQuit.shell.run();
        await waitUntil("连上外部实例 A", () => shellQuit.loaded.length === 1, {timeoutMs: 10_000, intervalMs: 20});
        shellQuit.shell.windows.closeRequested(1);
        const ask = shellQuit.asks.at(-1)!;
        expect(ask[2]).toBe("external-server");
        shellQuit.shell.windows.pageAcked(1, ask[1]);

        // 用户回答前 A 退出，同状态根拉起新一代 B（带在途工作）
        await extA.claim.release();
        const extB = await claimNeuroBook({stateRoot: quitRoot, kind: "product", report: () => undefined});
        if (!extB.ok) throw new Error(extB.reason);
        let bStopCalls = 0;
        try {
            extB.claim.publish({
                url: "http://127.0.0.1:4637/",
                rpcUrl: "ws://127.0.0.1:4638/rpc",
                extra: {plugins: {safeMode: false, items: []}, runId: "cli-gen-b", runForm: "cli"},
            });
            bindStopRequest(extB.claim, () => {
                bStopCalls += 1;
                setImmediate(() => void extB.claim.release());
                return {ok: true, pid: process.pid, runId: "cli-gen-b"};
            });

            shellQuit.shell.windows.pageAnswered(1, ask[1], "allow-and-stop-server");
            await waitUntil("壳退出", () => shellQuit.exitCode() !== null, {timeoutMs: 15_000, intervalMs: 20});
            expect(shellQuit.exitCode()).toBe(0);
            expect(bStopCalls).toBe(0);
            expect(shellQuit.events).toContain("desktop.external-server.changed");
            expect(await queryNeuroBook(quitRoot)).toMatchObject({state: "running", instance: {runId: "cli-gen-b", status: "ready"}});
        } finally {
            await extB.claim.release();
        }

        // (1b) 强制接管：第一轮对 A 收到 work-running，确认前换上带工作的 B，调 adoptServer({force: true}) 返回 instance-changed 且绝不误停 B
        const adoptRoot = nextRoot();
        const adoptA = await claimNeuroBook({stateRoot: adoptRoot, kind: "product", report: () => undefined});
        if (!adoptA.ok) throw new Error(adoptA.reason);
        adoptA.claim.publish({
            url: "http://127.0.0.1:4647/",
            rpcUrl: "ws://127.0.0.1:4648/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "adopt-gen-a", runForm: "cli"},
        });
        bindStopRequest(adoptA.claim, () => ({
            ok: false,
            code: "work-running",
            work: {items: [{plugin: "nbook.agent", project: null, text: "A 的写作任务"}], failed: []},
        }));

        const shellAdopt = fakeShell(adoptRoot, {entry: SCRIPTED});
        void shellAdopt.shell.run();
        await waitUntil("连上外部实例 A", () => shellAdopt.loaded.length === 1, {timeoutMs: 10_000, intervalMs: 20});
        const firstAdopt = await shellAdopt.shell.adoptServer({force: false});
        expect(firstAdopt).toMatchObject({ok: false, code: "work-running"});

        await adoptA.claim.release();
        const adoptB = await claimNeuroBook({stateRoot: adoptRoot, kind: "product", report: () => undefined});
        if (!adoptB.ok) throw new Error(adoptB.reason);
        let adoptBStopCalls = 0;
        try {
            adoptB.claim.publish({
                url: "http://127.0.0.1:4657/",
                rpcUrl: "ws://127.0.0.1:4658/rpc",
                extra: {plugins: {safeMode: false, items: []}, runId: "adopt-gen-b", runForm: "cli"},
            });
            bindStopRequest(adoptB.claim, () => {
                adoptBStopCalls += 1;
                setImmediate(() => void adoptB.claim.release());
                return {ok: true, pid: process.pid, runId: "adopt-gen-b"};
            });

            const forcedAdopt = await shellAdopt.shell.adoptServer({force: true});
            expect(forcedAdopt).toMatchObject({ok: false, code: "instance-changed"});
            expect(adoptBStopCalls).toBe(0);
            expect(await queryNeuroBook(adoptRoot)).toMatchObject({state: "running", instance: {runId: "adopt-gen-b", status: "ready"}});

            shellAdopt.shell.windows.closeRequested(1);
            const closeAsk = shellAdopt.asks.at(-1)!;
            shellAdopt.shell.windows.pageAcked(1, closeAsk[1]);
            shellAdopt.shell.windows.pageAnswered(1, closeAsk[1], "allow");
            await waitUntil("壳退出", () => shellAdopt.exitCode() !== null, {timeoutMs: 15_000, intervalMs: 20});
        } finally {
            await adoptB.claim.release();
        }
    }, 60_000);

    it("阻断 #2 回归：异版本自救受理后在旧服务慢排空期间保持 waiting-instance（不闪回错误页、只发一次停止），排空释放后自动拉起自有服务端", async () => {
        const root = nextRoot();
        const external = await claimNeuroBook({stateRoot: root, kind: "product", version: "0.20.0", report: () => undefined});
        if (!external.ok) throw new Error(external.reason);
        external.claim.publish({
            url: "http://127.0.0.1:4327/",
            rpcUrl: "ws://127.0.0.1:4328/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "old-draining-1", runForm: "cli"},
        });
        let stopCount = 0;
        const enteredStopping = Promise.withResolvers<void>();
        bindStopRequest(external.claim, () => {
            stopCount += 1;
            external.claim.stopping();
            enteredStopping.resolve();
            return {ok: true, pid: process.pid, runId: "old-draining-1"};
        });

        const a = fakeShell(root, {entry: SCRIPTED});
        void a.shell.run();
        await waitUntil("显示异版本错误页", () => a.views.some((view) => view.kind === "error" && view.reason === "version-mismatch-server"));

        const mismatchCountBefore = a.views.filter((v) => v.kind === "error" && v.reason === "version-mismatch-server").length;
        a.shell.startupAction("stop-server");
        await enteredStopping.promise;
        await waitUntil("进入等待旧实例退出视图", () => {
            const last = a.views.at(-1);
            return last?.kind === "waiting-instance" && last.status === "stopping" ? true : undefined;
        });

        // 排空期间 hello 持续返回 0.20.0 / stopping：绝不能闪回 version-mismatch-server，也绝不重复发 stop
        const qDuring = await queryNeuroBook(root);
        expect(qDuring).toMatchObject({state: "running", instance: {version: "0.20.0", status: "stopping"}});
        expect(a.views.filter((v) => v.kind === "error" && v.reason === "version-mismatch-server")).toHaveLength(mismatchCountBefore);
        expect(stopCount).toBe(1);

        // 放行旧服务释放认领：无需第二次点击，自动拉起自有服务端并加载页面
        await external.claim.release();
        await waitUntil("自有服务端就绪并加载页面", () => a.loaded.length === 1, {timeoutMs: 30_000, intervalMs: 20});
        expect(stopCount).toBe(1);
        expect(a.views.filter((v) => v.kind === "error" && v.reason === "version-mismatch-server")).toHaveLength(mismatchCountBefore);

        a.closeAndAllow(1);
        await waitUntil("壳退出", () => a.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});
    }, 60_000);

    it("重要 #6 & #7 回归：接管继承原 NBOOK_HOST=localhost 且首次端口冲突失败后重试仍保留 restartedFrom；写标记期间关末窗零残留自有进程", async () => {
        // (#6) 外部 localhost 实例接管：首次绑定因端口被临时占用失败，释放端口再试仍以 localhost 原端口启动且 browser-bootstrap 报告 restartedFrom
        const hostRoot = nextRoot();
        const probe = Bun.serve({hostname: "localhost", port: 0, fetch: () => new Response()});
        const targetHttpPort = probe.port!;
        await probe.stop(true);
        const probeRpc = Bun.serve({hostname: "localhost", port: 0, fetch: () => new Response()});
        const targetRpcPort = probeRpc.port!;
        await probeRpc.stop(true);

        const extHost = await claimNeuroBook({stateRoot: hostRoot, kind: "product", report: () => undefined});
        if (!extHost.ok) throw new Error(extHost.reason);
        extHost.claim.publish({
            url: `http://localhost:${String(targetHttpPort)}/`,
            rpcUrl: `ws://localhost:${String(targetRpcPort)}/rpc`,
            extra: {plugins: {safeMode: false, items: []}, runId: "localhost-run-a", runForm: "cli"},
        });
        let blocker: ReturnType<typeof Bun.serve> | null = null;
        bindStopRequest(extHost.claim, () => {
            setImmediate(() => {
                void extHost.claim.release().then(() => {
                    blocker = Bun.serve({hostname: "localhost", port: targetHttpPort, fetch: () => new Response("occupied")});
                });
            });
            return {ok: true, pid: process.pid, runId: "localhost-run-a"};
        });

        const shellHost = fakeShell(hostRoot, {
            env: {NBOOK_EXCLUDE_PLUGINS: "nbook.agent,nbook.bots,nbook.telemetry,nbook.feedback,nbook.account"},
        });
        void shellHost.shell.run();
        await waitUntil("连上 localhost 外部实例", () => shellHost.loaded.length === 1, {timeoutMs: 15_000, intervalMs: 20});

        try {
            const firstTry = await shellHost.shell.adoptServer({force: false});
            expect(firstTry.ok).toBe(false);
        } finally {
            await (blocker as ReturnType<typeof Bun.serve> | null)?.stop(true);
            blocker = null;
        }

        const retryTry = await shellHost.shell.adoptServer({force: false});
        expect(retryTry).toEqual({ok: true});
        const bootstrap = await (await fetch(`http://localhost:${String(targetHttpPort)}${BROWSER_BOOTSTRAP_PATH}`)).json() as {restartedFrom: string | null};
        expect(bootstrap.restartedFrom).toBe("localhost-run-a");
        shellHost.closeAndAllow(1);
        await waitUntil("壳退出", () => shellHost.exitCode() !== null, {timeoutMs: 30_000, intervalMs: 20});

        // (#7a) 接管写 restart.json 期间用户关掉末窗（external-server -> allow）：退出路径不遗留任何新拉起的自有服务端
        const raceRoot = nextRoot();
        await mkdir(join(raceRoot, "run"), {recursive: true});
        const extRace = await claimNeuroBook({stateRoot: raceRoot, kind: "product", report: () => undefined});
        if (!extRace.ok) throw new Error(extRace.reason);
        extRace.claim.publish({
            url: "http://127.0.0.1:4677/",
            rpcUrl: "ws://127.0.0.1:4678/rpc",
            extra: {plugins: {safeMode: false, items: []}, runId: "race-run-a", runForm: "cli"},
        });
        const markerBox: {held: Awaited<ReturnType<typeof holdLock>> | null} = {held: null};
        const markerPaused = Promise.withResolvers<void>();
        bindStopRequest(extRace.claim, () => {
            setImmediate(() => {
                void (async () => {
                    markerBox.held = await holdLock(join(raceRoot, "run", "restart.lock"), () => undefined);
                    await extRace.claim.release();
                    markerPaused.resolve();
                })();
            });
            return {ok: true, pid: process.pid, runId: "race-run-a"};
        });

        const shortcutGate = Promise.withResolvers<void>();
        const shellRace = fakeShell(raceRoot, {
            entry: SCRIPTED,
            shortcuts: {close: () => shortcutGate.promise},
        });
        void shellRace.shell.run();
        await waitUntil("连上外部实例", () => shellRace.loaded.length === 1, {timeoutMs: 10_000, intervalMs: 20});

        const adoptingTask = shellRace.shell.adoptServer({force: false});
        await markerPaused.promise;
        // 此时旧外部实例已释放认领，adoptServer 卡在 writeRestartMarker 等锁；同时触发末窗关闭并回答 allow
        shellRace.shell.windows.closeRequested(1);
        const raceAsk = shellRace.asks.at(-1)!;
        shellRace.shell.windows.pageAcked(1, raceAsk[1]);
        shellRace.shell.windows.pageAnswered(1, raceAsk[1], "allow");
        await waitUntil("窗口已关闭", () => shellRace.open.size === 0);

        if (markerBox.held !== null && markerBox.held.ok) await markerBox.held.lock.release();
        const raceResult = await adoptingTask;
        expect(raceResult.ok).toBe(false);
        shortcutGate.resolve();
        await waitUntil("壳退出", () => shellRace.exitCode() !== null, {timeoutMs: 15_000, intervalMs: 20});
        expect(await queryNeuroBook(raceRoot)).toEqual({state: "none"});
        expect(await records(raceRoot, "targets.jsonl")).toEqual([]);
    }, 90_000);
});
