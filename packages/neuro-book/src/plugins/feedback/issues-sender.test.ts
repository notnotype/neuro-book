/**
 * 问题报告的发送、发送设置的联动（docs/specs/feedback/issue-reports.md 输出 8、12、14、16 与验收 1、3）：服务端是真实的内核实例，
 * 收件端是官方站反馈模块的真实实现（`testing/ingest.ts`），会话调工具用入口交出的真实实现，窗口经真实的内核远程服务调 `issuesContract`。
 * 时钟是手动的：随机延迟、退避与限流都按它走，同一个根、同一只时钟再开一次就是重启。
 *
 * 故障放在 HTTP 边界上：额度用完、收件端已满用真实模块的配置造；整批被拒、限流的精确秒数、不认识的回应用脚本化回应。
 * 否定的断言（“这时候没有再发”）靠收件端记下的到达时刻（`at`，手动时钟）与一次短暂的让出事件循环（`quiet`）：到达时刻不对就说明发早了。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {telemetrySettings} from "nbook/plugins/telemetry/shared/contracts";
import {TELEMETRY_ENV} from "nbook/shared/telemetry-env";

import {BATCH_MAX, SEND_DELAY_SPAN_MS} from "./backend/issue-sender";
import {ISSUE_FORMAT_VERSION} from "./shared/issues";
import type {IssueBlocked, IssueEnvironment, IssueReport, IssuesState, IssueStatus} from "./shared/issues";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {ScriptedResponse, TestFeedbackIngest, TestIngestOptions} from "./testing/ingest";
import {listening} from "./testing/listening";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const ISSUES_PATH = "/feedback/v1/issues";

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "issues-sender");
    clock = new ManualClock();
    // 本机时区的 2026-12-01 12:00。
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

/** 换一个按这份配置起的收件端：新的库（迁移不能在已建好的库上再跑），所以只在记下报告之前换。 */
let ingestCount = 0;
async function reopenIngest(options: TestIngestOptions): Promise<void> {
    await ingest.shutdown();
    ingestCount += 1;
    const dir = join(root, `ingest-${String(ingestCount)}`);
    await mkdir(dir);
    ingest = startTestFeedbackIngest(dir, clock, options);
}

let seed = 700;
function seeded(): () => number {
    let state = (seed += 1) >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

async function open(options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    const world = await feedbackWorld(join(root, "app"), clock, {...options, params: {release: true, origin: ingest.origin, random: seeded(), ...options.params}});
    worlds.push(world);
    return world;
}

async function restart(world: FeedbackWorld, options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    worlds.splice(worlds.indexOf(world), 1);
    await world.close();
    return open(options);
}

/** 选自动发送，并等到同意时的格式版本落进记录（设置页与询问页都经监听器写它）。 */
async function chooseAuto(world: FeedbackWorld): Promise<void> {
    await world.setIssueSetting("auto");
    await waitUntil("the consent is recorded", async () => (await world.issues())?.consentFormat === ISSUE_FORMAT_VERSION);
}

/** 一个自动发送的场地。 */
async function autoWorld(options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    const world = await open(options);
    await chooseAuto(world);
    return world;
}

let sessions = 0;
/** 调 `report_issue`；每份一个新会话，免得撞会话限额与去重。 */
function report(world: FeedbackWorld, issue: string): Promise<ToolResult> {
    sessions += 1;
    return world.callReportTool(`session-${String(sessions)}`, "nbook.agent.main", {tool: "read", category: "tool", issue});
}

async function reportsOf(world: FeedbackWorld): Promise<readonly IssueReport[]> {
    return (await world.issues())?.reports ?? [];
}

const statusesOf = async (world: FeedbackWorld): Promise<readonly IssueStatus[]> => (await reportsOf(world)).map((entry) => entry.status);

/** 收件端收到的报告请求：到达时刻与请求体。 */
function posts(): Array<{at: number; format: number; reports: Array<{reportId: string; issue: string}>; raw: string}> {
    return ingest.requests
        .filter((request) => request.method === "POST" && request.path === ISSUES_PATH)
        .map((request) => {
            const body = JSON.parse(request.body) as {format: number; reports: Array<{reportId: string; issue: string}>};
            return {at: request.at, format: body.format, reports: body.reports, raw: request.body};
        });
}

/** 没有尝试在途（认领了的都已结算）。 */
async function settled(world: FeedbackWorld): Promise<void> {
    await waitUntil("no send attempt is in flight", async () => (await reportsOf(world)).every((entry) => !entry.attempt));
}

/** 前进一分钟（盖过 60 秒的随机延迟上限），等第 `count` 个请求到达并结算。 */
async function fire(world: FeedbackWorld, count: number): Promise<void> {
    clock.advance(SEND_DELAY_SPAN_MS);
    await reachRequests(world, count);
}

async function reachRequests(world: FeedbackWorld, count: number): Promise<void> {
    await waitUntil(`${String(count)} issue requests arrived`, () => posts().length >= count);
    await settled(world);
}

/** 让出事件循环，给“本不该发生的发送”一个发生的机会；之后再看请求数与到达时刻。 */
// test-lint-allow fixed-wait: 否定断言，没有可等的可观察状态；每处调用前都先有一次“该发生”的正向证据
const quiet = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

const ENVIRONMENT: IssueEnvironment = {appVersion: "1.2.3", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};

/** 直接写进记录的一份报告（等于更早的运行写下的）。编号 22 个字符，合收件端的写法。 */
function seededReport(index: number, over: Partial<IssueReport> = {}): IssueReport {
    return {
        reportId: `seeded-report-${String(index).padStart(8, "0")}`,
        at: clock.now(),
        sessionId: `seeded-session-${String(index)}`,
        format: 2,
        tool: "read",
        category: "tool",
        issue: `第 ${String(index)} 份`,
        environment: ENVIRONMENT,
        profile: "nbook.agent.main",
        status: "pending",
        redactionFailed: false,
        sentEver: false,
        attempt: false,
        ...over,
    };
}

const withReports = (reports: readonly IssueReport[]) => (state: IssuesState): IssuesState => ({...state, reports: [...reports]});

const json = (value: unknown): string => JSON.stringify(value);
const failure = (status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): ScriptedResponse => ({status, headers, body: json({code, ...extra})});

describe("验收 1：询问、回答、一批发出、回执丢失后重发", () => {
    it("两份报告：第一份之后发出询问；回答自动发送之后两份在一批里发出，服务端记入两份", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();

        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        expect(target.inquiries).toEqual([{count: 1}]);
        await report(world, "第二件事");
        // 没回答之前不发：就算过了随机延迟。
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);

        const answered = await target.window.issues.answerIssueSetting({value: "auto"});
        expect(answered.ok && answered.value).toEqual({written: true});
        expect(target.withdrawn.count).toBe(1);
        expect((await world.issues())?.consentFormat).toBe(ISSUE_FORMAT_VERSION);
        await fire(world, 1);

        expect(posts()).toHaveLength(1);
        expect(posts()[0]?.format).toBe(2);
        expect(posts()[0]?.reports.map((entry) => entry.issue)).toEqual(["第一件事", "第二件事"]);
        expect(ingest.storedIssues().map((entry) => entry.issue).sort()).toEqual(["第一件事", "第二件事"]);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("回执丢了：待发保留、标发出过；重启后用同一个编号重发，服务端仍只有两份", async () => {
        let world = await autoWorld();
        await report(world, "第一件事");
        await report(world, "第二件事");
        ingest.loseNextResponse();
        await fire(world, 1);

        // 服务端已经记入，应用没收到回执。
        expect(ingest.storedIssues()).toHaveLength(2);
        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true, attempt: false}, {status: "pending", sentEver: true, attempt: false}]);

        world = await restart(world);
        await fire(world, 2);
        expect(posts()[1]?.reports.map((entry) => entry.reportId)).toEqual(posts()[0]?.reports.map((entry) => entry.reportId) ?? []);
        expect(ingest.storedIssues()).toHaveLength(2);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("请求体只带协议里的字段；来源会话等只在本机的不发", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        await fire(world, 1);
        const body = JSON.parse(posts()[0]?.raw ?? "{}") as {format: number; reports: Array<Record<string, unknown>>};
        expect(Object.keys(body)).toEqual(["format", "reports"]);
        expect(body.format).toBe(2);
        expect(Object.keys(body.reports[0] ?? {}).sort()).toEqual(["category", "environment", "issue", "profile", "reportId", "tool"]);
    });

    it("升级前留在本机的 format 1 老报告与新 format 2 报告分批发出，各自按对应格式被收件端记入", async () => {
        const world = await open();
        const legacy: IssueReport = {
            reportId: "legacy-report-00000001",
            at: clock.now(),
            sessionId: "legacy-session",
            tool: "read",
            issue: "老版本报告",
            environment: ENVIRONMENT,
            profile: "nbook.agent.main",
            status: "pending",
            redactionFailed: false,
            sentEver: false,
            attempt: false,
        };
        await world.writeIssues(withReports([legacy, seededReport(2)]));
        await chooseAuto(world);
        await fire(world, 2);

        expect(posts().map((entry) => entry.format)).toEqual([1, 2]);
        expect(ingest.storedIssues()).toHaveLength(2);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });
});

describe("输出 12：什么时候发", () => {
    it("记下之后 0 到 60 秒内发出：这之前不发，随机延迟的上限之前一定发出", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        await quiet();
        expect(posts()).toEqual([]);

        clock.advance(SEND_DELAY_SPAN_MS - 1);
        await reachRequests(world, 1);
        expect(posts()[0]?.at).toBeLessThan(clock.now() + 1);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("一批至多 16 份，按记下的先后；多出的下一批", async () => {
        const world = await open();
        const count = BATCH_MAX + 4;
        await world.writeIssues(withReports(Array.from({length: count}, (_value, index) => seededReport(index + 1))));
        await chooseAuto(world);
        await fire(world, 2);

        expect(posts().map((entry) => entry.reports.length)).toEqual([BATCH_MAX, 4]);
        expect(posts().flatMap((entry) => entry.reports.map((report) => report.reportId))).toEqual((await reportsOf(world)).map((entry) => entry.reportId));
        expect(ingest.storedIssues()).toHaveLength(count);
    });

    it("同一时刻至多一批在途；在途时记下的新报告等这一批有结果之后的下一批", async () => {
        const world = await autoWorld();
        await report(world, "甲");
        const held = ingest.holdNext();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the first request is held", () => held.arrived());

        await report(world, "乙");
        await quiet();
        expect(posts()).toHaveLength(1);
        expect(posts()[0]?.reports.map((entry) => entry.issue)).toEqual(["甲"]);

        held.release(failure(500, "unavailable"));
        // 第一批结果不明：整批留着退避；乙等退避之后与甲一起走。
        await settled(world);
        expect(posts()).toHaveLength(1);
        clock.advance(MINUTE);
        await reachRequests(world, 2);
        expect(posts()[1]?.reports.map((entry) => entry.issue)).toEqual(["甲", "乙"]);
    });

    it("在途的那一批有了结果、记录里还有没发的（上一批之后记下的）：接着发下一批", async () => {
        const world = await autoWorld();
        await report(world, "甲");
        const held = ingest.holdNext();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the first request is held", () => held.arrived());
        await report(world, "乙");

        // 放行一个真实的回应：转给收件端的真实模块处理太晚了（请求已被挂住），所以直接回一个记入的结果。
        const id = posts()[0]?.reports[0]?.reportId ?? "";
        held.release({status: 200, body: json({results: [{reportId: id, status: "recorded"}]})});
        await reachRequests(world, 2);
        expect(posts()[1]?.reports.map((entry) => entry.issue)).toEqual(["乙"]);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("设置改成自动发送时按随机延迟发一次：之前没问过时记下的报告也发", async () => {
        const world = await open();
        await report(world, "一件事");
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);

        await chooseAuto(world);
        await quiet();
        expect(posts()).toEqual([]);
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("服务端插件启动时按随机延迟发一次：上一次运行留下的待发报告", async () => {
        let world = await autoWorld();
        await report(world, "一件事");
        // 不让它发出去：停掉收件端，连不上，之后重启。
        await ingest.stop();
        await fire(world, 0);
        await settled(world);
        ingest.listen();

        world = await restart(world);
        await quiet();
        expect(posts()).toEqual([]);
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("延迟取自随机数：0.5 是 30 秒，到点才发；随机数接近 1 时仍在 60 秒内", async () => {
        const half = await autoWorld({params: {random: () => 0.5}});
        await report(half, "一件事");
        clock.advance(30 * SECOND - 1);
        await quiet();
        expect(posts()).toEqual([]);
        clock.advance(1);
        await reachRequests(half, 1);
        const sentAt = posts()[0]?.at ?? 0;
        expect(sentAt).toBe(clock.now());

        const late = await restart(half, {params: {random: () => 0.999_999}});
        await report(late, "又一件事");
        const recordedAt = clock.now();
        clock.advance(SEND_DELAY_SPAN_MS - 1);
        await reachRequests(late, 2);
        expect(posts()[1]?.at).toBe(recordedAt + SEND_DELAY_SPAN_MS - 1);
    });

    it("排下发送之后前提不再成立（基础统计关掉）：到点不发；设置还是自动发送，前提回来后再排一次", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        await world.telemetry.setSetting("basic", false);
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);
        expect(await statusesOf(world)).toEqual(["pending"]);

        await world.telemetry.setSetting("basic", true);
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("前提从不成立变成成立（基础统计重新打开）时按随机延迟发一次", async () => {
        const world = await autoWorld({userSettings: {[telemetrySettings.settings.basic.key]: false}});
        await report(world, "一件事");
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);

        await world.telemetry.setSetting("basic", true);
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });
});

describe("classify 表：每种回应怎样处理", () => {
    it("200 recorded：标已发送", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        await fire(world, 1);
        expect(await reportsOf(world)).toMatchObject([{status: "sent", sentEver: true, attempt: false}]);
        expect(ingest.storedIssues()).toHaveLength(1);
        // 已发送的不再发。
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toHaveLength(1);
    });

    it("200 duplicate：标已发送（回执丢了之后的重发，不重启）", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        ingest.loseNextResponse();
        await fire(world, 1);
        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true}]);

        clock.advance(MINUTE);
        await reachRequests(world, 2);
        expect(await statusesOf(world)).toEqual(["sent"]);
        expect(ingest.storedIssues()).toHaveLength(1);
    });

    it("200 invalid：标被拒、不再发；同一批里别的照常；诊断不含简述", async () => {
        const world = await open();
        await world.writeIssues(withReports([seededReport(1, {profile: "NOT A PROFILE", issue: "不合格的简述"}), seededReport(2, {issue: "合格的简述"})]));
        await chooseAuto(world);
        await fire(world, 1);

        expect(await statusesOf(world)).toEqual(["rejected", "sent"]);
        expect(ingest.storedIssues().map((entry) => entry.issue)).toEqual(["合格的简述"]);
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toHaveLength(1);
        const rejected = world.events("feedback.issue-rejected");
        expect(rejected).toHaveLength(1);
        expect(JSON.stringify(rejected)).not.toContain("不合格的简述");
    });

    it("200 deferred（额度用完）：留着，等回应体的 retryAfter，不计入指数退避", async () => {
        await reopenIngest({config: {issueLimit: 1}});
        const world = await autoWorld();
        await report(world, "甲");
        await report(world, "乙");
        await fire(world, 1);
        const sentAt = clock.now();

        expect(await statusesOf(world)).toEqual(["sent", "pending"]);
        const wait = ((await world.issues())?.nextRetryAt ?? 0) - sentAt;
        expect(wait).toBeGreaterThanOrEqual(30 * SECOND);
        expect(wait).toBeLessThanOrEqual(HOUR);
        expect(await reportsOf(world)).toMatchObject([{status: "sent"}, {status: "pending", sentEver: true, attempt: false}]);

        // 到点之前不发；到点那一刻发（这一次让收件端回 500，结果不明）。
        clock.advance(wait - 1);
        await quiet();
        expect(posts()).toHaveLength(1);
        ingest.scriptAt(ISSUES_PATH, {status: 500});
        clock.advance(1);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(sentAt + wait);
        expect(posts()[1]?.reports.map((entry) => entry.issue)).toEqual(["乙"]);

        // 退避从头算：之前的 deferred 没有计入次数，所以是 1 分钟而不是 2 分钟。
        clock.advance(MINUTE - 1);
        await quiet();
        expect(posts()).toHaveLength(2);
        clock.advance(1);
        await reachRequests(world, 3);
        expect(posts()[2]?.at).toBe(sentAt + wait + MINUTE);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("整批 429：整批留着，等 Retry-After 头，不计入指数退避", async () => {
        const world = await autoWorld();
        await report(world, "甲");
        await report(world, "乙");
        ingest.scriptAt(ISSUES_PATH, failure(429, "rate_limited", {}, {"Retry-After": "120"}));
        await fire(world, 1);
        const sentAt = clock.now();

        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true, attempt: false}, {status: "pending", sentEver: true}]);
        expect((await world.issues())?.nextRetryAt).toBe(sentAt + 120 * SECOND);
        clock.advance(120 * SECOND - 1);
        await quiet();
        expect(posts()).toHaveLength(1);
        ingest.scriptAt(ISSUES_PATH, {status: 500});
        clock.advance(1);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(sentAt + 120 * SECOND);
        expect(posts()[1]?.reports).toHaveLength(2);

        // 限流没有计入退避：500 之后等 1 分钟而不是 2 分钟。
        clock.advance(MINUTE);
        await reachRequests(world, 3);
        expect(posts()[2]?.at).toBe(sentAt + 120 * SECOND + MINUTE);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("整批 503 storage_full（收件端已满）：等 Retry-After 头（3600 秒），不拆批", async () => {
        await reopenIngest({config: {issueTable: {maxRows: 1, maxBytes: 100 * 1024 * 1024}}});
        const world = await autoWorld();
        await report(world, "甲");
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["sent"]);

        await report(world, "乙");
        await report(world, "丙");
        await fire(world, 2);
        const refusedAt = clock.now();
        expect(await reportsOf(world)).toMatchObject([{status: "sent"}, {status: "pending", sentEver: true}, {status: "pending", sentEver: true}]);
        expect((await world.issues())?.nextRetryAt).toBe(refusedAt + HOUR);
        clock.advance(HOUR - 1);
        await quiet();
        expect(posts()).toHaveLength(2);
        clock.advance(1);
        await reachRequests(world, 3);
        expect(posts()[2]?.at).toBe(refusedAt + HOUR);
        expect(posts()[2]?.reports.map((entry) => entry.issue)).toEqual(["乙", "丙"]);
    });

    it("限流的最早下一次时刻存下，重启后照样等到那时", async () => {
        let world = await autoWorld();
        await report(world, "一件事");
        ingest.scriptAt(ISSUES_PATH, failure(429, "rate_limited", {}, {"Retry-After": "600"}));
        await fire(world, 1);
        const sentAt = clock.now();

        world = await restart(world);
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toHaveLength(1);
        clock.advance(600 * SECOND - SEND_DELAY_SPAN_MS - 1);
        await quiet();
        expect(posts()).toHaveLength(1);
        clock.advance(1);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(sentAt + 600 * SECOND);
    });

    it("400 invalid_batch，field 是 format（收件端还不认识这个版本）：整批留着，指数退避，不拆批", async () => {
        const world = await autoWorld();
        await report(world, "甲");
        await report(world, "乙");
        ingest.scriptAt(ISSUES_PATH, failure(400, "invalid_batch", {field: "format"}));
        await fire(world, 1);
        const firstAt = clock.now();

        expect((await reportsOf(world)).map((entry) => [entry.status, entry.sentEver, entry.solo])).toEqual([["pending", true, undefined], ["pending", true, undefined]]);
        clock.advance(MINUTE - 1);
        await quiet();
        expect(posts()).toHaveLength(1);
        clock.advance(1);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(firstAt + MINUTE);
        expect(posts()[1]?.reports).toHaveLength(2);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it.each([
        ["400 invalid_batch（别的 field）", failure(400, "invalid_batch", {field: "reports"})],
        ["413", failure(413, "payload_too_large")],
    ])("%s：这批每份各标 solo，之后每批一份", async (_name, refusal) => {
        const world = await autoWorld();
        await report(world, "甲");
        await report(world, "乙");
        ingest.scriptAt(ISSUES_PATH, refusal);
        await fire(world, 3);

        expect(posts().map((entry) => entry.reports.map((report) => report.issue))).toEqual([["甲", "乙"], ["甲"], ["乙"]]);
        // 拆开发之间没有等待：同一个时刻。
        expect(new Set(posts().map((entry) => entry.at)).size).toBe(1);
        expect(await reportsOf(world)).toMatchObject([{status: "sent", solo: true}, {status: "sent", solo: true}]);
    });

    it("solo 落进记录：单发时结果不明、重启之后仍每批一份", async () => {
        let world = await autoWorld();
        await report(world, "甲");
        await report(world, "乙");
        ingest.scriptAt(ISSUES_PATH, failure(400, "invalid_batch", {field: "reports"}), {status: 500});
        await fire(world, 2);
        expect(await reportsOf(world)).toMatchObject([{status: "pending", solo: true}, {status: "pending", solo: true}]);

        world = await restart(world);
        await fire(world, 4);
        expect(posts().slice(2).map((entry) => entry.reports.map((report) => report.issue))).toEqual([["甲"], ["乙"]]);
        expect(await statusesOf(world)).toEqual(["sent", "sent"]);
    });

    it("solo 的那份仍被拒：标被拒，记一条不含简述的诊断；别的照常发", async () => {
        const world = await autoWorld();
        await report(world, "有问题的简述");
        await report(world, "没问题的简述");
        ingest.scriptAt(ISSUES_PATH, failure(400, "invalid_batch", {field: "reports.0.issue"}), failure(400, "invalid_batch", {field: "reports.0.issue"}));
        await fire(world, 3);

        expect(await statusesOf(world)).toEqual(["rejected", "sent"]);
        expect(ingest.storedIssues().map((entry) => entry.issue)).toEqual(["没问题的简述"]);
        const rejected = world.events("feedback.issue-rejected");
        expect(rejected).toHaveLength(1);
        expect(JSON.stringify(rejected)).not.toContain("有问题的简述");
        // 被拒的不再发。
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toHaveLength(3);
    });

    it("只有一份的批被 413 拒收：它本来就是单发，直接标被拒、不再多发一次", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        ingest.scriptAt(ISSUES_PATH, failure(413, "payload_too_large"));
        await fire(world, 1);
        expect(await statusesOf(world)).toEqual(["rejected"]);
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toHaveLength(1);
    });

    it("连不上：整批留着、没发出过，指数退避（1 分钟、2 分钟），之后照常发", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        await ingest.stop();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the send was tried", async () => world.events("feedback.issue-retry").length === 1);
        await settled(world);
        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: false, attempt: false}]);

        clock.advance(MINUTE);
        await waitUntil("the second try failed", async () => world.events("feedback.issue-retry").length === 2);
        await settled(world);
        ingest.listen();
        // 第二次失败之后退避是 2 分钟：1 分钟时还不发。
        clock.advance(MINUTE);
        await quiet();
        expect(posts()).toEqual([]);
        const resumedAt = clock.now() + MINUTE;
        clock.advance(MINUTE);
        await reachRequests(world, 1);
        expect(posts()[0]?.at).toBe(resumedAt);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("超时（30 秒没有回应）：整批留着、标发出过，之后退避重发", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        const held = ingest.holdNext();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the request is held", () => held.arrived());
        clock.advance(30 * SECOND);
        await waitUntil("the request timed out", async () => (await reportsOf(world))[0]?.attempt === false);
        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true, attempt: false}]);
        held.release({status: 500});

        clock.advance(MINUTE);
        await reachRequests(world, 2);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it.each<[string, (id: string) => ScriptedResponse]>([
        ["503 unavailable", () => failure(503, "unavailable")],
        ["502 没有 code", () => ({status: 502, body: "bad gateway"})],
        ["404 没有 code", () => ({status: 404, body: "not found"})],
        ["不认识的码", () => failure(400, "something_new")],
        ["码与状态对不上：429 带 storage_full", () => failure(429, "storage_full")],
        ["429 没有 Retry-After", () => failure(429, "rate_limited")],
        ["重定向", () => ({status: 302})],
        ["200 没有 results", () => ({status: 200, body: "{}"})],
        ["200 不是 JSON", () => ({status: 200, body: "<html>ok</html>"})],
        ["200 但 results 与请求对不上", () => ({status: 200, body: json({results: [{reportId: "x".repeat(22), status: "recorded"}]})})],
        ["200 但结果的状态不认识", (id) => ({status: 200, body: json({results: [{reportId: id, status: "perhaps"}]})})],
    ])("%s：整批留着，标发出过，指数退避，之后照常发", async (_name, response) => {
        const world = await autoWorld();
        await report(world, "一件事");
        const id = (await reportsOf(world))[0]?.reportId ?? "";
        ingest.scriptAt(ISSUES_PATH, response(id));
        await fire(world, 1);
        const firstAt = clock.now();

        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true, attempt: false}]);
        expect((await world.issues())?.nextRetryAt).toBeNull();
        clock.advance(MINUTE - 1);
        await quiet();
        expect(posts()).toHaveLength(1);
        clock.advance(1);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(firstAt + MINUTE);
        expect(await statusesOf(world)).toEqual(["sent"]);
    });

    it("连续失败的退避逐次加倍（1 分钟、2 分钟）", async () => {
        const world = await autoWorld();
        await report(world, "一件事");
        ingest.scriptAt(ISSUES_PATH, {status: 500}, {status: 500});
        await fire(world, 1);
        const firstAt = clock.now();
        clock.advance(MINUTE);
        await reachRequests(world, 2);
        expect(posts()[1]?.at).toBe(firstAt + MINUTE);
        clock.advance(2 * MINUTE - 1);
        await quiet();
        expect(posts()).toHaveLength(2);
        clock.advance(1);
        await reachRequests(world, 3);
        expect(posts()[2]?.at).toBe(firstAt + 3 * MINUTE);
    });
});

describe("停止与重启", () => {
    it("在途时停止：中止请求、记录里留着 attempt；重启后标发出过，照常重发，服务端不重复", async () => {
        let world = await autoWorld();
        await report(world, "一件事");
        const held = ingest.holdNext();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the request is held", () => held.arrived());
        expect(await reportsOf(world)).toMatchObject([{attempt: true}]);

        worlds.splice(worlds.indexOf(world), 1);
        await world.close();
        held.release({status: 500});
        world = await open();
        expect(await reportsOf(world)).toMatchObject([{status: "pending", sentEver: true, attempt: false}]);

        await fire(world, 2);
        expect(await statusesOf(world)).toEqual(["sent"]);
        expect(ingest.storedIssues()).toHaveLength(1);
    });
});

describe("输出 14：改成不发送、改回自动发送", () => {
    it("改成不发送：待发的标不发送、不再发；已发送的不动", async () => {
        const world = await autoWorld();
        await report(world, "已经发出去的");
        await fire(world, 1);
        ingest.scriptAt(ISSUES_PATH, {status: 500});
        await report(world, "还没发出去的");
        await fire(world, 2);
        expect(await statusesOf(world)).toEqual(["sent", "pending"]);

        await world.setIssueSetting("never");
        await waitUntil("the pending report is marked never", async () => (await statusesOf(world)).join() === "sent,never");
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toHaveLength(2);
    });

    it("待发的全部标不发送；改回自动发送：标不发送的不再发，之后新记的照常发", async () => {
        const world = await open();
        await report(world, "甲");
        await report(world, "乙");
        await world.setIssueSetting("never");
        await waitUntil("the pending reports are marked never", async () => (await statusesOf(world)).join() === "never,never");

        await chooseAuto(world);
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);
        expect(await statusesOf(world)).toEqual(["never", "never"]);

        await report(world, "丙");
        await fire(world, 1);
        expect(posts()[0]?.reports.map((entry) => entry.issue)).toEqual(["丙"]);
        expect(await statusesOf(world)).toEqual(["never", "never", "sent"]);
    });

    it("在途时设置改成不发送：收件端回了记入的，按实情标已发送；别的留着不发送", async () => {
        const world = await autoWorld();
        await report(world, "甲");
        const held = ingest.holdNext();
        clock.advance(SEND_DELAY_SPAN_MS);
        await waitUntil("the request is held", () => held.arrived());
        await world.setIssueSetting("never");
        await waitUntil("the report is marked never", async () => (await statusesOf(world)).join() === "never");

        const id = posts()[0]?.reports[0]?.reportId ?? "";
        held.release({status: 200, body: json({results: [{reportId: id, status: "recorded"}]})});
        await waitUntil("the result is settled", async () => (await statusesOf(world)).join() === "sent");
    });

    it("设置是不发送时记下的报告直接是不发送，不发", async () => {
        const world = await open();
        await world.setIssueSetting("never");
        await report(world, "一件事");
        expect(await statusesOf(world)).toEqual(["never"]);
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toEqual([]);
    });
});

describe("输出 16：报告格式版本升高", () => {
    it("同意时的版本低于应用现在的、设置是自动发送：重启后回到没问过，待发的留着，上一次询问的时刻清掉", async () => {
        let world = await autoWorld();
        await world.writeIssues((state) => ({...state, consentFormat: ISSUE_FORMAT_VERSION - 1, lastInquiryAt: clock.now() - 1000, reports: [seededReport(1)]}));

        world = await restart(world);
        const window = await world.window("w");
        const status = await window.issues.status({});
        expect(status.ok && status.value.setting).toBeNull();
        expect(await world.issues()).toMatchObject({consentFormat: null, lastInquiryAt: null, reports: [{status: "pending"}]});
        clock.advance(HOUR);
        await quiet();
        expect(posts()).toEqual([]);
    });

    it("设置是自动发送、没有同意时版本的记录：同样回到没问过", async () => {
        let world = await autoWorld();
        await world.writeIssues((state) => ({...state, consentFormat: null}));
        world = await restart(world);
        const window = await world.window("w");
        const status = await window.issues.status({});
        expect(status.ok && status.value.setting).toBeNull();
    });

    it("版本没有落后：设置保持自动发送；设置是不发送的不动", async () => {
        let world = await autoWorld();
        world = await restart(world);
        let window = await world.window("w");
        let status = await window.issues.status({});
        expect(status.ok && status.value.setting).toBe("auto");

        await world.setIssueSetting("never");
        await world.writeIssues((state) => ({...state, consentFormat: ISSUE_FORMAT_VERSION - 1}));
        world = await restart(world);
        window = await world.window("w2");
        status = await window.issues.status({});
        expect(status.ok && status.value.setting).toBe("never");
    });

    it("在设置页改成自动发送也记下同意时的版本（不经询问页）", async () => {
        const world = await open();
        await world.setIssueSetting("auto");
        await waitUntil("the consent is recorded", async () => (await world.issues())?.consentFormat === ISSUE_FORMAT_VERSION);
    });
});

describe("验收 3 与输出 7：前提不成立", () => {
    const cases: ReadonlyArray<readonly [IssueBlocked, FeedbackWorldOptions]> = [
        ["dev", {params: {release: false}}],
        ["env", {env: {[TELEMETRY_ENV]: "off"}}],
        ["basic-off", {userSettings: {[telemetrySettings.settings.basic.key]: false}}],
        ["no-notice", {notice: false}],
    ];
    it.each(cases)("%s：调工具照样记下、回成功，不询问、不发送，窗口读得到原因", async (blocked, options) => {
        const world = await open(options);
        const target = await listening(world, "w");
        await target.present();

        const result = await report(world, "一件事");
        expect(result).toMatchObject({text: "已记下。"});
        expect(await statusesOf(world)).toEqual(["pending"]);
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(target.inquiries).toEqual([]);
        expect(posts()).toEqual([]);

        const status = await target.window.issues.status({});
        expect(status.ok && status.value).toEqual({setting: null, blocked});
        // 选了自动发送之后前提仍不成立：不发。
        await chooseAuto(world);
        clock.advance(SEND_DELAY_SPAN_MS);
        await quiet();
        expect(posts()).toEqual([]);
        const after = await target.window.issues.status({});
        expect(after.ok && after.value).toEqual({setting: "auto", blocked});
    });

    it("前提成立时 blocked 为 null；发送设置与前提变化时事件 changed 也推，窗口据此重读", async () => {
        const world = await open();
        const window = await world.window("w");
        const pushed: number[] = [];
        const subscribed = await window.issues.events.changed.subscribe({}, (list) => void pushed.push(list.reports.length));
        expect(subscribed.ok).toBe(true);
        let status = await window.issues.status({});
        expect(status.ok && status.value).toEqual({setting: null, blocked: null});

        await world.setIssueSetting("never");
        await waitUntil("the change was pushed", () => pushed.length >= 1);
        status = await window.issues.status({});
        expect(status.ok && status.value).toEqual({setting: "never", blocked: null});

        const before = pushed.length;
        await world.telemetry.setSetting("basic", false);
        await waitUntil("the prerequisite change was pushed", () => pushed.length > before);
        status = await window.issues.status({});
        expect(status.ok && status.value).toEqual({setting: "never", blocked: "basic-off"});
    });
});

describe("失败与恢复", () => {
    it("记录读不出（存不下）：状态仍照样回，回答也不抛错", async () => {
        const world = await open();
        const window = await world.window("w");
        await world.corruptIssues();
        const status = await window.issues.status({});
        expect(status.ok && status.value).toEqual({setting: null, blocked: null});
        const answered = await window.issues.answerIssueSetting({value: "never"});
        expect(answered.ok).toBe(true);
    });
});
