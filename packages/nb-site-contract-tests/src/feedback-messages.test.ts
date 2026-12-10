/**
 * 反馈的收件地址 `POST /feedback/v1/messages` 的黑盒合同：docs/specs/feedback/protocol.md 输出 16 到 22、反馈表与验收 4，
 * docs/specs/site/feedback.md 输出 19、21 与配置表里反馈的变量。起真实的 `nb-site` 进程，只经 HTTP 与管理接口看它；断言只用 Spec
 * 写明的状态码、码、字段与响应头，期望值照 Spec 手写。管理接口本身的合同在 `feedback-admin.test.ts`，这里只把它当作“看记入了没有”的手段。
 *
 * 来源地址、时钟与限流的做法同 `feedback-ingest.test.ts`：每个请求带自己的 `X-Forwarded-For`，除专测额度的组外额度都设到碰不到
 * （反馈的每小时额度缺省只有 5，所以起进程时都显式放大）；每小时额度与请求额度的时间窗经测试控制入口拨时钟对齐。各组各起自己的进程。
 *
 * 与报告地址（`feedback-issues.test.ts`）的区别，也是本文件的重点：反馈一份一请求，校验先后里“字段”排在“重发”之前、“重发”排在
 * “收件端已满”之前，所以表满时重发已记入的编号仍得 200，已记入的编号带着改坏的内容重发得 400；报告那边相反。
 *
 * Spec 没写死、本文件因此放宽了断言的地方：
 * - 内容类型或编码不对时的失败码（输出 17 只写 400）：只断言 400 与失败体的形状；
 * - 码点数“按原样算”：只由首尾空白组成的标题（1 个空格）照收，服务端不再去空白（应用发出前才去）。
 *
 * 本文件测不到、在别处的：每份反馈的记入与额度在一个事务里的先后（反馈包的 `store.test.ts`）；管理接口的列表、已读与删除
 * （`feedback-admin.test.ts`）；备份（`operations.test.ts`）。
 *
 * 时间预算：起进程、登录放在各组的 `beforeAll` 里；用例只发请求。灌满字节上限的那一条要发几十个请求，超出 200 毫秒，在它旁边写明。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    IngestErrorBody,
    MessageListResponse,
    ResponseAccepted,
    RESPONSE_MAX_BYTES,
    UsageResponse,
} from "@notnotype/nb-site-feedback-contract";

import {
    FEEDBACK_INGEST_HOST,
    feedbackEnv,
    HOUR_MS,
    newResponseId,
    sampleEnvironment,
    sampleIssueBatch,
    sampleMessage,
    sampleReport,
    signInFeedbackAdmin,
    submitIssues,
    submitMessage,
    toNextWindow,
    WINDOW_MS,
    type FeedbackAdmin,
    type Json,
} from "./testing/feedback";
import {dataFilesContaining} from "./testing/files";
import {createAdmin} from "./testing/identity";
import {useSiteSandbox, type Env, type JsonResponse, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("nb-site-contract-tests feedback-messages.test.ts");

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

function outcome(response: {readonly status: number; readonly body: unknown}): {readonly status: number; readonly body: unknown} {
    return {status: response.status, body: response.body};
}

/** 失败的回应：先核对响应体的形状（协议输出 11、21），再给出状态码与响应体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(IngestErrorBody, response.body)).toBe(true);
    return outcome(response);
}

const invalidMessage = (field: string | null) => ({status: 400, body: {code: "invalid_message", field}});
const recorded = {status: 201, body: {duplicate: false}};
const resent = {status: 200, body: {duplicate: true}};
const rejected = (status: number, code: string) => ({status, body: {code}});

/** 成功的回应（201 或 200）：核对形状后给出状态码与响应体。 */
function accepted(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(ResponseAccepted, response.body)).toBe(true);
    return outcome(response);
}

/** 429 与整数秒的 `Retry-After`，至少 1、至多 `maxSeconds`。 */
function expectRateLimited(response: JsonResponse, maxSeconds: number): void {
    expect(failure(response)).toEqual(rejected(429, "rate_limited"));
    const retryAfter = response.headers.get("Retry-After");
    expect(retryAfter).toMatch(/^\d+$/u);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(retryAfter)).toBeLessThanOrEqual(maxSeconds);
}

async function listMessages(admin: FeedbackAdmin, query = "?pageSize=100"): Promise<MessageListResponse> {
    const response = await admin.messages(query);
    expect({status: response.status, valid: Value.Check(MessageListResponse, response.body)}).toEqual({status: 200, valid: true});
    return response.body as MessageListResponse;
}

async function usageOf(admin: FeedbackAdmin): Promise<UsageResponse> {
    const response = await admin.usage();
    expect({status: response.status, valid: Value.Check(UsageResponse, response.body)}).toEqual({status: 200, valid: true});
    return response.body as UsageResponse;
}

/** 恰好 `bytes` 字节的请求体：合格的反馈加一个多余的 `pad` 字段，用 `x` 补齐。 */
function paddedMessage(bytes: number): string {
    const base = sampleMessage();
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

describe("记入与重发（协议输出 16、19）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    const send = (body: unknown, from = fresh()) => submitMessage(site.process.url, body, {from});

    it("输出 16：合格的反馈得 201 与 duplicate 为 false；管理接口里查得到，不带联系方式与环境的是 null，未读，服务端日是今天", async () => {
        const message = sampleMessage({title: "含 <b>标签</b> 的标题", body: "第一行\n第二行\t制表 😀"});
        expect(accepted(await send(message))).toEqual(recorded);
        const now = await site.process.advanceClock(1);
        const found = (await listMessages(site.admin)).items.find((item) => item.messageId === message.messageId);
        expect(found as unknown).toEqual({
            messageId: message.messageId,
            day: new Date(now).toISOString().slice(0, 10),
            category: "problem",
            title: message.title,
            body: message.body,
            contact: null,
            environment: null,
            read: false,
        });
    });

    it("输入一节：三个类别都收；带联系方式与环境的原样记入", async () => {
        const environment = sampleEnvironment({channel: "canary", form: "cli", os: "other", locale: "en-US", appVersion: "1.2.3-rc.1"});
        for (const category of ["problem", "suggestion", "other"]) {
            const message = sampleMessage({category, contact: "reader@example.com", environment});
            expect(accepted(await send(message))).toEqual(recorded);
            const found = (await listMessages(site.admin)).items.find((item) => item.messageId === message.messageId);
            expect({category: found?.category as string | undefined, contact: found?.contact, environment: found?.environment as unknown}).toEqual({category, contact: "reader@example.com", environment});
        }
    });

    it("输出 16：同一个 messageId 再次到达得 200 与 duplicate 为 true，记入的是第一次；内容不同时仍按重发处理", async () => {
        const message = sampleMessage({title: "第一次的标题"});
        expect(accepted(await send(message))).toEqual(recorded);
        expect(accepted(await send(message))).toEqual(resent);
        expect(accepted(await send({...message, title: "改过的标题", category: "other", contact: "x@y.z"}))).toEqual(resent);
        const found = (await listMessages(site.admin)).items.filter((item) => item.messageId === message.messageId);
        expect(found.map((item) => ({title: item.title, category: item.category, contact: item.contact}))).toEqual([{title: "第一次的标题", category: "problem", contact: null}]);
    });

    it("输出 19：管理员删掉一份反馈之后，用同一个编号再交按新的处理：201，不是重发", async () => {
        const message = sampleMessage();
        expect(accepted(await send(message))).toEqual(recorded);
        expect(accepted(await send(message))).toEqual(resent);
        await site.admin.removeMessage(message.messageId as string);
        expect(accepted(await send(message))).toEqual(recorded);
        expect((await listMessages(site.admin)).items.filter((item) => item.messageId === message.messageId)).toHaveLength(1);
    });

    it("输入一节：码点数按原样算，服务端不去首尾空白：只有一个空格的标题照收", async () => {
        expect(accepted(await send(sampleMessage({title: " "})))).toEqual(recorded);
    });
});

describe("字段（协议反馈表，输出 17、21）", () => {
    let site: Site;
    const astral = (count: number) => "\u{1F600}".repeat(count);

    beforeAll(async () => {
        site = await startSite();
    }, SETUP_TIMEOUT_MS);

    const send = (body: unknown, init: {readonly headers?: Record<string, string | null>; readonly from?: string | null} = {}) => submitMessage(site.process.url, body, {from: fresh(), ...init});

    /** 一行：发出的请求体（对象按 JSON 发，字符串原样发）与响应里的 field。 */
    const rows: readonly (readonly [name: string, body: unknown, field: string | null])[] = [
        ["请求体读不成 JSON", "{not json", null],
        ["请求体是 JSON 数组", "[]", null],
        ["请求体是 JSON 字符串", '"message"', null],
        ["请求体是 JSON null", "null", null],
        ["没有 format", sampleMessage({format: undefined}), "format"],
        ["format 是 2", sampleMessage({format: 2}), "format"],
        ["format 是字符串 1", sampleMessage({format: "1"}), "format"],
        ["format 不认识，别的字段也不合格：field 仍是 format", sampleMessage({format: 2, title: ""}), "format"],
        ["没有 messageId", sampleMessage({messageId: undefined}), "messageId"],
        ["messageId 不到 22 个字符", sampleMessage({messageId: "a".repeat(21)}), "messageId"],
        ["messageId 超过 64 个字符", sampleMessage({messageId: "a".repeat(65)}), "messageId"],
        ["messageId 含不许的字符", sampleMessage({messageId: `${"a".repeat(21)}!`}), "messageId"],
        ["没有 category", sampleMessage({category: undefined}), "category"],
        ["category 不认识", sampleMessage({category: "bug"}), "category"],
        ["category 不是字符串", sampleMessage({category: 1}), "category"],
        ["没有 title", sampleMessage({title: undefined}), "title"],
        ["title 为空", sampleMessage({title: ""}), "title"],
        ["title 101 个码点", sampleMessage({title: astral(101)}), "title"],
        ["title 不是字符串", sampleMessage({title: 5}), "title"],
        ["title 含单独的代理码点", sampleMessage({title: "坏\ud800字"}), "title"],
        ["没有 body", sampleMessage({body: undefined}), "body"],
        ["body 为空", sampleMessage({body: ""}), "body"],
        ["body 5001 个码点", sampleMessage({body: astral(5001)}), "body"],
        ["body 不是字符串", sampleMessage({body: {}}), "body"],
        ["contact 为空串", sampleMessage({contact: ""}), "contact"],
        ["contact 201 个码点", sampleMessage({contact: astral(201)}), "contact"],
        ["contact 不是字符串", sampleMessage({contact: 12345}), "contact"],
        ["environment.os 不认识", sampleMessage({environment: sampleEnvironment({os: "plan9"})}), "environment.os"],
        ["environment.appVersion 不是语义化版本", sampleMessage({environment: sampleEnvironment({appVersion: "latest"})}), "environment.appVersion"],
        ["environment 不是对象", sampleMessage({environment: "linux"}), "environment"],
        ["多出不认识的字段", sampleMessage({extra: 1}), "extra"],
    ];

    for (const [name, body, field] of rows) {
        it(`输出 17、21：${name}：400 invalid_message，field 是 ${JSON.stringify(field)}`, async () => {
            expect(failure(await send(body))).toEqual(invalidMessage(field));
        });
    }

    it("输出 17：不合格的反馈一份都没有记入，也不占编号：改正之后用同一个编号交得 201", async () => {
        const before = (await usageOf(site.admin)).messages.rows;
        const message = sampleMessage();
        expect(failure(await send({...message, title: ""}))).toEqual(invalidMessage("title"));
        expect((await usageOf(site.admin)).messages.rows).toBe(before);
        expect(accepted(await send(message))).toEqual(recorded);
    });

    it("输入一节：合格的边界值照收：编号 22 与 64 个字符（含 _ 与 -）、title 100 个码点、body 5000 个码点、contact 1 与 200 个码点（按码点算，不按字节）、环境五项齐全的几种取值", async () => {
        const id64 = `${"A_-".repeat(21)}A`;
        const bodies: Json[] = [
            sampleMessage({messageId: "a".repeat(22)}),
            sampleMessage({messageId: id64}),
            sampleMessage({title: astral(100), body: astral(5000), contact: astral(200)}),
            sampleMessage({title: "a", body: "a", contact: "a", category: "other"}),
            sampleMessage({category: "suggestion", environment: sampleEnvironment({appVersion: "10.20.30+build.7", os: "windows", locale: "other", channel: "preview"})}),
        ];
        for (const body of bodies) expect(accepted(await send(body))).toEqual(recorded);
    });

    it("输入一节、输出 17：内容类型不是 application/json、或带压缩得 400；带参数、大小写不同的 application/json 与 identity 编码照收", async () => {
        const wrong: Record<string, string | null>[] = [{"Content-Type": "text/plain"}, {"Content-Type": null}, {"Content-Encoding": "gzip"}, {"Content-Type": "application/json; charset=utf-8, text/plain"}];
        for (const headers of wrong) {
            const response = await send(sampleMessage(), {headers});
            expect({headers, status: response.status, shape: Value.Check(IngestErrorBody, response.body)}).toEqual({headers, status: 400, shape: true});
        }
        const fine: Record<string, string | null>[] = [{"Content-Type": "application/json; charset=utf-8"}, {"Content-Type": "Application/JSON"}, {"Content-Encoding": "identity"}];
        for (const headers of fine) expect({headers, status: (await send(sampleMessage(), {headers})).status}).toEqual({headers, status: 201});
    });

    it("输入一节：请求体恰好 64 KiB 不是 413（读得出，之后因多出的字段被拒收），多 1 字节与分块传输的大请求体得 413 payload_too_large；过大且内容类型不对时先报内容类型", async () => {
        const exact = paddedMessage(RESPONSE_MAX_BYTES);
        const over = paddedMessage(RESPONSE_MAX_BYTES + 1);
        expect([Buffer.byteLength(exact), Buffer.byteLength(over)]).toEqual([RESPONSE_MAX_BYTES, RESPONSE_MAX_BYTES + 1]);
        expect(failure(await send(exact))).toEqual(invalidMessage("pad"));
        expect(failure(await send(over))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await send(chunked(paddedMessage(100_000))))).toEqual(rejected(413, "payload_too_large"));
        expect(failure(await send(chunked(exact)))).toEqual(invalidMessage("pad"));
        expect((await send(over, {headers: {"Content-Type": "text/plain"}})).status).toBe(400);
    });

    it("输出 17：最大的合格反馈（title 100、body 5000、contact 200 个码点，4 字节的码点，最长的环境）按紧凑 UTF-8 JSON 写出在 64 KiB 之内，得 201", async () => {
        const body = sampleMessage({title: astral(100), body: astral(5000), contact: astral(200), environment: sampleEnvironment({appVersion: "1.0.0-abcdefghijklmnopqrstuvwxyz"})});
        const text = JSON.stringify(body);
        expect(Buffer.byteLength(text)).toBeLessThanOrEqual(RESPONSE_MAX_BYTES);
        expect(accepted(await send(text))).toEqual(recorded);
    });
});

describe("校验的先后：表已满、请求额度与每小时额度都用完时（协议输出 17）", () => {
    let site: Site;
    /** 请求额度（每 10 分钟 4 次）已经用完的来源。 */
    const EXHAUSTED = "198.51.100.77";
    /** 每小时额度（1 份）已经用完的来源；表也因它记入的那一份而满了。 */
    const SPENT = "198.51.100.88";
    let known: Json;

    beforeAll(async () => {
        // 反馈表上限 1 份：记入第一份之后表就满了；每小时额度 1 份。
        site = await startSite({NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS: "1", NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT: "4", NB_SITE_FEEDBACK_MESSAGE_LIMIT: "1"});
        // 夹具与整张表落在同一个小时窗口里，否则额度中途重置会让“额度用完”的行变成 201。
        await toNextWindow(site.process, HOUR_MS);
        known = sampleMessage();
        const first = await submitMessage(site.process.url, known, {from: SPENT});
        if (first.status !== 201) throw new Error(`fixture message answered ${String(first.status)}`);
        // 用掉 EXHAUSTED 的 4 次请求：不论回什么，都占请求额度（含重发）。
        for (let index = 0; index < 4; index += 1) await submitMessage(site.process.url, sampleMessage(), {from: EXHAUSTED});
    }, SETUP_TIMEOUT_MS);

    interface Row {
        readonly name: string;
        readonly send: () => Promise<JsonResponse>;
        /** 只给 status 时只核对状态码与失败体的形状（Spec 没写死码的行）。 */
        readonly expected: {readonly status: number; readonly body?: unknown};
    }

    const big = "x".repeat(RESPONSE_MAX_BYTES + 1);
    const post = (body: unknown, init: {readonly from?: string | null; readonly headers?: Record<string, string | null>} = {}) => submitMessage(site.process.url, body, {from: fresh(), ...init});

    const rows: readonly Row[] = [
        {name: "1 内容类型不对，又取不到来源地址、过大：400", send: () => post(big, {from: null, headers: {"Content-Type": "text/plain"}}), expected: {status: 400}},
        {name: "2 请求额度用完，内容类型不对：400（先于 429）", send: () => post(sampleMessage(), {from: EXHAUSTED, headers: {"Content-Type": "text/plain"}}), expected: {status: 400}},
        {name: "3 取不到来源地址，请求体合格：503 unavailable", send: () => post(sampleMessage(), {from: null}), expected: {status: 503, body: {code: "unavailable"}}},
        {name: "4 取不到来源地址，请求体过大：503（先于 413）", send: () => post(big, {from: null}), expected: {status: 503, body: {code: "unavailable"}}},
        {name: "5 请求额度用完，请求体过大：429（先于 413）", send: () => post(big, {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "6 请求额度用完，字段不合格：429（先于 400）", send: () => post(sampleMessage({title: ""}), {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "7 请求额度用完，重发已记入的编号：429（先于 200 重发）", send: () => post(known, {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "8 请求额度用完，表已满、请求体合格：429（先于 storage_full）", send: () => post(sampleMessage(), {from: EXHAUSTED}), expected: {status: 429, body: {code: "rate_limited"}}},
        {name: "9 请求体过大，又不是 JSON：413（先于字段）", send: () => post(big), expected: {status: 413, body: {code: "payload_too_large"}}},
        {name: "10 表已满，字段不合格：400 invalid_message（先于 storage_full）", send: () => post(sampleMessage({title: ""})), expected: {status: 400, body: {code: "invalid_message", field: "title"}}},
        {name: "11 已记入的编号带着不合格的内容重发：400 invalid_message（字段先于重发）", send: () => post({...known, title: ""}, {from: SPENT}), expected: {status: 400, body: {code: "invalid_message", field: "title"}}},
        {name: "12 表已满、额度用完，已记入的编号原样重发：200 重发（先于 storage_full 与额度）", send: () => post(known, {from: SPENT}), expected: {status: 200, body: {duplicate: true}}},
        {name: "13 表已满，另一个来源重发已记入的编号：200 重发", send: () => post(known), expected: {status: 200, body: {duplicate: true}}},
        {name: "14 表已满、额度用完，新的合格反馈：503 storage_full（先于 429 额度）", send: () => post(sampleMessage(), {from: SPENT}), expected: {status: 503, body: {code: "storage_full"}}},
        {name: "15 表已满，新的合格反馈：503 storage_full", send: () => post(sampleMessage()), expected: {status: 503, body: {code: "storage_full"}}},
    ];

    for (const row of rows) {
        it(`输出 17：${row.name}`, async () => {
            const response = await row.send();
            if (response.status >= 400) expect(Value.Check(IngestErrorBody, response.body)).toBe(true);
            expect(row.expected.body === undefined ? {status: response.status} : outcome(response)).toEqual(row.expected);
        });
    }

    it("输出 22：storage_full 的 Retry-After 是 3600；429 的 Retry-After 是到这个来源的窗口结束还要等的整数秒（至多 600）", async () => {
        const full = await post(sampleMessage());
        expect([full.status, full.headers.get("Retry-After")]).toEqual([503, "3600"]);
        expectRateLimited(await post(sampleMessage(), {from: EXHAUSTED}), WINDOW_MS / 1000);
    });
});

describe("每小时反馈额度（协议输出 18）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_MESSAGE_LIMIT: "1"});
    }, SETUP_TIMEOUT_MS);

    it("额度用完之后新的合格反馈得 429 rate_limited 与整数秒的 Retry-After（至多一小时），不记入；过了 Retry-After 秒用同一个编号再交得 201，不是重发", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        expect(accepted(await submitMessage(site.process.url, sampleMessage(), {from}))).toEqual(recorded);
        const second = sampleMessage();
        const limited = await submitMessage(site.process.url, second, {from});
        expectRateLimited(limited, HOUR_MS / 1000);
        expect((await listMessages(site.admin)).items.map((item) => item.messageId)).not.toContain(second.messageId as string);

        await site.process.advanceClock(Number(limited.headers.get("Retry-After")) * 1000);
        expect(accepted(await submitMessage(site.process.url, second, {from}))).toEqual(recorded);
    });

    it("额度按来源算；不合格的反馈与重发已记入的编号不占额度：同一个来源先交不合格的、交合格的、重发，再交一份新的才得 429", async () => {
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        const first = sampleMessage();
        const statuses = [
            (await submitMessage(site.process.url, sampleMessage({title: ""}), {from})).status,
            (await submitMessage(site.process.url, first, {from})).status,
            (await submitMessage(site.process.url, first, {from})).status,
            (await submitMessage(site.process.url, sampleMessage(), {from})).status,
        ];
        expect(statuses).toEqual([400, 201, 200, 429]);
        expect((await submitMessage(site.process.url, sampleMessage(), {from: fresh()})).status).toBe(201);
    });
});

describe("每小时反馈额度的缺省值（site.feedback 配置表：每个来源每小时 5 份）", () => {
    it("缺省下同一个来源一小时里交第 6 份新反馈得 429", async () => {
        // 起进程时去掉 `feedbackEnv` 放大的额度，回到被测程序的缺省值。
        const site = await startSite({NB_SITE_FEEDBACK_MESSAGE_LIMIT: undefined});
        await toNextWindow(site.process, HOUR_MS);
        const from = fresh();
        const sent: Json[] = [];
        const statuses: number[] = [];
        for (let index = 0; index < 5; index += 1) {
            sent.push(sampleMessage());
            statuses.push((await submitMessage(site.process.url, sent[index]!, {from})).status);
        }
        expect(statuses).toEqual([201, 201, 201, 201, 201]);
        expectRateLimited(await submitMessage(site.process.url, sampleMessage(), {from}), HOUR_MS / 1000);
    }, SETUP_TIMEOUT_MS);
});

describe("交反馈的请求额度（协议输出 17，site.feedback 配置表）", () => {
    const LIMIT = 3;
    let site: Site;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT: String(LIMIT)});
    }, SETUP_TIMEOUT_MS);

    it("每个来源每 10 分钟到额度之后得 429 与整数秒的 Retry-After，没有记入；额度含重发；别的来源不受影响；窗口过后恢复；交报告的请求额度另算", async () => {
        await toNextWindow(site.process, WINDOW_MS);
        const from = fresh();
        const first = sampleMessage();
        const statuses = [
            (await submitMessage(site.process.url, first, {from})).status,
            (await submitMessage(site.process.url, first, {from})).status,
            (await submitMessage(site.process.url, first, {from})).status,
        ];
        expect(statuses).toEqual([201, 200, 200]);
        const second = sampleMessage();
        const limited = await submitMessage(site.process.url, second, {from});
        expectRateLimited(limited, WINDOW_MS / 1000);
        expect(accepted(await submitMessage(site.process.url, sampleMessage(), {from: fresh()}))).toEqual(recorded);
        expect((await submitIssues(site.process.url, sampleIssueBatch([sampleReport()]), {from})).status).toBe(200);

        await site.process.advanceClock(Number(limited.headers.get("Retry-After")) * 1000);
        expect(accepted(await submitMessage(site.process.url, second, {from}))).toEqual(recorded);
    });
});

describe("收件端已满与恢复（协议输出 22、验收 4，site.feedback 输出 21）", () => {
    it("份数上限：达到上限之后新的反馈得 503 storage_full 与 Retry-After: 3600，不记入；已记入的编号重发仍得 200；删除之后低于上限即恢复", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS: "2"});
        const from = fresh();
        const first = sampleMessage();
        const second = sampleMessage();
        expect(accepted(await submitMessage(site.process.url, first, {from}))).toEqual(recorded);
        expect(accepted(await submitMessage(site.process.url, second, {from}))).toEqual(recorded);
        const used = (await usageOf(site.admin)).messages;
        expect({rows: used.rows, maxRows: used.maxRows}).toEqual({rows: 2, maxRows: 2});

        const third = sampleMessage();
        const blocked = await submitMessage(site.process.url, third, {from});
        expect({...failure(blocked), retryAfter: blocked.headers.get("Retry-After")}).toEqual({...rejected(503, "storage_full"), retryAfter: "3600"});
        expect(accepted(await submitMessage(site.process.url, first, {from}))).toEqual(resent);
        expect((await listMessages(site.admin)).items.map((item) => item.messageId)).not.toContain(third.messageId as string);

        await site.admin.removeMessage(first.messageId as string);
        expect(accepted(await submitMessage(site.process.url, third, {from}))).toEqual(recorded);
    }, SETUP_TIMEOUT_MS);

    it("字节上限（1 MiB）：灌到收件端已满为止，满了之后得 503 storage_full，此时份数还远没到上限；删掉几份之后恢复（要发几十个请求，超出 200 毫秒）", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_MESSAGE_MAX_MIB: "1"});
        const from = fresh();
        // 汉字在 UTF-8 里 3 字节，每份正文 5000 个汉字约 15 KB；1 MiB 约 70 份。
        const text = "写".repeat(5000);
        const sent: string[] = [];
        let full: JsonResponse | undefined;
        for (let index = 0; index < 300 && full === undefined; index += 1) {
            const message = sampleMessage({body: text});
            const response = await submitMessage(site.process.url, message, {from});
            if (response.status === 503) full = response;
            else {
                expect(response.status).toBe(201);
                sent.push(message.messageId as string);
            }
        }
        expect(full).toBeDefined();
        expect({...failure(full!), retryAfter: full!.headers.get("Retry-After")}).toEqual({...rejected(503, "storage_full"), retryAfter: "3600"});
        const used = (await usageOf(site.admin)).messages;
        expect(used.maxBytes).toBe(1_048_576);
        expect(used.bytes).toBeGreaterThan(used.maxBytes / 2);
        expect(used.rows).toBeLessThan(used.maxRows);

        for (const id of sent.slice(-3)) await site.admin.removeMessage(id);
        expect(accepted(await submitMessage(site.process.url, sampleMessage({body: "短"}), {from}))).toEqual(recorded);
    }, SETUP_TIMEOUT_MS);

    it("验收 4：报告表满了反馈照常记入，反馈表满了报告照常记入；删掉报告后报告恢复收件而反馈仍满", async () => {
        const site = await startSite({NB_SITE_FEEDBACK_ISSUE_MAX_ROWS: "1", NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS: "1"});
        const from = fresh();
        const report = sampleReport();
        expect(outcome(await submitIssues(site.process.url, sampleIssueBatch([report]), {from})).status).toBe(200);
        expect(failure(await submitIssues(site.process.url, sampleIssueBatch([sampleReport()]), {from}))).toEqual(rejected(503, "storage_full"));
        expect(accepted(await submitMessage(site.process.url, sampleMessage(), {from}))).toEqual(recorded);
        expect(failure(await submitMessage(site.process.url, sampleMessage(), {from}))).toEqual(rejected(503, "storage_full"));
        expect(outcome(await submitIssues(site.process.url, sampleIssueBatch([sampleReport()]), {from})).status).toBe(503);

        await site.admin.removeReport(report.reportId as string);
        expect((await submitIssues(site.process.url, sampleIssueBatch([sampleReport()]), {from})).status).toBe(200);
        expect(failure(await submitMessage(site.process.url, sampleMessage(), {from}))).toEqual(rejected(503, "storage_full"));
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
    const LIMIT = 4;

    let site: Site;
    let responses: Record<string, JsonResponse>;

    beforeAll(async () => {
        site = await startSite({NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT: String(LIMIT)});
        const from = (address: string) => ({from: address});
        responses = {
            recorded: await submitMessage(site.process.url, sampleMessage(), from(SOURCE)),
            invalid: await submitMessage(site.process.url, sampleMessage({title: ""}), from(MAPPED)),
            tooLarge: await submitMessage(site.process.url, "x".repeat(RESPONSE_MAX_BYTES + 1), from(MAPPED_HEX)),
            // 前三个是同一个来源的三种写法，再加一个带凭据的合格请求，额度 4 用完。
            credentials: await submitMessage(site.process.url, sampleMessage(), {from: SOURCE, headers: {Cookie: `session=${COOKIE}`, Authorization: `Bearer ${CREDENTIAL}`}}),
            limited: await submitMessage(site.process.url, sampleMessage(), from(MAPPED)),
            noForwarded: await submitMessage(site.process.url, sampleMessage(), {from: null}),
        };
        await submitMessage(site.process.url, sampleMessage(), from(SOURCE_V6));
        // 停掉进程再看：输出收齐、库文件与日志文件都已落盘。
        await site.process.stop();
    }, SETUP_TIMEOUT_MS);

    it("可信代理转发的来源照常限流（同一个地址的几种写法算同一个来源）；带 Cookie 与 Authorization 的请求照常处理", () => {
        expect(Object.fromEntries(Object.entries(responses).map(([name, response]) => [name, response.status]))).toEqual({
            recorded: 201,
            invalid: 400,
            tooLarge: 413,
            credentials: 201,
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

describe("不回应跨域预检（协议输入一节）与删除不留内容（site.feedback 输出 20）", () => {
    it("反馈的地址不回应跨域预检，不回跨域头", async () => {
        const site = await startSite();
        const preflight = await fetch(new URL("feedback/v1/messages", site.process.url), {
            method: "OPTIONS",
            headers: {Host: FEEDBACK_INGEST_HOST, Origin: "https://example.test", "Access-Control-Request-Method": "POST", "X-Forwarded-For": "198.51.100.10"},
        });
        await preflight.arrayBuffer();
        expect(preflight.status).toBeGreaterThanOrEqual(400);
        expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }, SETUP_TIMEOUT_MS);

    it("管理员删掉一份反馈之后，purge 之后库文件里找不到它的正文与编号，别的反馈还在；purge 不删没被删除的反馈", async () => {
        const site = await startSite();
        const from = fresh();
        const kept = sampleMessage({body: `nbKept-${newResponseId()}`});
        const gone = sampleMessage({body: `nbGone-${newResponseId()}`});
        for (const message of [kept, gone]) expect(accepted(await submitMessage(site.process.url, message, {from}))).toEqual(recorded);
        expect(dataFilesContaining(site.dataDir, gone.body as string)).not.toEqual([]);

        await site.admin.removeMessage(gone.messageId as string);
        expect((await site.process.runJob("feedback", "purge")).status).toBe(200);
        expect(dataFilesContaining(site.dataDir, gone.body as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, gone.messageId as string)).toEqual([]);
        expect(dataFilesContaining(site.dataDir, kept.body as string)).not.toEqual([]);
        expect((await listMessages(site.admin)).items.map((item) => item.messageId)).toEqual([kept.messageId as string]);
    }, SETUP_TIMEOUT_MS);
});
