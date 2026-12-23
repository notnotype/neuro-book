/** ExplorerSettingsPage（同名 .md）：改哪一项，右边的小目录树当场照着变；写进去的是真的设置。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {followConversationSetting, hideMarkdownExtensionSetting, indentGuidesSetting} from "../../shared/settings";
import {explorerCatalogs} from "../text";
import ExplorerSettingsPage from "./ExplorerSettingsPage.vue";

const port = testTextPort("zh-CN", {"nbook.explorer": explorerCatalogs, "nbook.settings": settingsCatalogs});
const SETTINGS = [indentGuidesSetting, hideMarkdownExtensionSetting, followConversationSetting] as unknown as ReadonlyArray<SettingDefinition<unknown>>;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

describe("ExplorerSettingsPage", () => {
    it("藏起 .md 之后小树里的名字没有后缀，再打开又有", async () => {
        const scene = createSettingsPageScene({plugin: "nbook.explorer", settings: SETTINGS, strict: true, user: {values: {[hideMarkdownExtensionSetting.key]: false}}});
        const wrapper = mount(ExplorerSettingsPage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => {
            wrapper.unmount();
            scene.host.dispose();
        });
        await flushPromises();
        const sample = () => wrapper.get("[data-explorer-sample]").text();
        const toggle = wrapper.get(`[data-settings-row="${hideMarkdownExtensionSetting.key}"]`).get("[role='switch']");
        expect(sample()).toContain(".md");
        await toggle.trigger("click");
        await flushPromises();
        expect(scene.host.user.values()).toEqual({[hideMarkdownExtensionSetting.key]: true});
        expect(sample()).not.toContain(".md");
        await toggle.trigger("click");
        await flushPromises();
        expect(sample()).toContain(".md");
    });
});
