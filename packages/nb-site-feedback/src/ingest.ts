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
 * 报告与反馈两个地址（protocol 输出 13 到 23）走同样的第 1 到 5 步，错误码换成 `invalid_batch`、`invalid_message`，额度各用自己的
 * 两个限流器；第 6 步见 `inbox.ts`。报告的每小时额度在批内逐份判与计（`inbox.ts` 的注释）。
 *
 * 时序：第 4、5 步读请求体是整条处理里仅有的 `await`；读完之后取一次时间，第 6 步是一个同步事务。
 * 来源地址只在第 2 步取，只交给限流器，不进日志、错误、响应与库（site.feedback 输出 11）。Cookie 与 `Authorization` 不读
 * （protocol 输出 8）。只有 `GET surveys`、`POST responses`、`POST issues`、`POST messages` 四条路由：别的方法与跨域预检落到入口的 404，不回跨域头。
 */

import {
    FEEDBACK_INGEST_PREFIX,
    FEEDBACK_PATHS,
    ISSUE_MAX_BYTES,
    RESPONSE_MAX_BYTES,
    issueBatchShape,
    issueReportIssues,
    messageIssues,
    responseIdentity,
    type IngestFailureCode,
    type IssueFormat,
    type MessageSchema,
    type ReportSchema,
    type ReportV2Schema,
} from "@notnotype/nb-site-feedback-contract";
import {RATE_LIMIT_WINDOW_MS, type RateLimiter} from "@notnotype/nb-site-rate-limit";
import {Hono, type Context, type MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";
import type {ContentfulStatusCode} from "hono/utils/http-status";

import type {InboxStore, ReportInput} from "./inbox";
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
    /** 报告与反馈的存储（protocol 输出 13 到 23）。 */
    readonly inbox: InboxStore;
    /** 取问卷的额度（每 10 分钟）。 */
    readonly surveysLimiter: RateLimiter;
    /** 交答卷的请求数额度（每 10 分钟，含重发与被拒收的）。 */
    readonly postLimiter: RateLimiter;
    /** 每小时新答卷的额度：只在确定记入时判（`check`），提交之后才计。 */
    readonly submitLimiter: RateLimiter;
    /** 报告与反馈各自的两个额度，意义同上两项：请求数额度每 10 分钟、含重发与被拒收的；每小时的新份数只在确定记入时判。 */
    readonly issuePostLimiter: RateLimiter;
    readonly issueLimiter: RateLimiter;
    readonly messagePostLimiter: RateLimiter;
    readonly messageLimiter: RateLimiter;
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

/** 三个入口各有自己的“不合格”码（`invalid_response`、`invalid_batch`、`invalid_message`），它们带 `field`。 */
type InvalidCode = "invalid_response" | "invalid_batch" | "invalid_message";

/** 收件端已满时让发送方再试的等待（protocol 输出 22）。 */
const STORAGE_FULL_RETRY_AFTER_SECONDS = 3600;

function failure(c: Context, code: Exclude<IngestFailureCode, InvalidCode>): Response {
    return c.json({code}, STATUS[code]);
}

function invalidBody(c: Context, code: InvalidCode, field: string | null): Response {
    return c.json({code, field}, STATUS[code]);
}

function storageFull(c: Context): Response {
    c.header("Retry-After", String(STORAGE_FULL_RETRY_AFTER_SECONDS));
    return failure(c, "storage_full");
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
    const jsonOnly =
        (code: InvalidCode): MiddlewareHandler =>
        async (c, next) => {
            if (!acceptsJsonBody(c)) return invalidBody(c, code, null);
            await next();
        };

    const sizeLimit = (code: InvalidCode, maxSize: number = RESPONSE_MAX_BYTES): MiddlewareHandler => {
        const limitBody = bodyLimit({maxSize, onError: (c) => failure(c, "payload_too_large")});
        return async (c, next) => {
            let passed = false;
            try {
                return await limitBody(c, async () => {
                    passed = true;
                    await next();
                });
            } catch (error) {
                if (passed || !uploadAbandoned(c)) throw error;
                return invalidBody(c, code, null);
            }
        };
    };

    /** 读请求体并解析成 JSON；读不成（发送方没发完就断开、不是 JSON）为 null。错误对象里有请求体的片段，不记不传。 */
    const readJson = async (c: Context): Promise<{readonly value: unknown} | null> => {
        let text: string;
        try {
            text = await c.req.text();
        } catch (error) {
            if (!uploadAbandoned(c)) throw error;
            return null;
        }
        try {
            return {value: JSON.parse(text)};
        } catch {
            return null;
        }
    };

    /** 取这个请求在 `admit` 里记下的来源地址（只用来交给每小时额度的限流器）。 */
    const sourceOf = (c: Context): string => {
        const source = sources.get(c);
        if (source === undefined) throw new Error("feedback ingest: client address was not recorded by admit");
        return source;
    };

    /** 做一个会写库的步骤：库一时用不了时记一行（限频）并回 503 `unavailable`；别的错误照常抛。 */
    const guardDb = <Result>(c: Context, now: number, work: () => Result): Result | Response => {
        try {
            return work();
        } catch (error) {
            if (!isDbUnavailable(error)) throw error;
            logDbUnavailable(error, now);
            return failure(c, "unavailable");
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

    app.post(FEEDBACK_PATHS.responses.slice(FEEDBACK_INGEST_PREFIX.length), jsonOnly("invalid_response"), admit(options.postLimiter), sizeLimit("invalid_response"), async (c) => {
        // 读不成 JSON 是请求方的错，同内容类型不对一样回 `invalid_response`、`field` 为 null。
        const parsed = await readJson(c);
        if (parsed === null) return invalidBody(c, "invalid_response", null);
        const body = parsed.value;
        const identity = responseIdentity(body);
        if (!("surveyId" in identity)) return invalidBody(c, "invalid_response", identity.path === "" ? null : identity.path);
        const now = clock.now();
        const source = sourceOf(c);
        const outcome = guardDb(c, now, () => store.record(identity, body, now, () => options.submitLimiter.check(source)));
        if (outcome instanceof Response) return outcome;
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
                return invalidBody(c, "invalid_response", outcome.field);
            case "rate_limited":
                c.header("Retry-After", String(outcome.retryAfterSeconds));
                return failure(c, "rate_limited");
        }
    });

    /** 报告（protocol 输出 13 到 15、22、23）：同时兼容 `format: 1` 与 `format: 2`；外壳不合整批 400；逐份字段不合标 `invalid`，其余照常记入。 */
    app.post(FEEDBACK_PATHS.issues.slice(FEEDBACK_INGEST_PREFIX.length), jsonOnly("invalid_batch"), admit(options.issuePostLimiter), sizeLimit("invalid_batch", ISSUE_MAX_BYTES), async (c) => {
        const parsed = await readJson(c);
        if (parsed === null) return invalidBody(c, "invalid_batch", null);
        const body = parsed.value;
        const shape = issueBatchShape(body);
        if (shape !== null) return invalidBody(c, "invalid_batch", shape.path === "" ? null : shape.path);
        const batch = body as {readonly format: IssueFormat; readonly reports: readonly unknown[]};
        const reports = batch.reports.map((report, index): ReportInput => {
            const problems = issueReportIssues(report, `reports.${String(index)}`, batch.format);
            if (problems.length === 0) return report as ReportSchema | ReportV2Schema;
            const reportId = (report as {readonly reportId?: unknown} | null)?.reportId;
            return {reportId: typeof reportId === "string" ? reportId : "", invalidField: problems[0]!.path};
        });
        const now = clock.now();
        const source = sourceOf(c);
        const outcome = guardDb(c, now, () => options.inbox.recordIssues(reports, now, () => options.issueLimiter.check(source), batch.format));
        if (outcome instanceof Response) return outcome;
        if (outcome.kind === "full") return storageFull(c);
        return c.json(outcome.retryAfter === undefined ? {results: outcome.results} : {results: outcome.results, retryAfter: outcome.retryAfter}, 200);
    });

    /** 反馈（protocol 输出 16 到 19、22）：先判字段，再重发、收件端已满、每小时额度。 */
    app.post(FEEDBACK_PATHS.messages.slice(FEEDBACK_INGEST_PREFIX.length), jsonOnly("invalid_message"), admit(options.messagePostLimiter), sizeLimit("invalid_message"), async (c) => {
        const parsed = await readJson(c);
        if (parsed === null) return invalidBody(c, "invalid_message", null);
        const problems = messageIssues(parsed.value);
        if (problems.length > 0) return invalidBody(c, "invalid_message", problems[0]!.path === "" ? null : problems[0]!.path);
        const message = parsed.value as MessageSchema;
        const now = clock.now();
        const source = sourceOf(c);
        const outcome = guardDb(c, now, () => options.inbox.recordMessage(message, now, () => options.messageLimiter.check(source)));
        if (outcome instanceof Response) return outcome;
        switch (outcome.kind) {
            case "accepted":
                outcome.countQuota();
                return c.json({duplicate: false}, 201);
            case "duplicate":
                return c.json({duplicate: true}, 200);
            case "full":
                return storageFull(c);
            case "rate_limited":
                c.header("Retry-After", String(outcome.retryAfterSeconds));
                return failure(c, "rate_limited");
        }
    });

    return app;
}
