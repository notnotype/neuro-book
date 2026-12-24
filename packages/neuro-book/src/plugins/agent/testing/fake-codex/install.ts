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
