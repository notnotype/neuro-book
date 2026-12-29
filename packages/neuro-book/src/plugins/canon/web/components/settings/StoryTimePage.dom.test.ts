/**
 * StoryTimePage（同名 .md，docs/specs/canon/time.md）：三项都写进这一本书；第 1 天与历法读不出来时不写、留着用户的字。配置服务是产品里
 * 那一份，各层在内存里；日期与历法的读法在 `story-time.test.ts`。
 */

import {GREGORIAN} from "@notnotype/nb-time";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonSettings} from "../../../shared/settings";
import {canonCatalogs} from "../../text";
import StoryTimePage from "./StoryTimePage.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.settings": settingsCatalogs});
const {calendar, dayOne, fuzzyWords} = canonSettings.settings;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function shown<T extends HTMLElement>(selector: string): Promise<T> {
    return await vi.waitFor(() => {
        const found = document.querySelector<T>(selector);
        expect(found, selector).not.toBeNull();
        return found!;
    });
}
const click = async (selector: string): Promise<void> => {
    (await shown<HTMLElement>(selector)).click();
    await flushPromises();
};

async function open(values: Record<string, unknown> = {}) {
    const scene = createSettingsPageScene({plugin: "nbook.canon", settings: [calendar, dayOne, fuzzyWords] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, layer: "project", project: {values}, projectTitle: "雾港"});
    const wrapper = mount(StoryTimePage, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    const day = () => document.querySelector<HTMLInputElement>("input[data-story-day-one]")!;
    return {
        wrapper,
        book: () => scene.host.project!.values(),
        day,
        async writeDay(value: string): Promise<void> {
            day().focus();
            day().value = value;
            day().dispatchEvent(new Event("input", {bubbles: true}));
            day().blur();
            await flushPromises();
        },
        /** 打开编辑窗口、换到源文字；窗口传送到 `body`。 */
        async openSource(entry: string): Promise<HTMLTextAreaElement> {
            await wrapper.get(entry).trigger("click");
            await click('[data-testid="cal-source"]');
            return await shown<HTMLTextAreaElement>("textarea[data-story-time-source]");
        },
        async write(source: HTMLTextAreaElement, value: unknown): Promise<void> {
            source.value = typeof value === "string" ? value : JSON.stringify(value);
            source.dispatchEvent(new Event("input", {bubbles: true}));
            await flushPromises();
        },
        async save(): Promise<void> {
            await click("[data-cal-save]");
            await flushPromises();
        },
    };
}

describe("StoryTimePage", () => {
    it("什么都没填时写着公历与内置的一份；第 1 天离开输入框就写进这本书，清空就去掉", async () => {
        const page = await open();
        expect(page.wrapper.get("[data-story-calendar]").text()).toBe("公历");
        expect(page.wrapper.get("[data-story-words]").text()).toBe("使用内置换算");
        await page.writeDay("1999-10-4");
        expect(page.book()[dayOne.key]).toMatchObject({year: 1999, day: 4});
        expect(page.wrapper.find("[data-story-day-one-problem]").exists()).toBe(false);
        await page.writeDay("");
        expect(page.book()[dayOne.key] ?? null).toBeNull();
    });

    it("第 1 天认不出：不写，留着用户的字并说怎么写；改对就写上", async () => {
        const page = await open();
        await page.writeDay("秋天");
        expect(page.book()).toEqual({});
        expect(page.day().value).toBe("秋天");
        expect(page.wrapper.get("[data-story-day-one-problem]").text()).toContain("年-月-日");
        await page.writeDay("1999-10-4");
        expect(page.wrapper.find("[data-story-day-one-problem]").exists()).toBe(false);
        expect(page.book()[dayOne.key]).toMatchObject({year: 1999});
    });

    it("改历法：源文字写错时说出原因、存不了；写对就存、行上写几个月，还能改回上一份", async () => {
        const page = await open();
        const source = await page.openSource("[data-story-calendar-edit]");
        await page.write(source, "{");
        expect((await shown("[data-cal-status]")).textContent).toContain("内容无效");
        expect((await shown<HTMLButtonElement>("[data-cal-save]")).disabled).toBe(true);
        const own = {...GREGORIAN, months: Array.from({length: 10}, (_, index) => ({id: `x${String(index + 1)}`, name: `${String(index + 1)}月`, days: 36})), leap: []};
        await page.write(source, {calendar: own, dayOne: null, fuzzyWords: null});
        await page.save();
        expect(page.book()).toEqual({[calendar.key]: own});
        expect(page.wrapper.get("[data-story-calendar]").text()).toContain("10 个月");
        await page.wrapper.get("[data-story-time-undo] button").trigger("click");
        await flushPromises();
        expect(page.book()).toEqual({});
    });

    it("改词表：和历法在同一个窗口里改，存下后行上写改了几个词", async () => {
        const page = await open();
        const own = {words: {几天: {min: 3, max: 5, unit: "day"}}};
        await page.write(await page.openSource("[data-story-words-edit]"), {calendar: null, dayOne: null, fuzzyWords: own});
        await page.save();
        expect(page.book()).toEqual({[fuzzyWords.key]: own});
        expect(page.wrapper.get("[data-story-words]").text()).toBe("已修改 1 个词");
    });
});
