/**
 * 外部引擎（`codex app-server` 与 `agy acp`）的标准输入输出行协议 JSON-RPC 客户端。只管配对请求与应答、分发通知、回答对方的请求；
 * 协议里有什么方法归调用方。对方发来的都是外部输入：不是 JSON 的行、配不上的应答直接丢掉。
 */

import type {Readable, Writable} from "node:stream";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

export type JsonObject = Readonly<Record<string, unknown>>;

/** 单行 JSON-RPC 帧的字节上限（32 MiB），防止异常子进程不换行持续吐字节撑爆内存。 */
export const MAX_RPC_LINE_BYTES = 32 * 1024 * 1024;
/** 标准输入待写缓冲上限（64 MiB），防止挂死的子进程不读 stdin 导致宿主侧积压失控。 */
export const MAX_RPC_PENDING_WRITE_BYTES = 64 * 1024 * 1024;

/** 对方回的错误，或等不到应答：`closed` 是连接已断，`timeout` 是超时。`code` 与 `data` 是对方给的 JSON-RPC 错误码与附加信息。 */
export class CodexRpcError extends Error {
    constructor(message: string, readonly reason: "rejected" | "closed" | "timeout", readonly code?: number, readonly data?: unknown) {
        super(message);
        this.name = "CodexRpcError";
    }
}

export interface CodexRpcOptions {
    readonly stdin: Writable;
    readonly stdout: Readable;
    readonly clock: RuntimeClock;
    /** ACP 要求标准 JSON-RPC 2.0 的 `"jsonrpc": "2.0"` 字段；`codex app-server` 不带。 */
    readonly jsonrpc?: "2.0";
    /** 诊断错误里写的程序名，缺省 `"Codex"`。 */
    readonly processLabel?: string;
    readonly onNotification: (method: string, params: JsonObject) => void;
    /** 对方的请求：交回应答（可异步），抛错回 JSON-RPC 错误。 */
    readonly onRequest: (method: string, params: JsonObject) => JsonObject | Promise<JsonObject>;
    /** 标准输入输出流关闭、出错或单行超限时触发一次，供持有者立即收口在途轮次。 */
    readonly onClose?: () => void;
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
    /** 标准输出读到 EOF（或被销毁）后完成：持有者在进程退出后先等它排空最后几行通知，再调 `close()`。 */
    readonly drained: Promise<void>;
    #nextId = 1;
    #closed = false;

    constructor(private readonly options: CodexRpcOptions) {
        options.stdin.on("error", () => this.close());
        this.drained = this.#read();
    }

    /** `timeoutMs` 为 `null` 时不设短超时（例如持续整轮对话的 ACP `session/prompt`），靠取消通知或进程结束收口。 */
    request(method: string, params: JsonObject, timeoutMs: number | null): Promise<JsonObject> {
        if (this.#closed) return Promise.reject(new CodexRpcError(`the ${this.options.processLabel ?? "Codex"} process is gone`, "closed"));
        const id = this.#nextId;
        this.#nextId += 1;
        return new Promise((resolve, reject) => {
            const cancelTimer = timeoutMs === null ? () => undefined : this.options.clock.schedule(() => {
                if (this.#pending.delete(id)) reject(new CodexRpcError(`${method} got no answer within ${String(timeoutMs)} ms`, "timeout"));
            }, timeoutMs);
            this.#pending.set(id, {resolve, reject, cancelTimer});
            this.#write({id, method, params});
        });
    }

    notify(method: string, params?: JsonObject): void {
        this.#write(params === undefined ? {method} : {method, params});
    }

    /** 流断开或进程结束后关闭连接：在等的请求全部按 `closed` 失败，幂等触发一次 `onClose`。 */
    close(): void {
        if (this.#closed) return;
        this.#closed = true;
        const label = this.options.processLabel ?? "Codex";
        for (const [id, pending] of [...this.#pending]) {
            this.#pending.delete(id);
            pending.cancelTimer();
            pending.reject(new CodexRpcError(`the ${label} process is gone`, "closed"));
        }
        this.options.onClose?.();
    }

    #write(message: JsonObject): void {
        if (this.#closed) return;
        const payload = this.options.jsonrpc === undefined ? message : {jsonrpc: this.options.jsonrpc, ...message};
        const serialized = `${JSON.stringify(payload)}\n`;
        if (Buffer.byteLength(serialized, "utf8") > MAX_RPC_LINE_BYTES || this.options.stdin.writableLength > MAX_RPC_PENDING_WRITE_BYTES) {
            this.close();
            return;
        }
        try {
            this.options.stdin.write(serialized);
        } catch {
            this.close();
        }
    }

    async #read(): Promise<void> {
        const decoder = new TextDecoder();
        let rest = "";
        let restBytes = 0;
        try {
            for await (const chunk of this.options.stdout) {
                const text = typeof chunk === "string" ? chunk : decoder.decode(chunk as Uint8Array, {stream: true});
                const searchFrom = rest.length;
                rest += text;
                restBytes += Buffer.byteLength(text, "utf8");
                let newline = rest.indexOf("\n", searchFrom);
                while (newline >= 0) {
                    const line = rest.slice(0, newline);
                    rest = rest.slice(newline + 1);
                    const lineBytes = Buffer.byteLength(line, "utf8");
                    restBytes = Math.max(0, restBytes - lineBytes - 1);
                    if (lineBytes > MAX_RPC_LINE_BYTES) {
                        rest = "";
                        this.options.stdout.destroy();
                        return;
                    }
                    this.#dispatch(line);
                    newline = rest.indexOf("\n");
                }
                if (restBytes > MAX_RPC_LINE_BYTES) {
                    rest = "";
                    this.options.stdout.destroy();
                    return;
                }
            }
            if (rest.trim() !== "" && restBytes <= MAX_RPC_LINE_BYTES) {
                this.#dispatch(rest);
            }
        } catch {
            // 流异常断开时在 finally 里统一触发 close，避免孙进程继承句柄导致主进程等不到退出。
        } finally {
            this.close();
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
            else {
                const error = asObject(message["error"]);
                const code = typeof error["code"] === "number" ? error["code"] : undefined;
                pending.reject(new CodexRpcError(String(error["message"] ?? "unknown error"), "rejected", code, error["data"]));
            }
            return;
        }
        const params = asObject(message["params"]);
        if (id === undefined || id === null) {
            this.options.onNotification(method, params);
            return;
        }
        void Promise.resolve().then(() => this.options.onRequest(method, params)).then(
            (result) => this.#write({id, result}),
            (error: unknown) => this.#write({id, error: {code: -32601, message: error instanceof Error ? error.message : String(error)}}),
        );
    }
}
