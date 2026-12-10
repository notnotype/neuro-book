/**
 * 应用用的两个地址（docs/specs/feedback/protocol.md 输入一节、输出 1 到 12；docs/specs/site/feedback.md 输出 6、10 到 13）。
 * 入口的适配器把这里的子应用挂在写入口主机的 `FEEDBACK_INGEST_PREFIX` 下。
 *
 * 交答卷按 protocol 输出 12 的先后走，先遇到的决定回应：
 * 1. 内容类型与编码：不读请求体，也不计入限流（同统计模块：网页借访客的浏览器发 `text/plain` 耗不掉访客的额度）；
 * 2. 取来源地址，取不到回 503；
 * 3. 10 分钟的交答卷额度：从这里起每个请求都计入，包括后面被拒收的与重发；
 * 4. 请求体上限 64 KiB；
 * 5. 读请求体、解析 JSON、两个编号的写法（`responseIdentity`）；
 * 6. 进事务（`store.record`）：问卷不在、重发、已结束、收满、其余字段、每小时新答卷的额度，然后写入；事务提交之后才计入
 *    每小时的额度（`countQuota`），撞锁回 503 的请求不占它。
 * 取问卷只有第 2、3 步（各用自己的额度），然后回清单。
 *
 * 时序：第 4、5 步读请求体是整条处理里仅有的 `await`；读完之后取一次时间，第 6 步是一个同步事务。
 * 来源地址只在第 2 步取，只交给限流器，不进日志、错误、响应与库（site.feedback 输出 11）。Cookie 与 `Authorization` 不读
 * （protocol 输出 8）。只有 `GET surveys` 与 `POST responses` 两条路由：别的方法与跨域预检落到入口的 404，不回跨域头。
 */

import {FEEDBACK_INGEST_PREFIX, FEEDBACK_PATHS, RESPONSE_MAX_BYTES, responseIdentity, type IngestFailureCode} from "@notnotype/nb-site-feedback-contract";
import {RATE_LIMIT_WINDOW_MS, type RateLimiter} from "@notnotype/nb-site-rate-limit";
import {Hono, type Context, type MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";
import type {ContentfulStatusCode} from "hono/utils/http-status";

import type {FeedbackLog} from "./log";
import {isDbUnavailable, utcSecond, type FeedbackStore} from "./store";

export {FEEDBACK_INGEST_PREFIX};

for (const path of Object.values(FEEDBACK_PATHS)) {
    if (!path.startsWith(`${FEEDBACK_INGEST_PREFIX}/`)) throw new Error("every feedback path must start with FEEDBACK_INGEST_PREFIX");
}

/** 失败码的 HTTP 状态（protocol 失败表）。 */
const STATUS: Readonly<Record<IngestFailureCode, ContentfulStatusCode>> = {
    invalid_response: 400,
    invalid_batch: 400,
    invalid_message: 400,
    survey_not_found: 404,
    survey_full: 409,
    survey_closed: 410,
    payload_too_large: 413,
    rate_limited: 429,
    unavailable: 503,
    storage_full: 503,
};

export interface IngestOptions {
    readonly store: FeedbackStore;
    /** 取问卷的额度（每 10 分钟）。 */
    readonly surveysLimiter: RateLimiter;
    /** 交答卷的请求数额度（每 10 分钟，含重发与被拒收的）。 */
    readonly postLimiter: RateLimiter;
    /** 每小时新答卷的额度：只在确定记入时判（`check`），提交之后才计。 */
    readonly submitLimiter: RateLimiter;
    readonly clock: {now(): number};
    readonly log: FeedbackLog;
    readonly clientAddress: (c: Context) => string | null;
}

const DB_UNAVAILABLE_LOG_INTERVAL_MS = 60_000;

/** 同统计模块 `ingest.ts` 的 `acceptsReportBody`：`application/json`、只有一个值、不压缩（protocol 输入一节）。 */
function acceptsJsonBody(c: Context): boolean {
    const type = c.req.header("content-type");
    if (type === undefined || !isSingleValue(type) || type.split(";", 1)[0]!.trim().toLowerCase() !== "application/json") return false;
    const encoding = c.req.header("content-encoding");
    return encoding === undefined || encoding.trim().toLowerCase() === "identity";
}

/** 头的值只有一个：引号之外没有逗号，引号都闭合了（两个 `Content-Type` 头会被合并成逗号分隔的一个值）。 */
function isSingleValue(value: string): boolean {
    let quoted = false;
    for (let index = 0; index < value.length; index += 1) {
        const char = value[index];
        if (quoted) {
            if (char === "\\") index += 1;
            else if (char === '"') quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === ",") return false;
    }
    return !quoted;
}

/** 读请求体失败时，是不是发送方没发完就断开了（同统计模块）：按读不成回 400，不当作程序错误。 */
function uploadAbandoned(c: Context): boolean {
    return c.req.raw.signal.aborted;
}

function failure(c: Context, code: Exclude<IngestFailureCode, "invalid_response" | "invalid_batch" | "invalid_message">): Response {
    return c.json({code}, STATUS[code]);
}

function invalid(c: Context, field: string | null): Response {
    return c.json({code: "invalid_response", field}, STATUS.invalid_response);
}

export function createIngestApp(options: IngestOptions): Hono {
    const {store, clock, log} = options;
    let addressMissingLoggedWindow: number | null = null;
    /**
     * 第 2 步取到的来源地址，交给第 6 步判每小时的额度。按这个请求的 `Context` 记下，不在处理函数里再取一次：分块传输的请求体
     * 由 `bodyLimit` 读过之后 `c.req.raw` 换成了新的 Request，入口按原来的 Request 取 TCP 对端地址，再取就是 null。
     * 同一个请求在各个中间件与处理函数里拿到的是同一个 `Context`；请求结束它随之可回收。
     */
    const sources = new WeakMap<Context, string>();
    let dbUnavailableLoggedAt = Number.NEGATIVE_INFINITY;

    const logDbUnavailable = (error: {readonly code?: string}, now: number): void => {
        if (now - dbUnavailableLoggedAt < DB_UNAVAILABLE_LOG_INTERVAL_MS) return;
        dbUnavailableLoggedAt = now;
        log.warn("feedback.db_unavailable", "feedback database is not writable; answering 503", {dbCode: error.code ?? "unknown"});
    };

    /** 第 2、3 步。来源地址只在这里，判完限流就丢掉。 */
    const admit =
        (limiter: RateLimiter): MiddlewareHandler =>
        async (c, next) => {
            const source = options.clientAddress(c);
            if (source === null) {
                const window = Math.floor(clock.now() / RATE_LIMIT_WINDOW_MS);
                if (addressMissingLoggedWindow !== window) {
                    addressMissingLoggedWindow = window;
                    log.warn("feedback.client_address_missing", "feedback request has no usable client address; check NB_SITE_TRUSTED_PROXIES and the proxy's X-Forwarded-For");
                }
                return failure(c, "unavailable");
            }
            const decision = limiter.take(source);
            if (!decision.ok) {
                c.header("Retry-After", String(decision.retryAfterSeconds));
                return failure(c, "rate_limited");
            }
            sources.set(c, source);
            await next();
        };

    /** 第 1 步：内容类型不对的不计额度，所以排在 `admit` 之前。 */
    const jsonOnly: MiddlewareHandler = async (c, next) => {
        if (!acceptsJsonBody(c)) return invalid(c, null);
        await next();
    };

    const limitBody = bodyLimit({maxSize: RESPONSE_MAX_BYTES, onError: (c) => failure(c, "payload_too_large")});
    const sizeLimit: MiddlewareHandler = async (c, next) => {
        let passed = false;
        try {
            return await limitBody(c, async () => {
                passed = true;
                await next();
            });
        } catch (error) {
            if (passed || !uploadAbandoned(c)) throw error;
            return invalid(c, null);
        }
    };

    const app = new Hono();

    app.get(FEEDBACK_PATHS.surveys.slice(FEEDBACK_INGEST_PREFIX.length), admit(options.surveysLimiter), (c) => {
        const now = clock.now();
        try {
            const surveys = store.surveysForClients(now);
            c.header("Cache-Control", "no-store");
            return c.json({serverTime: utcSecond(now), surveys});
        } catch (error) {
            if (!isDbUnavailable(error)) throw error;
            logDbUnavailable(error, now);
            return failure(c, "unavailable");
        }
    });

    app.post(FEEDBACK_PATHS.responses.slice(FEEDBACK_INGEST_PREFIX.length), jsonOnly, admit(options.postLimiter), sizeLimit, async (c) => {
        let text: string;
        try {
            text = await c.req.text();
        } catch (error) {
            if (!uploadAbandoned(c)) throw error;
            return invalid(c, null);
        }
        let body: unknown;
        try {
            body = JSON.parse(text);
        } catch {
            // 读不成 JSON 是请求方的错；错误对象里是请求体的片段，不记不传。
            return invalid(c, null);
        }
        const identity = responseIdentity(body);
        if (!("surveyId" in identity)) return invalid(c, identity.path === "" ? null : identity.path);
        const now = clock.now();
        const source = sources.get(c);
        if (source === undefined) throw new Error("feedback ingest: client address was not recorded by admit");
        let outcome;
        try {
            outcome = store.record(identity, body, now, () => options.submitLimiter.check(source));
        } catch (error) {
            if (!isDbUnavailable(error)) throw error;
            logDbUnavailable(error, now);
            return failure(c, "unavailable");
        }
        switch (outcome.kind) {
            case "accepted":
                outcome.countQuota();
                return c.json({duplicate: false}, 201);
            case "duplicate":
                return c.json({duplicate: true}, 200);
            case "not_found":
                return failure(c, "survey_not_found");
            case "closed":
                return failure(c, "survey_closed");
            case "full":
                return failure(c, "survey_full");
            case "invalid":
                return invalid(c, outcome.field);
            case "rate_limited":
                c.header("Retry-After", String(outcome.retryAfterSeconds));
                return failure(c, "rate_limited");
        }
    });

    return app;
}
