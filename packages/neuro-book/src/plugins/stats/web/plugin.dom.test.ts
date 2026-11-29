/**
 * 统计视图的入口（`web/plugin.ts`；docs/specs/stats/local.md 输出 13、14）：页面挂上时读、挂着期间窗口拿到焦点时重读、卸载后不再读；
 * 同一个窗口里在设置的“统计”页清除，页面开着时立即重读，没开着时读数作废，再挂上先写读取中。
 *
 * 接在进程内的真实世界上（`testing/world.ts`：真实的服务端统计与存储，`bun:sqlite` 在这里换成 `node:sqlite`）：窗口装统计的送数端
 * 与视图入口，测试插件扮演编辑器与设置窗口收下页面（`canon/testing/page-stand-in.ts` 与这里的设置页接收者），测试挂上它们。
 * 读了几次在窗口的链路上数请求帧。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "vitest";
import {reactive} from "vue";
import type {Component} from "vue";

import type {ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {SETTINGS_PAGES_POINT} from "nbook/plugins/settings/shared/contracts";
import {pagesPoint} from "nbook/plugins/settings/shared/point";
import type {SettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import SettingsWindow from "nbook/plugins/settings/web/components/SettingsWindow.vue";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {statsReadContract} from "../shared/contracts";
import {STATS_TEXT_NAMESPACE} from "../shared/text";
import {statsWorld} from "../testing/world";
import type {SenderWindow, StatsWorld} from "../testing/world";
import type {StatsRange} from "./dashboard";
import {DASHBOARD_PAGE, STATS_SECTION, statsWindowPlugin} from "./plugin";
import {statsCatalogs} from "./text";

let root = "";
let counter = 0;
let world: StatsWorld | null = null;
const cleanup: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-stats", "view-entry");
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

/** 扮演设置窗口：用产品的 page 分区贡献点（补全与校验同产品）收下实现，只收不画。 */
function settingsStandIn(): {readonly plugin: PluginDefinition; page(id: string): {load(): Promise<Component>}; declaration(id: string): SettingsPageDeclaration} {
    const pages = new Map<string, ContributionHandle<unknown, {load(): Promise<Component>}>>();
    return {
        plugin: {
            id: "test.settings",
            contributionPoints: [pagesPoint],
            entries: [{
                id: "browser", location: "browser", activationEvents: ["onStartup"], receives: [SETTINGS_PAGES_POINT],
                activate: () => ({receivers: {[SETTINGS_PAGES_POINT]: {
                    published: (handle: ContributionHandle<unknown, unknown>) => void pages.set(handle.id, handle as never),
                    revoke: (handle: ContributionHandle<unknown, unknown>) => void pages.delete(handle.id),
                }}}),
            }],
        },
        page: (id) => {
            const handle = pages.get(id);
            if (handle === undefined) throw new Error(`统计没有交设置页 ${id}`);
            return handle.implementation();
        },
        declaration: (id) => {
            const handle = pages.get(id);
            if (handle === undefined) throw new Error(`统计没有交设置页 ${id}`);
            return handle.declaration as SettingsPageDeclaration;
        },
    };
}

async function setup() {
    world = await statsWorld(join(root, `w${String((counter += 1))}`));
    const editor = pageStandIn();
    const settings = settingsStandIn();
    const window: SenderWindow = await world.sender("view", [editor.plugin, settings.plugin], statsWindowPlugin);
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const global = {provide: provideText(engine.port)};

    const dashboard = editor.page<{range: StatsRange}>(DASHBOARD_PAGE);
    const Page = await dashboard.load();
    // 同一个标签的 context 跨挂载保留（编辑器按标签留着它）。
    const context = {recent: [], state: reactive(dashboard.initialState!(undefined))};
    const open = () => {
        const wrapper = mount(Page, {props: {context}, global, attachTo: document.body});
        let mounted = true;
        const close = (): void => {
            if (!mounted) return;
            mounted = false;
            wrapper.unmount();
        };
        cleanup.push(close);
        const state = (): string | undefined => wrapper.find<HTMLElement>("[data-stats-page]").element.dataset["statsState"];
        return {state, close};
    };

    const SettingsPage = await settings.page(STATS_SECTION).load();
    const settingsPage = mount(SettingsPage, {props: {context: {}}, global, attachTo: document.body});
    cleanup.push(() => settingsPage.unmount());
    /** 在设置的“统计”页清除：点“清除…”、在确认框里确认，等行下写已清除。 */
    const clear = async (): Promise<void> => {
        settingsPage.get<HTMLElement>("[data-stats-clear]").element.click();
        await waitUntil("确认框打开", () => document.querySelector("[role='alertdialog']") !== null);
        [...document.querySelectorAll<HTMLElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "清除")!.click();
        await waitUntil("已清除", () => settingsPage.find<HTMLElement>("[data-stats-clear-status='done']").exists());
        await waitUntil("确认框关上", () => document.querySelector("[role='alertdialog']") === null);
    };
    const reads = (): number => window.requests(statsReadContract.id, "range");
    return {open, clear, reads, settingsSection: {declaration: settings.declaration(STATS_SECTION), load: () => settings.page(STATS_SECTION).load()}};
}

describe("统计视图的入口", () => {
    it("挂上时读一次，挂着时窗口拿到焦点再读；卸载之后拿到焦点不读", async () => {
        const {open, reads} = await setup();
        // 激活时不读。
        expect(reads()).toBe(0);

        const first = open();
        await waitUntil("读到", () => first.state() === "ready");
        expect(reads()).toBe(1);

        globalThis.dispatchEvent(new Event("focus"));
        await waitUntil("拿到焦点时重读", () => reads() === 2);
        await flushPromises();
        expect(first.state()).toBe("ready");

        first.close();
        globalThis.dispatchEvent(new Event("focus"));
        // 再挂一次作为同步点：漏撤的监听会在上面那次焦点时先发一次读，这里就多出一次。
        const second = open();
        await waitUntil("再挂上时读到", () => second.state() === "ready" && reads() >= 3);
        await flushPromises();
        expect(reads()).toBe(3);
    });

    it("同一个窗口里清除：页面开着时立即重读；没开着时不读、读数作废，再挂上先写读取中", async () => {
        const {open, clear, reads} = await setup();
        const page = open();
        await waitUntil("读到", () => page.state() === "ready");
        expect(reads()).toBe(1);

        await clear();
        await waitUntil("清除后重读", () => reads() === 2);

        page.close();
        await clear();
        await flushPromises();
        expect(reads()).toBe(2);

        // 挂上的第一帧：作废过的读数是读取中，不先画清除之前的那份。
        const again = open();
        expect(again.state()).toBe("loading");
        await waitUntil("重读后读到", () => again.state() === "ready");
        expect(reads()).toBe(3);
    });

    it("设置的“统计”页只在用户层：用户层画出清除，切到本作品层不画，左栏那一项写不可用，切回来又画出", async () => {
        const {settingsSection} = await setup();
        // 真实的设置窗口、绑定了作品（有“用户 | 本作品”两个标签），页面是统计交出的真实页面。
        const host = createSettingsHost({settings: [], sections: [{id: STATS_SECTION, plugin: STATS_SECTION, kind: "page", declaration: settingsSection.declaration}], project: {}, notify: () => undefined, report: () => undefined});
        cleanup.push(() => host.dispose());
        host.publish(STATS_SECTION, settingsSection.load);
        host.window.openWindow({section: STATS_SECTION});
        const shown = mount(SettingsWindow, {props: {window: host.window}, global: {provide: provideText(host.text)}, attachTo: document.body});
        cleanup.push(() => shown.unmount());
        const clearButton = (): HTMLElement | null => document.body.querySelector<HTMLElement>(`[data-settings-section="${STATS_SECTION}"] [data-stats-clear]`);
        const navItem = (): HTMLElement | null => document.body.querySelector<HTMLElement>(`[data-settings-nav="${STATS_SECTION}"]`);
        await waitUntil("用户层画出清除", () => clearButton() !== null);
        expect(navItem()?.getAttribute("aria-disabled")).toBeNull();

        host.window.setLayer("project");
        await waitUntil("本作品层不画清除", () => clearButton() === null);
        expect(host.window.nav.value.flatMap((group) => group.items).find((item) => item.id === STATS_SECTION)?.unavailable).not.toBeNull();

        host.window.setLayer("user");
        await waitUntil("回到用户层又画出清除", () => clearButton() !== null);
    });
});
