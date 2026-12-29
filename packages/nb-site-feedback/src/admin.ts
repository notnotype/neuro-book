/**
 * 管理接口（docs/specs/site/feedback.md 输入一节的接口表、输出 1 到 5、7、8、14、15）。入口把子应用挂在站点地址的
 * `FEEDBACK_API_PREFIX` 下，路由是 `FEEDBACK_ADMIN_PATHS`。
 *
 * 一个请求依次：
 * 1. 响应一律带 `Cache-Control: no-store`；
 * 2. 改状态的请求（GET、HEAD 以外）的 `Origin` 要等于站点地址的 origin，否则 `forbidden_origin`（同账号模块）；
 * 3. 问身份（`whoami`，入口的转接）：匿名 `unauthenticated`，不是管理员 `forbidden`，账号模块不可用 `unavailable`
 *    （不当作匿名放行）；
 * 4. 请求体至多 128 KiB、是 JSON 对象（可以为空的接口见各自的路由），否则 `validation_failed`、`fields` 为空；字段按合同包的规则判；
 * 5. 改状态的请求在写入之前再问一次身份（site.feedback 输出 1）：第二次问与写入的同步事务之间没有 `await`，
 *    问过之后、写入之前身份被撤销的，这一次照常生效（不承诺一节）。
 *
 * 问卷与答卷的文字原样返回，由管理面板当作纯文字显示。错误的响应体不带给人看的文字。
 */

import {
    ADMIN_MAX_BODY_BYTES,
    ANCHOR_PATTERN,
    APP_VERSION_MAX_LENGTH,
    FEEDBACK_ADMIN_PATHS,
    ISSUE_CATEGORIES,
    ISSUE_TOOL,
    MAX_RESPONSES,
    MESSAGE_CATEGORIES,
    MESSAGE_CONTACT,
    RESPONSE_ID,
    SURVEY_ID,
    codePointLength,
    draftContent,
    surveyIssues,
    type AdminFailureCode,
    type AdminMessageItem,
    type AdminReportItem,
    type AdminResponseItem,
    type AdminSurveyItem,
    type RecentErrorSchema,
    type SurveyContent,
    type SurveyDetail,
    type SurveyResults,
} from "@notnotype/nb-site-feedback-contract";
import {Hono, type Context, type MiddlewareHandler} from "hono";
import type {ContentfulStatusCode} from "hono/utils/http-status";

import {serverDayNumber, type InboxStore, type MessageFilter, type ReportFilter, type ReportRow} from "./inbox";
import type {FeedbackLog} from "./log";
import {contentOf, effectiveState, endedAt, formatServerDay, isDbUnavailable, isoTimestamp, serverDayAt, DAY_MS, type FeedbackStore, type Rejection, type SurveyRow} from "./store";

const STATUS: Readonly<Record<AdminFailureCode, ContentfulStatusCode>> = {
    validation_failed: 400,
    unauthenticated: 401,
    forbidden: 403,
    forbidden_origin: 403,
    not_found: 404,
    not_draft: 409,
    not_published: 409,
    stale_revision: 409,
    too_many_published: 409,
    unavailable: 503,
};

const SAFE_METHODS = new Set(["GET", "HEAD"]);
const SURVEY_ID_RE = new RegExp(SURVEY_ID.pattern, "u");
const ANCHOR_RE = new RegExp(ANCHOR_PATTERN, "u");
const PAGE_RE = /^[1-9][0-9]{0,15}$/u;
const PAGE_SIZE_RE = /^(?:[1-9][0-9]?|100)$/u;
const REPORT_ID_RE = new RegExp(RESPONSE_ID.pattern, "u");
const DEFAULT_PAGE_SIZE = 20;

export interface AdminOptions {
    readonly store: FeedbackStore;
    /** 报告与反馈的存储（接口表 `reports`、`messages`、`usage`）。 */
    readonly inbox: InboxStore;
    readonly clock: {now(): number};
    readonly log: FeedbackLog;
    /** 站点地址的 origin（`NB_SITE_URL`），来源头与它比。 */
    readonly siteOrigin: string;
    /** 问身份（`ModuleContext.whoami`）。 */
    readonly whoami: (request: Request) => Promise<Response>;
    readonly retentionDays: number;
    readonly defaultMaxResponses: number;
}

/** 业务上的拒绝：抛出它，由出口转成错误体。别的错误照常抛给入口（500），库一时用不了的转成 503。 */
class AdminFailure extends Error {
    constructor(
        readonly code: AdminFailureCode,
        readonly fields: readonly string[] = [],
    ) {
        super(code);
    }
}

type Identity = "admin" | "anonymous" | "user" | "unavailable";

/** 解析问身份的回答（`site.accounts` 输出 7）。读不懂的一律算账号模块不可用，不当作匿名。 */
async function identityOf(answer: Response): Promise<Identity> {
    if (answer.status !== 200) return "unavailable";
    let body: unknown;
    try {
        body = await answer.json();
    } catch {
        return "unavailable";
    }
    if (typeof body !== "object" || body === null) return "unavailable";
    const {state, user} = body as {state?: unknown; user?: {role?: unknown}};
    if (state === "anonymous") return "anonymous";
    if (state === "authenticated" && typeof user === "object" && user !== null) return user.role === "admin" ? "admin" : "user";
    return "unavailable";
}

function rejection(result: Rejection): AdminFailure {
    return result.kind === "validation_failed" ? new AdminFailure("validation_failed", result.fields) : new AdminFailure(result.kind);
}

export function createAdminApp(options: AdminOptions): Hono {
    const {store, inbox, clock} = options;

    const requireAdmin = async (request: Request): Promise<void> => {
        const identity = await identityOf(await options.whoami(request));
        if (identity === "admin") return;
        throw new AdminFailure(identity === "anonymous" ? "unauthenticated" : identity === "user" ? "forbidden" : "unavailable");
    };

    const guard: MiddlewareHandler = async (c, next) => {
        c.header("Cache-Control", "no-store");
        if (!SAFE_METHODS.has(c.req.method) && c.req.header("Origin") !== options.siteOrigin) throw new AdminFailure("forbidden_origin");
        await requireAdmin(c.req.raw);
        await next();
    };

    /** 读请求体：超过上限、不是 JSON 对象都是 `validation_failed`、`fields` 为空。`optional` 时空请求体按 `{}`。 */
    const readBody = async (c: Context, optional: boolean): Promise<Record<string, unknown>> => {
        const text = await c.req.text();
        if (new TextEncoder().encode(text).length > ADMIN_MAX_BODY_BYTES) throw new AdminFailure("validation_failed");
        if (text === "" && optional) return {};
        let body: unknown;
        try {
            body = JSON.parse(text);
        } catch {
            throw new AdminFailure("validation_failed");
        }
        if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AdminFailure("validation_failed");
        return body as Record<string, unknown>;
    };

    /** 写入之前再问一次身份；之后到写入的同步事务之间不能有 `await`。 */
    const recheck = (c: Context): Promise<void> => requireAdmin(c.req.raw);

    const surveyId = (c: Context): string => {
        const id = c.req.param("id") ?? "";
        if (!SURVEY_ID_RE.test(id)) throw new AdminFailure("not_found");
        return id;
    };

    /** 分页参数（同 site.admin 的写法）：多余的键、写法不对的值都报出来。`anchor` 的前缀与取值由调用方判。 */
    const pageQuery = (c: Context, extraKeys: readonly string[] = []): {readonly page: number; readonly pageSize: number; readonly anchor: string | undefined; readonly extra: Readonly<Record<string, string>>} => {
        // 直接读 URL 上的参数，不经 `c.req.query()`：它只给每个键的第一个值，名叫 `__proto__` 的键也看不见。
        // 同一个键给了几次、多出不认识的键，都算这个键不合规则（同账号模块的列表）。
        const params = new URL(c.req.url).searchParams;
        const query: Record<string, string | undefined> = {page: undefined, pageSize: undefined, anchor: undefined};
        const extra: Record<string, string> = {};
        const fields: string[] = [];
        for (const key of new Set(params.keys())) {
            if (!["page", "pageSize", "anchor", ...extraKeys].includes(key) || params.getAll(key).length > 1) fields.push(key);
            else if (extraKeys.includes(key)) extra[key] = params.get(key) ?? "";
            else query[key] = params.get(key) ?? undefined;
        }
        if (query.page !== undefined && !PAGE_RE.test(query.page)) fields.push("page");
        if (query.pageSize !== undefined && !PAGE_SIZE_RE.test(query.pageSize)) fields.push("pageSize");
        if (query.anchor !== undefined && !ANCHOR_RE.test(query.anchor)) fields.push("anchor");
        if (fields.length > 0) throw new AdminFailure("validation_failed", fields);
        return {page: Number(query.page ?? "1"), pageSize: Number(query.pageSize ?? String(DEFAULT_PAGE_SIZE)), anchor: query.anchor, extra};
    };

    /** 没有分页的查询串（`reports/summary`）：同样不许多出不认识的键、同一个键给几次。 */
    const plainQuery = (c: Context, keys: readonly string[]): Readonly<Record<string, string>> => {
        const params = new URL(c.req.url).searchParams;
        const out: Record<string, string> = {};
        const fields: string[] = [];
        for (const key of new Set(params.keys())) {
            if (!keys.includes(key) || params.getAll(key).length > 1) fields.push(key);
            else out[key] = params.get(key) ?? "";
        }
        if (fields.length > 0) throw new AdminFailure("validation_failed", fields);
        return out;
    };

    const textLength = (value: string, min: number, max: number): boolean => {
        const length = codePointLength(value);
        return length >= min && length <= max;
    };

    /** 报告的筛选五项；取值不合的字段名都报出来。 */
    const reportFilter = (values: Readonly<Record<string, unknown>>): ReportFilter => {
        const fields: string[] = [];
        const filter: {tool?: string; category?: string; appVersion?: string; fromDay?: number; toDay?: number} = {};
        if (values.tool !== undefined) {
            if (typeof values.tool === "string" && textLength(values.tool, ISSUE_TOOL.minLength, ISSUE_TOOL.maxLength)) filter.tool = values.tool;
            else fields.push("tool");
        }
        if (values.category !== undefined) {
            if (typeof values.category === "string" && (ISSUE_CATEGORIES as readonly string[]).includes(values.category)) filter.category = values.category;
            else fields.push("category");
        }
        if (values.appVersion !== undefined) {
            if (typeof values.appVersion === "string" && textLength(values.appVersion, 1, APP_VERSION_MAX_LENGTH)) filter.appVersion = values.appVersion;
            else fields.push("appVersion");
        }
        for (const [key, target] of [["from", "fromDay"], ["to", "toDay"]] as const) {
            const value = values[key];
            if (value === undefined) continue;
            const day = typeof value === "string" ? serverDayNumber(value) : null;
            if (day === null) fields.push(key);
            else filter[target] = day;
        }
        if (fields.length > 0) throw new AdminFailure("validation_failed", fields);
        return filter;
    };

    const reportId = (c: Context): string => {
        const id = c.req.param("reportId") ?? "";
        if (!REPORT_ID_RE.test(id)) throw new AdminFailure("not_found");
        return id;
    };

    const messageId = (c: Context): string => {
        const id = c.req.param("messageId") ?? "";
        if (!REPORT_ID_RE.test(id)) throw new AdminFailure("not_found");
        return id;
    };

    /** `anchor` 的数字部分；前缀不对、或比此刻的基准还新时为 `validation_failed`（site.admin 输出 10）。 */
    const anchorValue = (anchor: string | undefined, prefix: string, current: number): number => {
        if (anchor === undefined) return current;
        if (!anchor.startsWith(prefix)) throw new AdminFailure("validation_failed", ["anchor"]);
        const value = Number(anchor.slice(prefix.length));
        if (!Number.isSafeInteger(value) || value > current) throw new AdminFailure("validation_failed", ["anchor"]);
        return value;
    };

    const item = (row: SurveyRow, now: number): AdminSurveyItem => {
        const content = contentOf(row);
        const ended = endedAt(row, now);
        return {
            id: row.id,
            title: content.title,
            state: effectiveState(row, now),
            createdAt: isoTimestamp(row.created_at),
            publishedAt: row.published_at === null ? null : isoTimestamp(row.published_at),
            closesAt: content.closesAt,
            endedAt: ended === null ? null : isoTimestamp(ended),
            responseCount: row.response_count,
            maxResponses: row.max_responses,
        };
    };

    const detail = (row: SurveyRow, now: number): SurveyDetail => {
        const content = contentOf(row);
        const ended = endedAt(row, now);
        const retainUntil = ended !== null && row.responses_deleted_at === null ? ended + options.retentionDays * DAY_MS : null;
        return {
            ...content,
            audience: content.audience as SurveyDetail["audience"],
            questions: content.questions as SurveyDetail["questions"],
            id: row.id,
            state: effectiveState(row, now),
            revision: row.revision,
            createdAt: isoTimestamp(row.created_at),
            publishedAt: row.published_at === null ? null : isoTimestamp(row.published_at),
            endedAt: ended === null ? null : isoTimestamp(ended),
            responseCount: row.response_count,
            maxResponses: row.max_responses,
            publishedActive: store.publishedActive(now),
            responsesDeletedAt: row.responses_deleted_at === null ? null : isoTimestamp(row.responses_deleted_at),
            responsesRetainUntil: retainUntil === null ? null : isoTimestamp(retainUntil),
        };
    };

    /** 草稿内容（`POST`、`PUT` 去掉 `revision` 之后）：按 `draft` 口径判，出问题的字段全部报出来。 */
    const draft = (value: Record<string, unknown>): SurveyContent => {
        const issues = surveyIssues(value, "draft");
        if (issues.length > 0) throw new AdminFailure("validation_failed", [...new Set(issues.map((issue) => issue.path))]);
        return draftContent(value as Partial<SurveyContent>);
    };

    const revisionOf = (body: Record<string, unknown>): number => {
        const revision = body.revision;
        if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) throw new AdminFailure("validation_failed", ["revision"]);
        return revision;
    };

    const app = new Hono();
    app.use("*", guard);

    app.get(FEEDBACK_ADMIN_PATHS.surveys, (c) => {
        const query = pageQuery(c);
        const now = clock.now();
        const anchor = anchorValue(query.anchor, "s", store.listAnchor());
        const {rows, total} = store.listPage(anchor, query.page, query.pageSize);
        return c.json({
            items: rows.map((row) => item(row, now)),
            total,
            page: query.page,
            pageSize: query.pageSize,
            anchor: `s${anchor}`,
            counts: {publishedActive: store.publishedActive(now)},
        });
    });

    app.post(FEEDBACK_ADMIN_PATHS.surveys, async (c) => {
        const content = draft(await readBody(c, true));
        await recheck(c);
        const id = store.create(content, options.defaultMaxResponses, clock.now());
        return c.json({id});
    });

    app.get(FEEDBACK_ADMIN_PATHS.survey, (c) => {
        const row = store.get(surveyId(c));
        if (row === null) throw new AdminFailure("not_found");
        return c.json(detail(row, clock.now()));
    });

    app.put(FEEDBACK_ADMIN_PATHS.survey, async (c) => {
        const id = surveyId(c);
        const {revision, ...rest} = await readBody(c, false);
        const content = draft(rest);
        const expected = revisionOf({revision});
        await recheck(c);
        const result = store.replace(id, content, expected);
        if (result.kind !== "replaced") throw rejection(result);
        return c.json({revision: result.revision});
    });

    app.post(FEEDBACK_ADMIN_PATHS.publish, async (c) => {
        const id = surveyId(c);
        const body = await readBody(c, false);
        const extra = Object.keys(body).filter((key) => key !== "revision");
        if (extra.length > 0) throw new AdminFailure("validation_failed", extra);
        const revision = revisionOf(body);
        await recheck(c);
        const result = store.publish(id, revision, clock.now());
        if (result.kind !== "published") throw rejection(result);
        return c.json({});
    });

    app.patch(FEEDBACK_ADMIN_PATHS.survey, async (c) => {
        const id = surveyId(c);
        const body = await readBody(c, false);
        const fields = Object.keys(body).filter((key) => key !== "closesAt" && key !== "maxResponses");
        if (Object.keys(body).length === 0) fields.push("");
        if (body.closesAt !== undefined && typeof body.closesAt !== "string") fields.push("closesAt");
        const max = body.maxResponses;
        if (max !== undefined && (typeof max !== "number" || !Number.isInteger(max) || max < MAX_RESPONSES.min || max > MAX_RESPONSES.max)) fields.push("maxResponses");
        if (fields.length > 0) throw new AdminFailure("validation_failed", fields.filter((field) => field !== ""));
        await recheck(c);
        const result = store.patch(id, {closesAt: body.closesAt as string | undefined, maxResponses: max as number | undefined}, clock.now());
        if (result.kind !== "patched") throw rejection(result);
        return c.json({});
    });

    app.post(FEEDBACK_ADMIN_PATHS.close, async (c) => {
        const id = surveyId(c);
        const body = await readBody(c, true);
        if (Object.keys(body).length > 0) throw new AdminFailure("validation_failed");
        await recheck(c);
        const result = store.close(id, clock.now());
        if (result.kind !== "closed") throw rejection(result);
        return c.json({});
    });

    app.delete(FEEDBACK_ADMIN_PATHS.survey, async (c) => {
        const id = surveyId(c);
        await recheck(c);
        const result = store.remove(id);
        if (result.kind !== "removed") throw rejection(result);
        return c.json({});
    });

    app.get(FEEDBACK_ADMIN_PATHS.results, (c) => {
        const row = store.get(surveyId(c));
        if (row === null) throw new AdminFailure("not_found");
        const results: SurveyResults = {responseCount: row.response_count, questions: store.tally(row)};
        return c.json(results);
    });

    app.get(FEEDBACK_ADMIN_PATHS.responses, (c) => {
        const id = surveyId(c);
        const query = pageQuery(c);
        const row = store.get(id);
        if (row === null) throw new AdminFailure("not_found");
        const anchor = anchorValue(query.anchor, "d", serverDayAt(clock.now()));
        const {rows, total} = store.responsesPage(id, anchor, query.page, query.pageSize);
        const items: AdminResponseItem[] = rows.map((response) => ({
            responseId: response.response_id,
            day: formatServerDay(response.day),
            answers: JSON.parse(response.answers) as AdminResponseItem["answers"],
            environment: response.environment === null ? null : (JSON.parse(response.environment) as AdminResponseItem["environment"]),
        }));
        return c.json({
            items,
            total,
            page: query.page,
            pageSize: query.pageSize,
            anchor: `d${anchor}`,
            responsesDeletedAt: row.responses_deleted_at === null ? null : isoTimestamp(row.responses_deleted_at),
        });
    });

    app.delete(FEEDBACK_ADMIN_PATHS.response, async (c) => {
        const id = surveyId(c);
        const responseId = c.req.param("responseId") ?? "";
        await recheck(c);
        const result = store.removeResponse(id, responseId);
        if (result.kind !== "removed") throw rejection(result);
        return c.json({});
    });

    // ---- Agent 的报告与用户的反馈（接口表 `reports`、`messages`、`usage`） ----

    const adminReportItem = (row: ReportRow): AdminReportItem => {
        const details = row.details_json === null ? null : (JSON.parse(row.details_json) as {expected?: string; steps?: string; recentErrors?: RecentErrorSchema[]});
        return {
            reportId: row.report_id,
            day: formatServerDay(row.day),
            tool: row.tool,
            issue: row.issue,
            profile: row.profile,
            environment: JSON.parse(row.environment_json) as AdminReportItem["environment"],
            format: row.format === 2 ? 2 : 1,
            category: (row.category as AdminReportItem["category"]) ?? null,
            errorCode: row.error_code ?? null,
            expected: details?.expected ?? null,
            steps: details?.steps ?? null,
            recentErrors: details?.recentErrors ?? null,
        };
    };

    app.get(FEEDBACK_ADMIN_PATHS.reports, (c) => {
        const query = pageQuery(c, ["tool", "category", "appVersion", "from", "to"]);
        const filter = reportFilter(query.extra);
        const anchor = anchorValue(query.anchor, "d", serverDayAt(clock.now()));
        const {rows, total} = inbox.reportsPage(filter, anchor, query.page, query.pageSize);
        return c.json({items: rows.map(adminReportItem), total, page: query.page, pageSize: query.pageSize, anchor: `d${anchor}`});
    });

    app.get(FEEDBACK_ADMIN_PATHS.reportsSummary, (c) => c.json({tools: inbox.reportSummary(reportFilter(plainQuery(c, ["tool", "category", "appVersion", "from", "to"])))}));

    app.get(FEEDBACK_ADMIN_PATHS.reportsExport, (c) => {
        const filter = reportFilter(plainQuery(c, ["tool", "category", "appVersion", "from", "to"]));
        const {rows, total, truncated, limit} = inbox.exportReports(filter);
        return c.json({items: rows.map(adminReportItem), total, truncated, limit});
    });

    app.post(FEEDBACK_ADMIN_PATHS.reportsDelete, async (c) => {
        const body = await readBody(c, false);
        const unknown = Object.keys(body).filter((key) => !["tool", "category", "appVersion", "from", "to"].includes(key));
        if (unknown.length > 0) throw new AdminFailure("validation_failed", unknown);
        // 没有筛选项不删（输出 22）：误点不能清空整张表。
        if (Object.keys(body).length === 0) throw new AdminFailure("validation_failed");
        const filter = reportFilter(body);
        await recheck(c);
        return c.json({deleted: await inbox.removeReports(filter)});
    });

    app.delete(FEEDBACK_ADMIN_PATHS.report, async (c) => {
        const id = reportId(c);
        await recheck(c);
        if (!inbox.removeReport(id)) throw new AdminFailure("not_found");
        return c.json({});
    });

    app.get(FEEDBACK_ADMIN_PATHS.messages, (c) => {
        const query = pageQuery(c, ["category", "from", "to", "contact", "unread"]);
        const fields: string[] = [];
        const {category, contact, unread} = query.extra;
        if (category !== undefined && !(MESSAGE_CATEGORIES as readonly string[]).includes(category)) fields.push("category");
        if (contact !== undefined && !textLength(contact, 1, MESSAGE_CONTACT.maxLength)) fields.push("contact");
        if (unread !== undefined && unread !== "true") fields.push("unread");
        const days = reportFilter({from: query.extra.from, to: query.extra.to});
        if (fields.length > 0) throw new AdminFailure("validation_failed", fields);
        const filter: MessageFilter = {category, contact, unread: unread === "true" ? true : undefined, fromDay: days.fromDay, toDay: days.toDay};
        const anchor = anchorValue(query.anchor, "d", serverDayAt(clock.now()));
        const {rows, total} = inbox.messagesPage(filter, anchor, query.page, query.pageSize);
        const items: AdminMessageItem[] = rows.map((row) => ({
            messageId: row.message_id,
            day: formatServerDay(row.day),
            category: row.category as AdminMessageItem["category"],
            title: row.title,
            body: row.body,
            contact: row.contact,
            environment: row.environment_json === null ? null : (JSON.parse(row.environment_json) as AdminMessageItem["environment"]),
            read: row.read === 1,
        }));
        return c.json({items, total, page: query.page, pageSize: query.pageSize, anchor: `d${anchor}`});
    });

    app.patch(FEEDBACK_ADMIN_PATHS.message, async (c) => {
        const id = messageId(c);
        const body = await readBody(c, false);
        const extra = Object.keys(body).filter((key) => key !== "read");
        if (extra.length > 0) throw new AdminFailure("validation_failed", extra);
        if (typeof body.read !== "boolean") throw new AdminFailure("validation_failed", ["read"]);
        await recheck(c);
        if (!inbox.setMessageRead(id, body.read)) throw new AdminFailure("not_found");
        return c.json({});
    });

    app.delete(FEEDBACK_ADMIN_PATHS.message, async (c) => {
        const id = messageId(c);
        await recheck(c);
        if (!inbox.removeMessage(id)) throw new AdminFailure("not_found");
        return c.json({});
    });

    app.get(FEEDBACK_ADMIN_PATHS.usage, (c) => c.json(inbox.usage()));

    app.onError((error, c) => {
        if (error instanceof AdminFailure) {
            c.header("Cache-Control", "no-store");
            const body = error.code === "validation_failed" ? {error: {code: error.code, fields: error.fields}} : {error: {code: error.code}};
            return c.json(body, STATUS[error.code]);
        }
        if (isDbUnavailable(error)) {
            options.log.warn("feedback.db_unavailable", "feedback database is not writable; admin answers 503", {dbCode: error.code ?? "unknown"});
            c.header("Cache-Control", "no-store");
            return c.json({error: {code: "unavailable"}}, 503);
        }
        // 程序错误：同账号模块，记一行只带错误类型的 error，回 500 `internal`，不把说明与堆栈给出去。
        options.log.error("feedback.unhandled_error", "feedback admin handler threw", {errorType: error instanceof Error ? error.name : typeof error});
        c.header("Cache-Control", "no-store");
        return c.json({error: {code: "internal"}}, 500);
    });

    return app;
}
