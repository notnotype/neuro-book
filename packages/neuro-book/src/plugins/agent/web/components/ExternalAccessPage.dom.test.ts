/** 设置窗口里外部 Agent 的“读写权限”（同名 .md）：总开关关着时“它们要写入时”停用、存着的值不动；开关拨回来不算改过。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {DESKTOP_PLUGIN, desktopSettings} from "nbook/plugins/desktop/shared/contracts";
import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {agentSettings} from "../../shared/settings";
import {agentCatalogs} from "../text";
import ExternalAccessPage from "./ExternalAccessPage.vue";

const port = testTextPort("zh-CN", {"nbook.agent": agentCatalogs, [DESKTOP_PLUGIN]: desktopCatalogs, "nbook.settings": settingsCatalogs});
const {externalCalls, externalApprovalMode} = agentSettings.settings;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(values: Record<string, unknown> = {}) {
    const scene = createSettingsPageScene({
        plugin: "nbook.agent",
        settings: [externalCalls, externalApprovalMode] as unknown as ReadonlyArray<SettingDefinition<unknown>>,
        strict: true,
        user: {values},
    });
    const wrapper = mount(ExternalAccessPage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    return {host: scene.host, row: (key: string) => wrapper.get(`[data-settings-row="${key}"]`)};
}

describe("ExternalAccessPage", () => {
    it("关掉总开关：写入的审批方式停用、说得出原因，存着的值不动；拨回来能改，总开关不算改过", async () => {
        const {host, row} = await open({[externalApprovalMode.key]: "allow-writes"});
        const toggle = () => row(externalCalls.key).get("[role='switch']").trigger("click");
        const modes = () => row(externalApprovalMode.key).findAll("[role='radio']");
        expect(modes()).toHaveLength(2);
        await toggle();
        await flushPromises();
        expect(modes().every((mode) => mode.attributes("disabled") !== undefined)).toBe(true);
        expect(row(externalApprovalMode.key).text()).toContain("这一项不起作用");
        expect(row(externalCalls.key).attributes("data-settings-row-modified")).toBe("");
        expect(host.user.values()[externalApprovalMode.key]).toBe("allow-writes");
        await toggle();
        await flushPromises();
        expect(modes().every((mode) => mode.attributes("disabled") === undefined)).toBe(true);
        expect(row(externalCalls.key).attributes("data-settings-row-modified")).toBeUndefined();
        expect(row(externalApprovalMode.key).attributes("data-settings-row-modified")).toBe("");
    });

    it("桌面壳窗口传入 desktopSettings 时一并显示关窗留托盘与终端 nbook 命令开关，并写回 nbook.desktop 用户层", async () => {
        const host = createSettingsHost({
            settings: [
                {plugin: "nbook.agent", definition: externalCalls as SettingDefinition<unknown>},
                {plugin: "nbook.agent", definition: externalApprovalMode as SettingDefinition<unknown>},
                {plugin: DESKTOP_PLUGIN, definition: desktopSettings.closeLastWindow as SettingDefinition<unknown>},
                {plugin: DESKTOP_PLUGIN, definition: desktopSettings.terminalCommand as SettingDefinition<unknown>},
            ],
            sections: [],
            strict: true,
            notify: () => undefined,
            report: () => undefined,
        });
        const baseScene = createSettingsPageScene({
            plugin: "nbook.agent",
            settings: [externalCalls, externalApprovalMode] as unknown as ReadonlyArray<SettingDefinition<unknown>>,
        });
        const wrapper = mount(ExternalAccessPage, {
            props: {
                context: baseScene.context,
                settings: host.service("nbook.agent"),
                desktopSettings: host.service(DESKTOP_PLUGIN),
                showTerminalCommand: true,
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => {
            wrapper.unmount();
            baseScene.host.dispose();
            host.dispose();
        });
        await flushPromises();

        expect(wrapper.find(`[data-settings-row="${desktopSettings.closeLastWindow.key}"]`).exists()).toBe(true);
        const terminalRow = wrapper.get(`[data-settings-row="${desktopSettings.terminalCommand.key}"]`);
        await terminalRow.get("[role='switch']").trigger("click");
        await flushPromises();
        expect(host.user.values()[desktopSettings.terminalCommand.key]).toBe(true);
    });
});
