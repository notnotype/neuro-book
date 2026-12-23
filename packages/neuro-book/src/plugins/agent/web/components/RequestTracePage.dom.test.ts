/** 设置窗口里的“模型请求记录”（同名 .md）：记录关着时跟着它的几项停用、存着的值不动；从组标题去“模型请求”那一页。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {agentSettings} from "../../shared/settings";
import {agentCatalogs} from "../text";
import RequestTracePage from "./RequestTracePage.vue";

const port = testTextPort("zh-CN", {"nbook.agent": agentCatalogs, "nbook.settings": settingsCatalogs});
const {requestTrace, requestTracePayload, requestTraceDays, requestTraceHeaders, toolLoopThreshold} = agentSettings.settings;
const FOLLOWERS = [requestTracePayload, requestTraceDays, requestTraceHeaders];

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(values: Record<string, unknown> = {}) {
    let opened = 0;
    const scene = createSettingsPageScene({
        plugin: "nbook.agent",
        settings: [requestTrace, ...FOLLOWERS, toolLoopThreshold] as unknown as ReadonlyArray<SettingDefinition<unknown>>,
        strict: true,
        user: {values},
    });
    const wrapper = mount(RequestTracePage, {props: {context: scene.context, settings: scene.settings, onOpen:() => void (opened += 1)}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const control = (key: string) => wrapper.get(`[data-settings-row="${key}"]`).get("[role='switch'], input");
    return {wrapper, host: scene.host, control, opened: () => opened};
}

describe("RequestTracePage", () => {
    it("关掉记录：跟着它的三项停用、存着的天数不动；打转的阈值不受影响；再打开就能改", async () => {
        const {host, control} = await open({[requestTraceDays.key]: 30});
        await control(requestTrace.key).trigger("click");
        await flushPromises();
        expect(host.user.values()).toEqual({[requestTrace.key]: false, [requestTraceDays.key]: 30});
        for (const {key} of FOLLOWERS) expect(control(key).attributes("disabled"), key).toBeDefined();
        expect(control(toolLoopThreshold.key).attributes("disabled")).toBeUndefined();
        await control(requestTrace.key).trigger("click");
        await flushPromises();
        for (const {key} of FOLLOWERS) expect(control(key).attributes("disabled"), key).toBeUndefined();
    });

    it("“打开模型请求”交给宿主", async () => {
        const {wrapper, opened} = await open();
        await wrapper.get("[data-request-trace-open]").trigger("click");
        expect(opened()).toBe(1);
    });
});
