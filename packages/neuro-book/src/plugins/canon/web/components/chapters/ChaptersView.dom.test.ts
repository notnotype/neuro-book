/**
 * ChaptersView（同名 .md）：卷与章的目录、折叠、点一章发什么事件、键盘、当前章、字数的三种样子、画出来的章的登记，
 * 以及加载中、空、失败、断开几种状态。
 */

import {mount} from "@vue/test-utils";
import {nextTick} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {canonCatalogs} from "../../text";

import ChaptersView from "./ChaptersView.vue";
import {buildOutline} from "./chapters-outline";
import type {WordCount} from "../../chapter-words";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const portEn = testTextPort("en-US", {"nbook.canon": canonCatalogs});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const chapters = (count: number, title = (index: number): string | null => `第${String(index)}回`) => Array.from({length: count}, (_, at) => ({id: String(at + 1), index: at + 1, title: title(at + 1), lines: []}));
const outline = buildOutline(
    chapters(3),
    [{kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]}, {kind: "chapter", id: "3"}],
);

type Props = Partial<InstanceType<typeof ChaptersView>["$props"]>;

function view(props: Props = {}, english = false) {
    const wrapper = mount(ChaptersView, {
        props: {status: "ready", outline, collapsed: [], counts: {} as Record<string, WordCount>, ...props},
        global: {provide: provideText(english ? portEn : port)},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    const rows = () => wrapper.findAll("[role='treeitem']");
    const row = (id: string) => wrapper.get(`[data-tree-id="${id}"]`);
    return {wrapper, rows, row};
}

describe("ChaptersView", () => {
    it("头上是“目录”与章数；卷是一行（卷名与章数），章是序号、章名、字数", () => {
        const {wrapper, rows, row} = view({counts: {"1": {kind: "ready", words: 4210}, "2": {kind: "ready", words: 12345}}});
        expect(wrapper.get("header").text()).toBe("目录3 章");
        expect(rows().map((item) => item.attributes("data-tree-id"))).toEqual(["group:/卷一", "chapter:1", "chapter:2", "chapter:3"]);
        expect(row("group:/卷一").text()).toBe("卷一2");
        expect(row("chapter:1").text()).toBe("1第1回4,210 字");
        expect(row("chapter:2").text()).toBe("2第2回12.3k 字");
        expect(row("chapter:1").attributes("aria-level")).toBe("2");
    });

    it("没有标题的章写“第 N 章”（英文界面是 Chapter N），英文界面的字数带单位 words", () => {
        const untitled = buildOutline(chapters(2, () => null), []);
        const zh = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}}});
        expect(zh.row("chapter:1").text()).toBe("1第 1 章1 字");
        const en = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}, "2": {kind: "ready", words: 52}}}, true);
        expect(en.wrapper.get("header").text()).toBe("Contents2 chapters");
        expect(en.row("chapter:1").text()).toBe("1Chapter 11 word");
        expect(en.row("chapter:2").text()).toBe("2Chapter 252 words");
    });

    it("行尾字数：读到的写数字，读不出来写“—”，还没读的是占位小条", () => {
        const {row} = view({counts: {"1": {kind: "ready", words: 5}, "2": {kind: "unavailable"}}});
        expect(row("chapter:1").get("[data-chapter-words]").text()).toBe("5 字");
        expect(row("chapter:2").get("[data-chapter-words]").text()).toBe("—");
        expect(row("chapter:2").get("[data-chapter-words]").find("[title]").attributes("title")).toBe("字数没有读到");
        const pending = row("chapter:3").get("[data-chapter-words]");
        expect(pending.text()).toBe("");
        expect(pending.find(".nb-shimmer").exists()).toBe(true);
    });

    it("点章发 open（章 id），不动折叠；点卷或它的箭头折叠、展开（update:collapsed），不发 open", async () => {
        const {wrapper, row} = view();
        await row("chapter:2").trigger("click");
        expect(wrapper.emitted("open")).toEqual([["2"]]);
        expect(wrapper.emitted("update:collapsed")).toBeUndefined();
        await row("group:/卷一").trigger("click");
        expect(wrapper.emitted("update:collapsed")).toEqual([[["group:/卷一"]]]);
        await row("group:/卷一").get("[data-tree-toggle]").trigger("click");
        expect(wrapper.emitted("update:collapsed")).toHaveLength(2);
        expect(wrapper.emitted("open")).toEqual([["2"]]);
    });

    it("折叠的卷只剩一行，下面的章不画；展开又回来", async () => {
        const {wrapper, rows, row} = view({collapsed: ["group:/卷一"]});
        expect(rows().map((item) => item.attributes("data-tree-id"))).toEqual(["group:/卷一", "chapter:3"]);
        expect(row("group:/卷一").attributes("aria-expanded")).toBe("false");
        await wrapper.setProps({collapsed: []});
        expect(rows()).toHaveLength(4);
        expect(row("group:/卷一").attributes("aria-expanded")).toBe("true");
    });

    it("当前章高亮：aria-selected 与 aria-current 落在那一行，换章时跟着换", async () => {
        const {wrapper, row} = view({active: "2"});
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:1").attributes("aria-selected")).toBe("false");
        await wrapper.setProps({active: "3"});
        expect(row("chapter:2").attributes("aria-selected")).toBe("false");
        expect(row("chapter:3").attributes("aria-selected")).toBe("true");
        await wrapper.setProps({active: null});
        expect(wrapper.findAll("[aria-current='true']")).toHaveLength(0);
    });

    it("键盘：方向键只移焦点，Enter 在章上打开、在卷上开合，左右方向键收起展开卷", async () => {
        const {wrapper, row} = view();
        const tree = wrapper.get("[role='tree']");
        await tree.trigger("focus");
        await tree.trigger("keydown", {key: "ArrowDown"});
        await tree.trigger("keydown", {key: "ArrowDown"});
        expect(wrapper.emitted("open")).toBeUndefined();
        expect(tree.attributes("aria-activedescendant")).toBe(row("chapter:2").attributes("id"));
        await tree.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("open")).toEqual([["2"]]);
        await tree.trigger("keydown", {key: "ArrowUp"});
        await tree.trigger("keydown", {key: "ArrowUp"});
        await tree.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("update:collapsed")).toEqual([[["group:/卷一"]]]);
        await wrapper.setProps({collapsed: ["group:/卷一"]});
        await tree.trigger("keydown", {key: "ArrowRight"});
        expect(wrapper.emitted("update:collapsed")?.at(-1)).toEqual([[]]);
    });

    it("Tab 进树时从当前章开始", async () => {
        const {wrapper, row} = view({active: "3"});
        const tree = wrapper.get("[role='tree']");
        await tree.trigger("focus");
        expect(tree.attributes("aria-activedescendant")).toBe(row("chapter:3").attributes("id"));
    });

    it("登记画出来的章：折叠的卷里的章不在；折叠展开后更新；同一帧里的变化只发一次", async () => {
        const {wrapper} = view({collapsed: ["group:/卷一"]});
        await nextTick();
        await Promise.resolve();
        expect(wrapper.emitted("visible")).toEqual([[["3"]]]);
        await wrapper.setProps({collapsed: []});
        await Promise.resolve();
        expect([...(wrapper.emitted("visible")!.at(-1)![0] as string[])].sort()).toEqual(["1", "2", "3"]);
        expect(wrapper.emitted("visible")).toHaveLength(2);
        // 再折叠：滚出画面的章从登记里去掉，不会越攒越多。
        await wrapper.setProps({collapsed: ["group:/卷一"]});
        await Promise.resolve();
        expect(wrapper.emitted("visible")?.at(-1)).toEqual([["3"]]);
    });

    it("目录很长时只登记画出来的那一段，不是全部章", async () => {
        const many = buildOutline(chapters(300), []);
        const {wrapper, rows} = view({outline: many});
        await nextTick();
        await Promise.resolve();
        const sent = wrapper.emitted("visible")!.at(-1)![0] as string[];
        expect(sent.length).toBe(rows().length);
        expect(sent.length).toBeGreaterThan(0);
        expect(sent.length).toBeLessThan(300);
    });

    it("加载中：根上 aria-busy，没有目录；“读取中…”延迟出现，刚进入加载时还不在", async () => {
        const {wrapper} = view({status: "loading", outline: []});
        expect(wrapper.attributes("aria-busy")).toBe("true");
        expect(wrapper.text()).not.toContain("读取中");
        expect(wrapper.find("[role='tree']").exists()).toBe(false);
    });

    it("空：一句话，没有按钮", () => {
        const {wrapper} = view({status: "empty", outline: []});
        expect(wrapper.get("[data-chapters-empty]").text()).toBe("这本书还没有章节");
        expect(wrapper.find("button").exists()).toBe(false);
        expect(wrapper.get("header").text()).toBe("目录");
    });

    it("读取失败：说明读的是什么与下一步，“重试”发 retry", async () => {
        const {wrapper} = view({status: "failed", outline: []});
        const failed = wrapper.get("[role='alert']");
        expect(failed.text()).toContain("章节目录没有读出来");
        expect(failed.text()).toContain("检查作品是否还开着");
        await failed.get("button").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
    });

    it("世界断开：目录照常，底部叠一条提示，“重试”发 retry", async () => {
        const {wrapper, rows} = view({disconnected: true});
        const edge = wrapper.get("[data-chapters-disconnected]");
        expect(edge.text()).toContain("世界已断开");
        expect(rows()).toHaveLength(4);
        await edge.get("button").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
        // 提示与目录并列（叠在边缘的绝对定位在样式里），不在目录或标题栏里。
        expect(wrapper.get("[role='tree']").element.contains(edge.element)).toBe(false);
        expect(wrapper.get("header").element.contains(edge.element)).toBe(false);
    });
});
