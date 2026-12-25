/**
 * 富文本输入框与源文字输入框同一个合同（同名 .md 的“合同逐项对照”；canon/author-ui.md 输出 44 到 46、48）：受控的整篇、外面换了整篇
 * 只换不同的一段、回声不动、只读、插入过写入前的检查、写不出时不交出。用真实的编辑器、编解码器与内核文法。
 */

import type {Editor} from "@tiptap/core";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import {baselineOf} from "../../entry-check";
import {FIELDS_TAG} from "../../../shared/tags";
import {failingView, TagProbe, tagScene} from "../../testing/tags";
import type {EntryTextValue} from "./entry-text";
import EntryRichInput from "./EntryRichInput.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

const mounted: Array<ReturnType<typeof mount>> = [];
const show = (props: Record<string, unknown>) => {
    const wrapper = mount(EntryRichInput, {props: {label: "主文字", modelValue: "", ...props}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
};
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

type Exposed = {focus(caret?: "start" | "end"): void; cursorOffset(): number | null; insert(text: string): boolean};
const exposed = (wrapper: ReturnType<typeof mount>) => wrapper.vm as unknown as Exposed;
const prose = (wrapper: ReturnType<typeof mount>) => wrapper.get(".entry-rich__prose").element as HTMLElement;
/** 顶层的小块（条件里各支的小块不算）。 */
const chips = (wrapper: ReturnType<typeof mount>, kind?: string) => [...(wrapper.element as HTMLElement).querySelectorAll<HTMLElement>("[data-entry-chip]")].filter((chip) => chip.parentElement?.closest("[data-entry-chip]") === null && (kind === undefined || chip.dataset.entryChip === kind));
const emitted = (wrapper: ReturnType<typeof mount>) => (wrapper.emitted("update:modelValue") ?? []).map((event) => event[0] as string);

const SOURCE = '## 现在\n\n魔力 <V of="panel.魔力" />，<If test="panel.魔力 >= 1000">还能变身。<Else />不够。</If>\n\n- 一项\n- 两项\n';

describe("富文本输入框的合同", () => {
    it("读入整篇：标签是小块、条件是一个小块；什么都不改就不交出", async () => {
        const wrapper = show({modelValue: SOURCE});
        await flushPromises();
        expect(chips(wrapper).map((chip) => chip.dataset.entryChip)).toEqual(["value", "if"]);
        expect(prose(wrapper).textContent).toContain("魔力");
        expect(emitted(wrapper)).toEqual([]);
    });

    it("插入一段写法：读成小块插在光标处，整篇照打字一样交出；没改的块原样", async () => {
        const wrapper = show({modelValue: SOURCE});
        await flushPromises();
        exposed(wrapper).focus("end");
        expect(exposed(wrapper).insert('<V of="panel.上限" />')).toBe(true);
        await flushPromises();
        const last = emitted(wrapper).at(-1)!;
        expect(last.startsWith('## 现在\n\n魔力 <V of="panel.魔力" />，<If test="panel.魔力 >= 1000">还能变身。<Else />不够。</If>\n\n')).toBe(true);
        expect(last).toContain('<V of="panel.上限" />');
        expect(chips(wrapper, "value").length).toBe(2);
    });

    it("插入写坏的写法：不插、返回假；只读时也返回假", async () => {
        const wrapper = show({modelValue: "甲"});
        await flushPromises();
        exposed(wrapper).focus("end");
        expect(exposed(wrapper).insert('<V of="" />')).toBe(false);
        expect(emitted(wrapper)).toEqual([]);
        await wrapper.setProps({readonly: true});
        expect(exposed(wrapper).insert('<V of="panel.a" />')).toBe(false);
    });

    it("外面换了整篇：显示换成新的、不交出；与最近交出的相同是回声，不动", async () => {
        const wrapper = show({modelValue: "第一段。"});
        await flushPromises();
        await wrapper.setProps({modelValue: '第一段。\n\n别处加的 <Ref id="e2" />。'});
        await flushPromises();
        expect(prose(wrapper).textContent).toContain("别处加的");
        expect(chips(wrapper, "ref").length).toBe(1);
        expect(emitted(wrapper)).toEqual([]);
        // 作者插入以后，父组件把交出的整篇原样传回：不重读（编辑器里的文档对象不换）。
        exposed(wrapper).focus("end");
        exposed(wrapper).insert("尾巴");
        await flushPromises();
        const before = wrapper.get(".entry-rich__prose").element.innerHTML;
        await wrapper.setProps({modelValue: emitted(wrapper).at(-1)!});
        await flushPromises();
        expect(wrapper.get(".entry-rich__prose").element.innerHTML).toBe(before);
    });

    it("只读：编辑区不可编辑，标记在根上", async () => {
        const wrapper = show({modelValue: "甲", readonly: true});
        await flushPromises();
        expect(prose(wrapper).getAttribute("contenteditable")).toBe("false");
        expect(wrapper.get("[data-rich-input]").attributes("data-readonly")).toBe("");
        await wrapper.setProps({readonly: false});
        expect(prose(wrapper).getAttribute("contenteditable")).toBe("true");
    });

    it("光标偏移：在第二块里时是前面写出的长度加块内偏移", async () => {
        const wrapper = show({modelValue: "第一段。\n\n第二段。"});
        await flushPromises();
        exposed(wrapper).focus("end");
        expect(exposed(wrapper).cursorOffset()).toBe("第一段。\n\n第二段。".length);
        exposed(wrapper).focus("start");
        expect(exposed(wrapper).cursorOffset()).toBe(0);
    });

    it("按整篇源文的偏移放光标、再读回偏移：小块按它的原文算，在小块后、第二块里都对得上", async () => {
        const source = '魔力 <V of="panel.魔力" />。\n\n第二段 **强调** 后。';
        const wrapper = show({modelValue: source});
        await flushPromises();
        type Offsets = Exposed & {focus(caret: number): void};
        for (const offset of [0, source.indexOf("。"), source.indexOf("第二段"), source.indexOf("后")]) {
            (wrapper.vm as unknown as Offsets).focus(offset);
            expect(exposed(wrapper).cursorOffset()).toBe(offset);
        }
    });

    it("列表、引用、代码块、表格里：光标偏移随位置不减、不越出整篇，按字放回去读得回原处", async () => {
        type Offsets = Exposed & {focus(caret: number): void};
        const cases: ReadonlyArray<{source: string; points: readonly string[]}> = [
            {source: "- 甲甲\n- 乙乙\n\n后文", points: ["甲甲", "乙乙", "后文"]},
            {source: "前文\n\n- 甲甲\n- 乙乙\n- 丙丙\n\n后文", points: ["甲甲", "乙乙", "丙丙", "后文"]},
            {source: "> 引一\n>\n> 引二\n\n后文", points: ["引一", "引二", "后文"]},
            {source: "前文\n\n```\n甲甲\n乙乙\n```\n\n后文", points: ["甲甲", "乙乙", "后文"]},
            {source: "前文\n\n| 甲 | 乙 |\n| - | - |\n| 丙 | 丁 |\n\n后文", points: ["前文", "后文"]},
        ];
        for (const {source, points} of cases) {
            const wrapper = show({modelValue: source});
            await flushPromises();
            const editor = editorOf(wrapper);
            let last = 0;
            // 只走光标放得下的位置（段落里）；节点之间的位置光标到不了。
            for (let pos = 0; pos <= editor.state.doc.content.size; pos += 1) {
                if (!editor.state.doc.resolve(pos).parent.inlineContent) continue;
                editor.commands.setTextSelection(pos);
                const offset = exposed(wrapper).cursorOffset();
                expect(offset, `${JSON.stringify(source)} 位置 ${pos}`).not.toBeNull();
                expect(offset!).toBeGreaterThanOrEqual(last);
                expect(offset!).toBeLessThanOrEqual(source.length);
                last = offset!;
            }
            for (const point of points) {
                // 一项的开头与中间一个字的后面。
                for (const offset of [source.indexOf(point), source.indexOf(point) + 1]) {
                    (wrapper.vm as unknown as Offsets).focus(offset);
                    expect(exposed(wrapper).cursorOffset(), `${JSON.stringify(source)} 偏移 ${offset}`).toBe(offset);
                }
            }
            wrapper.unmount();
        }
    });

    it("没登记的标签：基线里有的插得进，没有的不插", async () => {
        const wrapper = show({modelValue: "状态 <StatusBar />", baseline: new Set(["<StatusBar />"])});
        await flushPromises();
        exposed(wrapper).focus("end");
        expect(exposed(wrapper).insert("<StatusBar />")).toBe(true);
        expect(exposed(wrapper).insert("<Gauge />")).toBe(false);
    });

    it("写不出（粘进来的小块原文读不回来）：不交出，输入框下面写原因；撤销以后原因收起、照常交出", async () => {
        const wrapper = show({modelValue: "甲"});
        await flushPromises();
        exposed(wrapper).focus("end");
        const data = new DataTransfer();
        data.setData("text/html", '<span data-canon-entry-tag data-source="不是标签">不是标签</span>');
        prose(wrapper).dispatchEvent(new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}));
        await flushPromises();
        expect(emitted(wrapper)).toEqual([]);
        expect(wrapper.get("[data-rich-unwritable]").text()).toBe("这一处写不出，撤销上一步再改");
        prose(wrapper).dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
        exposed(wrapper).insert("乙");
        await flushPromises();
        expect(wrapper.find("[data-rich-unwritable]").exists()).toBe(false);
        expect(emitted(wrapper).at(-1)).toBe("甲乙");
    });
});

const VALUE_SOURCE = '魔力 <V of="panel.魔力" />，好感 <V entry="e2" of="panel.好感度" />，翻倍 <V expr="panel.魔力 * 2" />。<If test="panel.魔力 >= 1000">还能变身，<V of="panel.魔力" /> 够了。<Else />不够。</If>';
const fields = [{path: "panel.魔力", label: "魔力", group: "数值", display: "1,200"}];
/** 照内核的形状给 VALUE_SOURCE 的值表。 */
function valuesFor(source: string, taken: number | null): EntryTextValue[] {
    const at = (needle: string, from = 0) => source.indexOf(needle, from);
    const ifAt = at("<If");
    return [
        {tag: "V", start: at('<V of="panel.魔力" />'), path: "panel.魔力", raw: 1500, display: "1,500"},
        {tag: "V", start: at("<V entry"), path: "panel.好感度", entry: "e2", raw: 40, display: "40"},
        {tag: "V", start: at("<V expr"), expr: "panel.魔力 * 2", raw: 3000, display: "3,000"},
        {tag: "If", start: ifAt, result: taken === 0, taken},
        {tag: "V", start: at('<V of="panel.魔力" />', ifAt), path: "panel.魔力", raw: 1500, display: "1,500"},
    ] as unknown as EntryTextValue[];
}

describe("小块的值（canon/author-ui.md 输出 48）", () => {
    it("还没有值表：本条目的字段马上显示这一页的值，别的条目与计算是“计算中”，条件是“计算中”", async () => {
        const wrapper = show({modelValue: VALUE_SOURCE, self: "e1", fields});
        await flushPromises();
        // 条件里没显示的支也在 DOM 里（隐藏着）：条件只看它的占位。
        const shown = (chip: HTMLElement) => (chip.dataset.entryChip === "if" ? chip.querySelector(".entry-chip--if")?.textContent : chip.textContent)?.trim();
        expect(chips(wrapper).map((chip) => [chip.dataset.entryChip, chip.dataset.chipState, shown(chip)])).toEqual([
            ["value", "value", "1,200"],
            ["value", "pending", "panel.好感度"],
            ["calc", "pending", "panel.魔力 * 2"],
            ["if", "pending", "条件"],
        ]);
        await wrapper.setProps({computing: false});
        expect(chips(wrapper).map((chip) => chip.dataset.chipState)).toEqual(["value", "uncomputed", "uncomputed", "uncomputed"]);
    });

    it("值表到了：按原文挂到小块上，条件只画生效的那一支、支里的取值也有值", async () => {
        const wrapper = show({modelValue: VALUE_SOURCE, self: "e1", fields});
        await flushPromises();
        await wrapper.setProps({values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, 0)}});
        await flushPromises();
        expect(chips(wrapper).map((chip) => [chip.dataset.chipState, chip.dataset.chipBranch ?? null])).toEqual([["value", null], ["value", null], ["value", null], ["value", "0"]]);
        expect(chips(wrapper).slice(0, 3).map((chip) => chip.textContent?.trim())).toEqual(["1,500", "40", "3,000"]);
        const condition: HTMLElement = chips(wrapper, "if")[0]!;
        const shown = [...condition.querySelectorAll<HTMLElement>(".entry-if__branch")].filter((branch) => !branch.hidden);
        expect(shown.map((branch) => branch.textContent?.replace(/\s+/gu, ""))).toEqual(["还能变身，1,500够了。"]);
        // 没有一支成立：淡的占位。
        await wrapper.setProps({values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, null)}});
        await flushPromises();
        expect(chips(wrapper, "if")[0]!.dataset.chipState).toBe("no-branch");
        // 显示全部分支：每支都画。
        await wrapper.setProps({showBranches: true});
        const branches = () => [...(chips(wrapper, "if")[0] as HTMLElement).querySelectorAll<HTMLElement>(".entry-if__branch")];
        expect(branches().filter((branch) => !branch.hidden).length).toBe(2);
        // 翻开的这一次没生效的几支淡入；之后值表再到、重画时不重放。
        expect(branches().map((branch) => branch.classList.contains("entry-if__branch--entering"))).toEqual([true, true]);
        await wrapper.setProps({values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, 0)}});
        await flushPromises();
        expect(branches().map((branch) => branch.classList.contains("entry-if__branch--entering"))).toEqual([false, false]);
    });

    it("小块的读屏名字：种类、显示名、值与状态；顶层小块是按钮", async () => {
        const wrapper = show({modelValue: '<V of="panel.魔力" /> <V expr="panel.魔力 * 2" /> <If test="panel.魔力 > 1">强<Else />弱</If>', self: "e1", fields, computing: true});
        await flushPromises();
        expect(chips(wrapper).map((chip) => [chip.getAttribute("role"), chip.getAttribute("aria-label")])).toEqual([
            ["button", "取值 魔力：1,200"],
            ["button", "计算 panel.魔力 * 2，计算中"],
            ["button", '条件 <If test="panel.魔力 > 1">，计算中'],
        ]);
    });

    it("挂载时就带着值表（刚点“编辑”时用阅读视图的那份当初值）：一开始就是值，不先画计算中", async () => {
        const wrapper = show({modelValue: VALUE_SOURCE, self: "e1", fields, values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, 0)}});
        await flushPromises();
        expect(chips(wrapper).map((chip) => chip.dataset.chipState)).toEqual(["value", "value", "value", "value"]);
    });

    it("值表对不上它说的那一版源文：这一批不用，小块留着原来的样子", async () => {
        const wrapper = show({modelValue: VALUE_SOURCE, self: "e1", fields});
        await flushPromises();
        await wrapper.setProps({values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, 0).slice(1)}});
        await flushPromises();
        expect(chips(wrapper, "calc")[0]!.dataset.chipState).toBe("pending");
    });

    it("输入法正在组字时不换值，组完再换", async () => {
        const wrapper = show({modelValue: VALUE_SOURCE, self: "e1", fields});
        await flushPromises();
        prose(wrapper).dispatchEvent(new CompositionEvent("compositionstart", {bubbles: true}));
        await wrapper.setProps({values: {source: VALUE_SOURCE, values: valuesFor(VALUE_SOURCE, 0)}});
        await flushPromises();
        expect(chips(wrapper, "calc")[0]!.dataset.chipState).toBe("pending");
        prose(wrapper).dispatchEvent(new CompositionEvent("compositionend", {bubbles: true}));
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(chips(wrapper, "calc")[0]!.dataset.chipState).toBe("value");
    });
});

const key = (target: Element, name: string, init: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true, ...init}));
/** 浮层与列表传送到 body：在整页里找。 */
const popover = () => document.body.querySelector<HTMLElement>("[data-chip-popover]");
const field = (name: string) => document.body.querySelector<HTMLInputElement>(`[data-chip-field="${name}"]`)!;
const action = (name: string) => document.body.querySelector<HTMLButtonElement>(`[data-chip-action="${name}"]`)!;
const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
};
/** Tiptap 把编辑器挂在编辑区的 DOM 上：测试用它的命令放选区（左右键越过小块先选中它要量布局，happy-dom 里不成，留给 e2e）。 */
const editorOf = (wrapper: ReturnType<typeof mount>) => (prose(wrapper) as HTMLElement & {editor: Editor}).editor;
/** 选中第 `index` 个小块（节点选区），再按 Enter 打开浮层（键盘的开法，输出 48）。 */
async function openChip(wrapper: ReturnType<typeof mount>, index = 0): Promise<void> {
    const editor = editorOf(wrapper);
    const positions: number[] = [];
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "canonEntryTag" || node.type.name === "canonEntryIf") positions.push(pos);
        return true;
    });
    // 不用 `commands.focus()`：它在下一帧才聚焦，那时浮层已经开着，焦点回到编辑区会让浮层当作移到外面而关上。
    editor.view.focus();
    editor.commands.setNodeSelection(positions[index]!);
    key(prose(wrapper), "Enter");
    await flushPromises();
}
const openFirstChip = (wrapper: ReturnType<typeof mount>) => openChip(wrapper, 0);
const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].map((item) => item.textContent?.trim() ?? "");

describe("改小块（canon/author-ui.md 输出 48）", () => {
    it("计算：改式子按“应用”，过了检查才落、一次是一个撤销步；焦点回编辑器、小块仍选中", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" /> 之后'});
        await flushPromises();
        await openFirstChip(wrapper);
        expect(popover()?.dataset.chipPopover).toBe("calc");
        expect(field("expr").value).toBe("panel.魔力 * 2");
        type(field("expr"), "panel.魔力 * 3");
        await flushPromises();
        // 还没应用：不交出。
        expect(emitted(wrapper)).toEqual([]);
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('<V expr="panel.魔力 * 3" /> 之后'));
        expect(popover()).toBeNull();
        // 应用自己换掉了小块：不算“没应用的改动被丢弃”。
        expect(wrapper.emitted("discarded")).toBeUndefined();
        await vi.waitFor(() => expect(document.activeElement).toBe(prose(wrapper)));
        expect(prose(wrapper).querySelector(".ProseMirror-selectednode")?.getAttribute("data-entry-chip")).toBe("calc");
        key(prose(wrapper), "z", {ctrlKey: true});
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('<V expr="panel.魔力 * 2" /> 之后');
    });

    it("写得不对：不落，浮层里写原因，作者打的字留着；改对了再应用就落", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" />'});
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 *");
        action("apply").click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-chip-problem]")).not.toBeNull());
        expect(document.body.querySelector("[data-chip-problem]")!.textContent).toContain("写得不对");
        expect(field("expr").value).toBe("panel.魔力 *");
        expect(emitted(wrapper)).toEqual([]);
        type(field("expr"), 'panel.名字 == "甲"');
        action("apply").click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-chip-problem]")!.textContent).toBe("判断与式子里不能有双引号，字符串用单引号"));
        type(field("expr"), "panel.魔力 * 4");
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('<V expr="panel.魔力 * 4" />'));
    });

    it("条件：改一支的文字、加“否则如果”，应用后是一个条件；现在生效的那支标出来", async () => {
        const source = '<If test="panel.魔力 >= 1000">强<Else />弱</If>';
        const wrapper = show({modelValue: source, values: {source, values: [{tag: "If", start: 0, result: false, taken: 1}] as unknown as EntryTextValue[]}});
        await flushPromises();
        await openFirstChip(wrapper);
        expect(popover()?.dataset.chipPopover).toBe("if");
        expect(document.body.querySelector('[data-taken] [data-chip-field^="test"]')).toBeNull();
        expect(document.body.querySelector('[data-taken] [data-chip-field="branch-1"]')).not.toBeNull();
        type(field("branch-1"), "弱，还剩 <V of=\"panel.魔力\" />");
        action("add-branch").click();
        await flushPromises();
        type(field("test-1"), "panel.魔力 > 0");
        type(field("branch-1"), "一般");
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('<If test="panel.魔力 >= 1000">强<ElseIf test="panel.魔力 > 0" />一般<Else />弱，还剩 <V of="panel.魔力" /></If>'));
        expect(chips(wrapper).map((chip) => chip.dataset.entryChip)).toEqual(["if"]);
    });

    it("条件的一支里写了闭标签（会把条件切开）：读不成一个小块，不落", async () => {
        const wrapper = show({modelValue: '<If test="panel.魔力 > 0">有<Else />没有</If>'});
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("branch-0"), "有</If>多");
        action("apply").click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-chip-problem]")?.textContent).toBe("这样写读不成一个小块，到源文字里改"));
        expect(emitted(wrapper)).toEqual([]);
    });

    it("删掉一个小块；Esc 关上浮层、焦点回编辑器且小块仍选中", async () => {
        const wrapper = show({modelValue: '甲<V of="panel.魔力" />乙', fields});
        await flushPromises();
        await openChip(wrapper, 0);
        expect(popover()?.dataset.chipPopover).toBe("value");
        expect(document.body.querySelector("[data-chip-value]")?.textContent).toBe("1,200");
        expect(chips(wrapper, "value")[0]!.getAttribute("aria-expanded")).toBe("true");
        key(popover()!, "Escape");
        await vi.waitFor(() => expect(document.activeElement).toBe(prose(wrapper)));
        expect(popover()).toBeNull();
        expect(chips(wrapper, "value")[0]!.getAttribute("aria-expanded")).toBe("false");
        expect(prose(wrapper).querySelector(".ProseMirror-selectednode")?.getAttribute("data-entry-chip")).toBe("value");
        key(prose(wrapper), "Enter");
        await flushPromises();
        action("remove").click();
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe("甲乙");
    });

    it("撤销、外面换了整篇让小块不在了：浮层关上；有没应用的字时发 discarded", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" />'});
        await flushPromises();
        await openFirstChip(wrapper);
        await wrapper.setProps({modelValue: "别处改成了这样"});
        await flushPromises();
        expect(popover()).toBeNull();
        expect(wrapper.emitted("discarded")).toBeUndefined();
        await wrapper.setProps({modelValue: '<V expr="panel.魔力 * 2" />'});
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 * 5");
        await wrapper.setProps({readonly: true});
        await flushPromises();
        expect(popover()).toBeNull();
        expect(wrapper.emitted("discarded")).toHaveLength(1);
    });

    it("外面换了整篇、只改了别的段落：小块还在，浮层照样关上、没应用的字丢弃", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" />\n\n第二段。'});
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 * 7");
        await wrapper.setProps({modelValue: '<V expr="panel.魔力 * 2" />\n\n别处改的第二段。'});
        await flushPromises();
        expect(chips(wrapper, "calc")).toHaveLength(1);
        expect(popover()).toBeNull();
        expect(wrapper.emitted("discarded")).toHaveLength(1);
    });

    it("撤销让锚着的小块不在了：浮层关上，没应用的字丢弃", async () => {
        const wrapper = show({modelValue: "甲"});
        await flushPromises();
        exposed(wrapper).focus("end");
        exposed(wrapper).insert('<V expr="panel.魔力 * 2" />');
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 * 9");
        key(prose(wrapper), "z", {ctrlKey: true});
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe("甲");
        expect(popover()).toBeNull();
        expect(wrapper.emitted("discarded")).toHaveLength(1);
    });

});

describe("插入小块：{ 与 @（canon/author-ui.md 输出 48）", () => {
    const fieldsTwo = [...fields, {path: "character.年龄", label: "年龄", group: "人物", display: null}];

    it("{ 打开字段列表：最前面是条件与计算，后面是本条目的字段；选字段插入取值，马上显示这一页的值", async () => {
        const wrapper = show({modelValue: "甲", self: "e1", fields: fieldsTwo});
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "{");
        await flushPromises();
        expect(options()).toEqual([
            expect.stringContaining("条件"),
            expect.stringContaining("计算"),
            expect.stringContaining("数值 · 魔力"),
            expect.stringContaining("人物 · 年龄"),
        ]);
        const search = document.body.querySelector<HTMLInputElement>("[data-chip-menu] input")!;
        type(search, "魔力");
        await flushPromises();
        expect(options()).toEqual([expect.stringContaining("数值 · 魔力")]);
        key(search, "Enter");
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('甲<V of="panel.魔力" />');
        expect(chips(wrapper, "value")[0]!.textContent?.trim()).toBe("1,200");
        expect(options()).toEqual([]);
        // 光标在新小块后面：接着打的字接在后面，不把它换掉（同打字：替换选区）。
        const editor = editorOf(wrapper);
        editor.view.dispatch(editor.state.tr.insertText("乙"));
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('甲<V of="panel.魔力" />乙');
    });

    it("{ 后按 Esc：列表关上，补回一个 {", async () => {
        const wrapper = show({modelValue: "甲", fields});
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "{");
        await flushPromises();
        key(document.body.querySelector("[data-chip-menu] input")!, "Escape");
        await flushPromises();
        expect(options()).toEqual([]);
        expect(emitted(wrapper).at(-1)).toBe("甲{");
    });

    it("{ 里选“计算”：先在浮层里写式子，应用了才插进去", async () => {
        const wrapper = show({modelValue: "甲", fields});
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "{");
        await flushPromises();
        const search = document.body.querySelector<HTMLInputElement>("[data-chip-menu] input")!;
        type(search, "计算");
        await flushPromises();
        key(search, "Enter");
        await flushPromises();
        expect(popover()?.dataset.chipPopover).toBe("calc");
        expect(emitted(wrapper)).toEqual([]);
        type(field("expr"), "panel.魔力 + 1");
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('甲<V expr="panel.魔力 + 1" />'));
        // 应用以后焦点回编辑区、光标在新小块后面（排在原语还焦点之后的那个定时器里）。
        await vi.waitFor(() => expect(document.activeElement).toBe(prose(wrapper)));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const editor = editorOf(wrapper);
        editor.view.dispatch(editor.state.tr.insertText("乙"));
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('甲<V expr="panel.魔力 + 1" />乙');
    });

    it("@ 打开条目列表：按搜索词找，选了插入条目引用；没有找条目的入口时 @ 照字打", async () => {
        const queries: string[] = [];
        const find = async (query: string) => {
            queries.push(query);
            return {ok: true as const, items: [{id: "e2", name: "星瑾"}, {id: "e3", name: "星瑕"}].filter((item) => item.name.includes(query))};
        };
        const wrapper = show({modelValue: "见到", find});
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "@");
        await vi.waitFor(() => expect(options()).toEqual(["星瑾", "星瑕"]));
        const search = document.body.querySelector<HTMLInputElement>("[data-chip-menu] input")!;
        type(search, "瑕");
        await vi.waitFor(() => expect(options()).toEqual(["星瑕"]));
        key(search, "Enter");
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('见到<Ref id="e3" />');
        expect(queries[0]).toBe("");

        const plain = show({modelValue: "见到"});
        await flushPromises();
        exposed(plain).focus("end");
        expect(key(prose(plain), "@")).toBe(true);
        expect(options()).toEqual([]);
    });

    it("行内代码里打 { 不弹列表", async () => {
        const wrapper = show({modelValue: "`代码`", fields});
        await flushPromises();
        editorOf(wrapper).commands.setTextSelection(2);
        key(prose(wrapper), "{");
        await flushPromises();
        expect(options()).toEqual([]);
    });
});

describe("插入与改小块的边角（canon/author-ui.md 输出 48）", () => {
    const search = () => document.body.querySelector<HTMLInputElement>("[data-chip-menu] input")!;
    const openBrace = async (wrapper: ReturnType<typeof mount>) => {
        key(prose(wrapper), "{");
        await flushPromises();
    };

    it("{ 后按空格：列表关上，补回“{ ”；筛选不分大小写；点到列表外：关上、不补字", async () => {
        const wrapper = show({modelValue: "甲", fields: [...fields, {path: "panel.mana", label: "Mana", group: "Stats", display: "3"}]});
        await flushPromises();
        exposed(wrapper).focus("end");
        await openBrace(wrapper);
        key(search(), " ");
        await flushPromises();
        // 段末的空格写成字符引用（写出时不被当作行尾空白去掉）。
        expect([options(), prose(wrapper).textContent, emitted(wrapper).at(-1)]).toEqual([[], "甲{ ", "甲{&#x20;"]);
        await openBrace(wrapper);
        type(search(), "MANA");
        await flushPromises();
        expect(options()).toEqual([expect.stringContaining("Stats · Mana")]);
        document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await flushPromises();
        expect([options(), emitted(wrapper).at(-1)]).toEqual([[], "甲{&#x20;"]);
    });

    it("{ 里选“计算”后按 Esc 取消：不选中插入点后面紧挨着的小块；编辑区不带展开状态；点到正文别处浮层收起", async () => {
        const wrapper = show({modelValue: '甲<V of="panel.魔力" />', fields});
        await flushPromises();
        const editor = editorOf(wrapper);
        editor.view.focus();
        // “甲”后面、小块前面。
        editor.commands.setTextSelection(2);
        const openCalc = async () => {
            await openBrace(wrapper);
            type(search(), "计算");
            await flushPromises();
            key(search(), "Enter");
            await vi.waitFor(() => expect(popover()?.dataset.chipPopover).toBe("calc"));
        };
        await openCalc();
        expect(prose(wrapper).hasAttribute("aria-expanded")).toBe(false);
        key(field("expr"), "Escape");
        await vi.waitFor(() => expect(document.activeElement).toBe(prose(wrapper)));
        // 焦点先还回来，浮层晚一步才卸下。
        await vi.waitFor(() => expect(popover()).toBeNull());
        // 选中会排在原语还焦点之后：等同样的一个定时器再看。
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect([prose(wrapper).querySelector(".ProseMirror-selectednode"), editor.state.selection.from, emitted(wrapper)]).toEqual([null, 2, []]);

        await openCalc();
        // 原语在浮层挂上之后用零延迟的定时器才装“点到外面”的监听：等同样的一个定时器再点。
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 0));
        prose(wrapper).dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await vi.waitFor(() => expect(popover()).toBeNull());
        expect(emitted(wrapper)).toEqual([]);
    });

    it("“换一个”：在小块上打开字段列表（没有条件与计算），选了就换掉它", async () => {
        const wrapper = show({modelValue: '甲<V entry="e2" of="panel.存款" />', self: "e1", fields: [...fields, {path: "character.年龄", label: "年龄", group: "人物", display: null}]});
        await flushPromises();
        await openChip(wrapper, 0);
        action("replace").click();
        await vi.waitFor(() => expect(options().length).toBeGreaterThan(0));
        expect(popover()).toBeNull();
        expect(options()).toEqual([expect.stringContaining("数值 · 魔力"), expect.stringContaining("人物 · 年龄")]);
        type(search(), "年龄");
        await flushPromises();
        key(search(), "Enter");
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe('甲<V of="character.年龄" />');
    });

    it("按了“应用”、还没做检查就关上了浮层：这次不落", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" />'});
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 * 3");
        await flushPromises();
        action("apply").click();
        key(field("expr"), "Escape");
        await vi.waitFor(() => expect(popover()).toBeNull());
        // 等过“应用”等的那一帧加一个定时器。
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        await flushPromises();
        expect(emitted(wrapper)).toEqual([]);
    });

    it("按了“应用”、还没做检查就换去开了另一个小块：这次不落，也不落到另一个上", async () => {
        const wrapper = show({modelValue: '<V expr="panel.魔力 * 2" /> 与 <V expr="panel.魔力 * 5" />'});
        await flushPromises();
        await openChip(wrapper, 0);
        type(field("expr"), "panel.魔力 * 3");
        await flushPromises();
        action("apply").click();
        // 同一轮里选中第二个小块按 Enter（不等“应用”等的那一帧）。
        const editor = editorOf(wrapper);
        let second = -1;
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === "canonEntryTag") second = pos;
            return true;
        });
        editor.commands.setNodeSelection(second);
        key(prose(wrapper), "Enter");
        await vi.waitFor(() => expect(field("expr").value).toBe("panel.魔力 * 5"));
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        await flushPromises();
        expect([emitted(wrapper), field("expr").value]).toEqual([[], "panel.魔力 * 5"]);
    });

    it("应用完马上再点开一个小块：还焦点的那一步不把焦点拉回编辑区，新开的浮层留着", async () => {
        // 应用一交出整篇就（在同一轮的微任务里，早于还焦点的那个定时器）选中小块按 Enter。
        let reopened = false;
        const wrapper = show({
            "modelValue": '<V expr="panel.魔力 * 2" /> 之后',
            "onUpdate:modelValue": () => queueMicrotask(() => {
                if (reopened) return;
                reopened = true;
                // 不先聚焦编辑区：焦点从还开着的旧浮层移走，会让同一个浮层当作焦点移到外面而关上（真实的点击里旧浮层已经关了）。
                const editor = editorOf(wrapper);
                editor.commands.setNodeSelection(1);
                key(prose(wrapper), "Enter");
            }),
        });
        await flushPromises();
        await openFirstChip(wrapper);
        type(field("expr"), "panel.魔力 * 3");
        await flushPromises();
        action("apply").click();
        await vi.waitFor(() => expect(reopened).toBe(true));
        expect(emitted(wrapper).at(-1)).toBe('<V expr="panel.魔力 * 3" /> 之后');
        await vi.waitFor(() => expect(popover()?.dataset.chipPopover).toBe("calc"));
        await new Promise((resolve) => setTimeout(resolve, 0));
        await flushPromises();
        expect([popover()?.dataset.chipPopover, field("expr").value]).toEqual(["calc", "panel.魔力 * 3"]);
    });

    it("复制一个条件小块粘到别处：写出的是同一段写法；粘进来的纯文字里的 <V 照字写，不读成标签", async () => {
        const condition = '<If test="panel.魔力 >= 1000">强<Else />弱</If>';
        const wrapper = show({modelValue: `甲${condition}\n\n乙`, fields});
        await flushPromises();
        const editor = editorOf(wrapper);
        let at = -1;
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === "canonEntryIf") at = pos;
            return true;
        });
        const {dom} = editor.view.serializeForClipboard(editor.state.doc.slice(at, at + editor.state.doc.nodeAt(at)!.nodeSize));
        editor.view.focus();
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        editor.view.pasteHTML(dom.innerHTML);
        await flushPromises();
        expect(emitted(wrapper).at(-1)).toBe(`甲${condition}\n\n乙${condition}`);
        editor.view.pasteText('<V of="panel.魔力" />');
        await flushPromises();
        expect(chips(wrapper, "value")).toEqual([]);
        expect(emitted(wrapper).at(-1)).toBe(`甲${condition}\n\n乙${condition}\\<V of="panel.魔力" />`);
    });
});

describe("登记的标签（canon/author-ui.md 输出 10、48）", () => {
    const BAR = '魔力 <StatBar of="panel.魔力" />';
    const at = BAR.indexOf("<StatBar");
    const registered = (description = "一条“魔力”进度条，3,110") => ({source: BAR, values: [{tag: "StatBar", start: at, registered: true, attributes: {of: "panel.魔力"}, values: {"panel.魔力": {path: "panel.魔力", entry: null, label: "魔力", raw: 3110, display: "3,110"}}, description}] as unknown as EntryTextValue[]});
    const tagChip = (wrapper: ReturnType<typeof mount>) => chips(wrapper, "tag")[0]!;
    const fieldsHere = [{path: "panel.魔力", label: "魔力", group: "数值", display: "3,110"}];

    it("登记表还没读到时照等值画，读到、界面交了以后挂插件的组件；界面没交时写描述、悬停写原因", async () => {
        const scene = tagScene();
        const wrapper = show({modelValue: BAR, tags: scene.kit, values: registered(), fields: fieldsHere});
        await flushPromises();
        expect(tagChip(wrapper).dataset.chipState).toBe("value");
        expect(document.body.querySelector("[data-probe]")).toBeNull();
        scene.load();
        await flushPromises();
        expect([tagChip(wrapper).dataset.chipState, tagChip(wrapper).textContent?.trim(), tagChip(wrapper).title]).toEqual(["view-missing", "一条“魔力”进度条，3,110", "插件没有交这个标签的界面"]);
        expect(tagChip(wrapper).getAttribute("aria-label")).toContain("插件没有交这个标签的界面");
        scene.publish("StatBar", TagProbe);
        await flushPromises();
        const probe = tagChip(wrapper).querySelector<HTMLElement>("[data-probe]");
        expect([tagChip(wrapper).dataset.chipState, probe?.dataset.probeState, probe?.textContent]).toEqual(["value", "value", "一条“魔力”进度条，3,110"]);
    });

    it("值还没回来是等值，整篇不算时是“没有算”，不一直画骨架", async () => {
        const scene = tagScene();
        scene.load();
        scene.publish("StatBar", TagProbe);
        const wrapper = show({modelValue: BAR, tags: scene.kit, computing: true});
        await flushPromises();
        expect(tagChip(wrapper).querySelector<HTMLElement>("[data-probe]")?.dataset.probeState).toBe("pending");
        await wrapper.setProps({computing: false});
        await wrapper.setProps({values: null, modelValue: `${BAR}。`});
        await flushPromises();
        expect(tagChip(wrapper).dataset.chipState).toBe("uncomputed");
        expect(tagChip(wrapper).querySelector("[data-probe]")).toBeNull();
    });

    it("写法对不上：悬停写第一个问题（按问题码、属性用作者界面的名字），不放内核的英文原句", async () => {
        const scene = tagScene();
        scene.load();
        scene.publish("StatBar", TagProbe);
        const source = "魔力 <StatBar />";
        const values = {source, values: [{tag: "StatBar", start: source.indexOf("<StatBar"), invalid: {code: "unknown-tag", message: "<StatBar> needs of", reason: "missing-attribute", attribute: "of"}}] as unknown as EntryTextValue[]};
        const wrapper = show({modelValue: source, tags: scene.kit, values});
        await flushPromises();
        expect([tagChip(wrapper).dataset.chipState, tagChip(wrapper).textContent?.trim(), tagChip(wrapper).title]).toEqual(["invalid", "进度条", "当前值还没填"]);
    });

    it("组件渲染出错时写“没有界面”；组件重新交付以后再试，不一直停在出错", async () => {
        const scene = tagScene();
        scene.load();
        scene.publish("StatBar", failingView());
        const wrapper = show({modelValue: BAR, tags: scene.kit, values: registered()});
        await flushPromises();
        await flushPromises();
        expect([tagChip(wrapper).dataset.chipState, tagChip(wrapper).title]).toEqual(["view-missing", "插件的界面出错了"]);
        scene.publish("StatBar", TagProbe);
        await flushPromises();
        expect(tagChip(wrapper).dataset.chipState).toBe("value");
        expect(tagChip(wrapper).querySelector("[data-probe]")).not.toBeNull();
    });

    it("同一位置的小块从登记的标签换成取值：不留登记标签的标记与块级的样子", async () => {
        const scene = tagScene([{id: "acme.cast.Gauge", declaration: {title: "仪表", display: "block", attributes: {of: {label: "读数", kind: "address", required: true}}, describe: [{text: "仪表"}], usage: "读数", looks: "一块仪表", example: '<Gauge of="panel.魔力" />'}}]);
        scene.load();
        scene.publish("Gauge", TagProbe);
        const source = '<Gauge of="panel.魔力" />';
        const wrapper = show({modelValue: source, tags: scene.kit});
        await flushPromises();
        const shell = () => chips(wrapper)[0]!;
        expect([shell().dataset.chipTag, shell().classList.contains("entry-atom--block")]).toEqual(["Gauge", true]);
        await wrapper.setProps({modelValue: '<V of="panel.魔力" />'});
        await flushPromises();
        expect([shell().dataset.entryChip, shell().dataset.chipTag, shell().classList.contains("entry-atom--block")]).toEqual(["value", undefined, false]);
    });

    it("没登记的标签点开只给原文与“删掉”，不给属性表单", async () => {
        const scene = tagScene();
        scene.load();
        const source = '<Gauge colour="red" />';
        const wrapper = show({modelValue: source, tags: scene.kit, values: {source, values: [{tag: "Gauge", start: 0, needsPlugin: true}] as unknown as EntryTextValue[]}});
        await flushPromises();
        await openFirstChip(wrapper);
        expect(popover()).not.toBeNull();
        expect(document.body.querySelector("[data-chip-attr]")).toBeNull();
        expect(popover()?.textContent).toContain(source);
        expect(action("remove")).not.toBeNull();
        expect(document.body.querySelector('[data-chip-action="apply"]')).toBeNull();
    });

    it("属性浮层：属性名按语言取；“应用”为什么不能用写在状态行里，不当成错误；声明的说明不上界面", async () => {
        const english = testTextPort("en-US", {"nbook.canon": canonCatalogs});
        const scene = tagScene();
        scene.load();
        const ref = (key: string) => ({kind: "text", ns: "nbook.canon", key});
        scene.publish("StatBar", TagProbe, {title: ref("tagViews.StatBar.title"), attributes: {of: {label: ref("tagViews.StatBar.attributes.of")}, max: {label: ref("tagViews.StatBar.attributes.max")}, label: {label: ref("tagViews.StatBar.attributes.label")}}} as never);
        const wrapper = mount(EntryRichInput, {props: {label: "Text", modelValue: "甲", tags: scene.kit, fields: fieldsHere}, global: {provide: provideText(english)}, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "{");
        await flushPromises();
        const search = document.body.querySelector<HTMLInputElement>("[data-chip-menu] input")!;
        type(search, "Progress");
        await flushPromises();
        expect(options()).toEqual(["Progress bar"]);
        key(search, "Enter");
        await flushPromises();
        expect(popover()?.dataset.chipPopover).toBe("tag");
        expect([...document.body.querySelectorAll(".entry-chip-pop__attr-name")].map((item) => item.textContent)).toEqual(["Current value", "Maximum", "Name"]);
        expect(document.body.querySelector("[data-chip-blocked]")?.getAttribute("role")).toBe("status");
        expect(document.body.querySelector("[data-chip-blocked]")?.textContent).toBe("Current value is not filled in");
        expect(document.body.querySelector("[data-chip-problem]")).toBeNull();
        expect(action("apply").disabled).toBe(true);
        expect(popover()?.textContent).not.toContain("本条目的一个数值字段");
    });
});

describe("视图标签在编辑器里只写标题（canon/tags.md 的视图标签，w00055 t08）", () => {
    it("整块摆的视图标签：界面交了也不挂（编辑器里没有模块的读写入口），小块写标题、仍是整块", async () => {
        const scene = tagScene([{id: "acme.cast.PersonFacts", declaration: {title: "人物资料", display: "block", component: "acme.cast.person", usage: "资料卡。", looks: "立绘与资料。", example: "<PersonFacts />"}}]);
        scene.load();
        scene.publish("PersonFacts", TagProbe);
        const source = "<PersonFacts />";
        const values = {source, values: [{tag: "PersonFacts", start: 0, registered: true, attributes: {}, values: {}, description: "人物资料"}] as unknown as EntryTextValue[]};
        const wrapper = show({modelValue: source, tags: scene.kit, values});
        await flushPromises();
        const chip = chips(wrapper, "tag")[0]!;
        expect([chip.dataset.chipView, chip.dataset.chipState, chip.textContent?.trim(), chip.classList.contains("entry-atom--block")]).toEqual(["title", "value", "人物资料", true]);
        expect(document.body.querySelector("[data-probe]")).toBeNull();
    });

    it("通用字段表 <Fields> 同样只写标题，不挂字段表", async () => {
        const scene = tagScene([{id: FIELDS_TAG, declaration: {title: "字段表", display: "block", attributes: {module: {label: "模块", kind: "text", required: true}}, describe: [{text: "字段表"}], usage: "字段表。", looks: "一张表。", example: '<Fields module="character" />'}}]);
        scene.load();
        scene.publish("Fields", TagProbe);
        const source = '<Fields module="character" />';
        const values = {source, values: [{tag: "Fields", start: 0, registered: true, attributes: {module: "character"}, values: {}, description: "字段表"}] as unknown as EntryTextValue[]};
        const wrapper = show({modelValue: source, tags: scene.kit, values});
        await flushPromises();
        const chip = chips(wrapper, "tag")[0]!;
        expect([chip.dataset.chipView, chip.textContent?.trim()]).toEqual(["title", "字段表"]);
        expect(document.body.querySelector("[data-probe]")).toBeNull();
    });
});

describe("编辑版式：照模块的用户视图画（author-ui.md 输出 55，w00039 t52）", () => {
    const PERSON = {id: "acme.cast.PersonFacts", declaration: {title: "人物资料", display: "block" as const, component: "acme.cast.person", usage: "资料卡。", looks: "立绘与资料。", example: "<PersonFacts />"}};
    const readOnly = {namespace: "character", blocked: "编辑版式时不能改值"};
    /** 宿主给的版式那一份：人物模块在这个条目上，别的模块不在；只有“说话方式”有提示。 */
    const layout = {
        viewContext: (type: string) => (type === "acme.cast.person" ? readOnly : null),
        emptyHint: (path: string) => (path === "character.说话方式" ? "口头禅、语气、对不同的人怎么称呼" : null),
    };
    const personValues = (source: string) => ({source, values: [{tag: "PersonFacts", start: source.indexOf("<PersonFacts"), registered: true, attributes: {}, values: {}, description: "人物资料"}] as unknown as EntryTextValue[]});

    it("整块摆的视图标签挂真实界面，拿到宿主给的只读入口；名字记在小块上，框与名字由样式画", async () => {
        const scene = tagScene([PERSON]);
        scene.load();
        scene.publish("PersonFacts", TagProbe);
        const source = "<PersonFacts />";
        const wrapper = show({modelValue: source, tags: scene.kit, values: personValues(source), layout});
        await flushPromises();
        const chip = chips(wrapper, "tag")[0]!;
        expect([chip.dataset.chipView, chip.dataset.chipName, chip.classList.contains("entry-atom--view")]).toEqual(["live", "人物资料", true]);
        expect(chip.querySelector("[data-probe]")?.getAttribute("data-probe-context")).toBe("character:read-only");
        expect(wrapper.get(".entry-rich__mount").attributes("data-layout")).toBe("");
    });

    it("行内摆的、条目上没有这个模块的视图标签与 <Fields> 照旧写标题；不给版式那一份时（主文字）也写标题", async () => {
        const scene = tagScene([PERSON, {id: "acme.cast.BagFacts", declaration: {title: "物品", display: "block" as const, component: "acme.cast.bag", usage: "物品。", looks: "一栏。", example: "<BagFacts />"}}]);
        scene.load();
        scene.publish("PersonFacts", TagProbe);
        scene.publish("BagFacts", TagProbe);
        const inline = "看 <PersonFacts /> 这里";
        const first = show({modelValue: inline, tags: scene.kit, values: personValues(inline), layout});
        await flushPromises();
        expect(chips(first, "tag")[0]!.dataset.chipView).toBe("title");
        const missing = "<BagFacts />";
        const second = show({modelValue: missing, tags: scene.kit, values: {source: missing, values: [{tag: "BagFacts", start: 0, registered: true, attributes: {}, values: {}, description: "物品"}] as unknown as EntryTextValue[]}, layout});
        await flushPromises();
        expect(chips(second, "tag")[0]!.dataset.chipView).toBe("title");
        // `<Fields>` 的界面经 inject 拿入口，节点视图里拿不到：照旧写标题、不挂。
        const fieldsScene = tagScene([{id: FIELDS_TAG, declaration: {title: "字段表", display: "block", attributes: {module: {label: "模块", kind: "text", required: true}}, describe: [{text: "字段表"}], usage: "字段表。", looks: "一张表。", example: '<Fields module="character" />'}}]);
        fieldsScene.load();
        fieldsScene.publish("Fields", TagProbe);
        const fieldsSource = '<Fields module="character" />';
        const fields = show({modelValue: fieldsSource, tags: fieldsScene.kit, values: {source: fieldsSource, values: [{tag: "Fields", start: 0, registered: true, attributes: {module: "character"}, values: {}, description: "字段表"}] as unknown as EntryTextValue[]}, layout});
        await flushPromises();
        expect([chips(fields, "tag")[0]!.dataset.chipView, chips(fields, "tag")[0]!.classList.contains("entry-atom--view")]).toEqual(["title", false]);
        expect(fields.find("[data-probe]").exists()).toBe(false);
        const main = show({modelValue: "<PersonFacts />", tags: scene.kit, values: personValues("<PersonFacts />")});
        await flushPromises();
        expect(chips(main, "tag")[0]!.dataset.chipView).toBe("title");
        expect(main.get(".entry-rich__mount").attributes("data-layout")).toBeUndefined();
    });

    it("本条目空着的值写字段的提示（没有提示写字段名），读屏读出“还没填”；主文字里照旧写“未知”", async () => {
        const fields = [
            {path: "character.说话方式", label: "说话方式", group: "人物", display: null},
            {path: "character.背景", label: "背景", group: "人物", display: null},
        ];
        const source = '<V of="character.说话方式" />和<V of="character.背景" />';
        const wrapper = show({modelValue: source, self: "e1", fields, layout});
        await flushPromises();
        expect(chips(wrapper, "value").map((chip) => [chip.textContent?.trim(), chip.dataset.chipState, chip.dataset.chipName])).toEqual([
            ["口头禅、语气、对不同的人怎么称呼", "empty", "说话方式"],
            ["背景", "empty", "背景"],
        ]);
        expect(chips(wrapper, "value")[0]!.getAttribute("aria-label")).toContain("还没填");
        // 浮层里不把提示当成值：写“还没填”。
        await openChip(wrapper, 0);
        expect(document.body.querySelector("[data-chip-value]")?.textContent).toBe("还没填");
        const main = show({modelValue: source, self: "e1", fields});
        await flushPromises();
        expect(chips(main, "value").map((chip) => chip.textContent?.trim())).toEqual(["未知", "未知"]);
    });
});

describe("登记的标签：小块的几种位置与属性浮层（author-ui.md 输出 48）", () => {
    const fieldsHere = [{path: "panel.魔力", label: "魔力", group: "数值", display: "3,110"}];
    const GAUGE = {id: "acme.cast.Gauge", declaration: {title: "仪表", display: "block" as const, attributes: {of: {label: "读数", kind: "address" as const, required: true}, tone: {label: "色调", kind: "enum" as const, options: ["冷", "暖"]}}, describe: [{text: "仪表"}], usage: "读数", looks: "一块仪表", example: '<Gauge of="panel.魔力" />'}};
    const registeredAt = (source: string, name: string, display: string) => ({source, values: [{tag: name, start: source.indexOf(`<${name}`), registered: true, attributes: {of: "panel.魔力"}, values: {"panel.魔力": {path: "panel.魔力", entry: null, label: "魔力", raw: Number(display), display}}, description: `${name} ${display}`}] as unknown as EntryTextValue[]});
    const loaded = (...views: Array<readonly [string, Parameters<ReturnType<typeof tagScene>["publish"]>[1]]>) => {
        const scene = tagScene([GAUGE]);
        scene.load();
        for (const [name, view] of views) scene.publish(name, view);
        return scene;
    };

    it("组件挂在不可聚焦的一层里；块级的标签在句子中间照行内画", async () => {
        const scene = loaded(["Gauge", TagProbe]);
        const source = '前面 <Gauge of="panel.魔力" />';
        const wrapper = show({modelValue: source, tags: scene.kit, values: registeredAt(source, "Gauge", "3")});
        await flushPromises();
        const shell = chips(wrapper, "tag")[0]!;
        expect(shell.querySelector<HTMLElement>(".entry-chip__view")?.inert).toBe(true);
        expect(shell.classList.contains("entry-atom--block")).toBe(false);
        expect(shell.querySelector<HTMLElement>("[data-probe]")?.dataset.probeDisplay).toBe("inline");
    });

    it("条件各支里的登记标签画成写标题的文字小块，不挂组件", async () => {
        const scene = loaded(["StatBar", TagProbe]);
        const wrapper = show({modelValue: '<If test="panel.魔力 > 1">满了 <StatBar of="panel.魔力" /></If>', tags: scene.kit});
        await flushPromises();
        const condition = chips(wrapper, "if")[0]!;
        expect(condition.querySelector("[data-probe]")).toBeNull();
        expect(condition.querySelector<HTMLElement>("[data-entry-chip='tag']")?.textContent?.trim()).toBe("进度条");
    });

    it("界面加载失败写“没有界面”、悬停写界面出错；画的时候出错以后，值换了再试一次", async () => {
        const failing = loaded(["StatBar", new Error("加载不了")]);
        const BAR = '<StatBar of="panel.魔力" />';
        const first = show({modelValue: BAR, tags: failing.kit, values: registeredAt(BAR, "StatBar", "1")});
        await flushPromises();
        await flushPromises();
        expect([chips(first, "tag")[0]!.dataset.chipState, chips(first, "tag")[0]!.title]).toEqual(["view-missing", "插件的界面出错了"]);

        const scene = loaded(["StatBar", failingView((props) => props.values["panel.魔力"]?.display === "1")]);
        const wrapper = show({modelValue: BAR, tags: scene.kit, values: registeredAt(BAR, "StatBar", "1")});
        await flushPromises();
        await flushPromises();
        expect(chips(wrapper, "tag")[0]!.dataset.chipState).toBe("view-missing");
        await wrapper.setProps({values: registeredAt(BAR, "StatBar", "2")});
        await flushPromises();
        expect(chips(wrapper, "tag")[0]!.dataset.chipState).toBe("value");
        expect(chips(wrapper, "tag")[0]!.querySelector("[data-probe]")).not.toBeNull();
    });

    it("登记表还没读到时点开只给原文", async () => {
        const scene = tagScene();
        const source = '<StatBar of="panel.魔力" />';
        const wrapper = show({modelValue: source, tags: scene.kit});
        await flushPromises();
        await openFirstChip(wrapper);
        expect(document.body.querySelector("[data-chip-attr]")).toBeNull();
        expect(popover()?.textContent).toContain(source);
    });

    it("{ 的列表最后一组是插件的标签", async () => {
        const scene = loaded();
        const wrapper = show({modelValue: "甲", tags: scene.kit, fields: fieldsHere});
        await flushPromises();
        exposed(wrapper).focus("end");
        key(prose(wrapper), "{");
        await flushPromises();
        expect(options().slice(-3)).toEqual(["进度条", "次数点", "仪表"]);
        expect(options()).toContain("数值 · 魔力3,110");
        expect(options().indexOf("数值 · 魔力3,110")).toBeLessThan(options().indexOf("仪表"));
    });

    it("属性浮层：地址下面写现在的值；整数不合时“应用”不可用、状态行写原因，改对了才能应用；选项是下拉", async () => {
        const scene = loaded();
        const source = '<Pips of="panel.魔力" count="99" />';
        const wrapper = show({modelValue: source, tags: scene.kit, fields: fieldsHere});
        await flushPromises();
        await openFirstChip(wrapper);
        expect(popover()?.dataset.chipPopover).toBe("tag");
        expect(document.body.querySelector("[data-chip-attr='of'] .entry-chip-pop__meta")?.textContent).toContain("3,110");
        const count = document.body.querySelector<HTMLInputElement>("[data-chip-attr='count'] input")!;
        expect(count.inputMode).toBe("numeric");
        expect(document.body.querySelector("[data-chip-blocked]")?.textContent).toBe("一共几个要写 1 到 12 的整数");
        expect(action("apply").disabled).toBe(true);
        type(count, "5");
        await flushPromises();
        expect(document.body.querySelector("[data-chip-blocked]")).toBeNull();
        expect(action("apply").disabled).toBe(false);
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('<Pips of="panel.魔力" count="5" />'));

        const gauge = '<Gauge of="panel.魔力" />';
        const other = show({modelValue: gauge, tags: scene.kit, fields: fieldsHere});
        await flushPromises();
        await openFirstChip(other);
        expect(document.body.querySelector("[data-chip-attr='tone'] [role='combobox']")).not.toBeNull();
    });

    it("声明外的旧属性列在最后、带“去掉”：没改时原样留着；改了别处又留着它时“应用”不可用并写原因，去掉后才能应用", async () => {
        const scene = loaded();
        const source = '<StatBar of="panel.魔力" colour="red" />';
        const wrapper = show({modelValue: source, tags: scene.kit, fields: fieldsHere, baseline: baselineOf(source)});
        await flushPromises();
        await openFirstChip(wrapper);
        const rows = [...document.body.querySelectorAll<HTMLElement>("[data-chip-attr]")].map((row) => row.dataset.chipAttr);
        expect(rows.at(-1)).toBe("colour");
        expect(document.body.querySelector("[data-chip-blocked]")).toBeNull();
        type(document.body.querySelector<HTMLInputElement>("[data-chip-attr='label'] input")!, "魔力");
        await flushPromises();
        expect(document.body.querySelector("[data-chip-blocked]")?.textContent).toBe("插件没有属性 colour，去掉它才能应用");
        expect(action("apply").disabled).toBe(true);
        document.body.querySelector<HTMLButtonElement>("[data-chip-attr='colour'] [data-chip-action='drop-attribute']")!.click();
        await flushPromises();
        expect(document.body.querySelector("[data-chip-attr='colour']")).toBeNull();
        action("apply").click();
        await vi.waitFor(() => expect(emitted(wrapper).at(-1)).toBe('<StatBar of="panel.魔力" label="魔力" />'));
    });
});
