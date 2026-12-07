import type {Context} from "hono";
import type {ContentfulStatusCode} from "hono/utils/http-status";
import type {Static, TSchema} from "typebox";
import {Value} from "typebox/value";

import {NOVELS_ERROR_STATUS, type NovelsErrorBody, type NovelsErrorCode} from "@notnotype/nb-site-novels-contract";

import type {NovelsLog} from "./log";

export class NovelsFailure extends Error {
    readonly code: NovelsErrorCode;
    readonly status: ContentfulStatusCode;
    readonly details?: Readonly<Record<string, unknown>>;
    readonly retryAfterSec?: number;

    constructor(
        code: NovelsErrorCode,
        message: string,
        options?: {readonly details?: Readonly<Record<string, unknown>>; readonly retryAfterSec?: number},
    ) {
        super(message);
        this.name = "NovelsFailure";
        this.code = code;
        this.status = NOVELS_ERROR_STATUS[code] as ContentfulStatusCode;
        this.details = options?.details;
        this.retryAfterSec = options?.retryAfterSec;
    }
}

export function respondError(c: Context, failure: NovelsFailure): Response {
    const body: NovelsErrorBody = failure.details === undefined
        ? {error: failure.code, message: failure.message}
        : {error: failure.code, message: failure.message, details: {...failure.details}};
    if (failure.retryAfterSec !== undefined) {
        c.header("Retry-After", String(Math.max(1, Math.ceil(failure.retryAfterSec))));
    }
    return c.json(body, failure.status);
}

export function handleUnexpectedError(c: Context, error: unknown, log: NovelsLog): Response {
    if (error instanceof NovelsFailure) return respondError(c, error);
    const code = (error as {code?: unknown} | null)?.code;
    if (code === "SQLITE_BUSY" || code === "SQLITE_LOCKED") {
        log.warn("novels.db_busy", "database busy during request", {errorType: error instanceof Error ? error.name : typeof error});
        return respondError(c, new NovelsFailure("unavailable", "service temporarily unavailable"));
    }
    log.error("novels.unhandled_error", "unhandled error in novels module", {
        errorType: error instanceof Error ? error.name : typeof error,
    });
    return c.json({error: "unavailable", message: "internal error"}, 500);
}

/** 严格读取有限大小的 JSON 请求体，并按 TypeBox Schema 校验。 */
export async function readJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes = 512 * 1024): Promise<Static<T>> {
    const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (contentType !== "application/json") {
        throw new NovelsFailure("bad_request", "content-type must be application/json");
    }
    const raw = await readLimitedBytes(c.req.raw, maxBytes);
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(raw));
    } catch {
        throw new NovelsFailure("bad_request", "invalid JSON body");
    }
    if (!Value.Check(schema, parsed)) {
        throw new NovelsFailure("bad_request", "request body does not match schema");
    }
    return parsed;
}

/** 读取可选 JSON 请求体（空体时返回 `{}` 并用 schema 校验）。 */
export async function readOptionalJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes = 64 * 1024): Promise<Static<T>> {
    const contentLength = c.req.header("content-length");
    const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if ((contentLength === "0" || contentLength === undefined) && contentType === "") {
        const empty: unknown = {};
        if (!Value.Check(schema, empty)) throw new NovelsFailure("bad_request", "request body is required");
        return empty;
    }
    return readJsonBody(c, schema, maxBytes);
}

/** 流式按字节上限读取 `Request` 正文，超限立即取消读流并抛 413 `payload_too_large`。 */
export async function readLimitedBytes(request: Request, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
    const declared = request.headers.get("content-length");
    if (declared !== null) {
        const num = Number(declared);
        if (Number.isFinite(num) && num > maxBytes) {
            throw new NovelsFailure("payload_too_large", "request body exceeds size limit");
        }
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
            throw new NovelsFailure("unavailable", "request aborted");
        }
        signal.addEventListener("abort", onAbort, {once: true});
    }
    try {
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            if (signal?.aborted) {
                await reader.cancel().catch(() => {});
                throw new NovelsFailure("unavailable", "request aborted");
            }
            if (value !== undefined) {
                total += value.byteLength;
                if (total > maxBytes) {
                    await reader.cancel().catch(() => {});
                    throw new NovelsFailure("payload_too_large", "request body exceeds size limit");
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
