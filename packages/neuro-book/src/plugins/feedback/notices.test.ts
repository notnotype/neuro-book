/**
 * 常驻通知的先后（docs/specs/feedback/issue-reports.md 输出 15、feedback.messages 输出 8）：服务端是真实的内核实例与真实的收件端
 * （同 `plugin.test.ts`），窗口经真实的远程合同订阅 `invited`、`reminded`。草稿提醒由真实的 `feedback_draft` 调用触发。
 * `reportPresence` 在看完通知之后才回应，所以回应之后没收到就是没交出。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {Invite, Reminder} from "./shared/contracts";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {DAY, surveyContent} from "./testing/samples";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWindow, FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

const MINUTE = 60_000;

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "notices");
    clock = new ManualClock();
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

async function open(options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    const world = await feedbackWorld(join(root, "app"), clock, {...options, params: {release: true, origin: ingest.origin, random: () => 0.5, ...options.params}});
    worlds.push(world);
    return world;
}

interface Listening {
    readonly window: FeedbackWindow;
    readonly invites: Invite[];
    readonly reminders: Reminder[];
}

/** 起一个窗口并订阅两种通知。 */
async function listening(world: FeedbackWorld, id: string): Promise<Listening> {
    const window = await world.window(id);
    const invites: Invite[] = [];
    const reminders: Reminder[] = [];
    const invited = await window.remote.events.invited.subscribe({}, (invite) => void invites.push(invite));
    const reminded = await window.remote.events.reminded.subscribe({}, (reminder) => void reminders.push(reminder));
    if (!invited.ok || !reminded.ok) throw new Error("the notices were not subscribed");
    return {window, invites, reminders};
}

async function report(window: FeedbackWindow): Promise<void> {
    const result = await window.remote.reportPresence({foreground: true, input: true});
    if (!result.ok) throw new Error(`reportPresence failed: ${JSON.stringify(result)}`);
}

async function settle(window: FeedbackWindow, kind: "invite" | "reminder"): Promise<void> {
    const result = await window.remote.noticeSettled({kind});
    if (!result.ok) throw new Error(`noticeSettled failed: ${JSON.stringify(result)}`);
}

/** Agent 写一份草稿，交回编号。 */
async function agentDraft(world: FeedbackWorld, title = "标题", draft?: string): Promise<string> {
    const result = await world.callDraftTool("s1", {title, body: "正文", ...(draft === undefined ? {} : {draft})});
    const id = /草稿 (\S+) 已交给用户审阅/.exec(result.text)?.[1];
    if (id === undefined) throw new Error(`the draft was not written: ${result.text}`);
    return id;
}

describe("草稿提醒（messages.md 输出 8）", () => {
    it("只交给合格的窗口；没有合格窗口时不发，草稿照样在；窗口之后合格了再交", async () => {
        const world = await open();
        const quiet = await listening(world, "quiet");
        const id = await agentDraft(world);
        expect(quiet.reminders).toEqual([]);
        expect((await world.drafts())?.drafts.map((draft) => draft.id)).toEqual([id]);

        await report(quiet.window);
        expect(quiet.reminders).toEqual([{draft: id}]);
    });

    it("同一时刻只留最新的一条：窗口里已显示着的，新的发给同一个窗口；别的合格窗口不收", async () => {
        const world = await open();
        const first = await listening(world, "first");
        const second = await listening(world, "second");
        await report(first.window);
        const a = await agentDraft(world, "甲");
        await waitUntil("the first reminder arrives", () => first.reminders.length === 1);
        await report(second.window);
        expect(second.reminders).toEqual([]);

        const b = await agentDraft(world, "乙");
        await waitUntil("the newer reminder arrives", () => first.reminders.length === 2);
        expect(first.reminders).toEqual([{draft: a}, {draft: b}]);
        expect(second.reminders).toEqual([]);
    });

    it("等着时新的替换旧的：窗口合格时只收到最新一份", async () => {
        const world = await open();
        const target = await listening(world, "target");
        await agentDraft(world, "甲");
        const latest = await agentDraft(world, "乙");
        await report(target.window);
        expect(target.reminders).toEqual([{draft: latest}]);
    });

    it("草稿在等待期间归了用户：不提醒", async () => {
        const world = await open();
        const target = await listening(world, "target");
        await agentDraft(world);
        await world.writeDrafts((state) => ({drafts: state.drafts.map((draft) => ({...draft, owner: "user" as const}))}));
        await report(target.window);
        expect(target.reminders).toEqual([]);
    });

    it("告知是这次运行里才写下的：先不发", async () => {
        const world = await open({notice: false});
        await world.telemetry.writeNotice({where: "wizard", at: clock.now(), manifests: {anonymous: 1, usage: 1}});
        const target = await listening(world, "target");
        await report(target.window);
        await agentDraft(world);
        expect(target.reminders).toEqual([]);
    });
});

describe("先后（输出 15）", () => {
    it("提醒显示着时邀请等着；提醒被移除后邀请交出", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        clock.advance(10 * MINUTE);
        await waitUntil("the survey list is fetched", async () => (await world.state())?.list?.surveys.length === 1);
        const target = await listening(world, "target");
        await agentDraft(world);
        await report(target.window);
        expect(target.reminders.length).toBe(1);
        expect(target.invites).toEqual([]);

        await settle(target.window, "reminder");
        expect(target.invites.length).toBe(1);
    });

    it("提醒与邀请同时等着时先交提醒", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        clock.advance(10 * MINUTE);
        await waitUntil("the survey list is fetched", async () => (await world.state())?.list?.surveys.length === 1);
        const target = await listening(world, "target");
        // 窗口还没报告，两条都在等；报告之后提醒先到，邀请等它被移除。
        await agentDraft(world);
        await report(target.window);
        expect([target.reminders.length, target.invites.length]).toEqual([1, 0]);
    });

    it("邀请显示着时提醒等着；邀请被移除后提醒交出", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        clock.advance(10 * MINUTE);
        await waitUntil("the survey list is fetched", async () => (await world.state())?.list?.surveys.length === 1);
        const target = await listening(world, "target");
        await report(target.window);
        expect(target.invites.length).toBe(1);
        const id = await agentDraft(world);
        expect(target.reminders).toEqual([]);

        await settle(target.window, "invite");
        expect(target.reminders).toEqual([{draft: id}]);
    });

    it("回告的不是槽上显示的那一类：不清槽，邀请仍等着", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        clock.advance(10 * MINUTE);
        await waitUntil("the survey list is fetched", async () => (await world.state())?.list?.surveys.length === 1);
        const target = await listening(world, "target");
        await agentDraft(world);
        await report(target.window);
        expect(target.reminders.length).toBe(1);
        await settle(target.window, "invite");
        expect(target.invites).toEqual([]);
    });

    it("窗口断开：占着的槽随之清掉，等着的通知交给别的窗口", async () => {
        const world = await open();
        const gone = await listening(world, "gone");
        await report(gone.window);
        const id = await agentDraft(world);
        await waitUntil("the reminder arrives", () => gone.reminders.length === 1);
        gone.window.disconnect();

        const next = await listening(world, "next");
        await agentDraft(world, "乙", id);
        await report(next.window);
        await waitUntil("the reminder reaches the next window", () => next.reminders.length === 1);
    });

    it("窗口在“读草稿看是否仍值得提醒”的等待期间断开：提醒不丢，交给之后合格的窗口", async () => {
        const world = await open();
        const gone = await listening(world, "gone");
        await report(gone.window);
        // 挂住插件对草稿记录的下一次读：提醒已选定目标窗口、正等着读草稿，窗口就在这时断开。
        const held = world.holdNext("drafts", "read");
        const id = await agentDraft(world);
        await held.arrived;
        gone.window.disconnect();
        // 断线经内存链路在微任务里送到服务端；让出一次事件循环，等槽被释放之后再放行。
        await new Promise<void>((resolve) => setImmediate(resolve));
        held.release();

        const next = await listening(world, "next");
        await report(next.window);
        await waitUntil("the reminder reaches the next window", () => next.reminders.length === 1);
        expect(next.reminders).toEqual([{draft: id}]);
        expect(gone.reminders).toEqual([]);
    });
});
