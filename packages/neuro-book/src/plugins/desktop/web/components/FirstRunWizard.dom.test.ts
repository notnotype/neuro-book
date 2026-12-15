/**
 * FirstRunWizard（同名 .md）：四步的按钮与事件、Esc 当作跳过、点遮罩不关；换步后焦点仍在主按钮；进度的读屏文字随步变；卡片组
 * 是单选组，方向键选中下一张、Tab 只停在选中的那张；开关、语言与“打开”发出的事件；便携版只有关窗去向；作品目录还没建时有中性提示。
 * 五步（遥测交出“发送哪些数据”）时：步数、读屏文字与最后一步跟着列表，那一步放插槽的内容，插槽里的二级对话框先收 Esc。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {h} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import TelemetryWizardStep from "nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue";
import {telemetryCatalogs} from "nbook/plugins/telemetry/web/text";

import {desktopCatalogs} from "../text";
import FirstRunWizard from "./FirstRunWizard.vue";

const global = {provide: provideText(testTextPort("zh-CN", {"nbook.desktop": desktopCatalogs, "nbook.telemetry": telemetryCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

type Props = InstanceType<typeof FirstRunWizard>["$props"];

const BASE: Props = {
    open: true,
    step: 1,
    themes: [
        {id: "nbook", name: "NeuroBook", thumbnails: {light: "nbook-light.webp", dark: "nbook-dark.webp"}},
        {id: "macos", name: "macOS", thumbnails: {light: "macos-light.webp", dark: "macos-dark.webp"}},
        {id: "acme.paper", name: "Paper", thumbnails: null},
    ],
    theme: "nbook",
    appearance: "system",
    dark: false,
    locales: [{value: "zh-CN", label: "简体中文"}, {value: "en-US", label: "English"}],
    locale: "zh-CN",
    options: {desktopShortcut: true, terminalCommand: true, openAtLogin: false, tray: false},
    shownOptions: ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"],
    places: {stateRoot: "C:\\Users\\lin\\AppData\\Local\\NeuroBook", library: "C:\\Users\\lin\\Documents\\NeuroBook"},
    libraryMissing: false,
    error: null,
};

function open(props: Partial<Props> = {}, slots: Record<string, () => unknown> = {}) {
    const wrapper = mount(FirstRunWizard, {global, props: {...BASE, ...props}, slots, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element = HTMLElement>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const all = (selector: string): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string): string => (document.body.querySelector(selector)?.textContent ?? "").replace(/\s+/g, "");
const key = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};

describe("FirstRunWizard", () => {
    it("第一步：焦点在“开始”，“开始”发 next、“跳过”发 skip；进度读作第 1 步", async () => {
        const wrapper = open();
        await flushPromises();
        expect(document.activeElement).toBe(query("[data-first-run-primary]"));
        expect(textOf("[data-first-run-primary]")).toBe("开始");
        expect(textOf("[data-first-run-progress]")).toBe("第1步，共4步：欢迎");
        query("[data-first-run-primary]").click();
        query("[data-first-run-secondary]").click();
        expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(["next", "skip"]));
        expect(wrapper.emitted("back")).toBeUndefined();
    });

    it("Esc 发 skip，点遮罩不关也不发事件", async () => {
        const wrapper = open({step: 2});
        await flushPromises();
        key(query("[data-first-run-primary]"), "Escape");
        await flushPromises();
        expect(wrapper.emitted("skip")).toHaveLength(1);
        const overlay = query("[data-dialog-overlay]");
        overlay.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
        overlay.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0}));
        await flushPromises();
        expect(wrapper.emitted("skip")).toHaveLength(1);
        expect(query("[data-first-run-wizard]")).toBeTruthy();
    });

    it("换步后焦点仍在主按钮，文字与读屏的进度跟着变；第四步主按钮发 finish、次按钮发 back", async () => {
        const wrapper = open();
        await flushPromises();
        const primary = query("[data-first-run-primary]");
        await wrapper.setProps({step: 2});
        await flushPromises();
        expect(document.activeElement).toBe(primary);
        expect(textOf("[data-first-run-primary]")).toBe("下一步");
        expect(textOf("[data-first-run-progress]")).toBe("第2步，共4步：外观");
        await wrapper.setProps({step: 4});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("开始写作");
        query("[data-first-run-primary]").click();
        query("[data-first-run-secondary]").click();
        expect(wrapper.emitted("finish")).toHaveLength(1);
        expect(wrapper.emitted("back")).toHaveLength(1);
        expect(wrapper.emitted("next")).toBeUndefined();
    });

    it("主题卡片是单选组：选中的那张可以 Tab 到；暗色时取暗的缩略图；没有缩略图的只写名字", async () => {
        open({step: 2, dark: true});
        await flushPromises();
        const cards = all("[data-theme-card]");
        expect(cards.map((card) => card.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
        expect(cards.map((card) => card.tabIndex)).toEqual([0, -1, -1]);
        expect(query("[data-theme-card='nbook'] img").getAttribute("src")).toBe("nbook-dark.webp");
        expect(document.body.querySelector("[data-theme-card='acme.paper'] img")).toBeNull();
        expect(textOf("[data-theme-card='acme.paper']")).toBe("Paper");
    });

    it("主题卡片：方向键与点选都发 change，当前主题不在列表里时 Tab 停在第一张、没有选中", async () => {
        const wrapper = open({step: 2, theme: "user.mine"});
        await flushPromises();
        const cards = all("[data-theme-card]");
        expect(cards.map((card) => card.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
        expect(cards.map((card) => card.tabIndex)).toEqual([0, -1, -1]);
        cards[1]!.click();
        key(cards[0]!, "ArrowRight");
        key(cards[0]!, "End");
        expect(wrapper.emitted("change")).toEqual([[{key: "theme", value: "macos"}], [{key: "theme", value: "macos"}], [{key: "theme", value: "acme.paper"}]]);
    });

    it("明暗卡片：方向键从当前的那张往前选；缩略图取所选主题的，跟随系统亮暗各半", async () => {
        const wrapper = open({step: 2, appearance: "dark"});
        await flushPromises();
        const cards = all("[data-scheme-card]");
        expect(cards.map((card) => card.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
        key(cards[1]!, "ArrowLeft");
        expect(wrapper.emitted("change")).toEqual([[{key: "appearance", value: "light"}]]);
        expect([...query("[data-scheme-card='system']").querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(["nbook-light.webp", "nbook-dark.webp"]);
    });

    it("第三步：开关发 change；便携版只有关窗去向", async () => {
        const wrapper = open({step: 3});
        await flushPromises();
        expect(all("[data-desktop-option]").map((row) => row.dataset.desktopOption)).toEqual(["desktopShortcut", "terminalCommand", "openAtLogin", "tray"]);
        query("[data-desktop-option='terminalCommand'] [role='switch']").click();
        await flushPromises();
        expect(wrapper.emitted("change")).toEqual([[{key: "terminalCommand", value: false}]]);
        query("[data-desktop-option='openAtLogin'] [role='switch']").click();
        await flushPromises();
        expect(wrapper.emitted("change")?.[1]).toEqual([{key: "openAtLogin", value: true}]);
        await wrapper.setProps({shownOptions: ["tray"]});
        expect(all("[data-desktop-option]").map((row) => row.dataset.desktopOption)).toEqual(["tray"]);
    });

    it("回车在开关上不前进", async () => {
        const wrapper = open({step: 3});
        await flushPromises();
        key(query("[data-desktop-option='tray'] [role='switch']"), "Enter");
        await flushPromises();
        expect(wrapper.emitted("next")).toBeUndefined();
    });

    it("第四步：两处位置的路径与“打开”；作品目录还没建时有中性提示；有错误时状态行换成它", async () => {
        const wrapper = open({step: 4, libraryMissing: true});
        await flushPromises();
        expect(textOf("[data-place='state-root']")).toContain("C:\\Users\\lin\\AppData\\Local\\NeuroBook");
        expect(textOf("[data-library-missing]")).toBe("第一次新建作品时会建出这个文件夹。");
        query("[data-place='library'] button").click();
        query("[data-place='state-root'] button").click();
        expect(wrapper.emitted("open-place")).toEqual([["library"], ["state-root"]]);
        expect(document.body.textContent).toContain("以后都能在设置里改");
        await wrapper.setProps({error: "文件夹没有打开。"});
        await flushPromises();
        expect(document.body.textContent).toContain("文件夹没有打开。");
    });

    describe("五步", () => {
        const FIVE: Props["steps"] = ["welcome", "appearance", "desktop", "telemetry", "ready"];
        const telemetrySlot = {telemetry: () => h(TelemetryWizardStep, {basic: true, usage: false})};

        it("步数与读屏文字跟着列表；根上带这一步的键；第四步放插槽的内容、主按钮仍是“下一步”", async () => {
            const wrapper = open({steps: FIVE, step: 3}, telemetrySlot);
            await flushPromises();
            expect(textOf("[data-first-run-progress]")).toBe("第3步，共5步：桌面");
            expect(query("[data-first-run-wizard]").dataset.stepKey).toBe("desktop");
            await wrapper.setProps({step: 4});
            await flushPromises();
            expect(textOf("[data-first-run-progress]")).toBe("第4步，共5步：发送哪些数据");
            expect(query("[data-first-run-wizard]").dataset.stepKey).toBe("telemetry");
            expect(query("[data-first-run-wizard]").dataset.step).toBe("4");
            expect(all("[data-telemetry-option]").map((row) => row.dataset.telemetryOption)).toEqual(["basic", "usage"]);
            expect(textOf("[data-first-run-primary]")).toBe("下一步");
            query("[data-first-run-primary]").click();
            expect(wrapper.emitted("next")).toHaveLength(1);
            expect(wrapper.emitted("finish")).toBeUndefined();
        });

        it("最后一步按列表长度：第五步是“准备好了”，主按钮“开始写作”发 finish", async () => {
            const wrapper = open({steps: FIVE, step: 5});
            await flushPromises();
            expect(query("[data-first-run-wizard]").dataset.stepKey).toBe("ready");
            expect(textOf("[data-first-run-progress]")).toBe("第5步，共5步：准备好了");
            expect(textOf("[data-first-run-primary]")).toBe("开始写作");
            query("[data-first-run-primary]").click();
            expect(wrapper.emitted("finish")).toHaveLength(1);
        });

        it("写入中（busy）：“下一步”显示进行中、按不下，“上一步”停用；结束后焦点回到主按钮", async () => {
            const wrapper = open({steps: FIVE, step: 4}, telemetrySlot);
            await flushPromises();
            const primary = query<HTMLButtonElement>("[data-first-run-primary]");
            const secondary = query<HTMLButtonElement>("[data-first-run-secondary]");
            expect(document.activeElement).toBe(primary);
            expect(primary.disabled).toBe(false);
            expect(primary.getAttribute("aria-busy")).toBeNull();
            await wrapper.setProps({busy: true});
            await flushPromises();
            expect(primary.disabled).toBe(true);
            expect(primary.getAttribute("aria-busy")).toBe("true");
            expect(secondary.disabled).toBe(true);
            expect(textOf("[data-first-run-primary]")).toBe("下一步");
            primary.click();
            secondary.click();
            expect(wrapper.emitted("next")).toBeUndefined();
            expect(wrapper.emitted("back")).toBeUndefined();
            // 停用的按钮失去焦点，浏览器里落到 body；happy-dom 不会自己挪（对停用的按钮 `blur()` 也不起作用），这里让焦点落到 body。
            primary.disabled = false;
            primary.blur();
            primary.disabled = true;
            expect(document.activeElement).toBe(document.body);
            await wrapper.setProps({busy: false, error: "选择没有保存，再按一次“下一步”试试。"});
            await flushPromises();
            expect(primary.disabled).toBe(false);
            expect(secondary.disabled).toBe(false);
            expect(document.activeElement).toBe(primary);
        });

        it("插槽里的“会发送什么”开着时 Esc 只关它，焦点回到按钮；再按 Esc 才是跳过", async () => {
            const wrapper = open({steps: FIVE, step: 4}, telemetrySlot);
            await flushPromises();
            const details = query("[data-telemetry-details]");
            details.focus();
            details.click();
            await flushPromises();
            const panel = query("[data-telemetry-details-dialog]");
            key(document.activeElement ?? panel, "Escape");
            await flushPromises();
            expect(document.body.querySelector("[data-telemetry-details-dialog]")).toBeNull();
            expect(wrapper.emitted("skip")).toBeUndefined();
            expect(document.activeElement).toBe(details);
            key(details, "Escape");
            await flushPromises();
            expect(wrapper.emitted("skip")).toHaveLength(1);
        });
    });
});
