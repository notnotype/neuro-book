/**
 * 问卷测试用的收件端：官方站反馈模块的真实实现（`createFeedbackModule`）。应用用的两个地址（`ingest` 子应用，挂在
 * `FEEDBACK_INGEST_PREFIX` 下）经 `Bun.serve` 监听本机的随机端口；管理接口（`site` 子应用）不监听，场地以管理员的身份直接调它来
 * 建、发布、关闭问卷。库是 `dir` 下的真实 SQLite 文件，按模块包公开的 `feedbackMigrations` 建表。限流放宽到测试碰不到；模块的时钟
 * 用测试给的（与应用共用一只手动时钟，服务端时间随它走）。
 *
 * 故障点放在 HTTP 边界上（docs/testing/README.md 的“断线、丢回复这类时序”），写法同遥测的 `testing/ingest.ts`：
 * - `script(...)`：之后的几个请求不交给模块，按给的状态码、头与回应体直接回应；请求照样记下。
 * - `scriptAt(path, ...)`：同上，但只给这个路径的请求：应用在同一个收件端上还有取清单这类别的请求，时钟前进时它们可能抢先把脚本用掉。
 * - `loseNextResponse()`：下一个请求照常交给模块处理（记进库），然后关掉连接、不回应，再在同一个端口上重新监听。发送方看到的是
 *   连接被重置，结果未知。
 * - `stop()` 与 `listen()`：停掉监听（之后连不上），再在同一个端口上起来。
 * - `holdNext()`：下一个请求记下之后先不回应，等调用方交来回应再回（不交给模块）。
 *
 * 只由测试使用，不含断言。
 */

import {Database} from "bun:sqlite";
import {join} from "node:path";

import {createFeedbackModule, DEFAULT_FEEDBACK_CONFIG, FEEDBACK_INGEST_PREFIX, feedbackMigrations} from "@notnotype/nb-site-feedback";
import type {FeedbackConfig} from "@notnotype/nb-site-feedback";
import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";
import {Hono} from "hono";

/** 收到的一个请求：方法、路径、原样的请求体文字与收到时的时刻（按交进来的时钟）。 */
export interface ReceivedRequest {
    readonly method: string;
    readonly path: string;
    readonly body: string;
    readonly at: number;
}

/** 一个脚本化的回应：状态码、头与回应体。 */
export interface ScriptedResponse {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
}

/** 一个被挂住的请求（`holdNext`）。 */
export interface HeldRequest {
    /** 请求已经到达、正挂着。 */
    arrived(): boolean;
    release(response: ScriptedResponse): void;
}

export interface TestFeedbackIngest {
    /** `http://127.0.0.1:<端口>`：交给问卷插件的收件地址。 */
    readonly origin: string;
    /** 至今收到的请求，按到达先后（含脚本化回应与丢掉回应的）。 */
    readonly requests: ReadonlyArray<ReceivedRequest>;
    /** 以管理员的身份建一份草稿并发布，交回问卷 id。 */
    publish(content: SurveyContent): Promise<string>;
    /** 以管理员的身份关闭一份问卷。 */
    close(surveyId: string): Promise<void>;
    /** 模块库里这份问卷记下的答卷编号，按编号排。 */
    storedResponseIds(surveyId: string): string[];
    /** 模块库里记下的报告：编号、工具、简述、Profile、环境（JSON 原文），按编号排。 */
    storedIssues(): Array<{reportId: string; tool: string; issue: string; profile: string; environment: string}>;
    /** 模块库里记下的反馈：编号、类别、标题、正文、联系方式（没留为 null）、环境（没附为 null），按编号排。 */
    storedMessages(): Array<{messageId: string; category: string; title: string; body: string; contact: string | null; environment: string | null}>;
    script(...responses: ScriptedResponse[]): void;
    /** 只给 `path` 的请求按脚本回应（按先后用掉）；别的路径的请求照常交给模块。 */
    scriptAt(path: string, ...responses: ScriptedResponse[]): void;
    loseNextResponse(): void;
    /** 挂住下一个请求；交回的 `release` 用给的回应回它（在请求到达之前调也行，到达时立刻回）。 */
    holdNext(): HeldRequest;
    /** 停止监听；之后的请求连不上，直到 `listen()`。 */
    stop(): Promise<void>;
    listen(): void;
    /** 停止监听、关模块、关库。 */
    shutdown(): Promise<void>;
}

/** 管理接口核对来源头用的站点地址；不监听，只是来源头的取值。 */
const SITE_URL = "http://site.test";

/** 打开（不存在就新建并迁移）`<dir>/feedback.db`，连接参数照官方站的入口（`nb-site-server/src/db/open.ts`）。 */
function openDb(dir: string): Database {
    const db = new Database(join(dir, "feedback.db"), {create: true, strict: true});
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 250");
    // 迁移照入口的运行器：每条一个 `BEGIN IMMEDIATE` 事务。
    for (const migration of feedbackMigrations) db.transaction(() => db.exec(migration.sql)).immediate();
    return db;
}

/** 收件端的配置覆盖：限流与表上限，用来在真实的模块上造出额度用完、被限流、收件端已满。 */
export interface TestIngestOptions {
    readonly config?: Partial<FeedbackConfig>;
}

export function startTestFeedbackIngest(dir: string, clock: {now(): number}, options: TestIngestOptions = {}): TestFeedbackIngest {
    const db = openDb(dir);
    const silent = (): void => undefined;
    const module = createFeedbackModule({
        db,
        config: {...DEFAULT_FEEDBACK_CONFIG, retentionDays: 30, surveysLimit: 100_000, postLimit: 100_000, submitLimit: 100_000, defaultMaxResponses: 1000, issueLimit: 100_000, issuePostLimit: 100_000, messageLimit: 100_000, messagePostLimit: 100_000, ...options.config},
        log: {info: silent, warn: silent, error: silent},
        siteUrl: SITE_URL,
        clock,
        // 定时任务（清理）不调度：这里只测应用用的两个地址。
        jobs: {register: () => undefined},
        clientAddress: () => "127.0.0.1",
        // 管理接口只由场地调，身份总是管理员（问身份的回答形状见 site.accounts 输出 7）。
        whoami: () => Promise.resolve(Response.json({state: "authenticated", user: {role: "admin"}})),
    });
    const app = new Hono();
    app.route(FEEDBACK_INGEST_PREFIX, module.ingest);

    const admin = async (method: string, path: string, body?: unknown): Promise<unknown> => {
        const response = await module.site.request(path, {
            method,
            headers: {"origin": SITE_URL, ...(body === undefined ? {} : {"content-type": "application/json"})},
            ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        });
        const text = await response.text();
        if (response.status !== 200) throw new Error(`admin ${method} ${path} answered ${String(response.status)}: ${text}`);
        return JSON.parse(text);
    };

    const requests: ReceivedRequest[] = [];
    const scripted: Array<ScriptedResponse & {readonly path?: string}> = [];
    let lose = false;
    /** `holdNext()` 排下、还没被请求认领的那一个。 */
    let hold: {readonly response: Promise<ScriptedResponse>; arrived: boolean} | null = null;
    let server: ReturnType<typeof Bun.serve> | null = null;
    let port = 0;

    const handle = async (request: Request): Promise<Response> => {
        const body = await request.text();
        const path = new URL(request.url).pathname;
        requests.push({method: request.method, path, body, at: clock.now()});
        const held = hold;
        if (held !== null) {
            hold = null;
            held.arrived = true;
            const response = await held.response;
            return new Response(response.body ?? null, {status: response.status, headers: response.headers});
        }
        const at = scripted.findIndex((entry) => entry.path === undefined || entry.path === path);
        const next = at < 0 ? undefined : scripted.splice(at, 1)[0];
        if (next !== undefined) return new Response(next.body ?? null, {status: next.status, headers: next.headers});
        const response = await app.request(path, {method: request.method, headers: request.headers, ...(request.method === "GET" ? {} : {body})});
        if (lose) {
            lose = false;
            // 模块已经记下了这一份；关掉连接（发送方读到连接被重置），再在同一个端口上起来，之后的请求照常到达。
            const current = server;
            server = null;
            void current?.stop(true).then(() => listen());
        }
        return response;
    };

    const listen = (): void => {
        if (server !== null) return;
        server = Bun.serve({port, hostname: "127.0.0.1", fetch: handle});
        port = server.port ?? 0;
    };
    listen();

    return {
        origin: `http://127.0.0.1:${String(port)}`,
        requests,
        publish: async (content) => {
            const {id} = await admin("POST", "/admin/surveys", content) as {id: string};
            const {revision} = await admin("GET", `/admin/surveys/${id}`) as {revision: number};
            await admin("POST", `/admin/surveys/${id}/publish`, {revision});
            return id;
        },
        close: async (surveyId) => {
            await admin("POST", `/admin/surveys/${surveyId}/close`);
        },
        storedResponseIds: (surveyId) => db.query<{response_id: string}, [string]>("SELECT response_id FROM feedback_response WHERE survey_id = ? ORDER BY response_id").all(surveyId).map((row) => row.response_id),
        storedIssues: () => db.query<{report_id: string; tool: string; issue: string; profile: string; environment_json: string}, []>("SELECT report_id, tool, issue, profile, environment_json FROM feedback_issue ORDER BY report_id").all().map((row) => ({reportId: row.report_id, tool: row.tool, issue: row.issue, profile: row.profile, environment: row.environment_json})),
        storedMessages: () => db.query<{message_id: string; category: string; title: string; body: string; contact: string | null; environment_json: string | null}, []>("SELECT message_id, category, title, body, contact, environment_json FROM feedback_message ORDER BY message_id").all().map((row) => ({messageId: row.message_id, category: row.category, title: row.title, body: row.body, contact: row.contact, environment: row.environment_json})),
        script: (...responses) => void scripted.push(...responses),
        scriptAt: (path, ...responses) => void scripted.push(...responses.map((response) => ({...response, path}))),
        loseNextResponse: () => {
            lose = true;
        },
        holdNext: () => {
            const {promise, resolve} = Promise.withResolvers<ScriptedResponse>();
            const held = {response: promise, arrived: false};
            hold = held;
            return {arrived: () => held.arrived, release: resolve};
        },
        stop: async () => {
            const current = server;
            server = null;
            await current?.stop(true);
        },
        listen,
        shutdown: async () => {
            const current = server;
            server = null;
            await current?.stop(true);
            await module.close();
            db.close();
        },
    };
}
