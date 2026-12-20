/**
 * `nbook start` 里“状态根上有没有实例”的那一半（docs/specs/runtime/cli.md 输出 5 到 8）：一轮一轮地问状态根上的实例，
 * 已就绪的报告并打开，还在启动或正在停止的等它变化（至多 60 秒），不能用的失败。状态根空闲时交给调用方去认领。
 *
 * 这一半只依赖认领档案的查询与浏览器打开，是轻模块：`nbook start` 的父进程（`supervise.ts`）要在自己的进程里等已有实例、
 * 等待期间 Ctrl-C 保持缺省动作，又不能把服务端与 OMP 加载进来（`run.ts` 的 start 命令），所以它不放在 `start.ts` 里。
 */

import open from "open";

import {queryNeuroBook} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {desktopReach} from "nbook/shared/desktop";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {RESUME_PATH} from "nbook/shared/resume-path";

import {CliFailure} from "./output";
import type {Output} from "./output";

export interface StartOptions {
    readonly port: number | undefined;
    readonly rpcPort: number | undefined;
    readonly open: boolean;
    readonly safeMode: boolean;
    /**
     * 这是父进程为一次说好的重启（退出码 77）拉起的服务端子进程：状态根上出现别人的实例时不报告它、不打开浏览器，
     * 当作重启没有接上而失败（cli.md 输出 14）。
     */
    readonly restarted?: boolean;
}

export interface StartContext {
    readonly stateRoot: string;
    readonly output: Output;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly cwd: string;
}

/** 等已有实例就绪（或停完）的上限。 */
const WAIT_MS = 60_000;
const POLL_MS = 200;

/**
 * 打开浏览器（cli.md 输出 9）：打开的是“启动时打开”的路由（进上次的作品或书架），给人看的地址仍是根地址。`url` 以斜杠结尾，
 * 路由用 `new URL` 拼。
 */
export async function openBrowser(url: string, context: StartContext, options: StartOptions): Promise<void> {
    if (!options.open) return;
    // 只在本机有桌面时打开浏览器（判据见 `shared/desktop.ts`）。
    const reachable = desktopReach(context.env, process.platform);
    if (reachable === "ssh") {
        const port = new URL(url).port;
        context.output.hint(`这是 SSH 会话，没有打开浏览器。在本机运行 ssh -L ${port}:127.0.0.1:${port} <这台机器>，再打开上面的地址。`);
        return;
    }
    if (reachable === "no-display") {
        context.output.hint("没有图形会话，没有打开浏览器；请手动打开上面的地址。");
        return;
    }
    try {
        await open(new URL(RESUME_PATH, url).href);
    } catch (error) {
        context.output.hint(`打不开浏览器（${error instanceof Error ? error.message : String(error)}），请手动打开上面的地址。`);
    }
}

/**
 * 报告一个实例。`supervisorPid` 只在刚由本次 `nbook start` 起的服务端上给（它的父进程）：已有实例不是本次的子进程，
 * 没有这个字段。
 */
export function report(instance: {readonly url: string | null; readonly rpcUrl: string | null; readonly pid: number; readonly version: string}, started: boolean, context: StartContext, supervisorPid?: number): void {
    const text = started
        ? `NeuroBook 已启动：${instance.url ?? ""}\n状态根：${context.stateRoot}`
        : `NeuroBook 已在运行：${instance.url ?? ""}（pid ${String(instance.pid)}）\n状态根：${context.stateRoot}`;
    context.output.result(text, {url: instance.url, rpcUrl: instance.rpcUrl, pid: instance.pid, ...(supervisorPid === undefined ? {} : {supervisorPid}), version: instance.version, stateRoot: context.stateRoot, started});
}

/** 已有实例：不能用的（开发服务、版本不同）直接失败；就绪的报告并打开；返回 false 表示还要等。 */
async function existing(instance: InstanceInfo, context: StartContext, options: StartOptions): Promise<boolean> {
    const fields = {pid: instance.pid, stateRoot: context.stateRoot};
    if (instance.kind === "development") {
        throw new CliFailure("development-instance", {zh: `状态根 ${context.stateRoot} 正由开发服务使用（pid ${String(instance.pid)}），请用开发服务打开的页面`, en: `The state root ${context.stateRoot} is used by the development server (pid ${String(instance.pid)}); use its page`}, 1, fields);
    }
    if (instance.version !== PRODUCT_VERSION) {
        throw new CliFailure("version-mismatch", {zh: `运行中的是 NeuroBook ${instance.version}，已安装的是 ${PRODUCT_VERSION}：先停掉运行中的服务（pid ${String(instance.pid)}）再启动`, en: `NeuroBook ${instance.version} is running, ${PRODUCT_VERSION} is installed; stop the running server (pid ${String(instance.pid)}) first`}, 1, {...fields, running: instance.version, installed: PRODUCT_VERSION});
    }
    if (instance.status !== "ready" || instance.url === null) return false;
    if (options.port !== undefined || options.rpcPort !== undefined) context.output.hint("已有实例在运行，忽略 --port 与 --rpc-port。");
    // 安全模式是插件拖垮应用时的出路：连上的实例没有以安全模式运行时要明说，否则用户以为进了安全模式。
    if (options.safeMode && instance.plugins?.safeMode !== true) context.output.hint("已在运行的实例没有以安全模式启动：要安全模式，先停掉它（在它的终端按 Ctrl-C），再运行 nbook start --safe-mode。");
    report(instance, false, context);
    await openBrowser(instance.url, context, options);
    return true;
}

/** `awaitFreeStateRoot` 的调用方在状态根空闲时要做的一次尝试：拿到了交回结果，还要再问一轮交回 `again`。 */
export type TakeAttempt<T> = () => Promise<{readonly taken: T} | "again">;

/**
 * 问到状态根空闲时调用 `take` 尝试接手：认领与“问实例”之间可能被别人抢先，那时 `take` 交回 `again`，回到下一轮去问，
 * 不当作失败。接手成功交回 `{taken}`；已有实例已被报告（本次没有要运行的服务端）交回 null。
 */
export async function awaitFreeStateRoot<T>(context: StartContext, options: StartOptions, take: TakeAttempt<T>): Promise<{readonly taken: T} | null> {
    const deadline = Date.now() + WAIT_MS;
    let waitingFor: InstanceInfo | null = null;
    for (;;) {
        const found = await queryNeuroBook(context.stateRoot);
        if (found.state === "unresponsive") {
            throw new CliFailure("instance-unresponsive", {zh: `状态根 ${context.stateRoot} 上已有实例，但它没有应答（被暂停或卡住）；结束它之后再启动`, en: `The instance on the state root ${context.stateRoot} does not respond (suspended or stuck); end it before starting`}, 1, {stateRoot: context.stateRoot, detail: found.detail});
        }
        if (found.state === "running") {
            if (options.restarted === true) {
                throw new CliFailure("restart-claim-lost", {zh: `重启没有接上：状态根 ${context.stateRoot} 已被别的 NeuroBook（pid ${String(found.instance.pid)}）认领`, en: `The restart was not taken over: the state root ${context.stateRoot} is claimed by another NeuroBook (pid ${String(found.instance.pid)})`}, 1, {stateRoot: context.stateRoot, pid: found.instance.pid});
            }
            if (await existing(found.instance, context, options)) return null;
            if (waitingFor?.status !== found.instance.status) {
                const pid = String(found.instance.pid);
                context.output.hint(found.instance.status === "stopping" ? `已有实例正在停止（pid ${pid}），等它停完再启动…` : `已有实例正在启动（pid ${pid}），等它就绪…`);
            }
            waitingFor = found.instance;
        } else {
            const attempt = await take();
            if (attempt !== "again") return attempt;
        }
        if (Date.now() > deadline) {
            const stopping = waitingFor?.status === "stopping";
            throw new CliFailure("instance-busy", {zh: `状态根 ${context.stateRoot} 上的实例（pid ${String(waitingFor?.pid ?? "?")}）${String(WAIT_MS / 1000)} 秒内没有${stopping ? "停止" : "启动"}完`, en: `The instance on the state root ${context.stateRoot} (pid ${String(waitingFor?.pid ?? "?")}) did not finish ${stopping ? "stopping" : "starting"} within ${String(WAIT_MS / 1000)} s`}, 1, {stateRoot: context.stateRoot});
        }
        await Bun.sleep(POLL_MS);
    }
}
