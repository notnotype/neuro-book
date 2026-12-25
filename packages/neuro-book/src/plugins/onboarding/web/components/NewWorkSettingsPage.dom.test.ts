/** NewWorkSettingsPage（同名 .md）：两项设置各自写进所有作品，右边的小样照着变。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {onboardingSettings} from "../../shared/contracts";
import {onboardingCatalogs} from "../text";
import NewWorkSettingsPage from "./NewWorkSettingsPage.vue";

const port = testTextPort("zh-CN", {"nbook.onboarding": onboardingCatalogs, "nbook.settings": settingsCatalogs});
const {defaultMode, aiAssist} = onboardingSettings;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

describe("NewWorkSettingsPage", () => {
    it("换成 IDE、纯手搓：写进设置，小样跟着换；“重新打开”发 guide", async () => {
        const scene = createSettingsPageScene({plugin: "nbook.onboarding", settings: [defaultMode, aiAssist] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true});
        const wrapper = mount(NewWorkSettingsPage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => {
            wrapper.unmount();
            scene.host.dispose();
        });
        await flushPromises();
        const sample = () => {
            const {"data-mode": mode, "data-assist": assist} = wrapper.get("[data-new-work-sample]").attributes();
            return {mode, assist};
        };
        const choose = async (key: string, label: string): Promise<void> => {
            await wrapper.get(`[data-settings-row="${key}"]`).findAll("[role='radio']").find((item) => item.text() === label)!.trigger("click");
            await flushPromises();
        };
        expect(sample()).toEqual({mode: "scene", assist: "light"});
        await choose(defaultMode.key, "IDE");
        await choose(aiAssist.key, "纯手搓");
        expect(scene.host.user.values()).toEqual({[defaultMode.key]: "ide", [aiAssist.key]: "manual"});
        expect(sample()).toEqual({mode: "ide", assist: "manual"});
        await wrapper.get("[data-open-onboarding]").trigger("click");
        expect(wrapper.emitted("guide")).toHaveLength(1);
    });
});
