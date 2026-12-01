/**
 * EntryPropertiesDialog（同名 .md，docs/specs/canon/author-ui.md 输出 41）：没改过时“保存”不可用、页脚空着；页脚按改了什么汇总
 * （种类、分组只多了首尾空格不算改，清空种类写“未定”，去掉的写出数据会保留）；对话框里任何地方按 Ctrl（⌘）加回车都是保存，组字中的
 * 不算；打开时焦点按入口落下。宿主的写入、成功后切分页在 entry-page.dom.test.ts。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import type {ChecklistItem} from "./component-checklist";
import EntryPropertiesDialog from "./EntryPropertiesDialog.vue";
import type {PlaceDraft, PropertiesDraft, PropertiesFocus} from "./entry-properties";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const item = (value: string, label: string, extra: Partial<ChecklistItem> = {}): ChecklistItem => ({value, label, iconClass: "i-lucide-box", group: "canon", kinds: ["人物"], present: false, restore: false, ...extra});
const ITEMS = [item("look", "形象", {present: true}), item("skills", "技能"), item("panel", "数值", {restore: true})];
const FROM: PlaceDraft = {parent: null, parentName: "", folder: "人物", kind: "人物", order: "keep", appears: null, sameAs: null, sameAsName: ""};

/** 像宿主那样接受控的草稿：发出的新草稿交回去。 */
async function open(draft: Partial<PropertiesDraft> = {}, focus: PropertiesFocus = "kind") {
    const wrapper = mount(EntryPropertiesDialog, {
        props: {open: true, entry: {id: "e1", name: "星瑕"}, from: FROM, draft: {place: FROM, adding: [], removing: [], ...draft}, items: ITEMS, kinds: ["人物", "组织"], focus},
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    await waitUntil("对话框挂出来", () => document.body.querySelector("[data-entry-properties]") !== null);
    const follow = async (): Promise<void> => {
        await wrapper.setProps({draft: wrapper.emitted<[PropertiesDraft]>("update:draft")!.at(-1)![0]});
    };
    const save = (): HTMLButtonElement => document.body.querySelector<HTMLButtonElement>("[data-entry-properties-save]")!;
    const summary = (): string => document.body.querySelector("[data-entry-properties-summary]")?.textContent?.trim() ?? "";
    const kind = (): HTMLInputElement => document.body.querySelector<HTMLInputElement>("[data-entry-properties-kind] input")!;
    return {wrapper, follow, save, summary, kind};
}

const typeInto = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
};

describe("EntryPropertiesDialog", () => {
    it("没改过时“保存”不可用、页脚空着；种类只多了尾部空格不算改；改了种类、勾了加与去，页脚按先后写出来，去掉的写数据会保留", async () => {
        const dialog = await open();
        expect(dialog.save().disabled).toBe(true);
        expect(dialog.summary()).toBe("");
        typeInto(dialog.kind(), "人物 ");
        await dialog.follow();
        expect(dialog.save().disabled).toBe(true);
        expect(dialog.summary()).toBe("");
        typeInto(dialog.kind(), "组织");
        await dialog.follow();
        document.body.querySelector<HTMLElement>("[data-checklist-item='skills']")!.click();
        await dialog.follow();
        document.body.querySelector<HTMLElement>("[data-checklist-item='look']")!.click();
        await dialog.follow();
        expect(dialog.summary()).toBe("种类改成“组织”；加上 技能；去掉 形象（数据会保留，可以再加回来）");
        expect(dialog.save().disabled).toBe(false);
        dialog.save().click();
        expect(dialog.wrapper.emitted("confirm")).toHaveLength(1);
    });

    it("清空种类时汇总写“未定”", async () => {
        const dialog = await open({place: {...FROM, kind: ""}});
        expect(dialog.summary()).toBe("种类改成“未定”");
    });

    it("在左栏的种类上按 Ctrl（⌘）加回车也是保存（只收一次）；没改过时什么也不发；组字中的不算", async () => {
        const unchanged = await open();
        await waitUntil("焦点在种类", () => document.activeElement === unchanged.kind());
        unchanged.kind().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", ctrlKey: true, bubbles: true, cancelable: true}));
        expect(unchanged.wrapper.emitted("confirm")).toBeUndefined();
        unchanged.wrapper.unmount();
        mounted.length = 0;
        document.body.innerHTML = "";

        const dialog = await open({adding: ["skills"]});
        dialog.kind().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", ctrlKey: true, isComposing: true, bubbles: true, cancelable: true}));
        expect(dialog.wrapper.emitted("confirm")).toBeUndefined();
        dialog.kind().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", metaKey: true, bubbles: true, cancelable: true}));
        expect(dialog.wrapper.emitted("confirm")).toHaveLength(1);
        // 在模块的搜索框里按：勾选列表与对话框都认这个键，只保存一次。
        document.body.querySelector<HTMLInputElement>("[data-component-checklist] input")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", ctrlKey: true, bubbles: true, cancelable: true}));
        expect(dialog.wrapper.emitted("confirm")).toHaveLength(2);
    });

    it("从“＋”打开时焦点在模块的搜索框，从出场打开时在出场", async () => {
        await open({}, "modules");
        await waitUntil("焦点在搜索框", () => document.activeElement === document.body.querySelector("[data-component-checklist] input"));
        mounted.pop()!.unmount();
        document.body.innerHTML = "";
        await open({}, "appears");
        await waitUntil("焦点在出场", () => document.body.querySelector("[data-entry-properties-appears]")?.contains(document.activeElement) === true);
    });
});
