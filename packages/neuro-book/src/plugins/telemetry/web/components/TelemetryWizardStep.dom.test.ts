/**
 * TelemetryWizardStep（同名 .md）：两行开关的初值与事件；基础统计关着时使用统计停用、说明换成原因；“会发送什么”的二级对话框，
 * Esc 与“知道了”关上它、焦点回到按钮。写入的时机在宿主与向导（`onboarding/onboarding.test.ts`），这里只看零件自己。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {telemetryCatalogs} from "../text";
import TelemetryWizardStep from "./TelemetryWizardStep.vue";

const global = {provide: provideText(testTextPort("zh-CN", {"nbook.telemetry": telemetryCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function open(props: {basic: boolean; usage: boolean}) {
    const wrapper = mount(TelemetryWizardStep, {global, props, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element = HTMLElement>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const switchOf = (option: string): HTMLElement => query(`[data-telemetry-option='${option}'] [role='switch']`);
const textOf = (selector: string): string => (document.body.querySelector(selector)?.textContent ?? "").replace(/\s+/g, "");
/** 开关的 `aria-describedby` 指向的文字（读屏念的说明）。 */
const descriptionOf = (element: HTMLElement): string => (element.getAttribute("aria-describedby") ?? "").split(/\s+/u).filter((id) => id !== "")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join("")
    .replace(/\s+/g, "");
const key = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};

describe("TelemetryWizardStep", () => {
    it("两行按 props 显示；拨开关发 update:basic、update:usage", async () => {
        const wrapper = open({basic: true, usage: false});
        await flushPromises();
        expect(switchOf("basic").getAttribute("aria-checked")).toBe("true");
        expect(switchOf("usage").getAttribute("aria-checked")).toBe("false");
        expect(switchOf("usage").hasAttribute("disabled") || switchOf("usage").getAttribute("aria-disabled") === "true").toBe(false);
        switchOf("usage").click();
        switchOf("basic").click();
        expect(wrapper.emitted("update:usage")).toEqual([[true]]);
        expect(wrapper.emitted("update:basic")).toEqual([[false]]);
    });

    it("基础统计关着：使用统计停用、点了不发事件，说明换成原因；打开后说明换回", async () => {
        const wrapper = open({basic: false, usage: false});
        await flushPromises();
        const usage = switchOf("usage");
        expect(usage.hasAttribute("disabled") || usage.getAttribute("aria-disabled") === "true").toBe(true);
        usage.click();
        expect(wrapper.emitted("update:usage")).toBeUndefined();
        expect(textOf("[data-telemetry-option='usage']")).toContain("基础统计关着时不发送");
        // 停用的开关读屏念得到为什么停用。
        expect(descriptionOf(usage)).toBe("基础统计关着时不发送");
        await wrapper.setProps({basic: true});
        await flushPromises();
        await expect.poll(() => textOf("[data-telemetry-option='usage']")).not.toContain("基础统计关着时不发送");
        expect(descriptionOf(switchOf("usage"))).not.toContain("基础统计关着时不发送");
        expect(descriptionOf(switchOf("usage"))).not.toBe("");
        expect(descriptionOf(switchOf("basic"))).not.toBe("");
    });

    it("“会发送什么”打开二级对话框；Esc 关上它、焦点回到按钮；“知道了”同样", async () => {
        open({basic: true, usage: false});
        await flushPromises();
        const details = query("[data-telemetry-details]");
        details.focus();
        details.click();
        await flushPromises();
        expect(textOf("[data-telemetry-details-dialog]")).toContain("会发送什么");
        key(document.activeElement ?? document.body, "Escape");
        await flushPromises();
        expect(document.body.querySelector("[data-telemetry-details-dialog]")).toBeNull();
        expect(document.activeElement).toBe(details);

        details.click();
        await flushPromises();
        const close = [...query("[data-telemetry-details-dialog]").querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "知道了");
        expect(close).toBeDefined();
        close!.click();
        await flushPromises();
        expect(document.body.querySelector("[data-telemetry-details-dialog]")).toBeNull();
        expect(document.activeElement).toBe(details);
    });
});
