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

/** 像宿主那样接受控的草稿：发出的新草稿交回去。`extra` 是对话框的其余属性（写入在途、模板、条目选择器的结果等）。 */
async function open(draft: Partial<PropertiesDraft> = {}, focus: PropertiesFocus = "kind", extra: Record<string, unknown> = {}) {
    const wrapper = mount(EntryPropertiesDialog, {
        props: {open: true, entry: {id: "e1", name: "星瑕"}, from: FROM, draft: {place: FROM, adding: [], removing: [], ...draft}, items: ITEMS, kinds: ["人物", "组织"], focus, ...extra},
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

    it("分组只多了首尾空格不算改（保存不可用、页脚空着）；真改了分组页脚写“改了在设定里的位置”（输出 41）", async () => {
        const dialog = await open({place: {...FROM, folder: "人物 "}});
        expect(dialog.save().disabled).toBe(true);
        expect(dialog.summary()).toBe("");
        mounted.pop()!.unmount();
        document.body.innerHTML = "";
        const moved = await open({place: {...FROM, folder: "人物 · 学院"}});
        expect(moved.save().disabled).toBe(false);
        expect(moved.summary()).toBe("改了在设定里的位置");
    });

    it("写入在途时“保存”“取消”不可用、Escape 关不掉窗口；不在途时 Escape 先问放弃再请求关上（输出 41）", async () => {
        const escape = (): void => {
            const target = document.body.querySelector("[data-entry-properties]") ?? document.body;
            target.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        };
        // 加了模块就是有没保存的改动（dirty）：Escape 先问放不放弃，选“放弃”才请求关上。
        const discard = async (): Promise<void> => {
            await waitUntil("放弃的确认", () => document.body.querySelector("[role='alertdialog']")?.textContent?.includes("放弃没保存的修改") === true);
            [...document.body.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "放弃")!.click();
        };
        const idle = await open({adding: ["skills"]});
        escape();
        expect(idle.wrapper.emitted("update:open")).toBeUndefined();
        await discard();
        await waitUntil("放弃后请求关上", () => idle.wrapper.emitted("update:open") !== undefined);
        expect(idle.wrapper.emitted("update:open")!.at(-1)).toEqual([false]);
        mounted.pop()!.unmount();
        document.body.innerHTML = "";

        const saving = await open({adding: ["skills"]}, "kind", {saving: true});
        const cancel = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "取消")!;
        expect(saving.save().disabled).toBe(true);
        expect(cancel.disabled).toBe(true);
        escape();
        // 没有“发了就收”的同步通道可等：排一个走同一条队列的动作（结束写入后再 Escape 能关上），确认前面那次 Escape 没留下尾巴。
        await saving.wrapper.setProps({saving: false});
        expect(saving.wrapper.emitted("update:open")).toBeUndefined();
        escape();
        await discard();
        await waitUntil("写入结束后 Escape 能关", () => saving.wrapper.emitted("update:open") !== undefined);
    });

    it("入口决定窄时先看哪层：“＋”打开先看“模块”子层，种类与出场打开先看“基本”；无底槽钻入/返回均可双向切换且重新打开按入口重来（输出 38、41）", async () => {
        const pageOf = (): string | null => document.body.querySelector("[data-entry-properties]")!.getAttribute("data-page");
        const modules = await open({}, "modules");
        expect(pageOf()).toBe("modules");
        expect(document.body.querySelector("[data-entry-properties] .nb-ui-trough")).toBeNull();
        // 作者从“模块”子层返回“基本”，再从“基本”钻入“模块”。
        const backButton = document.body.querySelector<HTMLButtonElement>("[data-entry-properties-back]")!;
        expect(backButton.textContent?.trim()).toBe("基本");
        backButton.click();
        await waitUntil("返回基本", () => pageOf() === "basic");
        const enterModules = document.body.querySelector<HTMLButtonElement>("[data-entry-properties-enter-modules]")!;
        expect(enterModules.textContent).toContain("模块");
        expect(enterModules.textContent).toContain("形象");
        enterModules.click();
        await waitUntil("钻入模块", () => pageOf() === "modules");
        // 返回“基本”后关上再打开：仍是入口要的“模块”子层。
        backButton.click();
        await waitUntil("切回基本", () => pageOf() === "basic");
        await modules.wrapper.setProps({open: false});
        await waitUntil("关上", () => document.body.querySelector("[data-entry-properties]") === null);
        await modules.wrapper.setProps({open: true});
        await waitUntil("又开出来", () => document.body.querySelector("[data-entry-properties]") !== null);
        expect(pageOf()).toBe("modules");
        mounted.pop()!.unmount();
        document.body.innerHTML = "";
        for (const focus of ["kind", "appears"] as const) {
            await open({}, focus);
            expect(pageOf()).toBe("basic");
            mounted.pop()!.unmount();
            document.body.innerHTML = "";
        }
    });

    it("改种类不动勾选，只让“适用于”一组与模板一排跟着种类换（输出 41）", async () => {
        const fitting = [item("look", "形象", {present: true}), item("skills", "技能"), item("panel", "数值", {kinds: ["组织"]})];
        const presets = {人物: [{id: "p1", label: "人物模板", components: ["skills"]}], 组织: [{id: "p2", label: "组织模板", components: ["panel"]}]};
        const dialog = await open({adding: ["skills"]}, "kind", {items: fitting, kindPresets: presets});
        const fitsLabel = (): string | undefined => document.body.querySelector("[data-component-checklist] [role='group'][aria-label^='适用于']")?.getAttribute("aria-label") ?? undefined;
        const presetLabels = (): string[] => [...document.body.querySelectorAll("[data-checklist-presets] button")].map((button) => button.textContent?.trim() ?? "");
        const marks = (): string[] => [...document.body.querySelectorAll("[data-checklist-item]")].map((row) => `${row.getAttribute("data-checklist-item")}:${row.querySelector("[data-mark]")?.textContent ?? ""}`);
        expect(fitsLabel()).toBe("适用于人物");
        expect(presetLabels()).toEqual(["人物模板"]);
        const before = marks();
        typeInto(dialog.kind(), "组织");
        await dialog.follow();
        await waitUntil("适用于组织", () => fitsLabel() === "适用于组织");
        await waitUntil("模板换成组织的", () => presetLabels().join() === "组织模板");
        // 只发了种类这一项的新草稿：勾着的加与去都原样。
        const last = dialog.wrapper.emitted<[PropertiesDraft]>("update:draft")!.at(-1)![0];
        expect([last.adding, last.removing]).toEqual([["skills"], []]);
        expect(marks().slice().sort()).toEqual(before.slice().sort());
    });

    it("在设定里的位置：没选马甲写“不是马甲”、没选上级写“无”；顺序有“保持原位”“放在这一层最前”两项，选了发新草稿（输出 41）", async () => {
        const dialog = await open();
        document.body.querySelector<HTMLButtonElement>("[data-entry-properties-place]")!.click();
        await waitUntil("位置一段展开", () => document.body.querySelector("[data-entry-properties-same-as] input") !== null);
        expect(document.body.querySelector<HTMLInputElement>("[data-entry-properties-same-as] input")!.placeholder).toBe("不是马甲");
        expect(document.body.querySelector<HTMLInputElement>("[data-entry-properties-parent] input")!.placeholder).toBe("无");
        const input = [...document.body.querySelectorAll("label")].find((label) => label.textContent?.startsWith("顺序"))!.querySelector("input")!;
        input.focus();
        input.click();
        // 勾选列表的行也是 option：只取顺序选择器自己的。
        const orderOptions = (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>("[role='option']:not([data-checklist-item])")];
        await waitUntil("顺序的两个选项", () => orderOptions().length === 2);
        expect(orderOptions().map((option) => option.textContent?.trim())).toEqual(["保持原位", "放在这一层最前"]);
        orderOptions()[1]!.click();
        await dialog.follow();
        expect(dialog.wrapper.emitted<[PropertiesDraft]>("update:draft")!.at(-1)![0].place.order).toBe("first");
        expect(dialog.summary()).toBe("改了在设定里的位置");
    });
});
