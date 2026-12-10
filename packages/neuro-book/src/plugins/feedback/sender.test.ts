/**
 * 答卷的提交、发送、重发与取消（docs/specs/feedback/surveys.md 输出 9 到 12、状态表、失败表；protocol 的失败与恢复）。
 *
 * 回应的归类与状态的改法是纯函数，按表逐条测。发送器本身用真的：状态记录经真实的 `nbook.storage`（`testing/samples.ts`），请求经
 * 真实的 `fetch`（直连，同网络出口的 `direct`）发到真实的反馈模块（`testing/ingest.ts`），故障放在 HTTP 边界上（挂住、脚本化回应、
 * 连不上的端口）。时钟是手动的：超时、退避与限流都按它走。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {EgressError} from "@notnotype/nb-host/network";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {RESPONSE_MAX_BYTES} from "@notnotype/nb-site-feedback-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {failedBeforeConnect, request} from "./backend/request";
import {cancelPending, classifyResponse, expirePending, finalBody, newResponseId, PENDING_TTL_MS, POST_TIMEOUT_MS, postResponse, ResponseSender, settleAttempt, systemRandom} from "./backend/sender";
import type {PostResult} from "./backend/sender";
import {FeedbackStore, initialState, markOf, settleInterruptedAttempts, withMark} from "./backend/state";
import type {FeedbackState, PendingResponse} from "./shared/contracts";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {DAY, failingWrites, openStateRecord, rawAnswer, storedSurvey, surveyContent} from "./testing/samples";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const ID = "r".repeat(22);

const pending = (flags: Partial<PendingResponse> = {}): PendingResponse => ({surveyId: "s1", title: "s1", responseId: ID, body: "{}", storedAt: NOW, sentEver: false, attempt: true, retryAfter: null, ...flags});
const withPendingState = (flags: Partial<PendingResponse> = {}, mark: "invited" | null = "invited"): FeedbackState => {
    const base = {...initialState("2026-11-01"), list: {surveys: [storedSurvey("s1", NOW + DAY)], skewMs: 0}, pending: [pending(flags)]};
    return mark === null ? base : withMark(base, "s1", mark);
};
const noRetryAfter = (): number | null => null;

describe("回应的归类（输出 10；状态与 code 都对得上才算明确的结果）", () => {
    const json = (value: unknown): string => JSON.stringify(value);
    const cases: ReadonlyArray<readonly [string, number, string, PostResult["kind"]]> = [
        ["第一次记入", 201, json({duplicate: false}), "accepted"],
        ["重发记入", 200, json({duplicate: true}), "accepted"],
        ["回执里多出不认识的字段", 201, json({duplicate: false, receivedAt: "2026-12-01T12:00:00Z"}), "accepted"],
        ["回执里 duplicate 不是布尔", 201, json({duplicate: "no"}), "unclear"],
        ["201 却说重复", 201, json({duplicate: true}), "unclear"],
        ["200 却说第一次", 200, json({duplicate: false}), "unclear"],
        ["2xx 没有协议的回应体", 200, "<html>ok</html>", "unclear"],
        ["204", 204, "", "unclear"],
        ["survey_closed", 410, json({code: "survey_closed"}), "ended"],
        ["survey_not_found", 404, json({code: "survey_not_found"}), "ended"],
        ["没有 code 的 404", 404, "not found", "unclear"],
        ["survey_full", 409, json({code: "survey_full"}), "full"],
        ["invalid_response", 400, json({code: "invalid_response", field: "answers.genre"}), "rejected"],
        ["payload_too_large", 413, json({code: "payload_too_large"}), "rejected"],
        ["rate_limited", 429, json({code: "rate_limited"}), "unclear"],
        ["unavailable", 503, json({code: "unavailable"}), "unclear"],
        // 报告与反馈入口的码：答卷入口不会回，回了按结果不明（重发同一个编号总是安全的）。
        ["invalid_batch", 400, json({code: "invalid_batch", field: "reports"}), "unclear"],
        ["invalid_message", 400, json({code: "invalid_message", field: null}), "unclear"],
        ["storage_full", 503, json({code: "storage_full"}), "unclear"],
        ["码与状态对不上：410 带 survey_full", 410, json({code: "survey_full"}), "unclear"],
        ["码与状态对不上：200 带 survey_closed", 200, json({code: "survey_closed"}), "unclear"],
        ["不认识的码", 400, json({code: "something_new"}), "unclear"],
        ["重定向", 302, "", "unclear"],
        ["别的 5xx", 502, "bad gateway", "unclear"],
    ];
    for (const [name, status, body, kind] of cases) {
        it(`${name} → ${kind}`, () => {
            expect(classifyResponse(status, body, noRetryAfter).kind).toBe(kind);
        });
    }

    it("只有 429 rate_limited 取 Retry-After", () => {
        expect(classifyResponse(429, JSON.stringify({code: "rate_limited"}), () => 120_000)).toEqual({kind: "unclear", status: 429, retryAfterMs: 120_000, detail: "rate limited"});
        expect(classifyResponse(503, JSON.stringify({code: "unavailable"}), () => 120_000)).toMatchObject({retryAfterMs: null});
    });
});

describe("一次尝试的结果怎样改记录（状态表）", () => {
    it("记入：答卷删掉，问卷记为已交过", () => {
        const next = settleAttempt(withPendingState(), ID, {kind: "accepted", duplicate: false}, NOW);
        expect(next.pending).toEqual([]);
        expect(markOf(next, "s1")).toBe("submitted");
    });

    it("结束、不在：答卷删掉，问卷记为已结束", () => {
        const next = settleAttempt(withPendingState(), ID, {kind: "ended", code: "survey_not_found"}, NOW);
        expect([next.pending, markOf(next, "s1")]).toEqual([[], "ended"]);
    });

    it("收满、不合格：答卷删掉，问卷回到之前的状态", () => {
        for (const result of [{kind: "full"}, {kind: "rejected", code: "invalid_response", field: null}] as const) {
            expect(markOf(settleAttempt(withPendingState(), ID, result, NOW), "s1")).toBe("invited");
            expect(markOf(settleAttempt(withPendingState({}, null), ID, result, NOW), "s1")).toBe(null);
            expect(settleAttempt(withPendingState(), ID, result, NOW).pending).toEqual([]);
        }
    });

    it("建立连接之前失败：只撤掉 attempt，仍算没发出过", () => {
        expect(settleAttempt(withPendingState(), ID, {kind: "not-sent", detail: "ECONNREFUSED"}, NOW).pending).toEqual([pending({attempt: false})]);
    });

    it("结果不明：撤掉 attempt、记为发出过；限流时记下最早下一次时刻", () => {
        expect(settleAttempt(withPendingState(), ID, {kind: "unclear", status: null, retryAfterMs: null, detail: "timeout"}, NOW).pending).toEqual([pending({attempt: false, sentEver: true})]);
        expect(settleAttempt(withPendingState(), ID, {kind: "unclear", status: 429, retryAfterMs: 120_000, detail: "rate limited"}, NOW).pending).toEqual([pending({attempt: false, sentEver: true, retryAfter: NOW + 120_000})]);
    });

    it("发出过只会从假变真：之后建立连接之前失败也不撤", () => {
        const sent = withPendingState({sentEver: true});
        expect(settleAttempt(sent, ID, {kind: "not-sent", detail: "ECONNREFUSED"}, NOW).pending[0]?.sentEver).toBe(true);
    });

    it("启动时上一次运行留下的 attempt 按发出过算", () => {
        expect(settleInterruptedAttempts(withPendingState()).pending).toEqual([pending({attempt: false, sentEver: true})]);
    });
});

describe("满 7 天没有明确结果（输出 11）", () => {
    it("从没发出过的：丢弃正文，问卷回到可以作答", () => {
        const {state, expired} = expirePending(withPendingState({attempt: false}), NOW + PENDING_TTL_MS);
        expect(expired.length).toBe(1);
        expect([state.pending, markOf(state, "s1")]).toEqual([[], "invited"]);
    });

    it("发出过的：丢弃正文，问卷记为没能确认", () => {
        const {state} = expirePending(withPendingState({attempt: false, sentEver: true}), NOW + PENDING_TTL_MS);
        expect([state.pending, markOf(state, "s1")]).toEqual([[], "unconfirmed"]);
    });

    it("差一毫秒不到 7 天的、在途的不动", () => {
        expect(expirePending(withPendingState({attempt: false}), NOW + PENDING_TTL_MS - 1).expired).toEqual([]);
        expect(expirePending(withPendingState({attempt: true}), NOW + PENDING_TTL_MS).expired).toEqual([]);
    });
});

describe("取消发送在 update 里的那一步（输出 12）", () => {
    it("没发出过、不在途：删掉，问卷回到之前的状态", () => {
        const {state, result} = cancelPending(withPendingState({attempt: false}), "s1");
        expect([result, state.pending, markOf(state, "s1")]).toEqual(["cancelled", [], "invited"]);
    });

    it("在途或发出过：不能取消", () => {
        expect(cancelPending(withPendingState({attempt: true}), "s1").result).toBe("not-cancellable");
        expect(cancelPending(withPendingState({attempt: false, sentEver: true}), "s1").result).toBe("not-cancellable");
    });
});

describe("窗口交来的原文变成最终的请求体（输出 9）", () => {
    const survey = storedSurvey("s1", NOW + DAY);

    it("补上编号，键按 surveyId、responseId、answers、environment 的先后", () => {
        const raw = JSON.stringify({environment: {appVersion: "0.18.0", channel: "canary", form: "desktop", os: "linux", locale: "zh-CN"}, answers: {genre: "long", overall: 4}, surveyId: "s1"});
        const final = finalBody(survey, "s1", raw, ID);
        expect(final.ok && Object.keys(JSON.parse(final.body) as object)).toEqual(["surveyId", "responseId", "answers", "environment"]);
    });

    it("问卷对不上、原文自带编号、答案不合格、超过 64 KiB 都不收", () => {
        expect(finalBody(survey, "s2", rawAnswer("s1"), ID)).toEqual({ok: false, reason: "survey-mismatch"});
        expect(finalBody(survey, "s1", JSON.stringify({surveyId: "s1", responseId: ID, answers: {genre: "long", overall: 4}}), ID)).toEqual({ok: false, reason: "has-response-id"});
        expect(finalBody(survey, "s1", "[]", ID)).toEqual({ok: false, reason: "not-an-object"});
        expect(finalBody(survey, "s1", JSON.stringify({surveyId: "s1", answers: {overall: 4}}), ID).ok).toBe(false);
        const huge = JSON.stringify({surveyId: "s1", answers: {genre: "long", overall: 4, wish: "字".repeat(RESPONSE_MAX_BYTES)}});
        expect(finalBody(storedSurvey("s1", NOW + DAY, {questions: [...survey.questions.slice(0, 3), {id: "wish", kind: "text", prompt: "说说看", required: false, maxLength: 5000}]}), "s1", huge, ID).ok).toBe(false);
    });

    it("编号是 22 个字符，取自 URL 安全的字母表", () => {
        let n = 0;
        const id = newResponseId(() => ((n += 0.37) % 1));
        expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/u);
    });

    it("产品的随机源取值在 [0, 1)，用它生成的编号合格、互不相同", () => {
        const values = Array.from({length: 1000}, () => systemRandom());
        expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
        const ids = new Set(Array.from({length: 100}, () => newResponseId(systemRandom)));
        expect(ids.size).toBe(100);
        for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/u);
    });
});

describe("建立连接之前的失败按错误码认（request.ts 的表）", () => {
    it("连不上的本机端口是 ECONNREFUSED，算没发出；别的错误、没有 code 的算可能发出过", async () => {
        const probe = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: () => new Response("")});
        const port = probe.port;
        await probe.stop(true);
        const error = await fetch(`http://127.0.0.1:${String(port)}/`, {proxy: false} as RequestInit).then(() => null, (reason: unknown) => reason);
        expect(failedBeforeConnect(error)).toBe(true);
        expect(failedBeforeConnect(Object.assign(new Error("reset"), {code: "ECONNRESET"}))).toBe(false);
        expect(failedBeforeConnect(new Error("no code"))).toBe(false);
    });

    // 下面这些在本机造不稳定（DNS、断网、路由表、防火墙），按 Bun 1.4.4 实测时 `fetch` reject 的错误形状（`code` 属性）逐类核对。
    const cases: ReadonlyArray<readonly [string, unknown, boolean]> = [
        ["网络出口选不出路", new EgressError("proxy-invalid", "the proxy setting is invalid"), true],
        ["域名解析失败", Object.assign(new Error("getaddrinfo"), {code: "ENOTFOUND", syscall: "getaddrinfo"}), true],
        ["断网时的 IPv4 地址", Object.assign(new Error("connect"), {code: "ENETUNREACH"}), true],
        ["断网时的 IPv6 地址", Object.assign(new Error("connect"), {code: "EADDRNOTAVAIL"}), true],
        ["路由不可达", Object.assign(new Error("connect"), {code: "EHOSTUNREACH"}), true],
        ["防火墙拒绝", Object.assign(new Error("connect"), {code: "EACCES"}), true],
        ["连接被拒", Object.assign(new Error("connect"), {code: "ECONNREFUSED"}), true],
        ["连上后被重置", Object.assign(new Error("reset"), {code: "ECONNRESET"}), false],
        ["TLS 握手失败", Object.assign(new Error("tls"), {code: "EPROTO"}), false],
        ["没见过的码", Object.assign(new Error("again"), {code: "EAI_AGAIN"}), false],
        ["code 不是字符串", Object.assign(new Error("odd"), {code: 111}), false],
        ["不是对象", "ECONNREFUSED", false],
    ];
    for (const [name, error, notSent] of cases) {
        it(`${name} → ${notSent ? "没发出" : "可能发出过"}`, () => {
            expect(failedBeforeConnect(error)).toBe(notSent);
        });
    }

    it("停止在交给 fetch 之前就开始了：没发出", async () => {
        const stop = new AbortController();
        stop.abort();
        const clock = new ManualClock();
        let called = false;
        const neverFetch = (() => {
            called = true;
            return Promise.reject(new Error("must not be called"));
        }) as unknown as typeof fetch;
        const result = await request(new URL("http://127.0.0.1:1/"), {method: "POST", body: "{}", timeoutMs: 1000, readLimit: 1024}, {fetch: neverFetch, clock, signal: stop.signal});
        expect([result.kind, called]).toEqual(["not-sent", false]);
    });
});

/** 手动时钟，另外看得到此刻登记着的计时到点时刻：用来判断发送器下一次醒来排在什么时候。 */
class InspectableClock extends ManualClock {
    readonly #due = new Set<{readonly at: number}>();

    override schedule(callback: () => void, ms: number): () => void {
        const timer = {at: this.now() + ms};
        this.#due.add(timer);
        const cancel = super.schedule(() => {
            this.#due.delete(timer);
            callback();
        }, ms);
        return () => {
            this.#due.delete(timer);
            cancel();
        };
    }

    dueTimes(): number[] {
        return [...this.#due].map((timer) => timer.at).sort((a, b) => a - b);
    }
}

describe("发送器（真实存储、真实反馈模块）", () => {
    let root = "";
    let clock: InspectableClock;
    let ingest: TestFeedbackIngest;
    const closers: Array<() => Promise<void>> = [];

    beforeEach(async () => {
        root = await createTestTmpRoot("neuro-book-feedback", "sender");
        clock = new InspectableClock();
        clock.advance(NOW);
        await mkdir(join(root, "ingest"));
        ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
    });

    afterEach(async () => {
        for (const close of closers.splice(0).reverse()) await close();
        await ingest.shutdown();
        await rm(root, {recursive: true, force: true});
    });

    /** 直连的 `fetch`：同网络出口的 `direct`，不读进程环境里的代理变量。 */
    const direct = ((input: string | URL | Request, init?: RequestInit) => fetch(input, {...init, proxy: false} as RequestInit)) as typeof fetch;

    /** 开一个发送器；记录里已有本机清单（`s1`），`seed` 给了时先把记录写成它。 */
    async function open(options: {readonly origin?: string; readonly network?: () => boolean; readonly seed?: FeedbackState; readonly dir?: string; readonly writes?: {fail: boolean}} = {}): Promise<{sender: ResponseSender; store: FeedbackStore; warnings: string[]; stop: AbortController}> {
        const record = await openStateRecord(join(root, options.dir ?? "state"));
        const seed = options.seed;
        await record.handle.update((current) => seed ?? current ?? {...initialState("2026-11-01"), list: {surveys: [storedSurvey("s1", NOW + DAY)], skewMs: 0}});
        const store = new FeedbackStore(options.writes === undefined ? record.handle : failingWrites(record.handle, options.writes), () => clock.now());
        const stop = new AbortController();
        const warnings: string[] = [];
        let n = 0;
        const sender = new ResponseSender({
            store,
            clock,
            random: () => ((n += 0.6180339887) % 1),
            post: (body) => postResponse(options.origin ?? ingest.origin, body, {fetch: direct, clock, signal: stop.signal}),
            networkOk: options.network ?? (() => true),
            changed: () => undefined,
            warn: (event) => void warnings.push(event),
        });
        closers.push(async () => {
            stop.abort();
            await sender.stop();
            await record.close();
        });
        await sender.start();
        return {sender, store, warnings, stop};
    }

    const stateOf = async (store: FeedbackStore): Promise<FeedbackState> => {
        const read = await store.read();
        if (!read.ok) throw new Error(`state unreadable: ${read.detail}`);
        return read.state;
    };

    it("问卷在服务端：提交即发，记入后记为已交过，服务端记下的编号就是存下的那个", async () => {
        const survey = await ingest.publish(surveyContent(NOW + DAY));
        const {sender, store} = await open({seed: {...initialState("2026-11-01"), list: {surveys: [storedSurvey(survey, NOW + DAY)], skewMs: 0}}});
        expect(await sender.submit(survey, rawAnswer(survey))).toBe("submitted");
        const state = await stateOf(store);
        expect([state.pending, markOf(state, survey)]).toEqual([[], "submitted"]);
        const sent = JSON.parse(ingest.requests.at(-1)?.body ?? "{}") as {responseId: string};
        expect(ingest.storedResponseIds(survey)).toEqual([sent.responseId]);
        // 再交一次：已交过，不再发。
        const before = ingest.requests.length;
        expect(await sender.submit(survey, rawAnswer(survey))).toBe("submitted");
        expect(ingest.requests.length).toBe(before);
    });

    it("请求在途时不能取消；之后记入", async () => {
        const {sender, store} = await open();
        const held = ingest.holdNext();
        const submitted = sender.submit("s1", rawAnswer("s1"));
        await waitUntil("the request is held", () => held.arrived());
        expect((await stateOf(store)).pending[0]?.attempt).toBe(true);
        expect(await sender.cancel("s1")).toBe("not-cancellable");
        held.release({status: 201, headers: {"content-type": "application/json"}, body: JSON.stringify({duplicate: false})});
        expect(await submitted).toBe("submitted");
        expect(markOf(await stateOf(store), "s1")).toBe("submitted");
    });

    it("联网的前提不满足：存下不发；取消在发送之前认领，之后不再发", async () => {
        let network = false;
        const {sender, store} = await open({network: () => network});
        expect(await sender.submit("s1", rawAnswer("s1"))).toBe("pending");
        expect(await sender.cancel("s1")).toBe("cancelled");
        expect((await stateOf(store)).pending).toEqual([]);
        network = true;
        clock.advance(PENDING_TTL_MS);
        // 取消掉的那一份不会再发：再提交一次，收件端只收到这一次的请求。
        ingest.script({status: 201, body: JSON.stringify({duplicate: false})});
        expect(await sender.submit("s1", rawAnswer("s1"))).toBe("submitted");
        expect(ingest.requests.length).toBe(1);
    });

    it("连不上（建立连接之前失败）：仍算没发出过，可以取消", async () => {
        const probe = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: () => new Response("")});
        const origin = `http://127.0.0.1:${String(probe.port)}`;
        await probe.stop(true);
        const {sender, store, warnings} = await open({origin});
        expect(await sender.submit("s1", rawAnswer("s1"))).toBe("pending");
        expect((await stateOf(store)).pending[0]).toMatchObject({sentEver: false, attempt: false});
        expect(warnings).toContain("feedback.send-retry");
        expect(await sender.cancel("s1")).toBe("cancelled");
    });

    it("结果不明（503、30 秒超时、重定向、超过 64 KiB 的回应）：记为发出过，不能取消", async () => {
        const outcomes: Array<() => Promise<void>> = [
            async () => ingest.script({status: 503, body: JSON.stringify({code: "unavailable"})}),
            async () => ingest.script({status: 302, headers: {location: "http://127.0.0.1:1/elsewhere"}}),
            async () => ingest.script({status: 201, body: JSON.stringify({duplicate: false, pad: "x".repeat(70 * 1024)})}),
        ];
        for (const [index, arrange] of outcomes.entries()) {
            const {sender, store} = await open({dir: `state-${String(index)}`});
            await arrange();
            expect(await sender.submit("s1", rawAnswer("s1"))).toBe("pending");
            expect((await stateOf(store)).pending[0]).toMatchObject({sentEver: true, attempt: false});
            expect(await sender.cancel("s1")).toBe("not-cancellable");
        }

        const {sender, store} = await open({dir: "state-timeout"});
        const held = ingest.holdNext();
        const submitted = sender.submit("s1", rawAnswer("s1"));
        await waitUntil("the request is held", () => held.arrived());
        clock.advance(POST_TIMEOUT_MS);
        expect(await submitted).toBe("pending");
        expect((await stateOf(store)).pending[0]).toMatchObject({sentEver: true, attempt: false});
        held.release({status: 201, body: JSON.stringify({duplicate: false})});
    });

    it("被限流：Retry-After 的时刻存下，重启后照样等到那时才重发", async () => {
        const first = await open();
        ingest.script({status: 429, headers: {"retry-after": "600"}, body: JSON.stringify({code: "rate_limited"})});
        expect(await first.sender.submit("s1", rawAnswer("s1"))).toBe("pending");
        expect((await stateOf(first.store)).pending[0]?.retryAfter).toBe(clock.now() + 600_000);
        for (const close of closers.splice(0).reverse()) await close();

        // 重启：同一个记录。启动时不发（还没到时刻）。
        const second = await open();
        expect(ingest.requests.length).toBe(1);
        clock.advance(600_000 - 1);
        expect(ingest.requests.length).toBe(1);
        ingest.script({status: 201, body: JSON.stringify({duplicate: false})});
        clock.advance(1);
        await waitUntil("the response is resent and settled", async () => markOf(await stateOf(second.store), "s1") === "submitted");
        expect(ingest.requests.length).toBe(2);
        expect(ingest.requests[1]?.body).toBe(ingest.requests[0]?.body);
    });

    it("满 7 天还没有明确结果：发出过的记为没能确认，正文丢弃", async () => {
        let network = true;
        const {sender, store} = await open({network: () => network});
        ingest.script({status: 503, body: JSON.stringify({code: "unavailable"})});
        expect(await sender.submit("s1", rawAnswer("s1"))).toBe("pending");
        network = false;
        clock.advance(PENDING_TTL_MS);
        await waitUntil("the pending response expires", async () => markOf(await stateOf(store), "s1") === "unconfirmed");
        expect((await stateOf(store)).pending).toEqual([]);
        expect(await sender.submit("s1", rawAnswer("s1"))).toBe("failed");
    });

    /** 两份到点该发、从没发出过的答卷。 */
    const twoDue = (): FeedbackState => {
        const item = (surveyId: string, mark: string): PendingResponse => ({surveyId, title: surveyId, responseId: mark.repeat(22), body: JSON.stringify({surveyId, responseId: mark.repeat(22), answers: {}}), storedAt: NOW, sentEver: false, attempt: false, retryAfter: null});
        return {...initialState("2026-11-01"), list: {surveys: [storedSurvey("s1", NOW + DAY), storedSurvey("s2", NOW + DAY)], skewMs: 0}, pending: [item("s1", "a"), item("s2", "b")]};
    };

    it("停止信号先于发送器停止：在途的那一份按发出过留着，排在后面的那一份没发出、仍可取消", async () => {
        const {sender, store, warnings, stop} = await open({seed: twoDue()});
        const held = ingest.holdNext();
        clock.advance(0);
        await waitUntil("the first response is held", () => held.arrived());
        stop.abort();
        await waitUntil("the second response is settled as not sent", () => warnings.includes("feedback.send-retry"));
        await sender.stop();
        const state = await stateOf(store);
        expect(state.pending.map((item) => [item.surveyId, item.attempt, item.sentEver])).toEqual([["s1", true, false], ["s2", false, false]]);
        expect(ingest.requests).toHaveLength(1);
        expect(cancelPending(settleInterruptedAttempts(state), "s2").result).toBe("cancelled");
    });

    it("记录读得出、写不进：到点醒来写失败后按退避再醒，不按此刻重排；写得进以后照常发", async () => {
        const writes = {fail: false};
        const seed = twoDue();
        const {store} = await open({seed: {...seed, pending: seed.pending.slice(0, 1)}, writes});
        writes.fail = true;
        clock.advance(0);
        await waitUntil("the next wake is pushed back", () => clock.dueTimes().some((at) => at > NOW));
        expect(clock.dueTimes()).toEqual([NOW + 60_000]);
        expect(ingest.requests).toHaveLength(0);

        writes.fail = false;
        ingest.script({status: 201, body: JSON.stringify({duplicate: false})});
        clock.advance(60_000);
        await waitUntil("the response is sent", async () => markOf(await stateOf(store), "s1") === "submitted");
        expect(ingest.requests).toHaveLength(1);
    });

    /** 收件端上发布了一份问卷、本机清单里也有它的发送器：提交的答卷能真的被收件端记入。 */
    async function openPublished(options: {readonly writes?: {fail: boolean}} = {}): Promise<Awaited<ReturnType<typeof open>> & {survey: string}> {
        const survey = await ingest.publish(surveyContent(NOW + DAY));
        const opened = await open({seed: {...initialState("2026-11-01"), list: {surveys: [storedSurvey(survey, NOW + DAY)], skewMs: 0}}, ...options});
        return {...opened, survey};
    }

    it("几个窗口同时提交同一份问卷：只存一份待发的答卷，收件端只收到一次、至多记入一份（输出 9）", async () => {
        const {sender, store, survey} = await openPublished();
        // 第一个提交的请求挂在收件端，别的窗口此时再交：认领已经完成，它们拿到现有的状态而不是再生成一份。
        const held = ingest.holdNext();
        const first = sender.submit(survey, rawAnswer(survey));
        await waitUntil("the first request is held", () => held.arrived());
        const others = await Promise.all([sender.submit(survey, rawAnswer(survey)), sender.submit(survey, rawAnswer(survey))]);
        expect(others).toEqual(["pending", "pending"]);
        expect((await stateOf(store)).pending).toHaveLength(1);
        held.release({status: 201, headers: {"content-type": "application/json"}, body: JSON.stringify({duplicate: false})});
        expect(await first).toBe("submitted");
        expect(ingest.requests).toHaveLength(1);
    });

    it("几个窗口在同一时刻提交：收件端至多记入一份（输出 9）", async () => {
        const {sender, store, survey} = await openPublished();
        const outcomes = await Promise.all(Array.from({length: 4}, () => sender.submit(survey, rawAnswer(survey))));
        // 只有认领成功的那一个窗口发出请求；别的窗口得到“待发送”或认领者已经完成之后的“已交过”。
        expect(outcomes.filter((outcome) => outcome === "submitted").length).toBeGreaterThanOrEqual(1);
        expect(outcomes.every((outcome) => outcome === "submitted" || outcome === "pending")).toBe(true);
        expect(ingest.requests).toHaveLength(1);
        expect(ingest.storedResponseIds(survey)).toHaveLength(1);
        const state = await stateOf(store);
        expect([state.pending, markOf(state, survey)]).toEqual([[], "submitted"]);
    });

    it("结果不明之后本次运行里按退避重发：1 分钟起逐次加倍、至多 1 小时，没到时刻不发（输出 11）", async () => {
        const waits = [60_000, 120_000, 240_000, 480_000, 960_000, 1_920_000, 3_600_000, 3_600_000];
        ingest.script(...Array.from({length: waits.length + 1}, () => ({status: 503, body: JSON.stringify({code: "unavailable"})})));
        const {sender, store, survey} = await openPublished();
        expect(await sender.submit(survey, rawAnswer(survey))).toBe("pending");
        expect(ingest.requests).toHaveLength(1);
        let at = NOW;
        for (const [index, wait] of waits.entries()) {
            // 排下的下一次醒来就是退避的时刻（还有一个满 7 天的在后面，取最早的）。
            await waitUntil(`wake ${String(index + 1)} is scheduled`, () => clock.dueTimes()[0] === at + wait);
            clock.advance(wait - 1);
            expect(ingest.requests).toHaveLength(index + 1);
            clock.advance(1);
            at += wait;
            await waitUntil(`resend ${String(index + 1)} arrives`, () => ingest.requests.length === index + 2);
            expect(ingest.requests.at(-1)?.at).toBe(at);
        }
        // 重发的是同一份。
        expect(new Set(ingest.requests.map((received) => received.body)).size).toBe(1);

        // 收件端好了：下一次醒来记入。
        await waitUntil("the next wake is scheduled", () => clock.dueTimes()[0] === at + 3_600_000);
        clock.advance(3_600_000);
        await waitUntil("the response is settled", async () => markOf(await stateOf(store), survey) === "submitted");
    });

    it("用户层存储写不进：提交回“提交失败”，不发送，记录里没有待发的答卷（失败表）", async () => {
        const writes = {fail: true};
        const {sender, store, warnings, survey} = await openPublished({writes});
        expect(await sender.submit(survey, rawAnswer(survey))).toBe("failed");
        expect(warnings).toContain("feedback.state-unwritable");
        expect(ingest.requests).toHaveLength(0);
        expect((await stateOf(store)).pending).toEqual([]);

        // 写得进之后同一份问卷照常可以提交：上一次失败没有留下标记。
        writes.fail = false;
        expect(await sender.submit(survey, rawAnswer(survey))).toBe("submitted");
        expect(ingest.requests).toHaveLength(1);
    });
});
