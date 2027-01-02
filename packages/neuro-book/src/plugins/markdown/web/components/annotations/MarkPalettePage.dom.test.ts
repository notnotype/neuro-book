/**
 * 设置窗口的“正文配色”（MarkPalettePage.md，docs/specs/workbench/prose-marks.md 输出 39 到 45）：画面照设置画，改的写进用户设置。
 * 配置服务是产品里那一份，各层在内存里；颜色好不好看、展开的动画由截图和 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, expect, it} from "vitest";
import {h} from "vue";

import SettingsWindow from "nbook/plugins/settings/web/components/SettingsWindow.vue";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {lookSettings, PALETTE_SECTION, PALETTE_SECTION_DECLARATION} from "../../../shared/settings";
import {createMarkLookPort} from "../../parts/annotations/look-port";
import {markdownCatalogs} from "../../text";
import MarkPalettePage from "./MarkPalettePage.vue";

const port = testTextPort("zh-CN", {"nbook.markdown": markdownCatalogs, "nbook.settings": settingsCatalogs});
const key = (name: keyof typeof lookSettings.settings): string => lookSettings.settings[name].key;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(options: Partial<SettingsPageSceneOptions> = {}) {
    const failures: string[] = [];
    const scene = createSettingsPageScene({plugin: "nbook.markdown", settings: Object.values(lookSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>, strict: true, onWriteFailure: (subject) => void failures.push(subject), ...options});
    const wrapper = mount(MarkPalettePage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
    let mounted = true;
    const close = (): void => {
        if (mounted) wrapper.unmount();
        mounted = false;
    };
    cleanup.push(() => {
        close();
        scene.host.dispose();
    });
    await flushPromises();
    const click = async (selector: string): Promise<void> => {
        document.querySelector<HTMLElement>(selector)!.click();
        await flushPromises();
    };
    return {wrapper, failures, close, click, user: () => scene.host.user.values(), using: () => wrapper.get("[data-mark-using]").text(), specimen: () => wrapper.get<HTMLElement>("[data-mark-specimen]").element.style};
}

/** 取色框里填一个颜色。 */
async function fill(hex: string): Promise<void> {
    const input = document.querySelector<HTMLInputElement>("[data-mark-picker] input")!;
    input.value = hex;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    input.dispatchEvent(new Event("change", {bubbles: true}));
    input.blur();
    await flushPromises();
}

it("缺省是朱批、对话铺底；选别的画法与配色就写进设置，样张跟着换", async () => {
    const page = await open();
    expect([page.using(), page.specimen().getPropertyValue("--nb-mark-name-text")]).toEqual(["朱批", "#a63829"]);
    await page.click("[data-mark-card=\"amber\"]");
    await page.click("[data-mark-card=\"nameWash\"]");
    expect(page.user()).toEqual({[key("marks.scheme")]: "amber", [key("marks.method")]: "nameWash"});
    expect([page.using(), page.specimen().getPropertyValue("--nb-mark-name-fill"), page.specimen().getPropertyValue("--nb-mark-name-text")]).toEqual(["琥珀", "#b89f72", ""]);
});

it("看暗色的纸只换样张，改的是暗色那一份；还原只还原这一种", async () => {
    const page = await open({user: {values: {[key("marks.colors")]: {cinnabar: {light: {nameInk: "#335511"}}}}}});
    await page.wrapper.findAll("[data-mark-side] [role='radio'], [data-mark-side] button").at(1)!.trigger("click");
    await flushPromises();
    expect(page.specimen().getPropertyValue("--nb-mark-name-text")).toBe("#eb8a76");
    expect(document.documentElement.dataset.nbAppearance).not.toBe("dark");
    await page.click("[data-mark-color=\"nameInk\"]");
    await fill("#ddaa88");
    expect(page.specimen().getPropertyValue("--nb-mark-name-text")).toBe("#ddaa88");
    // 停手以前没写；离开页面时写完。
    expect(page.user()).toEqual({[key("marks.colors")]: {cinnabar: {light: {nameInk: "#335511"}}}});
    page.close();
    await flushPromises();
    expect(page.user()).toEqual({[key("marks.colors")]: {cinnabar: {light: {nameInk: "#335511"}, dark: {nameInk: "#ddaa88"}}}});

    const again = await open({user: {values: page.user()}});
    expect(again.using()).toBe("朱批（改过）");
    await again.click("[data-mark-row=\"name\"] [data-mark-restore]");
    expect(again.user()).toEqual({[key("marks.colors")]: {cinnabar: {dark: {nameInk: "#ddaa88"}}}});
    await again.click("[data-mark-restore-all]");
    expect([again.using(), again.user()]).toEqual(["朱批", {}]);
});

it("按类分色关着时没有那四行；打开才有，各改各的，设定名词那一行不再有共用的颜色", async () => {
    const page = await open();
    expect(page.wrapper.findAll("[data-mark-kinds] [data-mark-row]").length).toBe(0);
    await page.click("[data-mark-by-kind] [role='switch']");
    expect(page.wrapper.findAll("[data-mark-kinds] [data-mark-row]").map((row) => row.attributes("data-mark-row"))).toEqual(["person", "place", "organization", "thing"]);
    expect(page.wrapper.find("[data-mark-row=\"name\"] [data-mark-color]").exists()).toBe(false);
    expect(page.user()).toEqual({[key("marks.byKind")]: true});
});

it("存成一套：没写名字、重名不让存；存下就换用它，改动收进新的一套；删掉先确认，删完换回朱批", async () => {
    const page = await open({user: {values: {[key("marks.colors")]: {cinnabar: {light: {nameInk: "#335511"}}}}}});
    await page.click("[data-mark-save]");
    const submit = async (name: string): Promise<void> => {
        const input = document.querySelector<HTMLInputElement>("[data-mark-save-form] input")!;
        input.value = name;
        input.dispatchEvent(new Event("input", {bubbles: true}));
        document.querySelector<HTMLFormElement>("[data-mark-save-form]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();
    };
    const problem = (): string | undefined => document.querySelector("[data-mark-save-form] [role='alert']")?.textContent?.trim();
    await submit("");
    expect(problem()).toBe("还没写名字");
    await submit("琥珀");
    expect(problem()).toBe("已经有这个名字了");
    await submit("松烟");
    expect(page.using()).toBe("松烟");
    expect(page.user()).toMatchObject({[key("marks.scheme")]: "own-1", [key("marks.schemes")]: [{name: "松烟", light: {nameInk: "#335511"}, dark: {nameInk: "#eb8a76"}}]});
    expect(Object.keys(page.user())).not.toContain(key("marks.colors"));

    await page.click("[data-mark-card-remove=\"own-1\"]");
    expect(page.using()).toBe("松烟");
    [...document.querySelectorAll<HTMLElement>("[role='alertdialog'] button")].find((item) => item.textContent?.trim() === "删除")!.click();
    await expect.poll(() => page.using()).toBe("朱批");
    expect(page.user()).toEqual({});
});

it("存成一套连浓淡一起记：换到朱批回到 100%，换回来又是存下时的；拖过以后“还原”回到存下时的", async () => {
    const page = await open({user: {values: {[key("marks.ink")]: 130}}});
    const strengths = (): string[] => page.wrapper.findAll("[data-mark-row=\"speech\"] output, [data-mark-row=\"name\"] output").map((item) => item.text());
    await page.click("[data-mark-save]");
    const input = document.querySelector<HTMLInputElement>("[data-mark-save-form] input")!;
    input.value = "浓墨";
    input.dispatchEvent(new Event("input", {bubbles: true}));
    document.querySelector<HTMLFormElement>("[data-mark-save-form]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
    await flushPromises();
    expect([page.using(), strengths()]).toEqual(["浓墨", ["130%", "100%"]]);
    await page.click("[data-mark-card=\"cinnabar\"]");
    expect([page.using(), strengths(), page.user()[key("marks.ink")]]).toEqual(["朱批", ["100%", "100%"], undefined]);
    await page.click("[data-mark-card=\"own-1\"]");
    expect([page.using(), strengths(), page.wrapper.find("[data-mark-restore]").exists()]).toEqual(["浓墨", ["130%", "100%"], false]);
    page.wrapper.get("[data-mark-row=\"speech\"] [role='slider']").element.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
    await flushPromises();
    expect([page.using(), strengths()[0]]).toEqual(["浓墨（改过）", "135%"]);
    await page.click("[data-mark-row=\"speech\"] [data-mark-restore]");
    expect([page.using(), strengths()[0]]).toEqual(["浓墨", "130%"]);
});

it("老设置里的“标准”照样读；改得看不清时在那一行写明", async () => {
    const page = await open({user: {values: {[key("marks.wash")]: "standard", [key("marks.colors")]: {cinnabar: {light: {nameInk: "#e9b7ae"}}}}}});
    expect(page.wrapper.get("[data-mark-row=\"name\"] output").text()).toBe("120%");
    expect(page.wrapper.get("[data-mark-row=\"name\"] [data-mark-faint]").text()).toBe("这种纸面上可能看不清");
    expect(page.wrapper.find("[data-mark-row=\"speech\"] [data-mark-faint]").exists()).toBe(false);
});

it("设置文件写不了：全部停用", async () => {
    const page = await open({user: {values: {}, invalid: "第 3 行：缺少逗号"}});
    expect(page.wrapper.findAll("[data-mark-card]").every((card) => card.attributes("data-disabled") !== undefined)).toBe(true);
    expect(page.wrapper.get("[data-mark-save]").attributes("disabled")).toBeDefined();
});

it("键盘调浓淡后点设置窗口“全部还原”：样张、配色卡、滑杆与改过计数一起回到缺省", async () => {
    const host = createSettingsHost({
        settings: Object.values(lookSettings.settings).map((definition) => ({plugin: "nbook.markdown", definition: definition as SettingDefinition<unknown>})),
        sections: [{id: PALETTE_SECTION, plugin: "nbook.markdown", kind: "page", declaration: PALETTE_SECTION_DECLARATION}],
        catalogs: [{plugin: "nbook.markdown", catalogs: markdownCatalogs.catalogs, source: markdownCatalogs.source}],
        strict: true,
        notify: () => undefined,
        report: () => undefined,
    });
    const settings = host.service("nbook.markdown");
    const look = createMarkLookPort(settings);
    host.publish(PALETTE_SECTION, async () => ({
        render: (context: SettingsPageContext) => h(MarkPalettePage, {context, settings, look}),
    }));
    host.window.openWindow({section: PALETTE_SECTION});
    const wrapper = mount(SettingsWindow, {props: {window: host.window}, global: {provide: provideText(host.text)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        host.dispose();
    });
    await flushPromises();
    await expect.poll(() => document.querySelector("[data-mark-palette]")).not.toBeNull();

    const speechSlider = document.querySelector<HTMLElement>("[data-mark-row=\"speech\"] [role='slider']")!;
    speechSlider.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
    await flushPromises();
    expect(document.querySelector("[data-mark-using]")?.textContent).toBe("朱批（改过）");
    expect(document.querySelector("[data-mark-card=\"cinnabar\"]")?.textContent).toContain("朱批（改过）");
    expect(document.querySelector("[data-mark-row=\"speech\"] output")?.textContent).toBe("105%");
    expect(document.querySelector("[data-settings-changed]")?.textContent).toContain("改过 1 项");
    expect(host.user.values()).toEqual({[key("marks.ink")]: 105});

    document.querySelector<HTMLElement>("[data-settings-reset-all]")!.click();
    await flushPromises();
    const confirm = document.querySelector<HTMLElement>("[data-settings-reset-confirm]")!;
    [...confirm.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent?.trim() === "全部还原")!.click();
    await expect.poll(() => host.user.values()).toEqual({});
    await flushPromises();

    expect(document.querySelector("[data-settings-changed]")).toBeNull();
    expect(document.querySelector("[data-mark-using]")?.textContent).toBe("朱批");
    expect(document.querySelector("[data-mark-card=\"cinnabar\"]")?.textContent).not.toContain("改过");
    expect(document.querySelector("[data-mark-row=\"speech\"] output")?.textContent).toBe("100%");
    expect(document.querySelector("[data-mark-row=\"speech\"] [data-mark-restore]")).toBeNull();
});

it("键盘调浓淡后单项还原、换配色与别处改设置都能立刻反映，不再滞留旧预览", async () => {
    const scene = createSettingsPageScene({plugin: "nbook.markdown", settings: Object.values(lookSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>, strict: true});
    const look = createMarkLookPort(scene.settings);
    const wrapper = mount(MarkPalettePage, {props: {context: scene.context, settings: scene.settings, look}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const pressRight = async (): Promise<void> => {
        wrapper.get("[data-mark-row=\"speech\"] [role='slider']").element.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
        await flushPromises();
    };
    const speechOut = (): string => wrapper.get("[data-mark-row=\"speech\"] output").text();
    const using = (): string => wrapper.get("[data-mark-using]").text();

    // 1. 单项还原
    await pressRight();
    expect([using(), speechOut()]).toEqual(["朱批（改过）", "105%"]);
    wrapper.get<HTMLElement>("[data-mark-row=\"speech\"] [data-mark-restore]").element.click();
    await flushPromises();
    expect([using(), speechOut(), scene.host.user.values()]).toEqual(["朱批", "100%", {}]);

    // 2. 换配色
    await pressRight();
    expect([using(), speechOut()]).toEqual(["朱批（改过）", "105%"]);
    wrapper.get<HTMLElement>("[data-mark-card=\"amber\"]").element.click();
    await flushPromises();
    expect([using(), speechOut()]).toEqual(["琥珀", "100%"]);

    // 3. 别处（另一个窗口）改了设置：必须立刻跟上，不被键盘留下的预览盖住
    await pressRight();
    expect([using(), speechOut()]).toEqual(["琥珀（改过）", "105%"]);
    scene.host.user.setText(JSON.stringify({[key("marks.scheme")]: "cinnabar", [key("marks.ink")]: 80}));
    await flushPromises();
    expect([using(), speechOut()]).toEqual(["朱批（改过）", "80%"]);
    scene.host.user.setText("{}");
    await flushPromises();
    expect([using(), speechOut()]).toEqual(["朱批", "100%"]);
});

it("鼠标拖动浓淡中途不能被清掉，松手写入后再收掉草稿", async () => {
    const scene = createSettingsPageScene({plugin: "nbook.markdown", settings: Object.values(lookSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>, strict: true});
    const look = createMarkLookPort(scene.settings);
    const wrapper = mount(MarkPalettePage, {props: {context: scene.context, settings: scene.settings, look}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();

    // 先起一笔写入，在它落地前开始拖动滑杆：前一次写入结束不能清掉正在拖的预览。
    const priorWrite = look.write({scheme: "amber", speech: 100, name: 100});
    look.preview({speech: 125});
    await priorWrite;
    await flushPromises();
    expect(wrapper.get("[data-mark-row=\"speech\"] output").text()).toBe("125%");
    expect(wrapper.get("[data-mark-using]").text()).toBe("琥珀（改过）");
    expect(scene.host.user.values()).toEqual({[key("marks.scheme")]: "amber"});

    // 继续拖动：一直保持预览值、不写盘。
    look.preview({speech: 135});
    await flushPromises();
    expect(wrapper.get("[data-mark-row=\"speech\"] output").text()).toBe("135%");
    expect(scene.host.user.values()).toEqual({[key("marks.scheme")]: "amber"});

    // 松手写入后草稿收掉，后续外部重置生效。
    await look.write({speech: 135});
    await flushPromises();
    expect(scene.host.user.values()).toEqual({[key("marks.scheme")]: "amber", [key("marks.ink")]: 135});
    scene.host.user.setText("{}");
    await flushPromises();
    expect([wrapper.get("[data-mark-using]").text(), wrapper.get("[data-mark-row=\"speech\"] output").text()]).toEqual(["朱批", "100%"]);
});
