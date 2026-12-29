/**
 * 询问（docs/specs/feedback/issue-reports.md 输出 9、11、15、16）：服务端是真实的内核实例与真实的收件端，窗口经真实的远程合同订阅
 * `inquired`、`inquiryWithdrawn`；报告由真实的 `report_issue` 调用记下。`reportPresence` 在看完通知之后才回应，所以回应之后没收到就是
 * 没交出；时钟是手动的，14 天的间隔靠前进时钟。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {INQUIRY_INTERVAL_MS} from "./backend/inquiry";
import {ISSUE_FORMAT_VERSION} from "./shared/issues";
import {startTestFeedbackIngest} from "./testing/ingest";
import type {TestFeedbackIngest} from "./testing/ingest";
import {listening} from "./testing/listening";
import {DAY, surveyContent} from "./testing/samples";
import {feedbackWorld} from "./testing/world";
import type {FeedbackWorld, FeedbackWorldOptions} from "./testing/world";

const MINUTE = 60_000;

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
const worlds: FeedbackWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "inquiry");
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

let sessions = 0;
function report(world: FeedbackWorld, issue: string): Promise<unknown> {
    sessions += 1;
    return world.callReportTool(`session-${String(sessions)}`, "nbook.agent.main", {tool: "read", category: "tool", issue});
}

/** 让出事件循环，给“本不该发生的交出”一个发生的机会。 */
// test-lint-allow fixed-wait: 否定断言，没有可等的可观察状态；每处调用前都先有一次“该发生”的正向证据
const quiet = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

describe("什么时候问（输出 9）", () => {
    it("前提成立、没问过、有待发的、有合格窗口：交出一条询问，带待发的份数，并记下询问的时刻", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        expect(target.inquiries).toEqual([]);

        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        expect(target.inquiries).toEqual([{count: 1}]);
        expect((await world.issues())?.lastInquiryAt).toBe(clock.now());
    });

    it("没有合格窗口时不问、不记询问的时刻；窗口之后合格了再问，份数是那时待发的", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await report(world, "第一件事");
        await report(world, "第二件事");
        await quiet();
        expect(target.inquiries).toEqual([]);
        expect((await world.issues())?.lastInquiryAt).toBeNull();

        await target.present();
        expect(target.inquiries).toEqual([{count: 2}]);
        expect((await world.issues())?.lastInquiryAt).toBe(clock.now());
    });

    it("没有待发的报告不问", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await quiet();
        expect(target.inquiries).toEqual([]);
        expect((await world.issues())?.lastInquiryAt ?? null).toBeNull();
    });

    it("发送设置已经有回答（自动发送或不发送）：不问", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await world.setIssueSetting("never");
        await report(world, "第一件事");
        await quiet();
        expect(target.inquiries).toEqual([]);

        await world.setIssueSetting("auto");
        await report(world, "第二件事");
        await quiet();
        expect(target.inquiries).toEqual([]);
    });

    it("一次只问一个窗口：别的合格窗口不收；询问显示着时新的待发报告也不再问", async () => {
        const world = await open();
        const first = await listening(world, "first");
        const second = await listening(world, "second");
        await first.present();
        await second.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => first.inquiries.length + second.inquiries.length === 1);

        await report(world, "第二件事");
        await first.present();
        await second.present();
        await quiet();
        expect(first.inquiries.length + second.inquiries.length).toBe(1);
    });
});

describe("再问（输出 11）：上一次询问满 14 天、之后有新的待发报告", () => {
    /** 问一次、窗口把它关掉（没有回答）。 */
    async function askAndClose(world: FeedbackWorld, target: Awaited<ReturnType<typeof listening>>): Promise<void> {
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        await target.settle("inquiry");
    }

    it("关掉不算回答；不满 14 天时来了新的待发报告也不再问", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await askAndClose(world, target);

        clock.advance(INQUIRY_INTERVAL_MS - MINUTE);
        await report(world, "第二件事");
        await target.present();
        await quiet();
        expect(target.inquiries).toHaveLength(1);
    });

    it("满 14 天但之后没有新的待发报告：不问", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await askAndClose(world, target);

        clock.advance(INQUIRY_INTERVAL_MS + MINUTE);
        await target.present();
        await quiet();
        expect(target.inquiries).toHaveLength(1);
    });

    it("满 14 天并且之后有了新的待发报告：再问一次，份数是此刻待发的", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await askAndClose(world, target);

        // 报告留 7 天（输出 8）：满 14 天时第一份早已过期，待发的只有新的这份。过了这么久窗口也要重新有输入才合格。
        clock.advance(INQUIRY_INTERVAL_MS);
        await report(world, "第二件事");
        await target.present();
        await waitUntil("the second inquiry arrives", () => target.inquiries.length === 2);
        expect(target.inquiries[1]).toEqual({count: 1});
        expect((await world.issues())?.lastInquiryAt).toBe(clock.now());
    });
});

describe("回答与撤回（输出 9、10）", () => {
    it("在询问里回答：窗口收到撤回，设置写下，同意时的版本一并记下；别的窗口也收到撤回", async () => {
        const world = await open();
        const first = await listening(world, "first");
        const second = await listening(world, "second");
        await first.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => first.inquiries.length === 1);

        const answered = await second.window.issues.answerIssueSetting({value: "never"});
        expect(answered.ok && answered.value).toEqual({written: true});
        expect(first.withdrawn.count).toBe(1);
        const status = await first.window.issues.status({});
        expect(status.ok && status.value.setting).toBe("never");
    });

    it("回答自动发送：同意时的版本记下", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        await target.window.issues.answerIssueSetting({value: "auto"});
        expect((await world.issues())?.consentFormat).toBe(ISSUE_FORMAT_VERSION);
    });

    it("在设置页改发送设置也算回答：已交出的询问被撤回", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);

        await world.setIssueSetting("never");
        await waitUntil("the inquiry is withdrawn", () => target.withdrawn.count === 1);
        // 槽空出来了，但设置已有回答：不会再问。
        await report(world, "第二件事");
        await quiet();
        expect(target.inquiries).toHaveLength(1);
    });

    it("撤回之后窗口回告关掉询问：不影响槽上之后显示的别的通知", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        await world.setIssueSetting("never");
        await waitUntil("the inquiry is withdrawn", () => target.withdrawn.count === 1);
        await target.settle("inquiry");
        await target.present();
        await quiet();
        expect(target.inquiries).toHaveLength(1);
    });
});

describe("输出 16：报告格式升级之后回到没问过", () => {
    it("设置清回没问过时询问的时刻一并清掉：待发的报告马上按输出 9 再问，不等 14 天", async () => {
        let world = await open();
        const target = await listening(world, "w");
        await target.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => target.inquiries.length === 1);
        await target.window.issues.answerIssueSetting({value: "auto"});
        await world.writeIssues((state) => ({...state, consentFormat: ISSUE_FORMAT_VERSION - 1}));

        worlds.splice(worlds.indexOf(world), 1);
        await world.close();
        world = await open();
        const next = await listening(world, "next");
        await next.present();
        await waitUntil("the inquiry arrives again", () => next.inquiries.length === 1);
        expect(next.inquiries).toEqual([{count: 1}]);
    });
});

describe("先后（输出 15）：询问、草稿提醒、邀请", () => {
    it("三条同时等着：先询问，询问被移除后交提醒，再被移除后交邀请", async () => {
        await ingest.publish(surveyContent(clock.now() + 60 * DAY));
        const world = await open();
        clock.advance(10 * MINUTE);
        await waitUntil("the survey list is fetched", async () => (await world.state())?.list?.surveys.length === 1);
        const target = await listening(world, "w");
        await report(world, "第一件事");
        const draft = await world.callDraftTool("s1", {title: "标题", body: "正文"});
        expect(draft.text).toContain("已交给用户审阅");
        // 窗口还没报告：三条都在等。先让前面各次判定跑完：判定中途窗口才合格的话，询问已经看过、邀请后看到，先后不对只是时机问题。
        await quiet();
        await target.present();
        expect([target.inquiries.length, target.reminders.length, target.invites.length]).toEqual([1, 0, 0]);

        await target.settle("inquiry");
        expect([target.inquiries.length, target.reminders.length, target.invites.length]).toEqual([1, 1, 0]);
        await target.settle("reminder");
        expect([target.inquiries.length, target.reminders.length, target.invites.length]).toEqual([1, 1, 1]);
    });

    it("提醒显示着时询问等着；提醒被移除后询问交出", async () => {
        const world = await open();
        const target = await listening(world, "w");
        await target.present();
        await world.callDraftTool("s1", {title: "标题", body: "正文"});
        await waitUntil("the reminder arrives", () => target.reminders.length === 1);
        await report(world, "第一件事");
        await quiet();
        expect(target.inquiries).toEqual([]);

        await target.settle("reminder");
        expect(target.inquiries).toEqual([{count: 1}]);
    });

    it("询问交出之后窗口断开：占着的询问槽随之清掉，这一次算漏掉，不补发给别的窗口", async () => {
        const world = await open();
        const gone = await listening(world, "gone");
        await gone.present();
        await report(world, "第一件事");
        await waitUntil("the inquiry arrives", () => gone.inquiries.length === 1);
        gone.window.disconnect();

        const next = await listening(world, "next");
        await next.present();
        // 询问的时刻已记下、14 天内不再问：这条询问算漏掉（输出 11），不补发。
        await quiet();
        expect(next.inquiries).toEqual([]);
    });
});
