/**
 * 报告的收件地址 `POST /feedback/v1/issues` 的黑盒合同：docs/specs/feedback/protocol.md 输出 13、14、15、19、20、21、22、23、
 * 报告表与验收 3、4（报告一半），docs/specs/site/feedback.md 输出 19、21 与配置表里报告的变量、验收 8。起真实的 `nb-site` 进程，
 * 只经 HTTP 与管理接口看它；断言只用 Spec 写明的状态码、码、字段与响应头，期望值照 Spec 手写。管理接口本身的合同在
 * `feedback-admin.test.ts`，这里只把它当作“看记入了没有”的手段。
 *
 * 来源地址、时钟与限流的做法同 `feedback-ingest.test.ts`：每个请求带自己的 `X-Forwarded-For`，除专测额度的组外额度都设到碰不到；
 * 每小时额度与请求额度的时间窗经测试控制入口拨时钟对齐。各组各起自己的进程。每条用例造的报告用自己的 `tool`，在共用的进程里按它筛。
 *
 * Spec 没写死、本文件因此放宽了断言的地方：
 * - 一份 `invalid` 的 `field` 是相对这一份报告（`issue`、`environment.os`）还是带批里的位置（`reports.1.issue`）：协议只说“写法同输出 7”，
 *   实现用带批里位置的写法（请求体就是一批），这里按实现写法精确匹配；Spec 若改成相对这一份，这里与实现一起改；`reportId` 缺了或写法不对的那一份，结果里的 `reportId` 取什么也不断言；
 * - 内容类型或编码不对时的失败码（输出 15 只写 400）：只断言 400 与失败体的形状；
 * - 同一份额度用完时被标 `deferred` 的是批里靠后的几份：协议输出 15 写“逐份”依次判，所以断言前几份 `recorded`。
 *
 * 本文件测不到、在别处的：
 * - 一批多份里每份的额度与记入在一个事务里、`check` 与 `commit` 的先后：反馈包的 `store.test.ts`；这里只测它的可观察结果。
 * - 管理接口的删除、用量与列表：`feedback-admin.test.ts`；备份：`operations.test.ts`。
 *
 * 时间预算：起进程、登录放在各组的 `beforeAll` 里；用例只发请求。灌满字节上限的那一条要发几十个请求，超出 200 毫秒，在它旁边写明。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    IngestErrorBody,
    IssueBatchResult,
    ReportListResponse,
    ISSUE_MAX_BYTES,
    RESPONSE_MAX_BYTES,
    UsageResponse,
} from "@notnotype/nb-site-feedback-contract";

import {
    adminPath,
    FEEDBACK_INGEST_HOST,
    feedbackEnv,
    HOUR_MS,
    newResponseId,
    sampleAnswers,
    sampleEnvironment,
    sampleIssueBatch,
    sampleReport,
    sampleReports,
    signInFeedbackAdmin,
    submitIssues,
    submitResponse,
    toNextWindow,
    WINDOW_MS,
    type FeedbackAdmin,
    type Json,
} from "./testing/feedback";
import {dataFilesContaining} from "./testing/files";
import {createAdmin} from "./testing/identity";
import {useSiteSandbox, type Env, type JsonResponse, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("nb-site-contract-tests feedback-issues.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const PASSWORD = "feedback-PW-k4Tn83";
const ADMIN_SOURCE = "192.0.2.1";

interface Site {
    readonly process: SiteProcess;
    readonly dataDir: string;
    readonly admin: FeedbackAdmin;
}

/** 建一个账号为 `editor` 的管理员，起进程（`env` 盖在 `feedbackEnv()` 之上），登录。 */
async function startSite(env: Env = {}): Promise<Site> {
    const dataDir = await sandbox.dataDir();
    await createAdmin(sandbox, dataDir, ["editor"], PASSWORD);
    const process = await sandbox.start({dataDir, env: feedbackEnv(env)});
    return {process, dataDir, admin: await signInFeedbackAdmin(process.url, "editor", PASSWORD, ADMIN_SOURCE)};
}

let addressCounter = 0;
/** 一个没用过的来源地址：额度按来源算，用例之间不吃彼此的。 */
function fresh(): string {
    addressCounter += 1;
    return `203.0.${String(Math.floor(addressCounter / 250))}.${String((addressCounter % 250) + 1)}`;
}

let toolCounter = 0;
/** 一个没用过的工具名：共用进程里按它筛出这条用例自己的报告。 */
function freshTool(): string {
    toolCounter += 1;
    return `tool-${String(toolCounter)}-${newResponseId().slice(0, 6)}`;
}

function outcome(response: {readonly status: number; readonly body: unknown}): {readonly status: number; readonly body: unknown} {
    return {status: response.status, body: response.body};
}

/** 失败的回应：先核对响应体的形状（协议输出 11、21），再给出状态码与响应体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(IngestErrorBody, response.body)).toBe(true);
    return outcome(response);
}

const invalidBatch = (field: string | null) => ({status: 400, body: {code: "invalid_batch", field}});
const rejected = (status: number, code: string) => ({status, body: {code}});

/** 一批 200 的回应：形状合 schema，`results` 与 `sent` 一一对应，每一项的 `reportId` 在报告写对时与发出的相同。 */
function resultsOf(response: JsonResponse, sent: readonly unknown[]): IssueBatchResult["results"] {
    expect({status: response.status, valid: Value.Check(IssueBatchResult, response.body)}).toEqual({status: 200, valid: true});
    const results = (response.body as IssueBatchResult).results;
    expect(results).toHaveLength(sent.length);
    return results;
}

function statusesOf(response: JsonResponse, sent: readonly unknown[]): string[] {
    return resultsOf(response, sent).map((result) => result.status);
}

function retryAfterOf(response: JsonResponse): number | undefined {
    return (response.body as IssueBatchResult).retryAfter;
}

/** 批里第 `index` 份 `invalid` 的 `field`：批内路径 `reports.<index>.<path>`（请求体是一批，路径相对它）。 */
function expectFieldAt(field: string | undefined, index: number, path: string): void {
    expect(field).toBe(`reports.${String(index)}.${path}`);
}

/** 429 与整数秒的 `Retry-After`，至少 1、至多 `maxSeconds`。 */
function expectRateLimited(response: JsonResponse, maxSeconds: number): void {
    expect(failure(response)).toEqual(rejected(429, "rate_limited"));
    const retryAfter = response.headers.get("Retry-After");
    expect(retryAfter).toMatch(/^\d+$/u);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(retryAfter)).toBeLessThanOrEqual(maxSeconds);
}

/** 管理员按工具名看报告（第一页，每页 100 份）；回编号。 */
async function recordedIds(admin: FeedbackAdmin, tool: string): Promise<string[]> {
    const response = await admin.reports(`?tool=${encodeURIComponent(tool)}&pageSize=100`);
    expect({status: response.status, valid: Value.Check(ReportListResponse, response.body)}).toEqual({status: 200, valid: true});
    return (response.body as ReportListResponse).items.map((item) => item.reportId);
}

async function usageOf(admin: FeedbackAdmin): Promise<UsageResponse> {
    const response = await admin.usage();
    expect({status: response.status, valid: Value.Check(UsageResponse, response.body)}).toEqual({status: 200, valid: true});
    return response.body as UsageResponse;
}

/** 恰好 `bytes` 字节的请求体：外壳合格的一批加一个多余的 `pad` 字段，用 `x` 补齐（超出的 `pad` 让外壳不合格，说明被拒的原因不是大小）。 */
function paddedBatch(bytes: number): string {
    const base = sampleIssueBatch([sampleReport()]);
    const bare = JSON.stringify({...base, pad: ""});
    return JSON.stringify({...base, pad: "x".repeat(bytes - Buffer.byteLength(bare))});
}

/** 分块传输的请求体：没有 `Content-Length`，服务端边读边数。 */
function chunked(text: string): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new TextEncoder().encode(text));
            controller.close();
        },
    });
}

describe("记入、重发与逐份判定（协议输出 13、19，验收 3）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    const send = (body: unknown, from = fresh()) => submitIssues(site.process.url, body, {from});

    it("验收 3：一批三份，一份 issue 为空、一份已记入过、一份新的：200，三项依次是 invalid、duplicate、recorded；reportId 与发出的对应，没有记入的只有新的那一份", async () => {
        const tool = freshTool();
        const known = sampleReport({tool});
        expect(statusesOf(await send(sampleIssueBatch([known])), [known])).toEqual(["recorded"]);

        const reports = [sampleReport({tool, issue: ""}), known, sampleReport({tool})];
        const results = resultsOf(await send(sampleIssueBatch(reports)), reports);
        expect(results.map((result) => result.status)).toEqual(["invalid", "duplicate", "recorded"]);
        expectFieldAt(results[0]!.field, 0, "issue");
        expect([results[1]!.reportId, results[2]!.reportId]).toEqual([known.reportId as string, reports[2]!.reportId as string]);
        expect(await recordedIds(site.admin, tool)).toHaveLength(2);
    });

    it("输出 13：记入的报告在管理接口里原样查得到（编号、工具、简述、Profile、环境），服务端日是今天", async () => {
        const tool = freshTool();
        const report = sampleReport({tool, issue: "含 <b>标签</b> 与\n换行与 😀", profile: "a.b_c-d", environment: sampleEnvironment({channel: "canary", form: "cli", os: "other", locale: "other", appVersion: "1.2.3-rc.1+build.5"})});
        expect(statusesOf(await send(sampleIssueBatch([report])), [report])).toEqual(["recorded"]);
        const listed = await site.admin.reports(`?tool=${encodeURIComponent(tool)}`);
        const [item] = (listed.body as ReportListResponse).items;
        const now = await site.process.advanceClock(1);
        expect(item as unknown).toEqual({
            ...report,
            day: new Date(now).toISOString().slice(0, 10),
            format: 1,
            category: null,
            errorCode: null,
            expected: null,
            steps: null,
            recentErrors: null,
        });
    });

    it("输出 13：一批里有的不合格、有的重发、有的新，各自标出，不合格的不记入、其余照常记入；顺序与 reports 相同", async () => {
        const tool = freshTool();
        const first = sampleReport({tool});
        await send(sampleIssueBatch([first]));
        const reports = [sampleReport({tool}), sampleReport({tool, extra: true}), first, sampleReport({tool, profile: "Bad Profile"}), sampleReport({tool})];
        const results = resultsOf(await send(sampleIssueBatch(reports)), reports);
        expect(results.map((result) => result.status)).toEqual(["recorded", "invalid", "duplicate", "invalid", "recorded"]);
        expect(results.map((result) => result.reportId).filter((_, index) => index !== 1 && index !== 3)).toEqual([reports[0]!.reportId, first.reportId, reports[4]!.reportId] as string[]);
        expect(await recordedIds(site.admin, tool)).toHaveLength(3);
    });

    it("输出 13：重发已记入的编号得 duplicate，内容不同时仍按重发处理：记入的是第一次", async () => {
        const tool = freshTool();
        const report = sampleReport({tool, issue: "第一次的简述"});
        await send(sampleIssueBatch([report]));
        const changed = {...report, issue: "改过的简述", profile: "other-profile"};
        expect(statusesOf(await send(sampleIssueBatch([changed])), [changed])).toEqual(["duplicate"]);
        const listed = await site.admin.reports(`?tool=${encodeURIComponent(tool)}`);
        expect((listed.body as ReportListResponse).items.map((item) => ({issue: item.issue, profile: item.profile}))).toEqual([{issue: "第一次的简述", profile: "novel-writer"}]);
    });

    it("输入一节：一批 1 份与 16 份都收，16 份各自记入", async () => {
        const tool = freshTool();
        const one = sampleReports(1, {tool});
        const sixteen = sampleReports(16, {tool});
        expect(statusesOf(await send(sampleIssueBatch(one)), one)).toEqual(["recorded"]);
        expect(statusesOf(await send(sampleIssueBatch(sixteen)), sixteen)).toEqual(new Array<string>(16).fill("recorded"));
        expect(await recordedIds(site.admin, tool)).toHaveLength(17);
    });

    it("输出 19：管理员删掉一份报告之后，用同一个编号再交按新的处理：recorded，不是 duplicate", async () => {
        const tool = freshTool();
        const report = sampleReport({tool});
        expect(statusesOf(await send(sampleIssueBatch([report])), [report])).toEqual(["recorded"]);
        expect(statusesOf(await send(sampleIssueBatch([report])), [report])).toEqual(["duplicate"]);
        await site.admin.removeReport(report.reportId as string);
        expect(statusesOf(await send(sampleIssueBatch([report])), [report])).toEqual(["recorded"]);
        expect(await recordedIds(site.admin, tool)).toEqual([report.reportId as string]);
    });
});

describe("每份报告的字段（协议报告表，输出 13）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    const astral = (count: number) => "\u{1F600}".repeat(count);
    const id64 = `${"A_-".repeat(21)}A`;
    const withoutKey = (key: string): Json => {
        const report = sampleReport();
        // 缺字段的报告：键直接不出现（值为 undefined 的键 JSON 序列化时也会去掉）。
        return {...report, [key]: undefined};
    };

    /** 一行：不合格的报告与它该落在的字段。 */
    const invalidRows: readonly (readonly [name: string, overrides: Json, path: string])[] = [
        ["reportId 不到 22 个字符", {reportId: "a".repeat(21)}, "reportId"],
        ["reportId 超过 64 个字符", {reportId: "a".repeat(65)}, "reportId"],
        ["reportId 含不许的字符", {reportId: `${"a".repeat(21)}!`}, "reportId"],
        ["reportId 不是字符串", {reportId: 1234567890123456789012}, "reportId"],
        ["tool 为空", {tool: ""}, "tool"],
        ["tool 65 个码点", {tool: astral(65)}, "tool"],
        ["tool 不是字符串", {tool: 7}, "tool"],
        ["issue 为空", {issue: ""}, "issue"],
        ["issue 501 个码点", {issue: astral(501)}, "issue"],
        ["issue 不是字符串", {issue: ["a"]}, "issue"],
        ["issue 含单独的代理码点", {issue: "坏\ud800字"}, "issue"],
        ["profile 含大写", {profile: "Main"}, "profile"],
        ["profile 为空", {profile: ""}, "profile"],
        ["profile 65 个字符", {profile: "a".repeat(65)}, "profile"],
        ["profile 含空格", {profile: "a b"}, "profile"],
        ["environment.os 不认识", {environment: sampleEnvironment({os: "plan9"})}, "environment.os"],
        ["environment.appVersion 不是语义化版本", {environment: sampleEnvironment({appVersion: "latest"})}, "environment.appVersion"],
        ["environment.appVersion 33 个字符", {environment: sampleEnvironment({appVersion: `1.0.0-${"a".repeat(27)}`})}, "environment.appVersion"],
        ["environment.channel 不认识", {environment: sampleEnvironment({channel: "nightly"})}, "environment.channel"],
        ["environment.form 不认识", {environment: sampleEnvironment({form: "web"})}, "environment.form"],
        ["environment.locale 不认识", {environment: sampleEnvironment({locale: "ja-JP"})}, "environment.locale"],
        ["environment 多出不认识的键", {environment: sampleEnvironment({extra: 1})}, "environment.extra"],
        ["多出不认识的字段", {extra: 1}, "extra"],
    ];

    for (const [name, overrides, path] of invalidRows) {
        it(`输出 13：${name}：这一份 invalid 并带 field，同批合格的那份照常记入`, async () => {
            const tool = freshTool();
            const good = sampleReport({tool});
            const bad = sampleReport({tool, ...overrides});
            const results = resultsOf(await submitIssues(site.process.url, sampleIssueBatch([good, bad]), {from: fresh()}), [good, bad]);
            expect(results.map((result) => result.status)).toEqual(["recorded", "invalid"]);
            expectFieldAt(results[1]!.field, 1, path);
            expect(await recordedIds(site.admin, tool)).toEqual([good.reportId as string]);
        });
    }

    const missingRows: readonly (readonly [name: string, key: string])[] = [
        ["reportId", "reportId"],
        ["tool", "tool"],
        ["issue", "issue"],
        ["profile", "profile"],
        ["environment", "environment"],
    ];
    for (const [name, key] of missingRows) {
        it(`输出 13：缺 ${name}：这一份 invalid，field 指向它`, async () => {
            const tool = freshTool();
            const bad = {...withoutKey(key), tool: key === "tool" ? undefined : tool};
            const results = resultsOf(await submitIssues(site.process.url, sampleIssueBatch([bad]), {from: fresh()}), [bad]);
            expect(results[0]!.status).toBe("invalid");
            expectFieldAt(results[0]!.field, 0, key);
        });
    }

    it("输入一节：合格的边界值照收：编号 22 与 64 个字符（含 _ 与 -）、tool 与 issue 恰好上限个码点（按码点算，不按字节或 UTF-16 单元）、profile 64 个字符、环境的几种取值", async () => {
        const tool = astral(64);
        const reports = [
            sampleReport({tool, reportId: "a".repeat(22)}),
            sampleReport({tool, reportId: id64}),
            sampleReport({tool, issue: astral(500)}),
            sampleReport({tool, profile: "p.-_".repeat(16)}),
            sampleReport({tool, issue: "a", profile: "a", environment: sampleEnvironment({appVersion: "1.0.0-abcdefghijklmnopqrstuvwxyz", channel: "canary", form: "cli", os: "other", locale: "other"})}),
            sampleReport({tool, issue: "首尾有空白 \n", environment: sampleEnvironment({appVersion: "10.20.30+build.7", os: "windows", locale: "en-US"})}),
        ];
        expect((reports[4]!.environment as {readonly appVersion: string}).appVersion).toHaveLength(32);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(reports), {from: fresh()}), reports)).toEqual(new Array<string>(reports.length).fill("recorded"));
    });
});

describe("整批的外壳与内容类型（协议输出 14、21，输入一节）", () => {
    let site: Site;
    const batch = () => sampleIssueBatch();

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    const send = (body: unknown, init: {readonly headers?: Record<string, string | null>; readonly from?: string | null} = {}) => submitIssues(site.process.url, body, {from: fresh(), ...init});

    /** 一行：发出的请求体（对象按 JSON 发，字符串原样发）与响应里的 field。 */
    const rows: readonly (readonly [name: string, body: unknown, field: string | null])[] = [
        ["请求体读不成 JSON", "{not json", null],
        ["请求体是 JSON 数组", "[]", null],
        ["请求体是 JSON 字符串", '"reports"', null],
        ["请求体是 JSON null", "null", null],
        ["没有 format", sampleIssueBatch([sampleReport()], {format: undefined}), "format"],
        ["format 是 3", sampleIssueBatch([sampleReport()], {format: 3}), "format"],
        ["format 是字符串 1", sampleIssueBatch([sampleReport()], {format: "1"}), "format"],
        ["format 是 null", sampleIssueBatch([sampleReport()], {format: null}), "format"],
        ["没有 reports", {format: 1}, "reports"],
        ["reports 是对象", {format: 1, reports: {}}, "reports"],
        ["reports 是字符串", {format: 1, reports: "x"}, "reports"],
        ["reports 是空数组", {format: 1, reports: []}, "reports"],
        ["reports 有 17 项", sampleIssueBatch(sampleReports(17)), "reports"],
        ["外壳多出不认识的字段", sampleIssueBatch([sampleReport()], {extra: 1}), "extra"],
    ];

    for (const [name, body, field] of rows) {
        it(`输出 14、21：${name}：整批回 400 invalid_batch，field 是 ${JSON.stringify(field)}`, async () => {
            expect(failure(await send(body))).toEqual(invalidBatch(field));
        });
    }

    it("输出 14：外壳不合格的整批一份都没有记入，包括里面合格的报告", async () => {
        const before = (await usageOf(site.admin)).issues.rows;
        expect(failure(await send(sampleIssueBatch(sampleReports(17))))).toEqual(invalidBatch("reports"));
        expect(failure(await send(sampleIssueBatch(sampleReports(3), {extra: 1})))).toEqual(invalidBatch("extra"));
        expect((await usageOf(site.admin)).issues.rows).toBe(before);
    });

    it("输入一节、输出 15：内容类型不是 application/json、或带压缩得 400；带参数、大小写不同的 application/json 与 identity 编码照收", async () => {
        const wrong: Record<string, string | null>[] = [{"Content-Type": "text/plain"}, {"Content-Type": null}, {"Content-Encoding": "gzip"}, {"Content-Type": "application/json; charset=utf-8, text/plain"}];
        for (const headers of wrong) {
            const response = await send(batch(), {headers});
            expect({headers, status: response.status, shape: Value.Check(IngestErrorBody, response.body)}).toEqual({headers, status: 400, shape: true});
        }
        const fine: Record<string, string | null>[] = [{"Content-Type": "application/json; charset=utf-8"}, {"Content-Type": "Application/JSON"}, {"Content-Encoding": "identity"}];
        for (const headers of fine) expect({headers, status: (await send(batch(), {headers})).status}).toEqual({headers, status: 200});
    });

    it("输入一节：请求体恰好 128 KiB 不是 413（读得出，之后因多出的字段被外壳拒收），多 1 字节与分块传输的大请求体得 413 payload_too_large；过大且内容类型不对时先报内容类型", async () => {
        const exact = paddedBatch(ISSUE_MAX_BYTES);
        const over = paddedBatch(ISSUE_MAX_BYTES + 1);
        expect([Buffer.byteLength(exact), Buffer.byteLength(over)]).toEqual([ISSUE_MAX_BYTES, ISSUE_MAX_BYTES + 1]);
        expect(failure(await send(exact))).toEqual(invalidBatch("pad"));
        expect(failure(await send(over))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await send(chunked(paddedBatch(ISSUE_MAX_BYTES + 20_000))))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await send(chunked(exact)))).toEqual(invalidBatch("pad"));
        expect((await send(over, {headers: {"Content-Type": "text/plain"}})).status).toBe(400);
    });
});

describe("装得下（协议输出 23）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("16 份各 500 个码点的简述、最长的 tool、profile 与 environment：紧凑 UTF-8 JSON 在 64 KiB 之内，整批 16 份都记入", async () => {
        const astral = (count: number) => "\u{1F600}".repeat(count);
        const environment = sampleEnvironment({appVersion: "1.0.0-abcdefghijklmnopqrstuvwxyz", channel: "preview"});
        // 编号取最长的 64 个字符；4 字节的码点是 UTF-8 里每个码点最大的写法。
        const reports = Array.from({length: 16}, () => sampleReport({reportId: `${newResponseId()}${newResponseId()}`.slice(0, 64), tool: astral(64), issue: astral(500), profile: "p.-_".repeat(16), environment}));
        const text = JSON.stringify(sampleIssueBatch(reports));
        expect(Buffer.byteLength(text)).toBeLessThanOrEqual(RESPONSE_MAX_BYTES);
        const response = await submitIssues(site.process.url, text, {from: fresh()});
        expect(statusesOf(response, reports)).toEqual(new Array<string>(16).fill("recorded"));
        const listed = await site.admin.reports(`?tool=${encodeURIComponent(astral(64))}&pageSize=100`);
        expect((listed.body as ReportListResponse).total).toBe(16);
    });

    it("format: 2：6 份按上限写满的中文结构化报告在 128 KiB 之内且全部记入；超过 6 份回 400 invalid_batch；管理接口原样返回全部 v2 字段并支持 category 筛选", async () => {
        const tool = freshTool();
        const environment = sampleEnvironment({appVersion: "1.0.0-abcdefghijklmnopqrstuvwxyz", channel: "preview"});
        const v2Report = (overrides: Json = {}): Json => ({
            reportId: `${newResponseId()}${newResponseId()}`.slice(0, 64),
            tool,
            category: "canon",
            issue: "字".repeat(2000),
            errorCode: "write-failed",
            expected: "预".repeat(500),
            steps: "步".repeat(800),
            recentErrors: Array.from({length: 5}, (_, index) => ({tool: "canon.chapters", code: `err-${index}`, ageSec: index * 10})),
            profile: "p.-_".repeat(16),
            environment,
            ...overrides,
        });
        const six = Array.from({length: 6}, () => v2Report());
        const payload = JSON.stringify({format: 2, reports: six});
        expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(ISSUE_MAX_BYTES);
        expect(statusesOf(await submitIssues(site.process.url, payload, {from: fresh()}), six)).toEqual(new Array<string>(6).fill("recorded"));

        // format: 2 批次上限为 6 份，7 份整批拒收。
        const seven = Array.from({length: 7}, () => v2Report());
        expect(failure(await submitIssues(site.process.url, {format: 2, reports: seven}, {from: fresh()}))).toEqual(invalidBatch("reports"));

        // format: 2 必填 category 与字段上界校验。
        const badReports = [
            v2Report({category: "invalid-cat"}),
            v2Report({issue: "字".repeat(2001)}),
            v2Report({steps: "步".repeat(801)}),
        ];
        const badResults = resultsOf(await submitIssues(site.process.url, {format: 2, reports: badReports}, {from: fresh()}), badReports);
        expect(badResults.map((result) => result.status)).toEqual(["invalid", "invalid", "invalid"]);
        expectFieldAt(badResults[0]!.field, 0, "category");
        expectFieldAt(badResults[1]!.field, 1, "issue");
        expectFieldAt(badResults[2]!.field, 2, "steps");

        // 管理接口原样返回 format: 2 全部字段并支持按 category 精确筛选。
        const listed = await site.admin.reports(`?tool=${encodeURIComponent(tool)}&category=canon&pageSize=100`);
        expect({status: listed.status, valid: Value.Check(ReportListResponse, listed.body)}).toEqual({status: 200, valid: true});
        const body = listed.body as ReportListResponse;
        expect(body.total).toBe(6);
        const first = body.items[0]!;
        expect(first.format).toBe(2);
        expect(first.category).toBe("canon");
        expect(first.errorCode).toBe("write-failed");
        expect(first.issue).toBe("字".repeat(2000));
        expect(first.expected).toBe("预".repeat(500));
        expect(first.steps).toBe("步".repeat(800));
        expect(first.recentErrors).toHaveLength(5);

        const mismatch = await site.admin.reports(`?tool=${encodeURIComponent(tool)}&category=plot`);
        expect((mismatch.body as ReportListResponse).total).toBe(0);
    });
});

describe("每小时报告额度为 1（协议验收 3 的后半，输出 13）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_LIMIT: "1"});
    }, SETUP_TIMEOUT_MS);

    it("验收 3：额度为 1 时再交两份新的：第一份 recorded，第二份 deferred 并带整数秒的 retryAfter；之后过了 retryAfter 秒，用同一个编号再交得 recorded，不是 duplicate", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        const reports = sampleReports(2);
        const response = await submitIssues(site.process.url, sampleIssueBatch(reports), {from});
        expect(statusesOf(response, reports)).toEqual(["recorded", "deferred"]);
        const retryAfter = retryAfterOf(response);
        expect(Number.isInteger(retryAfter)).toBe(true);
        expect(retryAfter!).toBeGreaterThanOrEqual(1);
        expect(retryAfter!).toBeLessThanOrEqual(HOUR_MS / 1000);

        await site.process.advanceClock(retryAfter! * 1000);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch([reports[1]!]), {from}), [reports[1]!])).toEqual(["recorded"]);
    });

    it("输出 13、15：不合格的不占额度，重发已记入的编号不占额度、额度用完之后仍得 duplicate；deferred 的那份没有记入", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const tool = freshTool();
        const from = fresh();
        const [first, second, third] = sampleReports(3, {tool}) as [Json, Json, Json];
        const invalid = sampleReport({tool, issue: ""});
        // 不合格的在前，也不占额度：第一份合格的仍是 recorded；之后额度用完。
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch([invalid, first, second]), {from}), [invalid, first, second])).toEqual(["invalid", "recorded", "deferred"]);
        const again = await submitIssues(site.process.url, sampleIssueBatch([first, invalid, third]), {from});
        expect(statusesOf(again, [first, invalid, third])).toEqual(["duplicate", "invalid", "deferred"]);
        expect(retryAfterOf(again)).toBeGreaterThanOrEqual(1);
        expect(await recordedIds(site.admin, tool)).toEqual([first.reportId as string]);
    });

    it("输出 13：额度按来源算：一个来源用完，别的来源照常 recorded", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const [a, b] = [fresh(), fresh()];
        const spent = sampleReports(2);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(spent), {from: a}), spent)).toEqual(["recorded", "deferred"]);
        const other = sampleReports(1);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(other), {from: b}), other)).toEqual(["recorded"]);
    });
});

describe("每小时报告额度为 5（协议输出 13）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_LIMIT: "5"});
    }, SETUP_TIMEOUT_MS);

    it("额度为 5 时一批 16 份得 5 份 recorded、11 份 deferred 且带 retryAfter；再来一批仍是 deferred；一个小时之后被 deferred 的用同一个编号再交得 recorded", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const tool = freshTool();
        const from = fresh();
        const first = sampleReports(16, {tool});
        const response = await submitIssues(site.process.url, sampleIssueBatch(first), {from});
        const statuses = statusesOf(response, first);
        expect(statuses).toEqual([...new Array<string>(5).fill("recorded"), ...new Array<string>(11).fill("deferred")]);
        const retryAfter = retryAfterOf(response);
        expect(Number.isInteger(retryAfter)).toBe(true);
        expect(retryAfter!).toBeGreaterThanOrEqual(1);
        expect(retryAfter!).toBeLessThanOrEqual(HOUR_MS / 1000);

        const second = sampleReports(16, {tool});
        const again = await submitIssues(site.process.url, sampleIssueBatch(second), {from});
        expect(statusesOf(again, second)).toEqual(new Array<string>(16).fill("deferred"));
        expect(retryAfterOf(again)).toBeGreaterThanOrEqual(1);
        expect(await recordedIds(site.admin, tool)).toHaveLength(5);

        await site.process.advanceClock(retryAfter! * 1000);
        const retried = first.slice(5, 10);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(retried), {from}), retried)).toEqual(new Array<string>(5).fill("recorded"));
        expect(await recordedIds(site.admin, tool)).toHaveLength(10);
    });

    it("重发已记入的编号不占额度：额度用完之后一批里已记入的仍得 duplicate、不合格的仍得 invalid，只有新的得 deferred", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        const spent = sampleReports(5);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(spent), {from}), spent)).toEqual(new Array<string>(5).fill("recorded"));
        const batch = [spent[0]!, sampleReport({issue: ""}), spent[4]!, sampleReport()];
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(batch), {from}), batch)).toEqual(["duplicate", "invalid", "duplicate", "deferred"]);
    });
});

describe("每小时报告额度的缺省值（site.feedback 配置表：每个来源每小时 60 份）", () => {
    it("缺省下同一个来源一小时里连交四批各 16 份：前 60 份 recorded，其余 4 份 deferred", async () => {
        // 起进程时去掉 `feedbackEnv` 放大的额度，回到被测程序的缺省值。
        const site = await startSite({NB_SITE_FEEDBACK_ISSUE_LIMIT: undefined});
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        const counts: Record<string, number> = {recorded: 0, deferred: 0};
        for (let batch = 0; batch < 4; batch += 1) {
            const reports = sampleReports(16);
            for (const status of statusesOf(await submitIssues(site.process.url, sampleIssueBatch(reports), {from}), reports)) counts[status] = (counts[status] ?? 0) + 1;
        }
        expect(counts).toEqual({recorded: 60, deferred: 4});
    }, SETUP_TIMEOUT_MS);
});

describe("校验的先后：收件端已满与请求额度用完时（协议输出 15）", () => {
    let site: Site;
    /** 请求额度（每 10 分钟 4 次）已经用完的来源。 */
    const EXHAUSTED = "198.51.100.77";
    let recorded: Json;

    beforeAll(async () => {
        // 报告表上限 1 份：记入第一份之后表就满了。
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_MAX_ROWS: "1", NB_SITE_FEEDBACK_ISSUE_POST_LIMIT: "4"});
        await toNextWindow(site.process, WINDOW_MS);
        recorded = sampleReport();
        const first = await submitIssues(site.process.url, sampleIssueBatch([recorded]), {from: fresh()});
        if (first.status !== 200) throw new Error(`fixture batch answered ${String(first.status)}`);
        // 用掉 EXHAUSTED 的 4 次请求：不论回什么，都占请求额度（含重发）。
        for (let index = 0; index < 4; index += 1) await submitIssues(site.process.url, sampleIssueBatch([sampleReport()]), {from: EXHAUSTED});
    }, SETUP_TIMEOUT_MS);

    interface Row {
        readonly name: string;
        readonly send: () => Promise<JsonResponse>;
        /** 只给 status 时只核对状态码与失败体的形状（Spec 没写死码的行）。 */
        readonly expected: {readonly status: number; readonly body?: unknown};
    }

    const big = "x".repeat(ISSUE_MAX_BYTES + 1);
    const post = (body: unknown, init: {readonly from?: string | null; readonly headers?: Record<string, string | null>} = {}) => submitIssues(site.process.url, body, {from: fresh(), ...init});
    const validBatch = () => sampleIssueBatch([sampleReport()]);

    // 每一行都放在“上一行没有拦下它”的位置：先判的条件满足时，后判的条件不论对错都不影响回应。
    const rows: readonly Row[] = [
        {name: "1 内容类型不对，又取不到来源地址、过大、不是 JSON：400", send: () => post(big, {from: null, headers: {"Content-Type": "text/plain"}}), expected: {status: 400}},
        {name: "2 请求额度用完，内容类型不对：400（先于 429）", send: () => post(validBatch(), {from: EXHAUSTED, headers: {"Content-Type": "text/plain"}}), expected: {status: 400}},
        {name: "3 取不到来源地址，请求体合格：503 unavailable", send: () => post(validBatch(), {from: null}), expected: {status: 503, body: {code: "unavailable"}}},
        {name: "4 取不到来源地址，请求体过大：503（先于 413）", send: () => post(big, {from: null}), expected: {status: 503, body: {code: "unavailable"}}},
        {name: "5 请求额度用完，请求体过大：429（先于 413）", send: () => post(big, {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "6 请求额度用完，外壳不合格：429（先于 400 invalid_batch）", send: () => post({format: 2, reports: []}, {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "7 请求额度用完，表已满、请求体合格：429（先于 storage_full）", send: () => post(validBatch(), {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "8 请求体过大，又不是 JSON：413（先于外壳）", send: () => post(big), expected: {status: 413, body: {code: "payload_too_large"}}},
        {name: "9 表已满，外壳不合格：400 invalid_batch（先于 storage_full）", send: () => post({format: 1, reports: []}), expected: {status: 400, body: {code: "invalid_batch", field: "reports"}}},
        {name: "10 表已满，整批合格：503 storage_full", send: () => post(validBatch()), expected: {status: 503, body: {code: "storage_full"}}},
        {name: "11 表已满，一批里全是已记入过的编号：503 storage_full（先于逐份的 duplicate）", send: () => post(sampleIssueBatch([recorded])), expected: {status: 503, body: {code: "storage_full"}}},
        {name: "12 表已满，一份不合格：503 storage_full（先于逐份的 invalid）", send: () => post(sampleIssueBatch([sampleReport({issue: ""})])), expected: {status: 503, body: {code: "storage_full"}}},
    ];

    for (const row of rows) {
        it(`输出 15：${row.name}`, async () => {
            const response = await row.send();
            if (response.status >= 400) expect(Value.Check(IngestErrorBody, response.body)).toBe(true);
            expect(row.expected.body === undefined ? {status: response.status} : outcome(response)).toEqual(row.expected);
        });
    }

    it("输出 22：storage_full 的 Retry-After 是 3600；429 的 Retry-After 是到这个来源的窗口结束还要等的整数秒（至多 600）", async () => {
        const full = await post(validBatch());
        expect([full.status, full.headers.get("Retry-After")]).toEqual([503, "3600"]);
        expectRateLimited(await post(validBatch(), {from: EXHAUSTED}), WINDOW_MS / 1000);
    });
});

describe("校验的先后：每小时额度用完时的逐份判定（协议输出 15）", () => {
    let site: Site;
    /** 每小时额度（1 份）已经用完的来源。 */
    const EXHAUSTED = "198.51.100.88";
    let known: Json;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_LIMIT: "1"});
        // 夹具与整张表落在同一个小时窗口里，否则额度中途重置会让“额度用完”的行变成 recorded。
        await toNextWindow(site.process, HOUR_MS);
        known = sampleReport();
        const first = await submitIssues(site.process.url, sampleIssueBatch([known]), {from: EXHAUSTED});
        if (statusesOf(first, [known])[0] !== "recorded") throw new Error("fixture report was not recorded");
    }, SETUP_TIMEOUT_MS);

    const post = (reports: readonly unknown[], from = EXHAUSTED) => submitIssues(site.process.url, sampleIssueBatch(reports), {from});

    /** 一行：这一批里每份报告的预期结果。 */
    const rows: readonly (readonly [name: string, reports: () => readonly unknown[], expected: readonly string[]])[] = [
        ["1 字段不合：invalid（不是 deferred）", () => [sampleReport({issue: ""})], ["invalid"]],
        ["2 已记入的编号带着改坏的内容重发：invalid（先于 duplicate）", () => [{...known, issue: ""}], ["invalid"]],
        ["3 已记入的编号原样重发：duplicate（先于 deferred，不占额度）", () => [known], ["duplicate"]],
        ["4 新的合格报告：deferred", () => [sampleReport()], ["deferred"]],
        ["5 一批里各种情形混在一起，各自标出", () => [sampleReport(), sampleReport({tool: ""}), known, sampleReport()], ["deferred", "invalid", "duplicate", "deferred"]],
    ];

    for (const [name, reports, expected] of rows) {
        it(`输出 15：额度已用完，${name}`, async () => {
            const sent = reports();
            const response = await post(sent);
            expect(statusesOf(response, sent)).toEqual([...expected]);
            if (expected.includes("deferred")) expect(retryAfterOf(response)).toBeGreaterThanOrEqual(1);
        });
    }

    it("输出 15：对照：另一个来源的额度没用，同样的新报告 recorded", async () => {
        const sent = [sampleReport()];
        expect(statusesOf(await post(sent, fresh()), sent)).toEqual(["recorded"]);
    });
});

describe("交报告的请求额度（协议输出 15，site.feedback 配置表）", () => {
    const LIMIT = 3;
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_POST_LIMIT: String(LIMIT)});
    }, SETUP_TIMEOUT_MS);

    it("每个来源每 10 分钟到额度之后整批得 429 与整数秒的 Retry-After，整批都没记入；额度含重发；别的来源不受影响；窗口过后恢复", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const tool = freshTool();
        const from = fresh();
        const first = sampleReport({tool});
        const statuses = [
            statusesOf(await submitIssues(site.process.url, sampleIssueBatch([first]), {from}), [first])[0],
            statusesOf(await submitIssues(site.process.url, sampleIssueBatch([first]), {from}), [first])[0],
            statusesOf(await submitIssues(site.process.url, sampleIssueBatch([first]), {from}), [first])[0],
        ];
        expect(statuses).toEqual(["recorded", "duplicate", "duplicate"]);

        const second = sampleReports(3, {tool});
        const limited = await submitIssues(site.process.url, sampleIssueBatch(second), {from});
        expectRateLimited(limited, WINDOW_MS / 1000);
        expect(await recordedIds(site.admin, tool)).toEqual([first.reportId as string]);
        const other = sampleReports(1, {tool});
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(other), {from: fresh()}), other)).toEqual(["recorded"]);

        await site.process.advanceClock(Number(limited.headers.get("Retry-After")) * 1000);
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch(second), {from}), second)).toEqual(["recorded", "recorded", "recorded"]);
    });
});

describe("收件端已满与恢复（协议输出 22，site.feedback 输出 21）", () => {
    it("份数上限：一批记到一半越过上限时照常记完（上限可被一批超出至多 16 份）；达到上限之后整批得 503 storage_full 与 Retry-After: 3600，不记入；删除之后低于上限即恢复", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_ISSUE_MAX_ROWS: "3"});
        const tool = freshTool();
        const from = fresh();
        const send = (reports: readonly unknown[]) => submitIssues(site.process.url, sampleIssueBatch(reports), {from});
        const seed = sampleReports(2, {tool});
        expect(statusesOf(await send(seed), seed)).toEqual(["recorded", "recorded"]);
        const over = sampleReports(16, {tool});
        expect(statusesOf(await send(over), over)).toEqual(new Array<string>(16).fill("recorded"));
        const used = (await usageOf(site.admin)).issues;
        expect({rows: used.rows, maxRows: used.maxRows}).toEqual({rows: 18, maxRows: 3});

        const blocked = await send(sampleReports(1, {tool}));
        expect({...failure(blocked), retryAfter: blocked.headers.get("Retry-After")}).toEqual({...rejected(503, "storage_full"), retryAfter: "3600"});
        expect(await recordedIds(site.admin, tool)).toHaveLength(18);

        // 删到 3 份（等于上限）还是满的；再删一份（2 份）才低于上限。
        const ids = [...seed, ...over].map((report) => report.reportId as string);
        for (const id of ids.slice(0, 15)) await site.admin.removeReport(id);
        expect(failure(await send(sampleReports(1, {tool})))).toEqual(rejected(503, "storage_full"));
        await site.admin.removeReport(ids[15]!);
        const resumed = sampleReports(1, {tool});
        expect(statusesOf(await send(resumed), resumed)).toEqual(["recorded"]);
    }, SETUP_TIMEOUT_MS);

    it("字节上限（1 MiB）：灌到收件端已满为止，满了之后得 503 storage_full，此时份数还远没到上限；按工具批量删除之后恢复（要发几十个请求，超出 200 毫秒）", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_ISSUE_MAX_MIB: "1"});
        const tool = freshTool();
        const from = fresh();
        const send = (reports: readonly unknown[]) => submitIssues(site.process.url, sampleIssueBatch(reports), {from});
        // 汉字在 UTF-8 里 3 字节，每份简述 500 个汉字约 1.5 KB；1 MiB 至多几百份，几十批就满。
        const text = "写".repeat(500);
        let full: JsonResponse | undefined;
        for (let batch = 0; batch < 200 && full === undefined; batch += 1) {
            const response = await send(sampleReports(16, {tool, issue: text}));
            if (response.status === 503) full = response;
            else expect(response.status).toBe(200);
        }
        expect(full).toBeDefined();
        expect({...failure(full!), retryAfter: full!.headers.get("Retry-After")}).toEqual({...rejected(503, "storage_full"), retryAfter: "3600"});
        const used = (await usageOf(site.admin)).issues;
        expect(used.maxBytes).toBe(1_048_576);
        expect(used.bytes).toBeGreaterThan(used.maxBytes / 2);
        expect(used.rows).toBeLessThan(used.maxRows);

        const removed = await site.admin.request("POST", adminPath("reportsDelete"), {body: {tool}});
        expect(removed.status).toBe(200);
        const resumed = sampleReports(1, {tool});
        expect(statusesOf(await send(resumed), resumed)).toEqual(["recorded"]);
    }, SETUP_TIMEOUT_MS);
});

describe("凭据、跨域与来源地址（协议输出 20；site.feedback 输出 19）", () => {
    /** 可信代理转发来的来源地址，几种写法：IPv4 本身、IPv4 映射的 IPv6 两种写法；另有一个 IPv6 来源。 */
    const SOURCE = "203.0.113.77";
    const MAPPED = "::ffff:203.0.113.77";
    const MAPPED_HEX = "::ffff:cb00:714d";
    const SOURCE_V6 = "2001:db8:77::77";
    const NEEDLES = [SOURCE, MAPPED, MAPPED_HEX, "cb00:714d", SOURCE_V6, "2001:db8:77:"];
    const COOKIE = "nbCookieValue-Qz81Lm";
    const CREDENTIAL = "nbBearerValue-Wx52Kp";
    const LIMIT = 5;

    let site: Site;
    let responses: Record<string, JsonResponse>;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_ISSUE_POST_LIMIT: String(LIMIT)});
        const from = (address: string) => ({from: address});
        responses = {
            recorded: await submitIssues(site.process.url, sampleIssueBatch(), from(SOURCE)),
            invalidReport: await submitIssues(site.process.url, sampleIssueBatch([sampleReport({issue: ""})]), from(MAPPED)),
            invalidBatch: await submitIssues(site.process.url, sampleIssueBatch([sampleReport()], {extra: 1}), from(MAPPED)),
            tooLarge: await submitIssues(site.process.url, "x".repeat(ISSUE_MAX_BYTES + 1), from(MAPPED_HEX)),
            // 前四个是同一个来源的几种写法，再加一个带凭据的合格请求，额度 5 用完。
            credentials: await submitIssues(site.process.url, sampleIssueBatch(), {from: SOURCE, headers: {Cookie: `session=${COOKIE}`, Authorization: `Bearer ${CREDENTIAL}`}}),
            limited: await submitIssues(site.process.url, sampleIssueBatch(), from(MAPPED)),
            // 对端是可信代理而没给转发头：取不到来源地址。
            noForwarded: await submitIssues(site.process.url, sampleIssueBatch(), {from: null}),
        };
        // 另一个 IPv6 来源取一次，记入的来源里也要没有它。
        await submitIssues(site.process.url, sampleIssueBatch(), from(SOURCE_V6));
        // 停掉进程再看：输出收齐、库文件与日志文件都已落盘。
        await site.process.stop();
    }, SETUP_TIMEOUT_MS);

    it("可信代理转发的来源照常限流（同一个地址的几种写法算同一个来源）；带 Cookie 与 Authorization 的请求照常处理", () => {
        expect(Object.fromEntries(Object.entries(responses).map(([name, response]) => [name, response.status]))).toEqual({
            recorded: 200,
            invalidReport: 200,
            invalidBatch: 400,
            tooLarge: 413,
            credentials: 200,
            limited: 429,
            noForwarded: 503,
        });
    });

    it("记入、拒收、过大、限流、取不到来源之后，进程的输出与数据目录的文件里找不到来源地址的任何写法，也没有 Cookie 与 Authorization 的内容", () => {
        const places = (needle: string): string[] => [
            ...(site.process.stdout().includes(needle) ? ["stdout"] : []),
            ...(site.process.stderr().includes(needle) ? ["stderr"] : []),
            ...dataFilesContaining(site.dataDir, needle),
        ];
        for (const needle of [...NEEDLES, COOKIE, CREDENTIAL]) expect({needle, found: places(needle)}).toEqual({needle, found: []});
    });
});

describe("不回应跨域预检、答卷地址的回应不变（协议输入一节，site.feedback 实现注记）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("protocol 输入一节：报告的地址不回应跨域预检，不回跨域头", async () => {
        const preflight = await fetch(new URL("feedback/v1/issues", site.process.url), {
            method: "OPTIONS",
            headers: {Host: FEEDBACK_INGEST_HOST, Origin: "https://example.test", "Access-Control-Request-Method": "POST", "X-Forwarded-For": "198.51.100.10"},
        });
        await preflight.arrayBuffer();
        expect(preflight.status).toBeGreaterThanOrEqual(400);
        expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });

    it("答卷地址的回应不变：不合格的答卷仍是 400 invalid_response 与 field，内容类型不对时 field 为 null；不会变成 invalid_batch 或 invalid_message", async () => {
        const body = {responseId: newResponseId(), answers: sampleAnswers()};
        expect(failure(await submitResponse(site.process.url, body, {from: fresh()}))).toEqual({status: 400, body: {code: "invalid_response", field: "surveyId"}});
        expect(failure(await submitResponse(site.process.url, body, {from: fresh(), headers: {"Content-Type": "text/plain"}}))).toEqual({status: 400, body: {code: "invalid_response", field: null}});
    });
});

describe("文件里不留被删除的报告（协议输出 19，site.feedback 输出 20 与副作用一节）", () => {
    it("管理员删掉一份报告之后，purge 之后库文件里找不到它的简述与编号，别的报告还在；purge 不删没被删除的报告", async () => {
        const site = await startSite();
        const tool = freshTool();
        const kept = sampleReport({tool, issue: `nbKept-${newResponseId()}`});
        const gone = sampleReport({tool, issue: `nbGone-${newResponseId()}`});
        expect(statusesOf(await submitIssues(site.process.url, sampleIssueBatch([kept, gone]), {from: fresh()}), [kept, gone])).toEqual(["recorded", "recorded"]);
        expect(dataFilesContaining(site.dataDir, gone.issue as string)).not.toEqual([]);

        await site.admin.removeReport(gone.reportId as string);
        expect((await site.process.runJob("feedback", "purge")).status).toBe(200);
        expect(dataFilesContaining(site.dataDir, gone.issue as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, gone.reportId as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, kept.issue as string)).not.toEqual([]);
        expect(await recordedIds(site.admin, tool)).toEqual([kept.reportId as string]);
    }, SETUP_TIMEOUT_MS);
});
