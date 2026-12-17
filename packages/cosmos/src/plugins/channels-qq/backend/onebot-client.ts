/**
 * OneBot 11 HTTP 客户端（本机 LLBot）：每个动作一次 `POST {baseUrl}/{action}`，令牌放 `Authorization: Bearer`。
 *
 * 调用方传入的 `fetch` 必须是 `cosmos.network` 的 `fetchFor()`：它对回环地址强制 `proxy: false`，
 * 所以系统或自定义代理再怎么配置，发往 `127.0.0.1:3000` 的请求都不会被代理劫持。
 * 失败只给类别与重试码，不回显响应正文（正文可能含群号与昵称）。
 */

export type OneBotFailureKind = "network" | "timeout" | "auth" | "http" | "api";

export type OneBotResult<T = unknown> =
    | {readonly ok: true; readonly data: T; readonly latencyMs: number}
    | {readonly ok: false; readonly kind: OneBotFailureKind; readonly status: number | null; readonly retcode: number | null; readonly latencyMs: number};

export interface OneBotClientOptions {
    readonly fetch: typeof fetch;
    readonly baseUrl: () => string;
    readonly token: () => Promise<string | null>;
    readonly timeoutMs: number;
}

export interface OneBotClient {
    call<T = unknown>(action: string, params?: Readonly<Record<string, unknown>>): Promise<OneBotResult<T>>;
}

interface OneBotEnvelope {
    readonly status?: string;
    readonly retcode?: number;
    readonly data?: unknown;
}

export function createOneBotClient(options: OneBotClientOptions): OneBotClient {
    return {
        async call<T>(action: string, params: Readonly<Record<string, unknown>> = {}): Promise<OneBotResult<T>> {
            const started = Date.now();
            const elapsed = (): number => Date.now() - started;
            const token = await options.token();
            const headers: Record<string, string> = {"content-type": "application/json"};
            if (token !== null) headers["authorization"] = `Bearer ${token}`;
            let response: Response;
            try {
                response = await options.fetch(`${options.baseUrl().replace(/\/+$/u, "")}/${action}`, {
                    method: "POST",
                    headers,
                    body: JSON.stringify(params),
                    signal: AbortSignal.timeout(options.timeoutMs),
                });
            } catch (error) {
                const timedOut = error instanceof Error && error.name === "TimeoutError";
                return {ok: false, kind: timedOut ? "timeout" : "network", status: null, retcode: null, latencyMs: elapsed()};
            }
            if (response.status === 401 || response.status === 403) {
                await response.body?.cancel();
                return {ok: false, kind: "auth", status: response.status, retcode: null, latencyMs: elapsed()};
            }
            if (!response.ok) {
                await response.body?.cancel();
                return {ok: false, kind: "http", status: response.status, retcode: null, latencyMs: elapsed()};
            }
            let envelope: OneBotEnvelope;
            try {
                envelope = (await response.json()) as OneBotEnvelope;
            } catch {
                return {ok: false, kind: "api", status: response.status, retcode: null, latencyMs: elapsed()};
            }
            // OneBot 11：retcode 0 成功；1401 等为鉴权失败，其余为动作失败。
            if (envelope.status === "failed" || (typeof envelope.retcode === "number" && envelope.retcode !== 0)) {
                const retcode = typeof envelope.retcode === "number" ? envelope.retcode : null;
                return {ok: false, kind: retcode === 1401 ? "auth" : "api", status: response.status, retcode, latencyMs: elapsed()};
            }
            return {ok: true, data: envelope.data as T, latencyMs: elapsed()};
        },
    };
}

/** OneBot 的群号、用户号是 int64：安全整数范围内按数字发，否则按字符串发。 */
export function toOneBotId(raw: string): number | string {
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) ? parsed : raw;
}

export interface OneBotSegment {
    readonly type: string;
    readonly data?: Readonly<Record<string, unknown>>;
}

export interface OneBotMessage {
    readonly message_id?: number | string;
    readonly message_seq?: number;
    readonly time?: number;
    readonly user_id?: number | string;
    readonly self_id?: number | string;
    readonly sender?: {readonly nickname?: string; readonly card?: string; readonly user_id?: number | string};
    readonly raw_message?: string;
    readonly message?: string | readonly OneBotSegment[];
}
