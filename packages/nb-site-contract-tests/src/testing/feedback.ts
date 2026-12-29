/**
 * 反馈模块的请求底座与样例（docs/specs/feedback/protocol.md、docs/specs/site/feedback.md）：
 * - 应用用的四个地址（取问卷、交答卷、交报告、交反馈）：发到遥测写入口的主机名，来源地址由每个调用自己给（`X-Forwarded-For`）；
 * - 管理接口：补齐站点地址的 `Host`、`Origin`、`Content-Type` 与 Cookie 罐，包一层“新建、发布、关闭、删除”等常用操作；
 * - 一份合格的问卷、答案、环境、报告与反馈的样例，不合格的由用例在它上面改。
 *
 * 不依赖测试运行器，不碰库：只经 HTTP，所以官方站前端的真实冒烟（Node）也能经包的 `./testing` 入口用。
 * 路径、码与 schema 都来自反馈合同包；本文件不重复写。
 *
 * 来源地址：起进程时设 `NB_SITE_TRUSTED_PROXIES`（`FEEDBACK_SITE_ENV`），每个请求带自己的 `X-Forwarded-For`：限流按来源计，
 * 用例各用各的来源，互不吃额度。不带这个头时可信代理的请求取不到来源地址，回 503（`site.operations` 输入一节），测这一格用 `from: null`。
 */

import {randomBytes} from "node:crypto";

import {FEEDBACK_ADMIN_PATHS, FEEDBACK_API_PREFIX, FEEDBACK_PATHS} from "@notnotype/nb-site-feedback-contract";

import {cookieJar, login, SITE_ORIGIN, type CookieJar} from "./identity";
import {requestJson, SANDBOX_SITE_URL, SANDBOX_TELEMETRY_URL, type Env, type JsonResponse, type SiteProcess} from "./process";

const SITE_HOST = new URL(SANDBOX_SITE_URL).host;
/** 应用用的两个地址所在的主机名：与遥测的写入口同一个（protocol 术语）。 */
export const FEEDBACK_INGEST_HOST = new URL(SANDBOX_TELEMETRY_URL).host;

/** 一个不测限流的用例缺省用的来源地址。 */
export const DEFAULT_SOURCE = "198.51.100.10";

const BIG_LIMIT = "1000000";

/**
 * 起进程时盖在底座环境上的变量：信任回环上的代理；取问卷、交答卷、每小时新答卷三个额度，以及报告与反馈各自的请求额度与每小时额度
 * 都设到碰不到（反馈的每小时额度缺省只有 5，不设大会让用同一来源交到第 6 份的用例得 429）。
 * 专测限流的用例用 `feedbackEnv({...})` 盖掉其中的一项。
 */
export const FEEDBACK_SITE_ENV = {
    NB_SITE_TRUSTED_PROXIES: "127.0.0.1/32",
    NB_SITE_FEEDBACK_RATE_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_POST_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_SUBMIT_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_ISSUE_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_ISSUE_POST_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_MESSAGE_LIMIT: BIG_LIMIT,
    NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT: BIG_LIMIT,
} as const;

/** `FEEDBACK_SITE_ENV` 加上 `overrides`；值为 undefined 的键去掉（回到被测程序的缺省值）。 */
export function feedbackEnv(overrides: Env = {}): Env {
    return {...FEEDBACK_SITE_ENV, ...overrides};
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
/** 请求额度的时间窗（每 10 分钟，从整点起算）。 */
export const WINDOW_MS = 600_000;

/** 进程看到的当前时间：拨 1 毫秒，取它返回的 `now`。 */
export function serverNow(site: SiteProcess): Promise<number> {
    return site.advanceClock(1);
}

/** 把进程的时钟拨到下一个整窗口的开头（`windowMs` 取 `WINDOW_MS` 或 `HOUR_MS`），之后的请求落在一个新的窗口里；返回拨过之后的当前时间。 */
export async function toNextWindow(site: SiteProcess, windowMs: number): Promise<number> {
    const now = await serverNow(site);
    return site.advanceClock(windowMs - (now % windowMs));
}

/** `ms` 那一刻写成问卷的 `closesAt` 的样子：到秒的 UTC，不带小数秒。 */
export function utcSecond(ms: number): string {
    return new Date(ms).toISOString().replace(/\.\d{3}Z$/u, "Z");
}

/** `ms` 那一刻的 UTC 日期，`YYYY-MM-DD`（逐份答卷的服务端日）。 */
export function utcDate(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

/** 一个新的答卷编号：32 个字符，只含协议许可的字符；每次都不同。 */
export function newResponseId(): string {
    return randomBytes(24).toString("base64url");
}

export type Json = Record<string, unknown>;

/** 问卷的内容（没有 `id`）：管理接口创建与替换草稿的请求体。 */
export type SurveyContent = Json;

/**
 * 一份合格的问卷内容，四种题型各一道：`genre` 必答单选、`tools` 多选（至多 2 项）、`overall` 评分、`comment` 文字（至多 200 个字符）。
 * `now` 是进程此刻的时间（`advanceClock` 返回的），截止时刻定在它之后 30 天：发布要求晚于此刻、不晚于此刻之后 90 天。
 */
export function sampleSurvey(now: number, overrides: Json = {}): SurveyContent {
    return {
        title: "冬季使用调查",
        intro: "两分钟，匿名。\n谢谢。",
        closesAt: utcSecond(now + 30 * DAY_MS),
        audience: {},
        questions: [
            {
                id: "genre",
                kind: "single",
                prompt: "你主要写什么？",
                required: true,
                options: [
                    {id: "long", label: "长篇"},
                    {id: "short", label: "短篇"},
                    {id: "other", label: "其他"},
                ],
            },
            {
                id: "tools",
                kind: "multi",
                prompt: "用过哪些功能？",
                required: false,
                maxChoices: 2,
                options: [
                    {id: "agent", label: "Agent"},
                    {id: "story", label: "剧情图谱"},
                    {id: "canon", label: "世界设定"},
                ],
            },
            {id: "overall", kind: "rating", prompt: "整体感觉？", required: false, lowLabel: "差", highLabel: "好"},
            {id: "comment", kind: "text", prompt: "还有什么想说？", required: false, maxLength: 200},
        ],
        ...overrides,
    };
}

/** 对 `sampleSurvey` 的合格答案：四道题都答。 */
export function sampleAnswers(overrides: Json = {}): Json {
    return {genre: "long", tools: ["agent", "story"], overall: 4, comment: "很好用\n谢谢", ...overrides};
}

/** 附上的环境：五项都有。 */
export function sampleEnvironment(overrides: Json = {}): Json {
    return {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN", ...overrides};
}

/** 一份合格的答卷（不带环境）；每次编号不同。 */
export function sampleResponse(surveyId: string, overrides: Json = {}): Json {
    return {surveyId, responseId: newResponseId(), answers: sampleAnswers(), ...overrides};
}

/** 一份合格的报告；每次编号不同。 */
export function sampleReport(overrides: Json = {}): Json {
    return {reportId: newResponseId(), tool: "read_file", issue: "读取文件时返回的内容被截断了", profile: "novel-writer", environment: sampleEnvironment(), ...overrides};
}

/** 一批报告：`format` 是 1。`reports` 缺省是一份合格的报告；`overrides` 盖在外壳上（值为 undefined 的键去掉，用来造缺 `format` 的批）。 */
export function sampleIssueBatch(reports: readonly unknown[] = [sampleReport()], overrides: Json = {}): Json {
    const batch: Json = {format: 1, reports, ...overrides};
    for (const key of Object.keys(batch)) if (batch[key] === undefined) delete batch[key];
    return batch;
}

/** `count` 份各不相同的合格报告。 */
export function sampleReports(count: number, overrides: Json = {}): Json[] {
    return Array.from({length: count}, () => sampleReport(overrides));
}

/** 一份合格的反馈（不带联系方式与环境）；每次编号不同。值为 undefined 的键去掉。 */
export function sampleMessage(overrides: Json = {}): Json {
    const message: Json = {format: 1, messageId: newResponseId(), category: "problem", title: "导出按钮没反应", body: "点了导出之后没有任何提示。\n用的是长篇作品。", ...overrides};
    for (const key of Object.keys(message)) if (message[key] === undefined) delete message[key];
    return message;
}

/** 应用用的地址的一次请求。 */
export interface IngestInit {
    /** 来源地址，写进 `X-Forwarded-For`；缺省 `DEFAULT_SOURCE`；`null` 不带这个头（可信代理的请求取不到来源地址）。 */
    readonly from?: string | null;
    /** 盖在缺省头（`Host`、`Content-Type`）之上；值为 null 的去掉。 */
    readonly headers?: Readonly<Record<string, string | null>>;
}

function ingestHeaders(init: IngestInit, withBody: boolean): Headers {
    const headers = new Headers({Host: FEEDBACK_INGEST_HOST});
    if (withBody) headers.set("Content-Type", "application/json");
    if (init.from !== null) headers.set("X-Forwarded-For", init.from ?? DEFAULT_SOURCE);
    for (const [name, value] of Object.entries(init.headers ?? {})) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
    }
    return headers;
}

/** 请求体：对象按 JSON 发；字符串、字节与流原样发。字节拷进普通的 ArrayBuffer（同 `identity.ts`：前端冒烟的 DOM 类型不收 SharedArrayBuffer）。 */
function encodeBody(body: unknown): string | ReadableStream | Uint8Array<ArrayBuffer> {
    if (typeof body === "string" || body instanceof ReadableStream) return body;
    if (body instanceof Uint8Array) return new Uint8Array(body);
    return JSON.stringify(body);
}

/** 取问卷：`GET /feedback/v1/surveys`；`query` 原样接在路径后（协议说带了的忽略）。 */
export function fetchSurveys(url: string, init: IngestInit & {readonly query?: string} = {}): Promise<JsonResponse> {
    return requestJson(new URL(`${FEEDBACK_PATHS.surveys.slice(1)}${init.query ?? ""}`, url).href, {headers: ingestHeaders(init, false)});
}

/** 交答卷：`POST /feedback/v1/responses`；`body` 是对象时按 JSON 发，字符串与流原样发（测请求体本身不对的情况）。 */
export function submitResponse(url: string, body: unknown, init: IngestInit = {}): Promise<JsonResponse> {
    return requestJson(new URL(FEEDBACK_PATHS.responses.slice(1), url).href, {method: "POST", headers: ingestHeaders(init, true), body: encodeBody(body)});
}

/** 交报告：`POST /feedback/v1/issues`；`body` 的规则同 `submitResponse`。 */
export function submitIssues(url: string, body: unknown, init: IngestInit = {}): Promise<JsonResponse> {
    return requestJson(new URL(FEEDBACK_PATHS.issues.slice(1), url).href, {method: "POST", headers: ingestHeaders(init, true), body: encodeBody(body)});
}

/** 交反馈：`POST /feedback/v1/messages`；`body` 的规则同 `submitResponse`。 */
export function submitMessage(url: string, body: unknown, init: IngestInit = {}): Promise<JsonResponse> {
    return requestJson(new URL(FEEDBACK_PATHS.messages.slice(1), url).href, {method: "POST", headers: ingestHeaders(init, true), body: encodeBody(body)});
}

/** 管理接口的路径，相对 `FEEDBACK_API_PREFIX`；`:id`、`:responseId`、`:reportId`、`:messageId` 按 `params` 填。 */
export type AdminPathKey = keyof typeof FEEDBACK_ADMIN_PATHS;

export function adminPath(key: AdminPathKey, params: {readonly id?: string; readonly responseId?: string; readonly reportId?: string; readonly messageId?: string} = {}): string {
    return FEEDBACK_ADMIN_PATHS[key]
        .replace(":id", params.id ?? "")
        .replace(":responseId", params.responseId ?? "")
        .replace(":reportId", params.reportId ?? "")
        .replace(":messageId", params.messageId ?? "");
}

export interface AdminRequestInit {
    readonly method?: string;
    /** 请求体：对象按 JSON 发；字符串、字节与流原样发。缺省不带请求体。 */
    readonly body?: unknown;
    /** 盖在缺省头（`Host`、`Origin`、`X-Forwarded-For`、`Content-Type`）之上；值为 null 的去掉。 */
    readonly headers?: Readonly<Record<string, string | null>>;
    readonly from: string;
    /** 给了时回送它的 Cookie；不给就是匿名请求。 */
    readonly jar?: CookieJar;
    /** 接在路径后的查询串，含开头的 `?`。 */
    readonly query?: string;
}

/** 请求一个管理接口（`path` 来自 `adminPath`）并按 JSON 读响应。 */
export function feedbackAdminRequest(url: string, path: string, init: AdminRequestInit): Promise<JsonResponse> {
    const headers = new Headers({Host: SITE_HOST, Origin: SITE_ORIGIN, "X-Forwarded-For": init.from});
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    const cookie = init.jar?.header();
    if (cookie !== undefined) headers.set("Cookie", cookie);
    for (const [name, value] of Object.entries(init.headers ?? {})) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
    }
    const target = new URL(`${FEEDBACK_API_PREFIX.slice(1)}${path}${init.query ?? ""}`, url).href;
    return requestJson(target, {method: init.method ?? "GET", headers, ...(init.body === undefined ? {} : {body: encodeBody(init.body)})});
}

function describeBody(response: JsonResponse): string {
    return JSON.stringify(response.body);
}

/** 管理员（或别的账号）的一个会话上的常用操作；不符合预期的状态码都抛错，错误里带响应体。 */
export interface FeedbackAdmin {
    readonly url: string;
    readonly jar: CookieJar;
    readonly from: string;
    /** 任意一个管理接口；`jar` 缺省是这个会话的 Cookie 罐，传 null 发匿名请求。 */
    request(method: string, path: string, init?: {readonly body?: unknown; readonly query?: string; readonly headers?: Readonly<Record<string, string | null>>; readonly jar?: CookieJar | null}): Promise<JsonResponse>;
    /** 新建草稿，返回问卷编号。 */
    create(content?: SurveyContent): Promise<string>;
    /** 读一份问卷的详情（`GET surveys/:id`）。 */
    detail(id: string): Promise<JsonResponse>;
    /** 读到当前的 `revision` 再发布。 */
    publish(id: string): Promise<void>;
    /** 新建草稿并发布，返回问卷编号。 */
    createPublished(content: SurveyContent): Promise<string>;
    patch(id: string, body: Json): Promise<void>;
    close(id: string): Promise<void>;
    remove(id: string): Promise<void>;
    results(id: string): Promise<JsonResponse>;
    responses(id: string, query?: string): Promise<JsonResponse>;
    removeResponse(id: string, responseId: string): Promise<void>;
    /** 报告与反馈的管理接口：列表、汇总与用量只读，回原始的响应；删除类的成功是 200，别的状态抛错。`query` 含开头的 `?`。 */
    reports(query?: string): Promise<JsonResponse>;
    reportSummary(query?: string): Promise<JsonResponse>;
    reportExport(query?: string): Promise<JsonResponse>;
    usage(): Promise<JsonResponse>;
    messages(query?: string): Promise<JsonResponse>;
    removeReport(reportId: string): Promise<void>;
    removeMessage(messageId: string): Promise<void>;
    /** 删掉全部问卷（用例收口用）。 */
    removeAll(): Promise<void>;
}

/** 一个会话上的管理操作；`jar` 里要已经是登录过的会话。 */
export function feedbackAdmin(url: string, jar: CookieJar, from: string): FeedbackAdmin {
    const request: FeedbackAdmin["request"] = (method, path, init = {}) => {
        const sender = init.jar === null ? undefined : (init.jar ?? jar);
        return feedbackAdminRequest(url, path, {method, from, ...(sender === undefined ? {} : {jar: sender}), ...(init.body === undefined ? {} : {body: init.body}), ...(init.query === undefined ? {} : {query: init.query}), ...(init.headers === undefined ? {} : {headers: init.headers})});
    };
    const expectOk = (response: JsonResponse, what: string): JsonResponse => {
        if (response.status !== 200) throw new Error(`${what} answered ${String(response.status)}: ${describeBody(response)}`);
        return response;
    };
    const detail = (id: string) => request("GET", adminPath("survey", {id}));
    const self: FeedbackAdmin = {
        url,
        jar,
        from,
        request,
        create: async (content = {}) => {
            const response = expectOk(await request("POST", adminPath("surveys"), {body: content}), "POST surveys");
            const id = (response.body as {readonly id?: unknown}).id;
            if (typeof id !== "string") throw new Error(`POST surveys gave no id: ${describeBody(response)}`);
            return id;
        },
        detail,
        publish: async (id) => {
            const read = expectOk(await detail(id), `GET surveys/${id}`);
            const revision = (read.body as {readonly revision?: unknown}).revision;
            expectOk(await request("POST", adminPath("publish", {id}), {body: {revision}}), `POST surveys/${id}/publish`);
        },
        createPublished: async (content) => {
            const id = await self.create(content);
            await self.publish(id);
            return id;
        },
        patch: async (id, body) => {
            expectOk(await request("PATCH", adminPath("survey", {id}), {body}), `PATCH surveys/${id}`);
        },
        close: async (id) => {
            expectOk(await request("POST", adminPath("close", {id})), `POST surveys/${id}/close`);
        },
        remove: async (id) => {
            expectOk(await request("DELETE", adminPath("survey", {id})), `DELETE surveys/${id}`);
        },
        results: (id) => request("GET", adminPath("results", {id})),
        responses: (id, query = "") => request("GET", adminPath("responses", {id}), {query}),
        removeResponse: async (id, responseId) => {
            expectOk(await request("DELETE", adminPath("response", {id, responseId})), `DELETE surveys/${id}/responses/${responseId}`);
        },
        reports: (query = "") => request("GET", adminPath("reports"), {query}),
        reportSummary: (query = "") => request("GET", adminPath("reportsSummary"), {query}),
        reportExport: (query = "") => request("GET", adminPath("reportsExport"), {query}),
        usage: () => request("GET", adminPath("usage")),
        messages: (query = "") => request("GET", adminPath("messages"), {query}),
        removeReport: async (reportId) => {
            expectOk(await request("DELETE", adminPath("report", {reportId})), `DELETE reports/${reportId}`);
        },
        removeMessage: async (messageId) => {
            expectOk(await request("DELETE", adminPath("message", {messageId})), `DELETE messages/${messageId}`);
        },
        removeAll: async () => {
            const list = expectOk(await request("GET", adminPath("surveys"), {query: "?pageSize=100"}), "GET surveys");
            for (const item of (list.body as {readonly items: readonly {readonly id: string}[]}).items) await self.remove(item.id);
        },
    };
    return self;
}

/** 登录（合同里造登录态只有这条路）并返回这个会话上的管理操作；登录没成功时抛错。反馈的管理接口不另查条款同意，登录即可。 */
export async function signInFeedbackAdmin(url: string, identifier: string, password: string, from: string): Promise<FeedbackAdmin> {
    const jar = cookieJar();
    const response = await login(url, identifier, password, {from, jar});
    if (response.status !== 200) throw new Error(`${identifier} could not sign in: ${String(response.status)} ${describeBody(response)}`);
    return feedbackAdmin(url, jar, from);
}
