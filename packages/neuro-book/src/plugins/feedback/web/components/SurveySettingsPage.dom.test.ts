/**
 * SurveySettingsPage（同名 .md；docs/specs/feedback/surveys.md 输出 2、3、6、11、12、13）：配置服务是设置场景的局部宿主（产品里同一个
 * 配置实例，用户层在内存里），页面写的是真的设置。“有问卷时邀请我”写用户层、写失败交给窗口；每份问卷一行，行尾按状态写；“参加”
 * “取消发送”与打开反馈窗口交给宿主；取不到问卷的原因与没有问卷写在“当前问卷”一行。什么时候重读在宿主（`web/settings-page.ts`）。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h} from "vue";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {feedbackSettings} from "../../shared/contracts";
import type {FeedbackEntry, FeedbackView} from "../../shared/contracts";
import {IssuesStore} from "../issues";
import {createMemoryIssues} from "../lab/memory-issues";
import type {MemoryIssuesSeed} from "../lab/memory-issues";
import {SAMPLE_SURVEY} from "../lab/samples";
import {feedbackCatalogs} from "../text";
import SurveySettingsPage from "./SurveySettingsPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const {invites} = feedbackSettings.settings;

const OPEN: FeedbackEntry = {surveyId: "s-open", title: "写作习惯调查", survey: {...SAMPLE_SURVEY, id: "s-open"}, state: "open", cancellable: false};
const PENDING: FeedbackEntry = {surveyId: "s-pending", title: "编辑器体验", survey: {...SAMPLE_SURVEY, id: "s-pending"}, state: "pending", cancellable: true};
const SENDING: FeedbackEntry = {surveyId: "s-sending", title: "多设备同步", survey: null, state: "pending", cancellable: false};
const DONE: FeedbackEntry = {surveyId: "s-done", title: "Agent 对话", survey: {...SAMPLE_SURVEY, id: "s-done"}, state: "done", cancellable: false};
const UNCONFIRMED: FeedbackEntry = {surveyId: "s-unconfirmed", title: "第一次打开", survey: null, state: "unconfirmed", cancellable: false};
const VIEW: FeedbackView = {network: "ok", stale: false, entries: [OPEN, PENDING, SENDING, DONE, UNCONFIRMED]};

async function render(options: {readonly view?: FeedbackView | null; readonly cancelling?: string[]; readonly writable?: boolean; readonly values?: Record<string, unknown>; readonly failWrites?: boolean} = {}) {
    const host = createSettingsHost({settings: [{plugin: "nbook.feedback", definition: invites}], sections: [], user: {values: options.values ?? {}}, notify: () => undefined, report: () => undefined});
    cleanup.push(() => host.dispose());
    if (options.failWrites === true) host.user.failWrites("write-failed");
    const settings = host.service("nbook.feedback");
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
    const failures: string[] = [];
    const joined: string[] = [];
    const cancelled: string[] = [];
    const wrapper = mount(SurveySettingsPage, {
        global: {provide: provideText(port)},
        props: {
            settings,
            writable: options.writable ?? true,
            reportWriteFailure: (subject: string) => void failures.push(subject),
            view: options.view === undefined ? VIEW : options.view,
            cancelling: options.cancelling ?? [],
            onJoin: (surveyId: string) => void joined.push(surveyId),
            onCancel: (surveyId: string) => void cancelled.push(surveyId),
        },
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, settings, failures, joined, cancelled};
}

const row = (surveyId: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-feedback-survey='${surveyId}']`);
const rowButtons = (surveyId: string): string[] => [...row(surveyId)!.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
const notices = (): Array<[string | null, string]> => [...document.querySelectorAll("[data-feedback-notice]")].map((element) => [element.getAttribute("data-feedback-notice"), element.textContent?.trim() ?? ""]);
const toggle = (): HTMLElement => document.querySelector<HTMLElement>("[data-feedback-invites]")!;

describe("SurveySettingsPage", () => {
    it("每份问卷一行：标题、题数与截止日；行尾按状态写“参加”或徽标，待发送且还能取消的跟着“取消发送”", async () => {
        await render();
        expect([...document.querySelectorAll("[data-feedback-survey]")].map((element) => `${element.getAttribute("data-feedback-survey")}:${element.getAttribute("data-state")}`))
            .toEqual(["s-open:open", "s-pending:pending", "s-sending:pending", "s-done:done", "s-unconfirmed:unconfirmed"]);
        const closes = new Date(SAMPLE_SURVEY.closesAt);
        expect(row("s-open")!.textContent).toContain(`4 道题，${String(closes.getMonth() + 1)} 月 ${String(closes.getDate())} 日截止`);
        expect(rowButtons("s-open")).toEqual(["参加"]);
        expect(row("s-pending")!.textContent).toContain("待发送");
        expect(rowButtons("s-pending")).toEqual(["取消发送"]);
        // 已经有请求发出过：不能取消；问卷已离开清单：没有说明。
        expect(row("s-sending")!.textContent).toContain("待发送");
        expect(rowButtons("s-sending")).toEqual([]);
        expect(row("s-sending")!.textContent).not.toContain("道题");
        expect(row("s-done")!.textContent).toContain("已提交");
        expect(rowButtons("s-done")).toEqual([]);
        expect(row("s-unconfirmed")!.textContent).toContain("没能确认");
        expect(rowButtons("s-unconfirmed")).toEqual([]);
    });

    it("“参加”“取消发送”交给宿主；取消在途时按钮是加载态；状态换了行尾跟着换", async () => {
        const {wrapper, joined, cancelled} = await render();
        row("s-open")!.querySelector("button")!.click();
        row("s-pending")!.querySelector<HTMLElement>("[data-feedback-cancel]")!.click();
        await flushPromises();
        expect(joined).toEqual(["s-open"]);
        expect(cancelled).toEqual(["s-pending"]);

        await wrapper.setProps({cancelling: ["s-pending"]});
        expect(row("s-pending")!.querySelector("[data-feedback-cancel]")!.getAttribute("aria-busy")).toBe("true");

        // 宿主读到取消之后的状态（回到可以作答）：那一行换成“参加”。
        await wrapper.setProps({cancelling: [], view: {...VIEW, entries: VIEW.entries.map((entry) => (entry.surveyId === "s-pending" ? {...entry, state: "open" as const, cancellable: false} : entry))}});
        await flushPromises();
        expect(row("s-pending")!.getAttribute("data-state")).toBe("open");
        expect(rowButtons("s-pending")).toEqual(["参加"]);
    });

    it("“记下的问题”写几份、几份没发，“看看”“写一封”交给宿主打开反馈窗口；这个窗口打不开时没有这两行", async () => {
        const {wrapper} = await render();
        const opener = (tab: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-feedback-open='${tab}']`);
        const recorded = (): string | undefined => document.querySelector("[data-feedback-recorded]")?.textContent?.trim();
        expect([opener("issues"), opener("write")]).toEqual([null, null]);
        await wrapper.setProps({canOpen: true, issueCounts: {total: 3, pending: 2}});
        expect(recorded()).toBe("3 份，2 份没发");
        opener("issues")!.click();
        opener("write")!.click();
        expect(wrapper.emitted("open")).toEqual([["issues"], ["write"]]);
        await wrapper.setProps({issueCounts: {total: 3, pending: 0}});
        expect(recorded()).toBe("3 份");
        await wrapper.setProps({issueCounts: {total: 0, pending: 0}});
        expect(recorded()).toBe("还没有");
    });

    it("“当前问卷”一行：联网的前提不满足时写原因（优先于暂时取不到），页面上只有一处；没有问卷时写空态", async () => {
        const {wrapper} = await render({view: {network: "dev", stale: false, entries: []}});
        expect(notices()).toEqual([["dev", "此构建不取问卷"]]);

        await wrapper.setProps({view: {network: "env", stale: true, entries: []}});
        await flushPromises();
        expect(notices()).toEqual([["env", "已关闭（环境变量）"]]);

        await wrapper.setProps({view: {...VIEW, stale: true}});
        await flushPromises();
        expect(notices()).toEqual([["stale", "暂时取不到新的问卷"]]);

        await wrapper.setProps({view: {network: "ok", stale: false, entries: []}});
        await flushPromises();
        expect(notices()).toEqual([["empty", "现在没有问卷"]]);
    });

    it("还没读到状态时列表空着，不写空态也不写提示", async () => {
        await render({view: null});
        expect(document.querySelectorAll("[data-feedback-survey]")).toHaveLength(0);
        expect(notices()).toEqual([]);
    });

    it("开关写用户层；写失败交给窗口、开关回到配置服务的值；不可写时停用", async () => {
        const {settings} = await render();
        expect(toggle().getAttribute("aria-checked")).toBe("true");
        toggle().click();
        await flushPromises();
        expect(settings.get(invites)).toBe(false);
        expect(toggle().getAttribute("aria-checked")).toBe("false");

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        const failed = await render({failWrites: true});
        toggle().click();
        await flushPromises();
        expect(failed.failures).toEqual(["有问卷时邀请我"]);
        expect(failed.settings.get(invites)).toBe(true);
        expect(toggle().getAttribute("aria-checked")).toBe("true");

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        await render({writable: false});
        expect(toggle().hasAttribute("disabled") || toggle().getAttribute("aria-disabled") === "true").toBe(true);
    });
});

describe("SurveySettingsPage 的发送设置行（输出 8、10）", () => {
    /** 宿主的接法（`web/settings-page.ts`）：页面读仓库的状态、回答交给仓库；仓库接内存版服务端，第二份仓库等于反馈窗口那边。 */
    async function renderRow(seed: MemoryIssuesSeed = {}) {
        const api = createMemoryIssues(seed);
        const store = new IssuesStore({api});
        await store.start();
        cleanup.push(() => store.stop());
        const host = createSettingsHost({settings: [{plugin: "nbook.feedback", definition: invites}], sections: [], user: {values: {}}, notify: () => undefined, report: () => undefined});
        cleanup.push(() => host.dispose());
        const settings = host.service("nbook.feedback");
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
        const Host = defineComponent({
            setup: () => () => h(SurveySettingsPage, {
                settings,
                writable: true,
                reportWriteFailure: () => undefined,
                view: {network: "ok", stale: false, entries: []},
                cancelling: [],
                issueStatus: store.status.value,
                onAnswerIssueSetting: (value: "auto" | "never") => void store.answer(value),
            }),
        });
        const wrapper = mount(Host, {global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        return {api, store};
    }

    const issueRow = (): HTMLElement => document.querySelector<HTMLElement>(`[data-settings-item="${feedbackSettings.settings.issueReports.key}"]`)!;
    const options = (): HTMLButtonElement[] => [...issueRow().querySelectorAll<HTMLButtonElement>("button[role='radio']")];
    const checked = (): string[] => options().filter((button) => button.getAttribute("aria-checked") === "true").map((button) => button.textContent?.trim() ?? "");

    it("标题写“Agent 碰到问题时”，两个选项“自动发给开发者”“不发”", async () => {
        await renderRow();
        expect(issueRow().textContent).toContain("Agent 碰到问题时");
        expect(options().map((button) => button.textContent?.trim())).toEqual(["自动发给开发者", "不发"]);
    });

    it("没回答过：两项都不选；选一项就写服务端，行随之选中；没有“恢复默认”、没有已修改的点", async () => {
        const {api} = await renderRow();
        expect(issueRow().getAttribute("data-feedback-issue-setting")).toBe("unasked");
        expect(checked()).toEqual([]);

        options()[0]!.click();
        await flushPromises();
        expect(api.current.setting).toBe("auto");
        expect(checked()).toEqual(["自动发给开发者"]);
        expect(issueRow().getAttribute("data-feedback-issue-setting")).toBe("auto");
        // 这个设置只能回答、不能撤回：行里只有两个选项，没有恢复默认的按钮与已修改的点。
        expect(issueRow().querySelectorAll("button")).toHaveLength(2);
        expect(issueRow().querySelector("[data-settings-row-reset], [data-settings-row-remove], [data-settings-row-dot]")).toBeNull();

        options()[1]!.click();
        await flushPromises();
        expect(api.current.setting).toBe("never");
        expect(checked()).toEqual(["不发"]);
    });

    it("已经选过的：打开就是选中的那一项", async () => {
        await renderRow({setting: "never"});
        expect(checked()).toEqual(["不发"]);
        expect(issueRow().getAttribute("data-feedback-issue-setting")).toBe("never");
    });

    it("前提不成立：两项停用，原因写在行里，不写成别处的提示；点不动", async () => {
        const {api} = await renderRow({blocked: "basic-off"});
        expect(options().every((button) => button.disabled)).toBe(true);
        expect(issueRow().getAttribute("data-feedback-issue-block")).toBe("basic-off");
        expect(issueRow().textContent).toContain("基础统计已关");
        options()[0]!.click();
        await flushPromises();
        expect(api.current.setting).toBeNull();
        expect(checked()).toEqual([]);
    });

    it("反馈窗口那边（询问页）回答了：这一行随之选中", async () => {
        const {api} = await renderRow({reports: []});
        const window = new IssuesStore({api});
        await window.start();
        await window.answer("auto");
        window.stop();
        await flushPromises();
        expect(checked()).toEqual(["自动发给开发者"]);
    });

    it("还没读到状态：两项停用、都不选", async () => {
        const api = createMemoryIssues();
        api.failCalls(true);
        const store = new IssuesStore({api});
        await store.start();
        cleanup.push(() => store.stop());
        expect(store.status.value).toBeNull();
        const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
        const host = createSettingsHost({settings: [{plugin: "nbook.feedback", definition: invites}], sections: [], user: {values: {}}, notify: () => undefined, report: () => undefined});
        cleanup.push(() => host.dispose());
        const wrapper = mount(SurveySettingsPage, {
            global: {provide: provideText(port)},
            props: {settings: host.service("nbook.feedback"), writable: true, reportWriteFailure: () => undefined, view: null, cancelling: [], issueStatus: null},
            attachTo: document.body,
        });
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        expect(options().every((button) => button.disabled)).toBe(true);
        expect(checked()).toEqual([]);
    });
});
