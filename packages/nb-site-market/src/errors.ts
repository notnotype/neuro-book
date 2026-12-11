import type {Context} from "hono";
import type {ContentfulStatusCode} from "hono/utils/http-status";
import type {Static, TSchema} from "typebox";

import {readJsonBody as readBffJsonBody, readOptionalJsonBody as readBffOptionalJsonBody, type BffFailureCode} from "@notnotype/nb-site-bff";
import {MARKET_ERROR_STATUS, type MarketErrorBody, type MarketErrorCode} from "@notnotype/nb-site-market-contract";

import type {MarketLog} from "./log";

export class MarketFailure extends Error {
    readonly code: MarketErrorCode;
    readonly status: ContentfulStatusCode;
    readonly retryAfterSec?: number;

    constructor(code: MarketErrorCode, message: string, options?: {readonly retryAfterSec?: number}) {
        super(message);
        this.name = "MarketFailure";
        this.code = code;
        this.status = MARKET_ERROR_STATUS[code] as ContentfulStatusCode;
        this.retryAfterSec = options?.retryAfterSec;
    }
}

export function respondError(c: Context, failure: MarketFailure): Response {
    const body: MarketErrorBody = {error: failure.code, message: failure.message};
    if (failure.retryAfterSec !== undefined) c.header("Retry-After", String(Math.max(1, Math.ceil(failure.retryAfterSec))));
    return c.json(body, failure.status);
}

export function handleUnexpectedError(c: Context, error: unknown, log: MarketLog): Response {
    if (error instanceof MarketFailure) return respondError(c, error);
    const code = (error as {code?: unknown} | null)?.code;
    const errorType = error instanceof Error ? error.name : typeof error;
    if (code === "SQLITE_BUSY" || code === "SQLITE_LOCKED") {
        log.warn("market.db_busy", "database busy during request", {errorType});
        return respondError(c, new MarketFailure("unavailable", "service temporarily unavailable"));
    }
    log.error("market.unhandled_error", "unhandled error in market module", {errorType});
    return c.json({error: "unavailable", message: "internal error"} satisfies MarketErrorBody, 500);
}

/** 市场没有请求体超限的码：这里的请求体都只有几个短字段，超了就是请求不合规则。 */
export const failBff = (code: BffFailureCode, message: string): MarketFailure => new MarketFailure(code === "payload_too_large" ? "bad_request" : code, message);

const BODY_MAX_BYTES = 64 * 1024;

export function readJsonBody<T extends TSchema>(c: Context, schema: T): Promise<Static<T>> {
    return readBffJsonBody(c, schema, BODY_MAX_BYTES, failBff);
}

export function readOptionalJsonBody<T extends TSchema>(c: Context, schema: T): Promise<Static<T>> {
    return readBffOptionalJsonBody(c, schema, BODY_MAX_BYTES, failBff);
}
