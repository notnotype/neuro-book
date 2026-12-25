/**
 * ThemeSettingsPage（同名 .md，docs/specs/theme/editor.md 输出 1）：每套主题一张，点哪张写哪张；明暗在标题右端；选着的那套不在了
 * 时没有一张是选中的、说明现在用的是哪套。配置服务是产品里那一份，各层在内存里。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {appearanceSetting, themeSetting} from "../../../shared/contracts";
import {USER_THEME_PLUGIN} from "../../../shared/user-themes";
import {workbenchCatalogs} from "../../text";
import type {ThemeEntry} from "../../themes";
import ThemeSettingsPage from "./ThemeSettingsPage.vue";

const port = testTextPort("zh-CN", {"nbook.workbench": workbenchCatalogs, "nbook.settings": settingsCatalogs});
const MINE = "user:00000000-0000-4000-8000-000000000001";
const theme = (id: string, title: string, plugin = "nbook.workbench"): ThemeEntry => ({id, plugin, declaration: {title: {"zh-CN": title, "en-US": title}, base: "nbook", light: {}, dark: {}}});
const THEMES = [theme("nbook", "NeuroBook"), theme("macos", "macOS"), theme(MINE, "夜读", USER_THEME_PLUGIN)];

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(options: Partial<SettingsPageSceneOptions> & {readonly currentId?: string} = {}) {
    const {currentId = "nbook", ...rest} = options;
    const scene = createSettingsPageScene({plugin: "nbook.workbench", settings: [themeSetting, appearanceSetting] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, ...rest});
    const wrapper = mount(ThemeSettingsPage, {props: {context: scene.context, settings: scene.settings, themes: THEMES, currentId}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const tile = (id: string) => wrapper.get(`[data-theme-tile='${id}']`);
    return {...scene, wrapper, tile, checked: () => wrapper.findAll("[data-theme-tile]").filter((item) => item.attributes("aria-checked") === "true").map((item) => item.attributes("data-theme-tile"))};
}

describe("ThemeSettingsPage", () => {
    it("每套主题一张、念得出名字；点哪张换哪张，写进所有作品", async () => {
        const page = await open();
        expect(page.wrapper.findAll("[data-theme-tile]").map((item) => item.attributes("aria-label")).sort()).toEqual(["NeuroBook", "macOS", "夜读"].sort());
        expect(page.checked()).toEqual(["nbook"]);
        await page.tile(MINE).trigger("click");
        await flushPromises();
        expect(page.host.user.values()).toEqual({[themeSetting.key]: MINE});
        expect(page.checked()).toEqual([MINE]);
        expect(page.tile(MINE).attributes("data-my-theme")).toBe(MINE);
    });

    it("明暗写在右端；跟随系统时纸样两种各画一半，定下一种就只画那一种", async () => {
        const page = await open({user: {values: {[appearanceSetting.key]: "system"}}});
        const layers =() => page.tile("nbook").findAll("[data-appearance]").map((layer) => layer.attributes("data-appearance"));
        expect(layers()).toEqual(["light", "dark"]);
        const dark = page.wrapper.get(`[data-settings-row="${appearanceSetting.key}"]`).findAll("[role='radio']").find((item) => item.text() === "暗色")!;
        await dark.trigger("click");
        await flushPromises();
        expect(page.host.user.values()).toEqual({[appearanceSetting.key]: "dark"});
        expect(layers()).toEqual(["dark"]);
    });

    it("看着一本书：没另设时显示所有作品用的那套，点别的只写进这本书", async () => {
        const page = await open({layer: "project", user: {values: {[themeSetting.key]: "macos"}}, project: {values: {}}, projectTitle: "雾港", currentId: "macos"});
        expect(page.checked()).toEqual(["macos"]);
        await page.tile("nbook").trigger("click");
        await flushPromises();
        expect([page.host.user.values(), page.host.project?.values()]).toEqual([{[themeSetting.key]: "macos"}, {[themeSetting.key]: "nbook"}]);
    });

    it("选着的那套不在了：没有一张是选中的，写出现在用的是哪套；还在时不写", async () => {
        expect((await open()).wrapper.find("[data-theme-missing]").exists()).toBe(false);
        const page = await open({user: {values: {[themeSetting.key]: "user:gone"}}});
        expect(page.checked()).toEqual([]);
        expect(page.wrapper.get("[data-theme-missing]").text()).toContain("NeuroBook");
    });

    it("主题编辑器从这里打开，两种开法", async () => {
        const page = await open();
        await page.wrapper.get("[data-open-tab]").trigger("click");
        await page.wrapper.get("[data-open-floating]").trigger("click");
        expect(page.wrapper.emitted("open")).toEqual([["tab"], ["floating"]]);
    });
});
