/**
 * TelemetrySettingsPage（同名 .md）：配置服务是设置场景的局部宿主（产品里同一个配置实例，用户层在内存里），页面写的是真的设置。
 * 三个开关读写用户层；基础统计关着时另两项停用、值不动；写失败交给窗口的 `reportWriteFailure`；“最近一次发送”按宿主给的状态写。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {telemetrySettings} from "../../shared/contracts";
import type {LastSent} from "../../shared/contracts";
import {telemetryCatalogs} from "../text";
import TelemetrySettingsPage from "./TelemetrySettingsPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const {basic, heartbeat, usage} = telemetrySettings.settings;

async function render(options: {readonly values?: Record<string, unknown>; readonly lastSent?: LastSent | null} = {}) {
    const host = createSettingsHost({settings: [basic, heartbeat, usage].map((definition) => ({plugin: "nbook.telemetry", definition})), sections: [], user: {values: options.values ?? {}}, notify: () => undefined, report: () => undefined});
    cleanup.push(() => host.dispose());
    const settings = host.service("nbook.telemetry");
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    engine.register("nbook.telemetry", telemetryCatalogs.catalogs, telemetryCatalogs.source);
    const failures: string[] = [];
    const wrapper = mount(TelemetrySettingsPage, {
        global: {provide: provideText(engine.port)},
        props: {settings, writable: true, reportWriteFailure: (subject: string) => void failures.push(subject), lastSent: options.lastSent ?? null},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, settings, host, failures};
}

const toggle = (name: string): HTMLElement => document.querySelector<HTMLElement>(`[data-telemetry-setting='${name}']`)!;
const disabled = (element: HTMLElement): boolean => element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
const lastSent = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-telemetry-last-sent]");

describe("TelemetrySettingsPage", () => {
    it("拨开关写用户层；基础统计关了另两项停用、值不动，打开后回到原来的样子", async () => {
        const {settings} = await render({values: {[usage.key]: true}});
        expect(["basic", "heartbeat", "usage"].map((name) => toggle(name).getAttribute("aria-checked"))).toEqual(["true", "true", "true"]);
        toggle("basic").click();
        await flushPromises();
        await expect.poll(() => settings.get(basic)).toBe(false);
        await expect.poll(() => disabled(toggle("usage"))).toBe(true);
        expect(disabled(toggle("heartbeat"))).toBe(true);
        expect(settings.get(usage)).toBe(true);
        toggle("basic").click();
        await expect.poll(() => disabled(toggle("usage"))).toBe(false);
        expect(toggle("usage").getAttribute("aria-checked")).toBe("true");
    });

    it("写失败交给窗口的 reportWriteFailure，开关回到配置服务的值", async () => {
        const {host, failures} = await render();
        host.user.failWrites("write-failed");
        toggle("heartbeat").click();
        await expect.poll(() => failures).toEqual(["在线心跳"]);
        expect(toggle("heartbeat").getAttribute("aria-checked")).toBe("true");
    });

    it("最近一次发送：日期、不发的原因；还没读到时写“读不到”且没有状态属性", async () => {
        const {wrapper} = await render({lastSent: null});
        expect(lastSent()).toBeNull();
        expect(document.querySelector("[data-telemetry-settings]")?.textContent).toContain("读不到");
        await wrapper.setProps({lastSent: {state: "date", day: "2026-11-28"}});
        await expect.poll(() => lastSent()?.textContent).toBe("2026-11-28");
        expect(lastSent()?.dataset.telemetryLastSent).toBe("date");
        await wrapper.setProps({lastSent: {state: "env-off"}});
        await expect.poll(() => lastSent()?.dataset.telemetryLastSent).toBe("env-off");
        expect(lastSent()?.textContent).toBe("已关闭（环境变量 NBOOK_TELEMETRY=off）");
    });
});
