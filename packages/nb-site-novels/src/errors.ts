import type {Context} from "hono";
import type {ContentfulStatusCode} from "hono/utils/http-status";
import type {Static, TSchema} from "typebox";

import {readJsonBody as readBffJsonBody, readLimitedBytes as readBffLimitedBytes, readOptionalJsonBody as readBffOptionalJsonBody} from "@notnotype/nb-site-bff";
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

const fail = (code: NovelsErrorCode, message: string): NovelsFailure => new NovelsFailure(code, message);

/** 严格读取有限大小的 JSON 请求体，并按 TypeBox Schema 校验。 */
export function readJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes = 512 * 1024): Promise<Static<T>> {
    return readBffJsonBody(c, schema, maxBytes, fail);
}

/** 读取可选 JSON 请求体（空体时返回 `{}` 并用 schema 校验）。 */
export function readOptionalJsonBody<T extends TSchema>(c: Context, schema: T, maxBytes = 64 * 1024): Promise<Static<T>> {
    return readBffOptionalJsonBody(c, schema, maxBytes, fail);
}

/** 流式按字节上限读取 `Request` 正文，超限立即取消读流并抛 413 `payload_too_large`。 */
export function readLimitedBytes(request: Request, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
    return readBffLimitedBytes(request, maxBytes, fail, signal);
}
