/**
 * 管理接口里问身份的两句（docs/specs/site/feedback.md 输出 1）：账号模块不可用时回 `unavailable`、不当作匿名放行；
 * 改状态的操作在写入之前再问一次身份。经 HTTP 的黑盒用例在 `nb-site-contract-tests/src/feedback-admin.test.ts`，
 * 那里没法让账号库不可读、也没法在两次问身份之间插入动作，所以这两句在这里测。
 *
 * 模块用真实的 `createFeedbackModule`、真的 SQLite 文件。问身份的实现是测试给的：入口交给模块的 `whoami` 是
 * `(request) => Promise<Response>`（`ModuleContext.whoami`，回账号模块原样的回答，或 503 `unavailable`），
 * 这里按“第几次被问”给出预设的回答，类型与它相同；预设之外的次数沿用最后一条。
 */

import type {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {FEEDBACK_ADMIN_PATHS} from "@notnotype/nb-site-feedback-contract";

import {createFeedbackModule, DEFAULT_FEEDBACK_CONFIG, type FeedbackLog, type FeedbackModule} from "./index";
import {createInboxStore, type InboxStore} from "./inbox";
import {createFeedbackStore, type FeedbackStore} from "./store";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {answerBody, content, NOW} from "./testing/samples";

const SITE_ORIGIN = "https://site.example";

type WhoamiAnswer = () => Response;

const admin: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u1", username: "root", role: "admin"}});
const ordinaryUser: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u2", username: "writer", role: "user"}});
const anonymous: WhoamiAnswer = () => Response.json({state: "anonymous"});
/** 账号模块读不了账号库、或入口的转接没接上（`nb-site-server/src/whoami.ts`）时的回答。 */
const accountsDown: WhoamiAnswer = () => Response.json({error: {code: "unavailable"}}, {status: 503});

/** 账号模块这一侧的各种“读不懂”：状态码是 200，但内容不是 `site.accounts` 输出 7 写的两种形状。 */
const UNREADABLE: readonly [string, WhoamiAnswer][] = [
    ["200 但不是 JSON", () => new Response("<html>bad gateway</html>", {status: 200, headers: {"content-type": "text/html"}})],
    ["200 但是 JSON 的 null", () => Response.json(null)],
    ["200 但没有 state", () => Response.json({})],
    ["200 但 state 不认识", () => Response.json({state: "weird"})],
    ["authenticated 却没有 user", () => Response.json({state: "authenticated"})],
    ["500", () => new Response("boom", {status: 500})],
];

let root: TestDbRoot;
let db: Database;
let store: FeedbackStore;
/** 与模块同一个库上的收件读写：只用来给“改状态的路由”备好可写的报告与反馈。 */
let inbox: InboxStore;
let module: FeedbackModule;
/** 每次被问身份记一笔（按顺序）；`plan` 是第几次问给什么。 */
let asked: number;
let plan: readonly WhoamiAnswer[];

const log: FeedbackLog = {info: () => undefined, warn: () => undefined, error: () => undefined};

beforeEach(async () => {
    root = await createTestDbRoot("admin");
    db = root.open();
    store = createFeedbackStore(db);
    inbox = createInboxStore(db, {issues: {maxRows: 1_000_000, maxBytes: 1_000_000_000}, messages: {maxRows: 1_000_000, maxBytes: 1_000_000_000}});
    asked = 0;
    plan = [admin];
    module = createFeedbackModule({
        db,
        config: {...DEFAULT_FEEDBACK_CONFIG, retentionDays: 180, surveysLimit: 1000, postLimit: 1000, submitLimit: 1000, defaultMaxResponses: 5000},
        log,
        siteUrl: SITE_ORIGIN,
        clock: {now: () => NOW},
        jobs: {register: () => undefined},
        clientAddress: () => "198.51.100.1",
        whoami: async () => {
            const answer = plan[Math.min(asked, plan.length - 1)]!;
            asked += 1;
            return answer();
        },
    });
});

afterEach(async () => {
    await module.close();
    await root.cleanup();
});

function surveyCount(): number {
    return db.query<{found: number}, []>("SELECT count(*) AS found FROM feedback_survey").get()!.found;
}

function call(method: string, path: string, body?: unknown): Promise<Response> {
    const headers = new Headers({Origin: SITE_ORIGIN});
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return Promise.resolve(module.site.request(path, {method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)})}));
}

async function errorCode(response: Response): Promise<string> {
    return ((await response.json()) as {error: {code: string}}).error.code;
}

describe("账号模块不可用时管理接口回 unavailable（输出 1）", () => {
    const cases: readonly [string, WhoamiAnswer][] = [["503 unavailable", accountsDown], ...UNREADABLE];

    for (const [name, answer] of cases) {
        it(`问身份的回答是${name}：读与写都回 503 unavailable，不放行`, async () => {
            plan = [answer];
            const read = await call("GET", FEEDBACK_ADMIN_PATHS.surveys);
            expect({status: read.status, code: await errorCode(read)}).toEqual({status: 503, code: "unavailable"});
            // 写：请求体合格，若被当作匿名或管理员放行就会建出一份草稿。
            const write = await call("POST", FEEDBACK_ADMIN_PATHS.surveys, content());
            expect({status: write.status, code: await errorCode(write)}).toEqual({status: 503, code: "unavailable"});
            expect(write.headers.get("cache-control")).toBe("no-store");
            expect(surveyCount()).toBe(0);
        });
    }

    it("匿名与普通用户照常分别回 unauthenticated 与 forbidden，不与 unavailable 混", async () => {
        plan = [anonymous];
        expect(await errorCode(await call("GET", FEEDBACK_ADMIN_PATHS.surveys))).toBe("unauthenticated");
        plan = [ordinaryUser];
        expect(await errorCode(await call("GET", FEEDBACK_ADMIN_PATHS.surveys))).toBe("forbidden");
    });
});

describe("改状态的操作在写入之前再问一次身份（输出 1）", () => {
    const REPORT_ID = "r00000000000000000seed";
    const BULK_REPORT_ID = "r0000000000000bulkseed";
    const MESSAGE_ID = "m00000000000000000seed";
    const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const;

    /** 发布并记入一份答卷的问卷，再记入报告与反馈，供每条写路由有东西可写。 */
    function seed(): {id: string; responseId: string} {
        const id = store.create(content(), 5000, NOW);
        store.publish(id, 1, NOW);
        const body = answerBody(id);
        const outcome = store.record({surveyId: id, responseId: body.responseId}, body, NOW, () => ({ok: true as const, commit: () => undefined}));
        expect(outcome.kind).toBe("accepted");
        // 一份给单删、一份给按筛选批量删（工具名不同，互不牵连）；反馈一份给改已读，删除时用同一份。
        const unlimited = () => ({ok: true as const, commit: () => undefined});
        const issues = inbox.recordIssues(
            [
                {reportId: REPORT_ID, tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT},
                {reportId: BULK_REPORT_ID, tool: "bulk_tool", issue: "批量删除用", profile: "nbook.main", environment: ENVIRONMENT},
            ],
            NOW,
            unlimited,
        );
        expect(issues.kind).toBe("results");
        expect(inbox.recordMessage({format: 1, messageId: MESSAGE_ID, category: "problem", title: "标题", body: "正文"}, NOW, unlimited).kind).toBe("accepted");
        return {id, responseId: body.responseId};
    }

    /** 十一个改状态的路由：请求，与“库里没被动过”的快照。 */
    function writes(id: string, responseId: string): readonly {name: string; send: () => Promise<Response>}[] {
        const path = (key: keyof typeof FEEDBACK_ADMIN_PATHS): string => FEEDBACK_ADMIN_PATHS[key].replace(":id", id).replace(":responseId", responseId);
        // 每条都是合格的请求：若第二次问身份没拦住，就会改动上面的问卷、答卷、报告或反馈。
        const draft = store.create(content(), 5000, NOW);
        // 发布与整份替换各用一份草稿：前者成功之后后者的版本号就对不上了。
        const toPublish = store.create(content(), 5000, NOW);
        return [
            {name: "新建草稿", send: () => call("POST", path("surveys"), content())},
            {name: "整份替换草稿", send: () => call("PUT", FEEDBACK_ADMIN_PATHS.survey.replace(":id", draft), {...content({title: "改过"}), revision: 1})},
            {name: "发布", send: () => call("POST", path("publish").replace(id, toPublish), {revision: 1})},
            {name: "改截止与上限", send: () => call("PATCH", path("survey"), {maxResponses: 4000})},
            {name: "关闭", send: () => call("POST", path("close"))},
            {name: "按筛选批量删除报告", send: () => call("POST", FEEDBACK_ADMIN_PATHS.reportsDelete, {tool: "bulk_tool"})},
            {name: "删除一份报告", send: () => call("DELETE", FEEDBACK_ADMIN_PATHS.report.replace(":reportId", REPORT_ID))},
            {name: "改反馈已读", send: () => call("PATCH", FEEDBACK_ADMIN_PATHS.message.replace(":messageId", MESSAGE_ID), {read: true})},
            {name: "删除一份反馈", send: () => call("DELETE", FEEDBACK_ADMIN_PATHS.message.replace(":messageId", MESSAGE_ID))},
            {name: "删除答卷", send: () => call("DELETE", path("response"))},
            {name: "删除问卷", send: () => call("DELETE", path("survey"))},
        ];
    }

    function snapshot(): unknown {
        return {
            surveys: db.query("SELECT id, state, revision, max_responses, response_count, content FROM feedback_survey ORDER BY id").all(),
            responses: db.query("SELECT survey_id, response_id FROM feedback_response ORDER BY response_id").all(),
            // 报告与反馈连同用量计数：删除不成功时三处都不该动。
            reports: db.query("SELECT report_id, day, tool, issue, profile, app_version, environment_json, bytes FROM feedback_issue ORDER BY report_id").all(),
            messages: db.query("SELECT message_id, day, category, title, body, contact, environment_json, read, bytes FROM feedback_message ORDER BY message_id").all(),
            usage: db.query("SELECT kind, rows, bytes FROM feedback_usage ORDER BY kind").all(),
        };
    }

    for (const [becomes, answer, code, status] of [
        ["普通用户", ordinaryUser, "forbidden", 403],
        ["匿名", anonymous, "unauthenticated", 401],
        ["账号模块不可用", accountsDown, "unavailable", 503],
    ] as const) {
        it(`第一次问是管理员、写入前再问时是${becomes}：十一个改状态的路由都不写`, async () => {
            const {id, responseId} = seed();
            const routes = writes(id, responseId);
            for (const route of routes) {
                const before = snapshot();
                asked = 0;
                plan = [admin, answer];
                const response = await route.send();
                expect({route: route.name, status: response.status, code: await errorCode(response)}).toEqual({route: route.name, status, code});
                // 确实问了两次：第一次过了门、第二次在写入之前。
                expect({route: route.name, asked}).toEqual({route: route.name, asked: 2});
                expect({route: route.name, same: snapshot()}).toEqual({route: route.name, same: before});
            }
        });
    }

    it("两次问都是管理员时照常写入（对照：上面的不写不是因为请求本身不合格）", async () => {
        const {id, responseId} = seed();
        for (const route of writes(id, responseId)) {
            asked = 0;
            plan = [admin];
            const response = await route.send();
            expect({route: route.name, status: response.status}).toEqual({route: route.name, status: 200});
            expect({route: route.name, asked}).toEqual({route: route.name, asked: 2});
        }
        // 最后两个是删答卷与删问卷：问卷已没有。
        expect(inbox.usage()).toMatchObject({issues: {rows: 0}, messages: {rows: 0}});
        expect(store.get(id)).toBeNull();
    });

    it("读请求只问一次身份", async () => {
        plan = [admin];
        const response = await call("GET", FEEDBACK_ADMIN_PATHS.surveys);
        expect({status: response.status, asked}).toEqual({status: 200, asked: 1});
    });
});

describe("按筛选导出报告（GET /admin/reports/export）", () => {
    const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const;

    it("管理员按筛选导出报告：只问一次身份、带 Cache-Control: no-store、返回完整原文与环境", async () => {
        const unlimited = () => ({ok: true as const, commit: () => undefined});
        inbox.recordIssues(
            [
                {reportId: "r000000000000000000001", tool: "canon_read", issue: "第一行\n第二行 `code`", profile: "nbook.main", environment: ENVIRONMENT},
                {reportId: "r000000000000000000002", tool: "plot_write", issue: "其它工具", profile: "nbook.main", environment: {...ENVIRONMENT, appVersion: "0.18.0"}},
            ],
            NOW,
            unlimited,
        );

        plan = [admin];
        const response = await call("GET", `${FEEDBACK_ADMIN_PATHS.reportsExport}?tool=canon_read&appVersion=0.19.0`);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(asked).toBe(1);
        expect(await response.json()).toEqual({
            items: [
                {
                    reportId: "r000000000000000000001",
                    day: "2026-12-01",
                    format: 1,
                    tool: "canon_read",
                    category: null,
                    issue: "第一行\n第二行 `code`",
                    errorCode: null,
                    expected: null,
                    steps: null,
                    recentErrors: null,
                    profile: "nbook.main",
                    environment: ENVIRONMENT,
                },
            ],
            total: 1,
            truncated: false,
            limit: 5000,
        });
    });

    it("导出支持按 category 筛选并返回 format: 2 全部诊断字段", async () => {
        const unlimited = () => ({ok: true as const, commit: () => undefined});
        inbox.recordIssues(
            [
                {
                    reportId: "r200000000000000000001",
                    tool: "canon.chapters",
                    category: "canon",
                    issue: "世界设定列表为空",
                    errorCode: "ENOENT",
                    expected: "列出全部条目",
                    steps: "1. 打开作品\n2. 调用工具",
                    recentErrors: [{tool: "read", code: "ENOENT", ageSec: 15}],
                    profile: "nbook.main",
                    environment: ENVIRONMENT,
                },
                {
                    reportId: "r200000000000000000002",
                    tool: "plot.outline",
                    category: "plot",
                    issue: "大纲保存超时",
                    profile: "nbook.main",
                    environment: ENVIRONMENT,
                },
            ],
            NOW,
            unlimited,
            2,
        );

        plan = [admin];
        const response = await call("GET", `${FEEDBACK_ADMIN_PATHS.reportsExport}?category=canon`);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual({
            items: [
                {
                    reportId: "r200000000000000000001",
                    day: "2026-12-01",
                    format: 2,
                    tool: "canon.chapters",
                    category: "canon",
                    issue: "世界设定列表为空",
                    errorCode: "ENOENT",
                    expected: "列出全部条目",
                    steps: "1. 打开作品\n2. 调用工具",
                    recentErrors: [{tool: "read", code: "ENOENT", ageSec: 15}],
                    profile: "nbook.main",
                    environment: ENVIRONMENT,
                },
            ],
            total: 1,
            truncated: false,
            limit: 5000,
        });

        plan = [admin];
        const badCategory = await call("GET", `${FEEDBACK_ADMIN_PATHS.reportsExport}?category=not-valid`);
        expect(badCategory.status).toBe(400);
        expect(await badCategory.json()).toEqual({error: {code: "validation_failed", fields: ["category"]}});
    });

    it("非管理员、匿名、账号不可用均被拒绝，且带 Cache-Control: no-store", async () => {
        for (const [answer, status, code] of [
            [anonymous, 401, "unauthenticated"],
            [ordinaryUser, 403, "forbidden"],
            [accountsDown, 503, "unavailable"],
        ] as const) {
            asked = 0;
            plan = [answer];
            const response = await call("GET", FEEDBACK_ADMIN_PATHS.reportsExport);
            expect({status: response.status, code: await errorCode(response), cache: response.headers.get("cache-control")}).toEqual({status, code, cache: "no-store"});
        }
    });

    it("非法参数或多余查询键回 400 validation_failed 并列出字段", async () => {
        plan = [admin];
        const badDate = await call("GET", `${FEEDBACK_ADMIN_PATHS.reportsExport}?from=not-a-day`);
        expect(badDate.status).toBe(400);
        expect(await badDate.json()).toEqual({error: {code: "validation_failed", fields: ["from"]}});

        const extraKey = await call("GET", `${FEEDBACK_ADMIN_PATHS.reportsExport}?page=1`);
        expect(extraKey.status).toBe(400);
        expect(await extraKey.json()).toEqual({error: {code: "validation_failed", fields: ["page"]}});
    });
});
