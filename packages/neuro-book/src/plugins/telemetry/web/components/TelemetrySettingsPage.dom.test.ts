/**
 * TelemetrySettingsPage（同名 .md）：配置服务是设置场景的局部宿主（产品里同一个配置实例，用户层在内存里），页面写的是真的设置。
 * 三个开关读写用户层；基础统计关着时另两项停用、值不动、说明换成原因；写失败交给窗口的 `reportWriteFailure`；“最近一次发送”与
 * 下一份的内容按宿主给的状态写；展开与收起是受控的 `previewOpen`（这里由测试扮演宿主写回）；页底的完整说明。什么时候重读在宿主
 * （`web/privacy-page.dom.test.ts`）。
 *
 * 换成原因时“行高不变、行不动”是几何，happy-dom 不排版：这里看换的是同一格里的两段（说明的元素还是那一个、行数不变、看不见的
 * 那段对读屏隐藏），位置由 e2e（`e2e/telemetry-settings.e2e.ts` 的“关掉基础统计”）量。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {telemetrySettings} from "../../shared/contracts";
import type {LastSent, TelemetryPreview} from "../../shared/contracts";
import {telemetryCatalogs} from "../text";
import TelemetrySettingsPage from "./TelemetrySettingsPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const {basic, heartbeat, usage} = telemetrySettings.settings;

type Preview = TelemetryPreview | {state: "unreadable"} | null;

/** `transitions`：照真实的 `<Transition>` 挂（Vue Test Utils 缺省把它换成立即换内容的替身）。 */
async function render(options: {readonly values?: Record<string, unknown>; readonly lastSent?: LastSent | {state: "unreadable"} | null; readonly preview?: Preview; readonly previewOpen?: boolean; readonly transitions?: boolean} = {}) {
    const host = createSettingsHost({settings: [basic, heartbeat, usage].map((definition) => ({plugin: "nbook.telemetry", definition})), sections: [], user: {values: options.values ?? {}}, notify: () => undefined, report: () => undefined});
    cleanup.push(() => host.dispose());
    const settings = host.service("nbook.telemetry");
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    engine.register("nbook.telemetry", telemetryCatalogs.catalogs, telemetryCatalogs.source);
    const failures: string[] = [];
    const opened: boolean[] = [];
    const wrapper = mount(TelemetrySettingsPage, {
        global: {provide: provideText(engine.port), ...(options.transitions === true ? {stubs: {transition: false}} : {})},
        props: {
            settings,
            writable: true,
            reportWriteFailure: (subject: string) => void failures.push(subject),
            lastSent: options.lastSent ?? null,
            preview: options.preview ?? null,
            previewOpen: options.previewOpen ?? false,
            // 扮演宿主：受控的展开状态写回去。
            "onUpdate:previewOpen": (value: boolean) => {
                opened.push(value);
                void wrapper.setProps({previewOpen: value});
            },
        },
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, settings, host, failures, opened};
}

const toggle = (name: string): HTMLElement => document.querySelector<HTMLElement>(`[data-telemetry-setting='${name}']`)!;
const disabled = (element: HTMLElement): boolean => element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
const lastSent = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-telemetry-last-sent]");
const rowOf = (name: string): HTMLElement => toggle(name).closest<HTMLElement>("[data-settings-row]")!;
const previewButton = (): HTMLElement => document.querySelector<HTMLElement>("[data-telemetry-preview]")!;
const next = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-telemetry-next]");
const body = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-telemetry-preview-body]");
/** 读屏与眼睛都看得到的说明文字：去掉 `aria-hidden` 的那段。 */
const visibleDescription = (name: string): string => [...rowOf(name).querySelectorAll<HTMLElement>(".settings-row__description span span")]
    .filter((span) => span.getAttribute("aria-hidden") !== "true")
    .map((span) => span.textContent)
    .join("");
const key = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};
const BODY = '{"manifest":{"anonymous":1},"reportId":"r1","appVersion":"0.18.0","usageEnabled":false,"noticeSeen":"wizard"}';
/** 代码块里排成缩进的多行显示（每行一块，`textContent` 首尾相接）；复制交出的仍是 `BODY` 原样。 */
const SHOWN = JSON.stringify(JSON.parse(BODY), null, 2).split("\n").join("");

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
        await expect.poll(() => failures).toEqual(["开着时报一声在线"]);
        expect(toggle("heartbeat").getAttribute("aria-checked")).toBe("true");
    });

    it("最近一次发送：还没读到时空着、没有状态属性；日期、不发的原因；读不到时写“读不到”", async () => {
        const {wrapper} = await render({lastSent: null});
        expect(lastSent()).toBeNull();
        expect(document.querySelector("[data-telemetry-settings]")?.textContent).not.toContain("读不到");
        await wrapper.setProps({lastSent: {state: "date", day: "2026-11-28"}});
        await expect.poll(() => lastSent()?.textContent).toBe("2026-11-28");
        expect(lastSent()?.dataset.telemetryLastSent).toBe("date");
        await wrapper.setProps({lastSent: {state: "env-off"}});
        await expect.poll(() => lastSent()?.dataset.telemetryLastSent).toBe("env-off");
        expect(lastSent()?.textContent).toBe("已关闭（环境变量）");
        await wrapper.setProps({lastSent: {state: "unreadable"}});
        await expect.poll(() => lastSent()?.dataset.telemetryLastSent).toBe("unreadable");
        expect(lastSent()?.textContent).toBe("读不到");
    });

    it("基础统计关着：从属两行的说明换成原因，换在同一格里，行与说明的元素都不换；打开后换回", async () => {
        await render();
        const rows = document.querySelectorAll("[data-settings-row]").length;
        const description = rowOf("usage").querySelector(".settings-row__description");
        const declared = visibleDescription("usage");
        expect(declared).not.toBe("");
        expect(document.querySelector("[data-telemetry-reason]")).toBeNull();

        toggle("basic").click();
        await expect.poll(() => visibleDescription("usage")).toBe("基础统计关着时不发送");
        expect(visibleDescription("heartbeat")).toBe("基础统计关着时不发送");
        expect(document.querySelectorAll("[data-telemetry-reason]")).toHaveLength(2);
        // 原来的说明还在同一格里占位，只是看不见、读屏不念。
        expect(rowOf("usage").querySelector(".settings-row__description")).toBe(description);
        expect(description?.textContent).toContain(declared);
        expect(document.querySelectorAll("[data-settings-row]")).toHaveLength(rows);
        // 基础统计自己那一行不换。
        expect(rowOf("basic").querySelector("[data-telemetry-reason]")).toBeNull();

        toggle("basic").click();
        await expect.poll(() => visibleDescription("usage")).toBe(declared);
        expect(document.querySelector("[data-telemetry-reason]")).toBeNull();
    });

    it("“看看下一份发什么”展开下一份的原文（等宽代码块），再点收起；按钮的文字与 aria-expanded 跟着换", async () => {
        const {opened} = await render({preview: {state: "pending", body: BODY}});
        const button = previewButton();
        expect(button.textContent?.trim()).toBe("看看下一份发什么");
        expect(button.getAttribute("aria-expanded")).toBe("false");
        expect(body()).toBeNull();

        button.click();
        await expect.poll(() => body()?.textContent).toContain(SHOWN);
        expect(next()?.dataset.telemetryNext).toBe("pending");
        expect(button.getAttribute("aria-expanded")).toBe("true");
        expect(button.textContent?.trim()).toBe("收起");
        expect(document.getElementById(button.getAttribute("aria-controls")!)).toBe(next());

        button.click();
        await expect.poll(() => button.getAttribute("aria-expanded")).toBe("false");
        await expect.poll(() => body()).toBeNull();
        expect(opened).toEqual([true, false]);
    });

    it("展开着时原文换了：旧的代码块淡出、新的淡入（不是原地改字）", async () => {
        const {wrapper} = await render({preview: {state: "pending", body: BODY}, previewOpen: true, transitions: true});
        await expect.poll(() => body()?.textContent).toContain(SHOWN);
        const before = body()!.closest<HTMLElement>(".telemetry-settings__code")!;
        // 离场的类只挂一两帧（happy-dom 里过渡时长为 0），用观察器记下旧的那块挂过哪些类。
        const seen = new Set<string>();
        const observer = new MutationObserver(() => before.classList.forEach((name) => seen.add(name)));
        observer.observe(before, {attributes: true, attributeFilter: ["class"]});
        cleanup.push(() => observer.disconnect());
        const changed = BODY.replace('"usageEnabled":false', '"usageEnabled":true');
        await wrapper.setProps({preview: {state: "pending", body: changed}});
        // 旧的那块走离场过渡（`out-in`：先淡出，再换上新的）。
        await expect.poll(() => seen.has("telemetry-settings-fade-leave-active")).toBe(true);
        await expect.poll(() => body()?.textContent).toContain(JSON.stringify(JSON.parse(changed), null, 2).split("\n").join(""));
        expect(body()!.closest(".telemetry-settings__code")).not.toBe(before);
    });

    it("复制按钮把原文原样放进剪贴板", async () => {
        await render({preview: {state: "pending", body: BODY}, previewOpen: true});
        const copy = await expect.poll(() => document.querySelector<HTMLElement>("[data-telemetry-preview-copy] button")).not.toBeNull()
            .then(() => document.querySelector<HTMLElement>("[data-telemetry-preview-copy] button")!);
        copy.click();
        await expect.poll(() => document.querySelector<HTMLElement>("[data-telemetry-preview-copy]")?.dataset.copyState).toBe("copied");
        expect(await navigator.clipboard.readText()).toBe(BODY);
    });

    it("没有原文时展开写状态：今天已发送、下次启动后才有、已关闭、此构建不上报、环境变量关掉、读不到", async () => {
        const {wrapper} = await render({preview: {state: "sent"}, previewOpen: true});
        const cases: ReadonlyArray<readonly [Preview, string, string]> = [
            [{state: "sent"}, "sent", "今天已发送"],
            [{state: "next-run"}, "next-run", "下次启动后才有"],
            [{state: "off"}, "off", "已关闭，不会发送"],
            [{state: "not-release"}, "not-release", "此构建不上报"],
            [{state: "env-off"}, "env-off", "已关闭（环境变量）"],
            [{state: "unreadable"}, "unreadable", "读不到"],
        ];
        for (const [preview, state, text] of cases) {
            await wrapper.setProps({preview});
            await expect.poll(() => next()?.querySelector("[role='status']")?.textContent).toBe(text);
            expect(next()?.dataset.telemetryNext).toBe(state);
            expect(body()).toBeNull();
        }
        // 状态换成有原文：文字换成代码块。
        await wrapper.setProps({preview: {state: "pending", body: BODY}});
        await expect.poll(() => body()?.textContent).toContain(SHOWN);
        await expect.poll(() => next()?.textContent).not.toContain("读不到");
    });

    it("“查看完整说明”打开向导里同一个“会发送什么”；Esc 关上它，焦点回到按钮", async () => {
        await render();
        const details = document.querySelector<HTMLElement>("[data-telemetry-details]")!;
        expect(details.textContent?.trim()).toBe("查看完整说明");
        details.focus();
        details.click();
        await expect.poll(() => document.querySelector("[data-telemetry-details-dialog]")?.textContent).toContain("会发送什么");
        key(document.activeElement ?? document.body, "Escape");
        await expect.poll(() => document.querySelector("[data-telemetry-details-dialog]")).toBeNull();
        expect(document.activeElement).toBe(details);
    });
});
