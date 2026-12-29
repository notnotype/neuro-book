/**
 * 窗口里问题报告的共用数据（`web/issues.ts` 的 `IssuesStore`；docs/specs/feedback/issue-reports.md 输出 7 到 10）：服务端是真实的内核实例，
 * 报告由真实的 `report_issue` 调用记下，窗口经真实的远程合同读与订阅。要看的是三件事：事件到达时列表与发送设置跟着变、删除与清空与回答都
 * 以服务端的结果为准（不做乐观更新）、两份仓库连着同一个服务端时回答一处另一处随之更新。读与事件交错的时序（读的过程中到达的事件不被旧读结果
 * 盖掉）用一份把 `list` 卡住的包装来排，它包的仍是真实接口。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {IssueList} from "../shared/issues";
import {startTestFeedbackIngest} from "../testing/ingest";
import type {TestFeedbackIngest} from "../testing/ingest";
import {feedbackWorld} from "../testing/world";
import type {FeedbackWindow, FeedbackWorld} from "../testing/world";
import {IssuesStore, remoteIssuesApi} from "./issues";
import type {IssuesApi} from "./issues";

let root = "";
let clock: ManualClock;
let ingest: TestFeedbackIngest;
let world: FeedbackWorld;
const stores: IssuesStore[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "issues-store");
    clock = new ManualClock();
    clock.advance(new Date(2026, 11, 1, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestFeedbackIngest(join(root, "ingest"), clock);
    world = await feedbackWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: Math.random}});
});

afterEach(async () => {
    for (const store of stores.splice(0)) store.stop();
    await world.close();
    await ingest.shutdown();
    await rm(root, {recursive: true, force: true});
});

let sessions = 0;
function report(issue: string): Promise<unknown> {
    sessions += 1;
    return world.callReportTool(`session-${String(sessions)}`, "nbook.agent.main", {tool: "read", category: "tool", issue});
}

async function started(window: FeedbackWindow, wrap: (api: IssuesApi) => IssuesApi = (api) => api): Promise<IssuesStore> {
    const store = new IssuesStore({api: wrap(remoteIssuesApi(window.issues))});
    stores.push(store);
    await store.start();
    return store;
}

const issuesOf = (store: IssuesStore): string[] => store.reports.value.map((item) => item.issue);

describe("读与订阅", () => {
    it("开始时读到列表与发送设置：没有报告时 loaded 为真、列表空、设置没问过", async () => {
        const store = await started(await world.window("w"));
        expect(store.loaded.value).toBe(true);
        expect(store.reports.value).toEqual([]);
        expect(store.status.value?.setting).toBeNull();
        expect(store.disconnected.value).toBe(false);
    });

    it("之后记下的报告随事件进来，从新到旧；待发的算进 pending", async () => {
        const store = await started(await world.window("w"));
        await report("第一件事");
        await waitUntil("the first report arrives", () => store.reports.value.length === 1);
        await report("第二件事");
        await waitUntil("the second report arrives", () => store.reports.value.length === 2);
        expect(issuesOf(store)).toEqual(["第二件事", "第一件事"]);
        expect(store.pending.value).toHaveLength(2);
    });

    it("设置在别处（设置文件）改了：只带来列表事件之外的状态变化也读到", async () => {
        const store = await started(await world.window("w"));
        await report("第一件事");
        await waitUntil("the report arrives", () => store.reports.value.length === 1);
        await world.setIssueSetting("never");
        await waitUntil("the setting follows", () => store.status.value?.setting === "never");
        // 改成不发送时待发的全部标“不发送”。
        await waitUntil("the pending report is marked", () => store.reports.value[0]?.status === "never");
        expect(store.pending.value).toEqual([]);
    });

    it("读的过程中到达的事件不被旧的读结果盖掉", async () => {
        const window = await world.window("w");
        let hold: (() => void) | null = null;
        const store = new IssuesStore({
            api: (() => {
                const real = remoteIssuesApi(window.issues);
                let first = true;
                return {
                    ...real,
                    // 第一次读到的是旧列表，却晚到：期间记下一份新的。
                    list: async (): Promise<IssueList> => {
                        const old = await real.list();
                        if (first) {
                            first = false;
                            await new Promise<void>((resolve) => void (hold = resolve));
                        }
                        return old;
                    },
                };
            })(),
        });
        stores.push(store);
        const starting = store.start();
        await waitUntil("the read is held", () => hold !== null);
        await report("读的时候记下的");
        await waitUntil("the event is merged", () => store.reports.value.length === 1);
        hold!();
        await starting;
        await waitUntil("the stale read does not win", () => issuesOf(store).join() === "读的时候记下的");
        expect(issuesOf(store)).toEqual(["读的时候记下的"]);
    });

    it("订阅不上时仍读到第一份数据，只是之后不再实时更新", async () => {
        const window = await world.window("w");
        await report("先记下一份");
        const store = await started(window, (api) => ({...api, subscribe: () => Promise.reject(new Error("offline"))}));
        expect(issuesOf(store)).toEqual(["先记下一份"]);
        await report("订阅不上之后记下的");
        // test-lint-allow fixed-wait: 否定断言，没有可等的可观察状态（事件根本不会来）；前面已有正向证据
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(issuesOf(store)).toEqual(["先记下一份"]);
        await store.refresh();
        expect(issuesOf(store)).toEqual(["订阅不上之后记下的", "先记下一份"]);
    });
});

describe("动作", () => {
    it("删除一份：列表以服务端为准；删没有的交回 false", async () => {
        const store = await started(await world.window("w"));
        await report("第一件事");
        await report("第二件事");
        await waitUntil("both arrive", () => store.reports.value.length === 2);
        const target = store.reports.value.find((item) => item.issue === "第一件事")!;
        expect(await store.remove(target.reportId)).toBe(true);
        expect(issuesOf(store)).toEqual(["第二件事"]);
        expect(await store.remove(target.reportId)).toBe(false);
    });

    it("订阅不上时动作之后照样读回服务端的结果：删除、清空、回答都不靠事件", async () => {
        const store = await started(await world.window("w"), (api) => ({...api, subscribe: () => Promise.reject(new Error("offline"))}));
        await report("第一件事");
        await report("第二件事");
        await store.refresh();
        expect(store.reports.value).toHaveLength(2);

        expect(await store.remove(store.reports.value[0]!.reportId)).toBe(true);
        expect(store.reports.value).toHaveLength(1);
        expect(await store.answer("never")).toBe(true);
        expect(store.status.value?.setting).toBe("never");
        expect(store.reports.value[0]?.status).toBe("never");
        expect(await store.clear()).toBe(1);
        expect(store.reports.value).toEqual([]);
    });

    it("全部清空：交回删了几份", async () => {
        const store = await started(await world.window("w"));
        await report("第一件事");
        await report("第二件事");
        await waitUntil("both arrive", () => store.reports.value.length === 2);
        expect(await store.clear()).toBe(2);
        expect(store.reports.value).toEqual([]);
        expect(store.loaded.value).toBe(true);
    });

    it("回答：设置写下，另一个窗口的仓库随之更新；回答不发送时待发的标“不发送”", async () => {
        const first = await started(await world.window("first"));
        const second = await started(await world.window("second"));
        await report("第一件事");
        await waitUntil("both stores see the report", () => first.reports.value.length === 1 && second.reports.value.length === 1);

        expect(await first.answer("never")).toBe(true);
        expect(first.status.value?.setting).toBe("never");
        await waitUntil("the other window follows", () => second.status.value?.setting === "never" && second.reports.value[0]?.status === "never");
        expect(second.pending.value).toEqual([]);
    });

    it("动作失败（链路断了）：交回失败值，列表原样不动", async () => {
        const window = await world.window("w");
        const store = await started(window);
        await report("第一件事");
        await waitUntil("the report arrives", () => store.reports.value.length === 1);
        const id = store.reports.value[0]!.reportId;
        window.disconnect();
        expect(await store.remove(id)).toBe(false);
        expect(await store.clear()).toBe(0);
        expect(await store.answer("auto")).toBe(false);
        expect(issuesOf(store)).toEqual(["第一件事"]);
        expect(store.status.value?.setting).toBeNull();
    });
});

describe("停止", () => {
    it("停止之后的事件不再进来", async () => {
        const store = await started(await world.window("w"));
        store.stop();
        await report("停止之后记下的");
        // test-lint-allow fixed-wait: 否定断言，没有可等的可观察状态（事件根本不会来）；前面已有正向证据
        await new Promise((resolve) => setTimeout(resolve, 40));
        expect(store.reports.value).toEqual([]);
    });
});
