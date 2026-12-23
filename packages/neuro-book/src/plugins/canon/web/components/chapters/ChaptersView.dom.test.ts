/**
 * ChaptersView（同名 .md）：卷与章的目录、折叠、点一章发什么事件、键盘、当前章、字数的三种样子与合计，
 * 微摘、查找、定位，以及加载中、空、失败、断开几种状态。
 */

import {mount} from "@vue/test-utils";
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
        expect(row("group:/卷一").text()).toBe("卷一2 章 · 1.7万字");
        expect(row("chapter:1").text()).toBe("1第1回4,210");
        expect(row("chapter:1").get("[data-chapter-words]").attributes("title")).toBe("4,210 字");
        expect(row("chapter:2").text()).toBe("2第2回12,345");
        expect(row("chapter:1").attributes("aria-level")).toBe("2");
    });

    it("没有标题的章写“第 N 章”（英文界面是 Chapter N），英文界面的字数带单位 words", () => {
        const untitled = buildOutline(chapters(2, () => null), []);
        const zh = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}}});
        expect(zh.row("chapter:1").text()).toBe("1第 1 章1");
        const en = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}, "2": {kind: "ready", words: 52}}}, true);
        expect(en.wrapper.get("header").text()).toBe("Contents2 chapters");
        expect(en.row("chapter:1").get("[data-chapter-words]").attributes("title")).toBe("1 word");
        expect(en.row("chapter:2").get("[data-chapter-words]").attributes("title")).toBe("52 words");
    });

    it("行尾字数：读到的写数字，读不出来写“—”，还没读的是占位小条", () => {
        const {row} = view({counts: {"1": {kind: "ready", words: 5}, "2": {kind: "unavailable"}}});
        expect(row("chapter:1").get("[data-chapter-words]").text()).toBe("5");
        expect(row("chapter:2").get("[data-chapter-words]").text()).toBe("—");
        expect(row("chapter:2").get("[data-chapter-words]").attributes("title")).toBe("字数没有读到");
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

    it("卷头与底栏的合计等每一章都读完才写；读不出来的章不让它一直等", async () => {
        const {wrapper, row} = view({counts: {"1": {kind: "ready", words: 100}, "3": {kind: "unavailable"}}});
        expect(row("group:/卷一").get("[data-volume-stats]").text()).toBe("2 章");
        expect(wrapper.find("[data-chapters-total]").exists()).toBe(false);
        await wrapper.setProps({counts: {"1": {kind: "ready", words: 100}, "2": {kind: "ready", words: 0}, "3": {kind: "unavailable"}}});
        expect(row("group:/卷一").get("[data-volume-stats]").text()).toBe("2 章 · 100 字");
        expect(row("group:/卷一").get("[data-volume-drafted]").attributes("style")).toContain("scaleX(0.5)");
        expect(wrapper.get("[data-chapters-total]").text()).toBe("全书 100 字");
    });

    it("今日字数没有读数时不写；有读数时写净增，减少写负号", async () => {
        const {wrapper} = view();
        expect(wrapper.find("[data-chapters-today]").exists()).toBe(false);
        await wrapper.setProps({todayAdded: 2480});
        expect(wrapper.get("[data-chapters-today]").text()).toBe("今日 2,480 字");
        await wrapper.setProps({todayAdded: -12});
        expect(wrapper.get("[data-chapters-today]").text()).toBe("今日 −12 字");
    });

    it("进度微标：写了、还有拍没写进正文、只有细纲、还没写，各有名字；字数没读到时不标", () => {
        const four = buildOutline(chapters(5), []);
        const {row} = view({
            outline: four,
            counts: {"1": {kind: "ready", words: 9}, "2": {kind: "ready", words: 9}, "3": {kind: "ready", words: 0}, "4": {kind: "ready", words: 0}},
            digests: {"1": {beats: 2, written: 2, line: "甲"}, "2": {beats: 2, written: 1, line: "乙"}, "3": {beats: 1, written: 0, line: "丙"}},
        });
        const mark = (id: string) => row(`chapter:${id}`).find("[role='img']");
        expect(["1", "2", "3", "4"].map((id) => mark(id).attributes("aria-label"))).toEqual(["已写", "正在写", "只有细纲", "还没写"]);
        expect(mark("5").exists()).toBe(false);
        expect(row("chapter:3").get("[data-chapter-words]").text()).toBe("细纲");
        expect(row("chapter:4").get("[data-chapter-words]").text()).toBe("未写");
    });

    it("紧凑时只有当前章带微摘，显示细纲时每章都带；没有拍的章不带", async () => {
        const digests = {"1": {beats: 2, written: 1, line: "煎蛋焦了；星瑾出门"}, "2": {beats: 1, written: 0, line: "用钱说话"}};
        const {wrapper, row} = view({active: "1", digests});
        const shown = () => wrapper.findAll("[data-chapter-digest]").length;
        expect(shown()).toBe(1);
        expect(row("chapter:1").get("[data-chapter-digest]").text()).toBe("1/2 拍煎蛋焦了；星瑾出门");
        await wrapper.get("[data-chapters-density]").trigger("click");
        expect(wrapper.emitted("update:outlined")).toEqual([[true]]);
        await wrapper.setProps({outlined: true});
        expect(shown()).toBe(2);
        expect(wrapper.get("[data-chapters-density]").attributes("aria-pressed")).toBe("true");
    });

    it("查找：按章名、序号或卷名留下命中的章，收起的卷也看得见；清掉以后回到原来的折叠", async () => {
        const {wrapper, rows} = view({collapsed: ["group:/卷一"]});
        await wrapper.get("[data-chapters-find]").trigger("click");
        const input = wrapper.get<HTMLInputElement>("[data-chapters-find-input] input, input[data-chapters-find-input]");
        const ids = () => rows().map((item) => item.attributes("data-tree-id"));
        await input.setValue("第2");
        expect(ids()).toEqual(["group:/卷一", "chapter:2"]);
        await input.setValue("3");
        expect(ids()).toEqual(["chapter:3"]);
        await input.setValue("卷一");
        expect(ids()).toEqual(["group:/卷一", "chapter:1", "chapter:2"]);
        await input.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("open")).toEqual([["1"]]);
        await input.setValue("没有的");
        expect(wrapper.get("[data-chapters-none]").text()).toBe("没有名字里带“没有的”的章");
        await input.trigger("keydown", {key: "Escape"});
        expect(ids()).toEqual(["group:/卷一", "chapter:3"]);
        expect(wrapper.emitted("update:collapsed")).toBeUndefined();
    });

    it("定位：当前章在收起的卷里时展开那一卷，不动别的卷；没有当前章时不可用", async () => {
        const two = buildOutline(chapters(3), [{kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}]}, {kind: "group", title: "卷二", children: [{kind: "chapter", id: "2"}, {kind: "chapter", id: "3"}]}]);
        const {wrapper} = view({outline: two, collapsed: ["group:/卷一", "group:/卷二"], active: null});
        const button = wrapper.get("[data-chapters-locate]");
        expect(button.attributes("disabled")).toBeDefined();
        await wrapper.setProps({active: "3"});
        await button.trigger("click");
        expect(wrapper.emitted("update:collapsed")).toEqual([[["group:/卷一"]]]);
    });

    it("面板头给了位置时，标题与按钮送进去，自己顶上不再画一份", async () => {
        const title = document.createElement("span");
        const end = document.createElement("div");
        document.body.append(title, end);
        const {wrapper} = view({headSlots: {title, end}});
        expect(title.textContent).toBe("目录3 章");
        expect(end.querySelectorAll("button")).toHaveLength(2);
        expect(wrapper.get("header").text()).toBe("");
        expect(wrapper.get("header").attributes("style")).toContain("display: none");
        end.querySelector<HTMLButtonElement>("[data-chapters-density]")!.click();
        expect(wrapper.emitted("update:outlined")).toEqual([[true]]);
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
