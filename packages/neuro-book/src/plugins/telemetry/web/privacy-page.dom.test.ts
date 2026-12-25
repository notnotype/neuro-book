/**
 * “隐私”页的宿主（`web/privacy-page.ts`；docs/specs/telemetry/client.md 输出 13、16）：挂上时读 `status()` 与 `preview()`；窗口拿到焦点、
 * 收到 `changed` 时重读 `status()`，“下一份将要发送的内容”展开着时连 `preview()` 一起，收着时不读它；几次预览交叠时只收最后发出的那次，
 * 状态的读与 `changed` 交错时只收最后到的那份（先发的读晚到不盖掉）；读不到时写“读不到”。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端遥测、存储与设置；地址为空，所以开着时预览是“下次启动后才有”）：窗口装
 * 遥测的窗口定义，激活“隐私”页的入口、经设置窗口的数据来源取到页面（产品里设置窗口做的那两步），测试挂上它。读了几次在窗口的
 * 链路上数请求帧（`files/testing/tap.ts`）。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";
import {ref} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {settingsWindowSourceKey} from "nbook/plugins/settings/web/window-source";
import type {SettingsWindowSource} from "nbook/plugins/settings/web/window-source";
import type {WorldWindow} from "nbook/plugins/settings/testing/world";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {descriptor} from "../plugin";
import {TELEMETRY_SECTION, telemetryContract} from "../shared/contracts";
import {NOTICE, telemetryWorld} from "../testing/world";
import type {TelemetryWorld} from "../testing/world";
import {telemetryWindowPlugin} from "./plugin";
import {telemetryCatalogs} from "./text";

let root = "";
let counter = 0;
let world: TelemetryWorld | null = null;
const cleanup: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "privacy-host");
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

interface Opened {
    readonly world: TelemetryWorld;
    readonly window: WorldWindow;
    readonly tap: LinkTap;
    /** 页面挂上之前窗口已经发出的读：告知入口激活时读一次 `status()`，页面的读从这之后数。 */
    readonly before: {readonly status: number; readonly preview: number};
}

async function open(): Promise<Opened> {
    const clock = new ManualClock();
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    counter += 1;
    world = await telemetryWorld(join(root, `app-${String(counter)}`), clock, {noticeBeforeStart: NOTICE});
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
    const window = await world.settings.window("w1", [definitionAt("browser", descriptor, telemetryWindowPlugin)], {bound: false, wrapLink: tap.wrap, settingsEntries: [probe]});
    const found = source as SettingsWindowSource | null;
    if (found === null) throw new Error("the probe entry did not get the settings window source");
    // 产品里设置窗口显示这一页时按需激活（`onSettingsPage:nbook.telemetry`）；场地的窗口没有窗口插件服务、触发不了激活事件，这里直接激活
    // 入口，交付与加载照走设置窗口的数据来源。
    const activated = await window.app.plugins.activate({plugin: descriptor.id, entry: "privacy"});
    if (activated.status !== "activated") throw new Error(`the privacy entry did not activate: ${JSON.stringify(activated)}`);
    await waitUntil("the privacy page is delivered", () => found.delivery(TELEMETRY_SECTION).kind === "available");
    const loaded = await found.load(TELEMETRY_SECTION);
    if (loaded.status !== "loaded") throw new Error(`the privacy page did not load: ${loaded.status}`);

    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    engine.register("nbook.telemetry", telemetryCatalogs.catalogs, telemetryCatalogs.source);
    const context: SettingsPageContext = {
        id: TELEMETRY_SECTION,
        layer: ref("user"),
        projectTitle: ref(null),
        writable: ref(true),
        options: found.options(),
        dirty: () => undefined,
        reportWriteFailure: () => undefined,
        focus: ref(null),
        takeFocus: () => null, leave: () => undefined,
    };
    await waitUntil("the notice entry has read the status", () => reads(tap, "status") >= 1);
    const before = {status: reads(tap, "status"), preview: reads(tap, "preview")};
    const wrapper = mount(loaded.component, {props: {context}, global: {provide: provideText(engine.port)}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    return {world, window, tap, before};
}

const reads = (tap: LinkTap, method: "status" | "preview"): number => tap.requests.filter((request) => request.contract === telemetryContract.id && request.method === method).length;
const next = (): string | undefined => document.querySelector<HTMLElement>("[data-telemetry-next]")?.dataset.telemetryNext;
const lastSent = (): string | undefined => document.querySelector<HTMLElement>("[data-telemetry-last-sent]")?.dataset.telemetryLastSent;
const previewButton = (): HTMLElement => document.querySelector<HTMLElement>("[data-telemetry-preview]")!;
const expanded = (): boolean => previewButton().getAttribute("aria-expanded") === "true";
const focusWindow = (): void => void globalThis.dispatchEvent(new Event("focus"));

describe("“隐私”页的宿主（client.md 输出 13、16）", () => {
    it("挂上时读状态与下一份；展开着时焦点与 changed 连下一份一起重读，收着时只读状态", async () => {
        const {world, tap, before} = await open();
        const status = (): number => reads(tap, "status") - before.status;
        const preview = (): number => reads(tap, "preview") - before.preview;
        await waitUntil("the page reads status and preview on mount", () => status() === 1 && preview() === 1);
        await waitUntil("the last-sent row is filled", () => lastSent() === "never");

        previewButton().click();
        await waitUntil("expanding reads the preview", () => preview() === 2);
        await waitUntil("the preview state is shown", () => next() === "next-run");

        focusWindow();
        await waitUntil("focus re-reads both while expanded", () => status() === 2 && preview() === 3);

        // 服务端推 changed：基础统计关了，下一份随之变成“已关闭”，不刷新。
        await world.setSetting("basic", false);
        await waitUntil("changed re-reads the preview", () => next() === "off");
        expect(lastSent()).toBe("off");

        previewButton().click();
        await waitUntil("collapsed", () => !expanded());
        const previews = reads(tap, "preview");
        const statuses = reads(tap, "status");
        focusWindow();
        await waitUntil("focus re-reads the status", () => reads(tap, "status") === statuses + 1);
        await world.setSetting("basic", true);
        await waitUntil("changed reaches the page", () => lastSent() === "never");
        await flushPromises();
        expect(reads(tap, "preview")).toBe(previews);
    });

    it("几次预览交叠：先发的晚到也不盖掉后发的", async () => {
        const {world, tap} = await open();
        await waitUntil("mounted reads settle", () => lastSent() === "never");
        previewButton().click();
        await waitUntil("the preview state is shown", () => next() === "next-run");

        const held = tap.hold((request) => request.contract === telemetryContract.id && request.method === "preview");
        focusWindow();
        // 等扣住的回复到了窗口这一端：那次读已经在服务端读完（读到的是“下次启动后才有”）。
        await held.arrived;
        // 先发的那次（下次启动后才有）扣着；关掉基础统计，changed 触发的后一次读到“已关闭”。
        await world.setSetting("basic", false);
        await waitUntil("the later read is shown", () => next() === "off");
        // 交付是同步的：`release` 返回时回复已交给窗口的远程节点，等调用方的 Promise 链走完、页面重画。
        held.release();
        await flushPromises();
        expect(next()).toBe("off");
    });

    it("状态的读晚于 changed 到：先发的读不盖掉之后收到的状态", async () => {
        const {world, tap} = await open();
        await waitUntil("mounted reads settle", () => lastSent() === "never");
        const held = tap.hold((request) => request.contract === telemetryContract.id && request.method === "status");
        focusWindow();
        // 扣住的那次在服务端已经读完（读到的是“从未发送”）；之后关掉基础统计，changed 带来“已关闭”。
        await held.arrived;
        await world.setSetting("basic", false);
        await waitUntil("changed reaches the page", () => lastSent() === "off");
        held.release();
        await flushPromises();
        expect(lastSent()).toBe("off");
    });

    it("读不到状态：“最近一次发送”写“读不到”", async () => {
        const {window, tap, before} = await open();
        await waitUntil("mounted reads settle", () => lastSent() === "never" && reads(tap, "status") - before.status === 1);
        window.disconnect();
        focusWindow();
        await waitUntil("the failure is shown", () => lastSent() === "unreadable");
        expect(document.querySelector("[data-telemetry-last-sent]")?.textContent).toBe("读不到");
    });

    it("读不到下一份：展开后写“读不到”", async () => {
        const {window, tap, before} = await open();
        await waitUntil("mounted reads settle", () => lastSent() === "never" && reads(tap, "preview") - before.preview === 1);
        window.disconnect();
        previewButton().click();
        await waitUntil("the failure is shown", () => next() === "unreadable");
        expect(document.querySelector("[data-telemetry-next]")?.textContent).toContain("读不到");
    });
});
