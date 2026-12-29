/**
 * 反馈模块管理接口的黑盒合同：docs/specs/site/feedback.md 的接口表、输出 1 到 5、7、8、14、15、配置表与验收 1、6 里管理接口的那一半
 * （输出 16 到 18 是管理面板，不在这里）。起真实的 `nb-site` 进程，只经 HTTP 与命令行看它；断言只用 Spec 写明的状态码、码、字段，
 * 响应的形状用合同包导出的 schema 核对。权限用真实的账号模块：管理员由 `create-admin` 命令建，普通用户经注册建。
 *
 * 应用用的两个地址在 `feedback-ingest.test.ts`；这里只把“交答卷”当作造数据的手段，用来看汇总与逐份答卷。
 * 随时间变化的行为（问卷到期、发布时刻之后 90 天的上界）经测试控制入口拨时钟；拨过的时间只往前走，每个用例从 `advanceClock`
 * 返回的当前时间算期望值。每一组各起自己的进程。
 *
 * 报告与反馈的管理接口（planned：接口表的 reports、reports/summary、reports/:reportId、reports/delete、messages、messages/:messageId、usage，
 * 输出 19 到 23、验收 7、8 的管理接口一半与配置表里报告、反馈的八个变量）在文件后半几组：造数据用应用的两个新地址（`submitIssues`、
 * `submitMessage`），它们自己的合同在 `feedback-issues.test.ts`、`feedback-messages.test.ts`。服务端日不同的数据靠 `advanceClock` 拨过一天造出。
 * 这些组里 Spec 没写死、因而放宽或只断言到 Spec 为止的地方：删除（`DELETE reports/:reportId` 与 `DELETE messages/:messageId`）成功的响应体按
 * `site.accounts` 输出 22 核对是 `{}`；删除或改已读一份不存在的编号回 `not_found` 是从问卷那一行推出的，不是新接口的明文；`anchor` 的 `d` 前缀出自
 * 计划（t11 plan/site.md S1），合同只把它当不透明的串；按工具汇总里份数打平时的先后没写，造数据时避开平局；
 * 备份里有报告与反馈在 `operations.test.ts`。
 *
 * Spec 没写、本文件因此没有断言的地方（只断言 Spec 写明的部分）：
 * - 新建草稿、发布、关闭、删除、改截止时刻的成功响应体（只断言状态码 200；关闭与删除另按 `site.accounts` 输出 22 核对是 `{}`）；
 * - 发布一份不是草稿的问卷回哪个码（只断言 409）；请求体超过 128 KiB 回什么码。
 *
 * 本文件测不到、在别处的：
 * - 账号模块不可用时回 `unavailable`、写入前身份被撤销：要让账号库不可读、或在两步之间插入动作，在反馈包的 `src/admin.test.ts`（七个改状态的路由逐个测）。
 * - 同一份问卷上并发的两个管理操作按到达先后生效：只测“先关闭后 PATCH”“先删除后任何操作”的串行形式；并发交错没有用例（反馈包的 `src/admin.test.ts` 只测写入前再问身份）。
 * - 备份里去掉逐份答卷：在 `operations.test.ts`。
 *
 * 时间预算：起进程、建账号、登录放在各组的 `beforeAll` 里；用例只发请求。
 */

import {beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    AdminErrorBody,
    Anchor,
    CLOSES_WITHIN_DAYS,
    DeleteReportsResponse,
    EmptyResponse,
    MAX_PUBLISHED,
    MessageListResponse,
    REPORT_EXPORT_LIMIT,
    ReportExportResponse,
    ReportListResponse,
    ReportSummary,
    ResponseListResponse,
    SurveyDetail,
    SurveyListResponse,
    SurveyResults,
    TEXT_BUDGET,
    UsageResponse,
    type AdminSurveyItem,
} from "@notnotype/nb-site-feedback-contract";
import {IDENTITY_PATHS, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";

import {
    adminPath,
    feedbackAdmin,
    feedbackEnv,
    fetchSurveys,
    newResponseId,
    sampleAnswers,
    sampleEnvironment,
    sampleMessage,
    sampleIssueBatch,
    sampleReport,
    sampleResponse,
    sampleSurvey,
    signInFeedbackAdmin,
    submitIssues,
    submitMessage,
    submitResponse,
    utcDate,
    utcSecond,
    type FeedbackAdmin,
    type Json,
} from "./testing/feedback";
import {dataFilesContaining} from "./testing/files";
import {cookieJar, createAdmin, identityRequest, type CookieJar} from "./testing/identity";
import {useSiteSandbox, type Env, type JsonResponse, type SiteProcess} from "./testing/site";

/** 日期筛选的字段名。写成模板字符串：合同测试的导入边界按文字扫描，`"from"` 紧跟引号会被当成导入的开头（boundary.test.ts）。 */
const FROM_FIELD = `from`;

const sandbox = useSiteSandbox("nb-site-contract-tests feedback-admin.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const PASSWORD = "feedback-PW-k4Tn83";
const MEMBER_PASSWORD = "member-PW-h2Js60";
const TERMS_VERSION = "2026-11-20";
const ADMIN_SOURCE = "192.0.2.1";

const DAY_MS = 86_400_000;

interface Site {
    readonly process: SiteProcess;
    readonly dataDir: string;
    readonly admin: FeedbackAdmin;
}

async function startSite(env: Env = {}): Promise<Site> {
    const dataDir = await sandbox.dataDir();
    await createAdmin(sandbox, dataDir, ["editor"], PASSWORD);
    const process = await sandbox.start({dataDir, env: feedbackEnv(env)});
    return {process, dataDir, admin: await signInFeedbackAdmin(process.url, "editor", PASSWORD, ADMIN_SOURCE)};
}

function serverNow(site: SiteProcess): Promise<number> {
    return site.advanceClock(1);
}

function outcome(response: {readonly status: number; readonly body: unknown}): {readonly status: number; readonly body: unknown} {
    return {status: response.status, body: response.body};
}

/** 失败的回应：先核对响应体的形状（`site.accounts` 输出 22），再给出状态码与响应体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(AdminErrorBody, response.body)).toBe(true);
    return outcome(response);
}

const error = (status: number, code: string) => ({status, body: {error: {code}}});

/** 一个 `validation_failed` 的回应带的 `fields`；回应不是它时让用例失败。 */
function validationFields(response: JsonResponse): string[] {
    expect(failure(response)).toMatchObject({status: 400, body: {error: {code: "validation_failed"}}});
    return (response.body as {readonly error: {readonly fields: string[]}}).error.fields;
}

async function ok<T>(response: JsonResponse, valid: (body: unknown) => boolean): Promise<T> {
    expect({status: response.status, valid: valid(response.body)}).toEqual({status: 200, valid: true});
    return response.body as T;
}

async function detailOf(admin: FeedbackAdmin, id: string): Promise<SurveyDetail> {
    return ok<SurveyDetail>(await admin.detail(id), (body) => Value.Check(SurveyDetail, body));
}

async function listSurveys(admin: FeedbackAdmin, query = ""): Promise<SurveyListResponse> {
    return ok<SurveyListResponse>(await admin.request("GET", adminPath("surveys"), {query}), (body) => Value.Check(SurveyListResponse, body));
}

async function listResponses(admin: FeedbackAdmin, id: string, query = ""): Promise<ResponseListResponse> {
    return ok<ResponseListResponse>(await admin.responses(id, query), (body) => Value.Check(ResponseListResponse, body));
}

async function resultsOf(admin: FeedbackAdmin, id: string): Promise<SurveyResults> {
    return ok<SurveyResults>(await admin.results(id), (body) => Value.Check(SurveyResults, body));
}

/** 一道题某个取值的次数；汇总里没有这一项当作 0。 */
function countOf(results: SurveyResults, question: string, choice: string): number {
    return results.questions.find((item) => item.id === question)?.counts[choice] ?? 0;
}

function answeredOf(results: SurveyResults, question: string): number {
    return results.questions.find((item) => item.id === question)?.answered ?? 0;
}

/** 草稿的 `revision`。 */
async function revisionOf(admin: FeedbackAdmin, id: string): Promise<number> {
    return (await detailOf(admin, id)).revision;
}

describe("权限与来源头（输出 1）", () => {
    let site: Site;
    let member: FeedbackAdmin;
    let publishedId: string;
    let draftId: string;
    let recordedResponseId: string;

    beforeAll(async () => {
        site = await startSite();
        publishedId = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        draftId = await site.admin.create(sampleSurvey(await serverNow(site.process)));
        const response = sampleResponse(publishedId);
        recordedResponseId = response.responseId as string;
        expect((await submitResponse(site.process.url, response)).status).toBe(201);

        // 普通用户：经注册建出来（合同里能建普通账号的只有注册）；发注册码要账号模块的管理员先补交同意。
        const consent = await identityRequest(site.process.url, IDENTITY_PATHS.meConsent, {method: "POST", from: ADMIN_SOURCE, jar: site.admin.jar, body: {termsVersion: TERMS_VERSION, overseasStorage: true}});
        if (consent.status !== 200) throw new Error(`the admin could not consent: ${String(consent.status)}`);
        const issued = await identityRequest(site.process.url, IDENTITY_PATHS.adminRegistrationCodes, {method: "POST", from: ADMIN_SOURCE, jar: site.admin.jar, body: {maxUses: 1}});
        const jar: CookieJar = cookieJar();
        const registered = await identityRequest(site.process.url, IDENTITY_PATHS.register, {
            method: "POST",
            from: "192.0.2.2",
            jar,
            body: {username: "plain", email: "plain@example.com", password: MEMBER_PASSWORD, registrationCode: (issued.body as RegistrationCodeItem).code, termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        if (registered.status !== 200) throw new Error(`registering the member answered ${String(registered.status)}`);
        member = feedbackAdmin(site.process.url, jar, "192.0.2.2");
    }, SETUP_TIMEOUT_MS);

    /** 接口表的每一项：方法、路径与一个能通过校验的请求体。打在真实存在的问卷上，不让“没有这份问卷”盖住权限。 */
    function endpoints(): readonly (readonly [name: string, method: string, path: string, body: unknown])[] {
        return [
            ["GET surveys", "GET", adminPath("surveys"), undefined],
            ["POST surveys", "POST", adminPath("surveys"), {}],
            ["GET surveys/:id", "GET", adminPath("survey", {id: draftId}), undefined],
            ["PUT surveys/:id", "PUT", adminPath("survey", {id: draftId}), {revision: 1}],
            ["POST surveys/:id/publish", "POST", adminPath("publish", {id: draftId}), {revision: 1}],
            ["PATCH surveys/:id", "PATCH", adminPath("survey", {id: publishedId}), {maxResponses: 10}],
            ["POST surveys/:id/close", "POST", adminPath("close", {id: publishedId}), undefined],
            ["DELETE surveys/:id", "DELETE", adminPath("survey", {id: publishedId}), undefined],
            ["GET surveys/:id/results", "GET", adminPath("results", {id: publishedId}), undefined],
            ["GET surveys/:id/responses", "GET", adminPath("responses", {id: publishedId}), undefined],
            ["DELETE surveys/:id/responses/:responseId", "DELETE", adminPath("response", {id: publishedId, responseId: recordedResponseId}), undefined],
        ];
    }

    it("没有登录：接口表里每一项都得 401 unauthenticated，什么都没有改", async () => {
        const before = await listSurveys(site.admin);
        for (const [name, method, path, body] of endpoints()) {
            const response = await site.admin.request(method, path, {jar: null, ...(body === undefined ? {} : {body})});
            expect({name, ...failure(response)}).toEqual({name, ...error(401, "unauthenticated")});
        }
        expect((await listSurveys(site.admin)).total).toBe(before.total);
        expect((await detailOf(site.admin, publishedId)).state).toBe("published");
        expect((await listResponses(site.admin, publishedId)).total).toBe(1);
    });

    it("不是管理员的会话：接口表里每一项都得 403 forbidden，什么都没有改", async () => {
        const before = await listSurveys(site.admin);
        for (const [name, method, path, body] of endpoints()) {
            const response = await member.request(method, path, body === undefined ? {} : {body});
            expect({name, ...failure(response)}).toEqual({name, ...error(403, "forbidden")});
        }
        expect((await listSurveys(site.admin)).total).toBe(before.total);
        expect((await detailOf(site.admin, publishedId)).state).toBe("published");
        expect((await listResponses(site.admin, publishedId)).total).toBe(1);
    });

    it("管理员的会话：只读接口都得 200，应用的两个地址不受权限影响", async () => {
        for (const [name, method, path] of endpoints().filter(([, method]) => method === "GET")) {
            expect({name, status: (await site.admin.request(method, path)).status}).toEqual({name, status: 200});
        }
        expect((await fetchSurveys(site.process.url)).status).toBe(200);
    });

    it("改状态的请求来源头不对（没带、或不是站点地址）得 403 forbidden_origin，什么都没有改；读的请求不看来源头", async () => {
        const before = await listSurveys(site.admin);
        const changing = endpoints().filter(([, method]) => method !== "GET");
        for (const origin of [null, "https://evil.test"]) {
            for (const [name, method, path, body] of changing) {
                const response = await site.admin.request(method, path, {headers: {Origin: origin}, ...(body === undefined ? {} : {body})});
                expect({name, origin, ...failure(response)}).toEqual({name, origin, ...error(403, "forbidden_origin")});
            }
        }
        expect((await listSurveys(site.admin)).total).toBe(before.total);
        expect((await detailOf(site.admin, publishedId)).state).toBe("published");
        const read = await site.admin.request("GET", adminPath("surveys"), {headers: {Origin: null}});
        expect(read.status).toBe(200);
    });

    it("响应都带 Cache-Control: no-store，成功与失败一样", async () => {
        const success = await site.admin.request("GET", adminPath("surveys"));
        const failed = await site.admin.request("GET", adminPath("surveys"), {jar: null});
        expect([success.headers.get("Cache-Control"), failed.headers.get("Cache-Control")]).toEqual(["no-store", "no-store"]);
    });
});

describe("新建、替换与草稿的版本（接口表，输出 15）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("POST surveys 不带请求体得一份空草稿：回编号，详情里是草稿、标题与题目都是空的，答卷上限取缺省的 5000", async () => {
        const created = await site.admin.request("POST", adminPath("surveys"));
        expect(created.status).toBe(200);
        const id = (created.body as {readonly id: string}).id;
        expect(id).toMatch(/^[a-z0-9-]{1,64}$/u);

        const detail = await detailOf(site.admin, id);
        expect(detail).toMatchObject({id, state: "draft", title: "", questions: [], closesAt: null, responseCount: 0, maxResponses: 5000, publishedAt: null, endedAt: null, responsesDeletedAt: null, responsesRetainUntil: null});
    });

    it("POST surveys 带内容：详情把内容原样给回来；两次新建的编号不同", async () => {
        const content = sampleSurvey(await serverNow(site.process), {audience: {os: ["linux", "macos"], appVersion: {min: "0.16.0"}}});
        const first = await site.admin.create(content);
        const second = await site.admin.create(content);
        expect(first).not.toBe(second);
        const detail = await detailOf(site.admin, first);
        const {title, intro, closesAt, audience, questions} = detail;
        expect({title, intro, closesAt, audience, questions} as unknown).toEqual({title: content.title, intro: content.intro, closesAt: content.closesAt, audience: content.audience, questions: content.questions});
    });

    it("草稿只按上界与写法校验：空标题、0 道题、只有 1 个选项的单选、没有截止时刻都能存", async () => {
        const content: Json = {
            title: "",
            intro: "",
            closesAt: null,
            audience: {},
            questions: [{id: "only", kind: "single", prompt: "", required: false, options: [{id: "a", label: ""}]}],
        };
        const id = await site.admin.create(content);
        const detail = await detailOf(site.admin, id);
        expect({title: detail.title, questions: detail.questions} as unknown).toEqual({title: "", questions: content.questions});
    });

    it("草稿超过上界、写法不对时得 validation_failed，fields 里有出问题的字段，不留下草稿", async () => {
        const before = (await listSurveys(site.admin)).total;
        const now = await serverNow(site.process);
        const question = (id: string) => ({id, kind: "text", prompt: "说说", required: false, maxLength: 2000});
        const cases: readonly (readonly [string, Json, string])[] = [
            ["标题 81 个码点", sampleSurvey(now, {title: "𝄞".repeat(81)}), "title"],
            ["说明 1001 个字符", sampleSurvey(now, {intro: "a".repeat(1001)}), "intro"],
            ["21 道题", sampleSurvey(now, {questions: Array.from({length: 21}, (_, index) => question(`q${String(index)}`))}), "questions"],
            ["题目编号重复", sampleSurvey(now, {questions: [question("same"), question("same")]}), "questions"],
            ["题目编号含大写", sampleSurvey(now, {questions: [question("Bad")]}), "questions.0.id"],
            ["文字题的 maxLength 合计超过 6000", sampleSurvey(now, {questions: Array.from({length: Math.ceil(TEXT_BUDGET / 2000) + 1}, (_, index) => question(`t${String(index)}`))}), "questions"],
            ["选项 11 个", sampleSurvey(now, {questions: [{id: "pick", kind: "single", prompt: "选", required: false, options: Array.from({length: 11}, (_, index) => ({id: `o${String(index)}`, label: "x"}))}]}), "questions.0.options"],
            ["选项编号重复", sampleSurvey(now, {questions: [{id: "pick", kind: "single", prompt: "选", required: false, options: [{id: "a", label: "甲"}, {id: "a", label: "乙"}]}]}), "questions.0.options"],
            ["截止时刻带小数秒", sampleSurvey(now, {closesAt: "2030-01-01T00:00:00.000Z"}), "closesAt"],
            ["不认识的字段", sampleSurvey(now, {extra: 1}), "extra"],
        ];
        for (const [name, content, field] of cases) {
            const response = await site.admin.request("POST", adminPath("surveys"), {body: content});
            const fields = validationFields(response);
            expect({name, hasField: fields.some((item) => item === field || item.startsWith(`${field}.`))}).toEqual({name, hasField: true});
        }
        expect((await listSurveys(site.admin)).total).toBe(before);
    });

    it("PUT 整份替换草稿并回新的 revision（比读到的大 1）；详情是替换后的内容，旧内容里没有的键没留下", async () => {
        const now = await serverNow(site.process);
        const id = await site.admin.create(sampleSurvey(now, {audience: {os: ["windows"]}}));
        const revision = await revisionOf(site.admin, id);
        const replacement = sampleSurvey(now, {title: "换过的标题", audience: {}, questions: [sampleSurvey(now).questions].flat().slice(0, 1)});
        const replaced = await site.admin.request("PUT", adminPath("survey", {id}), {body: {...replacement, revision}});
        expect(replaced.status).toBe(200);
        expect(replaced.body).toEqual({revision: revision + 1});

        const detail = await detailOf(site.admin, id);
        expect({revision: detail.revision, title: detail.title, audience: detail.audience, questions: detail.questions.length}).toEqual({revision: revision + 1, title: "换过的标题", audience: {}, questions: 1});
    });

    it("输出 15：PUT 带的 revision 不是现在的版本得 409 stale_revision，不改动；不带 revision 得 validation_failed", async () => {
        const now = await serverNow(site.process);
        const id = await site.admin.create(sampleSurvey(now, {title: "原样"}));
        const revision = await revisionOf(site.admin, id);
        const stale = await site.admin.request("PUT", adminPath("survey", {id}), {body: {...sampleSurvey(now, {title: "旧页面的"}), revision: revision + 5}});
        expect(failure(stale)).toEqual(error(409, "stale_revision"));
        const missing = await site.admin.request("PUT", adminPath("survey", {id}), {body: sampleSurvey(now, {title: "没带版本"})});
        expect(validationFields(missing)).toContain("revision");

        const detail = await detailOf(site.admin, id);
        expect({title: detail.title, revision: detail.revision}).toEqual({title: "原样", revision});
        // 版本每改一次加一：用刚回的版本再改一次，成功。
        const again = await site.admin.request("PUT", adminPath("survey", {id}), {body: {...sampleSurvey(now, {title: "第二次"}), revision}});
        expect(again.body).toEqual({revision: revision + 1});
        const afterStale = await site.admin.request("PUT", adminPath("survey", {id}), {body: {...sampleSurvey(now, {title: "第三次"}), revision}});
        expect(failure(afterStale)).toEqual(error(409, "stale_revision"));
    });

    it("输出 15：发布带的 revision 不是现在的版本得 409 stale_revision，问卷仍是草稿；用现在的版本才发得出去", async () => {
        const id = await site.admin.create(sampleSurvey(await serverNow(site.process)));
        const revision = await revisionOf(site.admin, id);
        const stale = await site.admin.request("POST", adminPath("publish", {id}), {body: {revision: revision + 1}});
        expect(failure(stale)).toEqual(error(409, "stale_revision"));
        expect((await detailOf(site.admin, id)).state).toBe("draft");
        const published = await site.admin.request("POST", adminPath("publish", {id}), {body: {revision}});
        expect(published.status).toBe(200);
        expect((await detailOf(site.admin, id)).state).toBe("published");
    });

    it("没有这份问卷得 404 not_found：读、替换、发布、改、关闭、删除、汇总、逐份答卷都一样", async () => {
        const id = "never-existed";
        const requests: readonly (readonly [string, string, unknown])[] = [
            ["GET", adminPath("survey", {id}), undefined],
            ["PUT", adminPath("survey", {id}), {revision: 1}],
            ["POST", adminPath("publish", {id}), {revision: 1}],
            ["PATCH", adminPath("survey", {id}), {maxResponses: 5}],
            ["POST", adminPath("close", {id}), undefined],
            ["DELETE", adminPath("survey", {id}), undefined],
            ["GET", adminPath("results", {id}), undefined],
            ["GET", adminPath("responses", {id}), undefined],
            ["DELETE", adminPath("response", {id, responseId: newResponseId()}), undefined],
        ];
        for (const [method, path, body] of requests) {
            expect({method, path, ...failure(await site.admin.request(method, path, body === undefined ? {} : {body}))}).toEqual({method, path, ...error(404, "not_found")});
        }
    });
});

describe("发布（输出 2、3，状态表）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    // 一组共用一个进程，同时已发布的至多 5 份：每条用例前清空，用例之间不靠先后。
    beforeEach(async () => {
        await site.admin.removeAll();
    });

    async function draftWith(overrides: Json): Promise<string> {
        return site.admin.create(sampleSurvey(await serverNow(site.process), overrides));
    }

    async function publishResponse(id: string): Promise<JsonResponse> {
        return site.admin.request("POST", adminPath("publish", {id}), {body: {revision: await revisionOf(site.admin, id)}});
    }

    it("发布时按问卷格式完整校验：至少 1 道题、有截止时刻、标题与题干不空、单选至少 2 个选项；回 validation_failed 带全部出问题的字段，问卷仍是草稿", async () => {
        const id = await site.admin.create({
            title: "",
            intro: "",
            closesAt: null,
            audience: {},
            questions: [{id: "q", kind: "single", prompt: "", required: true, options: [{id: "a", label: "甲"}]}],
        });
        const fields = validationFields(await publishResponse(id));
        for (const field of ["title", "closesAt", "questions.0.prompt", "questions.0.options"]) expect({field, listed: fields.includes(field)}).toEqual({field, listed: true});
        expect((await detailOf(site.admin, id)).state).toBe("draft");

        const noQuestions = await draftWith({questions: []});
        expect(validationFields(await publishResponse(noQuestions))).toContain("questions");
    });

    it("截止时刻要晚于此刻、不晚于此刻之后 90 天：已过、等于此刻、91 天后都不能发布；89 天后可以", async () => {
        const now = await serverNow(site.process);
        for (const closesAt of [utcSecond(now - 60_000), utcSecond(now + (CLOSES_WITHIN_DAYS + 1) * DAY_MS)]) {
            const id = await draftWith({closesAt});
            expect({closesAt, fields: validationFields(await publishResponse(id))}).toEqual({closesAt, fields: ["closesAt"]});
            expect((await detailOf(site.admin, id)).state).toBe("draft");
        }
        const ok89 = await draftWith({closesAt: utcSecond(now + (CLOSES_WITHIN_DAYS - 1) * DAY_MS)});
        expect((await publishResponse(ok89)).status).toBe(200);
    });

    it("发布之后详情是已发布、有发布时刻，列表里状态与截止时刻对得上；答卷上限与份数照实给出", async () => {
        const now = await serverNow(site.process);
        const content = sampleSurvey(now);
        const id = await site.admin.createPublished(content);
        const detail = await detailOf(site.admin, id);
        expect(detail).toMatchObject({state: "published", closesAt: content.closesAt, responseCount: 0, maxResponses: 5000, endedAt: null});
        expect(Date.parse(detail.publishedAt as string)).toBeGreaterThanOrEqual(now);
        const item = (await listSurveys(site.admin, "?pageSize=100")).items.find((entry) => entry.id === id);
        expect(item).toMatchObject({title: content.title, state: "published", closesAt: content.closesAt, endedAt: null, responseCount: 0, maxResponses: 5000});
    });

    it("只有草稿能发布：已发布与已关闭的问卷再发布得 409，状态不变", async () => {
        const published = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const closed = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        await site.admin.close(closed);
        for (const [id, state] of [[published, "published"], [closed, "closed"]] as const) {
            const response = await site.admin.request("POST", adminPath("publish", {id}), {body: {revision: 1}});
            expect({id, ...failure(response)}).toMatchObject({id, status: 409});
            expect((await detailOf(site.admin, id)).state).toBe(state);
        }
    });

    it("输出 2：已发布且没结束的问卷已有 5 份时再发布得 409 too_many_published；关闭一份、或有一份到期之后又能发布；publishedActive 与列表的 counts 对得上", async () => {
        const first = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const second = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const expiring = await site.admin.createPublished(sampleSurvey(await serverNow(site.process), {closesAt: utcSecond((await serverNow(site.process)) + 3_600_000)}));
        const rest = [await publishSampleDraft(), await publishSampleDraft()];
        expect(rest).toHaveLength(2);
        expect(MAX_PUBLISHED).toBe(5);

        const sixth = await draftWith({});
        expect(failure(await publishResponse(sixth))).toEqual(error(409, "too_many_published"));
        expect((await detailOf(site.admin, sixth)).state).toBe("draft");
        expect((await detailOf(site.admin, first)).publishedActive).toBe(5);
        expect((await listSurveys(site.admin)).counts.publishedActive).toBe(5);

        await site.admin.close(first);
        expect((await listSurveys(site.admin)).counts.publishedActive).toBe(4);
        expect((await publishResponse(sixth)).status).toBe(200);
        expect(failure(await publishResponse(await draftWith({})))).toEqual(error(409, "too_many_published"));

        // 到期的也不再占名额。
        await site.process.advanceClock(2 * 3_600_000);
        expect((await detailOf(site.admin, expiring)).state).toBe("closed");
        expect((await listSurveys(site.admin)).counts.publishedActive).toBe(4);
        expect((await publishResponse(await draftWith({}))).status).toBe(200);
        expect(second).toBeTruthy();
    });

    async function publishSampleDraft(): Promise<string> {
        return site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
    }
});

describe("发布之后改截止时刻与上限、关闭、删除（输出 3、4、5）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    // 一组共用一个进程，同时已发布的至多 5 份：每条用例前清空，用例之间不靠先后。
    beforeEach(async () => {
        await site.admin.removeAll();
    });

    it("输出 3：已发布与已关闭的问卷 PUT 得 409 not_draft，内容不变", async () => {
        const now = await serverNow(site.process);
        const published = await site.admin.createPublished(sampleSurvey(now, {title: "发布的"}));
        const closed = await site.admin.createPublished(sampleSurvey(now, {title: "关闭的"}));
        await site.admin.close(closed);
        for (const id of [published, closed]) {
            const response = await site.admin.request("PUT", adminPath("survey", {id}), {body: {...sampleSurvey(now, {title: "想改的"}), revision: 1}});
            expect({id, ...failure(response)}).toEqual({id, ...error(409, "not_draft")});
        }
        expect((await detailOf(site.admin, published)).title).toBe("发布的");
        expect((await detailOf(site.admin, closed)).title).toBe("关闭的");
    });

    it("输出 3：PATCH 改已发布问卷的截止时刻：晚于此刻、不晚于发布时刻之后 90 天（不是此刻之后）；改完应用取到的清单里也变了", async () => {
        const published = await serverNow(site.process);
        const id = await site.admin.createPublished(sampleSurvey(published, {closesAt: utcSecond(published + 60 * DAY_MS)}));
        const later = utcSecond(published + 80 * DAY_MS);
        expect((await site.admin.request("PATCH", adminPath("survey", {id}), {body: {closesAt: later}})).status).toBe(200);
        expect((await detailOf(site.admin, id)).closesAt).toBe(later);
        const listed = (await fetchSurveys(site.process.url)).body as {readonly surveys: readonly {readonly id: string; readonly closesAt: string}[]};
        expect(listed.surveys.find((survey) => survey.id === id)?.closesAt).toBe(later);

        // 拨过 20 天：此刻之后 90 天会是发布之后第 110 天，但上界仍按发布时刻算。不拨更久：管理员的会话会过期，
        // 这一组后面的用例都成了 401。
        await site.process.advanceClock(20 * DAY_MS);
        const now = await serverNow(site.process);
        const beyond = utcSecond(published + (CLOSES_WITHIN_DAYS + 1) * DAY_MS);
        const within = utcSecond(published + (CLOSES_WITHIN_DAYS - 1) * DAY_MS);
        expect(Date.parse(beyond)).toBeLessThan(now + CLOSES_WITHIN_DAYS * DAY_MS);
        expect(validationFields(await site.admin.request("PATCH", adminPath("survey", {id}), {body: {closesAt: beyond}}))).toEqual(["closesAt"]);
        expect(validationFields(await site.admin.request("PATCH", adminPath("survey", {id}), {body: {closesAt: utcSecond(now - 60_000)}}))).toEqual(["closesAt"]);
        expect((await site.admin.request("PATCH", adminPath("survey", {id}), {body: {closesAt: within}})).status).toBe(200);
        expect((await detailOf(site.admin, id)).closesAt).toBe(within);
    });

    it("输出 3、10：PATCH 改答卷上限：不小于已记入的份数；改小到等于份数问卷就收满，改大它回到应用的清单里", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        for (let index = 0; index < 3; index += 1) await submitResponse(site.process.url, sampleResponse(id));
        expect(validationFields(await site.admin.request("PATCH", adminPath("survey", {id}), {body: {maxResponses: 2}}))).toEqual(["maxResponses"]);
        expect((await detailOf(site.admin, id)).maxResponses).toBe(5000);

        await site.admin.patch(id, {maxResponses: 3});
        expect((await detailOf(site.admin, id)).maxResponses).toBe(3);
        const listedIds = async () => ((await fetchSurveys(site.process.url)).body as {readonly surveys: readonly {readonly id: string}[]}).surveys.map((survey) => survey.id);
        expect(await listedIds()).not.toContain(id);
        await site.admin.patch(id, {maxResponses: 4});
        expect(await listedIds()).toContain(id);
    });

    it("输出 3：PATCH 的请求体不合规则得 validation_failed：空对象、不认识的键、上限 0 或超过 100000、截止时刻写法不对", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const patch = (body: unknown) => site.admin.request("PATCH", adminPath("survey", {id}), {body});
        expect(validationFields(await patch({}))).toEqual([]);
        expect(validationFields(await patch({title: "改标题"}))).toEqual(["title"]);
        expect(validationFields(await patch({maxResponses: 0}))).toEqual(["maxResponses"]);
        expect(validationFields(await patch({maxResponses: 100_001}))).toEqual(["maxResponses"]);
        expect(validationFields(await patch({closesAt: "2030-01-01"}))).toEqual(["closesAt"]);
    });

    it("输出 3、4：PATCH 与关闭只对已发布的问卷：草稿、已关闭的得 409 not_published，已关闭的不能重新发布、不能改", async () => {
        const now = await serverNow(site.process);
        const draft = await site.admin.create(sampleSurvey(now));
        const closed = await site.admin.createPublished(sampleSurvey(now));
        await site.admin.close(closed);
        for (const id of [draft, closed]) {
            const patched = await site.admin.request("PATCH", adminPath("survey", {id}), {body: {maxResponses: 10}});
            expect({id, op: "patch", ...failure(patched)}).toEqual({id, op: "patch", ...error(409, "not_published")});
            const closing = await site.admin.request("POST", adminPath("close", {id}));
            expect({id, op: "close", ...failure(closing)}).toEqual({id, op: "close", ...error(409, "not_published")});
        }
        expect((await site.admin.request("POST", adminPath("publish", {id: closed}), {body: {revision: 1}})).status).toBe(409);
        expect((await detailOf(site.admin, closed)).state).toBe("closed");
        expect((await detailOf(site.admin, draft)).state).toBe("draft");
    });

    it("输出 4：关闭已发布的问卷：回 {}，详情是已关闭、有结束时刻，应用取不到它、新答卷得 410；列表里状态是已关闭", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const closing = await site.admin.request("POST", adminPath("close", {id}));
        expect(outcome(closing)).toEqual({status: 200, body: {}});
        const detail = await detailOf(site.admin, id);
        expect(detail.state).toBe("closed");
        expect(typeof detail.endedAt).toBe("string");
        expect((await listSurveys(site.admin, "?pageSize=100")).items.find((item) => item.id === id)).toMatchObject({state: "closed"});
        expect(((await fetchSurveys(site.process.url)).body as {readonly surveys: readonly {readonly id: string}[]}).surveys.map((survey) => survey.id)).not.toContain(id);
        expect((await submitResponse(site.process.url, sampleResponse(id))).status).toBe(410);
    });

    it("输出 4：截止时刻到了，不必有人关闭，列表与详情里的状态就是已关闭，结束时刻是截止时刻，PATCH 回 not_published", async () => {
        const now = await serverNow(site.process);
        const closesAt = utcSecond(now + 3_600_000);
        const id = await site.admin.createPublished(sampleSurvey(now, {closesAt}));
        expect((await detailOf(site.admin, id)).state).toBe("published");
        await site.process.advanceClock(2 * 3_600_000);

        const detail = await detailOf(site.admin, id);
        expect({state: detail.state, endedAt: detail.endedAt}).toEqual({state: "closed", endedAt: new Date(Date.parse(closesAt)).toISOString()});
        const item = (await listSurveys(site.admin, "?pageSize=100")).items.find((entry) => entry.id === id) as AdminSurveyItem;
        expect({state: item.state, endedAt: item.endedAt}).toEqual({state: "closed", endedAt: detail.endedAt});
        const patched = await site.admin.request("PATCH", adminPath("survey", {id}), {body: {maxResponses: 10}});
        expect(failure(patched)).toEqual(error(409, "not_published"));
    });

    it("输出 5：任何状态的问卷都能删除，回 {}；之后它的详情、汇总、逐份答卷、再删都得 404 not_found，列表里没有它", async () => {
        const now = await serverNow(site.process);
        const draft = await site.admin.create(sampleSurvey(now));
        const published = await site.admin.createPublished(sampleSurvey(now));
        const closed = await site.admin.createPublished(sampleSurvey(now));
        await submitResponse(site.process.url, sampleResponse(published));
        await site.admin.close(closed);

        for (const id of [draft, published, closed]) {
            expect({id, ...outcome(await site.admin.request("DELETE", adminPath("survey", {id})))}).toEqual({id, status: 200, body: {}});
            for (const [method, path] of [["GET", adminPath("survey", {id})], ["GET", adminPath("results", {id})], ["GET", adminPath("responses", {id})], ["DELETE", adminPath("survey", {id})]] as const) {
                expect({id, method, path, ...failure(await site.admin.request(method, path))}).toEqual({id, method, path, ...error(404, "not_found")});
            }
        }
        const ids = (await listSurveys(site.admin, "?pageSize=100")).items.map((item) => item.id);
        expect([draft, published, closed].filter((id) => ids.includes(id))).toEqual([]);
    });

    it("输出 5：删除之后新建的问卷不会拿到已删除的编号", async () => {
        const deleted = await site.admin.create();
        await site.admin.remove(deleted);
        const created: string[] = [];
        for (let index = 0; index < 5; index += 1) created.push(await site.admin.create());
        expect(created).not.toContain(deleted);
    });
});

describe("汇总与逐份答卷（输出 6 到 8、14，验收 1，Smoke）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    // 一组共用一个进程，同时已发布的至多 5 份：每条用例前清空，用例之间不靠先后。
    beforeEach(async () => {
        await site.admin.removeAll();
    });

    it("验收 1、Smoke：新建草稿、发布、应用取到、交两份答卷（一份带环境、一份不带）、关闭：汇总与逐份答卷都对得上，关闭后再交得 410", async () => {
        const now = await serverNow(site.process);
        const content = sampleSurvey(now);
        const id = await site.admin.create(content);
        await site.admin.publish(id);
        expect(((await fetchSurveys(site.process.url)).body as {readonly surveys: readonly {readonly id: string}[]}).surveys.map((survey) => survey.id)).toEqual([id]);

        const withEnvironment = sampleResponse(id, {environment: sampleEnvironment(), answers: sampleAnswers({genre: "long", tools: ["agent", "story"], overall: 5, comment: "带环境"})});
        const without = sampleResponse(id, {answers: {genre: "short", tools: ["story"], comment: "不带环境"}});
        expect((await submitResponse(site.process.url, withEnvironment)).status).toBe(201);
        expect((await submitResponse(site.process.url, without)).status).toBe(201);
        await site.admin.close(id);

        const results = await resultsOf(site.admin, id);
        expect(results.responseCount).toBe(2);
        expect(results.questions.map((question) => question.id)).toEqual(["genre", "tools", "overall", "comment"]);
        expect([countOf(results, "genre", "long"), countOf(results, "genre", "short"), countOf(results, "genre", "other")]).toEqual([1, 1, 0]);
        expect([countOf(results, "tools", "agent"), countOf(results, "tools", "story"), countOf(results, "tools", "canon")]).toEqual([1, 2, 0]);
        expect([1, 2, 3, 4, 5].map((score) => countOf(results, "overall", String(score)))).toEqual([0, 0, 0, 0, 1]);
        expect(results.questions.map((question) => question.answered)).toEqual([2, 2, 1, 2]);

        const listed = await listResponses(site.admin, id);
        const byId = new Map(listed.items.map((item) => [item.responseId, item]));
        expect(listed.total).toBe(2);
        expect(byId.get(withEnvironment.responseId as string) as unknown).toMatchObject({answers: withEnvironment.answers, environment: withEnvironment.environment, day: utcDate(now)});
        expect(byId.get(without.responseId as string) as unknown).toMatchObject({answers: without.answers, environment: null});
        expect((await submitResponse(site.process.url, sampleResponse(id))).status).toBe(410);
    });

    it("输出 7：没有答卷时汇总的份数与各题作答的份数都是 0，题目按问卷里的顺序给出；文字题只给作答份数", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const results = await resultsOf(site.admin, id);
        expect(results.responseCount).toBe(0);
        expect(results.questions.map((question) => [question.id, question.answered])).toEqual([["genre", 0], ["tools", 0], ["overall", 0], ["comment", 0]]);
        expect(results.questions.find((question) => question.id === "comment")?.counts).toEqual({});
    });

    it("输出 7、14：汇总随每份答卷的记入立即更新；多选一份可以选几项、选答题可以不答，所以作答份数不等于选项次数之和；删除一份答卷，汇总（含整份的份数）减去它", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const first = sampleResponse(id, {answers: {genre: "long", tools: ["agent", "story"], overall: 2}});
        const second = sampleResponse(id, {answers: {genre: "long", tools: ["agent"]}});
        const third = sampleResponse(id, {answers: {genre: "other", comment: "只写了文字"}});

        await submitResponse(site.process.url, first);
        const afterFirst = await resultsOf(site.admin, id);
        expect({count: afterFirst.responseCount, long: countOf(afterFirst, "genre", "long"), agent: countOf(afterFirst, "tools", "agent")}).toEqual({count: 1, long: 1, agent: 1});
        await submitResponse(site.process.url, second);
        await submitResponse(site.process.url, third);

        const full = await resultsOf(site.admin, id);
        expect(full.responseCount).toBe(3);
        expect({tools: answeredOf(full, "tools"), toolChoices: countOf(full, "tools", "agent") + countOf(full, "tools", "story") + countOf(full, "tools", "canon")}).toEqual({tools: 2, toolChoices: 3});
        expect({overall: answeredOf(full, "overall"), two: countOf(full, "overall", "2"), comment: answeredOf(full, "comment"), genre: answeredOf(full, "genre")}).toEqual({overall: 1, two: 1, comment: 1, genre: 3});

        await site.admin.removeResponse(id, first.responseId as string);
        const reduced = await resultsOf(site.admin, id);
        expect(reduced.responseCount).toBe(2);
        expect({tools: answeredOf(reduced, "tools"), agent: countOf(reduced, "tools", "agent"), story: countOf(reduced, "tools", "story"), overall: answeredOf(reduced, "overall"), long: countOf(reduced, "genre", "long")}).toEqual({tools: 1, agent: 1, story: 0, overall: 0, long: 1});
        const detail = await detailOf(site.admin, id);
        expect(detail.responseCount).toBe(2);
        expect((await listResponses(site.admin, id)).total).toBe(2);
    });

    it("输出 14：删掉一份不存在的答卷得 404 not_found；删掉之后同一个编号再删也是 not_found", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const response = sampleResponse(id);
        await submitResponse(site.process.url, response);
        const path = adminPath("response", {id, responseId: response.responseId as string});
        expect(outcome(await site.admin.request("DELETE", path))).toEqual({status: 200, body: {}});
        expect(failure(await site.admin.request("DELETE", path))).toEqual(error(404, "not_found"));
        expect(failure(await site.admin.request("DELETE", adminPath("response", {id, responseId: newResponseId()})))).toEqual(error(404, "not_found"));
    });

    it("输出 8：逐份答卷按服务端日倒序、同一天里按答卷编号排序；翻页没有重复也没有遗漏；文字照原样返回", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        const dayOf = async () => utcDate(await serverNow(site.process));
        const html = `<script>alert("x")</script> & 😀`;
        const sent: {readonly id: string; readonly day: string}[] = [];
        for (let day = 0; day < 2; day += 1) {
            const current = await dayOf();
            for (let index = 0; index < 3; index += 1) {
                const response = sampleResponse(id, {answers: {genre: "long", comment: html}});
                await submitResponse(site.process.url, response);
                sent.push({id: response.responseId as string, day: current});
            }
            await site.process.advanceClock(DAY_MS);
        }
        const expected = [...sent].sort((left, right) => (left.day === right.day ? (left.id < right.id ? -1 : 1) : left.day < right.day ? 1 : -1)).map((item) => item.id);

        const pages: ResponseListResponse[] = [];
        let anchor: string | undefined;
        for (let page = 1; page <= 3; page += 1) {
            const query = `?page=${String(page)}&pageSize=2${anchor === undefined ? "" : `&anchor=${anchor}`}`;
            const body = await listResponses(site.admin, id, query);
            anchor = body.anchor;
            pages.push(body);
        }
        expect(pages.map((body) => body.total)).toEqual([6, 6, 6]);
        expect(pages.flatMap((body) => body.items.map((item) => item.responseId))).toEqual(expected);
        expect(pages[0]!.items[0]).toMatchObject({answers: {comment: html}});
        expect(pages[0]!.responsesDeletedAt).toBeNull();
    });

    it("输出 8：带着 anchor 的请求不看基准日之后记入的答卷：total 不变、新答卷不进 items；不带 anchor 时新答卷排最前、total 多 1", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        for (let index = 0; index < 3; index += 1) await submitResponse(site.process.url, sampleResponse(id));
        const first = await listResponses(site.admin, id, "?pageSize=2");
        await site.process.advanceClock(DAY_MS);
        const added = sampleResponse(id);
        await submitResponse(site.process.url, added);

        const second = await listResponses(site.admin, id, `?pageSize=2&page=2&anchor=${first.anchor}`);
        expect({total: second.total, anchor: second.anchor}).toEqual({total: first.total, anchor: first.anchor});
        expect(second.items.map((item) => item.responseId)).not.toContain(added.responseId as string);
        expect(second.items.map((item) => item.responseId).filter((responseId) => first.items.some((item) => item.responseId === responseId))).toEqual([]);
        const again = await listResponses(site.admin, id, "?pageSize=2");
        expect({firstId: again.items[0]?.responseId, total: again.total}).toEqual({firstId: added.responseId as string, total: first.total + 1});
    });

    it("输出 8、site.admin 输出 10：页码越界得空的 items、total 照给；参数不合规则得 validation_failed 与那个参数；pageSize 取 1 与 100", async () => {
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        await submitResponse(site.process.url, sampleResponse(id));
        const all = await listResponses(site.admin, id);
        expect(await listResponses(site.admin, id, `?page=${String(all.total + 1)}&pageSize=1&anchor=${all.anchor}`)).toMatchObject({items: [], total: all.total});
        expect((await listResponses(site.admin, id, "?pageSize=1")).items).toHaveLength(1);
        expect((await listResponses(site.admin, id, "?pageSize=100")).pageSize).toBe(100);

        const cases: readonly (readonly [string, string])[] = [
            ["?page=0", "page"],
            ["?pageSize=0", "pageSize"],
            ["?pageSize=101", "pageSize"],
            ["?anchor=RC1", "anchor"],
            ["?anchor=1", "anchor"],
            ["?q=a", "q"],
            ["?page=1&page=2", "page"],
        ];
        for (const [query, field] of cases) {
            expect({query, fields: validationFields(await site.admin.responses(id, query))}).toEqual({query, fields: [field]});
        }
    });
});

describe("问卷列表（接口表 GET surveys）", () => {
    let site: Site;
    let ids: string[];

    beforeAll(async () => {
        site = await startSite();
        // 创建时刻拨开：列表按创建时间倒序，同一毫秒里的先后规则没有写。
        ids = [];
        for (let index = 0; index < 5; index += 1) {
            ids.push(await site.admin.create(sampleSurvey(await serverNow(site.process), {title: `问卷 ${String(index)}`})));
            await site.process.advanceClock(1000);
        }
        await site.admin.publish(ids[1]!);
    }, SETUP_TIMEOUT_MS);

    it("按创建时间倒序给出每一份的编号、标题、状态、几个时间、答卷份数与上限；counts.publishedActive 是已发布且没结束的份数", async () => {
        const list = await listSurveys(site.admin, "?pageSize=100");
        expect(list.items.map((item) => item.id)).toEqual([...ids].reverse());
        expect(list.total).toBe(5);
        expect(list.counts).toEqual({publishedActive: 1});
        expect(list.items.find((item) => item.id === ids[1])).toMatchObject({title: "问卷 1", state: "published", responseCount: 0, maxResponses: 5000, endedAt: null});
        expect(list.items.find((item) => item.id === ids[0])).toMatchObject({title: "问卷 0", state: "draft", publishedAt: null});
    });

    it("翻页：带着 anchor 取第 2 页时之后新建的问卷不进 items 与 total、不重复；不带 anchor 新问卷排最前、total 多 1（site.admin 输出 9）", async () => {
        const first = await listSurveys(site.admin, "?pageSize=2");
        const added = await site.admin.create(sampleSurvey(await serverNow(site.process)));
        const second = await listSurveys(site.admin, `?pageSize=2&page=2&anchor=${first.anchor}`);
        expect({total: second.total, anchor: second.anchor, page: second.page, pageSize: second.pageSize}).toEqual({total: first.total, anchor: first.anchor, page: 2, pageSize: 2});
        expect(second.items.map((item) => item.id)).toEqual([ids[2]!, ids[1]!]);
        expect(second.items.map((item) => item.id)).not.toContain(added);
        const again = await listSurveys(site.admin, "?pageSize=2");
        expect({firstId: again.items[0]?.id, total: again.total}).toEqual({firstId: added, total: first.total + 1});
        await site.admin.remove(added);
    });

    it("页码越界得空的 items、total 照给；参数不合规则得 validation_failed 与那个参数；指向比现有问卷都新的基准也不合规则（site.admin 输出 10）", async () => {
        const all = await listSurveys(site.admin);
        expect(await listSurveys(site.admin, `?page=${String(all.total + 1)}&pageSize=1&anchor=${all.anchor}`)).toMatchObject({items: [], total: all.total});

        const cases: readonly (readonly [string, string])[] = [
            ["?page=0", "page"],
            ["?pageSize=101", "pageSize"],
            ["?anchor=RC1", "anchor"],
            ["?anchor=1", "anchor"],
            ["?q=a", "q"],
            ["?page=1&page=2", "page"],
            ["?__proto__=a", "__proto__"],
        ];
        for (const [query, field] of cases) {
            const response = await site.admin.request("GET", adminPath("surveys"), {query});
            expect({query, fields: validationFields(response)}).toEqual({query, fields: [field]});
        }
        const parts = /^([a-z]{1,2})(\d+)$/u.exec(all.anchor);
        expect(parts).not.toBeNull();
        const beyond = `${parts![1]!}${String(Number(parts![2]) + 1000)}`;
        const response = await site.admin.request("GET", adminPath("surveys"), {query: `?anchor=${beyond}`});
        expect(validationFields(response)).toEqual(["anchor"]);
    });
});

describe("配置（site.feedback 配置表，site.operations 输出 1）", () => {
    it("答卷上限的缺省值取 NB_SITE_FEEDBACK_MAX_RESPONSES：新建的问卷上限就是它，交到上限得 409 survey_full", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_MAX_RESPONSES: "3"});
        const id = await site.admin.createPublished(sampleSurvey(await serverNow(site.process)));
        expect((await detailOf(site.admin, id)).maxResponses).toBe(3);
        const statuses: number[] = [];
        for (let index = 0; index < 4; index += 1) statuses.push((await submitResponse(site.process.url, sampleResponse(id))).status);
        expect(statuses).toEqual([201, 201, 201, 409]);
    }, SETUP_TIMEOUT_MS);

    it("取值不合格时启动失败：config_invalid，problems 写变量名与问题词，端口没监听；合格的边界值能启动", async () => {
        const dataDir = await sandbox.dataDir();
        const cases: readonly (readonly [name: string, value: string, problem: string])[] = [
            ["NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", "6", "out_of_range"],
            ["NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", "181", "out_of_range"],
            ["NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", "abc", "not_integer"],
            ["NB_SITE_FEEDBACK_RATE_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_RATE_LIMIT", "1000001", "out_of_range"],
            ["NB_SITE_FEEDBACK_POST_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_POST_LIMIT", "1.5", "not_integer"],
            ["NB_SITE_FEEDBACK_SUBMIT_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_MAX_RESPONSES", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_MAX_RESPONSES", "100001", "out_of_range"],
        ];
        for (const [name, value, problem] of cases) {
            const result = await sandbox.run("serve", {dataDir, env: {[name]: value}});
            expect({name, value, exitCode: result.exitCode, code: result.failure?.code, problems: result.failure?.problems}).toEqual({name, value, exitCode: expect.not.stringMatching(/^0$/u) as unknown as number, code: "config_invalid", problems: [{name, problem}]});
            expect({name, leaked: result.stderr.includes(`"${value}"`)}).toEqual({name, leaked: false});
        }

        const boundaries: readonly (readonly [string, string])[] = [
            ["NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", "7"],
            ["NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", "180"],
            ["NB_SITE_FEEDBACK_RATE_LIMIT", "1"],
            ["NB_SITE_FEEDBACK_POST_LIMIT", "1000000"],
            ["NB_SITE_FEEDBACK_SUBMIT_LIMIT", "1"],
            ["NB_SITE_FEEDBACK_MAX_RESPONSES", "100000"],
        ];
        for (const [name, value] of boundaries) {
            const result = await sandbox.run("migrate", {dataDir, env: {[name]: value}});
            expect({name, value, exitCode: result.exitCode}).toEqual({name, value, exitCode: 0});
        }
    }, SETUP_TIMEOUT_MS);
});

// ---------------------------------------------------------------------------------------------------------------------
// 报告与反馈的管理接口（site.feedback 接口表、输出 19 到 23、验收 7、8）
// ---------------------------------------------------------------------------------------------------------------------

let sourceCounter = 0;
/** 一个没用过的来源地址（造数据时交报告与反馈用，各自占自己的额度）。 */
function freshSource(): string {
    sourceCounter += 1;
    return `203.0.${String(Math.floor(sourceCounter / 250))}.${String((sourceCounter % 250) + 1)}`;
}

async function listReports(admin: FeedbackAdmin, query = ""): Promise<ReportListResponse> {
    return ok<ReportListResponse>(await admin.reports(query), (body) => Value.Check(ReportListResponse, body));
}

async function listMessages(admin: FeedbackAdmin, query = ""): Promise<MessageListResponse> {
    return ok<MessageListResponse>(await admin.messages(query), (body) => Value.Check(MessageListResponse, body));
}

async function usageOf(admin: FeedbackAdmin): Promise<UsageResponse> {
    return ok<UsageResponse>(await admin.usage(), (body) => Value.Check(UsageResponse, body));
}

async function summaryOf(admin: FeedbackAdmin, query = ""): Promise<ReportSummary["tools"]> {
    return (await ok<ReportSummary>(await admin.reportSummary(query), (body) => Value.Check(ReportSummary, body))).tools;
}

async function exportOf(admin: FeedbackAdmin, query = ""): Promise<ReportExportResponse> {
    return ok<ReportExportResponse>(await admin.reportExport(query), (body) => Value.Check(ReportExportResponse, body));
}

/** 交一份报告并确认被记入；返回交的那份。 */
async function putReport(site: Site, overrides: Json = {}): Promise<Json> {
    const report = sampleReport(overrides);
    const response = await submitIssues(site.process.url, sampleIssueBatch([report]), {from: freshSource()});
    const status = (response.body as {readonly results?: readonly {readonly status: string}[]}).results?.[0]?.status;
    if (status !== "recorded") throw new Error(`fixture report was not recorded: ${String(response.status)} ${JSON.stringify(response.body)}`);
    return report;
}

/** 交一份反馈并确认被记入；返回交的那份。 */
async function putMessage(site: Site, overrides: Json = {}): Promise<Json> {
    const message = sampleMessage(overrides);
    const response = await submitMessage(site.process.url, message, {from: freshSource()});
    if (response.status !== 201) throw new Error(`fixture message was not recorded: ${String(response.status)} ${JSON.stringify(response.body)}`);
    return message;
}

/** 把进程的时钟往后拨一天，返回新的服务端日。 */
async function nextDay(site: SiteProcess): Promise<string> {
    return utcDate(await site.advanceClock(DAY_MS));
}

describe("报告与反馈的权限与来源头（接口表，输出 1）", () => {
    let site: Site;
    let member: FeedbackAdmin;
    let reportId: string;
    let messageId: string;

    beforeAll(async () => {
        site = await startSite();
        reportId = (await putReport(site)).reportId as string;
        messageId = (await putMessage(site)).messageId as string;

        // 普通用户：经注册建出来（合同里能建普通账号的只有注册）；发注册码要账号模块的管理员先补交同意。
        const consent = await identityRequest(site.process.url, IDENTITY_PATHS.meConsent, {method: "POST", from: ADMIN_SOURCE, jar: site.admin.jar, body: {termsVersion: TERMS_VERSION, overseasStorage: true}});
        if (consent.status !== 200) throw new Error(`the admin could not consent: ${String(consent.status)}`);
        const issued = await identityRequest(site.process.url, IDENTITY_PATHS.adminRegistrationCodes, {method: "POST", from: ADMIN_SOURCE, jar: site.admin.jar, body: {maxUses: 1}});
        const jar: CookieJar = cookieJar();
        const registered = await identityRequest(site.process.url, IDENTITY_PATHS.register, {
            method: "POST",
            from: "192.0.2.2",
            jar,
            body: {username: "plain", email: "plain@example.com", password: MEMBER_PASSWORD, registrationCode: (issued.body as RegistrationCodeItem).code, termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        if (registered.status !== 200) throw new Error(`registering the member answered ${String(registered.status)}`);
        member = feedbackAdmin(site.process.url, jar, "192.0.2.2");
    }, SETUP_TIMEOUT_MS);

    /** 新接口的每一项：方法、路径与一个能通过校验的请求体。打在真实存在的报告与反馈上，不让“没有这份”盖住权限。 */
    function endpoints(): readonly (readonly [name: string, method: string, path: string, body: unknown])[] {
        return [
            ["GET reports", "GET", adminPath("reports"), undefined],
            ["GET reports/summary", "GET", adminPath("reportsSummary"), undefined],
            ["GET reports/export", "GET", adminPath("reportsExport"), undefined],
            ["DELETE reports/:reportId", "DELETE", adminPath("report", {reportId}), undefined],
            ["POST reports/delete", "POST", adminPath("reportsDelete"), {tool: "no-such-tool"}],
            ["GET messages", "GET", adminPath("messages"), undefined],
            ["PATCH messages/:messageId", "PATCH", adminPath("message", {messageId}), {read: true}],
            ["DELETE messages/:messageId", "DELETE", adminPath("message", {messageId}), undefined],
            ["GET usage", "GET", adminPath("usage"), undefined],
        ];
    }

    /** 这些请求都没有改动任何东西：那份报告与反馈还在，反馈仍是未读，份数不变。 */
    async function expectUntouched(): Promise<void> {
        expect((await listReports(site.admin)).items.map((item) => item.reportId)).toContain(reportId);
        const message = (await listMessages(site.admin)).items.find((item) => item.messageId === messageId);
        expect(message?.read).toBe(false);
        const used = await usageOf(site.admin);
        expect([used.issues.rows, used.messages.rows]).toEqual([1, 1]);
    }

    it("没有登录：新接口每一项都得 401 unauthenticated，什么都没有改", async () => {
        for (const [name, method, path, body] of endpoints()) {
            const response = await site.admin.request(method, path, {jar: null, ...(body === undefined ? {} : {body})});
            expect({name, ...failure(response)}).toEqual({name, ...error(401, "unauthenticated")});
        }
        await expectUntouched();
    });

    it("不是管理员的会话：新接口每一项都得 403 forbidden，什么都没有改", async () => {
        for (const [name, method, path, body] of endpoints()) {
            const response = await member.request(method, path, body === undefined ? {} : {body});
            expect({name, ...failure(response)}).toEqual({name, ...error(403, "forbidden")});
        }
        await expectUntouched();
    });

    it("改状态的请求来源头不对（没带、或不是站点地址）得 403 forbidden_origin，什么都没有改；读的请求不看来源头", async () => {
        for (const origin of [null, "https://evil.test"]) {
            for (const [name, method, path, body] of endpoints().filter(([, method]) => method !== "GET")) {
                const response = await site.admin.request(method, path, {headers: {Origin: origin}, ...(body === undefined ? {} : {body})});
                expect({name, origin, ...failure(response)}).toEqual({name, origin, ...error(403, "forbidden_origin")});
            }
        }
        await expectUntouched();
        for (const [name, , path] of endpoints().filter(([, method]) => method === "GET")) {
            const read = await site.admin.request("GET", path, {headers: {Origin: null}});
            expect({name, status: read.status}).toEqual({name, status: 200});
        }
    });

    it("管理员的会话：新接口的只读项得 200，响应都带 Cache-Control: no-store，成功与失败一样", async () => {
        for (const [name, , path] of endpoints().filter(([, method]) => method === "GET")) {
            const response = await site.admin.request("GET", path);
            expect({name, status: response.status, cache: response.headers.get("Cache-Control")}).toEqual({name, status: 200, cache: "no-store"});
        }
        const failed = await site.admin.request("GET", adminPath("reports"), {jar: null});
        expect(failed.headers.get("Cache-Control")).toBe("no-store");
    });
});

describe("报告列表、筛选与按工具汇总（接口表，输出 19）", () => {
    let site: Site;
    /** 造数据时每份报告的预期：编号、服务端日、工具、应用版本。 */
    interface Seed {
        readonly report: Json;
        readonly day: string;
        readonly tool: string;
        readonly version: string;
    }
    const seeds: Seed[] = [];
    let day0: string;
    let day1: string;
    let day2: string;
    const CJK_TOOL = "读文件 & 写文件=1";

    beforeAll(async () => {
        site = await startSite();
        const put = async (day: string, tool: string, version: string): Promise<void> => {
            const report = await putReport(site, {tool, environment: sampleEnvironment({appVersion: version}), issue: `在 ${day} 用 ${tool} 时出的问题`});
            seeds.push({report, day, tool, version});
        };
        day0 = utcDate(await serverNow(site.process));
        await put(day0, "read_file", "0.19.0");
        await put(day0, "read_file", "0.20.0");
        await put(day0, "write_file", "0.19.0");
        await put(day0, CJK_TOOL, "0.19.0");
        day1 = await nextDay(site.process);
        await put(day1, "read_file", "0.19.0");
        await put(day1, "search", "0.19.0-canary.1");
        await put(day1, CJK_TOOL, "0.20.0");
        day2 = await nextDay(site.process);
        await put(day2, "write_file", "0.20.0");
        await put(day2, "read_file", "0.19.0");
        await put(day2, CJK_TOOL, "0.19.0");
    }, SETUP_TIMEOUT_MS);

    const idsOf = (items: readonly {readonly reportId: string}[]): string[] => items.map((item) => item.reportId);
    /** 符合条件的造数据的编号，按“服务端日倒序、同一天按编号”排。 */
    const expectedIds = (match: (seed: Seed) => boolean): string[] =>
        seeds
            .filter(match)
            .sort((left, right) => (left.day === right.day ? ((left.report.reportId as string) < (right.report.reportId as string) ? -1 : 1) : left.day < right.day ? 1 : -1))
            .map((seed) => seed.report.reportId as string);
    const q = (params: Record<string, string>) => `?${new URLSearchParams({pageSize: "100", ...params}).toString()}`;
    /** 汇总不分页，不带 pageSize。 */
    const bare = (params: Record<string, string>) => `?${new URLSearchParams(params).toString()}`;

    it("按服务端日倒序、同一天按报告编号排；每一项有编号、服务端日、工具、简述、Profile、环境，与交的一致", async () => {
        const listed = await listReports(site.admin, "?pageSize=100");
        expect(listed.total).toBe(10);
        expect(idsOf(listed.items)).toEqual(expectedIds(() => true));
        expect(listed.items.map((item) => item.day)).toEqual([...listed.items.map((item) => item.day)].sort().reverse());
        const first = seeds.find((seed) => seed.report.reportId === listed.items[0]!.reportId)!;
        expect(listed.items[0] as unknown).toEqual({
            ...first.report,
            day: day2,
            format: 1,
            category: null,
            errorCode: null,
            expected: null,
            steps: null,
            recentErrors: null,
        });
    });

    it("tool 精确匹配：只列这个工具，是子串、大小写不同都不算；含空格、& 与 = 的工具名经编码照样筛得到", async () => {
        expect(idsOf((await listReports(site.admin, q({tool: "read_file"}))).items)).toEqual(expectedIds((seed) => seed.tool === "read_file"));
        expect((await listReports(site.admin, q({tool: "read_file"}))).total).toBe(4);
        for (const near of ["read", "read_fil", "READ_FILE", "file"]) expect({near, total: (await listReports(site.admin, q({tool: near}))).total}).toEqual({near, total: 0});
        const cjk = await listReports(site.admin, q({tool: CJK_TOOL}));
        expect({total: cjk.total, ids: idsOf(cjk.items)}).toEqual({total: 3, ids: expectedIds((seed) => seed.tool === CJK_TOOL)});
    });

    it("appVersion 精确匹配：0.19.0 不含 0.19.0-canary.1，也不含 0.19", async () => {
        const matched = await listReports(site.admin, q({appVersion: "0.19.0"}));
        expect({total: matched.total, ids: idsOf(matched.items)}).toEqual({total: 6, ids: expectedIds((seed) => seed.version === "0.19.0")});
        expect((await listReports(site.admin, q({appVersion: "0.19.0-canary.1"}))).total).toBe(1);
        for (const near of ["0.19", "0.19.", "0.2"]) expect({near, total: (await listReports(site.admin, q({appVersion: near}))).total}).toEqual({near, total: 0});
    });

    it("from 与 to 是服务端日、含两端：from 与 to 同一天只给那一天；只给 from 或只给 to 各是一端", async () => {
        expect((await listReports(site.admin, q({from: day1, to: day1}))).total).toBe(3);
        expect(idsOf((await listReports(site.admin, q({from: day1, to: day1}))).items)).toEqual(expectedIds((seed) => seed.day === day1));
        expect((await listReports(site.admin, q({from: day1}))).total).toBe(6);
        expect((await listReports(site.admin, q({to: day1}))).total).toBe(7);
        expect((await listReports(site.admin, q({from: day0, to: day2}))).total).toBe(10);
        expect((await listReports(site.admin, q({from: "2000-01-01", to: "2000-12-31"}))).total).toBe(0);
    });

    it("几个筛选同时给时都要满足：tool、appVersion、日期各缩小一步；没有符合的得空的 items 与 total 0", async () => {
        const both = await listReports(site.admin, q({tool: "read_file", appVersion: "0.19.0"}));
        expect({total: both.total, ids: idsOf(both.items)}).toEqual({total: 3, ids: expectedIds((seed) => seed.tool === "read_file" && seed.version === "0.19.0")});
        const three = await listReports(site.admin, q({tool: "read_file", appVersion: "0.19.0", from: day1}));
        expect(idsOf(three.items)).toEqual(expectedIds((seed) => seed.tool === "read_file" && seed.version === "0.19.0" && seed.day >= day1));
        expect(three.total).toBe(2);
        expect(await listReports(site.admin, q({tool: "search", appVersion: "0.20.0"}))).toMatchObject({items: [], total: 0});
    });

    it("翻页：每页 3 份，四页拼起来就是全部，没有重复也没有遗漏；total 每页一样；越界的页得空的 items", async () => {
        const pages: ReportListResponse[] = [];
        let anchor: string | undefined;
        for (let page = 1; page <= 4; page += 1) {
            const body = await listReports(site.admin, `?page=${String(page)}&pageSize=3${anchor === undefined ? "" : `&anchor=${anchor}`}`);
            anchor = body.anchor;
            pages.push(body);
        }
        expect(pages.map((body) => body.total)).toEqual([10, 10, 10, 10]);
        expect(pages.map((body) => body.items.length)).toEqual([3, 3, 3, 1]);
        expect(pages.flatMap((body) => idsOf(body.items))).toEqual(expectedIds(() => true));
        expect(await listReports(site.admin, `?page=5&pageSize=3&anchor=${anchor!}`)).toMatchObject({items: [], total: 10});
        expect((await listReports(site.admin, "?pageSize=1")).items).toHaveLength(1);
    });

    it("参数不合规则得 validation_failed 与那个参数：页码、页大小、基准、日期写法", async () => {
        const cases: readonly (readonly [string, string])[] = [
            ["?page=0", "page"],
            ["?pageSize=0", "pageSize"],
            ["?pageSize=101", "pageSize"],
            ["?anchor=zzz", "anchor"],
            ["?from=yesterday", FROM_FIELD],
            ["?to=2026-1-1", "to"],
        ];
        for (const [query, field] of cases) expect({query, fields: validationFields(await site.admin.reports(query))}).toEqual({query, fields: [field]});
        expect({fields: validationFields(await site.admin.reportSummary("?from=yesterday"))}).toEqual({fields: [FROM_FIELD]});
        expect({fields: validationFields(await site.admin.reportExport("?from=yesterday"))}).toEqual({fields: [FROM_FIELD]});
        expect({fields: validationFields(await site.admin.reportExport("?page=1"))}).toEqual({fields: ["page"]});
    });

    it("导出：按筛选导出并符合 ReportExportResponse 合同，顺序与列表一致", async () => {
        const all = await exportOf(site.admin);
        expect({total: all.total, truncated: all.truncated, limit: all.limit, ids: idsOf(all.items)}).toEqual({
            total: 10,
            truncated: false,
            limit: REPORT_EXPORT_LIMIT,
            ids: expectedIds(() => true),
        });
        const filtered = await exportOf(site.admin, bare({tool: "read_file", appVersion: "0.19.0", from: day1}));
        expect({total: filtered.total, truncated: filtered.truncated, ids: idsOf(filtered.items)}).toEqual({
            total: 2,
            truncated: false,
            ids: expectedIds((seed) => seed.tool === "read_file" && seed.version === "0.19.0" && seed.day >= day1),
        });
        const empty = await exportOf(site.admin, bare({from: "2000-01-01", to: "2000-12-31"}));
        expect(empty).toEqual({items: [], total: 0, truncated: false, limit: REPORT_EXPORT_LIMIT});

        // 记入一条 format: 2 报告，验证按 category 筛选导出返回完整 v2 字段，并在完成后清理以免影响后续计数断言。
        const v2Id = newResponseId();
        const v2Report = {
            reportId: v2Id,
            tool: "canon.chapters",
            category: "canon",
            issue: "导出验证的 v2 简述",
            errorCode: "ENOENT",
            expected: "应返回章节列表",
            steps: "打开空作品后调用",
            recentErrors: [{tool: "read", code: "ENOENT", ageSec: 12}],
            profile: "novel-writer",
            environment: sampleEnvironment({appVersion: "0.21.0"}),
        };
        const submitted = await submitIssues(site.process.url, {format: 2, reports: [v2Report]});
        expect(submitted.status).toBe(200);
        try {
            const exportedV2 = await exportOf(site.admin, bare({category: "canon"}));
            expect(exportedV2.total).toBe(1);
            expect(exportedV2.items[0]).toMatchObject({
                reportId: v2Id,
                format: 2,
                category: "canon",
                errorCode: "ENOENT",
                expected: "应返回章节列表",
                steps: "打开空作品后调用",
                recentErrors: [{tool: "read", code: "ENOENT", ageSec: 12}],
            });
            expect(validationFields(await site.admin.reportExport("?category=invalid"))).toEqual(["category"]);
        } finally {
            await site.admin.removeReport(v2Id);
        }
    });

    it("汇总：按工具的份数，按份数倒序；筛选同列表", async () => {
        expect(await summaryOf(site.admin)).toEqual([
            {tool: "read_file", count: 4},
            {tool: CJK_TOOL, count: 3},
            {tool: "write_file", count: 2},
            {tool: "search", count: 1},
        ]);
        expect(await summaryOf(site.admin, bare({appVersion: "0.19.0"}))).toEqual([
            {tool: "read_file", count: 3},
            {tool: CJK_TOOL, count: 2},
            {tool: "write_file", count: 1},
        ]);
        expect(await summaryOf(site.admin, bare({tool: "read_file", from: day1}))).toEqual([{tool: "read_file", count: 2}]);
        expect(await summaryOf(site.admin, bare({from: "2000-01-01", to: "2000-12-31"}))).toEqual([]);
    });

    it("汇总的份数对得上列表：各工具份数相加等于列表的 total", async () => {
        const total = (await summaryOf(site.admin)).reduce((sum, item) => sum + item.count, 0);
        expect(total).toBe((await listReports(site.admin)).total);
    });

    it("用量的缺省上限：报告 100000 份与 200 MiB，反馈 20000 份与 100 MiB（site.feedback 配置表）", async () => {
        const used = await usageOf(site.admin);
        expect([used.issues.maxRows, used.issues.maxBytes, used.messages.maxRows, used.messages.maxBytes]).toEqual([100_000, 200 * 1_048_576, 20_000, 100 * 1_048_576]);
        expect(used.issues.rows).toBe(10);
    });
});

describe("报告与反馈列表翻页的基准（输出 22）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("报告：带着 anchor 的请求不看基准日之后记入的报告：total 不变、新报告不进 items；不带 anchor 时新报告排最前、total 多 1；anchor 的写法合格、以 d 开头", async () => {
        const tool = `anchor-${newResponseId().slice(0, 6)}`;
        for (let index = 0; index < 3; index += 1) await putReport(site, {tool});
        const first = await listReports(site.admin, `?tool=${tool}&pageSize=2`);
        expect(Value.Check(Anchor, first.anchor)).toBe(true);
        expect(first.anchor.startsWith("d")).toBe(true);
        await site.process.advanceClock(DAY_MS);
        const added = await putReport(site, {tool});

        const second = await listReports(site.admin, `?tool=${tool}&pageSize=2&page=2&anchor=${first.anchor}`);
        expect({total: second.total, anchor: second.anchor}).toEqual({total: first.total, anchor: first.anchor});
        const secondIds = second.items.map((item) => item.reportId);
        expect(secondIds).not.toContain(added.reportId as string);
        expect(secondIds.filter((id) => first.items.some((item) => item.reportId === id))).toEqual([]);
        const again = await listReports(site.admin, `?tool=${tool}&pageSize=2`);
        expect({firstId: again.items[0]?.reportId, total: again.total}).toEqual({firstId: added.reportId as string, total: first.total + 1});
    });

    it("反馈：同样，带着 anchor 的请求不看基准日之后记入的反馈；写法合格、以 d 开头", async () => {
        const contact = `anchor-${newResponseId().slice(0, 6)}@example.com`;
        for (let index = 0; index < 3; index += 1) await putMessage(site, {contact});
        const first = await listMessages(site.admin, `?contact=${encodeURIComponent(contact)}&pageSize=2`);
        expect(Value.Check(Anchor, first.anchor)).toBe(true);
        expect(first.anchor.startsWith("d")).toBe(true);
        await site.process.advanceClock(DAY_MS);
        const added = await putMessage(site, {contact});

        const second = await listMessages(site.admin, `?contact=${encodeURIComponent(contact)}&pageSize=2&page=2&anchor=${first.anchor}`);
        expect({total: second.total, anchor: second.anchor}).toEqual({total: first.total, anchor: first.anchor});
        expect(second.items.map((item) => item.messageId)).not.toContain(added.messageId as string);
        const again = await listMessages(site.admin, `?contact=${encodeURIComponent(contact)}&pageSize=2`);
        expect({firstId: again.items[0]?.messageId, total: again.total}).toEqual({firstId: added.messageId as string, total: first.total + 1});
    });
});

describe("删除报告（接口表，输出 20、22）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("DELETE reports/:reportId：回 {}，之后列表里没有它、用量的份数减一；再删、删不存在的编号得 404 not_found", async () => {
        const tool = `del-${newResponseId().slice(0, 6)}`;
        const kept = await putReport(site, {tool});
        const gone = await putReport(site, {tool});
        const before = (await usageOf(site.admin)).issues;

        const removed = await site.admin.request("DELETE", adminPath("report", {reportId: gone.reportId as string}));
        expect({status: removed.status, valid: Value.Check(EmptyResponse, removed.body)}).toEqual({status: 200, valid: true});
        expect((await listReports(site.admin, `?tool=${tool}`)).items.map((item) => item.reportId)).toEqual([kept.reportId as string]);
        const after = (await usageOf(site.admin)).issues;
        expect({rows: after.rows, fewerBytes: after.bytes < before.bytes}).toEqual({rows: before.rows - 1, fewerBytes: true});

        expect(failure(await site.admin.request("DELETE", adminPath("report", {reportId: gone.reportId as string})))).toEqual(error(404, "not_found"));
        expect(failure(await site.admin.request("DELETE", adminPath("report", {reportId: newResponseId()})))).toEqual(error(404, "not_found"));
    });

    it("输出 22：POST reports/delete 没有筛选项得 validation_failed，什么都没删", async () => {
        const tool = `del-${newResponseId().slice(0, 6)}`;
        await putReport(site, {tool});
        const before = (await usageOf(site.admin)).issues.rows;
        expect(validationFields(await site.admin.request("POST", adminPath("reportsDelete"), {body: {}}))).toBeInstanceOf(Array);
        expect((await usageOf(site.admin)).issues.rows).toBe(before);
        expect((await listReports(site.admin, `?tool=${tool}`)).total).toBe(1);
    });

    it("输出 22：按 tool 批量删除：回实际删掉的份数，符合的都没了、别的还在，用量的份数随之减少；没有符合的删 0 份", async () => {
        const tool = `del-${newResponseId().slice(0, 6)}`;
        const other = `del-${newResponseId().slice(0, 6)}`;
        await putReport(site, {tool});
        await putReport(site, {tool});
        await putReport(site, {tool});
        const kept = await putReport(site, {tool: other});
        const before = (await usageOf(site.admin)).issues.rows;

        const removed = await site.admin.request("POST", adminPath("reportsDelete"), {body: {tool}});
        expect({status: removed.status, valid: Value.Check(DeleteReportsResponse, removed.body), deleted: (removed.body as {deleted?: number}).deleted}).toEqual({status: 200, valid: true, deleted: 3});
        expect((await listReports(site.admin, `?tool=${tool}`)).total).toBe(0);
        expect((await listReports(site.admin, `?tool=${other}`)).items.map((item) => item.reportId)).toEqual([kept.reportId as string]);
        expect((await usageOf(site.admin)).issues.rows).toBe(before - 3);
        expect((await site.admin.request("POST", adminPath("reportsDelete"), {body: {tool}})).body).toEqual({deleted: 0});
    });

    it("输出 22：按 appVersion、日期范围批量删除，几个筛选项同时给时都要满足", async () => {
        const version = `7.${String(Math.floor(Math.random() * 1000))}.0`;
        const tool = `del-${newResponseId().slice(0, 6)}`;
        // 在新的两天里造：日期筛选不会碰到别的用例的报告。
        const earlier = await nextDay(site.process);
        await putReport(site, {tool, environment: sampleEnvironment({appVersion: version})});
        await putReport(site, {tool, environment: sampleEnvironment({appVersion: version})});
        const today = await nextDay(site.process);
        await putReport(site, {tool, environment: sampleEnvironment({appVersion: version})});
        await putReport(site, {tool, environment: sampleEnvironment({appVersion: version})});
        const different = await putReport(site, {tool, environment: sampleEnvironment({appVersion: "0.19.0"})});

        const byDay = await site.admin.request("POST", adminPath("reportsDelete"), {body: {from: earlier, to: earlier, appVersion: version}});
        expect((byDay.body as {deleted?: number}).deleted).toBe(2);
        const byVersion = await site.admin.request("POST", adminPath("reportsDelete"), {body: {tool, appVersion: version, from: today}});
        expect((byVersion.body as {deleted?: number}).deleted).toBe(2);
        expect((await listReports(site.admin, `?tool=${tool}`)).items.map((item) => item.reportId)).toEqual([different.reportId as string]);
    });

    it("输出 20：批量删除之后，purge 之后库文件里找不到被删报告的简述与编号；没被删的还在", async () => {
        const doomed = `nbGone-${newResponseId()}`;
        const survivor = `nbKept-${newResponseId()}`;
        const tool = `del-${newResponseId().slice(0, 6)}`;
        const gone = await putReport(site, {tool, issue: doomed});
        const kept = await putReport(site, {tool: `${tool}-kept`, issue: survivor});
        expect(dataFilesContaining(site.dataDir, doomed)).not.toEqual([]);

        expect((await site.admin.request("POST", adminPath("reportsDelete"), {body: {tool}})).status).toBe(200);
        expect(outcome(await site.process.runJob("feedback", "purge"))).toEqual({status: 200, body: {status: "done"}});
        expect(dataFilesContaining(site.dataDir, doomed)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, gone.reportId as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, survivor)).not.toEqual([]);
        expect((await listReports(site.admin, `?tool=${tool}-kept`)).items.map((item) => item.reportId)).toEqual([kept.reportId as string]);
    });
});

describe("反馈列表、已读与删除（接口表，输出 19、23）", () => {
    let site: Site;
    let second: FeedbackAdmin;
    let dayA: string;
    let dayB: string;
    let dayC: string;
    /** 造数据：m1、m2 在 dayA，m3 在 dayB，m4 在 dayC；联系方式里有大小写、%、_，m3 没有联系方式。 */
    const messages: Record<"m1" | "m2" | "m3" | "m4", Json> = {} as never;
    const SECOND_PASSWORD = "second-PW-m7Xc29";

    beforeAll(async () => {
        const dataDir = await sandbox.dataDir();
        await createAdmin(sandbox, dataDir, ["editor"], PASSWORD);
        await createAdmin(sandbox, dataDir, ["second"], SECOND_PASSWORD);
        const process = await sandbox.start({dataDir, env: feedbackEnv()});
        site = {process, dataDir, admin: await signInFeedbackAdmin(process.url, "editor", PASSWORD, ADMIN_SOURCE)};
        second = await signInFeedbackAdmin(process.url, "second", SECOND_PASSWORD, "192.0.2.3");

        dayA = utcDate(await serverNow(process));
        messages.m1 = await putMessage(site, {category: "problem", title: "<script>alert(1)</script> 导出失败", body: "第一行\n第二行", contact: "Alice@Example.com"});
        messages.m2 = await putMessage(site, {category: "suggestion", title: "想要夜间模式", contact: "bob_50%@x.org"});
        dayB = await nextDay(process);
        messages.m3 = await putMessage(site, {category: "other", title: "谢谢"});
        dayC = await nextDay(process);
        messages.m4 = await putMessage(site, {category: "problem", title: "崩溃", contact: "carol@example.com", environment: sampleEnvironment({os: "macos"})});
    }, SETUP_TIMEOUT_MS);

    const idOf = (name: keyof typeof messages) => messages[name].messageId as string;
    const idsOf = (list: MessageListResponse) => list.items.map((item) => item.messageId);
    /** 按“服务端日倒序、同一天按编号”排出这几份的预期顺序。 */
    function ordered(names: readonly (keyof typeof messages)[]): string[] {
        const days: Record<string, string> = {m1: dayA, m2: dayA, m3: dayB, m4: dayC};
        return [...names].sort((left, right) => (days[left] === days[right] ? (idOf(left) < idOf(right) ? -1 : 1) : days[left]! < days[right]! ? 1 : -1)).map(idOf);
    }
    const q = (params: Record<string, string>) => `?${new URLSearchParams({pageSize: "100", ...params}).toString()}`;

    it("列表：按服务端日倒序、同一天按编号；每一项有编号、服务端日、类别、标题、正文、联系方式（没留的是 null）、环境（没附的是 null）、已读；文字照原样返回", async () => {
        const listed = await listMessages(site.admin, "?pageSize=100");
        expect(idsOf(listed)).toEqual(ordered(["m1", "m2", "m3", "m4"]));
        expect(listed.total).toBe(4);
        const byId = (name: keyof typeof messages) => listed.items.find((item) => item.messageId === idOf(name)) as unknown;
        expect(byId("m1")).toEqual({messageId: idOf("m1"), day: dayA, category: "problem", title: "<script>alert(1)</script> 导出失败", body: "第一行\n第二行", contact: "Alice@Example.com", environment: null, read: false});
        expect(byId("m3")).toEqual({messageId: idOf("m3"), day: dayB, category: "other", title: "谢谢", body: messages.m3!.body, contact: null, environment: null, read: false});
        expect(byId("m4")).toMatchObject({day: dayC, environment: sampleEnvironment({os: "macos"})});
    });

    it("category 筛选：只列这个类别；不认识的类别得 validation_failed", async () => {
        expect(idsOf(await listMessages(site.admin, q({category: "problem"})))).toEqual(ordered(["m1", "m4"]));
        expect(idsOf(await listMessages(site.admin, q({category: "suggestion"})))).toEqual(ordered(["m2"]));
        expect(idsOf(await listMessages(site.admin, q({category: "other"})))).toEqual(ordered(["m3"]));
        expect(validationFields(await site.admin.messages(q({category: "bug"})))).toEqual(["category"]);
    });

    it("from 与 to 是服务端日、含两端", async () => {
        expect(idsOf(await listMessages(site.admin, q({from: dayB, to: dayB})))).toEqual(ordered(["m3"]));
        expect(idsOf(await listMessages(site.admin, q({from: dayB})))).toEqual(ordered(["m3", "m4"]));
        expect(idsOf(await listMessages(site.admin, q({to: dayB})))).toEqual(ordered(["m1", "m2", "m3"]));
        expect(idsOf(await listMessages(site.admin, q({from: dayA, to: dayC})))).toEqual(ordered(["m1", "m2", "m3", "m4"]));
    });

    it("contact 搜索：包含这段文字、不分（ASCII）大小写；% 与 _ 与反斜杠按字面算，不是通配；没留联系方式的反馈搜不到", async () => {
        const rows: readonly (readonly [query: string, expected: readonly (keyof typeof messages)[]])[] = [
            ["alice", ["m1"]],
            ["ALICE@EXAMPLE", ["m1"]],
            ["example.com", ["m1", "m4"]],
            ["x.org", ["m2"]],
            ["%", ["m2"]],
            ["_", ["m2"]],
            ["50%", ["m2"]],
            ["bob_50%@", ["m2"]],
            ["\\", []],
            ["nobody", []],
        ];
        for (const [query, expected] of rows) {
            expect({query, ids: idsOf(await listMessages(site.admin, q({contact: query})))}).toEqual({query, ids: ordered(expected)});
        }
    });

    it("参数不合规则得 validation_failed 与那个参数", async () => {
        const cases: readonly (readonly [string, string])[] = [
            ["?page=0", "page"],
            ["?pageSize=101", "pageSize"],
            ["?from=yesterday", FROM_FIELD],
        ];
        for (const [query, field] of cases) expect({query, fields: validationFields(await site.admin.messages(query))}).toEqual({query, fields: [field]});
    });

    it("输出 23：PATCH 改已读，之后列表里是已读、unread 筛选里没有它；改回未读之后又在；所有管理员看到同一个", async () => {
        expect(idsOf(await listMessages(site.admin, q({unread: "true"})))).toEqual(ordered(["m1", "m2", "m3", "m4"]));

        const marked = await site.admin.request("PATCH", adminPath("message", {messageId: idOf("m1")}), {body: {read: true}});
        expect(marked.status).toBe(200);
        expect(idsOf(await listMessages(site.admin, q({unread: "true"})))).toEqual(ordered(["m2", "m3", "m4"]));
        const seenBySecond = (await listMessages(second, q({}))).items.find((item) => item.messageId === idOf("m1"));
        expect(seenBySecond?.read).toBe(true);
        expect(idsOf(await listMessages(second, q({unread: "true"})))).toEqual(ordered(["m2", "m3", "m4"]));
        // 别的筛选与 unread 同时给时都要满足。
        expect(idsOf(await listMessages(site.admin, q({unread: "true", category: "problem"})))).toEqual(ordered(["m4"]));

        // 由另一位管理员改回未读：第一位看到的也是未读。
        expect((await second.request("PATCH", adminPath("message", {messageId: idOf("m1")}), {body: {read: false}})).status).toBe(200);
        expect((await listMessages(site.admin, q({}))).items.find((item) => item.messageId === idOf("m1"))?.read).toBe(false);
        expect(idsOf(await listMessages(site.admin, q({unread: "true"})))).toEqual(ordered(["m1", "m2", "m3", "m4"]));
        // 重复改成同一个状态也成功。
        expect((await site.admin.request("PATCH", adminPath("message", {messageId: idOf("m1")}), {body: {read: false}})).status).toBe(200);
    });

    it("PATCH 的请求体不合规则得 validation_failed，已读不变；改不存在的编号得 404 not_found", async () => {
        for (const body of [{}, {read: "yes"}, {read: 1}]) {
            expect(validationFields(await site.admin.request("PATCH", adminPath("message", {messageId: idOf("m2")}), {body}))).toBeInstanceOf(Array);
        }
        expect((await listMessages(site.admin, q({}))).items.find((item) => item.messageId === idOf("m2"))?.read).toBe(false);
        expect(failure(await site.admin.request("PATCH", adminPath("message", {messageId: newResponseId()}), {body: {read: true}}))).toEqual(error(404, "not_found"));
    });

    it("DELETE messages/:messageId：回 {}，之后列表里没有它、用量的份数减一；再删得 404 not_found", async () => {
        const extra = await putMessage(site, {title: "要删的一份"});
        const before = (await usageOf(site.admin)).messages;
        const removed = await site.admin.request("DELETE", adminPath("message", {messageId: extra.messageId as string}));
        expect({status: removed.status, valid: Value.Check(EmptyResponse, removed.body)}).toEqual({status: 200, valid: true});
        expect(idsOf(await listMessages(site.admin, q({}))).includes(extra.messageId as string)).toBe(false);
        const after = (await usageOf(site.admin)).messages;
        expect({rows: after.rows, fewerBytes: after.bytes < before.bytes}).toEqual({rows: before.rows - 1, fewerBytes: true});
        expect(failure(await site.admin.request("DELETE", adminPath("message", {messageId: extra.messageId as string})))).toEqual(error(404, "not_found"));
    });
});

describe("用量（接口表 GET usage，输出 21）", () => {
    it("两张表各自的份数、字节数与上限：空表是 0 份 0 字节；上限取配置（MiB 按 1048576 字节算）；记入之后份数与字节数增加，删除之后减少，删空回到 0", async () => {
        const site = await startSite({
            NB_SITE_FEEDBACK_ISSUE_MAX_ROWS: "7",
            NB_SITE_FEEDBACK_ISSUE_MAX_MIB: "2",
            NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS: "9",
            NB_SITE_FEEDBACK_MESSAGE_MAX_MIB: "3",
        });
        const empty = await usageOf(site.admin);
        expect(empty).toEqual({issues: {rows: 0, bytes: 0, maxRows: 7, maxBytes: 2 * 1_048_576}, messages: {rows: 0, bytes: 0, maxRows: 9, maxBytes: 3 * 1_048_576}});

        const first = await putReport(site);
        const afterOne = (await usageOf(site.admin)).issues;
        const second = await putReport(site, {issue: "更长的简述".repeat(50)});
        const afterTwo = (await usageOf(site.admin)).issues;
        const message = await putMessage(site);
        const withMessage = await usageOf(site.admin);
        expect([afterOne.rows, afterTwo.rows, withMessage.issues.rows, withMessage.messages.rows]).toEqual([1, 2, 2, 1]);
        expect(afterOne.bytes).toBeGreaterThan(0);
        expect(afterTwo.bytes).toBeGreaterThan(afterOne.bytes);
        expect(withMessage.messages.bytes).toBeGreaterThan(0);

        await site.admin.removeReport(second.reportId as string);
        expect((await usageOf(site.admin)).issues).toMatchObject({rows: 1, bytes: afterOne.bytes});
        await site.admin.removeReport(first.reportId as string);
        await site.admin.removeMessage(message.messageId as string);
        expect(await usageOf(site.admin)).toEqual(empty);
    }, SETUP_TIMEOUT_MS);
});

describe("验收 7：报告与反馈、拨一年后 purge、批量删除", () => {
    it("交一批报告与一份反馈：按工具筛到报告、汇总份数对得上，按联系方式搜到反馈；时钟拨到一年后触发 purge：都还在；按工具批量删除后 usage 份数减少；不带筛选的批量删除得 validation_failed", async () => {
        const site = await startSite();
        const batch = [sampleReport({tool: "tool_a"}), sampleReport({tool: "tool_a"}), sampleReport({tool: "tool_a"}), sampleReport({tool: "tool_b"}), sampleReport({tool: "tool_b"})];
        const submitted = await submitIssues(site.process.url, sampleIssueBatch(batch), {from: freshSource()});
        expect((submitted.body as {results: {status: string}[]}).results.map((result) => result.status)).toEqual(new Array<string>(5).fill("recorded"));
        const message = await putMessage(site, {contact: "Reader@Example.com", title: "一年后还在"});

        const expectAllPresent = async (admin: FeedbackAdmin): Promise<void> => {
            expect((await listReports(admin, "?tool=tool_a")).total).toBe(3);
            expect(await summaryOf(admin)).toEqual([{tool: "tool_a", count: 3}, {tool: "tool_b", count: 2}]);
            expect((await listMessages(admin, "?contact=reader%40example")).items.map((item) => item.messageId)).toEqual([message.messageId as string]);
            const used = await usageOf(admin);
            expect([used.issues.rows, used.messages.rows]).toEqual([5, 1]);
        };
        await expectAllPresent(site.admin);

        // 一年之后：管理员的会话可能已经过期，重新登录再看。
        await site.process.advanceClock(400 * DAY_MS);
        expect(outcome(await site.process.runJob("feedback", "purge"))).toEqual({status: 200, body: {status: "done"}});
        const later = await signInFeedbackAdmin(site.process.url, "editor", PASSWORD, ADMIN_SOURCE);
        await expectAllPresent(later);

        const removed = await later.request("POST", adminPath("reportsDelete"), {body: {tool: "tool_a"}});
        expect({status: removed.status, deleted: (removed.body as {deleted?: number}).deleted}).toEqual({status: 200, deleted: 3});
        expect((await usageOf(later)).issues.rows).toBe(2);
        expect(validationFields(await later.request("POST", adminPath("reportsDelete"), {body: {}}))).toBeInstanceOf(Array);
        expect((await usageOf(later)).issues.rows).toBe(2);
    }, SETUP_TIMEOUT_MS);
});

describe("验收 8：报告表的份数上限设为当前份数", () => {
    it("设为当前份数后新报告得 storage_full，反馈照常记入；删掉一份后恢复记入", async () => {
        const dataDir = await sandbox.dataDir();
        await createAdmin(sandbox, dataDir, ["editor"], PASSWORD);
        const first = await sandbox.start({dataDir, env: feedbackEnv()});
        const before: Site = {process: first, dataDir, admin: await signInFeedbackAdmin(first.url, "editor", PASSWORD, ADMIN_SOURCE)};
        const kept = await putReport(before);
        const second = await putReport(before);
        await first.stop();

        // 上限只能经环境变量设：用同一个数据目录、把报告表的份数上限设成当前的 2 份重新起。
        const restarted = await sandbox.start({dataDir, env: feedbackEnv({NB_SITE_FEEDBACK_ISSUE_MAX_ROWS: "2"})});
        const site: Site = {process: restarted, dataDir, admin: await signInFeedbackAdmin(restarted.url, "editor", PASSWORD, ADMIN_SOURCE)};
        expect((await usageOf(site.admin)).issues).toMatchObject({rows: 2, maxRows: 2});
        const blocked = await submitIssues(restarted.url, sampleIssueBatch([sampleReport()]), {from: freshSource()});
        expect({...outcome(blocked), retryAfter: blocked.headers.get("Retry-After")}).toEqual({status: 503, body: {code: "storage_full"}, retryAfter: "3600"});
        expect((await submitMessage(restarted.url, sampleMessage(), {from: freshSource()})).status).toBe(201);

        await site.admin.removeReport(second.reportId as string);
        const resumed = sampleReport();
        const response = await submitIssues(restarted.url, sampleIssueBatch([resumed]), {from: freshSource()});
        expect((response.body as {results: {status: string}[]}).results.map((result) => result.status)).toEqual(["recorded"]);
        expect((await listReports(site.admin)).items.map((item) => item.reportId).sort()).toEqual([kept.reportId as string, resumed.reportId as string].sort());
    }, SETUP_TIMEOUT_MS);
});

describe("配置：报告与反馈的八个变量（site.feedback 配置表，site.operations 输出 1）", () => {
    it("取值不合格时启动失败：config_invalid，problems 写变量名与问题词，端口没监听；合格的边界值能启动", async () => {
        const dataDir = await sandbox.dataDir();
        const cases: readonly (readonly [name: string, value: string, problem: string])[] = [
            ["NB_SITE_FEEDBACK_ISSUE_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_LIMIT", "1000001", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_POST_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_POST_LIMIT", "1.5", "not_integer"],
            ["NB_SITE_FEEDBACK_MESSAGE_LIMIT", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_MESSAGE_LIMIT", "abc", "not_integer"],
            ["NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT", "1000001", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_ROWS", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_ROWS", "10000001", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_MIB", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_MIB", "100001", "out_of_range"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS", "10000001", "out_of_range"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_MIB", "0", "out_of_range"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_MIB", "1.5", "not_integer"],
        ];
        for (const [name, value, problem] of cases) {
            const result = await sandbox.run("serve", {dataDir, env: {[name]: value}});
            expect({name, value, exitCode: result.exitCode, code: result.failure?.code, problems: result.failure?.problems}).toEqual({name, value, exitCode: expect.not.stringMatching(/^0$/u) as unknown as number, code: "config_invalid", problems: [{name, problem}]});
            expect({name, leaked: result.stderr.includes(`"${value}"`)}).toEqual({name, leaked: false});
        }

        const boundaries: readonly (readonly [string, string])[] = [
            ["NB_SITE_FEEDBACK_ISSUE_LIMIT", "1"],
            ["NB_SITE_FEEDBACK_ISSUE_POST_LIMIT", "1000000"],
            ["NB_SITE_FEEDBACK_MESSAGE_LIMIT", "1"],
            ["NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT", "1000000"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_ROWS", "10000000"],
            ["NB_SITE_FEEDBACK_ISSUE_MAX_MIB", "100000"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS", "1"],
            ["NB_SITE_FEEDBACK_MESSAGE_MAX_MIB", "1"],
        ];
        for (const [name, value] of boundaries) {
            const result = await sandbox.run("migrate", {dataDir, env: {[name]: value}});
            expect({name, value, exitCode: result.exitCode}).toEqual({name, value, exitCode: 0});
        }
    }, 4 * SETUP_TIMEOUT_MS);
});
