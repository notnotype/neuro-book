/**
 * 在一个目录里装一个假的 `codex`：测试把它的路径写进设置 `nbook.agent/codexPath`。服务端照常把它当可执行文件起、经标准输入输出说
 * `codex app-server` 的协议，所以进程托管、协议、MCP 与审批走的都是产品代码。只用 `node:` 模块：Playwright 的 Node 进程也要用它。
 */

import {chmod, mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

/** 假 Codex 每次用到都现读，测试随时能改。 */
export interface FakeCodexBehavior {
    readonly loggedOut?: boolean;
    /** 用户 Codex 配置里写的模型。 */
    readonly configuredModel?: string;
    readonly configuredEffort?: string;
    /** 用 API 密钥登录的账号：没有套餐额度。 */
    readonly apiKey?: boolean;
    /** `account/rateLimits/read` 交回的 `rateLimits`；缺省 5 小时窗口用满、每周用了三成。 */
    readonly limits?: Readonly<Record<string, unknown>>;
    /** `account/rateLimits/read` 报错。 */
    readonly limitsFail?: boolean;
    /** `thread/memoryMode/set` 报错。 */
    readonly memoryModeFails?: boolean;
    /** 收到中断也不收口。 */
    readonly ignoreInterrupt?: boolean;
    /** 停止超时退订后仍发旧轮的迟到增量与收口，验证驱动层隔离旧轮。 */
    readonly lateFinishAfterUnsubscribe?: boolean;
    /** 模拟 `thread/unsubscribe` 失败且随后 `turn/start` 将新话并入仍在跑的已退役旧 `turnId`。 */
    readonly steerIntoRetiredTurn?: boolean;
    /** `model/list` 第二页报错，验证不拿半截清单覆盖已有目录或对话显式选择。 */
    readonly modelListSecondPageFails?: boolean;
    /** 让 `fake-small` 声明仅支持纯文本（`inputModalities: ["text"]`）。 */
    readonly textOnlySmall?: boolean;
    /** 在一轮中下发 `model/rerouted` 通知。 */
    readonly rerouteModelTo?: string;
    /** 在一轮完成后下发 `thread/closed` 通知。 */
    readonly emitThreadClosed?: boolean;
    /** 在 `turn/start` 响应返回前抢先下发 `turn/started` 与首个流式增量。 */
    readonly earlyDeltaBeforeTurnStartResponse?: boolean;
    /** 说半句后只关掉 stdout 而不退出进程（模拟孙进程继承管道句柄）。 */
    readonly stdoutCloseWithoutExit?: boolean;
    /** `codex login` 子命令停留的毫秒数（用于验证并发去重与停机收口）。 */
    readonly loginHoldMs?: number;
    /** `codex login` 子命令的退出码（缺省 `0`）。 */
    readonly loginExitCode?: number;
    /** 每段回复之间隔多久（毫秒），缺省 20。 */
    readonly delayMs?: number;
}

export interface FakeCodexRequest {
    readonly pid: number;
    readonly method: string;
    readonly params: Readonly<Record<string, unknown>>;
}

export interface FakeCodex {
    /** 写进 `codexPath` 的路径。 */
    readonly executable: string;
    behave(behavior: FakeCodexBehavior): Promise<void>;
    /** 收到过的请求，按先后。 */
    requests(method?: string): Promise<FakeCodexRequest[]>;
    /** 起过的进程号，按先后。 */
    pids(): Promise<number[]>;
}

/** `bun`：跑假 Codex 的 Bun 可执行文件。 */
export async function installFakeCodex(directory: string, bun: string): Promise<FakeCodex> {
    await mkdir(join(directory, "threads"), {recursive: true});
    const script = join(fileURLToPath(new URL(".", import.meta.url)), "app-server.ts");
    const windows = process.platform === "win32";
    const executable = join(directory, windows ? "codex.cmd" : "codex");
    await writeFile(executable, windows ? `@"${bun}" "${script}" "${directory}" %*\r\n` : `#!/bin/sh\nexec "${bun}" "${script}" "${directory}" "$@"\n`);
    if (!windows) await chmod(executable, 0o755);
    const behave = (behavior: FakeCodexBehavior): Promise<void> => writeFile(join(directory, "behavior.json"), JSON.stringify(behavior));
    await behave({});
    const requests = async (method?: string): Promise<FakeCodexRequest[]> => {
        const text = await readFile(join(directory, "requests.jsonl"), "utf8").catch(() => "");
        const all = text.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as FakeCodexRequest);
        return method === undefined ? all : all.filter((request) => request.method === method);
    };
    return {executable, behave, requests, pids: async () => (await requests("initialize")).map((request) => request.pid)};
}
