/**
 * 面板接口的取数：外壳 `{schema, ok, data, warnings, errors, instance, revisions}`，见 docs/panel.md 的“接口”。
 * 只有数据宿主（`panel-data.ts`）与页面经这里取数，零件不碰它。
 */

export type {SwarmLifecyclePhase, SwarmOwnerItem, SwarmSummary, SwarmsListData} from "./types.js";

export type PartName = "records" | "activity" | "sessions" | "notify" | "github" | "now";
export type Revisions = Record<PartName, number>;
export type ApiWarning = {code: string; message: string; details?: Record<string, unknown>};
export type Envelope<T> = {schema: string; ok: boolean; data: T; warnings: ApiWarning[]; errors: Array<{code: string; message: string; details?: Record<string, unknown>}>; instance: string; revisions: Revisions};

/**
 * 接口的失败。写接口的失败要带 `details`（差异、`currentHash`、`writtenPaths`）与 `data`（提交失败时的结果），界面据此给出差异与补救办法。
 * `status` 为 0 是连不上或连接中途断开：写请求的结果未知。
 */
export class ApiError extends Error {
    constructor(readonly status: number, readonly code: string, message: string, readonly details: Record<string, unknown> = {}, readonly data: unknown = null, readonly warnings: ApiWarning[] = []) {
        super(message);
        this.name = "ApiError";
    }
}

const authLostListeners = new Set<() => void>();

/**
 * 登录失效的统一出口（t15）：任何 `/api/*` 回应是 401（读、写、预览、探测、流式搜索）都通知这里，由数据宿主进入登录失效状态。
 * 调用方照常收到 `ApiError`，局部的说明仍然成立。只看状态码：401 的回应不一定是 JSON。
 */
export function onAuthLost(listener: () => void): () => void {
    authLostListeners.add(listener);
    return () => authLostListeners.delete(listener);
}

function noticeAuth(response: Response): void {
    if (response.status !== 401) return;
    for (const listener of [...authLostListeners]) listener();
}

async function readEnvelope<T>(response: Response): Promise<Envelope<T>> {
    noticeAuth(response);
    let body: Envelope<T> | null = null;
    try {
        body = await response.json() as Envelope<T>;
    } catch {
        throw new ApiError(response.status, "bad_response", `面板的回应不是 JSON（HTTP ${response.status}）`);
    }
    if (!response.ok || !body.ok) {
        const first = body.errors[0];
        throw new ApiError(response.status, first?.code ?? "http_error", first?.message ?? `HTTP ${response.status}`, first?.details ?? {}, body.data ?? null, body.warnings ?? []);
    }
    return body;
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<Envelope<T>> {
    let response: Response;
    try {
        response = await fetch(path, {signal, headers: {Accept: "application/json"}});
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error;
        throw new ApiError(0, "network", "连不上面板：它可能已经退出，在终端重新运行 nbdev panel serve");
    }
    return readEnvelope<T>(response);
}

function csrfToken(): string {
    return document.querySelector<HTMLMetaElement>('meta[name="nbdev-csrf"]')?.content ?? "";
}

/** 写请求与预览：JSON 请求体，带 CSRF 头（令牌在 index.html 里，服务端还要求同源与登录）。只有页面（宿主）调它，零件不发请求。 */
export async function sendJson<T>(method: "POST" | "PUT", path: string, body: unknown, writeId?: string): Promise<Envelope<T>> {
    let response: Response;
    try {
        response = await fetch(path, {method, headers: {"Content-Type": "application/json", Accept: "application/json", "X-Nbdev-Csrf": csrfToken(), ...(writeId === undefined ? {} : {"X-Nbdev-Write": writeId})}, body: JSON.stringify(body)});
    } catch (error) {
        throw new ApiError(0, "network", `连不上面板或连接中途断开（${error instanceof Error ? error.message : String(error)}）`);
    }
    return readEnvelope<T>(response);
}

/** 切板或卸载时的保活通知（如释放 Lab 租约）：带 CSRF 头并开 `keepalive`，忽略网络错误。 */
export function sendJsonKeepalive(method: "POST", path: string, body: unknown): void {
    try {
        void fetch(path, {
            method,
            keepalive: true,
            headers: {"Content-Type": "application/json", Accept: "application/json", "X-Nbdev-Csrf": csrfToken()},
            body: JSON.stringify(body),
        }).catch(() => undefined);
    } catch {
        // 卸载期忽略
    }
}

/**
 * 暂存一张贴进答复草稿的图（`POST /api/answer-uploads`）：请求体就是文件本身，原文件名 URI 编码后放进 `X-Nbdev-Filename`。
 * 剪贴板里的图有时没有类型，这时按 `application/octet-stream` 发，服务端按文件头认。
 */
export async function sendImage<T>(path: string, file: Blob, name: string): Promise<Envelope<T>> {
    let response: Response;
    try {
        response = await fetch(path, {method: "POST", headers: {"Content-Type": file.type === "" ? "application/octet-stream" : file.type, Accept: "application/json", "X-Nbdev-Csrf": csrfToken(), "X-Nbdev-Filename": encodeURIComponent(name)}, body: file});
    } catch (error) {
        throw new ApiError(0, "network", `连不上面板或连接中途断开（${error instanceof Error ? error.message : String(error)}）`);
    }
    return readEnvelope<T>(response);
}

/** 按行读 NDJSON；被打断（`signal`）时静静结束。 */
export async function streamLines(path: string, onLine: (line: Record<string, unknown>) => void, signal: AbortSignal): Promise<void> {
    const response = await fetch(path, {signal});
    if (!response.ok) {
        noticeAuth(response);
        let code = "http_error";
        let message = `HTTP ${response.status}`;
        try {
            const body = await response.json() as Envelope<unknown>;
            code = body.errors[0]?.code ?? code;
            message = body.errors[0]?.message ?? message;
        } catch {
            // 回应不是 JSON：用 HTTP 状态码作说明。
        }
        throw new ApiError(response.status, code, message);
    }
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (line !== "") onLine(JSON.parse(line) as Record<string, unknown>);
            newline = buffer.indexOf("\n");
        }
    }
}
