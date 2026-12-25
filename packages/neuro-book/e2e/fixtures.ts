/**
 * e2e 用到的进程：生产构建的后端（`dist/server` 加 `dist/web`）与真实的开发命令。都在 Node 中启动
 * （Playwright 由 Node 运行），状态根放在测试临时根下。
 */

import {spawn} from "node:child_process";
import type {ChildProcessWithoutNullStreams} from "node:child_process";
import {join, resolve} from "node:path";

import {expect} from "@playwright/test";
import type {Page} from "@playwright/test";

export const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

/**
 * 窗口默认进场景模式（写作景，workbench-shell 输出 46）：要活动栏、状态栏、资源管理器、右栏与面板的用例先切到 IDE 模式。
 * 选择存在本客户端的记录里（每个用例是新的浏览器上下文，所以每个用例第一次打开都要切）；已经是 IDE 时直接返回，打开、重载之后都可以调。
 * 先等外壳读完场景记录（`data-workbench-mode-ready`）：读完之前外壳按缺省的场景模式画，这时读到的模式不算数。
 */
export async function enterIdeMode(page: Page): Promise<void> {
    const shell = page.locator("[data-workbench-shell]");
    await expect(shell).toHaveAttribute("data-workbench-mode-ready", "true");
    if (await shell.getAttribute("data-workbench-mode") === "ide") return;
    const bar = page.locator("[data-workbench-titlebar]");
    await bar.locator('[data-titlebar-mode-switch] [data-value="ide"], button[data-titlebar-mode-switch]').first().click();
    await expect(shell).toHaveAttribute("data-workbench-mode", "ide");
    // 焦点还给页面：后面按焦点走的步骤与刚打开时一样。
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

export interface ProcessHandle {
    readonly child: ChildProcessWithoutNullStreams;
    readonly exit: Promise<number | null>;
    output(): string;
    /** 等输出里出现 `pattern`，返回匹配结果。 */
    waitFor(pattern: RegExp): Promise<RegExpExecArray>;
}

/**
 * 还活着的被测进程。正常由各用例自己停；测试进程退出时这里还有的就发 SIGTERM，不留在机器上占内存：启动函数等就绪超时时
 * 抛错，调用方拿不到句柄；收尾里前一步抛了错，后面的停止也走不到。Playwright 在用例失败后换一个测试进程，所以不会拖到整轮结束。
 */
const running = new Set<ChildProcessWithoutNullStreams>();
process.on("exit", () => {
    for (const child of running) child.kill("SIGTERM");
});

export function track(child: ChildProcessWithoutNullStreams): ProcessHandle {
    running.add(child);
    child.on("exit", () => running.delete(child));
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
    });
    const exit = new Promise<number | null>((resolveExit) => child.on("exit", (code) => resolveExit(code)));
    return {
        child,
        exit,
        output: () => output,
        async waitFor(pattern) {
            await expect.poll(() => pattern.test(output), {message: `进程输出 ${String(pattern)}`, timeout: 30_000}).toBe(true);
            return pattern.exec(output) as RegExpExecArray;
        },
    };
}

/**
 * 用例不出本机：模型服务不取在线模型目录（docs/specs/models/service.md“模型来源”），模型清单只随打包目录；“测试代理”的目标指到本机
 * 一个关着的端口（docs/specs/network/egress.md），不去 Cloudflare。要测“测试代理”的用例经 `env` 换成自己的本机端点。
 */
const NO_ONLINE_CATALOG = {NBOOK_MODELS_CATALOG_URL: "", NBOOK_NETWORK_TEST_URL: "http://127.0.0.1:9/cdn-cgi/trace"};

/**
 * 遥测缺省关掉（docs/specs/telemetry/client.md 输出 15：`NBOOK_TELEMETRY=off` 时不发、也不显示告知）。遥测的告知是常驻的工作台通知，
 * 桌面里还是向导里“发送哪些数据”那一步：不关的话，别的用例会被这条通知挡住或多出一步。遥测自己的用例经 `env` 传一个不是 `off` 的值（例如空串）盖掉它。
 */
const TELEMETRY_OFF = {NBOOK_TELEMETRY: "off"};

/**
 * 首次引导缺省不自动弹出（docs/specs/onboarding/first-run.md：`NBOOK_ONBOARDING=off`）：新状态根上的每个用例都会先撞上它的模态框，
 * 浏览器与桌面窗口里都一样。引导自己的用例经 `env` 传一个不是 `off` 的值（例如空串）盖掉它；命令“打开新手引导”不受这个开关影响。
 */
const ONBOARDING_OFF = {NBOOK_ONBOARDING: "off"};

export interface ProductServer extends ProcessHandle {
    readonly url: string;
    /** 经标准输入有序停止，返回退出码。 */
    stop(): Promise<number | null>;
}

/**
 * `port` 给定时监听这个 HTTP 端口：在同一地址上起第二个进程，看页面的“服务端已重启”。`packageRoot` 换成另一个检出的应用包目录时
 * 跑那边构建好的产物，用于改动前后对比耗时。
 */
export async function startProductServer(stateRoot: string, options: number | {readonly port?: number; readonly env?: Readonly<Record<string, string>>; readonly packageRoot?: string} = 0): Promise<ProductServer> {
    const resolved = typeof options === "number" ? {port: options, env: {}, packageRoot: PACKAGE_ROOT} : {port: options.port ?? 0, env: options.env ?? {}, packageRoot: options.packageRoot ?? PACKAGE_ROOT};
    const child = spawn("bun", ["dist/server/main.js", "--stop-stdin"], {
        cwd: resolved.packageRoot,
        // `env` 盖在进程环境上：用例可以把 HOME 指到场地，让缺省作品目录与 ~ 都落在临时目录里。
        env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: String(resolved.port), NBOOK_RPC_PORT: "0", NBOOK_WEB_ROOT: "dist/web", ...NO_ONLINE_CATALOG, ...TELEMETRY_OFF, ...ONBOARDING_OFF, ...resolved.env},
    });
    const handle = track(child);
    const url = (await handle.waitFor(/Listening on (\S+)/u))[1] as string;
    return {
        ...handle,
        url,
        async stop() {
            child.stdin.end("stop\n");
            return handle.exit;
        },
    };
}

export interface ProbeServer extends ProductServer {
    /** 内核 RPC 端口。 */
    readonly rpcPort: number;
}

/**
 * 带测试插件 `test.remote-probe` 的后端（宿主测试入口，源码运行），提供 e2e 测试外壳（`bun run build:e2e` 的
 * `dist/e2e/web`）。`port` 给定时监听这个 HTTP 端口，用于“服务端换进程”：同一地址上起第二个进程。
 */
export async function startProbeServer(stateRoot: string, options: {readonly port?: number; readonly env?: Readonly<Record<string, string>>} = {}): Promise<ProbeServer> {
    const child = spawn("bun", [join("src", "server", "testing", "fixture-entry.ts"), "--stop-stdin"], {
        cwd: PACKAGE_ROOT,
        env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: String(options.port ?? 0), NBOOK_RPC_PORT: "0", NBOOK_WEB_ROOT: join("dist", "e2e", "web"), NBOOK_TEST_PLUGINS: "test.remote-probe", ...NO_ONLINE_CATALOG, ...TELEMETRY_OFF, ...ONBOARDING_OFF, ...options.env},
    });
    const handle = track(child);
    const rpcUrl = (await handle.waitFor(/RPC listening on (\S+)/u))[1] as string;
    const url = (await handle.waitFor(/Listening on (\S+)/u))[1] as string;
    return {
        ...handle,
        url,
        rpcPort: Number(new URL(rpcUrl).port),
        async stop() {
            child.stdin.end("stop\n");
            return handle.exit;
        },
    };
}

export interface DevSession extends ProcessHandle {
    readonly pageUrl: string;
}

export async function startDevSession(stateRoot: string): Promise<DevSession> {
    const child = spawn("bun", [join("src", "server", "dev", "main.ts")], {
        cwd: PACKAGE_ROOT,
        env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_DEV_PORT: "0", NBOOK_DEV_BACKEND_PORT: "0", NBOOK_DEV_RPC_PORT: "0", ...NO_ONLINE_CATALOG, ...TELEMETRY_OFF, ...ONBOARDING_OFF},
    });
    const handle = track(child);
    const pageUrl = (await handle.waitFor(/\[dev\] page-ready (\S+)/u))[1] as string;
    await handle.waitFor(/\[dev\] backend-ready/u);
    return {...handle, pageUrl};
}
