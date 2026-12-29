/**
 * 报告与反馈的两个收件地址与管理接口（docs/specs/feedback/protocol.md 输出 13 到 23；docs/specs/site/feedback.md 输出 19 到 25）。
 * 真实的 `createFeedbackModule`、真的 SQLite 文件。逐字段的边界在合同包的 `message-rules.test.ts`，存储层的事务与上限在
 * `inbox.test.ts`，这里管 HTTP 上的回应形状、校验先后与管理接口的参数；更全的黑盒用例在 `nb-site-contract-tests`。
 */

import type {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {FEEDBACK_ADMIN_PATHS, FEEDBACK_API_PREFIX, FEEDBACK_INGEST_PREFIX, FEEDBACK_PATHS} from "@notnotype/nb-site-feedback-contract";

import {prepareFeedbackBackupCopy} from "./backup";
import {createFeedbackModule, DEFAULT_FEEDBACK_CONFIG, type FeedbackConfig, type FeedbackLog, type FeedbackModule} from "./index";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {DAY, NOW} from "./testing/samples";

const SITE_ORIGIN = "https://site.example";
const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"} as const;
const log: FeedbackLog = {info: () => undefined, warn: () => undefined, error: () => undefined};

let root: TestDbRoot;
let db: Database;
let module: FeedbackModule;
let now: number;
let counter = 0;

const newId = (prefix: string): string => `${prefix}${String(++counter).padStart(21, "0")}`;
const report = (overrides: Record<string, unknown> = {}) => ({reportId: newId("r"), tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT, ...overrides});
const message = (overrides: Record<string, unknown> = {}) => ({format: 1, messageId: newId("m"), category: "problem", title: "标题", body: "正文", ...overrides});

function start(config: Partial<FeedbackConfig> = {}): void {
    module = createFeedbackModule({
        db,
        config: {...DEFAULT_FEEDBACK_CONFIG, ...config},
        log,
        siteUrl: SITE_ORIGIN,
        clock: {now: () => now},
        jobs: {register: () => undefined},
        clientAddress: () => "198.51.100.1",
        whoami: async () => Response.json({state: "authenticated", user: {id: "u1", username: "root", role: "admin"}}),
    });
}

beforeEach(async () => {
    root = await createTestDbRoot("inbox-http");
    db = root.open();
    now = NOW;
    start();
});

afterEach(async () => {
    await module.close();
    await root.cleanup();
});

function post(path: string, body: unknown, headers: Record<string, string> = {"Content-Type": "application/json"}): Promise<Response> {
    return Promise.resolve(module.ingest.request(path.slice(FEEDBACK_INGEST_PREFIX.length), {method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body)}));
}

const postIssues = (body: unknown, headers?: Record<string, string>) => post(FEEDBACK_PATHS.issues, body, headers);
const postMessage = (body: unknown, headers?: Record<string, string>) => post(FEEDBACK_PATHS.messages, body, headers);

function admin(method: string, path: string, body?: unknown): Promise<Response> {
    const headers = new Headers({Origin: SITE_ORIGIN});
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return Promise.resolve(module.site.request(path.replace(FEEDBACK_API_PREFIX, ""), {method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)})}));
}

const adminGet = (path: string, query = ""): Promise<Response> => admin("GET", `${path}${query}`);

describe("交报告（输出 13 到 15、21 到 23）", () => {
    it("合格的一批得到 200 与逐份的结果；重发的编号是 duplicate", async () => {
        const [one, two] = [report(), report({tool: "plot_write"})];
        const response = await postIssues({format: 1, reports: [one, two]});
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({results: [{reportId: one.reportId, status: "recorded"}, {reportId: two.reportId, status: "recorded"}]});
        const again = await postIssues({format: 1, reports: [one]});
        expect(await again.json()).toEqual({results: [{reportId: one.reportId, status: "duplicate"}]});
    });

    it("整批不合格回 400 invalid_batch 与 field；读不成对象与内容类型不对时 field 为 null", async () => {
        const cases: readonly [string, () => Promise<Response>, string | null][] = [
            ["不是 JSON", () => postIssues("{bad"), null],
            ["不是对象", () => postIssues([]), null],
            ["内容类型不对", () => postIssues({format: 1, reports: [report()]}, {"Content-Type": "text/plain"}), null],
            ["格式版本不认识", () => postIssues({format: 3, reports: [report()]}), "format"],
            ["reports 为空", () => postIssues({format: 1, reports: []}), "reports"],
            ["17 份", () => postIssues({format: 1, reports: Array.from({length: 17}, () => report())}), "reports"],
            ["format 2 超过 6 份", () => postIssues({format: 2, reports: Array.from({length: 7}, () => report({category: "tool"}))}), "reports"],
            ["外壳多一个字段", () => postIssues({format: 1, reports: [report()], extra: 1}), "extra"],
        ];
        for (const [name, send, field] of cases) {
            const response = await send();
            expect({name, status: response.status, body: await response.json()}).toEqual({name, status: 400, body: {code: "invalid_batch", field}});
        }
    });

    it("逐份不合格只标那一份（status invalid 与 field），其余照常记入", async () => {
        const good = report();
        const bad = report({tool: ""});
        const response = await postIssues({format: 1, reports: [bad, good]});
        expect(await response.json()).toEqual({
            results: [
                {reportId: bad.reportId, status: "invalid", field: "reports.0.tool"},
                {reportId: good.reportId, status: "recorded"},
            ],
        });
    });

    it("每小时额度用完的份标 deferred 并给 retryAfter，不是整批 429", async () => {
        await module.close();
        start({issueLimit: 2});
        const reports = [report(), report(), report()];
        const response = await postIssues({format: 1, reports});
        expect(response.status).toBe(200);
        const body = (await response.json()) as {results: {status: string}[]; retryAfter: number};
        expect(body.results.map((entry) => entry.status)).toEqual(["recorded", "recorded", "deferred"]);
        expect(body.retryAfter).toBeGreaterThan(0);
    });

    it("请求次数被限流回 429 rate_limited 与 Retry-After；请求体超过 128 KiB 回 413", async () => {
        await module.close();
        start({issuePostLimit: 1});
        expect((await postIssues({format: 1, reports: [report()]})).status).toBe(200);
        const limited = await postIssues({format: 1, reports: [report()]});
        expect({status: limited.status, body: await limited.json(), retryAfter: Number(limited.headers.get("retry-after")) > 0}).toEqual({status: 429, body: {code: "rate_limited"}, retryAfter: true});
        await module.close();
        start();
        const large = await postIssues(JSON.stringify({format: 2, reports: [report({category: "tool", issue: "x".repeat(140_000)})]}));
        expect({status: large.status, body: await large.json()}).toEqual({status: 413, body: {code: "payload_too_large"}});
    });

    it("收件端已满：整批 503 storage_full 与 Retry-After 3600，不记入", async () => {
        await module.close();
        start({issueTable: {maxRows: 1, maxBytes: 1_000_000}});
        expect((await postIssues({format: 1, reports: [report()]})).status).toBe(200);
        const full = await postIssues({format: 1, reports: [report()]});
        expect({status: full.status, body: await full.json(), retryAfter: full.headers.get("retry-after")}).toEqual({status: 503, body: {code: "storage_full"}, retryAfter: "3600"});
    });

    it("16 份各 500 个码点、最长的环境与 profile，紧凑 UTF-8 JSON 在 64 KiB 之内、被记入（输出 23）", async () => {
        const environment = {appVersion: `1.2.3-${"a".repeat(26)}`, channel: "preview", form: "desktop", os: "windows", locale: "zh-CN"};
        const reports = Array.from({length: 16}, () => report({issue: "𝄞".repeat(500), tool: "t".repeat(64), profile: "p".repeat(64), environment}));
        const text = JSON.stringify({format: 1, reports});
        expect(new TextEncoder().encode(text).length).toBeLessThan(64 * 1024);
        const response = await postIssues(text);
        expect(((await response.json()) as {results: {status: string}[]}).results.every((entry) => entry.status === "recorded")).toBe(true);
    });

    it("format 2：6 份写满上限（含 2000 汉字简述、预期、步骤、5 条近期错误）在 128 KiB 之内全部记入，管理端完整返回且可按 category 筛选与删除", async () => {
        const environment = {appVersion: `1.2.3-${"a".repeat(26)}`, channel: "preview", form: "desktop", os: "windows", locale: "zh-CN"};
        const maxV2 = (category: string) =>
            report({
                tool: "汉".repeat(64),
                issue: "汉".repeat(2000),
                category,
                errorCode: "EPERM",
                expected: "汉".repeat(500),
                steps: "汉".repeat(800),
                recentErrors: Array.from({length: 5}, (_, index) => ({tool: "read", code: `err-${index}`, ageSec: index * 10})),
                profile: "p".repeat(64),
                environment,
            });
        const reports = [maxV2("canon"), maxV2("canon"), maxV2("tool"), maxV2("ui"), maxV2("cli"), maxV2("provider")];
        const text = JSON.stringify({format: 2, reports});
        expect(new TextEncoder().encode(text).length).toBeLessThan(128 * 1024);
        const res = await postIssues(text);
        expect(res.status).toBe(200);
        expect(((await res.json()) as {results: {status: string}[]}).results.every((entry) => entry.status === "recorded")).toBe(true);

        // 也记入一份 v1 老报告，确认管理接口混合返回一致
        const v1 = report({tool: "legacy_tool"});
        expect((await postIssues({format: 1, reports: [v1]})).status).toBe(200);

        const canonList = (await (await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?category=canon")).json()) as {
            total: number;
            items: Array<{format: number; category: string | null; errorCode: string | null; expected: string | null; steps: string | null; recentErrors: unknown[] | null}>;
        };
        expect(canonList.total).toBe(2);
        expect(canonList.items[0]).toMatchObject({
            format: 2,
            category: "canon",
            errorCode: "EPERM",
            expected: "汉".repeat(500),
            steps: "汉".repeat(800),
            recentErrors: Array.from({length: 5}, (_, index) => ({tool: "read", code: `err-${index}`, ageSec: index * 10})),
        });

        const legacyList = (await (await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?tool=legacy_tool")).json()) as {
            total: number;
            items: Array<{format: number; category: string | null; errorCode: string | null; expected: string | null; steps: string | null; recentErrors: unknown[] | null}>;
        };
        expect(legacyList.items[0]).toMatchObject({
            format: 1,
            category: null,
            errorCode: null,
            expected: null,
            steps: null,
            recentErrors: null,
        });

        // 非法 category 筛选回 validation_failed
        const badFilter = await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?category=unknown");
        expect({status: badFilter.status, body: await badFilter.json()}).toEqual({status: 400, body: {error: {code: "validation_failed", fields: ["category"]}}});

        // 按 category 批量删除
        const deleted = await admin("POST", FEEDBACK_ADMIN_PATHS.reportsDelete, {category: "canon"});
        expect(await deleted.json()).toEqual({deleted: 2});
        expect(((await (await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?category=canon")).json()) as {total: number}).total).toBe(0);
    });
});

describe("交反馈（输出 16 到 19、21、22）", () => {
    it("记入得到 201，重发得到 200 与 duplicate", async () => {
        const one = message({contact: "a@b.cc", environment: ENVIRONMENT});
        const first = await postMessage(one);
        expect({status: first.status, body: await first.json()}).toEqual({status: 201, body: {duplicate: false}});
        const again = await postMessage({...one, title: "改过"});
        expect({status: again.status, body: await again.json()}).toEqual({status: 200, body: {duplicate: true}});
    });

    it("不合格回 400 invalid_message 与 field；读不成对象时 field 为 null，格式版本不认识时为 format", async () => {
        const cases: readonly [() => Promise<Response>, string | null][] = [
            [() => postMessage("{bad"), null],
            [() => postMessage(message(), {"Content-Type": "text/plain"}), null],
            [() => postMessage(message({format: 2})), "format"],
            [() => postMessage(message({category: "praise"})), "category"],
            [() => postMessage(message({title: ""})), "title"],
        ];
        for (const [send, field] of cases) {
            const response = await send();
            expect({status: response.status, body: await response.json()}).toEqual({status: 400, body: {code: "invalid_message", field}});
        }
    });

    it("校验先后：表满时重发已记入的编号仍得 200，新的一份得 503 storage_full 与 Retry-After 3600", async () => {
        await module.close();
        start({messageTable: {maxRows: 1, maxBytes: 1_000_000}});
        const first = message();
        expect((await postMessage(first)).status).toBe(201);
        expect((await postMessage(first)).status).toBe(200);
        const full = await postMessage(message());
        expect({status: full.status, body: await full.json(), retryAfter: full.headers.get("retry-after")}).toEqual({status: 503, body: {code: "storage_full"}, retryAfter: "3600"});
    });

    it("每小时额度：超出回 429 rate_limited 与 Retry-After，不记入；重发与不合格的不占额度", async () => {
        await module.close();
        start({messageLimit: 1});
        const first = message();
        expect((await postMessage(first)).status).toBe(201);
        expect((await postMessage(first)).status).toBe(200);
        expect((await postMessage(message({title: ""}))).status).toBe(400);
        const limited = await postMessage(message());
        expect({status: limited.status, body: await limited.json(), retryAfter: Number(limited.headers.get("retry-after")) > 0}).toEqual({status: 429, body: {code: "rate_limited"}, retryAfter: true});
    });

    it("答卷地址的回应不变：内容类型不对仍是 invalid_response", async () => {
        const response = await post(FEEDBACK_PATHS.responses, {}, {"Content-Type": "text/plain"});
        expect({status: response.status, body: await response.json()}).toEqual({status: 400, body: {code: "invalid_response", field: null}});
    });
});

describe("管理接口：报告（接口表 reports、输出 19 到 22）", () => {
    async function seed(): Promise<void> {
        await postIssues({format: 1, reports: [report({tool: "canon_read"}), report({tool: "canon_read"}), report({tool: "plot_write", environment: {...ENVIRONMENT, appVersion: "0.18.0"}})]});
    }

    it("列表按筛选与分页给出，anchor 带 d 前缀；汇总按份数倒序", async () => {
        await seed();
        const list = (await (await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?pageSize=2")).json()) as {items: {tool: string; day: string; environment: unknown}[]; total: number; page: number; pageSize: number; anchor: string};
        expect({total: list.total, page: list.page, pageSize: list.pageSize, items: list.items.length, anchor: list.anchor}).toEqual({total: 3, page: 1, pageSize: 2, items: 2, anchor: `d${String(Math.floor(NOW / DAY))}`});
        expect(list.items[0]!.day).toBe("2026-12-01");
        const filtered = (await (await adminGet(FEEDBACK_ADMIN_PATHS.reports, "?appVersion=0.18.0")).json()) as {total: number; items: {tool: string}[]};
        expect({total: filtered.total, tool: filtered.items[0]!.tool}).toEqual({total: 1, tool: "plot_write"});
        expect(await (await adminGet(FEEDBACK_ADMIN_PATHS.reportsSummary)).json()).toEqual({tools: [{tool: "canon_read", count: 2}, {tool: "plot_write", count: 1}]});
    });

    it("参数写法不对、多余、重复的都回 validation_failed 与字段名", async () => {
        for (const [query, field] of [["?from=2026-02-31", "from"], ["?tool=", "tool"], ["?nope=1", "nope"], ["?tool=a&tool=b", "tool"], ["?pageSize=101", "pageSize"], ["?anchor=s5", "anchor"]] as const) {
            const response = await adminGet(FEEDBACK_ADMIN_PATHS.reports, query);
            expect({query, status: response.status, body: await response.json()}).toEqual({query, status: 400, body: {error: {code: "validation_failed", fields: [field]}}});
        }
    });

    it("批量删除：没有筛选项回 validation_failed、不删；有筛选项回实删份数，用量随之减少", async () => {
        await seed();
        const none = await admin("POST", FEEDBACK_ADMIN_PATHS.reportsDelete, {});
        expect({status: none.status, body: await none.json()}).toEqual({status: 400, body: {error: {code: "validation_failed", fields: []}}});
        expect(((await (await adminGet(FEEDBACK_ADMIN_PATHS.usage)).json()) as {issues: {rows: number}}).issues.rows).toBe(3);
        const deleted = await admin("POST", FEEDBACK_ADMIN_PATHS.reportsDelete, {tool: "canon_read"});
        expect(await deleted.json()).toEqual({deleted: 2});
        expect(((await (await adminGet(FEEDBACK_ADMIN_PATHS.usage)).json()) as {issues: {rows: number}}).issues.rows).toBe(1);
    });

    it("删除一份：不存在回 not_found；删除后同一个编号按新的记入", async () => {
        const one = report();
        await postIssues({format: 1, reports: [one]});
        const path = FEEDBACK_ADMIN_PATHS.report.replace(":reportId", one.reportId);
        expect((await admin("DELETE", path)).status).toBe(200);
        const missing = await admin("DELETE", path);
        expect({status: missing.status, body: await missing.json()}).toEqual({status: 404, body: {error: {code: "not_found"}}});
        const again = await postIssues({format: 1, reports: [one]});
        expect(await again.json()).toEqual({results: [{reportId: one.reportId, status: "recorded"}]});
    });
});

describe("管理接口：反馈与用量（接口表 messages、usage，输出 23）", () => {
    it("按类别、未读、联系方式筛；改已读后各管理员看到同一个；删除后不在", async () => {
        const [a, b] = [message({contact: "Alice@example.com"}), message({category: "suggestion"})];
        await postMessage(a);
        await postMessage(b);
        const list = async (query: string) => ((await (await adminGet(FEEDBACK_ADMIN_PATHS.messages, query)).json()) as {items: {messageId: string; read: boolean; contact: string | null}[]; total: number});
        expect((await list("?category=suggestion")).items.map((item) => item.messageId)).toEqual([b.messageId]);
        expect((await list("?contact=alice")).items.map((item) => item.messageId)).toEqual([a.messageId]);
        expect((await list("?unread=true")).total).toBe(2);
        const path = FEEDBACK_ADMIN_PATHS.message.replace(":messageId", a.messageId);
        expect((await admin("PATCH", path, {read: true})).status).toBe(200);
        expect((await list("?unread=true")).items.map((item) => item.messageId)).toEqual([b.messageId]);
        expect((await list("")).items.find((item) => item.messageId === a.messageId)!.read).toBe(true);
        expect((await admin("PATCH", path, {read: "yes"})).status).toBe(400);
        expect((await admin("DELETE", path)).status).toBe(200);
        expect((await list("")).total).toBe(1);
        expect((await admin("PATCH", path, {read: false})).status).toBe(404);
    });

    it("参数不合：类别不认识、unread 不是 true、联系方式为空", async () => {
        for (const [query, field] of [["?category=praise", "category"], ["?unread=false", "unread"], ["?contact=", "contact"]] as const) {
            const response = await adminGet(FEEDBACK_ADMIN_PATHS.messages, query);
            expect({query, status: response.status, body: await response.json()}).toEqual({query, status: 400, body: {error: {code: "validation_failed", fields: [field]}}});
        }
    });

    it("用量：两张表各自的份数、字节数与上限", async () => {
        await module.close();
        start({issueTable: {maxRows: 7, maxBytes: 1_048_576}, messageTable: {maxRows: 9, maxBytes: 2_097_152}});
        await postIssues({format: 1, reports: [report()]});
        const usage = (await (await adminGet(FEEDBACK_ADMIN_PATHS.usage)).json()) as {issues: {rows: number; bytes: number; maxRows: number; maxBytes: number}; messages: Record<string, number>};
        expect(usage.issues).toMatchObject({rows: 1, maxRows: 7, maxBytes: 1_048_576});
        expect(usage.issues.bytes).toBeGreaterThan(200);
        expect(usage.messages).toEqual({rows: 0, bytes: 0, maxRows: 9, maxBytes: 2_097_152});
    });
});

describe("清理与备份不动两张新表（site.feedback 输出 20、副作用一节）", () => {
    it("一年后 purge 跑过：报告与反馈都还在，用量不变", async () => {
        let purge: (() => void | Promise<void>) | undefined;
        await module.close();
        module = createFeedbackModule({
            db,
            config: DEFAULT_FEEDBACK_CONFIG,
            log,
            siteUrl: SITE_ORIGIN,
            clock: {now: () => now},
            jobs: {register: (job) => void (purge = () => job.run())},
            clientAddress: () => "198.51.100.1",
            whoami: async () => Response.json({state: "authenticated", user: {id: "u1", username: "root", role: "admin"}}),
        });
        await postIssues({format: 1, reports: [report()]});
        await postMessage(message());
        now += 366 * DAY;
        await purge!();
        const counts = db.query<{issues: number; messages: number}, []>("SELECT (SELECT count(*) FROM feedback_issue) AS issues, (SELECT count(*) FROM feedback_message) AS messages").get()!;
        expect(counts).toEqual({issues: 1, messages: 1});
    });

    it("备份的副本里还有报告与反馈（只去掉逐份答卷）", async () => {
        await postIssues({format: 1, reports: [report()]});
        await postMessage(message());
        prepareFeedbackBackupCopy(db);
        const counts = db.query<{issues: number; messages: number}, []>("SELECT (SELECT count(*) FROM feedback_issue) AS issues, (SELECT count(*) FROM feedback_message) AS messages").get()!;
        expect(counts).toEqual({issues: 1, messages: 1});
    });
});
