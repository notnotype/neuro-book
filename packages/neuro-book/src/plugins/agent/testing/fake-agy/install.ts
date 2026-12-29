/**
 * 在一个目录里装一个假的官方 `agy` 可执行文件：测试把它的路径写进设置 `nbook.agent/antigravityPath`。服务端照常启动
 * `agy acp --dangerously-skip-permissions`、`agy login --status` 与 `agy usage --json`，进程托管、JSON-RPC 2.0 over stdio、MCP 凭据与审批走的全是
 * 产品代码。只用 `node:` 模块，Playwright 的 Node 进程也能直接用。
 */

import {chmod, mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

export interface FakeAgyBucket {
    readonly id: string;
    readonly window: string;
    readonly remaining_fraction: number;
    readonly reset_time?: string;
}

export interface FakeAgyGroup {
    readonly name: string;
    readonly buckets: readonly FakeAgyBucket[];
}

export interface FakeAgyBehavior {
    readonly loggedOut?: boolean;
    /** 模拟 Google Cloud 按量计费账号（无套餐额度桶）。 */
    readonly gcp?: boolean;
    /** `agy usage --json` 交回的模型组；缺省 Gemini 与 Claude/GPT 双组。 */
    readonly usageGroups?: readonly FakeAgyGroup[];
    /** `agy usage --json` 报错。 */
    readonly usageFail?: boolean;
    /** 模拟 `session/resume` 报读取失败，迫使客户端降级调 `session/load`。 */
    readonly resumeNeedsLoad?: boolean;
    /** 模拟 `session/resume` 返回不带 `sessionId` 的对象（真实 ACP 合法返回 `{}` 或仅带 `configOptions`）。 */
    readonly resumeEmptyObject?: boolean;
    /** 模拟 `session/resume` 返回篡改过的错误 `sessionId`。 */
    readonly resumeWrongSessionId?: string;
    /** 覆盖 `initialize` 协商的 `protocolVersion`，缺省 `1`。 */
    readonly protocolVersion?: number;
    /** 覆盖 `mcpCapabilities.http`，缺省 `true`。 */
    readonly mcpHttp?: boolean;
    /** 覆盖 `sessionCapabilities.close`，缺省 `true`。 */
    readonly sessionClose?: boolean;
    /** 覆盖 `sessionCapabilities.load` 与 `loadSession`，缺省 `true`。 */
    readonly sessionLoad?: boolean;
    /** 覆盖 `_meta.antigravity.systemPrompt.append`，缺省 `true`；`false` 是没有地方收系统说明的旧版本。连上时读一次。 */
    readonly systemPrompt?: boolean;
    /** 覆盖 `promptCapabilities.image`，缺省 `true`。 */
    readonly promptImage?: boolean;
    /** 覆盖正常回答结束时的 `stopReason`（如 `"max_tokens"`、`"refusal"`）。 */
    readonly stopReasonOverride?: string;
    /** 模拟权限请求仅给 `allow_always` 与 `reject_once`（无 `allow_once`）。 */
    readonly permissionOnlyAlways?: boolean;
    /** 模拟向未知或已结束会话发 `session/request_permission`。 */
    readonly unownedPermission?: boolean;
    /** 收到 `session/cancel` 也不收口。 */
    readonly ignoreCancel?: boolean;
    /** `agy login` 子命令停留的毫秒数（用于验证并发去重与停机收口）。 */
    readonly loginHoldMs?: number;
    /** `agy login` 子命令的退出码（缺省 `0`）。 */
    readonly loginExitCode?: number;
    /** 每段回复之间隔多久（毫秒），缺省 20。 */
    readonly delayMs?: number;
}

export interface FakeAgyRequest {
    readonly pid: number;
    readonly method: string;
    readonly params: Readonly<Record<string, unknown>>;
}

export interface FakeAgy {
    /** 写进 `antigravityPath` 的路径。 */
    readonly executable: string;
    behave(behavior: FakeAgyBehavior): Promise<void>;
    /** 收到过的请求与子命令调用，按先后。 */
    requests(method?: string): Promise<FakeAgyRequest[]>;
    /** 起过的 `agy acp` 进程号，按先后。 */
    pids(): Promise<number[]>;
}

export async function installFakeAgy(directory: string, bun: string): Promise<FakeAgy> {
    await mkdir(join(directory, "sessions"), {recursive: true});
    const script = join(fileURLToPath(new URL(".", import.meta.url)), "acp-server.ts");
    const windows = process.platform === "win32";
    const executable = join(directory, windows ? "agy.cmd" : "agy");
    await writeFile(executable, windows ? `@"${bun}" "${script}" "${directory}" %*\r\n` : `#!/bin/sh\nexec "${bun}" "${script}" "${directory}" "$@"\n`);
    if (!windows) await chmod(executable, 0o755);
    const behave = (behavior: FakeAgyBehavior): Promise<void> => writeFile(join(directory, "behavior.json"), JSON.stringify(behavior));
    await behave({});
    const requests = async (method?: string): Promise<FakeAgyRequest[]> => {
        const text = await readFile(join(directory, "requests.jsonl"), "utf8").catch(() => "");
        const all = text.split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as FakeAgyRequest);
        return method === undefined ? all : all.filter((request) => request.method === method);
    };
    return {executable, behave, requests, pids: async () => (await requests("initialize")).map((request) => request.pid)};
}
