/**
 * 反馈窗口的入口与草稿提醒（`web/open.ts`、`web/invite.ts`；docs/specs/feedback/messages.md 输出 1、7、8、17、18，issue-reports.md 输出 15）：
 * 命令、帮助菜单项、浮层里的窗口、卡片“审阅”的打开函数，以及提醒通知的出现、替换与三处回告。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端问卷与草稿、遥测、存储与设置，`bun:sqlite` 在这里换成 `node:sqlite`），
 * 窗口装真实的命令系统与公开状态、以 `nbook.workbench` 身份提供的真实 `createNotifications` 与标题栏菜单的收件处、收下浮层的
 * `pageStandIn`（产品里工作台收下它们、挂在页面根上；这里测试自己挂浮层）。草稿由真实的 `feedback_draft` 调用写出，所以提醒是服务端
 * 真正交出来的：窗口先报前台、有过输入，服务端才把它当作合格窗口。回告看窗口在链路上发出的 `noticeSettled`（`files/testing/tap.ts`）。
 * 收件端起不来（它用 `Bun.serve`），收件地址指向一个没人听的端口。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import type {PageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {notificationsKey, WORKBENCH_TITLEBAR_MENU_POINT} from "nbook/plugins/workbench/shared/contracts";
import {titlebarMenuPoint} from "nbook/plugins/workbench/shared/menus";
import type {TitlebarMenuItemDeclaration} from "nbook/plugins/workbench/shared/menus";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import type {CenterEntry, WindowNotifications} from "nbook/plugins/workbench/web/notifications";
import {localDate} from "nbook/shared/local-date";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {initialState} from "../backend/state";
import {descriptor} from "../plugin";
import {feedbackContract} from "../shared/contracts";
import type {FeedbackState} from "../shared/contracts";
import {DAY, storedSurvey} from "../testing/samples";
import {feedbackWorld} from "../testing/world";
import type {FeedbackWorld} from "../testing/world";
import FeedbackDraftCard from "./components/FeedbackDraftCard.vue";
import {feedbackWindowPlugin} from "./plugin";
import {OPEN_FEEDBACK_COMMAND} from "./window-host";
import {feedbackCatalogs} from "./text";

const NOW = new Date(2026, 11, 1, 12, 0, 0).getTime();
/** 没人听的端口：联网的前提成立（有收件地址），请求都连不上。 */
const NOBODY = "http://127.0.0.1:9";

let root = "";
let counter = 0;
let world: FeedbackWorld | null = null;
const cleanup: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "open");
});
afterEach(async () => {
    for (const dispose of cleanup.splice(0)) dispose();
    await world?.close();
    world = null;
    document.body.innerHTML = "";
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const text = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});

interface Opened {
    readonly world: FeedbackWorld;
    readonly tap: LinkTap;
    readonly notifications: WindowNotifications;
    readonly stand: PageStandIn;
    readonly commands: CommandService;
    /** 帮助菜单里收到的菜单项。 */
    readonly menuItems: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}>;
}

async function open(state: FeedbackState = initialState("2026-11-01")): Promise<Opened> {
    const clock = new ManualClock();
    clock.advance(NOW);
    counter += 1;
    world = await feedbackWorld(join(root, `app-${String(counter)}`), clock, {params: {origin: NOBODY}, stateBeforeStart: state});
    const notifications = createNotifications(() => undefined, text, () => clock.now());
    cleanup.push(() => notifications.dispose());
    const menus = new Map<string, ContributionHandle<TitlebarMenuItemDeclaration, unknown>>();
    const captured: {commands: CommandService | null} = {commands: null};
    const workbench: PluginDefinition = {
        id: "nbook.workbench",
        contributionPoints: [titlebarMenuPoint],
        entries: [defineEntry({
            id: "stand-in",
            location: "browser",
            activationEvents: ["onStartup"],
            provides: [notificationsKey],
            dependencies: [{key: commandServiceKey}],
            receives: [WORKBENCH_TITLEBAR_MENU_POINT],
            activate: (context) => {
                captured.commands = context.services.require(commandServiceKey);
                return {
                    services: [provideService(notificationsKey, notifications)],
                    receivers: {[WORKBENCH_TITLEBAR_MENU_POINT]: {
                        published: (handle: ContributionHandle<unknown, unknown>) => void menus.set(handle.id, handle as ContributionHandle<TitlebarMenuItemDeclaration, unknown>),
                        revoke: (handle: ContributionHandle<unknown, unknown>) => void menus.delete(handle.id),
                    }},
                };
            },
        })],
    };
    const stand = pageStandIn();
    const tap = createLinkTap();
    await world.telemetry.settings.window("w1", [statePlugin, commandsPlugin, workbench, stand.plugin, definitionAt("browser", descriptor, feedbackWindowPlugin)], {bound: false, wrapLink: tap.wrap});
    if (captured.commands === null) throw new Error("the command service was not captured");
    return {world, tap, notifications, stand, commands: captured.commands, get menuItems() {
        return [...menus.values()].map((handle) => ({id: handle.id, declaration: handle.declaration}));
    }};
}

const entries = (opened: Opened): readonly CenterEntry[] => opened.notifications.center.entries.value;
const settledKinds = (tap: LinkTap): string[] => tap.requests.filter((request) => request.contract === feedbackContract.id && request.method === "noticeSettled").map((request) => (request.input as {kind: string}).kind);

/** 挂上浮层（产品里工作台挂在页面根上）。 */
async function mountWindowOverlay(opened: Opened): Promise<void> {
    const component = await opened.stand.overlay("nbook.feedback.window").load();
    const wrapper = mount(component, {global: {provide: provideText(text)}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const windowElement = (): HTMLElement | null => $("[data-feedback-window]");
const selectedTab = (): string | null => $("[data-feedback-tab][aria-selected='true']")?.getAttribute("data-feedback-tab") ?? null;
/** 无装饰的输入控件把属性落在原生元素上，带装饰的落在外层，所以按需往里找。 */
const fieldOf = (selector: string): HTMLTextAreaElement | HTMLInputElement | null => {
    const host = $(selector);
    return host === null ? null : host.matches("input, textarea") ? (host as HTMLInputElement) : host.querySelector<HTMLInputElement>("input, textarea");
};
const bodyField = (): HTMLTextAreaElement | HTMLInputElement | null => fieldOf("[data-feedback-body]");
const titleValue = (): string | null => fieldOf("[data-feedback-title]")?.value ?? null;

/** 真实的 `feedback_draft` 调用写一份 Agent 的草稿，交回编号。 */
async function agentDraft(opened: Opened, session: string, title: string): Promise<string> {
    const result = await opened.world.callDraftTool(session, {title, body: `${title}的正文`});
    const id = (result as {details?: {draft?: unknown}}).details?.draft;
    if (typeof id !== "string") throw new Error(`the draft tool did not return an id: ${JSON.stringify(result)}`);
    return id;
}

/** 窗口报过前台、有过真实输入：服务端才把它当作合格窗口，提醒才会交给它。 */
async function eligible(opened: Opened): Promise<void> {
    await waitUntil("the first presence report is sent", () => opened.tap.requests.some((request) => request.method === "reportPresence"));
    document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
}

describe("入口（输出 1、17、18）", () => {
    it("命令、帮助菜单项：命令进命令表，菜单项在帮助组第 3 位、指向这条命令", async () => {
        const opened = await open();
        const command = opened.commands.get(OPEN_FEEDBACK_COMMAND);
        expect(command.ok).toBe(true);
        // 标题与分类是约定键：键对不上时（严格的测试端口）这里抛错，命令面板与菜单里会露出键名。
        if (command.ok) {
            const {title, category} = command.value;
            expect([title === undefined ? null : text.t(title), category === undefined || category === null ? null : text.t(category)]).toEqual(["发送反馈…", "帮助"]);
        }
        expect(opened.menuItems).toEqual([{id: "nbook.feedback.menu.open", declaration: expect.objectContaining({group: "help", section: "1_help", order: 3, command: OPEN_FEEDBACK_COMMAND})}]);
    });

    it("不带参数执行：打开窗口，停在“写反馈”页的一份新草稿，光标在正文；窗口关掉之后再执行，开出一个新的", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        expect(windowElement()).toBeNull();

        const result = await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"});
        expect(result.ok).toBe(true);
        await waitUntil("the window is open", () => bodyField() !== null);
        expect(selectedTab()).toBe("compose");
        expect((await opened.world.drafts())?.drafts).toMatchObject([{origin: "user", owner: "user"}]);

        $<HTMLElement>("[data-feedback-close]")!.click();
        await waitUntil("the window is closed", () => windowElement() === null);

        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"});
        await waitUntil("the window is open again", () => bodyField() !== null);
        // 没动过的空白草稿直接复用，不另建。
        expect((await opened.world.drafts())?.drafts).toHaveLength(1);
    });

    it("窗口正在关闭的过渡里来了“审阅”：请求落在同一个会话上，过渡走完时不把会话卸掉，窗口重开在那份草稿上", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        const id = await agentDraft(opened, "s1", "过渡里来的草稿");
        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"});
        await waitUntil("the window is open", () => bodyField() !== null);

        // 扣住“打开草稿”的回复：请求在关闭过渡走完之后才落下。
        const held = opened.tap.hold((request) => request.method === "openDraft");
        $<HTMLElement>("[data-feedback-close]")!.click();
        const review = opened.commands.execute(OPEN_FEEDBACK_COMMAND, {draftId: id}, {source: "user"});
        await held.arrived;
        await waitUntil("the window content is gone", () => windowElement() === null);
        // `closed` 在内容卸载之后的下一个宏任务才发（nb-ui 的 close-handoff）：让出两次，保证它已经发过、请求才落下。
        await new Promise((resolve) => setTimeout(resolve, 0));
        await new Promise((resolve) => setTimeout(resolve, 0));
        held.release();

        expect((await review).ok).toBe(true);
        await waitUntil("the window shows the draft", () => titleValue() === "过渡里来的草稿");
        expect(selectedTab()).toBe("compose");
    });

    it("没有挂浮层的窗口里执行：回 unavailable，服务端不留新草稿；浮层卸载后同样", async () => {
        const opened = await open();
        const refused = await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"});
        expect(refused).toMatchObject({ok: false, code: "unavailable"});
        if (!refused.ok) expect(text.t(refused.reason)).toBe("这个窗口里没有反馈窗口");
        expect((await opened.world.drafts())?.drafts ?? []).toEqual([]);

        const component = await opened.stand.overlay("nbook.feedback.window").load();
        const wrapper = mount(component, {global: {provide: provideText(text)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        expect((await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"})).ok).toBe(true);
        await waitUntil("the window is open", () => bodyField() !== null);

        wrapper.unmount();
        expect(await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"})).toMatchObject({ok: false, code: "unavailable"});
    });

    it("窗口已经开着时再执行：不开第二个，只按参数切页签", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {}, {source: "user"});
        await waitUntil("the window is open", () => bodyField() !== null);

        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {tab: "drafts"}, {source: "user"});
        await waitUntil("the drafts tab is selected", () => selectedTab() === "drafts");
        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {tab: "sent"}, {source: "user"});
        await waitUntil("the sent tab is selected", () => selectedTab() === "sent");
        expect(document.querySelectorAll("[data-feedback-window]")).toHaveLength(1);
    });

    it("带 draftId：“写反馈”页打开那份草稿，归 Agent 的草稿由此归用户；编号不存在时窗口照样开着、不选任何草稿", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        const id = await agentDraft(opened, "sa", "引用失联");

        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {tab: "drafts", draftId: id}, {source: "user"});
        await waitUntil("the draft is open", () => titleValue() === "引用失联");
        expect(selectedTab()).toBe("compose");
        expect((await opened.world.drafts())?.drafts.find((draft) => draft.id === id)).toMatchObject({owner: "user", origin: "agent"});

        const missing = await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {draftId: "不存在的编号"}, {source: "user"});
        expect(missing.ok).toBe(true);
        await flushPromises();
        expect(windowElement()).not.toBeNull();
        expect(bodyField()).toBeNull();
    });

    it("卡片的“审阅”：经窗口登记的打开函数，打开窗口并选中那份草稿", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        const id = await agentDraft(opened, "sa", "引用失联");
        const card = mount(FeedbackDraftCard, {
            props: {call: {id: "c1", name: "feedback_draft", toolId: "nbook.feedback.feedback_draft", status: "success", args: {title: "引用失联", body: "x"}, result: {text: `草稿 ${id} 已交给用户审阅。`, truncated: false, details: {draft: id}}}, sessionId: "sa"},
            global: {provide: provideText(text)},
            attachTo: document.body,
        });
        cleanup.push(() => card.unmount());
        await waitUntil("the card shows the draft", () => card.find("[data-feedback-card-review]").exists());

        await card.get("[data-feedback-card-review]").trigger("click");
        await waitUntil("the window opens on the draft", () => selectedTab() === "compose" && titleValue() === "引用失联");
        expect((await opened.world.drafts())?.drafts.find((draft) => draft.id === id)).toMatchObject({owner: "user"});
    });
});

describe("草稿提醒（输出 8；issue-reports.md 输出 15）", () => {
    it("Agent 写了草稿：发一条常驻的中性通知，动作“审阅”；点了打开窗口并选中那份草稿，回告一次 reminder", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await eligible(opened);
        const id = await agentDraft(opened, "sa", "引用失联");
        await waitUntil("the reminder is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;
        expect(notice.tone).toBe("neutral");
        expect(text.t(notice.message)).toBe("有一份反馈草稿等你审阅");
        expect(text.t(notice.action!.label)).toBe("审阅");
        expect(opened.notifications.queue.notifications.value.map((item) => item.duration)).toEqual([0]);

        opened.notifications.center.run(notice.id);
        await waitUntil("the window opens on the draft", () => titleValue() === "引用失联");
        expect((await opened.world.drafts())?.drafts.find((draft) => draft.id === id)).toMatchObject({owner: "user"});
        expect(entries(opened)).toEqual([]);
        await waitUntil("the settle is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);
    });

    it("同一时刻只留最新的一条：新的提醒替换旧的，替换不回告；点动作打开的是新的那份", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await eligible(opened);
        await agentDraft(opened, "sa", "第一份");
        await waitUntil("the first reminder is shown", () => entries(opened).length === 1);
        const first = entries(opened)[0]!;

        const second = await agentDraft(opened, "sb", "第二份");
        await waitUntil("the reminder is replaced", () => entries(opened).length === 1 && entries(opened)[0]!.id !== first.id);
        expect(opened.notifications.queue.notifications.value).toHaveLength(1);
        // 替换不是用户关闭：窗口仍占着这一类通知的位置，没有回告。
        await flushPromises();
        expect(settledKinds(opened.tap)).toEqual([]);

        opened.notifications.center.run(entries(opened)[0]!.id);
        await waitUntil("the window opens on the new draft", () => titleValue() === "第二份");
        expect((await opened.world.drafts())?.drafts.find((draft) => draft.id === second)).toMatchObject({owner: "user"});
    });

    it("点关闭、通知中心里移除：各回告一次 reminder；关掉之后下一份提醒照样发出", async () => {
        const opened = await open();
        await eligible(opened);
        await agentDraft(opened, "sa", "第一份");
        await waitUntil("the reminder is shown", () => entries(opened).length === 1);

        // 用户关掉弹出的那一条（队列的 onDismiss 回告）。
        const popup = opened.notifications.queue.notifications.value[0]!;
        popup.onDismiss?.();
        await waitUntil("the close is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);

        // 服务端据此放行下一条：关掉之后的提醒又发出来；这一次在通知中心里移除。
        const closed = entries(opened)[0]!;
        await agentDraft(opened, "sb", "第二份");
        // 关掉的那条还留在通知中心里；新的提醒来时换掉它（`dismiss`，不再回告）。
        await waitUntil("the next reminder is shown", () => entries(opened).length === 1 && entries(opened)[0]!.id !== closed.id);
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);
        opened.notifications.center.remove(entries(opened)[0]!.id);
        await waitUntil("the removal is reported", () => settledKinds(opened.tap).length === 2);
        expect(settledKinds(opened.tap)).toEqual(["reminder", "reminder"]);
    });
});

describe("回告只发一次", () => {
    it("先关掉弹出的提醒、再在通知中心里点“审阅”：同一条通知只回告一次 reminder", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await eligible(opened);
        const id = await agentDraft(opened, "sa", "引用失联");
        await waitUntil("the reminder is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;

        opened.notifications.queue.notifications.value[0]!.onDismiss?.();
        await waitUntil("the close is reported", () => settledKinds(opened.tap).length === 1);
        // 关掉的那条还留在通知中心里，动作仍可点：这一次打开窗口，但不再回告。
        opened.notifications.center.run(notice.id);
        await waitUntil("the window opens on the draft", () => titleValue() === "引用失联");
        expect((await opened.world.drafts())?.drafts.find((draft) => draft.id === id)).toMatchObject({owner: "user"});
        await flushPromises();
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);
    });
});

describe("回告只发一次（续）", () => {
    it("提醒被通知中心挤出（超过 100 条）：回告一次 reminder，之后再移除、再点动作不重复；下一份提醒照样发出", async () => {
        const opened = await open();
        await eligible(opened);
        await agentDraft(opened, "sa", "第一份");
        await waitUntil("the reminder is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;
        for (let index = 0; index < 100; index += 1) opened.notifications.notify({tone: "info", message: `别的通知 ${String(index)}`});
        expect(entries(opened).some((entry) => entry.id === notice.id)).toBe(false);
        await waitUntil("the eviction is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);
        // 服务端已放行：下一份提醒发出；旧的那条已不在中心，不会再回告。
        await agentDraft(opened, "sb", "第二份");
        await waitUntil("the next reminder is shown", () => entries(opened).some((entry) => entry.message !== undefined && entry.id !== notice.id && String(entry.message).length > 0 && entry.action !== undefined));
        expect(settledKinds(opened.tap)).toEqual(["reminder"]);
    });
});

describe("问题报告的询问（issue-reports.md 输出 9、10、15）", () => {
    /** 真实的 `report_issue` 调用记下一份报告：设置没问过、有待发的、窗口合格，服务端就把询问交给这个窗口。 */
    const report = (opened: Opened, session: string, issue: string): Promise<unknown> => opened.world.callReportTool(session, "nbook.agent.main", {tool: "read", category: "tool", issue});

    it("记下报告：发一条常驻的中性通知，标题问要不要发给开发者，写份数与不带什么，动作“查看”", async () => {
        const opened = await open();
        await eligible(opened);
        await report(opened, "sa", "第一件事");
        await waitUntil("the inquiry is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;
        expect(notice.tone).toBe("neutral");
        expect(text.t(notice.title!)).toBe("要把 Agent 遇到的问题发给开发者吗？");
        expect(text.t(notice.message)).toBe("有 1 份问题报告等你决定，不包含账号、设备或安装标识。");
        expect(text.t(notice.action!.label)).toBe("查看");
        expect(opened.notifications.queue.notifications.value.map((item) => item.duration)).toEqual([0]);
    });

    it("设置在别处回答了：通知被撤回，不回告（不是用户关的）", async () => {
        const opened = await open();
        await eligible(opened);
        await report(opened, "sa", "第一件事");
        await waitUntil("the inquiry is shown", () => entries(opened).length === 1);

        const other = await opened.world.window("w2");
        const answered = await other.issues.answerIssueSetting({value: "never"});
        expect(answered.ok && answered.value.written).toBe(true);
        await waitUntil("the inquiry is withdrawn", () => entries(opened).length === 0);
        expect(opened.notifications.queue.notifications.value).toEqual([]);
        await flushPromises();
        expect(settledKinds(opened.tap)).toEqual([]);
    });

    it("点动作“查看”：打开窗口停在“Agent 遇到的问题”页，通知移除，回告一次 inquiry，设置没有被写", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await eligible(opened);
        await report(opened, "sa", "第一件事");
        await waitUntil("the inquiry is shown", () => entries(opened).length === 1);

        opened.notifications.center.run(entries(opened)[0]!.id);
        await waitUntil("the window opens on the issues tab", () => selectedTab() === "issues");
        expect(entries(opened)).toEqual([]);
        await waitUntil("the settle is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["inquiry"]);
        const status = await (await opened.world.window("w2")).issues.status({});
        expect(status.ok && status.value.setting).toBeNull();
    });

    it("窗口里的“Agent 遇到的问题”页接真实的服务端：列出记下的报告，窗口开着时新记的也进来；点“删除”服务端那份也没了", async () => {
        const opened = await open();
        await mountWindowOverlay(opened);
        await report(opened, "sa", "第一件事");
        await opened.commands.execute(OPEN_FEEDBACK_COMMAND, {tab: "issues"}, {source: "user"});
        await waitUntil("the report is listed", () => document.querySelectorAll("[data-feedback-issue]").length === 1);
        expect(selectedTab()).toBe("issues");
        expect($("[data-feedback-issue]")!.textContent).toContain("第一件事");

        await report(opened, "sb", "第二件事");
        await waitUntil("the new report arrives", () => document.querySelectorAll("[data-feedback-issue]").length === 2);

        $<HTMLButtonElement>("[data-feedback-issue] [data-feedback-issue-delete]")!.click();
        await waitUntil("the row is removed", () => document.querySelectorAll("[data-feedback-issue]").length === 1);
        expect((await opened.world.issues())?.reports).toHaveLength(1);
    });

    it("点关闭：回告一次 inquiry，不写发送设置，报告还在待发", async () => {
        const opened = await open();
        await eligible(opened);
        await report(opened, "sa", "第一件事");
        await waitUntil("the inquiry is shown", () => entries(opened).length === 1);

        opened.notifications.queue.notifications.value[0]!.onDismiss?.();
        await waitUntil("the close is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["inquiry"]);
        const issues = await opened.world.issues();
        expect(issues?.reports.map((item) => item.status)).toEqual(["pending"]);
        const status = await (await opened.world.window("w2")).issues.status({});
        expect(status.ok && status.value.setting).toBeNull();
    });
});

describe("问卷邀请的回告", () => {
    const SURVEY = "winter-2026";
    const listed = (): FeedbackState => ({...initialState("2026-11-01"), list: {surveys: [storedSurvey(SURVEY, NOW + 30 * DAY, {title: "冬季调查"})], skewMs: 0}, lastAutoFetchDay: localDate(NOW)});

    async function invited(opened: Opened): Promise<CenterEntry> {
        await eligible(opened);
        await waitUntil("the invitation is shown", () => entries(opened).length === 1);
        return entries(opened)[0]!;
    }

    it("点动作：回告一次 invite", async () => {
        const opened = await open(listed());
        const entry = await invited(opened);
        opened.notifications.center.run(entry.id);
        await waitUntil("the settle is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["invite"]);
    });

    it("点关闭：回告一次 invite", async () => {
        const opened = await open(listed());
        await invited(opened);
        opened.notifications.queue.notifications.value[0]!.onDismiss?.();
        await waitUntil("the close is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["invite"]);
    });

    it("在通知中心里移除：回告一次 invite", async () => {
        const opened = await open(listed());
        const entry = await invited(opened);
        opened.notifications.center.remove(entry.id);
        await waitUntil("the removal is reported", () => settledKinds(opened.tap).length === 1);
        expect(settledKinds(opened.tap)).toEqual(["invite"]);
    });
});
