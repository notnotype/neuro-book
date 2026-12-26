/**
 * 设置窗口“问卷”页的宿主（`web/settings-page.ts`；docs/specs/feedback/surveys.md 输出 6、7、12）：收到 `changed` 时按推来的状态重画，
 * 不另读；“取消发送”回“不能取消”时重读一次；行上的“参加”先读状态，问卷已经不能作答时不打开、发通知说明。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端问卷、遥测、存储与设置）。收件端起不来（它用 `Bun.serve`），清单与待发的
 * 答卷由 `stateBeforeStart` 备好；收件地址指向没人听的端口，手动取清单失败、列表照旧。“共用记录的别的进程写的”用场地的
 * `writeState`：入口下一次读记录才看到，不推 `changed`。窗口装问卷的窗口定义与以 `nbook.workbench` 身份提供的真实
 * `createNotifications`，激活“问卷”页的入口、经设置窗口的数据来源取到页面（产品里设置窗口做的那两步，同遥测 `privacy-page.dom.test.ts`），
 * 测试挂上它。读了几次在窗口的链路上数请求帧（`files/testing/tap.ts`）。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";
import {ref} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import type {WorldWindow} from "nbook/plugins/settings/testing/world";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {settingsWindowSourceKey} from "nbook/plugins/settings/web/window-source";
import type {SettingsWindowSource} from "nbook/plugins/settings/web/window-source";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";
import type {WindowNotifications} from "nbook/plugins/workbench/web/notifications";
import {localDate} from "nbook/shared/local-date";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {initialState, withMark} from "../backend/state";
import {descriptor} from "../plugin";
import {FEEDBACK_SECTION, feedbackContract} from "../shared/contracts";
import type {FeedbackState} from "../shared/contracts";
import {DAY, rawAnswer, storedSurvey} from "../testing/samples";
import {feedbackWorld} from "../testing/world";
import type {FeedbackWorld} from "../testing/world";
import {feedbackWindowPlugin} from "./plugin";
import {surveysPageEntry} from "./settings-page";
import {feedbackCatalogs} from "./text";

const NOW = new Date(2026, 11, 1, 12, 0, 0).getTime();
const OPEN = "winter-2026";
const WAITING = "autumn-2026";
/** 没人听的端口：联网的前提成立（有收件地址），请求都连不上。 */
const NOBODY = "http://127.0.0.1:9";

let root = "";
let counter = 0;
let world: FeedbackWorld | null = null;
const cleanup: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-feedback", "surveys-page");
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

/**
 * 更早的运行取到过两份问卷，今天已经自动取过：一份可以作答；另一份交过、答卷还在等着发（能取消）。等着发的那份带着限流给的下一次
 * 时刻，这次运行里不会去发，状态不在测试背后变。
 */
function seeded(): FeedbackState {
    const surveys = [storedSurvey(OPEN, NOW + 30 * DAY, {title: "冬季调查"}), storedSurvey(WAITING, NOW + 30 * DAY, {title: "秋季调查"})];
    return {
        ...initialState("2026-11-01"),
        list: {surveys, skewMs: 0},
        lastAutoFetchDay: localDate(NOW),
        pending: [{surveyId: WAITING, title: "秋季调查", responseId: "r-1", body: rawAnswer(WAITING), storedAt: NOW - DAY, sentEver: false, attempt: false, retryAfter: NOW + 30 * DAY}],
    };
}

interface Opened {
    readonly world: FeedbackWorld;
    readonly window: WorldWindow;
    /** 页面交给设置窗口的写入失败：项名与原因。 */
    readonly writeFailures: ReadonlyArray<{readonly subject: string; readonly reason: string}>;
    readonly tap: LinkTap;
    readonly notifications: WindowNotifications;
}

const text = testTextPort("zh-CN", {"nbook.feedback": feedbackCatalogs, "nbook.settings": settingsCatalogs});

async function open(): Promise<Opened> {
    const clock = new ManualClock();
    clock.advance(NOW);
    counter += 1;
    world = await feedbackWorld(join(root, `app-${String(counter)}`), clock, {params: {origin: NOBODY}, stateBeforeStart: seeded()});
    const notifications = createNotifications(() => undefined, text, () => clock.now());
    cleanup.push(() => notifications.dispose());
    const workbench: PluginDefinition = {id: "nbook.workbench", entries: [defineEntry({id: "notifications", location: "browser", activationEvents: ["onStartup"], provides: [notificationsKey], activate: () => ({services: [provideService(notificationsKey, notifications)]})})]};
    const tap = createLinkTap();
    let source: SettingsWindowSource | null = null;
    // 同属 `nbook.settings` 的探针入口：取窗口的数据来源（产品里是设置窗口的入口）。
    const probe = defineEntry({
        id: "test-window",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: settingsWindowSourceKey}],
        activate: (context) => {
            source = context.services.require(settingsWindowSourceKey);
            return {};
        },
    });
    const window = await world.telemetry.settings.window("w1", [workbench, definitionAt("browser", descriptor, feedbackWindowPlugin)], {bound: false, wrapLink: tap.wrap, settingsEntries: [probe]});
    const found = source as SettingsWindowSource | null;
    if (found === null) throw new Error("the probe entry did not get the settings window source");
    // 产品里设置窗口显示这一页时按需激活（`onSettingsPage:nbook.feedback`）；场地的窗口触发不了激活事件，这里直接激活入口，交付与加载
    // 照走设置窗口的数据来源。
    const activated = await window.app.plugins.activate({plugin: descriptor.id, entry: "surveys-page"});
    if (activated.status !== "activated") throw new Error(`the surveys page entry did not activate: ${JSON.stringify(activated)}`);
    await waitUntil("the surveys page is delivered", () => found.delivery(FEEDBACK_SECTION).kind === "available");
    const loaded = await found.load(FEEDBACK_SECTION);
    if (loaded.status !== "loaded") throw new Error(`the surveys page did not load: ${loaded.status}`);

    const writeFailures: Array<{readonly subject: string; readonly reason: string}> = [];
    const context: SettingsPageContext = {
        id: FEEDBACK_SECTION,
        layer: ref("user"),
        projectTitle: ref(null),
        writable: ref(true),
        options: found.options(),
        dirty: () => undefined,
        reportWriteFailure: (subject, failure) => void writeFailures.push({subject, reason: failure.reason}),
        focus: ref(null),
        takeFocus: () => null, leave: () => undefined,
    };
    const wrapper = mount(loaded.component, {props: {context}, global: {provide: provideText(text)}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    // 挂上时先读状态、再手动取一次清单：取不到，列表照旧、标出“暂时取不到新的问卷”。两次的回复都收下之后才开始。
    await waitUntil("the mounted reads settle", () => document.querySelector("[data-feedback-notice='stale']") !== null && row(OPEN) !== null);
    return {world, window, writeFailures, tap, notifications};
}

const reads = (tap: LinkTap): number => tap.requests.filter((request) => request.contract === feedbackContract.id && (request.method === "state" || request.method === "refresh")).length;
const row = (surveyId: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-feedback-survey='${surveyId}']`);
const button = (container: HTMLElement, label: string): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-feedback-dialog]");

describe("设置页的页名（surveys.md 输出 6）", () => {
    it("“统计与隐私”页里这一组叫“问卷与反馈”", () => {
        const declaration = surveysPageEntry.contributions?.[0]?.declaration as {readonly title: Parameters<typeof text.t>[0]} | undefined;
        expect(declaration).toBeDefined();
        expect(text.t(declaration!.title)).toBe("问卷与反馈");
    });
});

describe("“问卷”页的宿主", () => {
    it("别的窗口交了答卷：按 changed 推来的状态重画那一行，不另读", async () => {
        const {world: opened, tap} = await open();
        expect(row(OPEN)!.dataset.state).toBe("open");
        const before = reads(tap);

        const other = await opened.window("w2");
        const submitted = await other.remote.submit({surveyId: OPEN, rawBody: rawAnswer(OPEN)});
        expect(submitted.ok && submitted.value.outcome).toBe("pending");
        await waitUntil("the row follows the push", () => row(OPEN)?.dataset.state === "pending");
        expect(reads(tap)).toBe(before);
    });

    it("“取消发送”回“不能取消”（别的进程已经发出过）：重读一次，行尾跟上、不再能取消", async () => {
        const {world: opened, tap} = await open();
        expect(row(WAITING)!.querySelector("[data-feedback-cancel]")).not.toBeNull();
        await opened.writeState((state) => ({...state, pending: state.pending.map((item) => ({...item, sentEver: true}))}));
        const before = reads(tap);

        row(WAITING)!.querySelector<HTMLButtonElement>("[data-feedback-cancel]")!.click();
        await waitUntil("the page reads the state again", () => reads(tap) === before + 1);
        await waitUntil("the cancel button goes away", () => row(WAITING)?.querySelector("[data-feedback-cancel]") === null);
        expect(row(WAITING)!.dataset.state).toBe("pending");
        expect((await opened.state())?.pending.map((item) => item.surveyId)).toEqual([WAITING]);
    });

    it("“参加”：读到还能作答就打开作答对话框", async () => {
        await open();
        button(row(OPEN)!, "参加")!.click();
        await waitUntil("the dialog opens", () => dialog()?.getAttribute("data-feedback-dialog") === "answer");
        expect(dialog()!.textContent).toContain("冬季调查");
    });

    it("“参加”时这份已经交过（别的进程写的，列表还没跟上）：不打开，发一条不常驻的通知说明，行跟上读到的状态", async () => {
        const {world: opened, notifications} = await open();
        await opened.writeState((state) => withMark(state, OPEN, "submitted"));
        button(row(OPEN)!, "参加")!.click();

        await waitUntil("the notice is shown", () => notifications.center.entries.value.length === 1);
        const notice = notifications.center.entries.value[0]!;
        expect(notice.tone).toBe("info");
        expect(text.t(notice.message)).toBe("这份问卷已经不能作答");
        expect(notifications.queue.notifications.value[0]!.duration).toBeGreaterThan(0);
        await waitUntil("the row follows the read", () => row(OPEN)?.dataset.state === "done");
        await flushPromises();
        expect(dialog()).toBeNull();
    });
    describe("发送设置行（issue-reports.md 输出 8、10）", () => {
        const issueRow = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-feedback-issue-setting]");
        const radios = (): HTMLButtonElement[] => [...(issueRow()?.querySelectorAll<HTMLButtonElement>("button[role='radio']") ?? [])];
        const selected = (): string[] => radios().filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent?.trim() ?? "");

        it("读到服务端的设置：没回答时两项都不选；选一项写服务端的设置，反馈窗口那边（另一个窗口）随之看到", async () => {
            const {world: opened} = await open();
            await waitUntil("the issue setting is read", () => issueRow()?.getAttribute("data-feedback-issue-setting") === "unasked");
            expect(radios().map((item) => item.textContent?.trim())).toEqual(["自动发给开发者", "不发"]);
            expect(selected()).toEqual([]);

            radios()[0]!.click();
            await waitUntil("the row selects auto-send", () => selected().join() === "自动发给开发者");
            const other = await opened.window("w2");
            const status = await other.issues.status({});
            expect(status.ok && status.value.setting).toBe("auto");
        });

        it("回答没写到服务端（链路断了）：选中项不动，交给设置窗口一条写入失败，项名是“Agent 碰到问题时”", async () => {
            const {window: link, writeFailures} = await open();
            await waitUntil("the issue setting is read", () => issueRow()?.getAttribute("data-feedback-issue-setting") === "unasked");
            link.disconnect();
            radios()[0]!.click();
            await waitUntil("the failure is reported", () => writeFailures.length === 1);
            expect(writeFailures[0]).toEqual({subject: "Agent 碰到问题时", reason: "没能保存，稍后再试"});
            expect(selected()).toEqual([]);
        });

        it("设置在别处（反馈窗口的询问页）回答了：这一行随之选中", async () => {
            const {world: opened} = await open();
            await waitUntil("the issue setting is read", () => issueRow()?.getAttribute("data-feedback-issue-setting") === "unasked");
            const other = await opened.window("w2");
            const answered = await other.issues.answerIssueSetting({value: "never"});
            expect(answered.ok && answered.value.written).toBe(true);
            await waitUntil("the row follows", () => selected().join() === "不发");
        });
    });
});
