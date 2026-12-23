/**
 * `nbook mcp`（docs/specs/runtime/cli.md 输出 27）：在标准输入输出上说 MCP（一行一条 JSON-RPC），逐条转给实例的 MCP 入口
 * （docs/specs/agent/mcp-server.md）。给只会起本地命令的客户端用，也给不想管端口的人用。
 *
 * 不另做一套服务端，也不解析 MCP 的内容：每条请求现找实例、各自一个 POST，所以应用重启、换了端口之后下一条就接上，客户端不用重连。
 * 取消靠中止那次 POST：连接一断，入口就取消对应的调用，两代协议都一样，不用转发 `notifications/cancelled`。
 */

import {createInterface} from "node:readline";

import {EventSourceParserStream} from "eventsource-parser/stream";

import {mcpUrl} from "nbook/plugins/mcp-server/shared/contracts";

import {chooseProject, clientNameOf} from "./external";
import type {ExternalContext, ExternalFlags} from "./external";
import {probeInstance} from "./instance";
import {CliFailure} from "./output";

export interface McpIo {
    readonly input: NodeJS.ReadableStream;
    readonly write: (line: string) => void;
}

interface Message {
    readonly jsonrpc?: unknown;
    readonly id?: string | number | null;
    readonly method?: string;
    readonly params?: {readonly name?: unknown; readonly requestId?: unknown; readonly _meta?: Readonly<Record<string, unknown>>; readonly [key: string]: unknown};
}

const VERSION_META = "io.modelcontextprotocol/protocolVersion";
const NOT_RUNNING = "NeuroBook 没有在运行或不可用。请用户打开 NeuroBook，再重新调用。";
const UNKNOWN = "没有拿到结果，NeuroBook 中途断开了。写入可能已经发生：先读回确认，再决定要不要重新调用。";

/** 请求没能得到入口的应答：`sent` 说明可能已经在实例那边执行了。 */
class Undelivered extends Error {
    constructor(readonly sent: boolean, message: string) {
        super(message);
    }
}

export async function runMcp(context: ExternalContext, flags: ExternalFlags, io: McpIo = {input: process.stdin, write: (line) => void process.stdout.write(line)}): Promise<void> {
    if (context.output.json) throw new CliFailure("usage", {zh: "nbook mcp 的标准输出只有 MCP 消息，不能加 --json", en: "nbook mcp writes only MCP messages to stdout; drop --json"}, 2);
    const client = clientNameOf(flags.client, context.env);
    const choice = await chooseProject(flags, context);
    const query = {client, project: choice.reference, ...(choice.discovered ? {discovered: true} : {})};

    const active = new Map<string, AbortController>();
    const running = new Set<Promise<void>>();
    /** 旧协议协商出的版本：之后每个请求的头里都要带。 */
    let negotiated: string | null = null;
    const send = (message: unknown): void => io.write(`${JSON.stringify(message)}\n`);

    const endpoint = async (): Promise<string> => {
        const instance = await probeInstance(context.stateRoot).catch(() => null);
        if (instance === null || instance.status !== "ready" || instance.url === null) throw new Undelivered(false, NOT_RUNNING);
        return mcpUrl(instance.url, query);
    };

    const forward = async (message: Message, signal: AbortSignal): Promise<void> => {
        const url = await endpoint();
        const version = message.params?._meta?.[VERSION_META] ?? (message.method === "initialize" ? null : negotiated);
        const headers: Record<string, string> = {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...(typeof version === "string" ? {"mcp-protocol-version": version} : {}),
            // 新协议要求头里的方法与名字同正文一致；旧协议不看它们。
            ...(message.method === undefined ? {} : {"mcp-method": message.method}),
            ...(message.method === "tools/call" && typeof message.params?.name === "string" ? {"mcp-name": message.params.name} : {}),
        };
        // 本机的地址，不经用户环境里的代理；等批准可能好几分钟，关掉 Bun 缺省的 5 分钟上限。
        const response = await fetch(url, {method: "POST", headers, body: JSON.stringify(message), signal, proxy: false, timeout: false} as RequestInit).catch((error: unknown) => {
            const refused = (error as {code?: unknown}).code === "ConnectionRefused";
            throw new Undelivered(!refused, refused ? NOT_RUNNING : UNKNOWN);
        });
        let answered = false;
        const deliver = (text: string): void => {
            const parsed = JSON.parse(text) as {readonly id?: unknown; readonly method?: unknown; readonly result?: {readonly protocolVersion?: unknown}};
            if (parsed.method === undefined && parsed.id === message.id) answered = true;
            if (message.method === "initialize" && typeof parsed.result?.protocolVersion === "string") negotiated = parsed.result.protocolVersion;
            send(parsed);
        };
        try {
            if (response.headers.get("content-type")?.includes("text/event-stream") === true && response.body !== null) {
                const events = response.body.pipeThrough(new TextDecoderStream() as never).pipeThrough(new EventSourceParserStream()) as unknown as AsyncIterable<{readonly data: string}>;
                for await (const event of events) if (event.data !== "") deliver(event.data);
            } else {
                const text = await response.text();
                // 入口自己的拒绝（没有这个路由、正在停止）不是 JSON-RPC，按实例不可用报。
                if (text.startsWith("{") && text.includes("\"jsonrpc\"")) deliver(text);
                else if (!response.ok) throw new Undelivered(false, NOT_RUNNING);
            }
        } catch (error) {
            if (error instanceof Undelivered) throw error;
            throw new Undelivered(true, UNKNOWN);
        }
        if (!answered && message.id !== undefined) throw new Undelivered(true, UNKNOWN);
    };

    /** 交不出应答时替实例答一句：工具调用得到一次失败的结果（模型看得到、能照着办），别的得 JSON-RPC 错误。 */
    const apologize = (message: Message, failure: Undelivered): void => {
        if (message.method !== "tools/call") {
            send({jsonrpc: "2.0", id: message.id, error: {code: -32_000, message: failure.message}});
            return;
        }
        const code = failure.sent ? "unknown-outcome" : "no-instance";
        const modern = message.params?._meta?.[VERSION_META] !== undefined;
        send({jsonrpc: "2.0", id: message.id, result: {...(modern ? {resultType: "complete"} : {}), isError: true, content: [{type: "text", text: `${code}\n${failure.message}`}]}});
    };

    const handle = async (message: Message): Promise<void> => {
        if (message.method === "notifications/cancelled") {
            active.get(JSON.stringify(message.params?.requestId))?.abort();
            return;
        }
        const key = message.id === undefined ? null : JSON.stringify(message.id);
        const controller = new AbortController();
        if (key !== null) active.set(key, controller);
        try {
            await forward(message, controller.signal);
        } catch (error) {
            // 客户端取消的不再要应答；通知没有应答可给。
            if (controller.signal.aborted || key === null) return;
            apologize(message, error instanceof Undelivered ? error : new Undelivered(true, UNKNOWN));
        } finally {
            if (key !== null && active.get(key) === controller) active.delete(key);
        }
    };

    for await (const line of createInterface({input: io.input, crlfDelay: Infinity})) {
        if (line.trim() === "") continue;
        let message: Message;
        try {
            message = JSON.parse(line) as Message;
        } catch {
            send({jsonrpc: "2.0", id: null, error: {code: -32_700, message: "Parse error"}});
            continue;
        }
        // 不等它完成：等批准的调用可能好几分钟，后面的请求与取消要照常处理。
        const task = handle(message).finally(() => running.delete(task));
        running.add(task);
    }
    // 标准输入结束就是客户端走了：在途的调用没人要结果，中止它们，等批准的卡片随之撤下。
    for (const controller of active.values()) controller.abort();
    await Promise.all(running);
}
