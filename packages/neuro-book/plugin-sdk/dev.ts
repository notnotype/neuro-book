/**
 * `nbooke dev`（docs/specs/runtime/plugin-api.md 的“作者工具”）：开发循环。构建作者目录、装进开发用的状态根、需要时起一个
 * NeuroBook、之后每次改动都重新构建、安装并让实例重启。
 *
 * 一切对状态根的操作都经 PATH 上的 `nbook` 命令行（`plugin install`、`plugin list`、`start`、`restart`），不 import 应用的认领与
 * 插件管理：这样插件页与命令行看到的是同一份登记表、同一套失败码，也不会因为 SDK 与应用不是同一个版本而各写各的数据格式。
 *
 * 一轮（构建、安装、重启）还没走完又有改动时，这一轮结束后只再跑一轮：期间的多次改动合并成一轮，新一轮读到的已经是最新文件。
 */

import {watch} from "node:fs";
import type {FSWatcher} from "node:fs";
import {join} from "node:path";

import {buildPlugin, PluginBuildError} from "./build";

export interface DevOptions {
    /** 作者目录（绝对路径）。 */
    readonly root: string;
    /** 开发状态根（绝对路径）。 */
    readonly stateRoot: string;
    /** 自己起实例时是否打开浏览器（只在第一次起时打开）。 */
    readonly open: boolean;
    /** SDK 的版本：与 `nbook --version` 不同时给警告。 */
    readonly sdkVersion: string;
    /** 停止监视（Ctrl-C）。 */
    readonly signal: AbortSignal;
    readonly log?: {readonly info: (line: string) => void; readonly warn: (line: string) => void};
}

/** 监视时不看的顶层目录：产物、依赖、开发状态根与版本库自己的改动不是源码改动。 */
const IGNORED_TOP_LEVEL = new Set(["dist", "node_modules", ".nbook-dev", ".git"]);
/** 一串改动合成一轮的去抖。 */
const DEBOUNCE_MS = 200;
/** 自己起的实例收到 SIGINT 后有序停止的上限，超过就强制结束。 */
const STOP_GRACE_MS = 30_000;

/** `nbook` 命令的一次运行：标准输出与标准错误的全文、退出码。 */
interface NbookRun {
    readonly exit: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** 命令行 `--json` 的结果对象（成功 `{ok: true, …}`，失败 `{ok: false, code, message, …}`）。 */
type NbookResult = {readonly ok: true; readonly [key: string]: unknown} | {readonly ok: false; readonly code: string; readonly message: string; readonly [key: string]: unknown};

export class NbookNotFoundError extends Error {}

/**
 * 路径上的第一段是不是被忽略的顶层目录。`fs.watch` 给的是相对监视根的路径，分隔符随平台。
 */
function ignored(filename: string | null): boolean {
    if (filename === null) return false;
    const [top] = filename.split(/[\\/]/u);
    return top !== undefined && IGNORED_TOP_LEVEL.has(top);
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
    let own: Bun.Subprocess | null = null;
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
            log.warn(`查不到开发状态根上的实例：${listed.code}：${listed.message}`);
            return false;
        }
        return listed.running !== null && listed.running !== undefined;
    };

    const startInstance = (): void => {
        log.info("开发状态根上没有实例，启动 NeuroBook…");
        // 标准输入输出继承：实例的地址、日志直接显示在这个终端里；同一前台进程组，Ctrl-C 同时送到它。
        own = Bun.spawn(["nbook", "start", "--state-root", options.stateRoot, ...(options.open && !opened ? [] : ["--no-open"])], {stdin: "ignore", stdout: "inherit", stderr: "inherit"});
        opened = true;
    };

    const restart = async (): Promise<void> => {
        const result = await nbookJson(["restart", "--state-root", options.stateRoot]);
        if (result.ok) {
            log.info(`已重启（pid ${String(result.pid)}），刷新页面即可看到新版本。`);
            return;
        }
        if (result.code === "confirmation-required") {
            const work = result.work as {readonly items?: ReadonlyArray<{readonly text?: unknown; readonly plugin?: string}>} | undefined;
            log.warn("没有重启：有工作在跑，重启会打断它们。到插件页点“立即重启”，或等工作结束后再改一次源码：");
            for (const item of work?.items ?? []) log.warn(`  ${typeof item.text === "string" ? item.text : JSON.stringify(item.text)}（${item.plugin ?? ""}）`);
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
        if (own !== null && own.exitCode !== null) own = null;
        if (await instanceRunning()) {
            await restart();
        } else if (own === null) {
            startInstance();
        } else {
            log.info("NeuroBook 还在启动，等它就绪后再装。");
        }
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
        if (ignored(filename)) return;
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            schedule();
        }, DEBOUNCE_MS);
    });
    log.info(`监视 ${options.root}，改动后自动重新构建；Ctrl-C 停止。`);
    schedule();

    // 5. Ctrl-C：停止监视；自己起的实例有序停止后再退出，已有的实例不碰。
    await new Promise<void>((resolve) => {
        if (options.signal.aborted) resolve();
        else options.signal.addEventListener("abort", () => resolve(), {once: true});
    });
    watcher.close();
    if (timer !== null) clearTimeout(timer);
    for (const child of running) child.kill("SIGTERM");
    await loop;
    const started = own as Bun.Subprocess | null;
    if (started !== null && started.exitCode === null) {
        started.kill("SIGINT");
        const force = setTimeout(() => started.kill("SIGKILL"), STOP_GRACE_MS);
        await started.exited;
        clearTimeout(force);
    }
    log.info("已停止。");
    return 0;
}
