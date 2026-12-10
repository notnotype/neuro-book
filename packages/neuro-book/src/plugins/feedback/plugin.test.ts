/**
 * `nbook.feedback` 的服务端入口（docs/specs/feedback/surveys.md 验收 1、3、4 与输入、输出 1 到 6）：服务端是真实的内核实例，装真实的
 * 诊断、设置、`nbook.storage`、`nbook.stats`、`nbook.network`、遥测与问卷（`testing/world.ts`）；收件端是官方站反馈模块的真实实现
 * （`testing/ingest.ts`），经本机端口收请求、记进真实的 SQLite，问卷经它的管理接口发布。应用与收件端共用一只手动时钟，同一个根、
 * 同一只时钟再开一次就是重启。窗口只装一个测试页，经真实的内核远程服务调问卷的远程合同。
 *
 * 推进时钟的规矩：自动取清单排在启动后 1 到 10 分钟，推 10 分钟一定到点；到点后只等结果（请求在途时再推会撞上 30 秒的超时）。
 * `reportPresence` 在看完邀请之后才回应，要交给这个窗口的邀请排在回应之前，所以回应之后没收到就是没邀请。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {TELEMETRY_ENV} from "nbook/shared/telemetry-env";

import {INVITE_INTERVAL_MS} from "./backend/inviter";
import {createFeedbackBackendPlugin} from "./backend/plugin";
import type {FeedbackState, FeedbackView, Invite} from "./shared/contracts";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {DAY, rawAnswer, surveyContent} from "./testing/samples";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWindow, FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

const MINUTE = 60_000;
/** 自动取清单落在启动后的这段时间以内（输出 1）。 */
const AUTO_FETCH_WITHIN = 10 * MINUTE;

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "plugin");
    clock = new ManualClock();
    // 本机时区的 2026-12-01 12:00：推几十天也不会碰上自动取清单的跨日边界之外的事。
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

let seed = 1;

/** 可重复的随机数（线性同余）。 */
function seeded(): () => number {
    let state = (seed += 1) >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

/** 开（或重开）应用：发行构建、收件地址指向测试的收件端、告知在更早的运行里看过（可由 `options` 改）。 */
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

async function stateOf(world: FeedbackWorld): Promise<FeedbackState> {
    const state = await world.state();
    if (state === null) throw new Error("the feedback state was not written");
    return state;
}

/** 推到自动取清单之后，等取到的清单存下。 */
async function autoFetched(world: FeedbackWorld, count: number): Promise<void> {
    clock.advance(AUTO_FETCH_WITHIN);
    await waitUntil("the survey list is fetched", async () => (await stateOf(world)).list?.surveys.length === count);
}

/** 起一个窗口并订阅邀请，交回收到的邀请。 */
async function invitedWindow(world: FeedbackWorld, id: string): Promise<{window: FeedbackWindow; invites: Invite[]}> {
    const window = await world.window(id);
    const invites: Invite[] = [];
    const subscribed = await window.remote.events.invited.subscribe({}, (invite) => void invites.push(invite));
    if (!subscribed.ok) throw new Error(`invited was not subscribed: ${subscribed.code}`);
    return {window, invites};
}

/** 窗口报告：在前台、有过输入。服务端看完邀请才回应。 */
async function report(window: FeedbackWindow, presence = {foreground: true, input: true}): Promise<void> {
    const result = await window.remote.reportPresence(presence);
    if (!result.ok) throw new Error(`reportPresence failed: ${JSON.stringify(result)}`);
}

async function view(window: FeedbackWindow, method: "state" | "refresh"): Promise<FeedbackView> {
    const result = await window.remote[method]({});
    if (!result.ok) throw new Error(`${method} failed: ${JSON.stringify(result)}`);
    return result.value;
}

describe("验收 1：回执丢了，重启后用同一个编号重发，服务端只记一份", () => {
    it("自动取到问卷；提交时服务端已记入、回执丢了，待发的答卷保留；重启后重发同一份，服务端只记一份，本机记为已交过", async () => {
        const survey = await ingest.publish(surveyContent(clock.now() + 30 * DAY));
        let world = await open();
        expect(ingest.requests.length).toBe(0);
        await autoFetched(world, 1);
        expect(ingest.requests.map((request) => request.method)).toEqual(["GET"]);

        const window = await world.window("w1");
        expect((await view(window, "state")).entries.map((entry) => [entry.surveyId, entry.state])).toEqual([[survey, "open"]]);
        ingest.loseNextResponse();
        const submitted = await window.remote.submit({surveyId: survey, rawBody: rawAnswer(survey)});
        expect(submitted.ok && submitted.value.outcome).toBe("pending");
        expect(ingest.storedResponseIds(survey).length).toBe(1);
        const kept = await stateOf(world);
        expect(kept.pending).toMatchObject([{surveyId: survey, sentEver: true, attempt: false}]);
        expect((await view(window, "state")).entries).toMatchObject([{state: "pending", cancellable: false}]);

        world = await restart(world);
        // 启动时把重发排在此刻：手动时钟推一下（0 毫秒）才执行到点的计时。
        clock.advance(0);
        await waitUntil("the response is resent and confirmed", async () => (await stateOf(world)).marks.some((mark) => mark.id === survey && mark.status === "submitted"));
        const posts = ingest.requests.filter((request) => request.method === "POST");
        expect(posts.length).toBe(2);
        expect(posts[1]?.body).toBe(posts[0]?.body);
        const sent = JSON.parse(posts[0]?.body ?? "{}") as {responseId: string};
        expect(ingest.storedResponseIds(survey)).toEqual([sent.responseId]);
        expect((await stateOf(world)).pending).toEqual([]);
        const again = await world.window("w2");
        expect((await view(again, "state")).entries.map((entry) => entry.state)).toEqual(["done"]);
    });
});

describe("验收 3：一次运行只邀请一份，14 天之内不再邀请", () => {
    it("两份合适的问卷：第一次运行邀请发布最早的一份、只交给合格的那个窗口；14 天之内的运行不邀请；满 14 天的运行邀请另一份", async () => {
        const first = await ingest.publish({...surveyContent(clock.now() + 60 * DAY), title: "第一份"});
        const second = await ingest.publish({...surveyContent(clock.now() + 60 * DAY), title: "第二份"});
        let world = await open();
        await autoFetched(world, 2);

        const idle = await invitedWindow(world, "idle");
        const active = await invitedWindow(world, "active");
        // 只在前台、没有输入的窗口不合格。
        await report(idle.window, {foreground: true, input: false});
        expect(idle.invites).toEqual([]);
        await report(active.window);
        expect(active.invites).toEqual([{surveyId: first, title: "第一份", questions: 4}]);
        expect(idle.invites).toEqual([]);
        const invitedAt = clock.now();
        expect(await stateOf(world)).toMatchObject({lastInviteAt: invitedAt});
        expect((await stateOf(world)).marks).toContainEqual({id: first, status: "invited", leftAt: null});

        // 同一次运行：别的窗口也合格了，不再邀请。
        await report(idle.window);
        expect([idle.invites, active.invites.length]).toEqual([[], 1]);

        clock.advance(INVITE_INTERVAL_MS - DAY);
        world = await restart(world);
        const later = await invitedWindow(world, "later");
        await report(later.window);
        expect(later.invites).toEqual([]);

        clock.advance(DAY);
        world = await restart(world);
        const after = await invitedWindow(world, "after");
        await report(after.window);
        expect(after.invites).toEqual([{surveyId: second, title: "第二份", questions: 4}]);
        expect(clock.now() - invitedAt).toBe(INVITE_INTERVAL_MS);
    });

    it("关掉“邀请我参加问卷”不邀请；再打开后照常邀请", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        await autoFetched(world, 1);
        await world.setInvites(false);
        const quiet = await invitedWindow(world, "quiet");
        await report(quiet.window);
        expect(quiet.invites).toEqual([]);

        await world.setInvites(true);
        await report(quiet.window);
        expect(quiet.invites.length).toBe(1);
    });
});

describe("验收 4：基础统计关着", () => {
    it("不自动取；手动打开问卷入口取到的问卷照常列出、可以作答；下一次运行不邀请", async () => {
        const survey = await ingest.publish(surveyContent(clock.now() + 30 * DAY));
        let world = await open({userSettings: {"nbook.telemetry/basic": false}});
        clock.advance(AUTO_FETCH_WITHIN);
        const window = await world.window("w1");
        // 先排一个看得见结果的请求：手动取，它之前收件端没有收到过自动取的请求。
        const listed = await view(window, "refresh");
        expect(ingest.requests.map((request) => request.method)).toEqual(["GET"]);
        expect(listed).toMatchObject({network: "ok", stale: false});
        expect(listed.entries.map((entry) => [entry.surveyId, entry.state])).toEqual([[survey, "open"]]);

        // 一小时之内再打开不再取。
        clock.advance(59 * MINUTE);
        await view(window, "refresh");
        expect(ingest.requests.length).toBe(1);

        clock.advance(DAY);
        world = await restart(world);
        const next = await invitedWindow(world, "next");
        await report(next.window);
        expect(next.invites).toEqual([]);
        expect(ingest.requests.length).toBe(1);
    });
});

describe("前提（输入与前置条件）", () => {
    it("告知是这次运行里才写下的：不自动取、不邀请；手动取照常", async () => {
        await ingest.publish(surveyContent(clock.now() + 30 * DAY));
        const world = await open({notice: false});
        await world.telemetry.writeNotice({where: "wizard", at: clock.now(), manifests: {anonymous: 1, usage: 1}});
        clock.advance(AUTO_FETCH_WITHIN);
        const {window, invites} = await invitedWindow(world, "w1");
        expect((await view(window, "refresh")).entries.length).toBe(1);
        expect(ingest.requests.length).toBe(1);
        await report(window);
        expect(invites).toEqual([]);
    });

    it("NBOOK_TELEMETRY=off：不发任何请求，问卷入口写明原因", async () => {
        await ingest.publish(surveyContent(clock.now() + 30 * DAY));
        const world = await open({env: {[TELEMETRY_ENV]: "off"}});
        clock.advance(AUTO_FETCH_WITHIN);
        const window = await world.window("w1");
        expect(await view(window, "refresh")).toEqual({network: "env", stale: false, entries: []});
        expect(ingest.requests).toEqual([]);
    });

    it("收件地址为空（非发行构建或还没部署）：不发任何请求，问卷入口写明此构建不取", async () => {
        const world = await open({params: {origin: ""}});
        clock.advance(AUTO_FETCH_WITHIN);
        const window = await world.window("w1");
        expect((await view(window, "refresh")).network).toBe("dev");
        expect(ingest.requests).toEqual([]);
    });

    it("取清单失败：保留本机清单，问卷入口标出暂时取不到", async () => {
        const survey = await ingest.publish(surveyContent(clock.now() + 30 * DAY));
        const world = await open();
        await autoFetched(world, 1);
        clock.advance(2 * 60 * MINUTE);
        ingest.script({status: 503, body: JSON.stringify({code: "unavailable"})});
        const window = await world.window("w1");
        const shown = await view(window, "refresh");
        expect(shown.stale).toBe(true);
        expect(shown.entries.map((entry) => entry.surveyId)).toEqual([survey]);
        expect(world.events("feedback.fetch-failed").length).toBe(1);
    });
});

describe("工具声明（agent.permissions 的 read 例外）", () => {
    /** 入口声明里贡献给 `agent.tools` 的工具：按工具 id 取声明。 */
    const declared = (): ReadonlyMap<string, {readonly effect?: unknown; readonly defaultForAll?: unknown}> => {
        const definition = createFeedbackBackendPlugin({release: true, origin: "", random: Math.random});
        const tools = definition.entries.flatMap((entry) => entry.contributions ?? []).filter((contribution) => contribution.capability === "agent.tools");
        return new Map(tools.map((tool) => [tool.id, tool.declaration as {readonly effect?: unknown; readonly defaultForAll?: unknown}]));
    };

    it("feedback_draft 与 report_issue 都声明为 read：写的是用户待审的草稿与本机的记录，不是项目或系统", () => {
        const tools = declared();
        expect([...tools.keys()].sort()).toEqual(["nbook.feedback.feedback_draft", "nbook.feedback.report_issue"]);
        expect(tools.get("nbook.feedback.feedback_draft")?.effect).toBe("read");
        expect(tools.get("nbook.feedback.report_issue")?.effect).toBe("read");
        // 两者的差别也在声明里：report_issue 装到所有 Profile，feedback_draft 要 Profile 自己列出。
        expect(tools.get("nbook.feedback.report_issue")?.defaultForAll).toBe(true);
        expect(tools.get("nbook.feedback.feedback_draft")?.defaultForAll).toBeUndefined();
    });
});
