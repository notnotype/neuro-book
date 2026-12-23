/**
 * `codex app-server` 的 JSON-RPC 客户端：标准输入输出上一行一条，消息不带 `jsonrpc` 字段。只管配对请求与应答、分发通知、回答对方的
 * 请求；协议里有什么方法归调用方。对方发来的都是外部输入：不是 JSON 的行、配不上的应答直接丢掉。
 */

import type {Readable, Writable} from "node:stream";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

export type JsonObject = Readonly<Record<string, unknown>>;

/** 对方回的错误，或等不到应答：`closed` 是连接已断，`timeout` 是超时。 */
export class CodexRpcError extends Error {
    constructor(message: string, readonly reason: "rejected" | "closed" | "timeout") {
        super(message);
        this.name = "CodexRpcError";
    }
}

export interface CodexRpcOptions {
    readonly stdin: Writable;
    readonly stdout: Readable;
    readonly clock: RuntimeClock;
    readonly onNotification: (method: string, params: JsonObject) => void;
    /** 对方的请求：交回应答，抛错回 JSON-RPC 错误。 */
    readonly onRequest: (method: string, params: JsonObject) => JsonObject;
}

interface Pending {
    readonly resolve: (value: JsonObject) => void;
    readonly reject: (error: CodexRpcError) => void;
    readonly cancelTimer: () => void;
}

export function asObject(value: unknown): JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as JsonObject : {};
}

export class CodexRpc {
    readonly #pending = new Map<number, Pending>();
    #nextId = 1;
    #closed = false;

    constructor(private readonly options: CodexRpcOptions) {
        // 进程没了之后再写会得 EPIPE：结局由 `close` 交代，这里只免得它成为没人接的错误事件。
        options.stdin.on("error", () => undefined);
        void this.#read();
    }

    request(method: string, params: JsonObject, timeoutMs: number): Promise<JsonObject> {
        if (this.#closed) return Promise.reject(new CodexRpcError("the Codex process is gone", "closed"));
        const id = this.#nextId;
        this.#nextId += 1;
        return new Promise((resolve, reject) => {
            const cancelTimer = this.options.clock.schedule(() => {
                if (this.#pending.delete(id)) reject(new CodexRpcError(`${method} got no answer within ${String(timeoutMs)} ms`, "timeout"));
            }, timeoutMs);
            this.#pending.set(id, {resolve, reject, cancelTimer});
            this.#write({id, method, params});
        });
    }

    notify(method: string): void {
        this.#write({method});
    }

    /** 进程结束后由持有者调用：在等的请求全部失败。 */
    close(): void {
        this.#closed = true;
        for (const [id, pending] of [...this.#pending]) {
            this.#pending.delete(id);
            pending.cancelTimer();
            pending.reject(new CodexRpcError("the Codex process is gone", "closed"));
        }
    }

    #write(message: JsonObject): void {
        if (!this.#closed) this.options.stdin.write(`${JSON.stringify(message)}\n`);
    }

    async #read(): Promise<void> {
        const decoder = new TextDecoder();
        let rest = "";
        try {
            for await (const chunk of this.options.stdout) {
                rest += typeof chunk === "string" ? chunk : decoder.decode(chunk as Uint8Array, {stream: true});
                const lines = rest.split("\n");
                rest = lines.pop()!;
                for (const line of lines) this.#dispatch(line);
            }
        } catch {
            // 读到一半断了：进程的结束由持有者从租约得知。
        }
    }

    #dispatch(line: string): void {
        let message: JsonObject;
        try {
            message = asObject(JSON.parse(line));
        } catch {
            return;
        }
        const {id, method} = message;
        if (typeof method !== "string") {
            const pending = typeof id === "number" ? this.#pending.get(id) : undefined;
            if (pending === undefined) return;
            this.#pending.delete(id as number);
            pending.cancelTimer();
            if (message["error"] === undefined) pending.resolve(asObject(message["result"]));
            else pending.reject(new CodexRpcError(String(asObject(message["error"])["message"] ?? "unknown error"), "rejected"));
            return;
        }
        const params = asObject(message["params"]);
        if (id === undefined) {
            this.options.onNotification(method, params);
            return;
        }
        try {
            this.#write({id, result: this.options.onRequest(method, params)});
        } catch (error) {
            this.#write({id, error: {code: -32601, message: error instanceof Error ? error.message : String(error)}});
        }
    }
}
