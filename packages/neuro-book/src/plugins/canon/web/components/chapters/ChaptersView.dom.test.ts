/**
 * ChaptersView（同名 .md）：卷与章的目录、折叠、点一章发什么事件、键盘、当前章、字数的三种样子与合计，
 * 微摘、查找、定位，加载中、空、失败、断开几种状态，以及改动：新建、改名、挪动、删除与右键菜单。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";
import {canonCatalogs} from "../../text";

import ChaptersView from "./ChaptersView.vue";
import {buildOutline} from "./chapters-outline";
import type {WordCount} from "../../chapter-words";
import type {ChapterEditOutcome} from "../../../shared/contracts";
import type {ChaptersEditor} from "./chapters-edit";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const portEn = testTextPort("en-US", {"nbook.canon": canonCatalogs});

const mounted: Array<{unmount(): void}> = [];
/** happy-dom 不排版，测窄栏的用例自己报宽度；每条用例之后还原。 */
const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth") ?? {configurable: true, get: () => 0};
const resizeObserver = globalThis.ResizeObserver;

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
    globalThis.ResizeObserver = resizeObserver;
});

const chapters = (count: number, title = (index: number): string | null => `第${String(index)}回`) => Array.from({length: count}, (_, at) => ({id: String(at + 1), index: at + 1, title: title(at + 1), lines: []}));
const outline = buildOutline(
    chapters(3),
    [{kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]}, {kind: "chapter", id: "3"}],
);

/** 第 1 章四拍写了一拍，第 2 章只有细纲。 */
const beats = {
    "1": {beats: 4, written: 1, line: "煎蛋焦了；星瑾出门", list: [{id: "a", text: "煎蛋焦了", written: true, spot: {paragraph: 1, offset: 0, quote: "煎得有点焦"}}, {id: "b", text: "星瑾出门", written: false}, {id: "c", text: "星瑾说过不吃煎蛋", written: false}, {id: "d", text: "替星瑾热牛奶", written: false}]},
    "2": {beats: 1, written: 0, line: "用钱说话", list: [{id: "e", text: "用钱说话", written: false}]},
};

const headButtons = (root: Element): (string | null)[] => [...root.querySelectorAll("header button")].map((button) => button.getAttribute("aria-label"));

/** happy-dom 不排版：给所有元素报这个宽，返回的函数改宽并通知观察者。 */
function measured(width: number): (next: number) => Promise<void> {
    let now = width;
    const observers = new Set<() => void>();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {configurable: true, get: () => now});
    globalThis.ResizeObserver = class {
        readonly #targets = new Set<Element>();
        readonly #tell: () => void;
        constructor(callback: ResizeObserverCallback) {
            this.#tell = () => callback([...this.#targets].map((target) => ({target, contentRect: {width: now, height: 400}}) as unknown as ResizeObserverEntry), this as unknown as ResizeObserver);
            observers.add(this.#tell);
        }
        observe(target: Element): void { this.#targets.add(target); }
        unobserve(target: Element): void { this.#targets.delete(target); }
        disconnect(): void { this.#targets.clear(); observers.delete(this.#tell); }
    };
    return async (next) => {
        now = next;
        for (const tell of [...observers]) tell();
        await flushPromises();
    };
}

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

describe("长书只重画变了的行", () => {
    /** 500 章、一卷；数界面取了几次文字：每画一行章要取好几次，没重画的行一次都不取。 */
    function book() {
        const engine = createHostTextEngine({locale: "zh-CN", strict: true});
        engine.register("nbook.canon", canonCatalogs.catalogs, canonCatalogs.source);
        let asked = 0;
        const counting = {...engine.port, t: (value: Parameters<typeof engine.port.t>[0]) => {
            asked += 1;
            return engine.port.t(value);
        }};
        const list = chapters(500);
        const long = (title?: string) => buildOutline(title === undefined ? list : list.map((chapter) => (chapter.id === "250" ? {...chapter, title} : chapter)), [{kind: "group", title: "卷一", children: list.map((chapter) => ({kind: "chapter" as const, id: chapter.id}))}]);
        const counts: Record<string, WordCount> = Object.fromEntries(list.map((chapter) => [chapter.id, {kind: "ready" as const, words: 1000}]));
        const digests = Object.fromEntries(list.map((chapter) => [chapter.id, {beats: 2, written: 2, line: "旧的微摘"}]));
        const wrapper = mount(ChaptersView, {props: {status: "ready", outline: long(), collapsed: [], counts, digests, active: "1"}, global: {provide: provideText(counting)}, attachTo: document.body});
        mounted.push(wrapper);
        const row = (id: string) => wrapper.get(`[data-tree-id="chapter:${id}"]`);
        /** 做一件事，返回这期间取了几次文字。 */
        const cost = async (change: () => Promise<unknown>): Promise<number> => {
            const before = asked;
            await change();
            return asked - before;
        };
        return {wrapper, row, long, counts, digests, cost, setLocale: (tag: "en-US") => engine.setLocale(tag)};
    }

    it("一章的字数、微摘、章名变了，换当前章：那一行立刻是新的，其余几百行不重画", async () => {
        const {wrapper, row, long, counts, digests, cost} = book();
        // 画一行取二十来次；五百行全画要上万次。
        const few = 100;
        expect(await cost(() => wrapper.setProps({counts: {...counts, "250": {kind: "ready", words: 4321}}}))).toBeLessThan(few);
        expect(row("250").get("[data-chapter-words]").text()).toBe("4,321 字");
        expect(await cost(() => wrapper.setProps({digests: {...digests, "250": {beats: 5, written: 1, line: "新的微摘", list: Array.from({length: 5}, (_, at) => ({id: `b${String(at)}`, text: `新的一拍${String(at)}`, written: at === 0}))}}}))).toBeLessThan(few);
        expect(row("250").attributes("data-progress")).toBe("writing");
        expect(await cost(() => wrapper.setProps({active: "250"}))).toBeLessThan(few);
        expect(row("250").attributes("aria-current")).toBe("true");
        expect(row("250").attributes("aria-selected")).toBe("false");
        expect(row("250").get("[data-chapter-beats-list]").text()).toContain("新的一拍0");
        expect(row("1").attributes("aria-current")).toBeUndefined();
        expect(row("1").find("[data-chapter-beats-list]").exists()).toBe(false);
        expect(await cost(() => wrapper.setProps({outline: long("改过的名字")}))).toBeLessThan(few);
        expect(row("250").text()).toContain("改过的名字");

        // 500 章多选性能红线：Ctrl 点选与 Shift 扩选只重画选中状态翻转的那几行，不重画整棵 500 章树
        expect(await cost(() => row("10").trigger("click", {ctrlKey: true}))).toBeLessThan(few);
        expect(row("10").attributes("aria-selected")).toBe("true");
        expect(row("250").attributes("aria-current")).toBe("true");
        expect(await cost(() => row("15").trigger("click", {shiftKey: true}))).toBeLessThan(250);
        expect(row("12").attributes("aria-selected")).toBe("true");
        expect(await cost(() => wrapper.get("[role='tree']").trigger("keydown", {key: "Escape"}))).toBeLessThan(250);
        expect(row("10").attributes("aria-selected")).toBe("false");
    });

    it("别的都变过、没重画过的行，换语言时照样换", async () => {
        const {wrapper, row, counts, setLocale} = book();
        await wrapper.setProps({counts: {...counts, "250": {kind: "ready", words: 1}}});
        expect(row("400").get("[data-chapter-words]").text()).toBe("1,000 字");
        setLocale("en-US");
        await flushPromises();
        expect(row("400").get("[data-chapter-words]").text()).toBe("1,000 words");
        expect(row("400").get("[role='img']").attributes("aria-label")).not.toMatch(/[\u4e00-\u9fff]/u);
    });

    it("方向键移焦点、整体展开微摘、收起再展开卷：每一行的样子都对", async () => {
        const {wrapper, row} = book();
        const tree = wrapper.get("[role='tree']");
        await tree.trigger("focus");
        await tree.trigger("keydown", {key: "ArrowDown"});
        expect(row("2").attributes("data-focused")).toBe("");
        expect(row("1").attributes("data-focused")).toBeUndefined();
        await wrapper.setProps({density: "digests"});
        expect(wrapper.findAll("[data-chapter-digest]")).toHaveLength(500);
        await wrapper.setProps({collapsed: ["group:/卷一"]});
        expect(wrapper.get('[data-tree-id="group:/卷一"]').attributes("aria-expanded")).toBe("false");
        await wrapper.setProps({collapsed: []});
        expect(row("500").text()).toContain("第500回");
    });
});

describe("ChaptersView", () => {
    it("头上是“目录”与章数；卷是一行（卷名与章数），章是序号、章名、字数", () => {
        const {wrapper, rows, row} = view({counts: {"1": {kind: "ready", words: 4210}, "2": {kind: "ready", words: 12345}}});
        expect(wrapper.get("header").text()).toBe("目录3 章");
        expect(rows().map((item) => item.attributes("data-tree-id"))).toEqual(["group:/卷一", "chapter:1", "chapter:2", "chapter:3"]);
        expect(row("group:/卷一").text()).toBe("卷一2 章 · 1.7万字");
        expect(row("chapter:1").text()).toBe("01第1回4,210 字");
        expect(row("chapter:2").text()).toBe("02第2回12,345 字");
        expect(row("chapter:1").attributes("aria-level")).toBe("2");
    });

    it("没有标题的章写“第 N 章”（英文界面是 Chapter N），英文界面的字数带单位 words", () => {
        const untitled = buildOutline(chapters(2, () => null), []);
        const zh = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}}});
        expect(zh.row("chapter:1").text()).toBe("01第 1 章1 字");
        const en = view({outline: untitled, counts: {"1": {kind: "ready", words: 1}, "2": {kind: "ready", words: 52}}}, true);
        expect(en.wrapper.get("header").text()).toBe("Contents2 chapters");
        expect(en.row("chapter:1").get("[data-chapter-words]").text()).toBe("1 word");
        expect(en.row("chapter:2").get("[data-chapter-words]").text()).toBe("52 words");
    });

    it("行尾字数：读到的写数字，读不出来写“—”，还没读的是占位小条", () => {
        const {row} = view({counts: {"1": {kind: "ready", words: 5}, "2": {kind: "unavailable"}}});
        expect(row("chapter:1").get("[data-chapter-words]").text()).toBe("5 字");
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

    it("双击章行发 keep；带修饰键的双击是在改选择，不发", async () => {
        const {wrapper, row} = view();
        await row("chapter:2").trigger("click");
        await row("chapter:2").trigger("click");
        await row("chapter:2").trigger("dblclick");
        expect(wrapper.emitted("keep")).toEqual([["2"]]);
        await row("chapter:1").trigger("dblclick", {ctrlKey: true});
        expect(wrapper.emitted("keep")).toEqual([["2"]]);
    });

    it("折叠的卷只剩一行，下面的章不画；展开又回来", async () => {
        const {wrapper, rows, row} = view({collapsed: ["group:/卷一"]});
        expect(rows().map((item) => item.attributes("data-tree-id"))).toEqual(["group:/卷一", "chapter:3"]);
        expect(row("group:/卷一").attributes("aria-expanded")).toBe("false");
        await wrapper.setProps({collapsed: []});
        expect(rows()).toHaveLength(4);
        expect(row("group:/卷一").attributes("aria-expanded")).toBe("true");
    });

    it("当前章（aria-current）与目录多选（aria-selected）正交：多选不切当前章，普通单击清空多选并打开", async () => {
        const {wrapper, row} = view({active: "2"});
        expect(wrapper.get("[role='tree']").attributes("aria-multiselectable")).toBe("true");
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("false");
        expect(row("chapter:1").attributes("aria-selected")).toBe("false");

        // Ctrl 点选第 1、3 章：不发 open，第 2 章仍是当前章
        await row("chapter:1").trigger("click", {ctrlKey: true});
        await row("chapter:3").trigger("click", {ctrlKey: true});
        expect(wrapper.emitted("open")).toBeUndefined();
        expect(row("chapter:1").attributes("aria-selected")).toBe("true");
        expect(row("chapter:3").attributes("aria-selected")).toBe("true");
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("false");

        // Ctrl 点选当前编辑章（chapter:2）：同时具备 aria-current="true" 与 aria-selected="true" 叠态，不触发 open；再点一次移出多选集
        await row("chapter:2").trigger("click", {ctrlKey: true});
        expect(wrapper.emitted("open")).toBeUndefined();
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");
        await row("chapter:2").trigger("click", {ctrlKey: true});
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("false");

        // Shift 跨过当前章连选（从 chapter:1 到 chapter:3）：第 2 章同样进入叠态（aria-current="true" 且 aria-selected="true"）
        await row("chapter:1").trigger("click", {ctrlKey: true});
        await row("chapter:1").trigger("click", {ctrlKey: true});
        await row("chapter:3").trigger("click", {shiftKey: true});
        expect(row("chapter:2").attributes("aria-current")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");
        expect(wrapper.emitted("open")).toBeUndefined();

        // 普通单击第 3 章：清空多选集并发 open
        await row("chapter:3").trigger("click");
        expect(wrapper.emitted("open")).toEqual([["3"]]);
        expect(row("chapter:1").attributes("aria-selected")).toBe("false");
        expect(row("chapter:2").attributes("aria-selected")).toBe("false");
        expect(row("chapter:3").attributes("aria-selected")).toBe("false");

        await wrapper.setProps({active: "3"});
        expect(row("chapter:2").attributes("aria-current")).toBeUndefined();
        expect(row("chapter:3").attributes("aria-current")).toBe("true");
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
        expect(wrapper.emitted("keep")).toEqual([["2"]]);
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
        expect(row("group:/卷一").attributes("title")).toBe("1/2 章有正文");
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

    it("底栏的显示方式是三项菜单：缺省只有当前章展开拍点，展开全部摘要时每章带摘要，单行目录只有章名", async () => {
        const {wrapper, row} = view({active: "1", digests: beats});
        const button = wrapper.get("[data-chapters-density]");
        expect(button.attributes("aria-label")).toBe("显示方式：当前章展拍");
        expect([row("chapter:1"), row("chapter:2")].map((item) => item.find("[data-chapter-beats-list]").exists())).toEqual([true, false]);
        await button.trigger("click");
        expect([...document.querySelectorAll("[role='menuitemradio']")].map((item) => [item.textContent!.trim(), item.getAttribute("aria-checked")])).toEqual([["当前章展拍", "true"], ["展开全部摘要", "false"], ["单行目录", "false"]]);
        document.querySelectorAll<HTMLElement>("[role='menuitemradio']")[1]!.click();
        await flushPromises();
        expect(wrapper.emitted("update:density")).toEqual([["digests"]]);
        await wrapper.setProps({density: "digests"});
        expect(wrapper.findAll("[data-chapter-digest]").map((item) => item.text())).toEqual(["煎蛋焦了；星瑾出门", "用钱说话"]);
        await wrapper.setProps({density: "lines"});
        expect([wrapper.findAll("[data-chapter-beats]").length, wrapper.findAll("[data-chapter-digest]").length]).toEqual([0, 0]);
    });

    it("查找：章名、章号（没有空格、中文数字）、卷名与拍点都找得到；命中的章画成一行，不画针脚；清掉以后回到原来的折叠", async () => {
        const {wrapper, rows, row} = view({collapsed: ["group:/卷一"], digests: beats, active: "3"});
        await wrapper.get("[data-chapters-find]").trigger("click");
        const input = wrapper.get<HTMLInputElement>("input[data-chapters-find-input]");
        const ids = () => rows().map((item) => item.attributes("data-tree-id"));
        for (const typed of ["第2章", "第二章", "第 2 章", "第2回"]) {
            await input.setValue(typed);
            expect(ids()).toEqual(["group:/卷一", "chapter:2"]);
        }
        await input.setValue("3");
        expect(ids()).toEqual(["chapter:3"]);
        await input.setValue("卷一");
        expect(ids()).toEqual(["group:/卷一", "chapter:1", "chapter:2"]);

        await input.setValue("星瑾");
        expect(ids()).toEqual(["group:/卷一", "chapter:1"]);
        expect(row("chapter:1").find("[data-chapter-beats]").exists()).toBe(false);
        expect(row("chapter:1").findAll("[data-chapter-beat]").map((item) => item.text())).toEqual(["星瑾出门", "星瑾说过不吃煎蛋"]);
        expect(row("chapter:1").get("[data-chapter-beat] mark").text()).toBe("星瑾");
        await row("chapter:1").get("[data-chapter-hits-more]").trigger("click");
        expect(row("chapter:1").findAll("[data-chapter-beat]")).toHaveLength(3);
        expect(wrapper.get("[data-chapters-found]").text()).toContain("1 章，3 拍");

        // 回车去第一处命中：命中的是拍就跳到那一拍，命中的是章就打开它。
        await input.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("beat")).toEqual([["1", beats["1"].list[1]]]);
        await input.setValue("第2回");
        await input.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("keep")).toEqual([["2"]]);

        await input.setValue("没有的");
        expect(wrapper.get("[data-chapters-none]").text()).toContain("目录里没有“没有的”");
        await input.trigger("keydown", {key: "Escape"});
        expect(ids()).toEqual(["group:/卷一", "chapter:3"]);
        expect(wrapper.emitted("update:collapsed")).toBeUndefined();
    });

    it("查找时底栏与没有结果时的回车都能转去全书查找，带上查找的字；没有搜索插件时没有这个入口", async () => {
        const asked: string[] = [];
        const tools = {find: {shortcut: "Ctrl+Shift+F", run: (query: string) => asked.push(query)}, exportBook: null, panel: null};
        const {wrapper} = view({tools});
        await wrapper.get("[role='tree']").trigger("keydown", {key: "/"});
        const input = wrapper.get<HTMLInputElement>("input[data-chapters-find-input]");
        await input.setValue("没有的");
        await wrapper.get("[data-chapters-find-book]").trigger("click");
        await input.trigger("keydown", {key: "Enter"});
        expect(asked).toEqual(["没有的", "没有的"]);
        await wrapper.setProps({tools: null});
        expect(wrapper.find("[data-chapters-find-book]").exists()).toBe(false);
    });

    it("头上从左到右是筛选、全书查找、新建、更多；导出、折叠与面板的动作在“更多”里，没有的不列", async () => {
        const ran: string[] = [];
        const tools = {find: {shortcut: "Ctrl+Shift+F", run: (query: string) => ran.push(`find:${query}`)}, exportBook: () => void ran.push("export"), panel: {maximized: false, float: () => void ran.push("float"), toggleMaximized: () => void ran.push("max")}};
        const {wrapper} = view({tools, editor: editor().given});
        expect(headButtons(wrapper.element)).toEqual(["查找章节与拍点", "在全书中查找", "新建", "更多"]);
        await wrapper.get("[data-chapters-search]").trigger("click");
        await wrapper.get("[data-chapters-find]").trigger("click");
        await wrapper.get("input[data-chapters-find-input]").setValue("煎蛋");
        await wrapper.get("[data-chapters-search]").trigger("click");
        expect(ran.splice(0)).toEqual(["find:", "find:煎蛋"]);
        await wrapper.get("input[data-chapters-find-input]").trigger("keydown", {key: "Escape"});
        await wrapper.get("[data-chapters-more]").trigger("click");
        expect(menuLabels()).toEqual(["折叠全部卷", "导出作品…", "浮动面板", "最大化面板"]);
        await pick("导出作品");
        expect(ran).toEqual(["export"]);
        await wrapper.get("[data-chapters-more]").trigger("click");
        await pick("折叠全部卷");
        expect(wrapper.emitted("update:collapsed")).toEqual([[["group:/卷一"]]]);
        await wrapper.setProps({tools: null});
        await wrapper.get("[data-chapters-more]").trigger("click");
        expect(menuLabels()).toEqual(["折叠全部卷"]);
    });

    it("窄于 240：头上只剩“更多”，筛选、全书查找与新建在它最前面；从那里开始的查找收起后焦点回到“更多”；拖宽就回到头上", async () => {
        const ran: string[] = [];
        const tools = {find: {shortcut: "", run: (query: string) => ran.push(query)}, exportBook: null, panel: null};
        const resize = measured(239);
        const {wrapper} = view({tools, editor: editor().given});
        await flushPromises();
        expect(headButtons(wrapper.element)).toEqual(["更多"]);
        const more = wrapper.get("[data-chapters-more]");
        await more.trigger("click");
        expect(menuLabels()).toEqual(["查找章节与拍点", "在全书中查找", "新建章", "新建卷", "折叠全部卷"]);
        await pick("在全书中查找");
        expect(ran).toEqual([""]);
        await more.trigger("click");
        await pick("查找章节与拍点");
        const input = wrapper.get("input[data-chapters-find-input]");
        expect(document.activeElement).toBe(input.element);
        await input.trigger("keydown", {key: "Escape"});
        await flushPromises();
        expect(document.activeElement).toBe(more.element);
        await resize(240);
        expect(headButtons(wrapper.element)).toEqual(["查找章节与拍点", "在全书中查找", "新建", "更多"]);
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
        const afterTitle = document.createElement("div");
        const end = document.createElement("div");
        document.body.append(title, afterTitle, end);
        const {wrapper} = view({headSlots: {title, afterTitle, end, handle: title}});
        expect(title.textContent).toBe("目录3 章");
        expect([...end.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["查找章节与拍点", "更多"]);
        expect(wrapper.get("header").text()).toBe("");
        expect(wrapper.get("header").attributes("style")).toContain("display: none");
        end.querySelector<HTMLButtonElement>("[data-chapters-find]")!.click();
        await flushPromises();
        expect(document.activeElement).toBe(end.querySelector("input[data-chapters-find-input]"));
    });

    it("加载中：根上 aria-busy，没有目录；“读取中…”延迟出现，刚进入加载时还不在", async () => {
        const {wrapper} = view({status: "loading", outline: []});
        expect(wrapper.attributes("aria-busy")).toBe("true");
        expect(wrapper.text()).not.toContain("读取中");
        expect(wrapper.find("[role='tree']").exists()).toBe(false);
    });

    it("空：只读时一句话，没有按钮", () => {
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

describe("拍点", () => {
    it("一针一拍各在原位；点针、点清单里的一拍都发 beat（章与那一拍），不打开这一章本身", async () => {
        const {wrapper, row} = view({active: "1", digests: beats});
        const stitches = row("chapter:1").findAll("[data-chapter-stitch]");
        expect(stitches.map((stitch) => stitch.attributes("data-written"))).toEqual(["", undefined, undefined, undefined]);
        await stitches[2]!.trigger("click");
        await row("chapter:1").findAll("[data-chapter-beat]")[0]!.trigger("click");
        expect(wrapper.emitted("beat")).toEqual([["1", beats["1"].list[2]], ["1", beats["1"].list[0]]]);
        expect(wrapper.emitted("open")).toBeUndefined();
    });

    it("指到一针，清单里对应的一拍亮起；指到一拍，对应的针亮起；离开就灭", async () => {
        const {row} = view({active: "1", digests: beats});
        const lit = (selector: string) => row("chapter:1").findAll(selector).map((item) => item.attributes("data-lit") !== undefined);
        await row("chapter:1").findAll("[data-chapter-stitch]")[1]!.trigger("pointerenter");
        expect(lit("[data-chapter-beat]")).toEqual([false, true, false, false]);
        await row("chapter:1").get("[data-chapter-stitch]").element.parentElement!.parentElement!.dispatchEvent(new Event("pointerleave"));
        await flushPromises();
        expect(lit("[data-chapter-beat]")).toEqual([false, false, false, false]);
        await row("chapter:1").findAll("[data-chapter-beat]")[3]!.trigger("pointerenter");
        expect(lit("[data-chapter-stitch]")).toEqual([false, false, false, true]);
    });

    it("点别章的拍数就地偷看：清单展开、铺浅底，不换当前章也不发 open；再点收起。键盘用左右键", async () => {
        const {wrapper, row} = view({active: "1", digests: beats});
        const toggle = () => row("chapter:2").get("[data-chapter-beats-toggle]");
        await toggle().trigger("click");
        expect([toggle().attributes("aria-expanded"), row("chapter:2").attributes("data-look"), row("chapter:1").attributes("data-look")]).toEqual(["true", "peek", "current"]);
        expect(row("chapter:2").get("[data-chapter-beat]").attributes("title")).toBe("打开第 2 章并跳到这一拍");
        await toggle().trigger("click");
        expect(row("chapter:2").attributes("data-look")).toBeUndefined();
        expect(wrapper.emitted("open")).toBeUndefined();

        const tree = wrapper.get("[role='tree']");
        await tree.trigger("focus");
        await tree.trigger("keydown", {key: "ArrowDown"});
        await tree.trigger("keydown", {key: "ArrowRight"});
        expect(row("chapter:2").attributes("data-look")).toBe("peek");
        await tree.trigger("keydown", {key: "ArrowLeft"});
        expect(row("chapter:2").attributes("data-look")).toBeUndefined();
    });

    it("超过五拍才有“展开全部 N 拍”，点了变成“收成 5 行”；只给了拍数的来源画针、没有清单", async () => {
        const many = {beats: 7, written: 7, line: "", list: Array.from({length: 7}, (_, at) => ({id: String(at), text: `拍${String(at)}`, written: true}))};
        const {wrapper, row} = view({active: "1", digests: {"1": many}});
        const all = row("chapter:1").get("[data-chapter-beats-all]");
        expect(all.text()).toBe("展开全部 7 拍");
        await all.trigger("click");
        expect([all.text(), all.attributes("aria-expanded")]).toEqual(["收成 5 行", "true"]);
        await wrapper.setProps({digests: {"1": {beats: 3, written: 2, line: "甲；乙"}}});
        expect(row("chapter:1").findAll("[data-chapter-stitch]").map((stitch) => stitch.attributes("data-written"))).toEqual(["", "", undefined]);
        expect(row("chapter:1").find("[data-chapter-beats-toggle]").exists()).toBe(false);
    });

    it("短目录里点下面的一章：旧章先留着高度，鼠标离开列表才收；菜单开着时不收", async () => {
        const {wrapper, row} = view({active: "1", digests: beats});
        const tree = wrapper.get("[role='tree']");
        await row("chapter:2").trigger("click");
        await wrapper.setProps({active: "2"});
        expect(row("chapter:1").attributes("data-lingering")).toBe("");
        expect(row("chapter:1").find("[data-chapter-beats-list]").exists()).toBe(true);
        await row("chapter:2").trigger("contextmenu", {button: 2});
        await tree.trigger("pointerleave");
        expect(row("chapter:1").attributes("data-lingering")).toBe("");
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        await tree.trigger("pointerleave");
        expect(row("chapter:1").attributes("data-lingering")).toBeUndefined();

        // 别处（编辑器标签、键盘）换的章立刻收。
        await wrapper.setProps({active: "3"});
        expect(wrapper.findAll("[data-lingering]")).toHaveLength(0);
    });
});

describe("选卷", () => {
    const three = buildOutline(chapters(4), [{kind: "group", title: "起", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]}, {kind: "group", title: "承", children: [{kind: "chapter", id: "3"}]}, {kind: "chapter", id: "4"}]);
    const many = (count: number) => buildOutline(chapters(count), Array.from({length: count}, (_, at) => ({kind: "group" as const, title: `卷名${String(at + 1)}`, children: [{kind: "chapter" as const, id: String(at + 1)}]})));
    const options = () => [...document.querySelectorAll<HTMLElement>("[data-chapters-volume]")];
    const openPicker = async (wrapper: ReturnType<typeof view>["wrapper"]) => {
        await wrapper.get("[data-chapters-heading]").trigger("click");
        await expect.poll(() => options().length).toBeGreaterThan(0);
    };

    it("只有一卷时标题不能点", () => {
        const {wrapper} = view();
        expect(wrapper.get("[data-chapters-heading]").element.tagName).toBe("SPAN");
        expect(wrapper.get("[data-chapters-heading]").text()).toBe("目录3 章");
    });

    it("点标题列出全部与每一卷的章数；选了一卷只画这一卷（收着的先展开）、标题写卷名；一步回到全部，散章又在", async () => {
        const {wrapper, rows} = view({outline: three, collapsed: ["group:/承"]});
        await openPicker(wrapper);
        expect(options().map((item) => item.textContent!.trim())).toEqual(["全部4 章", "起2 章", "承1 章"]);
        expect(options().map((item) => item.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
        options()[2]!.click();
        await flushPromises();
        expect(rows().map((item) => item.attributes("data-tree-id"))).toEqual(["group:/承", "chapter:3"]);
        expect(wrapper.emitted("update:collapsed")).toEqual([[[]]]);
        expect(wrapper.get("[data-chapters-title]").text()).toBe("承");
        await wrapper.get("[data-chapters-volume-clear]").trigger("click");
        expect(rows().map((item) => item.attributes("data-tree-id"))).toContain("chapter:4");
        expect(wrapper.get("[data-chapters-heading]").text()).toBe("目录4 章");
        expect(wrapper.find("[data-chapters-volume-clear]").exists()).toBe(false);
    });

    it("卷多时能按卷名搜，方向键与回车选；开始查找时回到全书，查完回到原来那一卷", async () => {
        const {wrapper, rows} = view({outline: many(20)});
        await openPicker(wrapper);
        const search = document.querySelector<HTMLInputElement>("[data-chapters-volume-search]")!;
        search.value = "卷名1";
        search.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        expect(options()).toHaveLength(11);
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        const ids = () => rows().map((item) => item.attributes("data-tree-id"));
        expect(ids()).toEqual(["group:/卷名10", "chapter:10"]);
        await wrapper.get("[data-chapters-find]").trigger("click");
        const input = wrapper.get<HTMLInputElement>("input[data-chapters-find-input]");
        await input.setValue("第5章");
        expect(ids()).toEqual(["group:/卷名5", "chapter:5"]);
        await input.trigger("keydown", {key: "Escape"});
        await flushPromises();
        expect(ids()).toEqual(["group:/卷名10", "chapter:10"]);
    });

    it("只有几卷时没有搜索框", async () => {
        const {wrapper} = view({outline: many(3)});
        await openPicker(wrapper);
        expect(document.querySelector("[data-chapters-volume-search]")).toBeNull();
    });
});

/** 记下收到的改动、按 `answer` 答复的写入口；拖动与写进活页夹在 e2e 里验（`e2e/chapter-outline-edit.e2e.ts`）。 */
function editor(answer: (call: string) => ChapterEditOutcome = () => ({ok: true}), blocked: string | null = null) {
    const calls: unknown[][] = [];
    const record = (name: string) => (...args: unknown[]): Promise<ChapterEditOutcome> => {
        calls.push([name, ...args]);
        return Promise.resolve(answer(name));
    };
    const given: ChaptersEditor = {
        blocked,
        createChapter: record("createChapter"), renameChapter: record("renameChapter"), moveChapter: record("moveChapter"), moveChapters: record("moveChapters"), deleteChapter: record("deleteChapter"),
        createVolume: record("createVolume"), renameVolume: record("renameVolume"), moveVolume: record("moveVolume"), deleteVolume: record("deleteVolume"),
        undo: record("undo"), redo: record("redo"),
    };
    return {calls, given};
}
const menuLabels = (): string[] => [...document.querySelectorAll("[role='menu'] [role='menuitem']")].map((item) => (item.querySelector(".nb-ui-menu-item__label") ?? item).textContent!.trim());
async function pick(label: string): Promise<void> {
    const item = [...document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']")].find((element) => element.textContent!.includes(label));
    if (item === undefined) throw new Error(`菜单里没有“${label}”：${menuLabels().join("、")}`);
    item.click();
    await flushPromises();
}
const nameInput = (wrapper: ReturnType<typeof view>["wrapper"]) => wrapper.get<HTMLInputElement>("[data-outline-name]");

describe("ChaptersView 的改动", () => {
    it("没有写入口时是只读的：没有新建按钮，章的菜单只有打开的两项，F2 与 Delete 没有反应", async () => {
        const {wrapper, row} = view();
        expect(wrapper.find("[data-chapters-create]").exists()).toBe(false);
        await row("chapter:1").trigger("contextmenu", {button: 2});
        expect(menuLabels()).toHaveLength(2);
        // 指针进了菜单，仍看得出菜单说的是哪一行；选完就撤掉。
        expect(row("chapter:1").attributes("data-menu-open")).toBe("");
        await pick("打开");
        expect(wrapper.find("[data-menu-open]").exists()).toBe(false);
        expect(wrapper.emitted("keep")).toEqual([["1"]]);
        await wrapper.get("[role='tree']").trigger("keydown", {key: "F2"});
        expect(wrapper.find("[data-outline-name]").exists()).toBe(false);
    });

    it("接了版本历史的宿主：章的菜单里有“版本历史”，点了发 versions（章 id）；没接的没有这一项", async () => {
        const plain = view();
        await plain.row("chapter:2").trigger("contextmenu", {button: 2});
        expect(menuLabels()).not.toContain("版本历史");
        plain.wrapper.unmount();
        document.body.innerHTML = "";
        const {wrapper, row} = view({versions: true});
        await row("chapter:2").trigger("contextmenu", {button: 2});
        await pick("版本历史");
        expect(wrapper.emitted("versions")).toEqual([["2"]]);
    });

    it("F2 改章名：输入框里是原来的名字，Enter 存下、焦点回目录；新目录回来之前先显示新名字", async () => {
        const {calls, given} = editor();
        const {wrapper, row} = view({editor: given, active: "2"});
        const tree = wrapper.get("[role='tree']");
        await tree.trigger("keydown", {key: "F2"});
        expect(nameInput(wrapper).element.value).toBe("第2回");
        expect(document.activeElement).toBe(nameInput(wrapper).element);
        await nameInput(wrapper).setValue(" 打工 ");
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(calls).toEqual([["renameChapter", "2", "打工"]]);
        expect(wrapper.find("[data-outline-name]").exists()).toBe(false);
        expect(row("chapter:2").text()).toContain("打工");
        expect(document.activeElement).toBe(tree.element);
        expect(wrapper.emitted("open")).toBeUndefined();
    });

    it("改名时 Escape 放弃；名字没变时不写；空着或有写不进文件名的字符时当场说，不写", async () => {
        const {calls, given} = editor();
        const {wrapper} = view({editor: given, active: "2"});
        const tree = wrapper.get("[role='tree']");
        await tree.trigger("keydown", {key: "F2"});
        await nameInput(wrapper).setValue("别的");
        await nameInput(wrapper).trigger("keydown", {key: "Escape"});
        expect(wrapper.find("[data-outline-name]").exists()).toBe(false);
        await tree.trigger("keydown", {key: "F2"});
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        expect(wrapper.find("[data-outline-name]").exists()).toBe(false);
        await tree.trigger("keydown", {key: "F2"});
        for (const [typed, problem] of [["  ", "名字不能空着"], ["上/下", "名字里不能有"], ["长".repeat(81), "80 个汉字"], ["  第1回 ", "已经有同名的章"]] as const) {
            await nameInput(wrapper).setValue(typed);
            await nameInput(wrapper).trigger("keydown", {key: "Enter"});
            expect(wrapper.get("[data-outline-name-error]").text()).toContain(problem);
            expect(nameInput(wrapper).attributes("aria-invalid")).toBe("true");
        }
        expect(calls).toEqual([]);
    });

    it("存不下时输入框留着、写出原因；组字中的 Enter 不提交", async () => {
        const {calls, given} = editor(() => ({ok: false, reason: "活页夹正被占用"}));
        const {wrapper} = view({editor: given, active: "2"});
        await wrapper.get("[role='tree']").trigger("keydown", {key: "F2"});
        await nameInput(wrapper).setValue("打工");
        nameInput(wrapper).element.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", isComposing: true, bubbles: true}));
        await flushPromises();
        expect(calls).toEqual([]);
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(nameInput(wrapper).element.value).toBe("打工");
        expect(wrapper.get("[data-outline-name-error]").text()).toBe("活页夹正被占用");
    });

    it("在一章后面新建：输入框插在它下面，空着按 Enter 用缺省的名字；在收起的卷里新建时先展开它", async () => {
        const {calls, given} = editor();
        const {wrapper, row} = view({editor: given});
        await row("chapter:1").trigger("contextmenu", {button: 2});
        await pick("在后面新建章");
        const draft = wrapper.get("[data-outline-draft]");
        expect(draft.element.previousElementSibling).toBe(row("chapter:1").element.parentElement);
        expect(nameInput(wrapper).attributes("placeholder")).toBe("第 4 章");
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(calls).toEqual([["createChapter", "第 4 章", {after: "1"}]]);

        await wrapper.setProps({collapsed: ["group:/卷一"]});
        await row("group:/卷一").trigger("contextmenu", {button: 2});
        await pick("在卷里新建章");
        expect(wrapper.emitted("update:collapsed")).toEqual([[[]]]);
    });

    it("新建按钮打开“新建章、新建卷”；新建卷空着点到别处就算了", async () => {
        const {calls, given} = editor();
        const {wrapper} = view({editor: given});
        await wrapper.get("[data-chapters-create]").trigger("click");
        expect(menuLabels()).toEqual(["新建章", "新建卷"]);
        await pick("新建卷");
        expect(nameInput(wrapper).attributes("placeholder")).toBe("第 2 卷");
        nameInput(wrapper).element.blur();
        await flushPromises();
        expect(wrapper.find("[data-outline-name]").exists()).toBe(false);
        expect(calls).toEqual([]);
    });

    it("卷名与章名守同一条规矩：不能有写不进文件名的字符，也不能与别的卷同名", async () => {
        const {calls, given} = editor();
        const {wrapper} = view({editor: given});
        for (const [typed, problem] of [["<script>", "名字里不能有"], ["卷一", "已经有同名的卷"]] as const) {
            await wrapper.get("[data-chapters-create]").trigger("click");
            await pick("新建卷");
            await nameInput(wrapper).setValue(typed);
            await nameInput(wrapper).trigger("keydown", {key: "Enter"});
            expect(wrapper.get("[data-outline-name-error]").text()).toContain(problem);
            await nameInput(wrapper).trigger("keydown", {key: "Escape"});
        }
        expect(calls).toEqual([]);
    });

    it("一本空书也有头上的新建按钮，能先建卷", async () => {
        const {calls, given} = editor();
        const {wrapper} = view({status: "empty", outline: [], editor: given});
        await wrapper.get("[data-chapters-create]").trigger("click");
        expect(menuLabels()).toEqual(["新建章", "新建卷"]);
        await pick("新建卷");
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(calls).toEqual([["createVolume", "第 1 卷", null]]);
    });

    it("一本空书：空状态里有“新建章”，点了直接起名", async () => {
        const {calls, given} = editor();
        const {wrapper} = view({status: "empty", outline: [], editor: given});
        await wrapper.get("[data-chapters-create-first]").trigger("click");
        await flushPromises();
        await nameInput(wrapper).setValue("开头");
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(calls).toEqual([["createChapter", "开头", null]]);
    });

    it("卷改了名字：新目录回来以后，收起的状态与焦点跟着这一卷", async () => {
        const {given} = editor(() => ({ok: true, volume: 0}));
        const {wrapper, row} = view({editor: given, collapsed: ["group:/卷一"]});
        await row("group:/卷一").trigger("contextmenu", {button: 2});
        await pick("重命名");
        await nameInput(wrapper).setValue("启程");
        await nameInput(wrapper).trigger("keydown", {key: "Enter"});
        await flushPromises();
        await wrapper.setProps({outline: buildOutline(chapters(3), [{kind: "group", title: "启程", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]}, {kind: "chapter", id: "3"}])});
        expect(wrapper.emitted("update:collapsed")?.at(-1)).toEqual([["group:/启程"]]);
        expect(row("group:/启程").attributes("data-focused")).toBe("");
    });

    it("Alt+↓ 挪一格；被拒时发 refused，写出是哪一章与原因", async () => {
        const {calls, given} = editor(() => ({ok: false, reason: "活页夹正被占用"}));
        const {wrapper} = view({editor: given, active: "1"});
        await wrapper.get("[role='tree']").trigger("keydown", {key: "ArrowDown", altKey: true});
        await flushPromises();
        expect(calls).toEqual([["moveChapter", "1", {after: "2"}]]);
        expect(wrapper.emitted("refused")).toEqual([["没能移动“第1回”", "活页夹正被占用"]]);
    });

    it("删除先问一次：写明拍会怎样；取消不删；确认后删，被拒时原因写在确认框里", async () => {
        let reply: ChapterEditOutcome = {ok: false, reason: "这一章已有正文，不能删除"};
        const {calls, given} = editor(() => reply);
        const {wrapper} = view({editor: given, active: "2", digests: {"2": {beats: 3, written: 0, line: ""}}});
        const tree = wrapper.get("[role='tree']");
        const dialog = () => document.querySelector<HTMLElement>("[role='alertdialog']");
        const press = async (label: string): Promise<void> => {
            [...dialog()!.querySelectorAll("button")].find((button) => button.textContent!.trim() === label)!.click();
            await flushPromises();
        };
        await tree.trigger("keydown", {key: "Delete"});
        await flushPromises();
        expect(dialog()!.textContent).toContain("删除“第2回”？");
        expect(dialog()!.textContent).toContain("这一章安排的 3 拍会回到还没讲的拍里。");
        await press("取消");
        expect(calls).toEqual([]);
        await tree.trigger("keydown", {key: "Delete"});
        await flushPromises();
        await press("删除");
        expect(calls).toEqual([["deleteChapter", "2"]]);
        expect(dialog()!.textContent).toContain("这一章已有正文，不能删除");
        reply = {ok: true};
        await press("删除");
        expect(calls).toHaveLength(2);
        expect(dialog()?.dataset["state"] ?? "closed").toBe("closed");
    });

    it("有正文的章、还有章的卷不能删：菜单里不可用并写明原因，按 Delete 时说出原因，不弹确认", async () => {
        const {calls, given} = editor();
        const {wrapper, row} = view({editor: given, active: "1", counts: {"1": {kind: "ready", words: 12}}});
        for (const [id, reason] of [["chapter:1", "清空正文以后才能删除"], ["group:/卷一", "先把章移走或删掉"]] as const) {
            await row(id).trigger("contextmenu", {button: 2});
            const item = [...document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']")].at(-1)!;
            expect(item.textContent).toContain("删除");
            expect(item.disabled || item.getAttribute("aria-disabled") === "true").toBe(true);
            expect(item.title).toContain(reason);
            document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
            await flushPromises();
            await wrapper.get("[role='tree']").trigger("keydown", {key: "Delete"});
            expect(wrapper.emitted("refused")?.at(-1)?.[1]).toContain(reason);
        }
        expect(document.querySelector("[role='alertdialog']")).toBeNull();
        expect(calls).toEqual([]);
    });

    it("世界此刻不能写：新建不可用、写明原因，菜单里只有打开能用", async () => {
        const {given} = editor(undefined, "世界只读");
        const {wrapper, row} = view({editor: given});
        expect(wrapper.get("[data-chapters-create]").attributes("title")).toBe("世界只读");
        await row("chapter:1").trigger("contextmenu", {button: 2});
        const usable = [...document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']")].filter((item) => !item.disabled && item.getAttribute("aria-disabled") !== "true");
        expect(usable.map((item) => item.textContent!.trim().slice(0, 2))).toEqual(["打开", "在侧"]);
    });

    it("Shift 跨卷连选自动跳过卷头、倒序点选保相对阅读序批量移到某卷，目录焦点内 Ctrl+Z 单步撤销且阻断事件穿透", async () => {
        const twoVols = buildOutline(
            chapters(5),
            [
                {kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]},
                {kind: "group", title: "卷二", children: [{kind: "chapter", id: "3"}, {kind: "chapter", id: "4"}]},
                {kind: "group", title: "空卷", children: []},
                {kind: "chapter", id: "5"},
            ],
        );
        const {calls, given} = editor((name) => (name === "undo" ? {ok: true, chapters: ["1", "3"]} : {ok: true}));
        const {wrapper, row} = view({outline: twoVols, editor: given, active: "1"});
        const tree = wrapper.get("[role='tree']");

        // Shift 从当前锚点 chapter:1 跨卷连选到 chapter:4：跳过中间的「卷二」卷头，只选入 4 章
        await row("chapter:4").trigger("click", {shiftKey: true});
        expect(["chapter:1", "chapter:2", "chapter:3", "chapter:4"].map((id) => row(id).attributes("aria-selected"))).toEqual(["true", "true", "true", "true"]);
        expect(row("group:/卷二").attributes("aria-selected")).toBe("false");

        // Escape 清空多选；倒序 Ctrl 点选 chapter:4 再点 chapter:1
        await tree.trigger("keydown", {key: "Escape"});
        expect(row("chapter:4").attributes("aria-selected")).toBe("false");
        await row("chapter:4").trigger("click", {ctrlKey: true});
        await row("chapter:1").trigger("click", {ctrlKey: true});

        // 在已选章上右键：保留多选集合，显示批量菜单（隐藏打开/重命名/新建，跨卷上下移置灰带说明，支持「移动 2 章到 ▸ 空卷」）
        await row("chapter:4").trigger("contextmenu", {button: 2});
        expect(row("chapter:1").attributes("aria-selected")).toBe("true");
        expect(row("chapter:4").attributes("aria-selected")).toBe("true");
        const labels = menuLabels();
        expect(labels).toContain("移动 2 章到");
        expect(labels).not.toContain("打开");
        expect(labels).not.toContain("重命名");
        expect(labels).not.toContain("在后面新建章");
        const moveUpBtn = [...document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']")].find((el) => el.textContent!.includes("上移"))!;
        expect(moveUpBtn.disabled || moveUpBtn.getAttribute("aria-disabled") === "true").toBe(true);
        expect(moveUpBtn.title).toContain("跨卷多选");

        // 键盘 Alt+↑ 跨卷报错提示；同卷多选 Alt+↑ 批量上移（倒序先选 3 后选 2 仍保阅读相对序 ["2", "3"]）
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        await tree.trigger("keydown", {key: "ArrowUp", altKey: true});
        expect(wrapper.emitted("refused")?.at(-1)?.[1]).toContain("跨卷多选");

        const threeInVol = buildOutline(chapters(3), [{kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}, {kind: "chapter", id: "3"}]}]);
        await wrapper.setProps({outline: threeInVol});
        await tree.trigger("keydown", {key: "Escape"});
        await row("chapter:3").trigger("click", {ctrlKey: true});
        await row("chapter:2").trigger("click", {ctrlKey: true});
        await tree.trigger("keydown", {key: "ArrowUp", altKey: true});
        await flushPromises();
        expect(calls).toEqual([["moveChapters", ["2", "3"], {before: "1"}]]);

        // 键盘 Shift+ArrowDown 与 Ctrl+Space 多选，全空章批量删除弹确认框
        await tree.trigger("keydown", {key: "Escape"});
        await tree.trigger("keydown", {key: "Home"});
        await tree.trigger("keydown", {key: "ArrowDown"});
        await tree.trigger("keydown", {key: " ", ctrlKey: true});
        await tree.trigger("keydown", {key: "ArrowDown", shiftKey: true});
        expect(row("chapter:1").attributes("aria-selected")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");
        await tree.trigger("keydown", {key: "Delete"});
        await flushPromises();
        const dialog = document.querySelector<HTMLElement>("[role='alertdialog']");
        expect(dialog?.textContent).toContain("删除选中的 2 个空章？");
        [...dialog!.querySelectorAll("button")].find((btn) => btn.textContent!.trim() === "取消")!.click();
        await flushPromises();

        // 目录聚焦按 Ctrl+Z 与 Ctrl+Shift+Z：调用 undo/redo 并阻止冒泡与默认行为（防穿透误撤编辑器正文）
        let bubbled = false;
        wrapper.element.addEventListener("keydown", () => {
            bubbled = true;
        });
        const undoEvent = new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true});
        tree.element.dispatchEvent(undoEvent);
        await flushPromises();
        expect(undoEvent.defaultPrevented).toBe(true);
        expect(bubbled).toBe(false);
        expect(calls.at(-1)).toEqual(["undo"]);

        const redoEvent = new KeyboardEvent("keydown", {key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true});
        tree.element.dispatchEvent(redoEvent);
        await flushPromises();
        expect(redoEvent.defaultPrevented).toBe(true);
        expect(bubbled).toBe(false);
        expect(calls.at(-1)).toEqual(["redo"]);
    });

    it("批量挪章与撤销的 RPC 早于目录刷新返回时，等新目录到达后再展开目标卷并恢复多选与落点", async () => {
        const beforeOutline = buildOutline(
            chapters(4),
            [
                {kind: "group", title: "卷一", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}, {kind: "chapter", id: "3"}]},
                {kind: "group", title: "卷二", children: [{kind: "chapter", id: "4"}]},
            ],
        );
        const afterMoveOutline = buildOutline(
            chapters(4),
            [
                {kind: "group", title: "卷一", children: [{kind: "chapter", id: "3"}]},
                {kind: "group", title: "卷二", children: [{kind: "chapter", id: "4"}, {kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]},
            ],
        );
        const {given} = editor((name) => (name === "moveChapters" || name === "undo" ? {ok: true, chapters: ["1", "2"]} : {ok: true}));
        const {wrapper, row} = view({outline: beforeOutline, collapsed: ["group:/卷二"], editor: given, active: "3"});

        // 选中卷一的章 1、2，通过右键菜单批量移入收起的卷二（先调用批量移入，RPC 立即返回，但目录刷新晚一步）
        await row("chapter:1").trigger("click", {ctrlKey: true});
        await row("chapter:2").trigger("click", {ctrlKey: true});
        await row("chapter:2").trigger("contextmenu", {button: 2});
        const moveToItem = [...document.querySelectorAll<HTMLElement>("[role='menu'] [role='menuitem']")].find((el) => el.textContent!.includes("移动 2 章到"))!;
        moveToItem.dispatchEvent(new MouseEvent("pointerenter", {bubbles: true}));
        moveToItem.click();
        await flushPromises();
        const subItems = [...document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']")];
        const vol2Item = subItems.find((el) => el.textContent!.trim() === "卷二");
        expect(vol2Item).toBeDefined();
        vol2Item!.click();
        await flushPromises();

        // 此时新目录尚未到达：不应在旧树上提前结算（不标 data-landed，也不提前清空 landing）
        expect(wrapper.emitted("update:collapsed")).toBeUndefined();
        expect(row("chapter:1").attributes("data-landed")).toBeUndefined();

        // 模拟宿主收到目录刷新，新树到达：应自动展开卷二并在新树上落点高亮 + 恢复多选集
        await wrapper.setProps({outline: afterMoveOutline});
        await flushPromises();
        expect(wrapper.emitted("update:collapsed")).toEqual([[[]]]);
        await wrapper.setProps({collapsed: []});
        await flushPromises();
        expect(row("chapter:1").attributes("data-landed")).toBe("");
        expect(row("chapter:2").attributes("data-landed")).toBe("");
        expect(row("chapter:1").attributes("aria-selected")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");

        // 再收起卷一，在目录聚焦按 Ctrl+Z 撤销（RPC 同样早于新目录返回）：等旧结构回传后展开卷一并恢复选区
        await wrapper.setProps({collapsed: ["group:/卷一"]});
        await flushPromises();
        const tree = wrapper.get("[role='tree']");
        tree.element.dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
        await flushPromises();
        expect(wrapper.emitted("update:collapsed")).toHaveLength(1);

        await wrapper.setProps({outline: beforeOutline});
        await flushPromises();
        expect(wrapper.emitted("update:collapsed")?.at(-1)).toEqual([[]]);
        await wrapper.setProps({collapsed: []});
        await flushPromises();
        expect(row("chapter:1").attributes("aria-selected")).toBe("true");
        expect(row("chapter:2").attributes("aria-selected")).toBe("true");
    });
});
