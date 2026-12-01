/**
 * 应用用的两个地址（取问卷、交答卷）的黑盒合同：docs/specs/feedback/protocol.md 输出 1 到 12、验收 1、2，
 * docs/specs/site/feedback.md 输出 5、6、9 到 14 与验收 2 到 6 里与应用地址相关的部分。起真实的 `nb-site` 进程，只经 HTTP、
 * 管理接口与数据目录的文件看它；断言只用 Spec 写明的状态码、码、字段与响应头。管理接口本身的合同在 `feedback-admin.test.ts`。
 *
 * 来源地址：进程信任回环上的代理，每个请求带自己的 `X-Forwarded-For`（`testing/feedback.ts`）。除专测限流的几组外，
 * 三个额度都设到碰不到；专测限流的用例各起自己的进程，用小额度。随时间变化的行为（限流的时间窗、问卷到期、答卷保留天数）
 * 经测试控制入口拨时钟、立即跑 `feedback` 模块的 `purge`；拨过的时间只往前走，所以每个用例从 `advanceClock` 返回的当前时间算期望值。
 *
 * 管理接口只当造数据的手段：新建、发布、关闭、删除，它们的合同不在本文件里再测。同一进程上的用例共用问卷的 5 份并发发布上限，
 * 所以共用进程的几组在 `afterEach` 里删掉全部问卷。
 *
 * 时间预算：起进程、登录放在各组的 `beforeAll` 里；用例只发请求。超出 200 毫秒的用例在旁边写明原因。
 *
 * 本文件测不到、在别处的：
 * - IPv6 来源按 /64 与 /48 合计、来源数的上限：合同测试只能从回环发请求，在限流包与反馈包的单测里。
 * - 并发提交时份数上限、每小时额度不被突破的事务边界：这里只测验收 6 的一个名额两个来源；更细的交错在反馈包的 `store.test.ts`。
 * - 磁盘写满：只在反馈包里用注入的错误覆盖。
 */

import {beforeAll, afterEach, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {IngestErrorBody, ResponseAccepted, ResponseListResponse, RESPONSE_MAX_BYTES, SurveyDetail, SurveyListBody, SurveyListResponse, SurveyResults, SurveySchema} from "@notnotype/nb-site-feedback-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {holdWriteLock} from "./testing/fault";
import {
    adminPath,
    FEEDBACK_INGEST_HOST,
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
import {dataFilesContaining} from "./testing/files";
import {createAdmin, cookieJar, login} from "./testing/identity";
import {useSiteSandbox, type Env, type JsonResponse, type LogLine, type SiteProcess} from "./testing/site";
import {heartbeatReport, sendReport} from "./testing/telemetry";

const sandbox = useSiteSandbox("nb-site-contract-tests feedback-ingest.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const PASSWORD = "feedback-PW-k4Tn83";
const ADMIN_SOURCE = "192.0.2.1";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** 取问卷、交答卷的限流窗口（`site.feedback` 输出 12 引 `site.telemetry-ingest` 输出 9：每小时的 0、10、20 分起）。 */
const WINDOW_MS = 600_000;

/** 一个沙箱进程、它的数据目录与一个管理员会话。 */
interface Site {
    readonly process: SiteProcess;
    readonly dataDir: string;
    readonly admin: FeedbackAdmin;
}

/** 建一个账号为 `editor` 的管理员，起进程（`env` 盖在 `feedbackEnv()` 之上），登录。 */
async function startSite(env: Env = {}, dataDir?: string): Promise<Site> {
    const dir = dataDir ?? (await sandbox.dataDir());
    if (dataDir === undefined) await createAdmin(sandbox, dir, ["editor"], PASSWORD);
    const process = await sandbox.start({dataDir: dir, env: feedbackEnv(env)});
    return {process, dataDir: dir, admin: await signInFeedbackAdmin(process.url, "editor", PASSWORD, ADMIN_SOURCE)};
}

/** 进程看到的当前时间：拨 1 毫秒，取它返回的 `now`。 */
function serverNow(site: SiteProcess): Promise<number> {
    return site.advanceClock(1);
}

/** 把进程的时钟拨到下一个限流窗口的开头，之后的请求落在一个新的窗口里；返回拨过之后的当前时间。 */
async function toNextWindow(site: SiteProcess, windowMs: number): Promise<number> {
    const now = await serverNow(site);
    return site.advanceClock(windowMs - (now % windowMs));
}

/** 创建并发布一份合格的问卷，截止时刻在进程此刻之后 30 天。 */
async function publishSample(site: Site, overrides: Json = {}): Promise<string> {
    return site.admin.createPublished(sampleSurvey(await serverNow(site.process), overrides));
}

function outcome(response: {readonly status: number; readonly body: unknown}): {readonly status: number; readonly body: unknown} {
    return {status: response.status, body: response.body};
}

/** 失败的回应：先核对响应体的形状（协议输出 11），再给出状态码与响应体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(IngestErrorBody, response.body)).toBe(true);
    return outcome(response);
}

const invalid = (field: string | null) => ({status: 400, body: {code: "invalid_response", field}});
const recorded = {status: 201, body: {duplicate: false}};
const resent = {status: 200, body: {duplicate: true}};
const rejected = (status: number, code: string) => ({status, body: {code}});

/** 进程写出这个请求的 `http.request` 那一行（按响应头 `X-Request-Id` 找）。日志与响应各走各的管道，要等它到。 */
async function requestLine(site: SiteProcess, response: {readonly headers: Headers}): Promise<LogLine> {
    const requestId = response.headers.get("X-Request-Id");
    if (requestId === null) throw new Error("response has no X-Request-Id");
    return waitUntil("http.request line for the request", () => site.logs().find((line) => line.event === "http.request" && line.requestId === requestId));
}

/** 429 与整数秒的 `Retry-After`，至少 1、至多 `maxSeconds`。 */
function expectRateLimited(response: JsonResponse, maxSeconds: number): void {
    expect(failure(response)).toEqual(rejected(429, "rate_limited"));
    const retryAfter = response.headers.get("Retry-After");
    expect(retryAfter).toMatch(/^\d+$/u);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(retryAfter)).toBeLessThanOrEqual(maxSeconds);
}

/** 管理员看一份问卷的逐份答卷（第一页，每页 100 份）。 */
async function listResponses(admin: FeedbackAdmin, id: string): Promise<ResponseListResponse> {
    const response = await admin.responses(id, "?pageSize=100");
    expect({status: response.status, valid: Value.Check(ResponseListResponse, response.body)}).toEqual({status: 200, valid: true});
    return response.body as ResponseListResponse;
}

/** 汇总里一道题某个取值的次数；没有这一项当作 0。 */
async function tally(admin: FeedbackAdmin, id: string): Promise<{readonly responseCount: number; readonly counts: (question: string, choice: string) => number; readonly answered: (question: string) => number}> {
    const response = await admin.results(id);
    expect({status: response.status, valid: Value.Check(SurveyResults, response.body)}).toEqual({status: 200, valid: true});
    const body = response.body as SurveyResults;
    const question = (name: string) => body.questions.find((item) => item.id === name);
    return {responseCount: body.responseCount, counts: (name, choice) => question(name)?.counts[choice] ?? 0, answered: (name) => question(name)?.answered ?? 0};
}

/** 清单里的问卷编号，按清单的顺序。 */
async function listedIds(url: string, from?: string): Promise<string[]> {
    const response = await fetchSurveys(url, from === undefined ? {} : {from});
    expect({status: response.status, valid: Value.Check(SurveyListBody, response.body)}).toEqual({status: 200, valid: true});
    return (response.body as {readonly surveys: readonly {readonly id: string}[]}).surveys.map((survey) => survey.id);
}

/** 恰好 `bytes` 字节的请求体：合格的答卷加一个多余的 `pad` 字段，用 `x` 补齐。 */
function padded(surveyId: string, bytes: number): string {
    const response = sampleResponse(surveyId);
    const bare = JSON.stringify({...response, pad: ""});
    return JSON.stringify({...response, pad: "x".repeat(bytes - Buffer.byteLength(bare))});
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

describe("取问卷与交答卷（协议输出 1 到 8、10、11，验收 1，Smoke）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    afterEach(async () => {
        await site.admin.removeAll();
    });

    it("验收 1：发布后取得到；交一份后关闭，取不到，用已记入的编号重发得 200 重发，用新编号提交得 410（协议验收 1）", async () => {
        const id = await publishSample(site);
        expect(await listedIds(site.process.url)).toEqual([id]);

        const response = sampleResponse(id);
        expect(outcome(await submitResponse(site.process.url, response))).toEqual(recorded);
        await site.admin.close(id);

        expect(await listedIds(site.process.url)).toEqual([]);
        expect(outcome(await submitResponse(site.process.url, response))).toEqual(resent);
        expect(failure(await submitResponse(site.process.url, sampleResponse(id)))).toEqual(rejected(410, "survey_closed"));
    });

    it("输出 1：没有问卷时是空数组；serverTime 写到秒的 UTC 且就是进程此刻；响应不缓存；草稿不在清单里", async () => {
        const empty = await fetchSurveys(site.process.url);
        const now = await serverNow(site.process);
        expect(empty.status).toBe(200);
        expect(Value.Check(SurveyListBody, empty.body)).toBe(true);
        expect((empty.body as {readonly surveys: unknown[]}).surveys).toEqual([]);
        expect(empty.headers.get("Cache-Control")).toContain("no-store");

        // serverTime 是请求到达服务端那一刻：不早于上一次拨钟之前的整秒，也不晚于这次拨钟之后的请求时限。
        const {serverTime} = empty.body as {readonly serverTime: string};
        expect(Date.parse(serverTime)).toBeLessThanOrEqual(now);
        expect(Date.parse(serverTime)).toBeGreaterThan(now - 60_000);

        await site.admin.create(sampleSurvey(now));
        expect(await listedIds(site.process.url)).toEqual([]);
    });

    it("输出 1：清单里的问卷就是发布的内容加编号，每一份都合问卷格式；带的查询参数被忽略", async () => {
        const now = await serverNow(site.process);
        const content = sampleSurvey(now, {audience: {os: ["linux"], minInstallDays: 3}});
        const id = await site.admin.createPublished(content);
        const response = await fetchSurveys(site.process.url, {query: "?surveyId=other&page=2&x=1"});
        expect(response.status).toBe(200);
        const {surveys} = response.body as {readonly surveys: readonly unknown[]};
        expect(surveys).toEqual([{id, ...content}]);
        expect(surveys.every((survey) => Value.Check(SurveySchema, survey))).toBe(true);
    });

    it("输出 1：按发布时间从早到晚排，不按创建先后", async () => {
        const now = await serverNow(site.process);
        const drafts = [await site.admin.create(sampleSurvey(now)), await site.admin.create(sampleSurvey(now)), await site.admin.create(sampleSurvey(now))];
        const order = [drafts[2]!, drafts[0]!, drafts[1]!];
        for (const id of order) {
            await site.admin.publish(id);
            // 发布时刻在库里是毫秒：拨开一秒，几份的发布时刻一定分得出先后。
            await site.process.advanceClock(1000);
        }
        expect(await listedIds(site.process.url)).toEqual(order);
    });

    it("输出 2：合格的答卷得 201 与 duplicate 为 false；带环境、不带环境、只答必答题都收", async () => {
        const id = await publishSample(site);
        const withEnvironment = await submitResponse(site.process.url, sampleResponse(id, {environment: sampleEnvironment()}));
        const without = await submitResponse(site.process.url, sampleResponse(id));
        const minimal = await submitResponse(site.process.url, sampleResponse(id, {answers: {genre: "short"}}));
        expect([outcome(withEnvironment), outcome(without), outcome(minimal)]).toEqual([recorded, recorded, recorded]);
        expect([withEnvironment, without, minimal].every((response) => Value.Check(ResponseAccepted, response.body))).toBe(true);
        expect((await tally(site.admin, id)).responseCount).toBe(3);
    });

    it("site.feedback 输出 6：记入的是问卷编号、答卷编号、服务端日、每题的答案与附上的环境；没带环境的是 null", async () => {
        const id = await publishSample(site);
        const now = await serverNow(site.process);
        const withEnvironment = sampleResponse(id, {environment: sampleEnvironment({os: "macos", channel: "canary", form: "cli", locale: "en-US"})});
        const without = sampleResponse(id, {answers: {genre: "other", comment: "😀 plain\ttext"}});
        await submitResponse(site.process.url, withEnvironment);
        await submitResponse(site.process.url, without);

        const {items} = await listResponses(site.admin, id);
        const byId = new Map(items.map((item) => [item.responseId, item]));
        expect(items).toHaveLength(2);
        expect(byId.get(withEnvironment.responseId as string) as unknown).toEqual({responseId: withEnvironment.responseId, day: utcDate(now), answers: withEnvironment.answers, environment: withEnvironment.environment});
        expect(byId.get(without.responseId as string) as unknown).toEqual({responseId: without.responseId, day: utcDate(now), answers: without.answers, environment: null});
    });

    it("输出 3：同一份问卷下同一个编号再次到达得 200 重发，记入的仍是第一次；别的问卷下同一个编号是新的一份", async () => {
        const id = await publishSample(site);
        const other = await publishSample(site);
        const first = sampleResponse(id, {answers: {genre: "long", comment: "first"}});
        expect(outcome(await submitResponse(site.process.url, first))).toEqual(recorded);
        const again = await submitResponse(site.process.url, first);
        const different = await submitResponse(site.process.url, {...first, answers: {genre: "short", comment: "second"}, environment: sampleEnvironment()});
        const elsewhere = await submitResponse(site.process.url, {...first, surveyId: other});

        expect(Value.Check(ResponseAccepted, again.body)).toBe(true);
        expect([outcome(again), outcome(different), outcome(elsewhere)]).toEqual([resent, resent, recorded]);
        const {items} = await listResponses(site.admin, id);
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({responseId: first.responseId, answers: first.answers, environment: null});
    });

    it("输出 3、site.feedback 输出 14：管理员删掉一份答卷之后，用同一个编号再交按新的答卷处理", async () => {
        const id = await publishSample(site);
        const response = sampleResponse(id);
        await submitResponse(site.process.url, response);
        await site.admin.removeResponse(id, response.responseId as string);
        expect(outcome(await submitResponse(site.process.url, response))).toEqual(recorded);
    });

    it("输出 4：没有这份问卷（从没有过、还是草稿、已被删除）得 404 survey_not_found；已删除的问卷连已记入的编号也是 404", async () => {
        const draft = await site.admin.create(sampleSurvey(await serverNow(site.process)));
        const deleted = await publishSample(site);
        const recordedBefore = sampleResponse(deleted);
        await submitResponse(site.process.url, recordedBefore);
        await site.admin.remove(deleted);

        const notFound = rejected(404, "survey_not_found");
        expect(failure(await submitResponse(site.process.url, sampleResponse("never-existed")))).toEqual(notFound);
        expect(failure(await submitResponse(site.process.url, sampleResponse(draft)))).toEqual(notFound);
        expect(failure(await submitResponse(site.process.url, sampleResponse(deleted)))).toEqual(notFound);
        expect(failure(await submitResponse(site.process.url, recordedBefore))).toEqual(notFound);
    });

    it("输出 5：管理员关闭之后得 410 survey_closed、答卷不记入，关闭前记入的编号重发得 200 重发", async () => {
        const id = await publishSample(site);
        const before = sampleResponse(id);
        await submitResponse(site.process.url, before);
        await site.admin.close(id);

        const late = sampleResponse(id);
        expect(failure(await submitResponse(site.process.url, late))).toEqual(rejected(410, "survey_closed"));
        expect(outcome(await submitResponse(site.process.url, before))).toEqual(resent);
        expect((await tally(site.admin, id)).responseCount).toBe(1);
    });

    it("输出 5：截止时刻一到，不必有人关闭，也得 410、从清单里消失，已记入的编号重发仍得 200 重发（site.feedback 输出 4）", async () => {
        const now = await serverNow(site.process);
        const id = await site.admin.createPublished(sampleSurvey(now, {closesAt: utcSecond(now + HOUR_MS)}));
        const before = sampleResponse(id);
        await submitResponse(site.process.url, before);
        expect(await listedIds(site.process.url)).toEqual([id]);

        await site.process.advanceClock(2 * HOUR_MS);
        expect(await listedIds(site.process.url)).toEqual([]);
        expect(failure(await submitResponse(site.process.url, sampleResponse(id)))).toEqual(rejected(410, "survey_closed"));
        expect(outcome(await submitResponse(site.process.url, before))).toEqual(resent);
        const listed = await site.admin.request("GET", adminPath("surveys"));
        expect(Value.Check(SurveyListResponse, listed.body)).toBe(true);
        expect((listed.body as SurveyListResponse).items.find((item) => item.id === id)).toMatchObject({state: "closed", responseCount: 1});
    });

    it("输出 7：答卷不合格时整份拒收，得 400 invalid_response 与出问题的字段；一份都没有记入", async () => {
        const id = await publishSample(site);
        const build = (overrides: Json = {}, answers: Json = {}): Json => sampleResponse(id, {...overrides, answers: sampleAnswers(answers)});
        /** 名字、请求体（对象或原文）、期望的 `field`；`nested` 为真时，`field` 的子路径（`answers.tools.1`）也算。 */
        type Case = readonly [name: string, body: unknown, field: string | null, nested?: true];
        const cases: readonly Case[] = [
            ["多出不认识的字段", build({extra: 1}), "extra"],
            ["没有 surveyId", (({surveyId: _drop, ...rest}) => rest)(build() as {surveyId: string}), "surveyId"],
            ["surveyId 不合写法", build({surveyId: "Bad Id"}), "surveyId"],
            ["responseId 21 个字符", build({responseId: "a".repeat(21)}), "responseId"],
            ["responseId 65 个字符", build({responseId: "a".repeat(65)}), "responseId"],
            ["responseId 含不许的字符", build({responseId: `${"a".repeat(21)}=`}), "responseId"],
            ["没有 answers", (({answers: _drop, ...rest}) => rest)(build() as {answers: unknown}), "answers"],
            ["answers 是数组", sampleResponse(id, {answers: []}), "answers"],
            ["answers 是字符串", sampleResponse(id, {answers: "long"}), "answers"],
            ["答了问卷里没有的题", build({}, {nope: "x"}), "answers.nope"],
            ["必答题没答", sampleResponse(id, {answers: {tools: ["agent"]}}), "answers.genre"],
            ["单选不是这一题的选项", build({}, {genre: "nope"}), "answers.genre"],
            ["单选答了数字", build({}, {genre: 1}), "answers.genre"],
            ["单选答了数组", build({}, {genre: ["long"]}), "answers.genre"],
            ["多选答了字符串", build({}, {tools: "agent"}), "answers.tools", true],
            ["多选里有重复", build({}, {tools: ["agent", "agent"]}), "answers.tools", true],
            ["多选超过 maxChoices", build({}, {tools: ["agent", "story", "canon"]}), "answers.tools", true],
            ["多选是空数组", build({}, {tools: []}), "answers.tools", true],
            ["多选里有不是选项的", build({}, {tools: ["nope"]}), "answers.tools", true],
            ["多选里有数字", build({}, {tools: [1]}), "answers.tools", true],
            ["评分 0", build({}, {overall: 0}), "answers.overall"],
            ["评分 6", build({}, {overall: 6}), "answers.overall"],
            ["评分 3.5", build({}, {overall: 3.5}), "answers.overall"],
            ["评分是字符串", build({}, {overall: "3"}), "answers.overall"],
            ["文字是空串", build({}, {comment: ""}), "answers.comment"],
            ["文字只有空白", build({}, {comment: " \n\t "}), "answers.comment"],
            ["文字 201 个码点", build({}, {comment: "a".repeat(201)}), "answers.comment"],
            ["文字 201 个四字节码点（按码点超限）", build({}, {comment: "😀".repeat(201)}), "answers.comment"],
            ["文字含控制字符 U+0001", build({}, {comment: "a\u0001b"}), "answers.comment"],
            ["文字含空字符 U+0000", build({}, {comment: "a\u0000b"}), "answers.comment"],
            ["文字含回车 U+000D", build({}, {comment: "a\rb"}), "answers.comment"],
            ["文字含单独的代理码点", build({}, {comment: "a\ud800b"}), "answers.comment"],
            ["文字答了数字", build({}, {comment: 5}), "answers.comment"],
            ["环境缺一项", build({environment: (({os: _drop, ...rest}) => rest)(sampleEnvironment() as {os: string})}), "environment.os"],
            ["环境的系统不在取值表里", build({environment: sampleEnvironment({os: "bsd"})}), "environment.os"],
            ["环境的渠道不在取值表里", build({environment: sampleEnvironment({channel: "nightly"})}), "environment.channel"],
            ["环境的形态不在取值表里", build({environment: sampleEnvironment({form: "web"})}), "environment.form"],
            ["环境的语言不在取值表里", build({environment: sampleEnvironment({locale: "ja-JP"})}), "environment.locale"],
            ["环境的版本号不合写法", build({environment: sampleEnvironment({appVersion: "v1"})}), "environment.appVersion"],
            ["环境的版本号 33 个字符", build({environment: sampleEnvironment({appVersion: `1.0.0-${"a".repeat(27)}`})}), "environment.appVersion"],
            ["环境多出不认识的字段", build({environment: sampleEnvironment({extra: 1})}), "environment.extra"],
            ["环境不是对象", build({environment: "linux"}), "environment"],
            ["请求体不是 JSON", "{not json", null],
            ["请求体是 JSON 数组", "[]", null],
            ["请求体是 null", "null", null],
            ["请求体是数字", "3", null],
            ["请求体是空的", "", null],
        ];

        const results: {readonly name: string; readonly got: unknown}[] = [];
        for (const [name, body, field, nested] of cases) {
            const response = await submitResponse(site.process.url, body);
            const got = failure(response);
            const actual = (got.body as {readonly field?: unknown}).field;
            // 数组里某一项的问题，Spec 只要求指向那道题；写成 `answers.tools.1` 也算。
            const normalized = nested === true && typeof actual === "string" && field !== null && actual.startsWith(`${field}.`) ? field : actual;
            results.push({name, got: {status: got.status, code: (got.body as {readonly code?: unknown}).code, field: normalized}});
        }
        expect(results).toEqual(cases.map(([name, , field]) => ({name, got: {status: 400, code: "invalid_response", field}})));
        expect((await tally(site.admin, id)).responseCount).toBe(0);
    });

    it("输入一节：合格的边界值照收：多选恰好 maxChoices、评分 1 与 5、文字恰好 maxLength 个码点、含换行与制表、首尾空白、选答题不答", async () => {
        const id = await publishSample(site);
        const answersList: Json[] = [
            {genre: "long", tools: ["agent", "story"]},
            {genre: "long", tools: ["canon"]},
            {genre: "long", overall: 1},
            {genre: "long", overall: 5},
            {genre: "long", comment: "😀".repeat(200)},
            {genre: "long", comment: "a".repeat(200)},
            {genre: "long", comment: "第一行\n\t第二行"},
            {genre: "long", comment: "  留白  "},
            {genre: "other"},
        ];
        const statuses: number[] = [];
        for (const answers of answersList) statuses.push((await submitResponse(site.process.url, sampleResponse(id, {answers}))).status);
        expect(statuses).toEqual(answersList.map(() => 201));
    });

    it("输入一节、输出 7：内容类型不是 application/json、或带压缩得 400，field 为 null；带参数、大小写不同的 application/json 与 identity 编码照收", async () => {
        const id = await publishSample(site);
        const send = (headers: Record<string, string | null>) => submitResponse(site.process.url, sampleResponse(id), {headers});
        const wrong: Record<string, string | null>[] = [{"Content-Type": "text/plain"}, {"Content-Type": null}, {"Content-Encoding": "gzip"}, {"Content-Type": "application/json; charset=utf-8, text/plain"}];
        for (const headers of wrong) expect({headers, got: failure(await send(headers))}).toEqual({headers, got: invalid(null)});
        const fine: Record<string, string | null>[] = [{"Content-Type": "application/json; charset=utf-8"}, {"Content-Type": "Application/JSON"}, {"Content-Encoding": "identity"}];
        for (const headers of fine) expect({headers, status: (await send(headers)).status}).toEqual({headers, status: 201});
    });

    it("输出 8：带 Cookie 与 Authorization 的请求照常处理，两个地址都一样", async () => {
        const id = await publishSample(site);
        const headers = {Cookie: "session=nbCookieValue-Qz81Lm", Authorization: "Bearer nbBearerValue-Wx52Kp"};
        const listed = await fetchSurveys(site.process.url, {headers});
        const submitted = await submitResponse(site.process.url, sampleResponse(id), {headers});
        expect([listed.status, outcome(submitted)]).toEqual([200, recorded]);
        expect((listed.body as {readonly surveys: readonly {readonly id: string}[]}).surveys.map((survey) => survey.id)).toEqual([id]);
    });

    it("protocol 输入一节：不回应跨域预检，不回跨域头", async () => {
        const url = new URL("feedback/v1/responses", site.process.url);
        const preflight = await fetch(url, {
            method: "OPTIONS",
            headers: {Host: FEEDBACK_INGEST_HOST, Origin: "https://example.test", "Access-Control-Request-Method": "POST", "X-Forwarded-For": "198.51.100.10"},
        });
        await preflight.arrayBuffer();
        expect(preflight.status).toBeGreaterThanOrEqual(400);
        expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });

    it("输出 10：请求体恰好 64 KiB 不是 413，多 1 字节与分块传输的大请求体得 413 payload_too_large；过大且内容类型不对时先报内容类型", async () => {
        const id = await publishSample(site);
        const exact = padded(id, RESPONSE_MAX_BYTES);
        const over = padded(id, RESPONSE_MAX_BYTES + 1);
        expect([Buffer.byteLength(exact), Buffer.byteLength(over)]).toEqual([RESPONSE_MAX_BYTES, RESPONSE_MAX_BYTES + 1]);

        // 恰好在上限内的请求体读得出，之后因为多了 `pad` 字段才被拒收：说明被拒收的原因不是大小。
        expect(failure(await submitResponse(site.process.url, exact))).toEqual(invalid("pad"));
        expect(failure(await submitResponse(site.process.url, over))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await submitResponse(site.process.url, chunked(padded(id, 100_000))))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await submitResponse(site.process.url, chunked(exact)))).toEqual(invalid("pad"));
        expect(failure(await submitResponse(site.process.url, over, {headers: {"Content-Type": "text/plain"}}))).toEqual(invalid(null));
        expect((await tally(site.admin, id)).responseCount).toBe(0);
    });

    it("输出 10：按紧凑的 UTF-8 JSON 写出、按格式作答的最大答卷（20 道文字题合计 6000 个字符）在上限之内得 201", async () => {
        const now = await serverNow(site.process);
        const questions = Array.from({length: 20}, (_, index) => ({id: `t${String(index)}`, kind: "text", prompt: "说说", required: true, maxLength: 300}));
        const id = await site.admin.createPublished(sampleSurvey(now, {questions}));
        // 汉字在 UTF-8 里 3 字节，不转义地写出；20 道题各 300 个汉字约 18 KB，仍在 64 KiB 之内。
        const answers = Object.fromEntries(questions.map((question) => [question.id, "写".repeat(300)]));
        expect(outcome(await submitResponse(site.process.url, sampleResponse(id, {answers, environment: sampleEnvironment()})))).toEqual(recorded);
    });
});

describe("份数上限（协议输出 6，验收 2；site.feedback 输出 10、14）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_MAX_RESPONSES: "1"});
    }, SETUP_TIMEOUT_MS);

    afterEach(async () => {
        await site.admin.removeAll();
    });

    it("验收 2：上限是 1（新建问卷取配置的缺省值）：交一份后从清单里消失，新编号得 409，重发已记入的得 200 重发；放宽上限后它回到清单里", async () => {
        const id = await publishSample(site);
        const detail = await site.admin.detail(id);
        expect(Value.Check(SurveyDetail, detail.body)).toBe(true);
        expect(detail.body).toMatchObject({maxResponses: 1, responseCount: 0});

        const first = sampleResponse(id);
        expect(await listedIds(site.process.url)).toEqual([id]);
        expect(outcome(await submitResponse(site.process.url, first))).toEqual(recorded);
        expect(await listedIds(site.process.url)).toEqual([]);

        expect(failure(await submitResponse(site.process.url, sampleResponse(id)))).toEqual(rejected(409, "survey_full"));
        expect(outcome(await submitResponse(site.process.url, first))).toEqual(resent);
        expect((await tally(site.admin, id)).responseCount).toBe(1);

        await site.admin.patch(id, {maxResponses: 2});
        expect(await listedIds(site.process.url)).toEqual([id]);
        expect(outcome(await submitResponse(site.process.url, sampleResponse(id)))).toEqual(recorded);
        expect(await listedIds(site.process.url)).toEqual([]);
    });

    it("site.feedback 输出 10、14：收满之后管理员删掉一份答卷，份数低于上限，问卷回到清单里，新编号又能交", async () => {
        const id = await publishSample(site);
        const first = sampleResponse(id);
        await submitResponse(site.process.url, first);
        expect(await listedIds(site.process.url)).toEqual([]);

        await site.admin.removeResponse(id, first.responseId as string);
        expect(await listedIds(site.process.url)).toEqual([id]);
        expect((await tally(site.admin, id)).responseCount).toBe(0);
        expect(outcome(await submitResponse(site.process.url, sampleResponse(id)))).toEqual(recorded);
    });
});

describe("限流（协议输出 9；site.feedback 输出 12）", () => {
    const LIMIT = 3;
    let site: Site;
    let surveyId: string;
    let address = 0;
    /** 每个用例自己的来源地址：额度按来源算，用例之间不吃彼此的。 */
    const source = () => `203.0.113.${String(++address)}`;

    beforeAll(async () => {
        // 统计模块的额度设成 2，用来看两个模块的额度各算各的。
        site = await startSite({NB_SITE_FEEDBACK_RATE_LIMIT: String(LIMIT), NB_SITE_FEEDBACK_POST_LIMIT: String(LIMIT), NB_SITE_TELEMETRY_RATE_LIMIT: "2"});
        surveyId = await publishSample(site);
    }, SETUP_TIMEOUT_MS);

    it("取问卷：每个来源每 10 分钟到额度之后得 429 与整数秒的 Retry-After，别的来源不受影响，窗口过后恢复", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const from = source();
        const statuses: number[] = [];
        for (let index = 0; index < LIMIT; index += 1) statuses.push((await fetchSurveys(site.process.url, {from})).status);
        const limited = await fetchSurveys(site.process.url, {from});

        expect(statuses).toEqual([200, 200, 200]);
        expectRateLimited(limited, WINDOW_MS / 1000);
        expect((await fetchSurveys(site.process.url, {from: source()})).status).toBe(200);
        await site.process.advanceClock(Number(limited.headers.get("Retry-After")) * 1000);
        expect((await fetchSurveys(site.process.url, {from})).status).toBe(200);
    });

    it("交答卷：额度含重发；超出的得 429，没有记入（下个窗口用同一个编号再交是新的一份）；取问卷与交答卷的额度分开算", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const from = source();
        const first = sampleResponse(surveyId);
        const statuses = [
            (await submitResponse(site.process.url, first, {from})).status,
            (await submitResponse(site.process.url, first, {from})).status,
            (await submitResponse(site.process.url, first, {from})).status,
        ];
        const second = sampleResponse(surveyId);
        const limited = await submitResponse(site.process.url, second, {from});

        expect(statuses).toEqual([201, 200, 200]);
        expectRateLimited(limited, WINDOW_MS / 1000);
        expect((await fetchSurveys(site.process.url, {from})).status).toBe(200);

        await site.process.advanceClock(Number(limited.headers.get("Retry-After")) * 1000);
        expect(outcome(await submitResponse(site.process.url, second, {from}))).toEqual(recorded);
    });

    it("交答卷：被判 400 的请求也占额度；内容类型或编码不对的请求不占额度，也不论发多少个", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const from = source();
        const wrongType: number[] = [];
        for (let index = 0; index < 2 * LIMIT; index += 1) {
            const headers: Record<string, string | null> = index % 2 === 0 ? {"Content-Type": "text/plain"} : {"Content-Encoding": "gzip"};
            wrongType.push((await submitResponse(site.process.url, sampleResponse(surveyId), {from, headers})).status);
        }
        const counted = [
            (await submitResponse(site.process.url, sampleResponse(surveyId, {extra: 1}), {from})).status,
            (await submitResponse(site.process.url, "{not json", {from})).status,
            (await submitResponse(site.process.url, sampleResponse(surveyId), {from})).status,
        ];
        const limited = await submitResponse(site.process.url, sampleResponse(surveyId), {from});

        expect(wrongType).toEqual(new Array<number>(2 * LIMIT).fill(400));
        expect(counted).toEqual([400, 400, 201]);
        expect(limited.status).toBe(429);
    });

    it("协议输出 12：额度用完之后，过大、不是 JSON、问卷不存在的请求都得 429；内容类型不对仍得 400，取不到来源地址仍得 503", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const from = source();
        for (let index = 0; index < LIMIT; index += 1) await submitResponse(site.process.url, sampleResponse(surveyId), {from});

        const limited = [
            await submitResponse(site.process.url, "x".repeat(RESPONSE_MAX_BYTES + 1), {from}),
            await submitResponse(site.process.url, "{not json", {from}),
            await submitResponse(site.process.url, sampleResponse("never-existed"), {from}),
            await submitResponse(site.process.url, sampleResponse(surveyId), {from}),
        ];
        expect(limited.map((response) => failure(response))).toEqual(new Array(limited.length).fill(rejected(429, "rate_limited")));
        expect(failure(await submitResponse(site.process.url, sampleResponse(surveyId), {from, headers: {"Content-Type": "text/plain"}}))).toEqual(invalid(null));
        expect(failure(await submitResponse(site.process.url, sampleResponse(surveyId), {from: null}))).toEqual(rejected(503, "unavailable"));
    });

    it("与统计模块的额度各算各的：统计的写入口到额度之后取问卷、交答卷照常，反过来也一样", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const telemetry = (from: string) => sendReport(site.process.url, "heartbeat", heartbeatReport(), {headers: {"X-Forwarded-For": from}});
        const first = source();
        const telemetryStatuses = [(await telemetry(first)).status, (await telemetry(first)).status, (await telemetry(first)).status];
        expect(telemetryStatuses).toEqual([204, 204, 429]);
        expect([(await fetchSurveys(site.process.url, {from: first})).status, (await submitResponse(site.process.url, sampleResponse(surveyId), {from: first})).status]).toEqual([200, 201]);

        const second = source();
        for (let index = 0; index < LIMIT; index += 1) await fetchSurveys(site.process.url, {from: second});
        expect((await fetchSurveys(site.process.url, {from: second})).status).toBe(429);
        expect((await telemetry(second)).status).toBe(204);
    });
});

describe("校验的先后与每小时新答卷的额度（协议输出 12，site.feedback 输出 12）", () => {
    interface Fixtures {
        readonly open: string;
        readonly draft: string;
        /** 已关闭、有一份已记入的答卷。 */
        readonly closedWithResponse: string;
        /** 收满（上限 1、有一份已记入的答卷）、没关闭。 */
        readonly full: string;
        /** 收满之后又关闭。 */
        readonly fullClosed: string;
        readonly recorded: {readonly closed: Json; readonly full: Json; readonly open: Json};
    }

    let site: Site;
    let fx: Fixtures;
    let address = 0;
    /** 每个来源每小时只能记入 1 份新答卷：夹具与对照格各用自己的来源。 */
    const fresh = () => `203.0.113.${String(++address)}`;
    /** 提交额度已经用完的来源。 */
    const EXHAUSTED = "198.51.100.77";

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_SUBMIT_LIMIT: "1"});
        // 夹具与整张表都要落在同一个小时窗口里，否则额度中途重置会让“额度用完”的格变成 201。
        await toNextWindow(site.process, HOUR_MS);
        const submit = async (survey: string, from: string): Promise<Json> => {
            const response = sampleResponse(survey);
            const result = await submitResponse(site.process.url, response, {from});
            if (result.status !== 201) throw new Error(`fixture submit answered ${String(result.status)}`);
            return response;
        };
        const open = await publishSample(site);
        const draft = await site.admin.create(sampleSurvey(await serverNow(site.process)));
        const closedWithResponse = await publishSample(site);
        const closedResponse = await submit(closedWithResponse, fresh());
        await site.admin.close(closedWithResponse);
        const full = await publishSample(site);
        await site.admin.patch(full, {maxResponses: 1});
        const fullResponse = await submit(full, fresh());
        const fullClosed = await publishSample(site);
        await site.admin.patch(fullClosed, {maxResponses: 1});
        await submit(fullClosed, fresh());
        await site.admin.close(fullClosed);
        // 用掉 EXHAUSTED 的一小时额度，记入的这份留在 open 里，给“额度用完后重发”那一格用。
        const openResponse = await submit(open, EXHAUSTED);
        fx = {open, draft, closedWithResponse, full, fullClosed, recorded: {closed: closedResponse, full: fullResponse, open: openResponse}};
    }, SETUP_TIMEOUT_MS);

    interface Row {
        readonly name: string;
        readonly send: () => Promise<JsonResponse>;
        readonly expected: {readonly status: number; readonly body: unknown};
    }

    /** 同一个来源（额度已用完）发的请求；`fresh` 来源的对照格单列。 */
    const post = (body: unknown, init: {readonly from?: string | null; readonly headers?: Record<string, string | null>} = {}) =>
        submitResponse(site.process.url, body, {from: EXHAUSTED, ...init});
    const big = "x".repeat(RESPONSE_MAX_BYTES + 1);

    // 表里每一行都在 EXHAUSTED 的额度已经用完时发：额度在最后判，所以前面每一行都得到它自己的回应，只有最后一行得 429。
    const rows: readonly Row[] = [
        {name: "1 内容类型不对，又取不到来源地址、请求体过大、不是 JSON：400，field 为 null", send: () => post(big, {from: null, headers: {"Content-Type": "text/plain"}}), expected: invalid(null)},
        {name: "2 取不到来源地址，请求体合格：503 unavailable", send: () => post(sampleResponse(fx.open), {from: null}), expected: rejected(503, "unavailable")},
        {name: "3 取不到来源地址，请求体过大：503（先于 413）", send: () => post(big, {from: null}), expected: rejected(503, "unavailable")},
        {name: "4 请求体过大，又不是 JSON：413（先于 400）", send: () => post(big), expected: rejected(413, "payload_too_large")},
        {name: "5 请求体是 JSON 数组：400，field 为 null", send: () => post("[]"), expected: invalid(null)},
        {name: "6 没有 surveyId：400，field 是 surveyId", send: () => post({responseId: newResponseId(), answers: sampleAnswers()}), expected: invalid("surveyId")},
        {name: "7 responseId 不合写法，问卷也不存在：400（先于 404）", send: () => post(sampleResponse("never-existed", {responseId: "short"})), expected: invalid("responseId")},
        {name: "8 问卷不存在，其余字段也不合格：404（先于其余字段的 400）", send: () => post(sampleResponse("never-existed", {extra: 1})), expected: rejected(404, "survey_not_found")},
        {name: "9 问卷还是草稿，答卷合格：404", send: () => post(sampleResponse(fx.draft)), expected: rejected(404, "survey_not_found")},
        {name: "10 已结束的问卷，重发已记入的编号，内容多了字段：200 重发（先于 410 与其余字段的 400）", send: () => post({...fx.recorded.closed, extra: 1}), expected: resent},
        {name: "11 已收满的问卷，重发已记入的编号，答案不合格：200 重发（先于 409 与 400）", send: () => post({...fx.recorded.full, answers: {}}), expected: resent},
        {name: "12 已结束的问卷，新编号，其余字段不合格：410（先于 400）", send: () => post(sampleResponse(fx.closedWithResponse, {extra: 1})), expected: rejected(410, "survey_closed")},
        {name: "13 收满之后又关闭的问卷，新编号：410（先于 409）", send: () => post(sampleResponse(fx.fullClosed)), expected: rejected(410, "survey_closed")},
        {name: "14 已收满的问卷，新编号，其余字段不合格：409 survey_full（先于 400）", send: () => post(sampleResponse(fx.full, {extra: 1})), expected: rejected(409, "survey_full")},
        {name: "15 额度已用完，交不合格的答卷（必答题没答）：400，field 是 answers.genre（不是 429）", send: () => post(sampleResponse(fx.open, {answers: {}})), expected: invalid("answers.genre")},
        {name: "16 额度已用完，重发已记入的编号：200 重发（不是 429）", send: () => post(fx.recorded.open), expected: resent},
        {name: "17 额度已用完，交合格的新答卷：429 rate_limited", send: () => post(sampleResponse(fx.open)), expected: rejected(429, "rate_limited")},
        {name: "18 对照：另一个来源的额度没用，同样的合格新答卷：201", send: () => submitResponse(site.process.url, sampleResponse(fx.open), {from: fresh()}), expected: recorded},
    ];

    for (const row of rows) {
        it(`输出 12：${row.name}`, async () => {
            expect(failureOrOutcome(await row.send())).toEqual(row.expected);
        });
    }

    it("输出 12：429 的 Retry-After 是整数秒，至多一小时", async () => {
        const response = await post(sampleResponse(fx.open));
        expectRateLimited(response, HOUR_MS / 1000);
    });

    it("输出 12：被拒收的答卷与重发不占额度；新答卷记入之后才占：同一个来源先交不合格的、交合格的、重发，再交一份新的才得 429", async () => {
        const from = fresh();
        const statuses = [
            (await submitResponse(site.process.url, sampleResponse(fx.open, {extra: 1}), {from})).status,
            (await submitResponse(site.process.url, sampleResponse(fx.full), {from})).status,
        ];
        const accepted = sampleResponse(fx.open);
        statuses.push((await submitResponse(site.process.url, accepted, {from})).status, (await submitResponse(site.process.url, accepted, {from})).status);
        statuses.push((await submitResponse(site.process.url, sampleResponse(fx.open), {from})).status);
        expect(statuses).toEqual([400, 409, 201, 200, 429]);
    });

    it("输出 12：429 的那一份没有记入：新的窗口里用同一个编号再交得 201，不是重发", async () => {
        const again = sampleResponse(fx.open);
        expect((await post(again)).status).toBe(429);
        await toNextWindow(site.process, HOUR_MS);
        expect(outcome(await post(again))).toEqual(recorded);
    });

    /** 失败的回应核对响应体的形状；成功的只给状态码与响应体。 */
    function failureOrOutcome(response: JsonResponse): {readonly status: number; readonly body: unknown} {
        return response.status >= 400 ? failure(response) : outcome(response);
    }
});

describe("每小时新答卷的缺省额度与删除答卷（site.feedback 验收 3）", () => {
    let site: Site;

    beforeAll(async () => {
        // 提交额度取缺省的 10，其余额度照常设大。
        site = await startSite({NB_SITE_FEEDBACK_SUBMIT_LIMIT: undefined});
    }, SETUP_TIMEOUT_MS);

    it("同一来源一小时里交第 11 份新答卷得 429；管理员删掉其中几份后，汇总随之减少；别的来源照常能交", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const id = await publishSample(site);
        const from = "198.51.100.200";
        const sent: Json[] = [];
        const statuses: number[] = [];
        for (let index = 0; index < 10; index += 1) {
            const response = sampleResponse(id, {answers: sampleAnswers({genre: index < 6 ? "long" : "short"})});
            sent.push(response);
            statuses.push((await submitResponse(site.process.url, response, {from})).status);
        }
        const eleventh = await submitResponse(site.process.url, sampleResponse(id), {from});

        expect(statuses).toEqual(new Array<number>(10).fill(201));
        expectRateLimited(eleventh, HOUR_MS / 1000);
        const before = await tally(site.admin, id);
        expect({count: before.responseCount, long: before.counts("genre", "long"), short: before.counts("genre", "short"), answered: before.answered("genre")}).toEqual({count: 10, long: 6, short: 4, answered: 10});

        // 删掉两份 long、一份 short。
        for (const response of [sent[0]!, sent[1]!, sent[7]!]) await site.admin.removeResponse(id, response.responseId as string);
        const after = await tally(site.admin, id);
        expect({count: after.responseCount, long: after.counts("genre", "long"), short: after.counts("genre", "short"), answered: after.answered("genre")}).toEqual({count: 7, long: 4, short: 3, answered: 7});
        expect(outcome(await submitResponse(site.process.url, sampleResponse(id), {from: "198.51.100.201"}))).toEqual(recorded);
    });
});

describe("答卷的寿命与删除不留内容（site.feedback 输出 5、9、14，验收 2）", () => {
    const RETENTION_DAYS = 7;
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS: String(RETENTION_DAYS)});
    }, SETUP_TIMEOUT_MS);

    afterEach(async () => {
        await site.admin.removeAll();
    });

    async function purge(): Promise<void> {
        expect(outcome(await site.process.runJob("feedback", "purge"))).toEqual({status: 200, body: {status: "done"}});
    }

    /** 一个不会与别的串重合的标记，写进答卷的文字里。 */
    const marker = (name: string) => `nbMarker-${name}-${newResponseId()}`;

    it("验收 2：关闭问卷，拨到保留天数之前 purge，逐份答卷还在、库文件里找得到；拨到之后 purge，逐份答卷查不到、汇总不变、文件里找不到，同一个编号再交得 410", async () => {
        const id = await publishSample(site);
        const text = marker("closed");
        const response = sampleResponse(id, {answers: sampleAnswers({comment: text})});
        await submitResponse(site.process.url, response);
        await site.process.advanceClock(1);
        await site.admin.close(id);

        const detail = (await site.admin.detail(id)).body as SurveyDetail;
        expect(Value.Check(SurveyDetail, detail)).toBe(true);
        expect(detail.responsesDeletedAt).toBeNull();
        const retainUntil = Date.parse(detail.responsesRetainUntil as string);
        expect(retainUntil - Date.parse(detail.endedAt as string)).toBe(RETENTION_DAYS * DAY_MS);
        const summary = await tally(site.admin, id);

        // 保留期满之前一小时：逐份答卷还在。
        await site.process.advanceClock(retainUntil - HOUR_MS - (await serverNow(site.process)));
        await purge();
        expect((await listResponses(site.admin, id)).items).toHaveLength(1);
        expect(dataFilesContaining(site.dataDir, text)).not.toEqual([]);
        expect(outcome(await submitResponse(site.process.url, response))).toEqual(resent);

        // 保留期满之后一分钟：删除。
        await site.process.advanceClock(retainUntil + 60_000 - (await serverNow(site.process)));
        await purge();
        const listed = await listResponses(site.admin, id);
        expect(listed.items).toEqual([]);
        expect(typeof listed.responsesDeletedAt).toBe("string");
        const after = (await site.admin.detail(id)).body as SurveyDetail;
        expect({deletedAt: typeof after.responsesDeletedAt, retainUntil: after.responsesRetainUntil}).toEqual({deletedAt: "string", retainUntil: null});
        const summaryAfter = await tally(site.admin, id);
        expect({count: summaryAfter.responseCount, genre: summaryAfter.counts("genre", "long")}).toEqual({count: summary.responseCount, genre: summary.counts("genre", "long")});
        expect(dataFilesContaining(site.dataDir, text)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, response.responseId as string)).toEqual([]);
        expect(failure(await submitResponse(site.process.url, response))).toEqual(rejected(410, "survey_closed"));
        // 答卷已按保留天数删除，再删它回 not_found（输出 14）。
        const removed = await site.admin.request("DELETE", adminPath("response", {id, responseId: response.responseId as string}));
        expect(outcome(removed)).toEqual({status: 404, body: {error: {code: "not_found"}}});
    });

    it("输出 9：截止时刻到了而结束的问卷，保留天数从截止时刻算起", async () => {
        const now = await serverNow(site.process);
        const closesAt = now + DAY_MS;
        const id = await site.admin.createPublished(sampleSurvey(now, {closesAt: utcSecond(closesAt)}));
        const text = marker("expired");
        await submitResponse(site.process.url, sampleResponse(id, {answers: sampleAnswers({comment: text})}));

        await site.process.advanceClock(2 * DAY_MS);
        const detail = (await site.admin.detail(id)).body as SurveyDetail;
        expect(Date.parse(detail.responsesRetainUntil as string)).toBe(Date.parse(utcSecond(closesAt)) + RETENTION_DAYS * DAY_MS);

        await site.process.advanceClock(Date.parse(detail.responsesRetainUntil as string) + 60_000 - (await serverNow(site.process)));
        await purge();
        expect((await listResponses(site.admin, id)).items).toEqual([]);
        expect(dataFilesContaining(site.dataDir, text)).toEqual([]);
    });

    it("输出 5：删除问卷之后，它的定义、答卷都查不到，purge 之后库文件里找不到题干与答案的文字", async () => {
        const now = await serverNow(site.process);
        const prompt = marker("prompt");
        const text = marker("answer");
        const id = await site.admin.createPublished(sampleSurvey(now, {title: marker("title"), questions: [{id: "free", kind: "text", prompt, required: true, maxLength: 100}]}));
        await submitResponse(site.process.url, sampleResponse(id, {answers: {free: text}}));
        expect([dataFilesContaining(site.dataDir, prompt), dataFilesContaining(site.dataDir, text)].every((files) => files.length > 0)).toBe(true);

        await site.admin.remove(id);
        await purge();
        expect(outcome(await site.admin.detail(id))).toEqual({status: 404, body: {error: {code: "not_found"}}});
        expect(dataFilesContaining(site.dataDir, prompt)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, text)).toEqual([]);
    });

    it("输出 14：删除一份答卷之后，purge 之后库文件里找不到它的文字与编号，别的答卷还在", async () => {
        const id = await publishSample(site);
        const gone = sampleResponse(id, {answers: sampleAnswers({comment: marker("gone")})});
        const kept = sampleResponse(id, {answers: sampleAnswers({comment: marker("kept")})});
        await submitResponse(site.process.url, gone);
        await submitResponse(site.process.url, kept);

        await site.admin.removeResponse(id, gone.responseId as string);
        await purge();
        const goneText = (gone.answers as Json).comment as string;
        const keptText = (kept.answers as Json).comment as string;
        expect(dataFilesContaining(site.dataDir, goneText)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, gone.responseId as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, keptText)).not.toEqual([]);
        expect((await listResponses(site.admin, id)).items.map((item) => item.responseId)).toEqual([kept.responseId as string]);
    });
});

describe("库不可写（site.feedback 输出 13，验收 5）", () => {
    let site: Site;
    let surveyId: string;

    beforeAll(async () => {
        site = await startSite();
        surveyId = await publishSample(site);
    }, SETUP_TIMEOUT_MS);

    // 登录要算一次密码哈希，超出 200 毫秒的预算。
    it("验收 5：持写锁时交答卷立即回 503 unavailable、不等锁，管理接口改状态的回 unavailable，只读的照常；账号的登录与统计的写入口、存活检查正常；放锁后照常写入，进程没重启", async () => {
        const release = holdWriteLock(site.dataDir, "feedback");
        let locked: JsonResponse[];
        let admin: JsonResponse[];
        let telemetry: {readonly status: number};
        let live: {readonly status: number};
        const jar = cookieJar();
        let signedIn: JsonResponse;
        try {
            locked = [await fetchSurveys(site.process.url), await submitResponse(site.process.url, sampleResponse(surveyId))];
            admin = [await site.admin.request("GET", adminPath("surveys")), await site.admin.request("POST", adminPath("surveys"), {body: sampleSurvey(Date.now())})];
            telemetry = await sendReport(site.process.url, "heartbeat", heartbeatReport(), {headers: {"X-Forwarded-For": "203.0.113.50"}});
            live = await fetch(new URL("health/live", site.process.url));
            signedIn = await login(site.process.url, "editor", PASSWORD, {from: "192.0.2.50", jar});
        } finally {
            release();
        }
        const afterList = await fetchSurveys(site.process.url);
        const afterSubmit = await submitResponse(site.process.url, sampleResponse(surveyId));
        const afterAdmin = await site.admin.request("GET", adminPath("surveys"));

        // 写入回 503；只读的取问卷与管理列表照常（WAL 下读不受写锁影响，site.feedback 输出 13）。
        expect(locked[0]!.status).toBe(200);
        expect(failure(locked[1]!)).toEqual(rejected(503, "unavailable"));
        expect(admin[0]!.status).toBe(200);
        expect({status: admin[1]!.status, body: admin[1]!.body}).toEqual({status: 503, body: {error: {code: "unavailable"}}});
        // “立即”看服务端自己记的处理时长：等锁的话至少是等锁的时长。
        const durations = await Promise.all([locked[1]!, admin[1]!].map(async (response) => (await requestLine(site.process, response)).durationMs));
        for (const duration of durations) expect(duration).toBeLessThan(200);
        expect(telemetry.status).toBe(204);
        expect(live.status).toBe(200);
        expect({status: signedIn.status, body: signedIn.body}).toMatchObject({status: 200, body: {user: {username: "editor"}}});
        expect([afterList.status, outcome(afterSubmit), afterAdmin.status]).toEqual([200, recorded, 200]);
        expect(site.process.exitCode).toBeNull();
        expect(site.process.logs().filter((line) => line.event === "site.listening")).toHaveLength(1);
    });
});

describe("两个来源同时交最后一个名额（site.feedback 验收 6）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    it("上限 1 时两个来源同时交：只有一份记入，另一份得 409 survey_full；记入的那一份回执丢失后重发得 200 重发", async () => {
        // 并发的先后由系统决定，一轮可能碰巧串行：多跑几轮，每一轮都要满足。
        for (let round = 0; round < 5; round += 1) {
            const id = await publishSample(site);
            await site.admin.patch(id, {maxResponses: 1});
            const left = sampleResponse(id);
            const right = sampleResponse(id);
            const [leftResult, rightResult] = await Promise.all([
                submitResponse(site.process.url, left, {from: "198.51.100.31"}),
                submitResponse(site.process.url, right, {from: "198.51.100.32"}),
            ]);

            const outcomes = [leftResult, rightResult].map((response) => (response.status === 201 ? outcome(response) : failure(response)));
            expect(outcomes.map((item) => item.status).sort()).toEqual([201, 409]);
            expect(outcomes.find((item) => item.status === 409)).toEqual(rejected(409, "survey_full"));
            const winner = leftResult.status === 201 ? left : right;
            expect(outcome(await submitResponse(site.process.url, winner, {from: "198.51.100.33"}))).toEqual(resent);
            expect((await tally(site.admin, id)).responseCount).toBe(1);
            await site.admin.remove(id);
        }
    });
});

describe("重启之后（site.feedback 时序：重启不丢问卷、答卷、汇总，去重仍有效）", () => {
    it("记入一份，停进程再起：问卷还在清单里，重发是 200 重发，汇总里还有它，新编号照常记入", async () => {
        const first = await startSite();
        const id = await publishSample(first);
        const response = sampleResponse(id);
        expect(outcome(await submitResponse(first.process.url, response))).toEqual(recorded);
        expect(await first.process.stop()).toBe(0);

        const second = await startSite({}, first.dataDir);
        expect(await listedIds(second.process.url)).toEqual([id]);
        expect(outcome(await submitResponse(second.process.url, response))).toEqual(resent);
        const summary = await tally(second.admin, id);
        expect({count: summary.responseCount, long: summary.counts("genre", "long")}).toEqual({count: 1, long: 1});
        expect(outcome(await submitResponse(second.process.url, sampleResponse(id)))).toEqual(recorded);
    }, SETUP_TIMEOUT_MS);
});

describe("不留来源地址（site.feedback 输出 11，验收 4；协议输出 8）", () => {
    /** 可信代理转发来的来源地址，几种写法：IPv4 本身、IPv4 映射的 IPv6 两种写法；另有一个 IPv6 来源。 */
    const SOURCE = "203.0.113.77";
    const MAPPED = "::ffff:203.0.113.77";
    const MAPPED_HEX = "::ffff:cb00:714d";
    const SOURCE_V6 = "2001:db8:77::77";
    const NEEDLES = [SOURCE, MAPPED, MAPPED_HEX, "cb00:714d", SOURCE_V6, "2001:db8:77:"];
    const COOKIE = "nbCookieValue-Qz81Lm";
    const CREDENTIAL = "nbBearerValue-Wx52Kp";
    const LIMIT = 4;

    let site: Site;
    let responses: Record<string, JsonResponse>;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_POST_LIMIT: String(LIMIT)});
        const id = await publishSample(site);
        const from = (address: string) => ({from: address});
        responses = {
            recorded: await submitResponse(site.process.url, sampleResponse(id), from(SOURCE)),
            invalid: await submitResponse(site.process.url, sampleResponse(id, {extra: 1}), from(MAPPED)),
            tooLarge: await submitResponse(site.process.url, "x".repeat(RESPONSE_MAX_BYTES + 1), from(MAPPED_HEX)),
            // 前三个是同一个来源的三种写法，再加一个带凭据的合格请求，额度 4 用完。
            credentials: await submitResponse(site.process.url, sampleResponse(id), {from: SOURCE, headers: {Cookie: `session=${COOKIE}`, Authorization: `Bearer ${CREDENTIAL}`}}),
            limited: await submitResponse(site.process.url, sampleResponse(id), from(MAPPED)),
            list: await fetchSurveys(site.process.url, from(SOURCE_V6)),
            // 对端是可信代理而没给转发头：取不到来源地址。
            noForwarded: await submitResponse(site.process.url, sampleResponse(id), {from: null}),
        };
        // 停掉进程再看：输出收齐、库文件与日志文件都已落盘。
        await site.process.stop();
    }, SETUP_TIMEOUT_MS);

    it("可信代理转发的来源照常限流：同一个地址的几种写法算同一个来源", () => {
        expect(Object.fromEntries(Object.entries(responses).map(([name, response]) => [name, response.status]))).toEqual({
            recorded: 201,
            invalid: 400,
            tooLarge: 413,
            credentials: 201,
            limited: 429,
            list: 200,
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
