/**
 * Cosmos 各插件 HTTP 路由的请求器。失败响应统一是 `{error: {code, message}}`。
 *
 * 要分清两种 404：插件没装（宿主回 `not-found`，或已装插件没有这条路由、回纯文本），和插件在、条目不在
 * （带插件自己的错误码，例如 `item_not_found`）。前者抛 `RouteMissingError`，界面据此退回示例数据或停用入口。
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class CosmosApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.name = "CosmosApiError";
        this.status = status;
        this.code = code;
    }
}

export class RouteMissingError extends CosmosApiError {
    constructor(path: string) {
        super(404, "route-missing", `接口不存在：${path}`);
        this.name = "RouteMissingError";
    }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ApiRequest = <T>(method: Method, path: string, body?: unknown, options?: {readonly keepalive?: boolean}) => Promise<T>;

function readError(payload: unknown): {code: string; message: string} | null {
    if (typeof payload !== "object" || payload === null || !("error" in payload)) return null;
    const error = payload.error;
    if (typeof error !== "object" || error === null || !("code" in error)) return null;
    const message = "message" in error && typeof error.message === "string" ? error.message : "";
    return {code: String(error.code), message};
}

export function createApiRequest(fetchImpl: FetchLike): ApiRequest {
    return async <T>(method: Method, path: string, body?: unknown, options?: {readonly keepalive?: boolean}): Promise<T> => {
        const init: RequestInit = {method};
        if (options?.keepalive === true) init.keepalive = true;
        if (body !== undefined) {
            init.headers = {"content-type": "application/json"};
            init.body = JSON.stringify(body);
        }
        const response = await fetchImpl(path, init);
        let payload: unknown = null;
        let isJson = false;
        try {
            payload = await response.json();
            isJson = true;
        } catch {
            // 正文不是 JSON：下面按状态码判断
        }
        if (response.ok) {
            if (!isJson) throw new CosmosApiError(response.status, "invalid-response", `接口返回的不是 JSON：${path}`);
            return payload as T;
        }
        const error = readError(payload);
        if (response.status === 404 && (error === null || error.code === "not-found")) throw new RouteMissingError(path);
        throw new CosmosApiError(response.status, error?.code ?? "http-error", error?.message ?? response.statusText);
    };
}
