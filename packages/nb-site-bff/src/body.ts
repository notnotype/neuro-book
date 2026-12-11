/** 限长读请求与响应的正文：先看声明的长度，再按实际读到的字节计，超了立即取消读流。 */

import type {Context} from "hono";
import type {Static, TSchema} from "typebox";
import {Value} from "typebox/value";

import type {BffFail} from "./types";

/** 超限抛 `payload_too_large`；`signal` 中止抛 `unavailable`。 */
export async function readLimitedBytes(request: Request, maxBytes: number, fail: BffFail, signal?: AbortSignal): Promise<Uint8Array> {
    const declared = request.headers.get("content-length");
    if (declared !== null) {
        const num = Number(declared);
        if (Number.isFinite(num) && num > maxBytes) throw fail("payload_too_large", "request body exceeds size limit");
    }
    const stream = request.body;
    if (stream === null) return new Uint8Array(0);
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    const onAbort = (): void => {
        void reader.cancel().catch(() => {});
    };
    if (signal !== undefined) {
        if (signal.aborted) {
            onAbort();
            throw fail("unavailable", "request aborted");
        }
        signal.addEventListener("abort", onAbort, {once: true});
    }
    try {
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            if (signal?.aborted) {
                await reader.cancel().catch(() => {});
                throw fail("unavailable", "request aborted");
            }
            if (value !== undefined) {
                total += value.byteLength;
                if (total > maxBytes) {
                    await reader.cancel().catch(() => {});
                    throw fail("payload_too_large", "request body exceeds size limit");
                }
                chunks.push(value);
            }
        }
    } finally {
        if (signal !== undefined) signal.removeEventListener("abort", onAbort);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

/** 读 `application/json` 请求体并按 schema 校验，不合的抛 `bad_request`。 */
export async function readJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes: number, fail: BffFail): Promise<Static<T>> {
    const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (contentType !== "application/json") throw fail("bad_request", "content-type must be application/json");
    const raw = await readLimitedBytes(c.req.raw, maxBytes, fail);
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(raw));
    } catch {
        throw fail("bad_request", "invalid JSON body");
    }
    if (!Value.Check(schema, parsed)) throw fail("bad_request", "request body does not match schema");
    return parsed;
}

/** 请求体可以不带：没带时按 `{}` 校验。 */
export async function readOptionalJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes: number, fail: BffFail): Promise<Static<T>> {
    const contentLength = c.req.header("content-length");
    const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if ((contentLength === "0" || contentLength === undefined) && contentType === "") {
        const empty: unknown = {};
        if (!Value.Check(schema, empty)) throw fail("bad_request", "request body is required");
        return empty;
    }
    return readJsonBody(c, schema, maxBytes, fail);
}
