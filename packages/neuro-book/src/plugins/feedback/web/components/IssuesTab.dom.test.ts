/**
 * “Agent 遇到的问题”页（`IssuesTab.vue`，同名 .md；docs/specs/feedback/issue-reports.md 输出 7、8、9、10、15）：经 `FeedbackWindow` 的
 * `issues` 数据挂上，数据是真实的 `IssuesStore` 接内存版服务端（`lab/memory-issues.ts`，语义对着 `backend/issues.ts` 写）。所以每个动作
 * 走的都是产品的路径：按钮调仓库、仓库调服务端、服务端的变化再经事件回到页面；同一份服务端接第二个仓库，就是“设置窗口那边回答了”。
 *
 * 淡变、行进出的过渡与布局是几何与动画，happy-dom 不排版，只看换完之后的内容，由 Lab 与截图看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {IssuesStore} from "../issues";
import {createMemoryIssues} from "../lab/memory-issues";
import {MemoryMessagesApi} from "../lab/memory-api";
import {SAMPLE_NOW, planFor, sampleEnvironment, sampleSessionTitle} from "../lab/window-samples";
import {FeedbackSession} from "../session";
import {feedbackCatalogs} from "../text";
import FeedbackWindow from "./FeedbackWindow.vue";

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    for (const dispose of cleanup.splice(0)) await dispose();
    document.body.innerHTML = "";
});

const ENVIRONMENT = sampleEnvironment("zh-CN");

/** 用 Lab 的场景计划开窗口，停在“Agent 遇到的问题”页；`api` 是窗口连着的服务端。 */
async function render(scene: string, startup: "loading" | "failed" | null = null) {
    const plan = planFor(scene, "zh-CN");
    const api = createMemoryIssues(plan.issues);
    // “读取中”：第一份列表的读暂停到 `release`；“读不到”：读都失败。
    const release = startup === "loading" ? api.holdReads() : () => undefined;
    if (startup === "failed") api.failCalls(true);
    const messages = new MemoryMessagesApi({seed: plan.seed, now: () => SAMPLE_NOW});
    const session = new FeedbackSession({api: messages, environment: () => ({...ENVIRONMENT}), schedule: () => () => undefined});
    await session.start();
    await plan.open(session, messages);
    const store = new IssuesStore({api});
    const started = store.start();
    if (startup !== "loading") await started;
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
    const wrapper = mount(FeedbackWindow, {
        global: {provide: provideText(port)},
        props: {session, issues: store, environment: () => ({...ENVIRONMENT}), sessionTitle: sampleSessionTitle("zh-CN"), open: true},
        attachTo: document.body,
    });
    cleanup.push(async () => {
        wrapper.unmount();
        store.stop();
        await session.stop();
    });
    await flushPromises();
    return {wrapper, api, store, session, release, started};
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string): string => $(selector)?.textContent?.trim() ?? "";

async function click(selector: string): Promise<void> {
    const target = $(selector);
    expect(target, `没有 ${selector}`).not.toBeNull();
    target!.click();
    await flushPromises();
    // 动作经远端调用与定时器结算，一轮微任务不够：再让出一个宏任务，下一次点击才落在结算后的界面上。
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await flushPromises();
}

const rowIds = (): Array<string | null> => all("[data-feedback-issue]").map((row) => row.getAttribute("data-feedback-issue"));
const settingState = (): string | null => $("[data-feedback-issue-setting]")?.getAttribute("data-feedback-issue-setting") ?? null;

/** 对话框里的按钮（确认框挂在浮层里）。 */
const dialogButton = (label: string): HTMLElement | undefined => all("[role='alertdialog'] button").find((button) => button.textContent?.trim() === label);

describe("IssuesTab 列表", () => {
    it("没有报告：写“还没有问题报告”，没有“全部清空”，页签计数是 0", async () => {
        await render("issues-empty");
        expect($("[data-feedback-issues-tab]")).not.toBeNull();
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("还没有问题报告");
        expect($("[data-feedback-issue-clear]")).toBeNull();
        expect(rowIds()).toEqual([]);
        expect(textOf("[data-feedback-tab='issues']")).toBe("Agent 遇到的问题0");
    });

    it("每份一行：等宽的工具、状态、简述、一行环境、记下的时刻；新的在上，页签计数跟着", async () => {
        const {api} = await render("issues-list");
        // 服务端交回从新到旧；页面按它的顺序画。
        expect(rowIds()).toEqual([...api.stored].reverse().map((report) => report.reportId));
        expect(textOf("[data-feedback-tab='issues']")).toContain("5");

        const row = $("[data-feedback-issue='i-2']")!;
        expect(row.querySelector("code")!.textContent).toBe("nbook.canon.edit");
        expect(row.getAttribute("data-status")).toBe(api.stored.find((report) => report.reportId === "i-2")!.status);
        // 简述里的占位画成等宽小块。
        expect([...row.querySelectorAll("code")].map((code) => code.textContent)).toContain("<path>");
        expect(row.textContent).toContain("刚读完");
        expect(row.textContent).toContain("0.19.2");
        // format: 2 结构化字段（分类、错误码、预期行为、复现步骤、近期失败工具）所见即所发；v1 老记录不渲染空结构区。
        expect(row.querySelector("[data-feedback-issue-category]")?.textContent).toBe("设定");
        expect(row.querySelector("[data-feedback-issue-error-code]")?.textContent).toBe("stale-revision");
        expect(row.querySelector("[data-feedback-issue-expected]")?.textContent).toContain("紧接读取后的编辑应直接生效");
        expect(row.querySelector("[data-feedback-issue-steps]")?.textContent).toContain("使用刚返回的修订号提交修改");
        expect(row.querySelector("[data-feedback-issue-recent-errors]")?.textContent).toContain("canon.read");
        expect(row.querySelector("[data-feedback-issue-recent-errors]")?.textContent).toContain("write-failed");

        const legacyRow = $("[data-feedback-issue='i-1']")!;
        expect(legacyRow.querySelector("[data-feedback-issue-category]")).toBeNull();
        expect(legacyRow.querySelector("[data-feedback-issue-fields]")).toBeNull();

        // 四种状态各有各的字。
        const statuses = new Map(all("[data-feedback-issue]").map((item) => [item.getAttribute("data-status"), item.textContent ?? ""]));
        expect(statuses.get("pending")).toContain("待发送");
        expect(statuses.get("sent")).toContain("已发送");
        expect(statuses.get("rejected")).toContain("被拒");
        expect(statuses.get("never")).toContain("不发送");
    });

    it("脱敏失败的一份不写简述，写“脱敏失败，未保存原文”", async () => {
        await render("issues-list");
        const row = $("[data-feedback-issue='i-5']")!;
        expect(row.querySelector("[data-feedback-issue-redact-failed]")!.textContent).toBe("脱敏失败，未保存原文");
        expect($("[data-feedback-issue='i-1'] [data-feedback-issue-redact-failed]")).toBeNull();
    });

    it("服务端记下新的一份：出现在最上面，页签计数加一", async () => {
        const {api, store} = await render("issues-list");
        const before = rowIds().length;
        api.record({...api.stored[0]!, reportId: "i-new", status: "pending", tool: "grep", issue: "新记下的一件事"});
        await flushPromises();
        expect(rowIds()).toHaveLength(before + 1);
        expect(rowIds()[0]).toBe("i-new");
        expect(store.reports.value[0]!.reportId).toBe("i-new");
        expect(textOf("[data-feedback-tab='issues']")).toContain(String(before + 1));
    });
});

describe("IssuesTab 删除与清空", () => {
    it("“删除”一份就删，不确认；服务端也没有了", async () => {
        const {api} = await render("issues-list");
        await click("[data-feedback-issue='i-3'] [data-feedback-issue-delete]");
        expect($("[role='alertdialog']")).toBeNull();
        expect(rowIds()).not.toContain("i-3");
        expect(api.stored.map((report) => report.reportId)).not.toContain("i-3");
        expect(rowIds()).toHaveLength(4);
    });

    it("“全部清空”先问“清空全部 n 份问题报告？”：取消什么也不动，确认才清空并回到空状态", async () => {
        const {api} = await render("issues-list");
        await click("[data-feedback-issue-clear]");
        expect($("[role='alertdialog']")!.textContent).toContain("清空全部 5 份问题报告？");
        expect(api.stored).toHaveLength(5);

        dialogButton("取消")!.click();
        await flushPromises();
        expect($("[role='alertdialog']")).toBeNull();
        expect(api.stored).toHaveLength(5);
        expect(rowIds()).toHaveLength(5);

        await click("[data-feedback-issue-clear]");
        dialogButton("全部清空")!.click();
        await flushPromises();
        expect(api.stored).toEqual([]);
        expect(rowIds()).toEqual([]);
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("还没有问题报告");
    });

    it("确认框开着时又记下一份：标题的份数仍是弹出时的，确认清掉的是此刻全部", async () => {
        const {api} = await render("issues-list");
        await click("[data-feedback-issue-clear]");
        api.record({...api.stored[0]!, reportId: "i-late", status: "pending"});
        await flushPromises();
        expect($("[role='alertdialog']")!.textContent).toContain("清空全部 5 份问题报告？");
        dialogButton("全部清空")!.click();
        await flushPromises();
        expect(api.stored).toEqual([]);
    });
});

describe("IssuesTab 询问页与发送设置", () => {
    it("设置没回答而有待发的报告：画询问页，写“选了自动发送，下面这些和以后的都会发出”和两个按钮（顺序同设置页：自动发送、不发送），报告列在下面", async () => {
        await render("issues-inquiry");
        expect(settingState()).toBe("unasked");
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("选了自动发送，下面这些和以后的都会发出");
        expect(all("[data-feedback-issue-choice]").map((button) => `${button.getAttribute("data-feedback-issue-choice")}:${button.textContent?.trim()}`)).toEqual(["auto:自动发送", "never:不发送"]);
        expect(all("[data-feedback-issue-choice]").every((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
        expect(rowIds().length).toBeGreaterThan(0);
        expect($("[data-feedback-issue-block]")).toBeNull();
    });

    it("点“自动发送”：服务端写下 auto，询问页换成一行“已选择自动发送”，报告还在", async () => {
        const {api} = await render("issues-inquiry");
        const count = rowIds().length;
        await click("[data-feedback-issue-choice='auto']");
        expect(api.current.setting).toBe("auto");
        expect(settingState()).toBe("auto");
        expect($("[data-feedback-issue-choice]")).toBeNull();
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("已选择自动发送");
        expect(rowIds()).toHaveLength(count);
    });

    it("点“不发送”：待发的全部标“不发送”，页面换成一行“已选择不发送”", async () => {
        const {api} = await render("issues-inquiry");
        await click("[data-feedback-issue-choice='never']");
        expect(api.current.setting).toBe("never");
        expect(settingState()).toBe("never");
        expect(all("[data-feedback-issue]").every((row) => row.getAttribute("data-status") === "never")).toBe(true);
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("已选择不发送");
    });

    it("设置在别处（设置窗口、设置文件）回答了：这一页随之离开询问页", async () => {
        const {api} = await render("issues-inquiry");
        expect(settingState()).toBe("unasked");
        // 第二份仓库连着同一个服务端：等于设置窗口里的那一行。
        const other = new IssuesStore({api});
        await other.start();
        await other.answer("auto");
        other.stop();
        await flushPromises();
        expect(settingState()).toBe("auto");
        expect($("[data-feedback-issue-choice]")).toBeNull();
    });

    it("设置已经回答过：来了待发的报告也不画询问页", async () => {
        const {api} = await render("issues-list");
        expect(settingState()).toBe("auto");
        api.record({...api.stored[0]!, reportId: "i-more", status: "pending"});
        await flushPromises();
        expect(settingState()).toBe("auto");
        expect($("[data-feedback-issue-choice]")).toBeNull();
    });

    it("没有待发的报告时设置没回答也不画询问页，顶部不写设置", async () => {
        await render("issues-empty");
        expect($("[data-feedback-issue-choice]")).toBeNull();
        expect($("[data-feedback-issue-setting]")).toBeNull();
    });
});

describe("IssuesTab 前提不成立", () => {
    const REASONS: ReadonlyArray<readonly [string, string, string]> = [
        ["issues-blocked-dev", "dev", "此构建不发送"],
        ["issues-blocked-env", "env", "已关闭（环境变量）"],
        ["issues-blocked-basic-off", "basic-off", "基础统计已关"],
        ["issues-blocked-no-notice", "no-notice", "还没看过发送说明"],
    ];

    for (const [scene, blocked, reason] of REASONS) {
        it(`${blocked}：询问页的两个按钮停用，原因写在页上并被按钮引用`, async () => {
            const {api} = await render(scene);
            expect($("[data-feedback-issue-block]")!.getAttribute("data-feedback-issue-block")).toBe(blocked);
            expect(textOf("[data-feedback-issue-block]")).toBe(reason);
            const buttons = all("[data-feedback-issue-choice]") as HTMLButtonElement[];
            expect(buttons).toHaveLength(2);
            expect(buttons.every((button) => button.disabled)).toBe(true);
            const reasonId = $("[data-feedback-issue-block]")!.id;
            expect(reasonId).not.toBe("");
            expect(buttons.every((button) => button.getAttribute("aria-describedby") === reasonId)).toBe(true);
            // 停用的按钮点不动：服务端的设置不变。
            buttons[0]!.click();
            await flushPromises();
            expect(api.current.setting).toBeNull();
        });
    }

    it("前提中途成立了：按钮恢复，原因消失", async () => {
        const {api} = await render("issues-blocked-no-notice");
        api.setBlocked(null);
        await flushPromises();
        expect($("[data-feedback-issue-block]")).toBeNull();
        expect(all("[data-feedback-issue-choice]").every((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
    });

    it("设置已回答、前提不成立：顶部一行写设置与原因", async () => {
        const {api} = await render("issues-list");
        api.setBlocked("basic-off");
        await flushPromises();
        expect(settingState()).toBe("auto");
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("已选择自动发送");
        expect(textOf("[data-feedback-issue-block]")).toBe("基础统计已关");
    });
});

describe("IssuesTab 断线重连", () => {
    it("重连后重读读不到：页面留着旧的列表并标记断开；之后读得到了恢复", async () => {
        const {api, store} = await render("issues-list");
        const ids = rowIds();
        api.failCalls(true);
        api.reconnect();
        await flushPromises();
        expect(store.disconnected.value).toBe(true);
        expect(rowIds()).toEqual(ids);

        api.failCalls(false);
        api.reconnect();
        await flushPromises();
        expect(store.disconnected.value).toBe(false);
        expect(rowIds()).toEqual(ids);
    });
});

describe("IssuesTab 读取状态与动作失败（审查 10、11）", () => {
    const loadState = (): string | null => $("[data-feedback-load-state]")?.getAttribute("data-feedback-load-state") ?? null;
    /** 页脚状态行（外框的 status 槽）。 */
    const footer = (): string => $("[data-dialog-status]")?.textContent?.trim() ?? "";

    it("第一份列表还在读：写“正在读取问题报告”，不写“还没有问题报告”；读到了换成列表", async () => {
        const {release, started} = await render("issues-list", "loading");
        expect(loadState()).toBe("loading");
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("正在读取问题报告");
        expect($("[data-feedback-issues-tab]")!.textContent).not.toContain("还没有问题报告");
        release();
        await started;
        await flushPromises();
        expect(loadState()).toBeNull();
        expect(rowIds()).toHaveLength(5);
    });

    it("第一次读不到：写“没能读取问题报告”和“重试”，不写“还没有问题报告”；仍读不到留在失败态，读得到了换成列表", async () => {
        const {api} = await render("issues-list", "failed");
        expect(loadState()).toBe("failed");
        expect($("[data-feedback-issues-tab]")!.textContent).toContain("没能读取问题报告");
        expect($("[data-feedback-issues-tab]")!.textContent).not.toContain("还没有问题报告");

        await click("[data-feedback-retry]");
        expect(loadState()).toBe("failed");

        api.failCalls(false);
        await click("[data-feedback-retry]");
        expect(loadState()).toBeNull();
        expect(rowIds()).toHaveLength(5);
    });

    it("删除、全部清空、回答发送设置没做成：页脚各写一句带下一步的话，列表原样；换页签回来不带着旧的提示", async () => {
        const {api, store} = await render("issues-list");
        const before = rowIds();
        api.failCalls(true);
        await click("[data-feedback-issue='i-3'] [data-feedback-issue-delete]");
        expect(footer()).toContain("没能删除这份报告，稍后再试");
        expect(rowIds()).toEqual(before);

        await click("[data-feedback-issue-clear]");
        dialogButton("全部清空")!.click();
        await flushPromises();
        expect(footer()).toContain("没能清空问题报告，稍后再试");
        expect(rowIds()).toEqual(before);

        await click("[data-feedback-tab='drafts']");
        expect(footer()).toBe("");
        await click("[data-feedback-tab='issues']");
        expect(footer()).toBe("");
        expect(store.failure.value).toBeNull();

        api.failCalls(false);
        await click("[data-feedback-issue='i-3'] [data-feedback-issue-delete]");
        expect(footer()).toBe("");
        expect(rowIds()).not.toContain("i-3");
    });

    it("询问页回答没做成：页脚写“没能保存发送设置，稍后再试”，仍是询问页", async () => {
        const {api} = await render("issues-inquiry");
        api.failCalls(true);
        await click("[data-feedback-issue-choice='auto']");
        expect(footer()).toContain("没能保存发送设置，稍后再试");
        expect(settingState()).toBe("unasked");
    });
});
