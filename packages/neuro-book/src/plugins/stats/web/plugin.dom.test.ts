/**
 * 统计视图的入口（`web/plugin.ts`；docs/specs/stats/local.md 输出 13、14）：页面挂上时读、挂着期间窗口拿到焦点时重读、卸载后不再读；
 * 设置里的“我写了多少”挂上时也读，在那里清除成功后重读。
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

    const reads = (): number => window.requests(statsReadContract.id, "range");
    const SettingsPage = await settings.page(STATS_SECTION).load();
    /** 打开设置里的“我写了多少”（挂上读一次），点“清除全部统计…”、在确认框里确认，等按钮旁写已清除，再关上设置。 */
    const clear = async (): Promise<void> => {
        const before = reads();
        const settingsPage = mount(SettingsPage, {props: {context: {}}, global, attachTo: document.body});
        cleanup.push(() => settingsPage.unmount());
        await waitUntil("设置页挂上时读一次", () => reads() === before + 1);
        settingsPage.get<HTMLElement>("[data-stats-clear]").element.click();
        await waitUntil("确认框打开", () => document.querySelector("[role='alertdialog']") !== null);
        [...document.querySelectorAll<HTMLElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "清除")!.click();
        await waitUntil("已清除", () => settingsPage.find<HTMLElement>("[data-stats-clear-status='done']").exists());
        await waitUntil("确认框关上", () => document.querySelector("[role='alertdialog']") === null);
        await waitUntil("清除后重读一次", () => reads() === before + 2);
        settingsPage.unmount();
    };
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

    it("设置里的“我写了多少”挂上时读一次，清除成功后重读一次；统计视图开着没开着都一样，两处用同一份读数、不各读一遍", async () => {
        const {open, clear, reads} = await setup();
        const page = open();
        await waitUntil("读到", () => page.state() === "ready");
        expect(reads()).toBe(1);

        await clear();
        await flushPromises();
        expect(page.state()).toBe("ready");
        expect(reads()).toBe(3);

        page.close();
        await clear();
        await flushPromises();
        expect(reads()).toBe(5);
    });

    it("设置的“统计”页只有所有作品共用的一份：看着一本书时照样画、整块拨不动、写明共用，切回来又能用", async () => {
        const {settingsSection} = await setup();
        // 真实的设置窗口、绑定了作品（有“所有作品 | 本作品”两块），页面是统计交出的真实页面。
        const host = createSettingsHost({settings: [], sections: [{id: STATS_SECTION, plugin: STATS_SECTION, kind: "page", declaration: settingsSection.declaration}], project: {}, notify: () => undefined, report: () => undefined});
        cleanup.push(() => host.dispose());
        host.publish(STATS_SECTION, settingsSection.load);
        host.window.openWindow({section: STATS_SECTION});
        const shown = mount(SettingsWindow, {props: {window: host.window}, global: {provide: provideText(host.text)}, attachTo: document.body});
        cleanup.push(() => shown.unmount());
        const clearButton = (): HTMLElement | null => document.body.querySelector<HTMLElement>(`[data-settings-section="${STATS_SECTION}"] [data-stats-clear]`);
        const usable = (): boolean => clearButton() !== null && clearButton()?.closest("[inert]") === null;
        await waitUntil("所有作品的范围里画出清除、能点", usable);

        host.window.setLayer("project");
        await waitUntil("看着一本书时拨不动", () => clearButton() !== null && !usable());
        expect(document.body.querySelector("[data-settings-place-notice]")).not.toBeNull();

        host.window.setLayer("user");
        await waitUntil("切回来又能点", usable);
        expect(document.body.querySelector("[data-settings-place-notice]")).toBeNull();
    });
});
