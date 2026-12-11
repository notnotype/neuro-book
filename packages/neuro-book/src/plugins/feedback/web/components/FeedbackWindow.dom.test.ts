/**
 * FeedbackWindow 与它的四个子组件（同名 .md；docs/specs/feedback/messages.md 输出 15 到 22）：测试扮演宿主，会话是真实的
 * `FeedbackSession`，服务端是 Lab 用的内存版 `MessagesApi`（语义对着真实服务写），所以窗口里每个动作走的都是产品的路径。
 *
 * 保存的防抖用手动的 `schedule`（不真等 400 毫秒）：要落盘时调 `session.flush()`，保存回声由内存 API 同步发出。
 * 换步、页签的过渡是几何与动画，happy-dom 不排版，只看换完之后的内容与焦点，过渡由 Lab 与 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {DRAFT_LIMITS} from "../../shared/messages";
import type {Draft} from "../../shared/messages";
import {MemoryMessagesApi} from "../lab/memory-api";
import type {MemorySeed} from "../lab/memory-api";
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

function blankDraft(id: string, fields: Partial<Draft> = {}): Draft {
    return {id, origin: "user", owner: "user", sessionId: null, category: "suggestion", title: "", body: "", contact: "", includeEnvironment: false, edited: true, version: 1, updatedAt: SAMPLE_NOW, returnedReason: null, ...fields};
}

interface Options {
    readonly seed?: MemorySeed;
    /** 用 Lab 的场景计划开窗口（同 Lab 里的场景）；给了就不用 `seed`。 */
    readonly scene?: string;
    readonly open?: (session: FeedbackSession, api: MemoryMessagesApi) => Promise<void>;
    readonly configure?: (api: MemoryMessagesApi) => void;
    /** 不等第一份摘要读完就挂窗口（配合 `api.holdIndex()` 摆“读取中”）；读完的 promise 在返回值的 `started`。 */
    readonly pendingStart?: boolean;
}

async function render(options: Options = {}) {
    const plan = options.scene === undefined ? null : planFor(options.scene, "zh-CN");
    const api = new MemoryMessagesApi({seed: options.seed ?? plan?.seed ?? {}, now: () => SAMPLE_NOW});
    if (plan !== null) {
        api.network = plan.network;
        api.confirmOutcome = plan.confirmOutcome;
    }
    options.configure?.(api);
    const session = new FeedbackSession({api, environment: () => ({...ENVIRONMENT}), schedule: () => () => undefined});
    const started = session.start();
    if (options.pendingStart !== true) await started;
    await (options.open ?? plan?.open)?.(session, api);
    const port = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});
    const closes: boolean[] = [];
    const wrapper = mount(FeedbackWindow, {
        global: {provide: provideText(port)},
        props: {
            session,
            environment: () => ({...ENVIRONMENT}),
            sessionTitle: sampleSessionTitle("zh-CN"),
            open: true,
            "onUpdate:open": (value: boolean) => {
                closes.push(value);
                void wrapper.setProps({open: value});
            },
        },
        attachTo: document.body,
    });
    cleanup.push(async () => {
        wrapper.unmount();
        await session.stop();
    });
    await flushPromises();
    return {wrapper, api, session, closes, started};
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string): string => $(selector)?.textContent?.trim() ?? "";
/** 页脚状态行（FloatingWindow 的 status 槽与危险行共用的那一行）。 */
const status = (): string => $("[data-dialog-status]")?.textContent?.trim() ?? "";
/** 放弃没保存的修改的确认框（外框自带的那一个）。 */
const discardDialog = (): HTMLElement | null => $("[role='alertdialog']");
async function answerDiscard(label: "放弃" | "继续编辑"): Promise<void> {
    const dialog = discardDialog();
    expect(dialog, "没有放弃确认框").not.toBeNull();
    const button = [...dialog!.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.trim() === label);
    expect(button, `确认框里没有“${label}”`).toBeDefined();
    button!.click();
    await flushPromises();
    await vi.waitFor(() => expect(discardDialog()).toBeNull());
}
const saveState = (): string | null => $("[data-feedback-save-state]")?.getAttribute("data-feedback-save-state") ?? null;

async function click(selector: string): Promise<void> {
    const target = $(selector);
    expect(target, `没有 ${selector}`).not.toBeNull();
    target!.click();
    await flushPromises();
    // 动作经远端调用与定时器结算，一轮微任务不够：再让出一个宏任务，下一次点击才落在结算后的界面上。
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await flushPromises();
}

/** 在输入控件里写入：无装饰的输入控件把属性落在原生元素上，带装饰的落在外层，所以按需往里找。 */
async function type(selector: string, value: string): Promise<void> {
    const host = $(selector);
    expect(host, `没有 ${selector}`).not.toBeNull();
    const field = host!.matches("input, textarea") ? (host as HTMLInputElement) : host!.querySelector<HTMLInputElement>("input, textarea")!;
    field.value = value;
    field.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

const activeIs = (selector: string): boolean => {
    const host = $(selector);
    return host !== null && (host === document.activeElement || host.contains(document.activeElement));
};

/** 把正文与标题都写满，走到预览。 */
async function fillAndPreview(session: FeedbackSession): Promise<void> {
    await type("[data-feedback-title]", "标题");
    await type("[data-feedback-body]", "正文内容");
    await click("[data-feedback-next]");
    expect(session.step.value).toBe("preview");
}

describe("FeedbackWindow 编辑一步", () => {
    it("发送交不出去：状态行写“发送失败，稍后再发”，留在发送前确认一步", async () => {
        const {api, session} = await render({scene: "preview"});
        api.broken = true;
        await click("[data-feedback-send]");
        expect(status()).toBe("发送失败，稍后再发");
        expect(session.step.value).toBe("preview");
    });

    it("内容超出能保存的字数：状态行写“内容太长，保存不了，请缩短”", async () => {
        const {session} = await render({seed: {drafts: [blankDraft("d9", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d9"})});
        await type("[data-feedback-body]", "字".repeat(DRAFT_LIMITS.body + 1));
        await session.flush();
        await flushPromises();
        expect(status()).toBe("内容太长，保存不了，请缩短");
    });

    it("页脚状态：输入后写“保存中…”、落盘后“已自动保存”；冲突、保存失败各写原因，字段原因排在冲突之前", async () => {
        const {session, api} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        expect(saveState()).toBeNull();

        await type("[data-feedback-body]", "改过的正文");
        expect(saveState()).toBe("saving");
        expect(textOf("[data-feedback-save-state]")).toBe("保存中…");
        await session.flush();
        await flushPromises();
        expect(saveState()).toBe("saved");
        expect(textOf("[data-feedback-save-state]")).toBe("已自动保存");

        // 别处改了这份草稿：冲突写进状态行，带“重新载入”，“下一步”停用。
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();
        expect(status()).toContain("这份草稿在别处改过");
        expect($<HTMLButtonElement>("[data-feedback-next]")!.disabled).toBe(true);
        const reload = all("button").find((button) => button.textContent?.trim() === "重新载入");
        expect(reload).toBeDefined();
        reload!.click();
        await flushPromises();
        expect(status()).not.toContain("别处改过");
        expect($<HTMLInputElement>("[data-feedback-title]")!.value ?? "").toBe("别处的标题");
    });

    it("保存失败：状态行写“没能保存，稍后再试”，关闭先问放弃；继续编辑不关，恢复之后存下再关", async () => {
        const {session, api, closes} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await type("[data-feedback-body]", "新的正文");
        api.broken = true;
        await click("[data-feedback-close]");
        expect(status()).toContain("没能保存，稍后再试");
        expect(discardDialog()).not.toBeNull();
        expect(closes).toEqual([]);

        await answerDiscard("继续编辑");
        expect(closes).toEqual([]);

        api.broken = false;
        await session.flush();
        await click("[data-feedback-close]");
        expect(discardDialog()).toBeNull();
        expect(closes).toEqual([false]);
        expect(api.drafts.find((row) => row.id === "d1")?.body).toBe("新的正文");
    });

    it("保存失败又不想等：选“放弃”照样关得掉", async () => {
        const {api, closes} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await type("[data-feedback-body]", "存不下的字");
        api.broken = true;
        await click("[data-feedback-close]");
        await answerDiscard("放弃");
        expect(closes).toEqual([false]);
    });

    it("冲突时输入框是只读不是停用：能聚焦、选中文字；类别与勾选停用", async () => {
        const {api} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await type("[data-feedback-body]", "没存下的正文");
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();

        for (const selector of ["[data-feedback-title]", "[data-feedback-body]", "[data-feedback-contact]"]) {
            const host = $(selector)!;
            const field = host.matches("input, textarea") ? (host as HTMLInputElement) : host.querySelector<HTMLInputElement>("input, textarea")!;
            expect(field.readOnly, `${selector} 只读`).toBe(true);
            expect(field.disabled, `${selector} 没有停用`).toBe(false);
        }
        expect($<HTMLInputElement>("[data-feedback-body]")!.value).toBe("没存下的正文");
        expect(all("[data-feedback-category] button").every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    });

    it("冲突而且有没存下的字：关闭先问，继续编辑不关，放弃才关", async () => {
        const {api, closes} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await type("[data-feedback-body]", "没存下的正文");
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();

        await click("[data-feedback-close]");
        expect(discardDialog()?.textContent).toContain("放弃没保存的修改？");
        expect(closes).toEqual([]);
        await answerDiscard("继续编辑");
        expect(closes).toEqual([]);

        await click("[data-feedback-close]");
        await answerDiscard("放弃");
        expect(closes).toEqual([false]);
    });

    it("冲突但自己没动过字：关闭直接关，不问", async () => {
        const {api, closes} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();
        expect(status()).toContain("这份草稿在别处改过");

        await click("[data-feedback-close]");
        expect(discardDialog()).toBeNull();
        expect(closes).toEqual([false]);
    });

    it("人在“草稿”页时别处改了正在编辑的那份：状态行与“重新载入”在每个页签都看得到，页签照切；打开别的草稿先问放弃", async () => {
        const {session, api} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"}), blankDraft("d2", {title: "第二份", body: "B2"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        // 先有没存下的字，再被别处改（冲刷在冲突之前会把字存下，那就没有可丢的了），然后才去“草稿”页。
        await type("[data-feedback-body]", "没存下的正文");
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();
        await click("[data-feedback-tab='drafts']");
        expect(session.tab.value).toBe("drafts");
        expect(status()).toContain("这份草稿在别处改过");
        expect(all("button").some((button) => button.textContent?.trim() === "重新载入")).toBe(true);

        // 页签照切，状态行跟着；不是死状态。
        await click("[data-feedback-tab='sent']");
        expect(session.tab.value).toBe("sent");
        expect(status()).toContain("这份草稿在别处改过");
        await click("[data-feedback-tab='drafts']");
        expect(session.tab.value).toBe("drafts");

        // 行的主区是行里的第一个按钮（行末菜单在它之后）。
        await click("[data-feedback-draft='d2'] button");
        expect(session.buffer.value?.id).toBe("d1");
        expect(discardDialog()).not.toBeNull();
        await answerDiscard("放弃");
        expect(session.buffer.value?.id).toBe("d2");
        expect(session.tab.value).toBe("compose");
        expect(status()).toBe("");
    });

    it("在“草稿”页点页脚的“重新载入”：换成别处的那一版，状态行消失", async () => {
        const {session, api} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await click("[data-feedback-tab='drafts']");
        api.editElsewhere("d1", {title: "别处的标题"});
        await flushPromises();
        const reload = all("button").find((button) => button.textContent?.trim() === "重新载入");
        reload!.click();
        await flushPromises();
        expect(status()).toBe("");
        expect(session.buffer.value?.title).toBe("别处的标题");
    });

    it("字数计数：标题 70、正文 3500 起出现，超过上限（100、5000）标 data-over", async () => {
        const {session} = await render({seed: {drafts: [blankDraft("d1", {title: "T", body: "B"})]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        expect($("[data-feedback-title-count]")).toBeNull();
        expect($("[data-feedback-body-count]")).toBeNull();

        await type("[data-feedback-title]", "标".repeat(69));
        expect($("[data-feedback-title-count]")).toBeNull();
        await type("[data-feedback-title]", "标".repeat(70));
        expect(textOf("[data-feedback-title-count]")).toBe("70/100");
        expect($("[data-feedback-title-count]")!.hasAttribute("data-over")).toBe(false);
        await type("[data-feedback-title]", "标".repeat(101));
        expect($("[data-feedback-title-count]")!.hasAttribute("data-over")).toBe(true);

        await type("[data-feedback-body]", "正".repeat(3499));
        expect($("[data-feedback-body-count]")).toBeNull();
        await type("[data-feedback-body]", "正".repeat(3500));
        expect(textOf("[data-feedback-body-count]")).toBe("3500/5000");
        expect($("[data-feedback-body-count]")!.hasAttribute("data-over")).toBe(false);
        await type("[data-feedback-body]", "正".repeat(5001));
        expect($("[data-feedback-body-count]")!.hasAttribute("data-over")).toBe(true);
        await session.flush();
    });

    it("“下一步”被拦下：原因换进状态行、焦点到第一个不合格的字段（标题先于正文）", async () => {
        const {session} = await render({seed: {drafts: [blankDraft("d1")]}, open: (s) => s.enter({kind: "draft", id: "d1"})});
        await click("[data-feedback-next]");
        expect(session.step.value).toBe("edit");
        expect(status()).toBe("请填写标题");
        expect(activeIs("[data-feedback-title]")).toBe(true);

        await type("[data-feedback-title]", "有标题了");
        await click("[data-feedback-next]");
        expect(status()).toBe("请填写正文");
        expect(activeIs("[data-feedback-body]")).toBe(true);
    });

    it("Agent 起草的草稿带“AI 助手起草”徽标，用户自己的没有", async () => {
        await render({scene: "from-card-review"});
        expect($("[data-feedback-ai-badge]")).not.toBeNull();
        expect(textOf("[data-feedback-ai-badge]")).toBe("AI 助手起草");
        await click("[data-feedback-tab='drafts']");
        await click("[data-feedback-draft='d-user-1']");
        expect($("[data-feedback-ai-badge]")).toBeNull();
    });
});

describe("FeedbackWindow 发送前确认", () => {
    it("原文默认折叠，点开才看到；折叠时 data-collapsed 在，展开后撤掉；内容是将要发送的 JSON", async () => {
        const {session} = await render({scene: "preview"});
        expect(session.step.value).toBe("preview");
        const raw = $("[data-feedback-raw]")!;
        expect(raw.hasAttribute("data-collapsed")).toBe(true);
        const toggle = raw.querySelector<HTMLElement>("button")!;
        expect(toggle).not.toBeNull();
        toggle.click();
        await flushPromises();
        expect($("[data-feedback-raw]")!.hasAttribute("data-collapsed")).toBe(false);
        expect($("[data-feedback-raw]")!.textContent).toContain("\"category\": \"suggestion\"")
        expect($("[data-feedback-raw]")!.textContent).not.toContain("appVersion");
        expect($("[data-feedback-raw]")!.textContent).toContain("希望支持按卷单独设置字数目标");
    });

    it("证明区列出将要发送的字段；勾上“附上应用版本与环境”才展开环境，并进原文", async () => {
        await render({scene: "preview"});
        const summary = textOf("[data-feedback-summary]");
        expect(summary).toContain("希望支持按卷单独设置字数目标");
        expect(summary).toContain("author@example.com");
        // 有正文时提醒别写能认出身份的信息（messages.md 输出 9）。
        expect(textOf("[data-feedback-identity-reminder]")).toBe("不要写姓名等能认出身份的信息，除非自己愿意。");
        const toggle = $("[data-feedback-summary] [data-feedback-env-toggle]")!;
        const input = toggle.matches("input") ? toggle : toggle.querySelector("input")!;
        input.click();
        await flushPromises();
        expect(textOf("[data-feedback-env-list]")).toContain(ENVIRONMENT.appVersion);
        // 原文里也带上了环境：预览的与发送的是同一份。
        $("[data-feedback-raw] button")!.click();
        await flushPromises();
        expect(textOf("[data-feedback-raw]")).toContain("appVersion");
    });

    it("联网前提不成立时“发送”停用，状态行写原因", async () => {
        await render({scene: "network-dev"});
        expect($<HTMLButtonElement>("[data-feedback-send]")!.disabled).toBe(true);
        expect(status()).toBe("此构建不发送反馈");
    });

    it("待发已满：“发送”停用，状态行给“查看正在发送”，点它去已发送页", async () => {
        const {session} = await render({scene: "limits-reached"});
        expect($<HTMLButtonElement>("[data-feedback-send]")!.disabled).toBe(true);
        expect(status()).toContain("待发送已满");
        const view = all("button").find((button) => button.textContent?.trim() === "查看正在发送");
        expect(view).toBeDefined();
        view!.click();
        await flushPromises();
        expect(session.tab.value).toBe("sent");
    });

    it("记入：结果页写“已发送，谢谢”，草稿换成已发送的一行；“完成”之后回到一份新的空白草稿", async () => {
        const {session, api} = await render({scene: "preview"});
        await click("[data-feedback-send]");
        expect($("[data-feedback-result]")!.getAttribute("data-feedback-result")).toBe("recorded");
        expect(textOf("[data-feedback-result-page]")).toContain("已发送，谢谢");
        expect(api.sent.some((row) => row.draftId === "d-user-1")).toBe(true);
        // 结果页没有页脚。
        expect($("[data-feedback-send]")).toBeNull();

        await click("[data-feedback-done]");
        expect(session.step.value).toBe("edit");
        expect($("[data-feedback-result-page]")).toBeNull();
        expect(session.buffer.value?.title ?? "").toBe("");
    });

    it("结果不明：结果页写“已保存，稍后自动发送”，“查看正在发送”去已发送页，待发的一行在“正在发送”里", async () => {
        const {session, api} = await render({scene: "preview-uncertain"});
        await click("[data-feedback-send]");
        expect($("[data-feedback-result]")!.getAttribute("data-feedback-result")).toBe("uncertain");
        expect(textOf("[data-feedback-result-page]")).toContain("已保存，稍后自动发送");
        expect(api.pending.some((row) => row.draftId === "d-user-1")).toBe(true);

        await click("[data-feedback-view-pending]");
        expect(session.tab.value).toBe("sent");
        expect($("[data-feedback-pending='d-user-1']")).not.toBeNull();
    });

    it("被退回：没有结果页，回到编辑一步，状态行写“发送失败，可以修改后再发”", async () => {
        const {session} = await render({scene: "preview-returned"});
        await click("[data-feedback-send]");
        expect($("[data-feedback-result-page]")).toBeNull();
        expect(session.step.value).toBe("edit");
        expect(status()).toBe("发送失败，可以修改后再发");
    });
});

describe("FeedbackWindow 已发送页", () => {
    it("没发出过的待发项“取消发送”：回到草稿，从待发里消失", async () => {
        const {api} = await render({scene: "with-pending"});
        expect($("[data-feedback-pending='d-pending-1']")!.getAttribute("data-sent-ever")).toBe("false");
        expect($("[data-feedback-pending='d-pending-1'] [data-feedback-abandon]")).toBeNull();
        await click("[data-feedback-pending='d-pending-1'] [data-feedback-cancel]");
        expect($("[data-feedback-pending='d-pending-1']")).toBeNull();
        expect(api.drafts.some((row) => row.id === "d-pending-1")).toBe(true);
    });

    it("请求发出过的待发项只有“放弃发送”，确认就地展开：保留收起，确认才真放弃", async () => {
        const {api} = await render({scene: "with-pending"});
        const row = (): HTMLElement => $("[data-feedback-pending='d-pending-2']")!;
        expect(row().getAttribute("data-sent-ever")).toBe("true");
        expect(row().querySelector("[data-feedback-cancel]")).toBeNull();
        expect(row().querySelector("[data-feedback-abandon-confirm]")).toBeNull();

        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon]");
        expect(row().querySelector("[data-feedback-abandon-confirm]")).not.toBeNull();
        expect(row().textContent).toContain("开发者可能已经收到，确定放弃发送？");
        // 没有弹出对话框：确认在这一行里。
        expect($("[role='alertdialog']")).toBeNull();

        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon-keep]");
        expect(row().querySelector("[data-feedback-abandon-confirm]")).toBeNull();
        expect(api.pending.some((item) => item.draftId === "d-pending-2")).toBe(true);

        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon]");
        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon-ok]");
        // 放弃经远端调用，结算在下一轮之后：等界面与记录都变。
        await vi.waitFor(() => expect($("[data-feedback-pending='d-pending-2']")).toBeNull());
        expect(api.pending.some((item) => item.draftId === "d-pending-2")).toBe(false);
    });

    it("已发送列表新的在上，页签计数跟着", async () => {
        await render({scene: "sent"});
        const ids = all("[data-feedback-sent]").map((row) => row.getAttribute("data-feedback-sent"));
        expect(ids).toEqual(["m-sent-1", "m-sent-2", "m-sent-3"]);
        expect(textOf("[data-feedback-tab='sent']")).toContain("3");
    });
});

describe("FeedbackWindow 草稿页", () => {
    it("列出草稿：Agent 草稿标来源（已删除的会话写“来自一次已删除的对话”）；删除先确认", async () => {
        const {api} = await render({scene: "drafts"});
        expect(all("[data-feedback-draft]")).toHaveLength(4);
        expect($("[data-feedback-draft='d-agent-1']")!.textContent).toContain("第十二章连贯性核对");
        expect($("[data-feedback-draft='d-agent-2']")!.textContent).toContain("来自一次已删除的对话");

        const menu = $("[data-feedback-draft='d-user-2'] [aria-haspopup='menu']");
        expect(menu).not.toBeNull();
        menu!.click();
        await flushPromises();
        const remove = all("[role='menuitem']").find((item) => item.textContent?.trim() === "删除草稿");
        expect(remove).toBeDefined();
        remove!.click();
        await flushPromises();
        // 确认前没删。
        expect(api.drafts.some((row) => row.id === "d-user-2")).toBe(true);
        const confirm = all("button").find((button) => button.textContent?.trim() === "删除草稿");
        expect(confirm).toBeDefined();
        confirm!.click();
        await flushPromises();
        expect(api.drafts.some((row) => row.id === "d-user-2")).toBe(false);
    });

    it("满 20 份时新建撞了 full，随后在草稿页删掉一份：回到“写反馈”页给的是“新建反馈”，不再写“已有 20 份”", async () => {
        const {session, api} = await render({scene: "limits-reached", open: async (s) => s.enter({kind: "new"})});
        expect(session.buffer.value).toBeNull();
        expect(session.draftsFull.value).toBe(true);
        expect($("[data-feedback-view-drafts]")).not.toBeNull();

        await click("[data-feedback-tab='drafts']");
        $("[data-feedback-draft] [aria-haspopup='menu']")!.click();
        await flushPromises();
        all("[role='menuitem']").find((item) => item.textContent?.trim() === "删除草稿")!.click();
        await flushPromises();
        all("button").find((button) => button.textContent?.trim() === "删除草稿")!.click();
        await flushPromises();
        expect(api.drafts.filter((row) => row.owner === "user")).toHaveLength(19);

        await click("[data-feedback-tab='compose']");
        expect($("[data-feedback-new]")).not.toBeNull();
        expect($("[data-feedback-view-drafts]")).toBeNull();
    });

    it("用户的草稿满 20 份：列表与编辑页的空状态都不再给“新建”", async () => {
        await render({scene: "limits-reached", open: async (session) => session.setTab("drafts")});
        expect($("[data-feedback-drafts-limit]")).not.toBeNull();
        expect($<HTMLButtonElement>("[data-feedback-new]")?.disabled ?? true).toBe(true);
    });
});

describe("FeedbackWindow 三页的读取状态与动作失败（审查 10、11）", () => {
    const loadState = (): string | null => $("[data-feedback-load-state]")?.getAttribute("data-feedback-load-state") ?? null;

    it.each([
        {tab: "drafts", scene: "drafts", rows: "[data-feedback-draft]", empty: "还没有草稿"},
        {tab: "sent", scene: "sent", rows: "[data-feedback-sent]", empty: "还没有已发送的反馈"},
    ])("$tab 页：第一份摘要还在读时写“正在读取”，不画“$empty”也不给新建；读到了换成列表", async ({scene, rows, empty}) => {
        let release: () => void = () => undefined;
        const {started} = await render({scene, pendingStart: true, configure: (api) => void (release = api.holdIndex())});
        expect(loadState()).toBe("loading");
        expect($("[role='status']")?.textContent).toContain("正在读取");
        expect(document.body.textContent).not.toContain(empty);
        expect($("[data-feedback-new]")).toBeNull();

        release();
        await started;
        await flushPromises();
        expect(loadState()).toBeNull();
        expect(all(rows).length).toBeGreaterThan(0);
    });

    it.each([
        {tab: "drafts", scene: "drafts", rows: "[data-feedback-draft]", title: "没能读取草稿", empty: "还没有草稿"},
        {tab: "sent", scene: "sent", rows: "[data-feedback-sent]", title: "没能读取已发送的反馈", empty: "还没有已发送的反馈"},
    ])("$tab 页：第一次读不到写“$title”并给“重试”，不画“$empty”；仍读不到时留在失败态，读得到了换成列表", async ({scene, rows, title, empty}) => {
        const {api} = await render({scene, configure: (memory) => void (memory.broken = true)});
        expect(loadState()).toBe("failed");
        expect($("[role='alert']")?.textContent).toContain(title);
        expect(document.body.textContent).not.toContain(empty);
        expect($("[data-feedback-new]")).toBeNull();

        await click("[data-feedback-retry]");
        expect(loadState()).toBe("failed");

        api.broken = false;
        // 上一次重试可能还没结算（按钮在“读取中”与“没读到”之间换了节点），这一次点击会落空：重试没有副作用，点到读到为止。
        await vi.waitFor(async () => {
            if ($("[data-feedback-retry]") !== null) await click("[data-feedback-retry]");
            expect(loadState()).toBeNull();
        });
        expect(all(rows).length).toBeGreaterThan(0);
    });

    /** 点某份草稿行上的菜单项（“删除草稿”）并确认。 */
    async function deleteDraftThroughMenu(id: string): Promise<void> {
        $(`[data-feedback-draft='${id}'] [aria-haspopup='menu']`)!.click();
        await flushPromises();
        all("[role='menuitem']").find((item) => item.textContent?.trim() === "删除草稿")!.click();
        await flushPromises();
        all("button").find((button) => button.textContent?.trim() === "删除草稿")!.click();
        await flushPromises();
    }

    it("草稿页删除没做成（与服务端断了）：页脚写“没能删除草稿，稍后再试”，那一行还在；换页签清掉，恢复后再删成功不再写", async () => {
        const {api} = await render({scene: "drafts"});
        expect(status()).toBe("");
        // 播报区在失败之前就挂着（读屏只念已有区域里的变化），失败后同一个元素换上文字。
        const announce = $("[data-feedback-announce]");
        expect(announce?.getAttribute("role")).toBe("alert");
        expect(announce?.textContent).toBe("");
        api.broken = true;
        await deleteDraftThroughMenu("d-user-2");
        expect(status()).toContain("没能删除草稿，稍后再试");
        expect($("[data-feedback-announce]")).toBe(announce);
        expect(announce?.textContent).toContain("没能删除草稿，稍后再试");
        expect($("[data-feedback-draft='d-user-2']")).not.toBeNull();
        expect(api.drafts.some((row) => row.id === "d-user-2")).toBe(true);

        await click("[data-feedback-tab='sent']");
        expect(status()).toBe("");
        expect(announce?.textContent).toBe("");
        await click("[data-feedback-tab='drafts']");
        expect(status()).toBe("");

        api.broken = false;
        await deleteDraftThroughMenu("d-user-2");
        expect(status()).toBe("");
        expect($("[data-feedback-draft='d-user-2']")).toBeNull();
    });

    it("已发送页的取消、放弃没做成：页脚各写一句带下一步的话，待发项还在；服务端回“取消不了”时写“请求已经发出，取消不了了”", async () => {
        const {api, session} = await render({scene: "with-pending"});
        api.broken = true;
        await click("[data-feedback-pending='d-pending-1'] [data-feedback-cancel]");
        expect(status()).toContain("没能取消发送，稍后再试");
        expect($("[data-feedback-pending='d-pending-1']")).not.toBeNull();

        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon]");
        await click("[data-feedback-pending='d-pending-2'] [data-feedback-abandon-ok]");
        expect(status()).toContain("没能放弃发送，稍后再试");
        expect($("[data-feedback-pending='d-pending-2']")).not.toBeNull();

        api.broken = false;
        // 请求发出过的那份服务端不让取消：按钮平时是停用的，别处刚发出时才会走到这里。
        expect(await session.cancelPending("d-pending-2")).toBe("not-cancellable");
        await flushPromises();
        expect(status()).toContain("请求已经发出，取消不了了");
    });

    it("已发送页从本机删除记录没做成：页脚写“没能删除这条记录，稍后再试”，记录还在", async () => {
        const {api} = await render({scene: "sent"});
        api.broken = true;
        $("[data-feedback-sent='m-sent-1'] [aria-haspopup='menu']")!.click();
        await flushPromises();
        all("[role='menuitem']").find((item) => item.textContent?.trim() === "从本机删除")!.click();
        await flushPromises();
        all("button").find((button) => button.textContent?.trim() === "删除记录")!.click();
        await flushPromises();
        expect(status()).toContain("没能删除这条记录，稍后再试");
        expect($("[data-feedback-sent='m-sent-1']")).not.toBeNull();
    });
});
