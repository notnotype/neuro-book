/**
 * `nbooke dev`（docs/specs/runtime/plugin-api.md 的“作者工具”）：开发循环。构建作者目录、装进开发用的状态根、需要时起一个
 * NeuroBook、之后每次改动都重新构建、安装并让实例重启。
 *
 * 一切对状态根的操作都经 PATH 上的 `nbook` 命令行（`plugin install`、`plugin list`、`start`、`restart`），不 import 应用的认领与
 * 插件管理：这样插件页与命令行看到的是同一份登记表、同一套失败码，也不会因为 SDK 与应用不是同一个版本而各写各的数据格式。
 *
 * 一轮（构建、安装、重启）还没走完又有改动时，这一轮结束后只再跑一轮：期间的多次改动合并成一轮，新一轮读到的已经是最新文件。
 *
 * 自己起的实例（`nbook start`）交给 `@notnotype/owned-process`：它是整棵进程树的所有者，`nbooke dev` 被 SIGKILL 或崩溃时
 * （IPC 断开）也会把实例收掉，不留孤儿占着开发状态根。实例在自己的进程组里，终端的 Ctrl-C 不会直接送到它，停止全经这里：
 * 第一次 Ctrl-C 有序停止（SIGTERM 送到整个进程组，等它停完，上限 `STOP_GRACE_MS`），第二次强制结束。
 */

import {watch} from "node:fs";
import type {FSWatcher} from "node:fs";
import {join} from "node:path";

import {spawnOwnedProcess} from "@notnotype/owned-process";
import type {OwnedProcessLease} from "@notnotype/owned-process";

import {buildPlugin, PluginBuildError} from "./build";
import {createWatchFilter, StateRootIsAuthorRootError} from "./dev-watch";

export interface DevOptions {
    /** 作者目录（绝对路径）。 */
    readonly root: string;
    /** 开发状态根（绝对路径）。 */
    readonly stateRoot: string;
    /** 自己起实例时是否打开浏览器（只在第一次起时打开）。 */
    readonly open: boolean;
    /** SDK 的版本：与 `nbook --version` 不同时给警告。 */
    readonly sdkVersion: string;
    /** 停止监视（第一次 Ctrl-C）：自己起的实例有序停止后退出。 */
    readonly signal: AbortSignal;
    /** 强制停止（第二次 Ctrl-C）：不再等有序停止，结束自己起的实例后立即退出（退出码 130）。 */
    readonly forceSignal?: AbortSignal;
    readonly log?: {readonly info: (line: string) => void; readonly warn: (line: string) => void};
}

/** 一串改动合成一轮的去抖。 */
const DEBOUNCE_MS = 200;
/** 自己起的实例有序停止的上限，超过就强制结束。 */
const STOP_GRACE_MS = 30_000;
/** 装完之后实例还在启动：等它就绪的上限与轮询间隔（同 `nbook restart` 等启动中实例的上限）。 */
const READY_WAIT_MS = 60_000;
const READY_POLL_MS = 500;
/** 第二次 Ctrl-C 的退出码：被 SIGINT 中断（128 + 2）。 */
const FORCED_EXIT_CODE = 130;

/** `nbook` 命令的一次运行：标准输出与标准错误的全文、退出码。 */
interface NbookRun {
    readonly exit: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** 命令行 `--json` 的结果对象（成功 `{ok: true, …}`，失败 `{ok: false, code, message, …}`）。 */
type NbookResult = {readonly ok: true; readonly [key: string]: unknown} | {readonly ok: false; readonly code: string; readonly message: string; readonly [key: string]: unknown};

export class NbookNotFoundError extends Error {}

/** 可被停止信号打断的等待。 */
function delay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const done = (): void => {
            clearTimeout(timer);
            signal.removeEventListener("abort", done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener("abort", done, {once: true});
    });
}

/** 自己起的实例：`nbook start` 父进程所在的进程树。 */
interface OwnInstance {
    readonly lease: OwnedProcessLease;
    /** 进程树已收口（或没能起来）。 */
    exited: boolean;
}

/**
 * 立即结束整棵进程树，不等有序停止。POSIX 上目标是自己进程组的组长，直接给整个组 SIGKILL；Windows 上结束监督进程，
 * 它握着的 Job 句柄一关，Job 里的全部成员随之结束（`OwnedProcessLease.supervisorPid` 的约定）。
 */
async function forceKill(lease: OwnedProcessLease): Promise<void> {
    try {
        if (process.platform === "win32") {
            if (lease.supervisorPid !== null) process.kill(lease.supervisorPid);
        } else {
            const pid = await lease.rootPid;
            if (pid !== null) process.kill(-pid, "SIGKILL");
        }
    } catch {
        // 已经不在了。
    }
}

export async function runDev(options: DevOptions): Promise<number> {
    const log = options.log ?? {info: (line: string) => console.log(line), warn: (line: string) => console.error(line)};
    const running = new Set<Bun.Subprocess>();

    const nbook = async (args: ReadonlyArray<string>): Promise<NbookRun> => {
        let child: Bun.Subprocess<"ignore", "pipe", "pipe">;
        try {
            child = Bun.spawn(["nbook", ...args], {stdin: "ignore", stdout: "pipe", stderr: "pipe"});
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new NbookNotFoundError("找不到 nbook 命令");
            throw error;
        }
        running.add(child);
        try {
            const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
            return {exit, stdout, stderr};
        } finally {
            running.delete(child);
        }
    };
    const nbookJson = async (args: ReadonlyArray<string>): Promise<NbookResult> => {
        const result = await nbook([...args, "--json"]);
        try {
            return JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "") as NbookResult;
        } catch {
            return {ok: false, code: "no-result", message: result.stderr.trim() || `nbook ${args.join(" ")} 退出码 ${String(result.exit)}，没有结果`};
        }
    };

    let shouldIgnore: (filename: string | null) => boolean;
    try {
        shouldIgnore = await createWatchFilter(options.root, options.stateRoot);
    } catch (error) {
        if (!(error instanceof StateRootIsAuthorRootError)) throw error;
        log.warn(`${error.message}：状态根里的日志与登记表每次启动都会写，监视分不开它们和源码改动。用 --state-root 指到别处，或不给它。`);
        return 1;
    }

    // 1. 找 nbook、比版本。
    try {
        const version = await nbook(["--version"]);
        const installed = /^NeuroBook (\S+)/u.exec(version.stdout)?.[1];
        if (installed === undefined) {
            log.warn(`nbook --version 的输出认不出版本（${version.stdout.trim().split("\n")[0] ?? ""}），照常继续。`);
        } else if (installed !== options.sdkVersion) {
            log.warn(`警告：nbook 是 ${installed}，SDK 是 ${options.sdkVersion}；是否兼容由安装时的 engines 检查决定。`);
        }
    } catch (error) {
        if (!(error instanceof NbookNotFoundError)) throw error;
        log.warn("找不到 nbook 命令：先运行 bun add -g @notnotype/neuro-book 安装 NeuroBook。");
        return 1;
    }
    log.info(`开发状态根：${options.stateRoot}`);

    // 2. 一轮：构建、安装、让实例用上新版本。
    const dist = join(options.root, "dist");
    /** 自己起的实例（`nbook start` 的父进程）；用已有实例时为 null。 */
    let own: OwnInstance | null = null;
    let opened = false;

    const build = async (): Promise<boolean> => {
        try {
            const result = await buildPlugin({root: options.root, outDir: dist, clean: true, dev: {now: new Date()}});
            for (const warning of result.warnings) log.warn(`警告：${warning}`);
            log.info(`已构建 ${String(result.manifest.publisher)}.${String(result.manifest.name)}@${String(result.manifest.version)}`);
            return true;
        } catch (error) {
            if (error instanceof PluginBuildError) {
                log.warn(error.summary);
                for (const problem of error.problems) log.warn(`  ${problem.path === "" ? problem.message : `${problem.path}：${problem.message}`}`);
            } else {
                log.warn(`构建失败：${error instanceof Error ? error.message : String(error)}`);
            }
            return false;
        }
    };

    const install = async (): Promise<boolean> => {
        const installed = await nbookJson(["plugin", "install", dist, "--yes", "--state-root", options.stateRoot]);
        // 停止时正在跑的命令被结束，没有结果不是安装失败。
        if (!installed.ok && options.signal.aborted) return false;
        if (!installed.ok) {
            log.warn(`安装失败：${installed.code}：${installed.message}`);
            return false;
        }
        // `plugin` 是目标状态（有实例在跑时版本还是当前的）；这次装的版本在 `preview` 里。
        const preview = installed.preview as {readonly id?: string; readonly version?: string} | undefined;
        log.info(`已安装 ${preview?.id ?? ""}@${preview?.version ?? ""} 到开发状态根`);
        return true;
    };

    /** 开发状态根上有没有实例：`plugin list` 的 `running`（已就绪的实例）。 */
    const instanceRunning = async (): Promise<boolean> => {
        const listed = await nbookJson(["plugin", "list", "--state-root", options.stateRoot]);
        if (!listed.ok) {
            if (options.signal.aborted) return false;
            log.warn(`查不到开发状态根上的实例：${listed.code}：${listed.message}`);
            return false;
        }
        return listed.running !== null && listed.running !== undefined;
    };

    const startInstance = (): void => {
        // 停止之后不再起新实例：停止阶段只收拾已经起的那一个。
        if (options.signal.aborted) return;
        log.info("开发状态根上没有实例，启动 NeuroBook…");
        // 输出继承：实例的地址、日志直接显示在这个终端里。命令用绝对路径给 owned-process：它经 Node 的 spawn 起进程，
        // 不像 Bun.spawn 那样在 Windows 上自己找 `nbook.cmd`。
        const lease = spawnOwnedProcess({
            command: Bun.which("nbook") ?? "nbook",
            args: ["start", "--state-root", options.stateRoot, ...(options.open && !opened ? [] : ["--no-open"])],
            stdin: "ignore",
            stdout: "inherit",
            stderr: "inherit",
            graceMs: STOP_GRACE_MS,
        });
        const instance: OwnInstance = {lease, exited: false};
        own = instance;
        opened = true;
        lease.completion.then(() => {
            instance.exited = true;
        }, (error: unknown) => {
            instance.exited = true;
            log.warn(`NeuroBook 实例的进程树没能确认收口：${error instanceof Error ? error.message : String(error)}`);
        });
    };

    /** 自己刚起、还没就绪的实例：等它就绪（`plugin list` 的 `running`），上限 `READY_WAIT_MS`，停止时打断。 */
    const waitForReady = async (): Promise<"ready" | "exited" | "timeout" | "aborted"> => {
        const deadline = Date.now() + READY_WAIT_MS;
        for (;;) {
            if (options.signal.aborted) return "aborted";
            if (own?.exited === true) return "exited";
            if (await instanceRunning()) return "ready";
            if (Date.now() >= deadline) return "timeout";
            await delay(READY_POLL_MS, options.signal);
        }
    };

    const restart = async (): Promise<void> => {
        const result = await nbookJson(["restart", "--state-root", options.stateRoot]);
        if (result.ok) {
            log.info(`已重启（pid ${String(result.pid)}），刷新页面即可看到新版本。`);
            return;
        }
        if (result.code === "confirmation-required") {
            const work = result.work as {readonly items?: ReadonlyArray<{readonly text?: unknown; readonly plugin?: string}>; readonly failed?: ReadonlyArray<{readonly plugin?: string | null; readonly project?: string | null}>} | undefined;
            log.warn("没有重启：有工作在跑，重启会打断它们。到插件页点“立即重启”，或等工作结束后再改一次源码：");
            for (const item of work?.items ?? []) log.warn(`  ${typeof item.text === "string" ? item.text : JSON.stringify(item.text)}（${item.plugin ?? ""}）`);
            // 取不到的项目也算在跑（命令行按它们要求确认）：不列出来的话，只有这类项时提示下面是空的。
            for (const item of work?.failed ?? []) log.warn(`  取不到：${item.plugin ?? "项目"}${item.project === null || item.project === undefined ? "" : `（项目 ${item.project}）`}`);
            return;
        }
        if (result.code === "restart-unavailable") {
            log.warn(`没有重启：实例不接受重启（${String(result.reason ?? "")}）。请手动停掉再启动。`);
            return;
        }
        log.warn(`重启失败：${result.code}：${result.message}`);
    };

    const round = async (): Promise<void> => {
        if (!(await build())) return;
        if (options.signal.aborted || !(await install())) return;
        if (options.signal.aborted) return;
        // 自己起的实例退出了（崩溃、被关掉）也算没有实例：重新起一个。
        if (own?.exited === true) own = null;
        let running = await instanceRunning();
        // 停止时 `plugin list` 被结束、读不到结果，不能当成“没有实例”去起新的。
        if (options.signal.aborted) return;
        if (!running && own !== null) {
            // 上一轮起的实例还没就绪：它可能已经读过登记表，加载的是旧版本，所以等它就绪后再请求重启，不能只留在登记表里。
            log.info("NeuroBook 还在启动，等它就绪后重启，让它用上新版本…");
            const waited = await waitForReady();
            if (waited === "aborted") return;
            if (waited === "timeout") {
                log.warn(`NeuroBook ${String(READY_WAIT_MS / 1000)} 秒内没有就绪：新版本已装进登记表，没有重启；再改一次源码重试，或手动重启。`);
                return;
            }
            if (waited === "exited") own = null;
            else running = true;
        }
        if (running) await restart();
        else if (own === null) startInstance();
    };

    // 3. 轮次排队：同时至多一轮在跑，期间的改动只记一个“还要再跑一轮”。
    let pending = true;
    let loop: Promise<void> | null = null;
    const schedule = (): void => {
        pending = true;
        if (loop !== null || options.signal.aborted) return;
        loop = (async () => {
            while (pending && !options.signal.aborted) {
                pending = false;
                try {
                    await round();
                } catch (error) {
                    if (error instanceof NbookNotFoundError) log.warn("找不到 nbook 命令：先运行 bun add -g @notnotype/neuro-book 安装 NeuroBook。");
                    else log.warn(`这一轮出错：${error instanceof Error ? error.message : String(error)}`);
                }
            }
            loop = null;
        })();
    };

    // 4. 监视作者目录。
    let timer: ReturnType<typeof setTimeout> | null = null;
    const watcher: FSWatcher = watch(options.root, {recursive: true}, (_event, filename) => {
        if (shouldIgnore(filename)) return;
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            schedule();
        }, DEBOUNCE_MS);
    });
    log.info(`监视 ${options.root}，改动后自动重新构建；Ctrl-C 停止。`);
    schedule();

    // 5. Ctrl-C：停止监视；自己起的实例有序停止后再退出，已有的实例不碰。第二次 Ctrl-C 不再等。
    await new Promise<void>((resolve) => {
        if (options.signal.aborted) resolve();
        else options.signal.addEventListener("abort", () => resolve(), {once: true});
    });
    watcher.close();
    if (timer !== null) clearTimeout(timer);
    for (const child of running) child.kill("SIGTERM");
    const orderly = (async (): Promise<"stopped"> => {
        await loop;
        const started = own as OwnInstance | null;
        if (started !== null && !started.exited) {
            log.info("正在停止 NeuroBook…（再按一次 Ctrl-C 强制结束）");
            try {
                await started.lease.terminate("shutdown");
            } catch (error) {
                log.warn(`NeuroBook 实例没能有序停止：${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return "stopped";
    })();
    const forced = new Promise<"forced">((resolve) => {
        if (options.forceSignal?.aborted === true) resolve("forced");
        else options.forceSignal?.addEventListener("abort", () => resolve("forced"), {once: true});
    });
    if ((await Promise.race([orderly, forced])) === "forced") {
        const started = own as OwnInstance | null;
        if (started !== null && !started.exited) {
            await forceKill(started.lease);
            await started.lease.completion.catch(() => undefined);
        }
        log.info("已强制停止。");
        return FORCED_EXIT_CODE;
    }
    log.info("已停止。");
    return 0;
}
