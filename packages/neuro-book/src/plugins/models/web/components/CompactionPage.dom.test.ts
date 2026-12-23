/** CompactionPage（同名 .md）：三种写法各自写下合规的值，数字框的有无与单位跟着换。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {modelsSettings} from "../../shared/settings";
import {modelsCatalogs} from "../text";
import CompactionPage from "./CompactionPage.vue";

const port = testTextPort("zh-CN", {"nbook.models": modelsCatalogs, "nbook.settings": settingsCatalogs});
const {compaction} = modelsSettings.settings;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(value?: unknown) {
    const scene = createSettingsPageScene({plugin: "nbook.models", settings: [compaction] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, ...(value === undefined ? {} : {user: {values: {[compaction.key]: value}}})});
    const wrapper = mount(CompactionPage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    return {
        saved: () => scene.host.user.values()[compaction.key],
        amount: () => wrapper.find("[data-compaction-value]"),
        choose: async (label: string): Promise<void> => {
            await wrapper.findAll("[data-compaction-mode] [role='radio']").find((item) => item.text() === label)!.trigger("click");
            await flushPromises();
        },
        type: async (next: string): Promise<void> => {
            const input = wrapper.get("[data-compaction-value] input");
            await input.trigger("focusin");
            await input.setValue(next);
            await input.trigger("focusout");
            await flushPromises();
        },
    };
}

describe("CompactionPage", () => {
    it("按比例、定死长度先给一个能用的数，再照填的写；换回留出余量不带数、也没有数字框", async () => {
        const page = await open();
        expect(page.amount().exists()).toBe(false);
        await page.choose("按比例");
        expect(page.saved()).toEqual({mode: "percent", value: 80});
        expect(page.amount().text()).toContain("%");
        await page.type("65");
        expect(page.saved()).toEqual({mode: "percent", value: 65});
        await page.choose("定死长度");
        expect(page.saved()).toEqual({mode: "tokens", value: 96_000});
        expect(page.amount().text()).toContain("token");
        await page.choose("留出余量");
        expect(page.saved()).toEqual({mode: "reserve"});
        expect(page.amount().exists()).toBe(false);
    });

    it("比例超过 100 不写，原来的值不动", async () => {
        const page = await open({mode: "percent", value: 70});
        await page.type("150");
        expect(page.saved()).toEqual({mode: "percent", value: 70});
    });

    it("设置文件里给留出余量写了窗口大小：照样显示，能改", async () => {
        const page = await open({mode: "reserve", value: 200_000});
        await page.type("128000");
        expect(page.saved()).toEqual({mode: "reserve", value: 128_000});
    });
});
