/**
 * SurveySettingsPage（同名 .md；docs/specs/feedback/surveys.md 输出 2、3、6、11、12、13）：配置服务是设置场景的局部宿主（产品里同一个
 * 配置实例，用户层在内存里），页面写的是真的设置。“邀请我参加问卷”写用户层、写失败交给窗口；每份问卷一行，行尾按状态写；“参加”
 * “取消发送”交给宿主；组标题旁的提示与空态。什么时候重读在宿主（`web/settings-page.ts`）。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {feedbackSettings} from "../../shared/contracts";
import type {FeedbackEntry, FeedbackView} from "../../shared/contracts";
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

    it("组标题旁的提示：联网的前提不满足时写原因（优先于暂时取不到），页面上只有一处；没有问卷时写空态", async () => {
        const {wrapper} = await render({view: {network: "dev", stale: false, entries: []}});
        expect(notices()).toEqual([["dev", "此构建不取问卷"]]);
        // 空态那一行照样在，只是不带提示的属性。
        expect(document.querySelector(".survey-settings__empty")?.textContent?.trim()).toBe("现在没有问卷");

        await wrapper.setProps({view: {network: "env", stale: true, entries: []}});
        await flushPromises();
        expect(notices()).toEqual([["env", "已关闭（环境变量）"]]);

        await wrapper.setProps({view: {...VIEW, stale: true}});
        await flushPromises();
        expect(notices()).toEqual([["stale", "暂时取不到新的问卷"]]);
        expect(document.querySelector(".survey-settings__empty")).toBeNull();

        await wrapper.setProps({view: {network: "ok", stale: false, entries: []}});
        await flushPromises();
        expect(notices()).toEqual([["empty", "现在没有问卷"]]);
    });

    it("还没读到状态时列表空着，不写空态也不写提示", async () => {
        await render({view: null});
        expect(document.querySelectorAll("[data-feedback-survey]")).toHaveLength(0);
        expect(notices()).toEqual([]);
        expect(document.querySelector(".survey-settings__empty")).toBeNull();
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
        expect(failed.failures).toEqual(["邀请我参加问卷"]);
        expect(failed.settings.get(invites)).toBe(true);
        expect(toggle().getAttribute("aria-checked")).toBe("true");

        cleanup.splice(0).forEach((dispose) => dispose());
        document.body.innerHTML = "";
        await render({writable: false});
        expect(toggle().hasAttribute("disabled") || toggle().getAttribute("aria-disabled") === "true").toBe(true);
    });
});
