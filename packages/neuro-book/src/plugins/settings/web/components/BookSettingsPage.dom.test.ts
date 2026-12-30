/**
 * BookSettingsPage（同名 .md，docs/specs/settings/settings-window.md 的“单独设置页”）：只列所有作品与单本书都能设的项，另设的写在最上面，
 * 还原只删这本书的值。窗口模型与配置服务是产品里那一份，各层在内存里。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {Type} from "typebox";
import {afterEach, describe, expect, it, vi} from "vitest";

import {createTestBookPageHost} from "nbook/plugins/projects/web/lab/book-page-host";
import type {SettingDefinition} from "nbook/shared/settings";
import {defineSettings} from "nbook/shared/settings";
import {provideText} from "nbook/shared/testing/text-port";

import {createBookSettings} from "../book-settings";
import {createSettingsHost} from "../lab/settings-host";
import BookSettingsPage from "./BookSettingsPage.vue";

const words = (zh: string) => ({"zh-CN": zh, "en-US": zh});
const {settings: defined} = defineSettings("acme.look", {
    size: {schema: Type.Integer({minimum: 10, maximum: 40}), default: 16, title: words("字号"), description: words("正文的字号"), layers: ["user", "project"], section: "acme.look.section"},
    wrap: {schema: Type.Boolean(), default: true, title: words("折行"), description: words("超出时折行"), layers: ["user", "project"], section: "acme.look.section"},
    global: {schema: Type.Boolean(), default: true, title: words("只给所有作品"), description: words("单本书不能设"), layers: ["user"], section: "acme.look.section"},
    book: {schema: Type.Boolean(), default: true, title: words("只给单本书"), description: words("所有作品不能设"), layers: ["project"], section: "acme.look.section"},
});

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(values: Record<string, unknown> = {}) {
    const lab = createSettingsHost({
        settings: Object.values(defined).map((definition) => ({plugin: "acme.look", definition: definition as unknown as SettingDefinition<unknown>})),
        sections: [{id: "acme.look.section", plugin: "acme.look", kind: "list", declaration: {title: words("外观"), icon: "i-lucide-type", category: "app", order: 1}}],
        user: {values: {[defined.size.key]: 20}}, project: {values}, projectTitle: "雾港", strict: true,
        notify: () => undefined, report: () => undefined,
    });
    const model = createBookSettings({window: lab.window, source: lab.source, settings: lab.service("nbook.settings")});
    const host = createTestBookPageHost({title: "雾港"});
    const openApp = vi.fn();
    const wrapper = mount(BookSettingsPage, {props: {host, model, openApp, openFile: () => undefined}, global: {provide: provideText(lab.text)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        lab.dispose();
    });
    await flushPromises();
    return {wrapper, host, openApp, book: () => lab.project!.values(), app: () => lab.user.values()};
}

describe("BookSettingsPage", () => {
    it("没有另设时只列类别；类别里只有两处都能设的项", async () => {
        const page = await open();
        expect(page.wrapper.find("[data-book-settings-own]").exists()).toBe(false);
        const category = page.wrapper.get('[data-book-settings-category="acme.look.section"]');
        expect(category.text()).toContain("字号");
        expect(category.text()).toContain("折行");
        expect(category.text()).not.toContain("只给");
        await category.trigger("click");
        expect(page.host.sub.value).toBe("acme.look.section");
        await flushPromises();
        expect(page.wrapper.text()).toContain("超出时折行");
        expect(page.wrapper.text()).not.toContain("所有作品不能设");
    });

    it("另设的列在最上面，写着这本书的值与所有作品的值；还原只删这本书的", async () => {
        const page = await open({[defined.size.key]: 28, [defined.wrap.key]: false});
        const row = page.wrapper.get(`[data-book-settings-item="${defined.size.key}"]`);
        expect(row.text()).toContain("28");
        expect(row.text()).toContain("20");
        await row.get("[data-book-settings-restore]").trigger("click");
        await flushPromises();
        expect(page.book()).toEqual({[defined.wrap.key]: false});
        expect(page.app()).toEqual({[defined.size.key]: 20});
        expect(page.host.savedCount.value).toBeGreaterThan(0);
        await page.wrapper.get("[data-book-settings-restore-all]").trigger("click");
        await flushPromises();
        expect(page.book()).toEqual({});
        expect(page.wrapper.find("[data-book-settings-own]").exists()).toBe(false);
    });
});
