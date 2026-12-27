/**
 * 原生 WebSocket Chrome CDP 双轨会话管理器（docs/specs/radar/data-layer.md 输出 10、11、失败码 4–8）：
 *
 * 1. **双轨端口分离**：
 *    - `managed_dynamic`（托管专用实例）：以 `--user-data-dir=<StateRoot>/radar/chrome-profile`（`0700`）、
 *      `--remote-debugging-address=127.0.0.1` 与 **`--remote-debugging-port=0`** 启动本机浏览器，
 *      直接读取 `<chrome-profile>/DevToolsActivePort` 获取内核分配的动态随机回环端口与 WebSocket 路径，
 *      100% 避开固定 `9222` 端口冲突且绝不强杀用户主浏览器；
 *    - `external_attach`（附着已有调试端口）：探测用户显式配置的回环端口 `/json/version`；
 *      开启 `requireExternalConfirmation` 时，首次连接新目标实例必须经用户确认归属（`confirmExternalTarget`），
 *      否则以 `cdp-unconfirmed-target` 拒绝；
 * 2. **无人值守 `0s` 跳过与有人值守挂起协同**：
 *    - `unattended: true` 时命中人机验证页 `0s` 立即跳过、不开前台焦点，直接抛 `captcha-timeout`；
 *    - 有人值守会话下激活该标签页并回调 `onCaptchaWaiting`，等待人工完成验证（绝不自动破解或绕过验证码）；
 * 3. **四态分离状态查询**（`CdpFourStateStatus`）：将端口连接、站点登录、内容阅读权限与验证码状态拆为四项独立布尔/可空状态。
 */

import {spawn} from "node:child_process";
import type {ChildProcess} from "node:child_process";
import {chmodSync, existsSync, mkdirSync, readFileSync, rmSync} from "node:fs";
import {join} from "node:path";

import type {CdpFourStateStatus, RadarCdpPageExecutor, RadarCdpPageSession, RadarCdpWithPageOptions} from "../contracts";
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

export type CdpPageSession = RadarCdpPageSession;

export interface CdpWithPageOptions extends RadarCdpWithPageOptions {
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CdpBrowserManagerOptions {
    readonly radarDir: string;
    /** 显式传入非 0 端口/URL 时进入 `external_attach` 轨；缺省或 `0` 时走 `managed_dynamic` 动态 `0` 端口轨。 */
    readonly endpoint?: string | number | null;
    readonly autoLaunch?: boolean;
    readonly requireExternalConfirmation?: boolean;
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

/** 解析 Chromium `<user-data-dir>/DevToolsActivePort` 文件内容（第 1 行动态端口，第 2 行 WebSocket 路径）。 */
export function parseDevToolsActivePortFile(content: string): {readonly port: number; readonly wsUrl: string; readonly httpBaseUrl: string} | null {
    const lines = content.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;
    const port = Number(lines[0]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    const rawPath = lines[1] && lines[1].startsWith("/") ? lines[1] : "/devtools/browser";
    const httpBaseUrl = `http://127.0.0.1:${String(port)}`;
    const wsUrl = `ws://127.0.0.1:${String(port)}${rawPath}`;
    return {port, wsUrl, httpBaseUrl};
}

/** 单个 CDP 调用的上限：浏览器挂死时调用不能永远不返回。 */
const CDP_RPC_TIMEOUT_MS = 30_000;

/** 等共享的启动结果；`signal` 只放弃这一个调用方的等待。 */
function waitForLaunch(launch: Promise<string>, signal: AbortSignal | undefined): Promise<string> {
    if (signal === undefined) return launch;
    return new Promise<string>((resolve, reject) => {
        const onAbort = (): void => reject(new RadarError("cdp-unavailable", "aborted while waiting for dedicated Chrome CDP startup"));
        if (signal.aborted) {
            onAbort();
            return;
        }
        signal.addEventListener("abort", onAbort, {once: true});
        launch.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
}

export class CdpBrowserManager implements RadarCdpPageExecutor {
    private readonly radarDir: string;
    private externalEndpoint: string | number | null;
    private autoLaunch: boolean;
    private requireExternalConfirmation: boolean;
    private confirmedBrowserSignature: string | null = null;
    private readonly clock: RadarClock;
    private readonly fetchImpl: typeof globalThis.fetch;
    private readonly createWsImpl: (wsUrl: string) => CdpSocketLike;
    private readonly discoverExecImpl: () => string | null;
    private readonly spawnBrowserImpl: (executable: string, args: readonly string[], profileDir: string) => SpawnedBrowserHandle;
    private managedProcess: SpawnedBrowserHandle | null = null;
    private managedDynamicEndpoint: {readonly port: number; readonly wsUrl: string; readonly httpBaseUrl: string} | null = null;
    private activeCaptchaUrl: string | null = null;
    private lastSiteLoggedIn: boolean | null = null;
    private lastContentAuthorized: boolean | null = null;

    constructor(options: CdpBrowserManagerOptions) {
        this.radarDir = options.radarDir;
        if (options.endpoint !== undefined && options.endpoint !== null && options.endpoint !== 0 && options.endpoint !== "") {
            validateLoopbackCdpEndpoint(options.endpoint);
            this.externalEndpoint = options.endpoint;
        } else {
            this.externalEndpoint = null;
        }
        this.autoLaunch = options.autoLaunch ?? false;
        this.requireExternalConfirmation = options.requireExternalConfirmation ?? false;
        this.clock = options.clock ?? createSystemRadarClock();
        this.fetchImpl = options.fetch ?? globalThis.fetch;
        this.createWsImpl = options.createWebSocket ?? ((wsUrl) => new WebSocket(wsUrl) as unknown as CdpSocketLike);
        this.discoverExecImpl = options.discoverExecutable ?? (() => discoverLocalBrowserExecutable());
        this.spawnBrowserImpl = options.spawnBrowser ?? defaultSpawnBrowser;
    }

    configure(patch: {
        readonly endpoint?: string | number | null;
        readonly autoLaunch?: boolean;
        readonly requireExternalConfirmation?: boolean;
    }): void {
        if (patch.endpoint !== undefined) {
            if (patch.endpoint === null || patch.endpoint === 0 || patch.endpoint === "") {
                this.externalEndpoint = null;
            } else {
                validateLoopbackCdpEndpoint(patch.endpoint);
                if (patch.endpoint !== this.externalEndpoint) {
                    this.confirmedBrowserSignature = null;
                }
                this.externalEndpoint = patch.endpoint;
            }
        }
        if (patch.autoLaunch !== undefined) {
            this.autoLaunch = patch.autoLaunch;
        }
        if (patch.requireExternalConfirmation !== undefined) {
            this.requireExternalConfirmation = patch.requireExternalConfirmation;
        }
    }

    /** 记录用户在通道浮层确认复用当前外部调试端口实例（radar.data-layer 输出 10）。 */
    async confirmExternalTarget(signal?: AbortSignal): Promise<{readonly confirmed: boolean; readonly browserVersion: string | null}> {
        if (this.externalEndpoint === null) {
            return {confirmed: true, browserVersion: null};
        }
        const parsed = validateLoopbackCdpEndpoint(this.externalEndpoint);
        const version = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
        if (version === null) {
            throw new RadarError("cdp-unavailable", `cannot confirm unreachable CDP endpoint ${parsed.httpBaseUrl}`);
        }
        const sig = `${parsed.httpBaseUrl}::${version.Browser ?? "unknown"}`;
        this.confirmedBrowserSignature = sig;
        return {confirmed: true, browserVersion: version.Browser ?? null};
    }

    recordObservationAuthState(state: {readonly siteLoggedIn?: boolean | null; readonly contentAuthorized?: boolean | null}): void {
        if (state.siteLoggedIn !== undefined) this.lastSiteLoggedIn = state.siteLoggedIn;
        if (state.contentAuthorized !== undefined) this.lastContentAuthorized = state.contentAuthorized;
    }

    async probeStatus(signal?: AbortSignal): Promise<CdpFourStateStatus> {
        if (this.externalEndpoint !== null) {
            const parsed = validateLoopbackCdpEndpoint(this.externalEndpoint);
            const version = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
            const sig = version !== null ? `${parsed.httpBaseUrl}::${version.Browser ?? "unknown"}` : null;
            const targetConfirmed = !this.requireExternalConfirmation || (sig !== null && this.confirmedBrowserSignature === sig);
            return {
                endpoint: parsed.httpBaseUrl,
                mode: "external_attach",
                targetConfirmed,
                reachable: version !== null,
                browserVersion: version?.Browser ?? null,
                autoLaunchEnabled: this.autoLaunch,
                siteLoggedIn: this.lastSiteLoggedIn,
                contentAuthorized: this.lastContentAuthorized,
                captchaActive: this.activeCaptchaUrl !== null,
                captchaUrl: this.activeCaptchaUrl,
            };
        }

        if (this.managedProcess !== null && this.managedProcess.isAlive() && this.managedDynamicEndpoint !== null) {
            const version = await this.tryFetchVersion(this.managedDynamicEndpoint.httpBaseUrl, signal);
            return {
                endpoint: this.managedDynamicEndpoint.httpBaseUrl,
                mode: "managed_dynamic",
                targetConfirmed: true,
                reachable: version !== null || this.managedProcess.isAlive(),
                browserVersion: version?.Browser ?? "Managed Chromium",
                autoLaunchEnabled: this.autoLaunch,
                siteLoggedIn: this.lastSiteLoggedIn,
                contentAuthorized: this.lastContentAuthorized,
                captchaActive: this.activeCaptchaUrl !== null,
                captchaUrl: this.activeCaptchaUrl,
            };
        }

        return {
            endpoint: "managed://127.0.0.1:0",
            mode: "managed_dynamic",
            targetConfirmed: true,
            reachable: false,
            browserVersion: null,
            autoLaunchEnabled: this.autoLaunch,
            siteLoggedIn: this.lastSiteLoggedIn,
            contentAuthorized: this.lastContentAuthorized,
            captchaActive: this.activeCaptchaUrl !== null,
            captchaUrl: this.activeCaptchaUrl,
        };
    }

    /** 拉起或复用专用扫榜 Chrome 在前台标签页打开指定站点登录页（不关闭该登录标签页）。 */
    async openDedicatedLoginWindow(loginUrl: string, signal?: AbortSignal): Promise<{readonly endpoint: string; readonly targetId: string}> {
        const wsDebuggerUrl = await this.ensureBrowserDebuggerWsUrl(signal, /* forceManagedLaunch */ true);
        const rpc = await connectCdpRpc(wsDebuggerUrl, this.createWsImpl, signal);
        try {
            const created = await rpc.send<{readonly targetId?: string}>(
                "Target.createTarget",
                {url: loginUrl, background: false},
                undefined,
                signal,
            );
            if (!created.targetId) {
                throw new RadarError("cdp-unavailable", "CDP Target.createTarget failed to open login tab");
            }
            await rpc.send("Target.activateTarget", {targetId: created.targetId}, undefined, signal);
            return {
                endpoint: this.managedDynamicEndpoint?.httpBaseUrl ?? wsDebuggerUrl,
                targetId: created.targetId,
            };
        } finally {
            rpc.close();
        }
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
            if (this.activeCaptchaUrl === url) {
                this.activeCaptchaUrl = null;
            }
            if (targetId !== null) {
                try {
                    await rpc.send("Target.closeTarget", {targetId});
                } catch {
                    // 连接已断时忽略标签页回收异常
                }
            }
            rpc.close();
        }
    }

    close(): void {
        this.activeCaptchaUrl = null;
        if (this.managedProcess !== null) {
            this.managedProcess.kill();
            this.managedProcess = null;
            this.managedDynamicEndpoint = null;
        }
    }

    private launching: Promise<string> | null = null;

    private async ensureBrowserDebuggerWsUrl(signal?: AbortSignal, forceManagedLaunch: boolean = false): Promise<string> {
        if (!forceManagedLaunch && this.externalEndpoint !== null) {
            const parsed = validateLoopbackCdpEndpoint(this.externalEndpoint);
            const existing = await this.tryFetchVersion(parsed.httpBaseUrl, signal);
            if (existing?.webSocketDebuggerUrl !== undefined) {
                const wsParsed = validateLoopbackCdpEndpoint(existing.webSocketDebuggerUrl);
                if (wsParsed.port > 0) {
                    const sig = `${parsed.httpBaseUrl}::${existing.Browser ?? "unknown"}`;
                    if (this.requireExternalConfirmation && this.confirmedBrowserSignature !== sig) {
                        throw new RadarError(
                            "cdp-unconfirmed-target",
                            `external CDP browser "${existing.Browser ?? "unknown"}" at ${parsed.httpBaseUrl} requires user ownership confirmation before attaching`,
                            {detail: {endpoint: parsed.httpBaseUrl, browser: existing.Browser ?? null}},
                        );
                    }
                    return existing.webSocketDebuggerUrl;
                }
            }
            if (!this.autoLaunch) {
                throw new RadarError("cdp-unavailable", `no Chrome CDP endpoint reachable at ${parsed.httpBaseUrl} and autoLaunch is disabled`);
            }
        }

        if (this.managedProcess !== null && this.managedProcess.isAlive() && this.managedDynamicEndpoint !== null) {
            return this.managedDynamicEndpoint.wsUrl;
        }

        // 单飞：并发的第二次启动会覆盖 managedProcess，先起的那个进程就再也关不掉了。
        // 启动不绑某一个调用方的 signal：它取消只放弃自己的等待，启动照常完成给别人用。
        this.launching ??= this.launchManagedBrowser(forceManagedLaunch).finally(() => {
            this.launching = null;
        });
        return waitForLaunch(this.launching, signal);
    }

    private async launchManagedBrowser(forceManagedLaunch: boolean): Promise<string> {
        if (!forceManagedLaunch && !this.autoLaunch) {
            throw new RadarError("cdp-unavailable", "managed Chrome CDP is not running and autoLaunch is disabled");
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
            // Windows 文件系统不支持 POSIX chmod 时跳过
        }

        const activePortFile = join(profileDir, "DevToolsActivePort");
        // 应用崩溃后同一 Profile 的 Chrome 可能还活着：这时再启动只会把新进程并进旧的然后退出，直接复用。
        if (existsSync(activePortFile)) {
            const previous = parseDevToolsActivePortFile(readFileSync(activePortFile, "utf8"));
            if (previous !== null) {
                const probed = await this.tryFetchVersion(previous.httpBaseUrl);
                // 端口可能已被别的浏览器占用：浏览器端点路径（含实例标识）对得上才是原来那个。
                if (probed?.webSocketDebuggerUrl !== undefined
                    && new URL(probed.webSocketDebuggerUrl).pathname === new URL(previous.wsUrl).pathname) {
                    validateLoopbackCdpEndpoint(probed.webSocketDebuggerUrl);
                    return probed.webSocketDebuggerUrl;
                }
            }
        }
        try {
            rmSync(activePortFile, {force: true});
        } catch {
            // 忽略残留文件清理异常
        }

        // 严格使用 --remote-debugging-port=0 由 OS 动态分配回环空闲端口，彻底消除 9222 端口冲突（radar.data-layer 输出 10）
        const args = [
            "--remote-debugging-address=127.0.0.1",
            "--remote-debugging-port=0",
            `--user-data-dir=${profileDir}`,
            "--no-first-run",
            "--no-default-browser-check",
            "about:blank",
        ];

        const spawned = this.spawnBrowserImpl(executable, args, profileDir);
        this.managedProcess = spawned;

        for (let attempt = 0; attempt < 30; attempt += 1) {
            if (!spawned.isAlive()) {
                throw new RadarError("cdp-unavailable", "spawned Chrome process exited before writing DevToolsActivePort");
            }
            if (existsSync(activePortFile)) {
                try {
                    const rawContent = readFileSync(activePortFile, "utf8");
                    const parsedActive = parseDevToolsActivePortFile(rawContent);
                    if (parsedActive !== null) {
                        if (!spawned.isAlive()) {
                            throw new RadarError("cdp-unavailable", "DevToolsActivePort appeared after spawned Chrome exited");
                        }
                        validateLoopbackCdpEndpoint(parsedActive.wsUrl);
                        // 若 /json/version 可用则优先取精确 ws URL，否则直接采用 DevToolsActivePort 第二行完整路径
                        const probed = await this.tryFetchVersion(parsedActive.httpBaseUrl);
                        const finalWsUrl = probed?.webSocketDebuggerUrl ?? parsedActive.wsUrl;
                        validateLoopbackCdpEndpoint(finalWsUrl);
                        this.managedDynamicEndpoint = {
                            port: parsedActive.port,
                            wsUrl: finalWsUrl,
                            httpBaseUrl: parsedActive.httpBaseUrl,
                        };
                        return finalWsUrl;
                    }
                } catch (err) {
                    if (err instanceof RadarError) throw err;
                }
            }
            await this.clock.sleep(100);
        }

        spawned.kill();
        this.managedProcess = null;
        throw new RadarError("cdp-unavailable", `timed out waiting for DevToolsActivePort in ${profileDir}`);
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
     * 验证码安全边界（radar.data-layer 目标与非目标、输出 4、11）：
     * - 绝不执行任何自动点击、计算或绕过动作；
     * - 无人值守模式（`unattended: true`）以 `0s` 立即跳过、绝不激活前台标签页，直接抛 `captcha-timeout`；
     * - 有人值守模式激活标签页并回调 `onCaptchaWaiting`，被动等待用户本人在窗口中手动完成验证。
     */
    private async guardCaptchaWithoutBypass(
        page: CdpPageSession,
        url: string,
        options: CdpWithPageOptions,
    ): Promise<void> {
        const checkScript = CAPTCHA_DETECT_SCRIPT(options.contentReadySelector ?? "");
        const initial = await page.evaluateJson<{readonly blocked: boolean; readonly reason: string}>(checkScript, options.signal);
        if (!initial?.blocked) return;

        if (options.unattended === true) {
            throw new RadarError("captcha-timeout", `unattended session skipped CAPTCHA immediately (0s) on ${url}`);
        }

        this.activeCaptchaUrl = url;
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
                this.activeCaptchaUrl = null;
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
                const timer = setTimeout(() => {
                    if (pending.delete(id)) reject(new RadarError("cdp-unavailable", `CDP RPC ${method} timed out`));
                }, CDP_RPC_TIMEOUT_MS);
                const cleanupAbort = (): void => {
                    clearTimeout(timer);
                    callSignal?.removeEventListener("abort", onCallAbort);
                };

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
