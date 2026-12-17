/**
 * 插件 HTTP 路由共用的请求解析与错误形状。
 *
 * 路由统一挂 `.onError(rethrowRouteError)`：`HTTPException` 自带要发给客户端的响应，会被原样交回，
 * 其余异常交给宿主分发层记诊断并回 500。所以输入校验失败都用 `apiError` 抛 `HTTPException`。
 */

import type {Context} from "hono";
import {HTTPException} from "hono/http-exception";
import type {ContentfulStatusCode} from "hono/utils/http-status";
import type {Static, TSchema} from "typebox";
import {Value} from "typebox/value";

export function apiError(status: ContentfulStatusCode, code: string, message: string): HTTPException {
    return new HTTPException(status, {
        res: Response.json({error: {code, message}}, {status}),
        message,
    });
}

/** 读 JSON 请求体并按 schema 校验；正文不是合法 JSON 或不满足 schema 时抛 400。 */
export async function readBody<T extends TSchema>(c: Context, schema: T): Promise<Static<T>> {
    let raw: unknown;
    try {
        raw = await c.req.json();
    } catch {
        throw apiError(400, "invalid-json", "Request body is not valid JSON.");
    }
    return parseValue(schema, raw);
}

export function parseValue<T extends TSchema>(schema: T, raw: unknown): Static<T> {
    if (!Value.Check(schema, raw)) {
        const first = [...Value.Errors(schema, raw)][0];
        const where = first === undefined ? "" : ` (${first.instancePath || "/"}: ${first.message})`;
        throw apiError(400, "invalid-body", `Request body does not match the contract${where}.`);
    }
    return raw as Static<T>;
}

/** 查询参数里的整数，缺省或越界时取夹取后的缺省值。 */
export function intQuery(value: string | undefined, fallback: number, min: number, max: number): number {
    if (value === undefined || value.trim() === "") return fallback;
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}
