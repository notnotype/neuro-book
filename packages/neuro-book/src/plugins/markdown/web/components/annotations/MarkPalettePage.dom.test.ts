/**
 * 设置窗口的“正文配色”（MarkPalettePage.md，docs/specs/workbench/prose-marks.md 输出 39 到 45）：画面照设置画，改的写进用户设置。
 * 配置服务是产品里那一份，各层在内存里；颜色好不好看、展开的动画由截图和 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, expect, it} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {lookSettings} from "../../../shared/settings";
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
