/**
 * 原生 WebSocket Chrome CDP 会话管理与后台静默提取器（radar.data-layer 输出 10、11）。
 *
 * 工程与体验准则：
 * 1. 优先非破坏附着本机已有调试端口（`/json/version`），绝不强杀用户主浏览器进程；
 * 2. 未就绪且允许自动拉起时，使用 `<StateRoot>/radar/chrome-profile`（`0700`）启动专用浏览器实例；
 * 3. 默认创建后台标签页（`Target.createTarget({ url, background: true })`）不抢焦点，并在 `finally` 中关闭；
 * 4. 命中人机验证页时立即停止自动刷新，激活该标签页并回调 `onCaptchaWaiting` 通知宿主转入 `waiting` 状态，
 *    等待用户在真实窗口手动完成验证，绝不尝试任何自动化破解或绕过验证码动作。
 */

import {spawn} from "node:child_process";
import type {ChildProcess} from "node:child_process";
import {chmodSync, mkdirSync} from "node:fs";
import {join} from "node:path";

import {RadarError} from "../errors";
import {createSystemRadarClock, isAbortError} from "../http/client";
import type {RadarClock} from "../http/client";
import {discoverLocalBrowserExecutable, validateLoopbackCdpEndpoint} from "./endpoint";

export interface CdpSocketLike {
    send(data: string): void;
    close(): void;
    addEventListener(type: "open" | "message" | "error" | "close", listener: (event: {readonly data?: unknown}) => void): void;
}

export interface CdpVersionPayload {
    readonly Browser?: string;
    readonly webSocketDebuggerUrl?: string;
}

export interface SpawnedBrowserHandle {
    readonly pid: number | undefined;
    kill(): void;
    isAlive(): boolean;
}

export interface CdpCaptchaWaitEvent {
    readonly url: string;
    readonly reason: string;
}

export interface CdpPageSession {
    navigate(url: string, signal?: AbortSignal): Promise<void>;
    evaluateJson<T = unknown>(expression: string, signal?: AbortSignal): Promise<T>;
    activateTab(): Promise<void>;
}

export interface CdpWithPageOptions {
    readonly signal?: AbortSignal;
    readonly captchaTimeoutMs?: number;
    readonly captchaPollIntervalMs?: number;
    readonly contentReadySelector?: string;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CdpBrowserManagerOptions {
    readonly radarDir: string;
    readonly endpoint?: string | number;
    readonly autoLaunch?: boolean;
    readonly clock?: RadarClock;
    readonly fetch?: typeof globalThis.fetch;
    readonly createWebSocket?: (wsUrl: string) => CdpSocketLike;
    readonly discoverExecutable?: () => string | null;
    readonly spawnBrowser?: (executable: string, args: readonly string[], profileDir: string) => SpawnedBrowserHandle;
}

interface CdpRpcClient {
    send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>, sessionId?: string, signal?: AbortSignal): Promise<T>;
    close(): void;
}

const CAPTCHA_DETECT_SCRIPT = (readySelector: string): string => `JSON.stringify((function(){
    var sel = ${JSON.stringify(readySelector)};
    if (sel && document.querySelectorAll(sel).length > 0) {
        return { blocked: false, reason: "" };
    }
    if (document.querySelectorAll('a[href*="/book/"], a[href*="/page/"], .book-item, li[data-rid]').length >= 3) {
        return { blocked: false, reason: "" };
    }
    var text = document.body ? String(document.body.innerText || "").slice(0, 2400).toLowerCase() : "";
    var markers = ["captcha", "安全验证", "人机验证", "请完成验证", "拖动滑块", "滑动验证", "访问验证", "异常请求", "turnstile", "recaptcha", "hcaptcha"];
    for (var i = 0; i < markers.length; i++) {
        if (text.indexOf(markers[i]) !== -1) {
            return { blocked: true, reason: markers[i] };
        }
    }
    return { blocked: false, reason: "" };
})())`;

export class CdpBrowserManager {
    private readonly radarDir: string;
    private endpoint: string | number;
    private autoLaunch: boolean;
    private readonly clock: RadarClock;
    private readonly fetchImpl: typeof globalThis.fetch;
    private readonly createWsImpl: (wsUrl: string) => CdpSocketLike;
    private readonly discoverExecImpl: () => string | null;
    private readonly spawnBrowserImpl: (executable: string, args: readonly string[], profileDir: string) => SpawnedBrowserHandle;
    private managedProcess: SpawnedBrowserHandle | null = null;

    constructor(options: CdpBrowserManagerOptions) {
        this.radarDir = options.radarDir;
        this.endpoint = options.endpoint ?? 9222;
        this.autoLaunch = options.autoLaunch ?? false;
        this.clock = options.clock ?? createSystemRadarClock();
        this.fetchImpl = options.fetch ?? globalThis.fetch;
        this.createWsImpl = options.createWebSocket ?? ((wsUrl) => new WebSocket(wsUrl) as unknown as CdpSocketLike);
        this.discoverExecImpl = options.discoverExecutable ?? (() => discoverLocalBrowserExecutable());
        this.spawnBrowserImpl = options.spawnBrowser ?? defaultSpawnBrowser;
    }

    configure(patch: {readonly endpoint?: string | number; readonly autoLaunch?: boolean}): void {
        if (patch.endpoint !== undefined) {
            validateLoopbackCdpEndpoint(patch.endpoint);
            this.endpoint = patch.endpoint;
        }
        if (patch.autoLaunch !== undefined) {
            this.autoLaunch = patch.autoLaunch;
        }
    }

    async probeStatus(signal?: AbortSignal): Promise<{readonly endpoint: string; readonly reachable: boolean; readonly browserVersion: string | null; readonly autoLaunchEnabled: boolean}> {
        const parsed = validateLoopbackCdpEndpoint(this.endpoint);
        const version = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
        return {
            endpoint: parsed.httpBaseUrl,
            reachable: version !== null,
            browserVersion: version?.Browser ?? null,
            autoLaunchEnabled: this.autoLaunch,
        };
    }

    /**
     * 打开一个后台静默标签页访问 `url` 并执行回调 `run`，结束后无论成败均关闭该后台标签页。
     */
    async withPage<T>(
        url: string,
        run: (page: CdpPageSession) => Promise<T>,
        options: CdpWithPageOptions = {},
    ): Promise<T> {
        const wsDebuggerUrl = await this.ensureBrowserDebuggerWsUrl(options.signal);
        const rpc = await connectCdpRpc(wsDebuggerUrl, this.createWsImpl, options.signal);
        let targetId: string | null = null;

        try {
            const created = await rpc.send<{readonly targetId?: string}>(
                "Target.createTarget",
                {url: "about:blank", background: true},
                undefined,
                options.signal,
            );
            if (typeof created.targetId !== "string" || created.targetId === "") {
                throw new RadarError("cdp-unavailable", "CDP Target.createTarget did not return a targetId");
            }
            targetId = created.targetId;

            const attached = await rpc.send<{readonly sessionId?: string}>(
                "Target.attachToTarget",
                {targetId, flatten: true},
                undefined,
                options.signal,
            );
            if (typeof attached.sessionId !== "string" || attached.sessionId === "") {
                throw new RadarError("cdp-unavailable", "CDP Target.attachToTarget did not return a sessionId");
            }
            const sessionId = attached.sessionId;

            await rpc.send("Page.enable", {}, sessionId, options.signal);
            await rpc.send("Runtime.enable", {}, sessionId, options.signal);

            const page: CdpPageSession = {
                navigate: async (nextUrl: string, navSignal?: AbortSignal): Promise<void> => {
                    const effectiveSignal = navSignal ?? options.signal;
                    await rpc.send("Page.navigate", {url: nextUrl}, sessionId, effectiveSignal);
                    await this.waitForDocumentComplete(rpc, sessionId, effectiveSignal);
                },
                evaluateJson: async <R = unknown>(expression: string, evalSignal?: AbortSignal): Promise<R> => {
                    const effectiveSignal = evalSignal ?? options.signal;
                    const evaluated = await rpc.send<{
                        readonly result?: {readonly type?: string; readonly value?: unknown; readonly description?: string};
                        readonly exceptionDetails?: {readonly text?: string};
                    }>(
                        "Runtime.evaluate",
                        {expression, returnByValue: true, awaitPromise: true},
                        sessionId,
                        effectiveSignal,
                    );
                    if (evaluated.exceptionDetails !== undefined) {
                        throw new Error(`CDP Runtime.evaluate threw: ${evaluated.exceptionDetails.text ?? "exception"}`);
                    }
                    const val = evaluated.result?.value;
                    if (typeof val === "string") {
                        return JSON.parse(val) as R;
                    }
                    return val as R;
                },
                activateTab: async (): Promise<void> => {
                    if (targetId !== null) {
                        await rpc.send("Target.activateTarget", {targetId}, undefined, options.signal);
                    }
                },
            };

            await page.navigate(url, options.signal);
            await this.guardCaptchaWithoutBypass(page, url, options);
            return await run(page);
        } finally {
            if (targetId !== null) {
                try {
                    await rpc.send("Target.closeTarget", {targetId});
                } catch {
                    // 连接已断时忽略标签页回收异常。
                }
            }
            rpc.close();
        }
    }

    close(): void {
        if (this.managedProcess !== null) {
            this.managedProcess.kill();
            this.managedProcess = null;
        }
    }

    private async ensureBrowserDebuggerWsUrl(signal?: AbortSignal): Promise<string> {
        const parsed = validateLoopbackCdpEndpoint(this.endpoint);
        const existing = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
        if (existing?.webSocketDebuggerUrl !== undefined) {
            const wsParsed = validateLoopbackCdpEndpoint(existing.webSocketDebuggerUrl);
            if (wsParsed.port > 0) return existing.webSocketDebuggerUrl;
        }

        if (!this.autoLaunch) {
            throw new RadarError("cdp-unavailable", `no Chrome CDP endpoint reachable at ${parsed.httpBaseUrl} and autoLaunch is disabled`);
        }

        const executable = this.discoverExecImpl();
        if (executable === null) {
            throw new RadarError("cdp-unavailable", "could not locate Chrome, Edge, or Chromium executable on this machine");
        }

        const profileDir = join(this.radarDir, "chrome-profile");
        mkdirSync(profileDir, {recursive: true, mode: 0o700});
        try {
            chmodSync(profileDir, 0o700);
        } catch {
            // Windows 文件系统不支持 POSIX chmod 时跳过。
        }

        const args = [
            `--remote-debugging-address=127.0.0.1`,
            `--remote-debugging-port=${String(parsed.port)}`,
            `--user-data-dir=${profileDir}`,
            "--no-first-run",
            "--no-default-browser-check",
            "about:blank",
        ];

        const spawned = this.spawnBrowserImpl(executable, args, profileDir);
        this.managedProcess = spawned;

        for (let attempt = 0; attempt < 25; attempt += 1) {
            if (signal?.aborted) {
                throw new RadarError("cdp-unavailable", "aborted while waiting for dedicated Chrome CDP startup");
            }
            if (!spawned.isAlive()) {
                throw new RadarError("cdp-unavailable", "spawned Chrome process exited before opening CDP port");
            }
            const probed = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
            if (probed?.webSocketDebuggerUrl !== undefined) {
                if (!spawned.isAlive()) {
                    throw new RadarError("cdp-unavailable", "CDP port responded after spawned Chrome exited (port ownership mismatch)");
                }
                validateLoopbackCdpEndpoint(probed.webSocketDebuggerUrl);
                return probed.webSocketDebuggerUrl;
            }
            await this.clock.sleep(150, signal);
        }

        throw new RadarError("cdp-unavailable", `timed out waiting for dedicated Chrome CDP at ${parsed.httpBaseUrl}`);
    }

    private async tryFetchVersion(httpBaseUrl: string, signal?: AbortSignal): Promise<CdpVersionPayload | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2_500);
        const onAbort = (): void => controller.abort();
        if (signal?.aborted) {
            clearTimeout(timer);
            return null;
        }
        signal?.addEventListener("abort", onAbort, {once: true});
        try {
            const res = await this.fetchImpl(`${httpBaseUrl}/json/version`, {signal: controller.signal});
            if (!res.ok) return null;
            const payload = (await res.json()) as CdpVersionPayload;
            if (typeof payload.webSocketDebuggerUrl !== "string" || payload.webSocketDebuggerUrl === "") {
                return null;
            }
            return payload;
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
        }
    }

    private async waitForDocumentComplete(rpc: CdpRpcClient, sessionId: string, signal?: AbortSignal): Promise<void> {
        for (let i = 0; i < 40; i += 1) {
            const evalRes = await rpc.send<{readonly result?: {readonly value?: unknown}}>(
                "Runtime.evaluate",
                {expression: "document.readyState", returnByValue: true},
                sessionId,
                signal,
            );
            const state = evalRes.result?.value;
            if (state === "complete" || state === "interactive") return;
            await this.clock.sleep(100, signal);
        }
    }

    /**
     * 验证码安全边界：一旦识别人机验证页，绝不尝试点击、计算或绕过，
     * 仅激活标签页提示用户本人在浏览器手动完成，并被动轮询页面是否已恢复为业务内容。
     */
    private async guardCaptchaWithoutBypass(
        page: CdpPageSession,
        url: string,
        options: CdpWithPageOptions,
    ): Promise<void> {
        const checkScript = CAPTCHA_DETECT_SCRIPT(options.contentReadySelector ?? "");
        const initial = await page.evaluateJson<{readonly blocked: boolean; readonly reason: string}>(checkScript, options.signal);
        if (!initial?.blocked) return;

        await page.activateTab();
        options.onCaptchaWaiting?.({url, reason: initial.reason});

        const timeoutMs = Math.max(100, options.captchaTimeoutMs ?? 120_000);
        const pollMs = Math.max(50, options.captchaPollIntervalMs ?? 3_000);
        const deadline = this.clock.now() + timeoutMs;

        while (this.clock.now() < deadline) {
            try {
                await this.clock.sleep(Math.min(pollMs, Math.max(1, deadline - this.clock.now())), options.signal);
            } catch (err) {
                if (isAbortError(err)) throw err;
                throw err;
            }
            const next = await page.evaluateJson<{readonly blocked: boolean; readonly reason: string}>(checkScript, options.signal);
            if (!next?.blocked) {
                options.onCaptchaResolved?.(url);
                return;
            }
        }

        throw new RadarError("captcha-timeout", `timed out waiting for manual CAPTCHA completion on ${url}`);
    }
}

function defaultSpawnBrowser(executable: string, args: readonly string[]): SpawnedBrowserHandle {
    let exited = false;
    const child: ChildProcess = spawn(executable, [...args], {
        detached: false,
        stdio: "ignore",
        windowsHide: false,
    });
    child.on("exit", () => {
        exited = true;
    });
    child.on("error", () => {
        exited = true;
    });
    return {
        pid: child.pid,
        isAlive: () => !exited && child.exitCode === null,
        kill: () => {
            if (!exited) {
                child.kill();
            }
        },
    };
}

async function connectCdpRpc(
    wsUrl: string,
    createWebSocket: (url: string) => CdpSocketLike,
    signal?: AbortSignal,
): Promise<CdpRpcClient> {
    if (signal?.aborted) throw new Error("CDP connection aborted");
    const ws = createWebSocket(wsUrl);
    let nextId = 1;
    let closed = false;
    const pending = new Map<number, {
        readonly resolve: (value: unknown) => void;
        readonly reject: (err: Error) => void;
        readonly cleanupAbort?: () => void;
    }>();

    const failAll = (reason: Error): void => {
        if (closed) return;
        closed = true;
        for (const entry of pending.values()) {
            entry.cleanupAbort?.();
            entry.reject(reason);
        }
        pending.clear();
    };

    ws.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return;
        let msg: {readonly id?: number; readonly result?: unknown; readonly error?: {readonly message?: string}};
        try {
            msg = JSON.parse(event.data) as typeof msg;
        } catch {
            return;
        }
        if (typeof msg.id !== "number") return;
        const waiter = pending.get(msg.id);
        if (waiter === undefined) return;
        pending.delete(msg.id);
        waiter.cleanupAbort?.();
        if (msg.error !== undefined) {
            waiter.reject(new Error(`CDP RPC error: ${msg.error.message ?? "unknown"}`));
        } else {
            waiter.resolve(msg.result ?? {});
        }
    });

    ws.addEventListener("close", () => failAll(new Error("CDP WebSocket closed")));
    ws.addEventListener("error", () => failAll(new Error("CDP WebSocket connection error")));

    await new Promise<void>((resolve, reject) => {
        let opened = false;
        const onAbort = (): void => {
            if (!opened) {
                ws.close();
                reject(new Error("CDP WebSocket open aborted"));
            }
        };
        signal?.addEventListener("abort", onAbort, {once: true});
        ws.addEventListener("open", () => {
            opened = true;
            signal?.removeEventListener("abort", onAbort);
            resolve();
        });
        ws.addEventListener("error", () => {
            if (!opened) {
                signal?.removeEventListener("abort", onAbort);
                reject(new RadarError("cdp-unavailable", `failed to open CDP WebSocket ${wsUrl}`));
            }
        });
    });

    return {
        send: <T = Record<string, unknown>>(
            method: string,
            params: Record<string, unknown> = {},
            sessionId?: string,
            callSignal?: AbortSignal,
        ): Promise<T> => {
            if (closed) return Promise.reject(new Error("CDP RPC client is already closed"));
            if (callSignal?.aborted) return Promise.reject(new Error("CDP RPC call aborted"));
            const id = nextId;
            nextId += 1;

            return new Promise<T>((resolve, reject) => {
                const onCallAbort = (): void => {
                    const entry = pending.get(id);
                    if (entry !== undefined) {
                        pending.delete(id);
                        reject(new Error(`CDP RPC ${method} aborted`));
                    }
                };
                callSignal?.addEventListener("abort", onCallAbort, {once: true});
                const cleanupAbort = callSignal !== undefined
                    ? () => callSignal.removeEventListener("abort", onCallAbort)
                    : undefined;

                pending.set(id, {
                    resolve: (val) => resolve(val as T),
                    reject,
                    cleanupAbort,
                });

                const payload: Record<string, unknown> = {id, method, params};
                if (sessionId !== undefined) payload.sessionId = sessionId;
                ws.send(JSON.stringify(payload));
            });
        },
        close: () => {
            failAll(new Error("CDP RPC client closed"));
            ws.close();
        },
    };
}
