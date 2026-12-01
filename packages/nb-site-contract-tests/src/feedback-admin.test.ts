/**
 * 反馈模块管理接口的黑盒合同：docs/specs/site/feedback.md 的接口表、输出 1 到 5、7、8、14、15、配置表与验收 1、6 里管理接口的那一半
 * （输出 16 到 18 是管理面板，不在这里）。起真实的 `nb-site` 进程，只经 HTTP 与命令行看它；断言只用 Spec 写明的状态码、码、字段，
 * 响应的形状用合同包导出的 schema 核对。权限用真实的账号模块：管理员由 `create-admin` 命令建，普通用户经注册建。
 *
 * 应用用的两个地址在 `feedback-ingest.test.ts`；这里只把“交答卷”当作造数据的手段，用来看汇总与逐份答卷。
 * 随时间变化的行为（问卷到期、发布时刻之后 90 天的上界）经测试控制入口拨时钟；拨过的时间只往前走，每个用例从 `advanceClock`
 * 返回的当前时间算期望值。每一组各起自己的进程。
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
    CLOSES_WITHIN_DAYS,
    MAX_PUBLISHED,
    ResponseListResponse,
    SurveyDetail,
    SurveyListResponse,
    SurveyResults,
    TEXT_BUDGET,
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
    sampleResponse,
    sampleSurvey,
    signInFeedbackAdmin,
    submitResponse,
    utcDate,
    utcSecond,
    type FeedbackAdmin,
    type Json,
} from "./testing/feedback";
import {cookieJar, createAdmin, identityRequest, type CookieJar} from "./testing/identity";
import {useSiteSandbox, type Env, type JsonResponse, type SiteProcess} from "./testing/site";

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
