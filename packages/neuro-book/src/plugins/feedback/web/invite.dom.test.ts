/**
 * 工作台页里的问卷（`web/invite.ts`；docs/specs/feedback/surveys.md 输出 5、7，计划 3.6 的前台报告）：前台报告的时机与节流、报不出去时
 * 输入留给下一次，邀请的通知，点“参加”之后读状态再决定打不打开。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端问卷、遥测、存储与设置，`bun:sqlite` 在这里换成 `node:sqlite`）。收件端
 * 起不来（它用 `Bun.serve`），清单由 `stateBeforeStart` 备好，当天已经自动取过、不再取；收件地址指向一个没人听的端口，所以联网的前提
 * 成立、提交会以“待发送”收场。窗口装问卷的窗口定义，另装两个测试插件：以 `nbook.workbench` 的身份提供真实的 `createNotifications`，
 * 以及收下浮层的 `pageStandIn`（产品里工作台收下它、挂在页面根上；这里测试自己挂）。前台报告在窗口的链路上数请求帧
 * （`files/testing/tap.ts`）；事件发在 happy-dom 的文档与窗口上，时间走场地的手动时钟。
 *
 * 入口停下时摘掉监听与计时器这一条没有黑盒用例：停下之后入口的远程调用到不了链路、也不记诊断，摘没摘掉从外面看不出来，只靠
 * `invite.ts` 的 `onStop`（同遥测 `presence.dom.test.ts` 的说明）。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import type {PageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import type {WorldWindow} from "nbook/plugins/settings/testing/world";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import type {CenterEntry, WindowNotifications} from "nbook/plugins/workbench/web/notifications";
import {localDate} from "nbook/shared/local-date";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {initialState} from "../backend/state";
import {descriptor} from "../plugin";
import {feedbackContract} from "../shared/contracts";
import type {FeedbackState, PresenceReport} from "../shared/contracts";
import {DAY, rawAnswer, storedSurvey} from "../testing/samples";
import {feedbackWorld} from "../testing/world";
import type {FeedbackWorld} from "../testing/world";
import {PRESENCE_INTERVAL_MS} from "./invite";
import {feedbackWindowPlugin} from "./plugin";
import {feedbackCatalogs} from "./text";

const NOW = new Date(2026, 11, 1, 12, 0, 0).getTime();
const SURVEY = "winter-2026";
/** 没人听的端口：联网的前提成立（有收件地址），请求都连不上。 */
const NOBODY = "http://127.0.0.1:9";

let root = "";
let counter = 0;
let world: FeedbackWorld | null = null;
const cleanup: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "invite");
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

/** 更早的运行取到过一份合适的问卷，今天已经自动取过。 */
function listed(): FeedbackState {
    return {...initialState("2026-11-01"), list: {surveys: [storedSurvey(SURVEY, NOW + 30 * DAY, {title: "冬季调查"})], skewMs: 0}, lastAutoFetchDay: localDate(NOW)};
}

interface Opened {
    readonly world: FeedbackWorld;
    readonly clock: ManualClock;
    readonly window: WorldWindow;
    readonly tap: LinkTap;
    readonly notifications: WindowNotifications;
    readonly stand: PageStandIn;
}

const text = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});

async function open(state: FeedbackState = listed()): Promise<Opened> {
    const clock = new ManualClock();
    clock.advance(NOW);
    counter += 1;
    world = await feedbackWorld(join(root, `app-${String(counter)}`), clock, {params: {origin: NOBODY}, stateBeforeStart: state});
    const notifications = createNotifications(() => undefined, text, () => clock.now());
    cleanup.push(() => notifications.dispose());
    const workbench: PluginDefinition = {id: "nbook.workbench", entries: [defineEntry({id: "notifications", location: "browser", activationEvents: ["onStartup"], provides: [notificationsKey], activate: () => ({services: [provideService(notificationsKey, notifications)]})})]};
    const stand = pageStandIn();
    const tap = createLinkTap();
    const window = await world.telemetry.settings.window("w1", [workbench, stand.plugin, definitionAt("browser", descriptor, feedbackWindowPlugin)], {bound: false, wrapLink: tap.wrap});
    return {world, clock, window, tap, notifications, stand};
}

const reports = (tap: LinkTap): PresenceReport[] => tap.requests.filter((request) => request.contract === feedbackContract.id && request.method === "reportPresence").map((request) => request.input as PresenceReport);
const entries = (opened: Opened): readonly CenterEntry[] => opened.notifications.center.entries.value;
const windowEvents = (opened: Opened, event: string) => opened.world.telemetry.settings.diagnostics("w1").query({}).records.filter((record) => record.event === event);

function pointerDown(): void {
    document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
}

function keyDown(): void {
    document.body.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
}

function focusWindow(): void {
    window.dispatchEvent(new FocusEvent("focus"));
}

/** 挂上浮层（产品里工作台挂在页面根上），交回作答对话框的面板。 */
async function mountOverlay(opened: Opened): Promise<() => HTMLElement | null> {
    const component = await opened.stand.overlay("nbook.feedback.survey").load();
    const wrapper = mount(component, {global: {provide: provideText(text)}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    return () => document.querySelector<HTMLElement>("[data-feedback-dialog]");
}

/** 按下指针（有过真实输入），等服务端把邀请交给这个窗口、通知发出来。 */
async function invited(opened: Opened): Promise<CenterEntry> {
    await waitUntil("the first presence report is sent", () => reports(opened.tap).length >= 1);
    pointerDown();
    await waitUntil("the invitation is shown", () => entries(opened).length === 1);
    return entries(opened)[0]!;
}

describe("前台报告（计划 3.6）", () => {
    it("启动时报一次；指针按下报出有过输入；一分钟内的输入只记下，随下一次报告带上；前台时每 60 秒续报，续报不造输入", async () => {
        const {clock, tap} = await open(initialState("2026-11-01"));
        await waitUntil("the first presence report is sent", () => reports(tap).length === 1);
        expect(reports(tap)).toEqual([{foreground: true, input: false}]);

        pointerDown();
        await waitUntil("the input is reported", () => reports(tap).length === 2);
        expect(reports(tap)[1]).toEqual({foreground: true, input: true});

        // 一分钟以内：按键被节流，不另报。
        clock.advance(1_000);
        keyDown();
        // 窗口拿到焦点时照报，带上被节流掉的那次输入。
        focusWindow();
        await waitUntil("the focus change is reported", () => reports(tap).length >= 3);
        await flushPromises();
        expect(reports(tap).slice(2)).toEqual([{foreground: true, input: true}]);

        // 满 60 秒（从启动算）续报一次，没有新的输入。
        clock.advance(PRESENCE_INTERVAL_MS - 1_000);
        await waitUntil("the renewal is reported", () => reports(tap).length === 4);
        expect(reports(tap)[3]).toEqual({foreground: true, input: false});
        clock.advance(PRESENCE_INTERVAL_MS);
        await waitUntil("the next renewal is reported", () => reports(tap).length === 5);
        expect(reports(tap)).toHaveLength(5);
    });

    it("报不出去时输入留给下一次；连不上时同一个失败只记一条诊断；接回之后带着那次输入报出", async () => {
        const opened = await open(initialState("2026-11-01"));
        const {clock, tap, window: link} = opened;
        await waitUntil("the first presence report is sent", () => reports(tap).length === 1);
        link.disconnect();

        const failures = (): unknown[] => windowEvents(opened, "feedback.presence-failed").map((record) => (record.data as {readonly failure?: unknown} | undefined)?.failure);
        pointerDown();
        // 链路刚断时那次以“结果不明”失败，之后的以“不可用”失败：失败码换了各记一条。
        await waitUntil("the first failure is recorded", () => failures().length === 1);
        focusWindow();
        await waitUntil("the offline failure is recorded", () => failures().includes("unavailable"));
        const recorded = failures().length;
        // 之后同一个失败码的不再记。
        clock.advance(PRESENCE_INTERVAL_MS);
        focusWindow();
        clock.advance(PRESENCE_INTERVAL_MS);
        await flushPromises();
        expect(failures()).toHaveLength(recorded);

        await link.reconnect();
        const sent = reports(tap).length;
        focusWindow();
        await waitUntil("the carried input is reported", () => reports(tap).length > sent);
        expect(reports(tap).at(-1)).toEqual({foreground: true, input: true});
    });
});

describe("邀请（输出 5、7）", () => {
    it("服务端把邀请交给这个窗口：发一条常驻的中性通知，标题是问卷名，写题数，动作是“参加”", async () => {
        const opened = await open();
        const entry = await invited(opened);
        expect(entry.tone).toBe("neutral");
        expect(entry.title).toBe("冬季调查");
        expect(text.t(entry.message)).toBe("4 道题，不包含账号、设备或安装标识。");
        expect(text.t(entry.action!.label)).toBe("参加");
        // 常驻：弹出的那一条没有自动消失的时长。
        expect(opened.notifications.queue.notifications.value.map((item) => item.duration)).toEqual([0]);
    });

    it("点“参加”：读到问卷还能作答，打开作答对话框", async () => {
        const opened = await open();
        const dialog = await mountOverlay(opened);
        const entry = await invited(opened);
        expect(dialog()).toBeNull();
        opened.notifications.center.run(entry.id);
        await waitUntil("the dialog opens", () => dialog()?.getAttribute("data-feedback-dialog") === "answer");
        expect(dialog()!.textContent).toContain("冬季调查");
        expect(entries(opened)).toEqual([]);
    });

    it("点“参加”时问卷已经交过（别的窗口里）：不打开，发一条不常驻的通知说明", async () => {
        const opened = await open();
        const dialog = await mountOverlay(opened);
        const entry = await invited(opened);
        // 别的窗口交了：收件端连不上，以“待发送”收场，这份不再能作答。
        const other = await opened.world.window("w2");
        const submitted = await other.remote.submit({surveyId: SURVEY, rawBody: rawAnswer(SURVEY)});
        expect(submitted.ok && submitted.value.outcome).toBe("pending");

        opened.notifications.center.run(entry.id);
        await waitUntil("the notice is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;
        expect(notice.tone).toBe("info");
        expect(text.t(notice.message)).toBe("这份问卷已经不能作答");
        expect(notice.action).toBeUndefined();
        expect(opened.notifications.queue.notifications.value[0]!.duration).toBeGreaterThan(0);
        await flushPromises();
        expect(dialog()).toBeNull();
    });

    it("点“参加”时读不到状态：不打开，发一条不常驻的通知说明", async () => {
        const opened = await open();
        const dialog = await mountOverlay(opened);
        const entry = await invited(opened);
        opened.window.disconnect();

        opened.notifications.center.run(entry.id);
        await waitUntil("the notice is shown", () => entries(opened).length === 1);
        const notice = entries(opened)[0]!;
        expect(notice.tone).toBe("info");
        expect(text.t(notice.message)).toBe("暂时打不开问卷");
        expect(opened.notifications.queue.notifications.value[0]!.duration).toBeGreaterThan(0);
        await flushPromises();
        expect(dialog()).toBeNull();
    });
});
