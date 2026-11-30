/**
 * 服务端插件往官方站发请求时共用的两件事：有上限地读回应体、解析 `Retry-After`。遥测（docs/specs/telemetry/client.md）与问卷
 * （docs/specs/feedback/surveys.md）共用；上限、夹紧范围由调用方按各自的 Spec 给，这里不带默认值。
 */

/** 读回应体的结果：读不成（连接中途断了、被中止）或超过上限时交回原因，由调用方记进诊断。 */
export type BoundedRead = {readonly ok: true; readonly text: string} | {readonly ok: false; readonly reason: "too-large" | "broken"; readonly detail: string};

/**
 * 读回应体，至多 `limit` 字节；超过时取消读取，不把整份读进内存。调用方给的上限应当比对面的合法回应大得多：读到更多说明对面
 * 不是要找的服务。
 */
export async function readBounded(response: Response, limit: number): Promise<BoundedRead> {
    if (response.body === null) return {ok: true, text: ""};
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > limit) {
                // 已经不要这份回应了；取消失败（连接已断）不改变结果。
                await reader.cancel().catch(() => undefined);
                return {ok: false, reason: "too-large", detail: `response body exceeds ${String(limit)} bytes`};
            }
            chunks.push(value);
        }
    } catch (error) {
        // 读到一半连接断了（或被中止）：结果未知，由调用方决定怎么处理。
        return {ok: false, reason: "broken", detail: errorText(error)};
    }
    return {ok: true, text: new TextDecoder().decode(Buffer.concat(chunks))};
}

export function errorText(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * HTTP 日期的通行写法（RFC 9110 的 IMF-fixdate）。RFC 9110 要求接收方也认 RFC 850 与 asctime 两种旧写法，这里不认：读不懂时
 * 调用方按退避等，后果只是没按对方要的时刻再试。
 */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/u;

/** `Retry-After` 的夹紧范围（毫秒）。下限防止 `0` 或已经过去的日期让调用方立刻连着重发。 */
export interface RetryAfterRange {
    readonly minMs: number;
    readonly maxMs: number;
}

/**
 * `Retry-After` 的等待（毫秒），夹在 `range` 里。官方站给整数秒；HTTP 日期也认（前面可能有代理），按 `now` 换成等待。没有或读不懂时
 * 为 null，由调用方按退避算。
 */
export function retryAfterMs(response: Response, now: number, range: RetryAfterRange): number | null {
    const header = response.headers.get("retry-after")?.trim() ?? "";
    if (/^\d+$/u.test(header)) return clamp(Number(header) * 1000, range);
    if (!HTTP_DATE.test(header)) return null;
    const at = Date.parse(header);
    return Number.isNaN(at) ? null : clamp(at - now, range);
}

function clamp(ms: number, range: RetryAfterRange): number {
    return Math.min(Math.max(range.minMs, ms), range.maxMs);
}
