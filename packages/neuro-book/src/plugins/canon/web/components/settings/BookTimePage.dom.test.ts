/**
 * BookTimePage（同名 .md，docs/specs/canon/time.md）：书籍信息窗口里改历法、起始日与时间词，都写进这一本书；没保存的改动登记给窗口。
 * 配置服务是产品里那一份，各层在内存里。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createTestBookPageHost} from "nbook/plugins/projects/web/lab/book-page-host";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonSettings} from "../../../shared/settings";
import {TEMPLATE_CALENDARS} from "../../calendar-templates";
import {canonCatalogs} from "../../text";
import BookTimePage from "./BookTimePage.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.settings": settingsCatalogs});
const {calendar, dayOne, fuzzyWords} = canonSettings.settings;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(values: Record<string, unknown> = {}, sub: string | null = null) {
    const scene = createSettingsPageScene({plugin: "nbook.canon", settings: [calendar, dayOne, fuzzyWords] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, layer: "project", project: {values}, projectTitle: "雾港"});
    const host = createTestBookPageHost({title: "雾港", sub});
    const foot = document.createElement("div");
    document.body.append(foot);
    host.foot.value = foot;
    const wrapper = mount(BookTimePage, {props: {host, settings: scene.settings, world: null}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const saveButton = () => foot.querySelector<HTMLButtonElement>("[data-book-time-save]")!;
    return {
        wrapper, host, foot, saveButton,
        book: () => scene.host.project!.values(),
        async type(selector: string, value: string, leave = true): Promise<HTMLInputElement> {
            const input = document.querySelector<HTMLInputElement>(`${selector}:is(input), ${selector} input`)!;
            input.focus();
            input.value = value;
            input.dispatchEvent(new Event("input", {bubbles: true}));
            await flushPromises();
            if (leave) input.blur();
            await flushPromises();
            return input;
        },
        async click(selector: string): Promise<void> {
            document.querySelector<HTMLElement>(selector)!.click();
            await flushPromises();
        },
    };
}

describe("BookTimePage", () => {
    it("起始日离开输入框就存；认不出时不写、留着字，并登记成离开前要处理的改动", async () => {
        const page = await open();
        expect(page.wrapper.get("[data-book-time-calendar]").text()).toContain("公历");
        await page.type("[data-book-time-day]", "1999-10-4");
        expect(page.book()[dayOne.key]).toMatchObject({year: 1999, day: 4});
        expect(page.host.pending.value).toBeNull();
        expect(page.host.savedCount.value).toBe(1);

        const input = await page.type("[data-book-time-day]", "秋天");
        expect(input.value).toBe("秋天");
        expect(page.wrapper.text()).toContain("年-月-日");
        expect(page.book()[dayOne.key]).toMatchObject({year: 1999});
        const pending = page.host.pending.value!;
        expect(pending.auto).toBe(true);
        expect(await pending.save?.()).toBe(false);
        pending.discard();
        await flushPromises();
        expect(input.value).toBe("1999-10-4");
        expect(page.host.pending.value).toBeNull();
    });

    it("字还在输入框里就离开：登记的保存把它写进去", async () => {
        const page = await open();
        await page.type("[data-book-time-day]", "2001-1-2", false);
        expect(page.book()).toEqual({});
        expect(await page.host.pending.value?.save?.()).toBe(true);
        expect(page.book()[dayOne.key]).toMatchObject({year: 2001, day: 2});
    });

    it("换历法模板：没换时存不了；选了别的登记改动，保存写进这本书并回到第一级", async () => {
        const page = await open({}, "calendar");
        expect(page.wrapper.get('[data-book-time-template="gregorian"]').attributes("aria-checked")).toBe("true");
        expect(page.saveButton().disabled).toBe(true);
        await page.click('[data-book-time-template="star"]');
        expect(page.host.pending.value).not.toBeNull();
        expect(page.book()).toEqual({});
        page.saveButton().click();
        await flushPromises();
        expect(page.book()[calendar.key]).toMatchObject({months: TEMPLATE_CALENDARS.star.months.map(({name, days}) => ({name, days}))});
        expect(page.host.sub.value).toBeNull();
        expect(page.host.pending.value).toBeNull();
        expect(page.wrapper.get("[data-book-time-calendar]").text()).toContain("自定义历法");
    });

    it("自定义历法也列成一个选项并选着；选了模板再选回来就不算改过", async () => {
        const own = {...TEMPLATE_CALENDARS.blank, months: [{id: "only", name: "独月", days: 77}], leap: []};
        const page = await open({[calendar.key]: own}, "calendar");
        expect(page.wrapper.get('[data-book-time-template="own"]').attributes("aria-checked")).toBe("true");
        await page.click('[data-book-time-template="gregorian"]');
        expect(page.host.pending.value).not.toBeNull();
        await page.click('[data-book-time-template="own"]');
        expect(page.host.pending.value).toBeNull();
    });

    it("时间词：填反的跨度存不了；改好能存，恢复默认再存就不再单独记着", async () => {
        const page = await open({}, "words");
        const first = '[aria-label="几天的最短时长"]';
        await page.type(first, "99999");
        expect(page.saveButton().disabled).toBe(true);
        await page.type(first, "1");
        expect(page.saveButton().disabled).toBe(false);
        page.saveButton().click();
        await flushPromises();
        expect(page.book()[fuzzyWords.key]).toMatchObject({words: {几天: {min: 1}}});
        expect(page.wrapper.get("[data-book-time-words]").text()).toContain("已修改 1 个词");

        page.host.openSub("words", "");
        await flushPromises();
        await page.click("[data-book-time-reset]");
        page.saveButton().click();
        await flushPromises();
        expect(page.book()).toEqual({});
    });

    it("放弃改动、回到第一级再进来，看到的是存着的那份", async () => {
        const page = await open({}, "calendar");
        await page.click('[data-book-time-template="star"]');
        page.host.pending.value!.discard();
        page.host.closeSub();
        await flushPromises();
        page.host.openSub("calendar", "");
        await flushPromises();
        expect(page.wrapper.get('[data-book-time-template="gregorian"]').attributes("aria-checked")).toBe("true");
        expect(page.book()).toEqual({});
    });
});
