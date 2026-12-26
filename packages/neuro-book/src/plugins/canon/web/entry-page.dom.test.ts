/**
 * 条目页（entry-page.ts、EntryPageHost.vue；docs/specs/canon/author-ui.md 输出 6 到 15、26、27，验收 1、2、7、13）接在进程内的
 * 真实世界上：canon 的浏览器入口照产品那样把页面交给编辑器的贡献点，测试插件（`testing/page-stand-in.ts`）扮演编辑器收下它，
 * 按编辑器的做法给每个标签一份 `context`。数据都经真实的世界服务发布。
 */

import {appendFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {DOMWrapper, mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, reactive, ref} from "vue";
import type {Component, PropType} from "vue";

import type {Entry, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {CANON_BUDGET_BYTES} from "../shared/contracts";
import {chapterStartPoint} from "./appears-point";
import {countedClient} from "../testing/counted-client";
import {pageStandIn} from "../testing/page-stand-in";
import {change, endOf, keyOf, nextId, person, publish, startOf} from "../testing/world-fixtures";
import {canonNodeWorld} from "../testing/node-world";
import type {CanonNodeWindow, CanonNodeWorld} from "../testing/node-world";
import {CANON_COMPONENTS_POINT} from "../shared/contracts";
import {CANON_TAG_VIEWS_POINT, CANON_TAGS_POINT} from "../shared/tags";
import {TAG_VIEW_PROPS} from "./tag-kit";
import {ENTRY_PAGE} from "./commands";
import type {ComponentViewContext} from "./component-views";
import EntryPage from "./components/entry-page/EntryPage.vue";
import EntryText from "./components/text/EntryText.vue";
import EntryTextEditor from "./components/text/EntryTextEditor.vue";
import EntryTree from "./components/entries/EntryTree.vue";
import {createEntriesViewHost, entriesViewState} from "./entries-view";
import {createEntryPage, ENTRY_PAGE_ICON, originsFetcher} from "./entry-page";
import EntryPropertiesDialog from "./components/entry-page/EntryPropertiesDialog.vue";
import PanelAdd from "./components/groups/PanelAdd.vue";
import type {ChecklistItem} from "./components/entry-page/component-checklist";
import type {PropertiesDraft} from "./components/entry-page/entry-properties";
import {createNotices} from "./notices";
import {ENTRIES_VIEW_ID} from "./plugin";
import {createRevertRequests} from "./revert";
import {createTextDrafts} from "./text-drafts";
import type {EntryPageState} from "./entry-page";
import {canonCatalogs} from "./text";
import {createCanonWorld} from "./world";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "entry-page");
    // 两章；活页夹清单要在世界打开前就在，章表第一次读就有。
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

interface Opened {
    readonly wrapper: ReturnType<typeof mount>;
    readonly state: EntryPageState;
    remount(): ReturnType<typeof mount>;
}

async function setup(project: readonly PluginDefinition[] = [], browser: readonly PluginDefinition[] = []): Promise<{other: CanonNodeWindow; page: EditorPageImplementation<EntryPageState>; open: (id: string, state?: EntryPageState) => Promise<Opened>; tree: () => Promise<ReturnType<typeof mount>>}> {
    venue = await canonNodeWorld(tmp, {project});
    const editor = pageStandIn();
    await venue.window("mine", [editor.plugin, ...browser]);
    const other = await venue.window("other");
    const page = editor.page<EntryPageState>(ENTRY_PAGE);
    const component: Component = await page.load();
    const open = async (id: string, given?: EntryPageState): Promise<Opened> => {
        // 同编辑器：每个标签一份 context，`state` 是 initialState 的响应式副本，切走再回来是同一个。编辑主文字缺省落在源文字：
        // 这里的用例测暂存、提交与冲突，经普通文本框打字；富文本的用例自己传缺省的状态（`page.initialState`）。
        const context: EditorPageContext<EntryPageState> = {recent: [], arg: id, state: given ?? reactive({...page.initialState!(id), textMode: "source"})};
        const mountOnce = (): ReturnType<typeof mount> => {
            // 过渡用真的（测试工具缺省把 `Transition` 换成直接画出子节点的替身）：阅读视图与编辑视图在一个先出后进的过渡里换，
            // 退场收不了尾时换上来的那一个永远不出现，替身看不到这种事。
            const wrapper = mount(component, {props: {context}, global: {provide: provideText(port), stubs: {transition: false}}, attachTo: document.body});
            cleanups.push(() => wrapper.unmount());
            return wrapper;
        };
        return {wrapper: mountOnce(), state: context.state, remount: mountOnce};
    };
    // 同一个浏览器入口交给工作台的设定视图：与页面共用窗口里那一份视图状态。
    const tree = async (): Promise<ReturnType<typeof mount>> => {
        const wrapper = mount(await editor.view(ENTRIES_VIEW_ID).implementation.load(), {global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return wrapper;
    };
    return {other, page, open, tree};
}

/**
 * 换分页，并等旧的一页退场完。分页之间是先出后进的过渡，退场期间旧的内容还在页面里：打开条目页先看“全部模块”，它的卡片里有和模块
 * 分页一样的值与按钮，不等的话会点到正在消失的那一份。
 */
async function switchTab(opened: Pick<Opened, "wrapper" | "state">, tab: string | null): Promise<void> {
    opened.state.tab = tab;
    await nextTick();
    await waitUntil(`换到分页 ${tab}`, () => opened.wrapper.find("[data-tab-content]").exists() && !opened.wrapper.find(".entry-page-tab-leave-active").exists());
}

const valueText = (wrapper: ReturnType<typeof mount>): string => wrapper.find("[data-entry-text] [data-value]").text();
/** 一行里各段的文字用空格隔开（段与段之间在页面上是间距，不是空格）。 */
/** 看得见的字：逐个节点取，块与块之间一个空格；只给读屏的（`sr-only`，例如来历里的“变化”“结果”）不算。 */
const cells = (element: Element): string => [...element.childNodes].map((node) => {
    if (node instanceof Element) return node.classList.contains("sr-only") ? "" : cells(node);
    return node.nodeType === Node.TEXT_NODE ? node.textContent?.replace(/\s+/gu, " ").trim() ?? "" : "";
}).filter((part) => part !== "").join(" ");
/** 来历的各行。文字分页的来历在传送到 body 的浮层里（输出 11），数据分页的在原处：都在整页里找。 */
const originRows = (_wrapper: ReturnType<typeof mount>): string[] => [...document.body.querySelectorAll("[data-origin-row]")].map((row) => cells(row));
/** 文字分页里来历的浮层开着。 */
const originOpen = (): boolean => document.body.querySelector("[data-origin-popover] [data-origin-list]") !== null;

/* ---------- 条目属性对话框的几个动作（输出 41） ---------- */

/** 从页头的种类或出场打开条目属性，等对话框出现。 */
async function openFact(wrapper: ReturnType<typeof mount>, fact: "kind" | "appears"): Promise<void> {
    await waitUntil("页头的种类与出场能点", () => wrapper.find(`[data-entry-fact='${fact}']:not([disabled])`).exists());
    await wrapper.get(`[data-entry-fact='${fact}']`).trigger("click");
    await waitUntil("条目属性", () => document.body.querySelector("[data-entry-properties]") !== null);
}
const typeKind = (value: string): void => {
    const input = document.body.querySelector<HTMLInputElement>("[data-entry-properties-kind] input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
};
const propertiesSave = (): HTMLButtonElement => document.body.querySelector<HTMLButtonElement>("[data-entry-properties-save]")!;
/** 对话框里的全部文字（页脚的状态行也在里面）。 */
const dialogText = (): string => document.body.querySelector("[role='dialog']")?.textContent ?? "";
const clickButton = (label: string): void => {
    [...document.body.querySelectorAll<HTMLButtonElement>("[role='dialog'] button")].find((button) => button.textContent?.trim() === label)!.click();
};
/** 展开“在设定里的位置”，等里面的选择器出来。 */
async function openPlaceSection(): Promise<void> {
    document.body.querySelector<HTMLButtonElement>("[data-entry-properties-place]")!.click();
    await waitUntil("位置一段展开", () => document.body.querySelector("[data-entry-properties-parent] input[role='combobox']") !== null);
}
const orderInput = (): HTMLInputElement => [...document.body.querySelectorAll("label")].find((label) => label.textContent?.startsWith("顺序"))!.querySelector("input")!;
/** 在一个选择框里选一项：打开列表、点名字含 `label` 的那一项（勾选列表的行也是 option，不算）。 */
async function pickOption(input: HTMLInputElement, label: string): Promise<void> {
    input.focus();
    input.click();
    const option = (): HTMLElement | undefined => [...document.body.querySelectorAll<HTMLElement>("[role='option']:not([data-checklist-item])")].find((candidate) => candidate.textContent?.includes(label));
    await waitUntil(`选项“${label}”`, () => option() !== undefined);
    option()!.click();
}
/** 条目对象本身（别名、种类、分组、出场、顺序都在上面）。 */
async function storedEntry(other: CanonNodeWindow, id: string): Promise<Entry> {
    const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
    if (!stored.ok) throw new Error("读不到条目");
    return stored.value.object as Entry;
}
/** 模拟别处（另一个窗口、Agent）的一次改几处：带它读到的最新版本。 */
async function editEntryElsewhere(other: CanonNodeWindow, ops: readonly object[], title: string): Promise<void> {
    const status = await other.canon.call("status", {});
    if (!status.ok) throw new Error("读不到版本");
    const written = await other.canon.call("editEntries", {input: {requestId: `elsewhere-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title, ops}} as never);
    if (!written.ok) throw new Error(`别处的写入没成功：${JSON.stringify(written.failure)}`);
}

describe("条目页", () => {
    it("标签的图标按条目的种类（workbench/editor 输出 53）：人物是人像，种类没登记图标的是书签；还没读到条目时不给（交给编辑器记着的）", async () => {
        const {other, page, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const odd = person("钥匙", {type: "法器"});
        const ids = await publish(other.canon, [star, odd]);
        expect(page.icon!(ids[star.id]!)).toBeNull();
        const starPage = await open(ids[star.id]!);
        await waitUntil("人物的页头", () => starPage.wrapper.find("h1").exists() && starPage.wrapper.find("h1").text() === "星瑕");
        expect(page.icon!(ids[star.id]!)).toBe("i-lucide-user-round");
        const oddPage = await open(ids[odd.id]!);
        await waitUntil("法器的页头", () => oddPage.wrapper.find("h1").exists() && oddPage.wrapper.find("h1").text() === "钥匙");
        expect(page.icon!(ids[odd.id]!)).toBe(ENTRY_PAGE_ICON);
    });

    it("页头、标签标题与面包屑；缺省位置是最新一章末尾；换位置后文字里的值跟着变", async () => {
        const {other, page, open} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star]);
        const id = ids[star.id]!;
        const brother = person("哥哥", {parent: id});
        const brotherId = (await publish(other.canon, [brother]))[brother.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);

        const {wrapper, state} = await open(brotherId);
        await waitUntil("页头", () => wrapper.find("h1").exists() && wrapper.find("h1").text() === "哥哥");
        expect(page.title!(brotherId)).toBe("哥哥");
        expect(page.breadcrumbs!(brotherId)?.map((crumb) => crumb.label)).toEqual([{kind: "text", ns: "nbook.canon", key: "views.entries.title"}, "人物", "星瑕", "哥哥"]);
        expect(page.breadcrumbs!(brotherId)?.[0]?.command).toEqual({id: "nbook.view.open", args: {viewId: "nbook.canon.entries"}});
        expect(page.breadcrumbs!(brotherId)?.[2]?.command).toEqual({id: "nbook.canon.open-entry", args: {id}});

        const star2 = await open(id);
        await switchTab(star2, "text");
        await waitUntil("文字里的值", () => star2.wrapper.find("[data-entry-text] [data-value]").exists());
        expect(valueText(star2.wrapper)).toBe("900");
        expect(star2.wrapper.text()).toContain("第 2 章改过");
        expect(state.position).toBeNull();

        star2.state.position = "1:end";
        await waitUntil("第 1 章末尾的值", () => valueText(star2.wrapper) === "1,200");
        expect(star2.wrapper.text()).not.toContain("读取中");
    });

    it("时光书签带：列最初与这个条目变过的章（条数与那一句），勾着此刻的位置；点“最初”整页换到最初，点第 1 章换到那一章末尾", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("书签带", () => wrapper.findAll("[data-timeline-band] [data-band-index]").length === 3);
        const radios = () => wrapper.findAll("[data-timeline-band] [data-band-index]");
        expect(radios().map((radio) => radio.attributes("aria-label"))).toEqual(["最初", "第 1 章，1 处变动，领了工资", "第 2 章，1 处变动，买了书"]);
        expect(radios().map((radio) => radio.attributes("aria-checked"))).toEqual(["false", "false", "true"]);
        await radios()[0]!.trigger("click");
        expect(state.position).toBe("initial");
        await waitUntil("最初的值", () => valueText(wrapper) === "1,000");
        await radios()[1]!.trigger("click");
        expect(state.position).toBe("1:end");
        await waitUntil("第 1 章末尾的值", () => valueText(wrapper) === "1,200");
        expect(radios().map((radio) => radio.attributes("aria-checked"))).toEqual(["false", "true", "false"]);
    });

    it("双章对比：基准缺省是上一章有变动的，页头的仪带叠着基准；点“最初”移基准，点对照的值在抽屉里看来历；退出对比停在对照那一处（输出 65）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await waitUntil("能换到对比", () => wrapper.find("[data-compare-toggle]:not([disabled])").exists());
        await wrapper.get("[data-compare-toggle]").trigger("click");
        await waitUntil("对比表", () => wrapper.find("[data-compare-row$='.存款']").exists());
        const anchors = () => wrapper.findAll("[data-band-anchor]").map((node) => [node.attributes("data-band-anchor"), node.attributes("data-band-value")]);
        const money = (): string => cells(wrapper.get("[data-compare-row$='.存款']").element);
        expect(anchors()).toEqual([["base", "1:end"], ["target", "2:end"]]);
        expect(money()).toBe("存款 −300 元 1,200 元 900 元");
        // 页头的仪带同时写基准那一侧与差额。
        const gauge = (): string => cells(wrapper.get("[data-telemetry-cell='panel.存款']").element);
        await waitUntil("仪带叠着基准", () => wrapper.find("[data-telemetry-cell='panel.存款'][data-changed]").exists());
        expect(gauge()).toContain("1,200");
        expect(gauge()).toContain("−300");
        // 只看有变动的：别的行不出。
        expect(wrapper.findAll("[data-compare-row]")).toHaveLength(1);

        await wrapper.get("[data-band-value='initial']").trigger("click");
        await waitUntil("基准换成最初", () => money() === "存款 −100 元 1,000 元 900 元");
        expect(anchors()).toEqual([["base", "initial"], ["target", "2:end"]]);
        expect(state.position).toBeNull();

        await wrapper.get("[data-compare-row$='.存款'] button[data-value]").trigger("click");
        await waitUntil("抽屉里的来历", () => document.body.querySelectorAll("[data-edit-drawer] [data-origin-row]").length === 3);
        expect(document.body.querySelector("[data-drawer-title]")?.textContent).toBe("存款");

        await wrapper.get("[data-compare-exit]").trigger("click");
        await waitUntil("回到总览", () => !wrapper.find("[data-entry-compare]").exists());
        expect(wrapper.findAll("[data-timeline-band] [data-band-index]").map((radio) => radio.attributes("aria-checked"))).toEqual(["false", "false", "true"]);
    });

    it("点值才读来历：从新到旧，估计的依据写“估计”，初值在最后；再点收起", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300, {kind: "estimate", note: "书大概三百"})]);

        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("文字里的值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        expect(originOpen()).toBe(false);
        await wrapper.get("[data-entry-text] [data-value]").trigger("click");
        await waitUntil("来历", () => originRows(wrapper).length === 3);
        expect(originRows(wrapper)).toEqual([
            "第 2 章 −300 900 元 买了书 书大概三百 估计 改这一笔",
            "第 1 章 +200 1,200 元 领了工资 作者给的 改这一笔",
            "最初 1,000 元",
        ]);
        expect(document.body.querySelector("[data-origin-row] [data-basis='estimate']")?.textContent).toBe("估计");
        // 再点同一个值：关上（在锚点上按下不算点外面，点击照常切换）。
        await wrapper.get("[data-entry-text] [data-value]").trigger("click");
        await waitUntil("关上", () => !originOpen());
    });

    it("展开着来历时：别处发布以后按已读的步数重读；换位置以后来历跟着换；换位置期间不出加载占位", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists() && valueText(wrapper) === "900");
        await wrapper.get("[data-entry-text] [data-value]").trigger("click");
        await waitUntil("来历", () => originRows(wrapper).length === 3);

        await publish(other.canon, [change(id, "2", "又买了笔", -50)]);
        await waitUntil("来历跟着更新", () => originRows(wrapper).length === 4);
        expect(originRows(wrapper)[0]).toBe("第 2 章 −50 850 元 又买了笔 作者给的 改这一笔");

        const seen: string[] = [];
        const observer = new MutationObserver(() => seen.push(wrapper.text()));
        observer.observe(wrapper.element, {subtree: true, childList: true, characterData: true});
        cleanups.push(() => observer.disconnect());
        state.position = "1:end";
        await waitUntil("值与来历都换成第 1 章末尾的", () => valueText(wrapper) === "1,200" && originRows(wrapper).length === 2);
        expect(originRows(wrapper)).toEqual(["第 1 章 +200 1,200 元 领了工资 作者给的 改这一笔", "最初 1,000 元"]);
        expect(seen.some((shown) => shown.includes("读取中"))).toBe(false);
    });

    it("标签标题与面包屑写缺省位置上的名字：换位置看到别的名字时，标题不跟着变", async () => {
        const {other, page, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const renamed = `tmp:${nextId()}`;
        await publish(other.canon, [{ref: {kind: "change", id: renamed}, after: {id: renamed, booked: true, text: "改了名", at: keyOf("2", 1), told: [{source: "outline", chapter: "2", anchor: "测试"}], involves: [id], status: "active", by: {kind: "author"}, patches: [{op: "set", at: {entry: id, path: "entry.name"}, value: "星瑕（新名）"}]} satisfies StoryChangeDraft}]);
        const {wrapper, state} = await open(id);
        await waitUntil("缺省位置上的名字", () => wrapper.find("h1").exists() && wrapper.find("h1").text() === "星瑕（新名）");
        expect(page.title!(id)).toBe("星瑕（新名）");
        state.position = "initial";
        await waitUntil("初值的名字", () => wrapper.find("h1").text() === "星瑕");
        expect(page.title!(id)).toBe("星瑕（新名）");
        expect(page.breadcrumbs!(id)?.at(-1)?.label).toBe("星瑕（新名）");
    });

    it("来历很长时先列最近 20 步与初值一行，“再显示更早的”接着读", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, Array.from({length: 25}, (_, index) => change(id, index < 12 ? "1" : "2", `第 ${String(index + 1)} 笔`, 10)));

        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("文字里的值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await wrapper.get("[data-entry-text] [data-value]").trigger("click");
        await waitUntil("第一页", () => originRows(wrapper).length === 21);
        expect(originRows(wrapper).at(-1)).toBe("最初 1,000 元");
        expect(document.body.textContent).toContain("再显示更早的（还有 5 步）");
        const more = [...document.body.querySelectorAll<HTMLButtonElement>("[data-origin-popover] button")].find((button) => button.textContent?.trim().startsWith("再显示更早的"))!;
        more.click();
        await waitUntil("读完", () => originRows(wrapper).length === 26);
        expect(document.body.textContent).not.toContain("再显示更早的");
        // 读完以后最早那一笔的变化量按初值算出来了。
        expect(originRows(wrapper).at(-2)).toBe("第 1 章 +10 1,010 元 第 1 笔 作者给的 改这一笔");
    });

    it("标签的状态随标签：卸载再挂上还在；两个条目各有各的", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const sister = person("星瑾", {}, 50);
        const ids = await publish(other.canon, [star, sister]);
        await publish(other.canon, [change(ids[star.id]!, "1", "领了工资", 200)]);

        const first = await open(ids[star.id]!);
        await switchTab(first, "text");
        await waitUntil("值", () => first.wrapper.find("[data-entry-text] [data-value]").exists());
        first.state.position = "1:start";
        await waitUntil("换了位置", () => valueText(first.wrapper) === "1,000");
        await first.wrapper.get("[data-entry-text] [data-value]").trigger("click");
        await waitUntil("来历", () => originOpen());
        first.wrapper.unmount();

        const second = await open(ids[sister.id]!);
        await switchTab(second, "text");
        await waitUntil("星瑾的值", () => second.wrapper.find("[data-entry-text] [data-value]").exists() && valueText(second.wrapper) === "50");
        expect(second.state.position).toBeNull();

        const again = first.remount();
        await waitUntil("回来以后的值", () => again.find("[data-entry-text] [data-value]").exists() && valueText(again) === "1,000");
        await waitUntil("回来以后照记下的那一处打开", () => originOpen());
    });

    it("选着的那一章被删掉：位置回到缺省，并写一句“原来选的那一章已经不在了”；再换位置以后这句消失", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists() && valueText(wrapper) === "700");
        state.position = "1:end";
        await waitUntil("第 1 章末尾", () => valueText(wrapper) === "1,000");

        // 活页夹清单里拿掉第 1 章（宿主改章序，世界服务收到章表变了）。
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="2" title="打工"/></binder>');
        await waitUntil("回到缺省位置", () => wrapper.text().includes("原来选的那一章已经不在了"), {timeoutMs: 10_000});
        expect(state.position).toBeNull();
        expect(valueText(wrapper)).toBe("700");
        state.position = "initial";
        await waitUntil("这句消失", () => !wrapper.text().includes("原来选的那一章已经不在了"));
    });

    it("情节分页：从新到旧，写它对这个条目的改动，分页名后是总条数；数据分页用字段表", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);

        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        const tabs = () => wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""));
        await waitUntil("情节的条数", () => tabs().includes("涉及情节2"));
        // 两个以上模块时最前面是“全部模块”（一个模块一张活页卡），打开时选中它（输出 9）。
        expect(tabs()).toEqual(["全部模块2", "文字", "人物", "数值", "涉及情节2"]);
        expect(state.tab).toBeNull();
        expect(wrapper.get("[role='tab'][aria-selected='true']").text()).toContain("全部模块");
        // 数值唯一的字段已经在仪带里，总览只剩人物一节。
        expect(wrapper.findAll("[data-module-card]")).toHaveLength(1);

        await switchTab({wrapper, state}, "plot");
        await waitUntil("情节", () => wrapper.findAll("[data-change]").length === 2);
        expect(wrapper.findAll("[data-change]").map((row) => row.text().replace(/\s+/gu, ""))).toEqual(["第2章买了书存款−300", "第1章领了工资存款+200"]);

        await switchTab({wrapper, state}, "data:character");
        // 人物分页用它的专门界面（输出 49）：条目数据里没写的（性别、身份等）写“填写”。
        await waitUntil("人物的界面", () => wrapper.find("[data-character-card]").exists());
        expect(wrapper.get("[data-fact='性别']").text()).toContain("填写");
        expect(wrapper.get("[data-edit='character.性格']").text()).toContain("黑发");
        expect(wrapper.get("[data-fact='身份']").text()).toContain("填写");

        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("面板的值卡与流水", () => wrapper.find("[data-card='panel.存款']").exists() && originRows(wrapper).length === 3);
        expect(wrapper.get("[data-card='panel.存款']").text()).toContain("900 元");
    });

    it("情节分页的位置按内核给的一拍的章：先在第 1 章预叙、主序上在第 2 章讲到的那一拍写第 2 章；第 2 章开头的出场点是内核换算出的点", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const beat = (text: string, chapter: string, key: number, told: readonly [string, number][], delta: number): WriteRequest["puts"][number] => {
            const draft = {id: `tmp:${nextId()}`, booked: true, text, at: keyOf(chapter, key), told: told.map(([where, order]) => ({source: "outline" as const, chapter: where, order, anchor: "测试"})), involves: [id], status: "active" as const, by: {kind: "author" as const}, patches: [{op: "add" as const, at: {entry: id, path: "panel.存款"}, value: delta}]};
            return {ref: {kind: "change", id: draft.id}, after: draft};
        };
        // 讲述顺序：开场（第 1 章）、楔子（第 1 章，预叙）、后事（第 2 章）、楔子（第 2 章）；键依次变大，主序是开场、后事、第 2 章的楔子。
        const opening = beat("开场", "1", 1, [["1", 1]], 10);
        const wedge = beat("楔子", "2", 9, [["1", 2], ["2", 2]], 20);
        const later = beat("后事", "2", 1, [["2", 1]], 30);
        await publish(other.canon, [opening, wedge, later]);

        const {wrapper, state} = await open(id);
        await waitUntil("情节的条数", () => wrapper.findAll("[role='tab']").some((tab) => tab.text().replace(/\s+/gu, "") === "涉及情节3"));
        await switchTab({wrapper, state}, "plot");
        await waitUntil("情节", () => wrapper.findAll("[data-change]").length === 3);
        const rows = wrapper.findAll("[data-change]").map((row) => row.text().replace(/\s+/gu, ""));
        expect(rows.find((row) => row.includes("楔子"))).toMatch(/^第2章楔子/u);
        expect(rows.find((row) => row.includes("开场"))).toMatch(/^第1章开场/u);

        // 第 2 章开头：本章主序上第一条讲述所讲的拍之前（后事之前），不是第 1 章预叙那条的位置。
        const resolved = await chapterStartPoint(other.canon.call, "2");
        expect(resolved.ok && resolved.value.kind).toBe("before");
        const target = resolved.ok && resolved.value.kind === "before" ? await other.canon.call("object", {ref: {kind: "change", id: resolved.value.change}}) : null;
        expect(target !== null && target.ok && (target.value.object as {text: string}).text).toBe("后事");
    });

    it("模块分页能换着看（轻轨右端的分段）：“AI”是按“在看”读到的这个模块那一节，“原始”是初值与改过这个模块的变更；换分页回到“用户”（输出 9、54）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("数值的卡片", () => wrapper.find("[data-card='panel.存款']").exists());
        const looks = () => wrapper.findAll("[data-entry-looks] button");
        const look = async (label: "用户" | "AI" | "原始"): Promise<void> => {
            await looks().find((option) => option.text() === label)!.trigger("click");
        };

        await look("AI");
        await waitUntil("AI视图", () => wrapper.find("[data-agent-text]").exists());
        const agent = wrapper.get("[data-agent-text]").text();
        expect(agent).toContain("【数值】");
        expect(agent).toContain("- 存款 = 900");
        // 只有这个模块：人物那一节不在这里。
        expect(agent).not.toContain("性格");
        expect(wrapper.get("[data-agent-view]").text()).toContain("在看：第 2 章末尾");

        await look("原始");
        await waitUntil("原始视图", () => wrapper.find("[data-raw-changes]").exists() && wrapper.get("[data-raw-changes]").text().includes("剧情变更（2 条）"));
        expect(wrapper.get("[data-raw-initial]").text()).toContain("1000");
        expect(wrapper.get("[data-raw-changes]").text()).toContain("领了工资");
        expect(wrapper.get("[data-raw-changes]").text()).toContain("买了书");

        // 换到人物分页回到“用户”；人物模块没有剧情变更改过。
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物的卡片", () => wrapper.find("[data-character-card]").exists());
        expect(wrapper.find("[data-raw-view]").exists()).toBe(false);
        await look("原始");
        await waitUntil("人物的原始数据", () => wrapper.find("[data-raw-changes]").exists() && wrapper.get("[data-raw-changes]").text().includes("没有剧情变更改过这个模块"));
        expect(wrapper.get("[data-raw-initial]").text()).toContain("黑发");
    });

    it("人物条目：种类登记的默认模块排在“文字”前面、打开时先看“全部模块”；条目属性里适用于人物的排在前面，有人物的模板，一次加几个模块是一条修订，取消勾选是去掉（输出 9、38、41）", async () => {
        // 一个不写适用种类的类型，id 排在内置的前面：没有按种类排时它会是下拉里的第一项。
        const badge: PluginDefinition = {id: "a.test", entries: [], contributions: [{capability: CANON_COMPONENTS_POINT, id: "a.test.badge", declaration: {label: "徽章", namespace: "badge", version: 1, fields: [{id: "图案", label: "图案", kind: "text"}]}}]};
        const {other, open} = await setup([badge]);
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        const tabs = () => wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""));
        // 作品里还没有剧情变更：没有“情节”（输出 9）。
        await waitUntil("分页", () => tabs().includes("文字") && tabs().includes("数值"));
        expect(tabs()).toEqual(["全部模块2", "人物", "关系", "文字", "数值"]);
        // 分页图标（名字前的第一个图标，后面的是看法菜单的箭头）取类型声明的 `icon`：人物、数值各是自己的图标。
        const iconOf = (name: string): string | undefined => [...(wrapper.findAll("[role='tab']").find((tab) => tab.text().replace(/\s+/gu, "") === name)?.element.querySelector("[class*='i-lucide-']")?.classList ?? [])].find((name) => name.startsWith("i-lucide-"));
        expect([iconOf("人物"), iconOf("数值")]).toEqual(["i-lucide-user-round", "i-lucide-gauge"]);
        const selected = (): string => wrapper.find("[role='tab'][aria-selected='true']").exists() ? wrapper.get("[role='tab'][aria-selected='true']").text().replace(/\s+/gu, "") : "";
        await waitUntil("先看全部模块", () => selected() === "全部模块2");

        // “＋”里能加的：适用于人物的（形象、境界、技能、物品栏、关系，按类型登记的先后）在前，其余（徽章、物品、组织、地点、物种，同样按类型登记的先后）接在后面。
        const addable = () => (wrapper.findComponent(EntryPage).props("addable") as readonly {label: string}[]).map((item) => item.label);
        await waitUntil("能加的模块", () => addable().includes("徽章"));
        expect(addable()).toEqual(["物品栏", "形象", "境界", "关系", "技能", "徽章", "物品", "组织", "地点", "物种"]);
        // 点“＋”开条目属性，焦点在模块一栏的搜索框：登记了的全部类型，按登记它的插件分组（别的插件的徽章归“插件”），标出条目上已经有的；
        // 人物的三个模板（输出 41）。
        const body = new DOMWrapper(document.body);
        const dialog = () => wrapper.findComponent(EntryPropertiesDialog);
        const listed = () => new Map((dialog().props("items") as readonly ChecklistItem[]).map((entry) => [entry.label, `${entry.group}${entry.present ? " 已有" : ""}${entry.kinds.includes("人物") ? " 适用" : ""}`]));
        const opened = () => body.find("[data-entry-properties]").exists();
        (wrapper.get("[data-add-component]").element as HTMLElement).focus();
        await wrapper.get("[data-add-component]").trigger("click");
        await waitUntil("条目属性", opened);
        await waitUntil("对话框的各项", () => listed().has("徽章"));
        expect(["人物", "形象", "数值", "徽章"].map((label) => listed().get(label))).toEqual(["canon 已有 适用", "canon 适用", "canon 已有 适用", "other"]);
        await waitUntil("焦点在模块的搜索框", () => document.activeElement === body.find("[data-component-checklist] input").element);
        expect(body.findAll("[data-checklist-presets] button").map((button) => button.text())).toEqual(["龙套", "基本", "主要角色"]);
        expect(body.get("[data-entry-properties-save]").attributes("disabled")).toBeDefined();
        // 写入被拒（打开以后别处已经加上了其中一个模块，这一页还没读到）：整批不收，按被拒的那一项（这里是第二项）指名，对话框不关、
        // 原因写在状态行。界面上已有的勾不上，这里直接交给宿主一份草稿。
        const draftNow = () => dialog().props("draft") as PropertiesDraft;
        dialog().vm.$emit("update:draft", {...draftNow(), adding: ["a.test.badge", "nbook.canon.panel"]});
        await waitUntil("能保存", () => body.get("[data-entry-properties-save]").attributes("disabled") === undefined);
        await body.get("[data-entry-properties-save]").trigger("click");
        await waitUntil("指名的失败", () => document.body.querySelector("[role='dialog']")?.textContent?.includes("“数值”模块已经加上了") === true);
        expect(opened()).toBe(true);
        expect(tabs()).toEqual(["全部模块2", "人物", "关系", "文字", "数值"]);
        // 开着的时候写不了了（换到算上计划）：对话框关上；回来再开，勾选清空。
        state.planned = true;
        await waitUntil("写不了时关上", () => !opened());
        state.planned = false;
        await waitUntil("“＋”能点", () => wrapper.find("[data-add-component]:not([disabled])").exists());
        (wrapper.get("[data-add-component]").element as HTMLElement).focus();
        await wrapper.get("[data-add-component]").trigger("click");
        await waitUntil("条目属性", opened);
        expect(draftNow().adding).toEqual([]);
        // 勾形象、徽章与技能、物品栏、关系：行尾写“将添加”，页脚汇总；保存是一次写入、一条修订，关上以后切到先勾的形象，焦点回到“＋”。
        for (const type of ["nbook.canon.look", "a.test.badge", "nbook.canon.skill", "nbook.canon.bag", "nbook.canon.rel"]) await body.get(`[data-checklist-item='${type}']`).trigger("click");
        expect(body.get("[data-checklist-item='nbook.canon.look'] [data-mark]").text()).toBe("将添加");
        expect(body.get("[data-entry-properties-summary]").text()).toBe("加上 形象、徽章、技能、物品栏、关系");
        await body.get("[data-entry-properties-save]").trigger("click");
        await waitUntil("切到形象", () => wrapper.find("[role='tab'][aria-selected='true']").exists() && wrapper.get("[role='tab'][aria-selected='true']").text() === "形象");
        expect(tabs()).toEqual(["全部模块7", "人物", "关系", "形象", "文字", "数值", "徽章", "物品栏", "技能"]);
        await waitUntil("对话框关上", () => !opened());
        expect(wrapper.get("[data-notice-bar]").text()).toContain("加上“形象”、“徽章”、“技能”、“物品栏”和“关系”这几个模块");
        await waitUntil("焦点回到“＋”", () => document.activeElement === wrapper.get("[data-add-component]").element);
        // 在形象分页上开条目属性，取消勾选形象（行尾“将去掉”）、种类改成“主角”：一次写入、一条修订，标题写“改某某的条目属性”，
        // 形象分页没了，回到第一个分页，页头的种类变了。
        await wrapper.get("[data-add-component]").trigger("click");
        await waitUntil("条目属性", opened);
        await body.get("[data-checklist-item='nbook.canon.look']").trigger("click");
        expect(body.get("[data-checklist-item='nbook.canon.look'] [data-mark]").text()).toBe("将去掉");
        expect(draftNow().removing).toEqual(["nbook.canon.look"]);
        dialog().vm.$emit("update:draft", {...draftNow(), place: {...draftNow().place, kind: "主角"}});
        await waitUntil("汇总", () => body.get("[data-entry-properties-summary]").text() === "种类改成“主角”；去掉 形象（数据会保留，可以再加回来）");
        await body.get("[data-entry-properties-save]").trigger("click");
        await waitUntil("形象分页没了", () => !tabs().includes("形象"));
        await waitUntil("回到第一个分页", () => selected().startsWith("全部模块"));
        await waitUntil("提示写改了条目属性", () => wrapper.get("[data-notice-bar]").text().includes("改星瑕的条目属性"));
        await waitUntil("页头的种类", () => wrapper.get("[data-entry-fact='kind']").text() === "主角");

        // 种类不是人物的条目：分页照旧，文字在前。
        const item = person("魔杖", {type: "物品"});
        const itemId = (await publish(other.canon, [item]))[item.id]!;
        const other2 = await open(itemId);
        const tabs2 = () => other2.wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""));
        await waitUntil("物品的分页", () => tabs2().includes("文字") && tabs2().includes("数值"));
        expect(tabs2()).toEqual(["全部模块2", "文字", "人物", "数值"]);
    });

    it("只有一个模块的条目没有“全部模块”：有主文字时打开选“文字”，没有主文字时选那个模块（输出 9）", async () => {
        const {other, open} = await setup();
        const single = (name: string, text: boolean): ReturnType<typeof person> => {
            const draft = person(name);
            delete draft.init.data.panel;
            if (!text) draft.init.text = [];
            return draft;
        };
        const written = single("有字", true);
        const blank = single("没字", false);
        const ids = await publish(other.canon, [written, blank]);
        for (const [id, expected] of [[ids[written.id]!, "文字"], [ids[blank.id]!, "人物"]] as const) {
            const {wrapper} = await open(id);
            await waitUntil(`选中${expected}`, () => wrapper.find("[role='tab'][aria-selected='true']").exists() && wrapper.get("[role='tab'][aria-selected='true']").text() === expected);
            expect(wrapper.findAll("[role='tab']").map((tab) => tab.text())).toEqual(["文字", "人物"]);
        }
    });

    it("人物条目有没提交的主文字稿时，打开页面选“文字”、直接在编辑里（输出 9、45）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const sourceArea = (wrapper: ReturnType<typeof mount>): HTMLTextAreaElement | null => (wrapper.element as Element).querySelector<HTMLTextAreaElement>("[data-text-source] textarea");
        const first = await open(id);
        await switchTab(first, "text");
        await waitUntil("“编辑”", () => first.wrapper.find("[data-text-edit]").exists());
        await first.wrapper.get("[data-text-edit]").trigger("click");
        await waitUntil("编辑视图", () => sourceArea(first.wrapper) !== null);
        const area = sourceArea(first.wrapper)!;
        area.value = "还没写完的一段";
        area.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("有稿", () => first.wrapper.find("[data-text-discard]").exists());
        first.wrapper.unmount();

        // 新开一个标签（没选过分页）：缺省是“全部模块”，但有稿时先看文字。
        const second = await open(id);
        await waitUntil("选中文字、在编辑里", () => second.wrapper.find("[role='tab'][aria-selected='true']").exists() && second.wrapper.get("[role='tab'][aria-selected='true']").text() === "文字" && sourceArea(second.wrapper)?.value === "还没写完的一段");
        expect(second.state.tab).toBe("text");
    });

    it("别处发布以后原地更新，不出加载占位；找不到、已删除、未出场", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const late = person("彗", {appears: await startOf(other.canon, "2")});
        const ids = await publish(other.canon, [star, late]);
        const id = ids[star.id]!;

        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists() && valueText(wrapper) === "1,000");
        // 记下更新期间每一次 DOM 变化后的文字：重读期间不该有一刻是加载占位。
        const seen: string[] = [];
        const observer = new MutationObserver(() => seen.push(wrapper.text()));
        observer.observe(wrapper.element, {subtree: true, childList: true, characterData: true});
        cleanups.push(() => observer.disconnect());
        await publish(other.canon, [change(id, "2", "买了书", -300)]);
        await waitUntil("原地更新", () => valueText(wrapper) === "700");
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.some((shown) => shown.includes("读取中"))).toBe(false);

        const missing = await open("e:nothing");
        await waitUntil("找不到", () => missing.wrapper.text().includes("找不到这个条目"));

        const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
        if (!stored.ok) throw new Error(JSON.stringify(stored.failure));
        await publish(other.canon, [{ref: {kind: "entry", id}, after: {...(stored.value.object as Entry), deleted: true}}]);
        await waitUntil("已删除", () => wrapper.text().includes("这个条目已删除"));
        expect(wrapper.find("h1").text()).toBe("星瑕");

        const unappeared = await open(ids[late.id]!);
        unappeared.state.position = "1:end";
        // 章标题来自章节文件名（活页夹约定），这里没有章节文件，所以只有序号。
        await waitUntil("未出场", () => unappeared.wrapper.text().includes("这时还没出场"));
    });

    it("项目实例停止：页面顶上有“世界已断开”，内容留着", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await venue!.endProject();
        await waitUntil("状态槽", () => wrapper.text().includes("世界已断开"), {timeoutMs: 10_000});
        expect(wrapper.find("[data-entry-text] [data-value]").exists()).toBe(true);
    });

    it("条目页挂上时设定树选中它的条目：开了星瑕又开星瑾，切回星瑕的标签，选中的是星瑕", async () => {
        const {other, open, tree} = await setup();
        const star = person("星瑕");
        const sister = person("星瑾");
        const ids = await publish(other.canon, [star, sister]);
        const view = await tree();
        // “人物”分组首次打开默认展开，直接能看到星瑕与星瑾。
        await waitUntil("条目出现", () => view.find(`[data-tree-id="${ids[sister.id]!}"]`).exists());
        const selected = (id: string) => view.get(`[data-tree-id="${id}"]`).attributes("aria-selected") === "true";

        // 编辑器只挂活动标签：开星瑾的页时星瑕的页卸载，切回来再挂上。
        const starPage = await open(ids[star.id]!);
        await waitUntil("选中星瑕", () => selected(ids[star.id]!));
        starPage.wrapper.unmount();
        const sisterPage = await open(ids[sister.id]!);
        await waitUntil("选中星瑾", () => selected(ids[sister.id]!) && !selected(ids[star.id]!));
        sisterPage.wrapper.unmount();
        starPage.remount();
        await waitUntil("切回星瑕", () => selected(ids[star.id]!) && !selected(ids[sister.id]!));
    });
});

describe("读取次数", () => {
    it("条目页开着、树展开两层时，别处一次发布引起的读取：每个在用的读取重读一次", async () => {
        venue = await canonNodeWorld(tmp);
        const mine = await venue.window("mine");
        const other = await venue.window("other");
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [person("哥哥", {parent: id})]);

        const counted = countedClient(mine.canon);
        const world = createCanonWorld(counted.client);
        cleanups.push(() => world.dispose());
        const page = createEntryPage({drafts: createTextDrafts({storage: null, world: () => world, call: counted.client.call}), world: () => world, fetchOrigins: originsFetcher((input) => counted.client.call("origins", input)), call: counted.client.call, notices: createNotices(), revert: createRevertRequests(), execute: () => undefined, entriesView: "nbook.canon.entries"});
        const component = await page.load();
        const state = entriesViewState();
        state.expanded.value = ["folder:人物", id];
        const tree = mount(createEntriesViewHost(EntryTree, {world, state, open: () => undefined}), {global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => tree.unmount());
        const entry = mount(component, {props: {context: {recent: [], arg: id, state: reactive({...page.initialState!(id), tab: "text"})}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => entry.unmount());
        await waitUntil("树与条目页", () => tree.text().includes("哥哥") && entry.find("[data-entry-text] [data-value]").exists() && valueText(entry) === "1,000");

        const before = counted.calls.length;
        await publish(other.canon, [change(id, "2", "买了书", -300)]);
        await waitUntil("条目页更新", () => valueText(entry) === "700");
        const reads = counted.calls.slice(before).map((call) => call.method).sort();
        // 树两层、条目页的章表、登记的类型、条目、渲染、情节第一页、作品里有没有计划（时间点的勾选项，输出 7）、有没有剧情变更
        // （“情节”出不出，输出 9）、时光书签带的节点（涉及这个条目的全部变更），加上读取层自己的 status：每个一次，不多读。
        // 字段旁“改过”标记写的位置要读那一拍（`object`，按用到的变更 id 惰性读）：别处发布后最近一次改动换了，读它一次。
        expect(reads).toEqual(["changes", "changes", "changes", "changes", "chapters", "components", "entry", "object", "render", "status", "tree", "tree"]);
    });

    it("换过的读取不再占着：换到读过的位置、离开文字分页以后，一次发布只重读在用的", async () => {
        venue = await canonNodeWorld(tmp);
        const mine = await venue.window("mine");
        const other = await venue.window("other");
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const counted = countedClient(mine.canon);
        const world = createCanonWorld(counted.client);
        cleanups.push(() => world.dispose());
        const page = createEntryPage({drafts: createTextDrafts({storage: null, world: () => world, call: counted.client.call}), world: () => world, fetchOrigins: originsFetcher((input) => counted.client.call("origins", input)), call: counted.client.call, notices: createNotices(), revert: createRevertRequests(), execute: () => undefined, entriesView: "nbook.canon.entries"});
        const component = await page.load();
        const state = reactive({...page.initialState!(id), tab: "text" as string | null});
        const entry = mount(component, {props: {context: {recent: [], arg: id, state}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => entry.unmount());
        await waitUntil("值", () => entry.find("[data-entry-text] [data-value]").exists() && valueText(entry) === "1,000");

        // 缺省位置 → 第 1 章开头 → 回到缺省（读取层里还留着结果，一换上就读到了）；再离开文字分页。
        state.position = "1:start";
        await waitUntil("第 1 章开头读到", () => counted.calls.some((call) => call.method === "entry" && JSON.stringify(call.input).includes('"edge":"start"')));
        await waitUntil("第 1 章开头显示出来", () => entry.find("[data-entry-text] [data-value]").exists());
        state.position = null;
        await switchTab({wrapper: entry, state}, "data:panel");
        // 面板分页画它的版式（`<PanelBoard />`；这一页没接标签登记表，视图标签写描述）。
        await waitUntil("面板分页的版式", () => entry.find("[role='tabpanel'] [data-chip-tag='PanelBoard']").exists());

        const before = counted.calls.length;
        await publish(other.canon, [change(id, "2", "买了书", -300)]);
        const tracked = () => counted.calls.slice(before).filter((call) => call.method === "entry" || call.method === "render" || call.method === "layout");
        await waitUntil("在用的读取重读了", () => tracked().some((call) => call.method === "entry") && tracked().some((call) => call.method === "layout"));
        // 在用的是条目与面板的版式；文字分页的渲染已经不在用，不重读。
        expect(tracked().map((call) => call.method).sort()).toEqual(["entry", "layout"]);
        expect(JSON.stringify(tracked().find((call) => call.method === "entry")!.input)).toContain('"edge":"end"');
    });
});

describe("写入", () => {
    /** 点一个字段的“改”，等确认条出来。 */
    /** 改一个值：通用字段表出页面顶上的确认条，人物、形象的专门界面在值下方的浮层里就地改（输出 51）；两处里面是同一份输入与预览。 */
    const EDITOR = "[data-confirm-bar], [data-inline-editor]";
    /** 整个页面，含传送到 body 末尾的浮层：就地改的编辑器在锚在值下方的浮层里（输出 51），挂载的组件里找不到。 */
    const everywhere = () => new DOMWrapper(document.body);
    const startEdit = async (wrapper: ReturnType<typeof mount>, path: string) => {
        await waitUntil(`${path} 的“改”`, () => wrapper.find(`[data-edit="${path}"]`).exists());
        await wrapper.get(`[data-edit="${path}"]`).trigger("click");
        await waitUntil("确认条或就地改", () => everywhere().find(EDITOR).exists());
        return everywhere().get(EDITOR);
    };
    const buttonByText = (wrapper: ReturnType<typeof mount> | DOMWrapper<Element>, label: string) => wrapper.findAll("button").find((button) => button.text() === label);

    it("改一个只在初值设过的字段：二选一写“从最初起”，没有别的变化时不写预览；保存后值变了、顶上有提示、焦点回到“改”；按计划时“改”不可用", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:character");

        const bar = await startEdit(wrapper, "character.性格");
        expect(document.activeElement?.tagName).toBe("TEXTAREA");
        await bar.get("textarea").setValue("银发");
        await waitUntil("预览", () => everywhere().find("[data-previewed]").exists());
        // 二选一写落点（输出 16）：只在最初设过的值，改设定是“从最初起”；没有别的变化时不写预览那一行。
        expect(everywhere().get("[data-edit-intent]").text()).toContain("从最初起");
        expect(everywhere().find("[data-edit-impact]").exists()).toBe(false);
        await buttonByText(everywhere(), "保存")!.trigger("click");
        await waitUntil("值变了", () => wrapper.get("[data-edit='character.性格']").text().includes("银发"));
        await waitUntil("编辑收起", () => !everywhere().find(EDITOR).exists());
        expect(wrapper.get("[data-notice-bar]").text()).toContain("改性格");
        // 提示写出这次写回的位置：只在初值设过的字段，改的是最初的值（输出 18）。
        expect(wrapper.get("[data-notice-where]").text()).toBe("记在最初");
        await waitUntil("焦点回到“改”", () => document.activeElement?.getAttribute("data-edit") === "character.性格");

        // 取消与 Escape 一样收起编辑，焦点也回到那个值，不掉到页面外（输出 16、51，验收 11）。
        await startEdit(wrapper, "character.性格");
        await buttonByText(everywhere(), "取消")!.trigger("click");
        await waitUntil("取消以后", () => !everywhere().find(EDITOR).exists() && document.activeElement?.getAttribute("data-edit") === "character.性格");
        const again = await startEdit(wrapper, "character.性格");
        await again.get("textarea").trigger("keydown", {key: "Escape"});
        await waitUntil("Escape 以后", () => !everywhere().find(EDITOR).exists() && document.activeElement?.getAttribute("data-edit") === "character.性格");

        state.planned = true;
        await waitUntil("按计划时不可用", () => wrapper.get("[data-edit='character.性格']").attributes("disabled") !== undefined);
        expect(wrapper.get("[data-edit='character.性格']").attributes("title")).toBe("先不算还没发生的情节");
    });

    it("全部模块：一个模块一节，已经在仪带里的数值不再列一遍；点里面的值在右侧抽屉里看来历，“改这个值”在抽屉里改、保存后抽屉留着、来历跟着变；里面的“改”直接在抽屉里改；关闭后焦点回到原处；“单独看”切到模块的分页", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        // 数值只有存款一个字段，已经在页头的仪带上：总览里只剩人物一节。
        await waitUntil("人物一节", () => wrapper.findAll("[data-module-card]").length === 1 && wrapper.find("[data-telemetry-cell='panel.存款']").exists());
        const card = (namespace: string) => wrapper.get(`[data-module-card='${namespace}']`);
        expect(wrapper.findAll("[data-module-card] h2").map((title) => title.text())).toEqual(["人物"]);
        const key = `${id}|character.性格`;
        await waitUntil("人物卡里的性格", () => card("character").find(`[data-value='${key}']`).exists());
        await card("character").get(`[data-value='${key}']`).trigger("click");
        const drawer = () => document.body.querySelector<HTMLElement>("[data-edit-drawer]");
        // 抽屉传送到 body，不在条目页里：卡片的版面不让位。
        expect(wrapper.find("[data-edit-drawer]").exists()).toBe(false);
        await waitUntil("抽屉里的来历", () => drawer()?.querySelectorAll("[data-origin-row]").length === 1);
        expect(drawer()!.querySelector("[data-drawer-title]")?.textContent).toBe("性格");
        expect(drawer()!.querySelector("[data-drawer-value]")?.textContent).toContain("黑发");

        await everywhere().get("[data-drawer-value] [data-edit='character.性格']").trigger("click");
        await waitUntil("抽屉里的编辑", () => everywhere().find("[data-confirm-drawer] textarea").exists());
        await everywhere().get("[data-confirm-drawer] textarea").setValue("银发");
        await waitUntil("预览", () => everywhere().find("[data-confirm-drawer][data-previewed]").exists());
        expect(drawer()!.querySelector("[data-drawer-dirty]")).not.toBeNull();
        // 意图与“发生了什么”在同一处，预览槽写着写到哪里、旧值与新值。
        expect(everywhere().get("[data-confirm-well]").find("[data-edit-intent]").exists()).toBe(true);
        expect(everywhere().get("[data-edit-change] del").text()).toContain("黑发");
        expect(everywhere().get("[data-edit-change] ins").text()).toBe("银发");
        await buttonByText(everywhere(), "保存")!.trigger("click");
        // 缺省的意图是改设定（从最初起）：改的是初值，来历仍是一步，写着新值。
        await waitUntil("存好以后回到来历", () => !everywhere().find("[data-confirm-drawer]").exists() && drawer()?.querySelector("[data-drawer-value]")?.textContent?.includes("银发") === true);
        expect(drawer()!.querySelectorAll("[data-origin-row]").length).toBe(1);
        expect(drawer()!.querySelector("[data-origin-row]")?.textContent).toContain("银发");

        await everywhere().get("[data-drawer-close]").trigger("click");
        await waitUntil("抽屉收起、焦点回到值", () => drawer() === null && state.origin === null && document.activeElement?.getAttribute("data-value") === key);

        // 卡里专门界面的值（人物的短资料）：点了直接在抽屉里改，不在卡里展开；取消以后抽屉收起、焦点回到它。
        await card("character").get("[data-edit='character.身份']").trigger("click");
        await waitUntil("抽屉里改身份", () => everywhere().find("[data-confirm-drawer]").exists() && drawer()?.querySelector("[data-drawer-title]")?.textContent === "身份");
        expect(wrapper.find("[data-inline-editor]").exists()).toBe(false);
        await buttonByText(everywhere(), "取消")!.trigger("click");
        await waitUntil("取消以后", () => drawer() === null && document.activeElement?.getAttribute("data-edit") === "character.身份");

        // 仪带的一格：直接在抽屉里改，取消以后焦点回到它。
        await wrapper.get("[data-telemetry-cell='panel.存款']").trigger("click");
        await waitUntil("抽屉里改存款", () => drawer()?.querySelector("[data-drawer-title]")?.textContent === "存款" && everywhere().find("[data-confirm-drawer]").exists());
        await buttonByText(everywhere(), "取消")!.trigger("click");
        await waitUntil("取消以后", () => drawer() === null && document.activeElement?.getAttribute("data-telemetry-cell") === "panel.存款");

        await card("character").get("[data-module-card-focus]").trigger("click");
        expect(state.tab).toBe("data:character");
    });

    it("确认条开着时换了时间点：预览按新的位置重取，保存后的提示写新的那一章", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:character");
        state.position = "1:end";
        const bar = await startEdit(wrapper, "character.性格");
        await bar.get("textarea").setValue("银发");
        state.edit = {...state.edit!, intent: "story"};
        await waitUntil("预览", () => everywhere().find("[data-previewed]").exists() && everywhere().get("[data-edit-intent]").text().includes("从第 1 章起"));
        state.position = "2:end";
        // 换了位置：二选一跟着写新的那一章，预览作废、按新的位置重取（重取回来之前保存不可用）。
        await waitUntil("新的预览", () => everywhere().get("[data-edit-intent]").text().includes("从第 2 章起") && everywhere().find("[data-previewed]").exists());
        await buttonByText(everywhere(), "保存")!.trigger("click");
        await waitUntil("提示", () => wrapper.find("[data-notice-where]").exists());
        expect(wrapper.get("[data-notice-where]").text()).toBe("记在第 2 章");
    });

    it("二选一写落点：值来自哪一章就写“从第 N 章起”，同一章时写“改第 N 章那一笔 | 第 N 章里又变了”；剧情里变了写的“发生了什么”是修订标题与情节里那一条的文字，不填写“性格变成 新值”", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:character");
        const segments = () => everywhere().get("[data-edit-intent]").findAll("button").map((button) => button.text());
        const saveStory = async (position: string, value: string, note: string): Promise<void> => {
            state.position = position;
            const bar = await startEdit(wrapper, "character.性格");
            await bar.get("textarea").setValue(value);
            await everywhere().get("[data-edit-intent]").findAll("button")[1]!.trigger("click");
            await waitUntil("发生了什么", () => everywhere().find("[data-edit-note] input").exists());
            if (note !== "") await everywhere().get("[data-edit-note] input").setValue(note);
            await waitUntil("预览", () => everywhere().find("[data-previewed]").exists());
            await buttonByText(everywhere(), "保存")!.trigger("click");
            await waitUntil("编辑收起", () => !everywhere().find(EDITOR).exists());
        };

        // 只在最初设过：从最初起 | 从第 1 章起。剧情里变了、写一句发生了什么：提示写这句话。
        state.position = "1:end";
        await startEdit(wrapper, "character.性格");
        expect(segments()).toEqual(["从最初起", "从第 1 章起"]);
        await buttonByText(everywhere(), "取消")!.trigger("click");
        await saveStory("1:end", "嘴硬心软", "开始照顾妹妹");
        await waitUntil("提示", () => wrapper.find("[data-notice-bar]").exists());
        expect(wrapper.get("[data-notice-bar]").text()).toContain("开始照顾妹妹");

        // 值来自第 1 章：在第 2 章改，改设定写“从第 1 章起”；在第 1 章改，两项写那一笔与又变了。
        state.position = "2:end";
        await startEdit(wrapper, "character.性格");
        // 换了位置以后条目按新的位置重读，读回来之前二选一按手上的值写；等它读回来。
        await waitUntil("从第 1 章起", () => JSON.stringify(segments()) === JSON.stringify(["从第 1 章起", "从第 2 章起"]));
        await buttonByText(everywhere(), "取消")!.trigger("click");
        state.position = "1:end";
        await startEdit(wrapper, "character.性格");
        await waitUntil("同一章", () => JSON.stringify(segments()) === JSON.stringify(["改第 1 章那一笔", "第 1 章里又变了"]));
        await buttonByText(everywhere(), "取消")!.trigger("click");

        // 不填发生了什么：标题与情节里那一条写“性格变成 新值”。
        await saveStory("2:end", "温柔", "");
        await waitUntil("提示", () => wrapper.find("[data-notice-bar]").exists() && wrapper.get("[data-notice-bar]").text().includes("性格变成 温柔"));
        await switchTab({wrapper, state}, "plot");
        await waitUntil("情节", () => wrapper.findAll("[data-change]").length === 2);
        expect(wrapper.findAll("[data-change]").map((row) => row.text().replace(/\s+/gu, ""))).toEqual([expect.stringContaining("性格变成温柔"), expect.stringContaining("开始照顾妹妹")]);

    });

    it("值来自核对点（语义档的起点）：改设定写不回核对点，二选一退回“改设定”，同一章也不写“那一笔”", async () => {
        const {other, open} = await setup();
        const moon = person("月影");
        const panel = moon.init.data.panel as {fields: Record<string, unknown>; declared: unknown[]};
        panel.fields.好感 = 10;
        panel.declared.push({id: "好感", label: "好感", kind: "number", precision: "semantic"});
        const id = (await publish(other.canon, [moon]))[moon.id]!;
        const checkId = `tmp:${nextId()}`;
        await publish(other.canon, [{ref: {kind: "check", id: checkId}, after: {id: checkId, at: {entry: id, path: "panel.好感"}, value: 50, told: {source: "note", quote: "好感 50"}, place: await startOf(other.canon, "1")}}]);
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:panel");
        state.position = "1:end";
        const segments = () => everywhere().get("[data-edit-intent]").findAll("button").map((button) => button.text());
        await startEdit(wrapper, "panel.好感");
        await waitUntil("核对点来的值", () => JSON.stringify(segments()) === JSON.stringify(["改设定", "从第 1 章起"]));
    });

    it("页头改名、改简介：点名字本身在原处出浮层（与短项同一种），不出确认条；保存后页头换了名字、有提示，焦点回到名字", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        const editorOf = (path: string): Element | null => document.body.querySelector(`[data-field-editor="${path}"]`);
        const fill = (path: string, value: string): void => {
            const field = editorOf(path)!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
            field.value = value;
            field.dispatchEvent(new Event("input", {bubbles: true}));
        };
        const save = (path: string): void => [...editorOf(path)!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "保存")!.click();

        await waitUntil("名字按钮", () => wrapper.find("[data-edit='entry.name']").exists());
        await wrapper.get("[data-edit='entry.name']").trigger("click");
        await waitUntil("浮层里的编辑器", () => editorOf("entry.name") !== null);
        expect(new DOMWrapper(document.body).find("[data-confirm-bar]").exists()).toBe(false);
        fill("entry.name", "夜王");
        await waitUntil("预览", () => editorOf("entry.name")?.querySelector("[data-previewed]") != null);
        save("entry.name");
        await waitUntil("名字变了", () => wrapper.get("h1").text() === "夜王");
        expect(wrapper.get("[data-notice-bar]").text()).toContain("改名字");
        await waitUntil("焦点回到名字", () => document.activeElement?.getAttribute("data-edit") === "entry.name");

        await wrapper.get("[data-edit='entry.summary']").trigger("click");
        await waitUntil("简介的编辑器", () => editorOf("entry.summary") !== null);
        fill("entry.summary", "第三魔法学院一年级");
        await waitUntil("预览", () => editorOf("entry.summary")?.querySelector("[data-previewed]") != null);
        save("entry.summary");
        await waitUntil("简介", () => wrapper.get("[data-edit='entry.summary']").text() === "第三魔法学院一年级");
    });

    it("改名（输出 38）：只剩空格时写原因、不能保存；与同类的条目重名时先提示、能打开那一个，再按一次“仍然改名”才存", async () => {
        const {other, open} = await setup();
        const [star, night] = [person("星瑕", {type: "人物"}), person("夜王", {type: "人物"})];
        const id = (await publish(other.canon, [star, night]))[star.id]!;
        const {wrapper} = await open(id);
        const editor = (): HTMLElement | null => document.body.querySelector("[data-field-editor='entry.name']");
        const fill = (value: string): void => {
            const field = editor()!.querySelector<HTMLInputElement>("input, textarea")!;
            field.value = value;
            field.dispatchEvent(new Event("input", {bubbles: true}));
        };
        const save = (): HTMLButtonElement => [...editor()!.querySelectorAll("button")].find((button) => ["保存", "仍然改名"].includes(button.textContent?.trim() ?? ""))!;
        await waitUntil("名字按钮", () => wrapper.find("[data-edit='entry.name']").exists());
        await wrapper.get("[data-edit='entry.name']").trigger("click");
        await waitUntil("浮层里的编辑器", () => editor() !== null);

        fill("  ");
        await waitUntil("写原因", () => editor()!.querySelector("[role='alert']")?.textContent?.includes("名字不能是空的") === true);
        expect(save().disabled).toBe(true);

        fill("夜王");
        await waitUntil("提示同名", () => editor()!.querySelector("[data-same-name]")?.textContent?.includes("人物里已经有“夜王”") === true && !save().disabled);
        expect(save().textContent?.trim()).toBe("仍然改名");
        expect(wrapper.get("h1").text()).toBe("星瑕");
        save().click();
        await waitUntil("两个人可以同名", () => wrapper.get("h1").text() === "夜王");
    });

    it("换分页时抽屉收起（输出 16）：只列来历的、没动过的编辑放下；填了一半的留着，回到原来的分页还在", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        const drawer = (): Element | null => document.body.querySelector("[data-edit-drawer]");
        const key = `${id}|character.性格`;
        await waitUntil("性格", () => wrapper.find(`[data-module-card] [data-value='${key}']`).exists());
        const home = state.tab;
        await wrapper.get(`[data-module-card] [data-value='${key}']`).trigger("click");
        await waitUntil("抽屉里的来历", () => drawer() !== null);
        await switchTab({wrapper, state}, "text");
        await waitUntil("抽屉收起", () => drawer() === null && state.origin === null);

        // 概况的卡片上改身份：开在抽屉里。
        const editIdentity = async (): Promise<void> => {
            await switchTab({wrapper, state}, home);
            await waitUntil("身份", () => wrapper.find("[data-module-card] [data-edit='character.身份']").exists());
            await wrapper.get("[data-module-card] [data-edit='character.身份']").trigger("click");
            await waitUntil("抽屉里改身份", () => everywhere().find("[data-confirm-drawer] input").exists());
        };
        await editIdentity();
        await switchTab({wrapper, state}, "text");
        await waitUntil("没动过的编辑放下", () => drawer() === null && state.edit === null);

        await editIdentity();
        // 只写了“发生了什么”、值还没改，也是写了一半。
        await everywhere().get("[data-confirm-drawer] input").setValue("入学");
        await switchTab({wrapper, state}, "text");
        expect(state.edit?.note).toBe("入学");
        await switchTab({wrapper, state}, home);
        await waitUntil("抽屉回来", () => everywhere().find("[data-confirm-drawer] textarea").exists());
        await everywhere().get("[data-confirm-drawer] textarea").setValue("学生");
        await switchTab({wrapper, state}, "text");
        expect(state.edit?.value).toBe("学生");
        await switchTab({wrapper, state}, home);
        await waitUntil("填的字还在", () => document.body.querySelector<HTMLTextAreaElement>("[data-confirm-drawer] textarea")?.value === "学生");
        expect(home).not.toBe("text");
    });

    it("页头的别名、加去一个模块、删除后恢复：都是一次改几处，结果在页上看得到", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("别名一行", () => wrapper.find("[data-entry-aliases]").exists());
        await buttonByText(wrapper, "添加别名")!.trigger("click");
        const input = wrapper.get("[data-entry-aliases] input");
        await input.setValue("小瑕");
        await input.trigger("keydown", {key: "Enter"});
        await waitUntil("加上别名", () => wrapper.get("[data-entry-aliases]").text().includes("小瑕"));
        await wrapper.get("[data-entry-aliases] button[aria-label='去掉别名 小瑕']").trigger("click");
        await waitUntil("去掉别名", () => !wrapper.get("[data-entry-aliases]").text().includes("小瑕"));

        // 去掉人物模块：分页没了；再从“添加模块”加回来，标“恢复”，原来的数据还在。
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物分页", () => wrapper.find("[data-edit='character.性格']").exists());
        // “更多”菜单是弹出层，这里直接发它选中后的事件；菜单本身的项在 EntryPage 的组件测试里。
        wrapper.findComponent(EntryPage).vm.$emit("remove-component");
        await waitUntil("确认对话框", () => document.body.querySelector("[role='alertdialog']")?.textContent?.includes("数据会保留") === true);
        [...document.body.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "去掉")!.click();
        await waitUntil("人物分页没了", () => !wrapper.findAll("[role='tab']").some((tab) => tab.text().includes("人物")));
        // 分页上右键菜单里的“添加模块”列出能加的模块（`addable`），去掉过的写“恢复”；点一项就加上（输出 38）。菜单是弹出层，
        // 这里看交给它的项、直接发它选中后的事件。分页条末尾的“＋”开的是条目属性（输出 41，见下面的几条）。加上以后等分页出现再切过去。
        const addable = () => wrapper.findComponent(EntryPage).props("addable") as readonly {value: string; label: string}[];
        await waitUntil("能恢复人物", () => addable().some((item) => item.label === "恢复“人物”"));
        wrapper.findComponent(EntryPage).vm.$emit("add-open");
        wrapper.findComponent(EntryPage).vm.$emit("add-component", "nbook.canon.person");
        await waitUntil("人物分页回来、切过去了", () => wrapper.findAll("[role='tab']").some((tab) => tab.text().includes("人物") && tab.attributes("aria-selected") === "true"));
        expect(document.body.querySelector("[role='alertdialog']")).toBeNull();

        // 删除以后的页面有“恢复”。
        wrapper.findComponent(EntryPage).vm.$emit("delete");
        await waitUntil("删除对话框", () => document.body.querySelector("[role='alertdialog']") !== null);
        [...document.body.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "删除")!.click();
        await waitUntil("已删除", () => wrapper.find("[data-entry-restore]").exists());
        await wrapper.get("[data-entry-restore]").trigger("click");
        await waitUntil("恢复了", () => wrapper.find("[data-entry-aliases]").exists());
    });

    it("条目属性的左栏：从页头的种类打开，焦点在种类；展开“在设定里的位置”，上级用条目选择器按名字找；保存后种类与上级一次改好（输出 41）", async () => {
        const {other, open} = await setup();
        const group = person("学院");
        const star = person("星瑕");
        const ids = await publish(other.canon, [group, star]);
        const {wrapper} = await open(ids[star.id]!);
        await waitUntil("页头", () => wrapper.find("[data-entry-fact='kind']").exists());
        await wrapper.get("[data-entry-fact='kind']").trigger("click");
        await waitUntil("条目属性", () => document.body.querySelector("[data-entry-properties]") !== null);
        const kind = document.body.querySelector<HTMLInputElement>("[data-entry-properties-kind] input")!;
        await waitUntil("焦点在种类", () => document.activeElement === kind);
        kind.value = "主角";
        kind.dispatchEvent(new Event("input", {bubbles: true}));
        document.body.querySelector<HTMLButtonElement>("[data-entry-properties-place]")!.click();
        await waitUntil("上级的选择器", () => document.body.querySelector("[data-entry-properties-parent] input[role='combobox']") !== null);
        const picker = document.body.querySelector<HTMLInputElement>("[data-entry-properties-parent] input[role='combobox']")!;
        picker.focus();
        picker.click();
        picker.value = "学院";
        picker.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("找到学院", () => [...document.body.querySelectorAll("[role='option']")].some((option) => option.textContent?.includes("学院")));
        await waitUntil("高亮落在学院", () => document.body.querySelector("[role='option'][data-highlighted]")?.textContent?.includes("学院") === true);
        picker.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("选上了", () => picker.value === "学院");
        await waitUntil("汇总", () => document.body.querySelector("[data-entry-properties-summary]")?.textContent === "种类改成“主角”；改了在设定里的位置");
        document.body.querySelector<HTMLButtonElement>("[data-entry-properties-save]")!.click();
        await waitUntil("挂到学院下面、种类改了", async () => {
            const stored = await other.canon.call("object", {ref: {kind: "entry", id: ids[star.id]!}});
            return stored.ok && (stored.value.object as Entry).parent === ids[group.id] && (stored.value.object as Entry).type === "主角";
        });
    });

    it("条目属性开着的时候别处加上了作者正勾着要加的模块：勾选跟着读到的改，那一行成了“已有”，保存不再加它（输出 41、43）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        const body = new DOMWrapper(document.body);
        await waitUntil("“＋”", () => wrapper.find("[data-add-component]:not([disabled])").exists());
        await wrapper.get("[data-add-component]").trigger("click");
        await waitUntil("条目属性", () => body.find("[data-checklist-item='nbook.canon.skill']").exists());
        await body.get("[data-checklist-item='nbook.canon.skill']").trigger("click");
        expect(body.get("[data-checklist-item='nbook.canon.skill'] [data-mark]").text()).toBe("将添加");
        const status = await other.canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const added = await other.canon.call("editEntries", {input: {requestId: "add-skill", by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "加技能", ops: [{op: "component", entry: id, type: "nbook.canon.skill", action: "add"}]}} as never);
        expect(added.ok).toBe(true);
        await waitUntil("那一行成了已有", () => body.get("[data-checklist-item='nbook.canon.skill'] [data-mark]").text() === "已有");
        expect((wrapper.findComponent(EntryPropertiesDialog).props("draft") as PropertiesDraft).adding).toEqual([]);
        expect(body.get("[data-entry-properties-save]").attributes("disabled")).toBeDefined();
    });

    it("条目属性开着的时候别处改了这个条目：保存被拒、原因写在页脚、对话框不关、填的留着；再保存一次以填的几项为准，别处的改动保留（输出 41、43）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        await openFact(wrapper, "kind");
        typeKind("主角");
        // 别处改的要落在这个条目对象本身上（别名、分组）：改别的对象不碰它的版本，保存照常成功、这条用例就空过了。
        await editEntryElsewhere(other, [{op: "aliases", entry: id, add: ["小瑕"]}, {op: "place", entry: id, folder: "学院"}], "别处改星瑕");
        // 等这一页读到别处的改动再保存：保存带的是打开时的版本，不是此刻读到的（不带它就不会冲突）。
        await waitUntil("页头读到别名", () => wrapper.get("[data-entry-aliases]").text().includes("小瑕"));
        propertiesSave().click();
        await waitUntil("冲突的原因写在页脚", () => dialogText().includes("这个条目在对话框打开以后被别处改过"));
        // 对话框没关，种类还是作者填的。
        expect(document.body.querySelector("[data-entry-properties]")).not.toBeNull();
        expect(document.body.querySelector<HTMLInputElement>("[data-entry-properties-kind] input")!.value).toBe("主角");
        expect(await storedEntry(other, id)).toMatchObject({type: "人物", folder: "学院"});
        // 冲突以后再保存带的是此刻读到的版本，填的几项照写。
        propertiesSave().click();
        await waitUntil("保存成功、对话框关上", () => document.body.querySelector("[data-entry-properties]") === null);
        const stored = await storedEntry(other, id);
        expect(stored.type).toBe("主角");
        expect(stored.init.aliases).toEqual(["小瑕"]);
        expect(stored.folder).toBe("学院");
    });

    it("条目属性被别处的改动挡下以后，关掉再打开能看到改过的内容，填的清空（输出 43）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        await openFact(wrapper, "kind");
        typeKind("主角");
        await editEntryElsewhere(other, [{op: "aliases", entry: id, add: ["小瑕"]}, {op: "place", entry: id, folder: "学院"}], "别处改星瑕");
        await waitUntil("页头读到别名", () => wrapper.get("[data-entry-aliases]").text().includes("小瑕"));
        propertiesSave().click();
        await waitUntil("冲突的原因", () => dialogText().includes("被别处改过"));
        clickButton("取消");
        // 填了种类的草稿关窗前先问放不放弃（窗口的 dirty）。
        await waitUntil("放弃的确认", () => document.body.querySelector("[role='alertdialog']")?.textContent?.includes("放弃没保存的修改") === true);
        [...document.body.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((button) => button.textContent?.trim() === "放弃")!.click();
        await waitUntil("关上", () => document.body.querySelector("[data-entry-properties]") === null);
        await openFact(wrapper, "kind");
        expect(document.body.querySelector<HTMLInputElement>("[data-entry-properties-kind] input")!.value).toBe("人物");
        // 收起的“在设定里的位置”一行写着现在的分组：是别处改成的“学院”。
        expect(document.body.querySelector("[data-entry-properties-place]")!.textContent).toContain("学院");
        expect(propertiesSave().disabled).toBe(true);
        expect(dialogText()).not.toContain("被别处改过");
    });

    it("条目属性只带改了的几项：出场与顺序一次写好，没动的项不重写，分组只多空格不写（输出 41）", async () => {
        const {other, open} = await setup();
        const first = person("甲", {type: "人物"});
        const second = person("乙", {type: "人物"});
        const star = person("星瑕", {type: "人物"});
        // 出场是第 2 章开头的点：不动出场时它要原样留着（重写会把它换成保存时那一章开头的换算）。
        const lateAppears = await startOf(other.canon, "2");
        const late = person("彗", {type: "人物", folder: "旁人", appears: lateAppears});
        const ids = await publish(other.canon, [first, second, star, late]);

        // 出场改成第 1 章开头、顺序放在这一层最前：一次写入。
        const starPage = await open(ids[star.id]!);
        await openFact(starPage.wrapper, "appears");
        await waitUntil("焦点在出场", () => document.body.querySelector("[data-entry-properties-appears]")?.contains(document.activeElement) === true);
        await pickOption(document.body.querySelector<HTMLInputElement>("[data-entry-properties-appears] input")!, "第 1 章开头");
        await openPlaceSection();
        await pickOption(orderInput(), "放在这一层最前");
        await waitUntil("汇总", () => document.body.querySelector("[data-entry-properties-summary]")?.textContent === "出场改成第 1 章开头；改了在设定里的位置");
        propertiesSave().click();
        await waitUntil("对话框关上", () => document.body.querySelector("[data-entry-properties]") === null);
        const moved = await storedEntry(other, ids[star.id]!);
        // 第 1 章开头之前没有任何一拍，换算出来是初值。
        expect(moved.appears).toEqual({kind: "initial"});
        const siblings = await Promise.all([first, second].map((entry) => storedEntry(other, ids[entry.id]!)));
        expect(moved.order).toBeLessThan(Math.min(...siblings.map((sibling) => sibling.order)));
        expect(moved).toMatchObject({type: "人物", folder: "人物"});
        starPage.wrapper.unmount();

        // 只改种类、分组多一个尾空格：出场与分组原样，种类改了。
        const latePage = await open(ids[late.id]!);
        await openFact(latePage.wrapper, "kind");
        typeKind("配角");
        await openPlaceSection();
        const folder = [...document.body.querySelectorAll("label")].find((label) => label.textContent?.startsWith("分组"))!.querySelector("input")!;
        folder.value = "旁人 ";
        folder.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("汇总只写种类", () => document.body.querySelector("[data-entry-properties-summary]")?.textContent === "种类改成“配角”");
        propertiesSave().click();
        await waitUntil("对话框关上", () => document.body.querySelector("[data-entry-properties]") === null);
        expect(await storedEntry(other, ids[late.id]!)).toMatchObject({type: "配角", folder: "旁人", appears: lateAppears});
    });

    it("条目属性里清掉上级：保存后这个条目回到最上层（输出 41）", async () => {
        const {other, open} = await setup();
        const group = person("学院");
        const ids = await publish(other.canon, [group]);
        const star = person("星瑕", {type: "人物", parent: ids[group.id]!});
        const starId = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(starId);
        await openFact(wrapper, "kind");
        await openPlaceSection();
        const picker = document.body.querySelector<HTMLInputElement>("[data-entry-properties-parent] input[role='combobox']")!;
        await waitUntil("上级写着学院", () => picker.value === "学院");
        const clear = document.body.querySelector<HTMLElement>("[data-entry-properties-parent] button");
        expect(clear).not.toBeNull();
        clear!.click();
        await waitUntil("上级清空、汇总写位置改了", () => document.body.querySelector("[data-entry-properties-summary]")?.textContent === "改了在设定里的位置");
        propertiesSave().click();
        await waitUntil("对话框关上", () => document.body.querySelector("[data-entry-properties]") === null);
        expect((await storedEntry(other, starId)).parent).toBeNull();
    });

    it("条目属性里：要去掉的模块别处刚去掉时写“‘某某’模块已经去掉了”，填的与勾的留着；去掉的勾别处先去掉了，勾选跟着读到的改（输出 41）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        const body = new DOMWrapper(document.body);
        const dialog = () => wrapper.findComponent(EntryPropertiesDialog);
        const draftNow = () => dialog().props("draft") as PropertiesDraft;
        await openFact(wrapper, "kind");
        await waitUntil("勾选列表", () => body.find("[data-checklist-item='nbook.canon.panel']").exists());

        // 勾着要去掉数值，别处先把它去掉了：行尾写“去掉过”，草稿里的去掉拿掉，保存又不可用。
        await body.get("[data-checklist-item='nbook.canon.panel']").trigger("click");
        expect(body.get("[data-checklist-item='nbook.canon.panel'] [data-mark]").text()).toBe("将去掉");
        expect(draftNow().removing).toEqual(["nbook.canon.panel"]);
        await editEntryElsewhere(other, [{op: "component", entry: id, type: "nbook.canon.panel", action: "remove"}], "别处去掉数值");
        await waitUntil("那一行成了去掉过", () => body.get("[data-checklist-item='nbook.canon.panel'] [data-mark]").text() === "去掉过");
        expect(draftNow().removing).toEqual([]);
        expect(propertiesSave().disabled).toBe(true);

        // 读取还没到时草稿里已经有一个条目上没有的“去掉”（这里直接交给宿主一份草稿）：整批被拒，按那一项指名，填的留着。
        dialog().vm.$emit("update:draft", {...draftNow(), removing: ["nbook.canon.skill"]});
        await waitUntil("能保存", () => !propertiesSave().disabled);
        propertiesSave().click();
        await waitUntil("指名的失败", () => dialogText().includes("“技能”模块已经去掉了"));
        expect(document.body.querySelector("[data-entry-properties]")).not.toBeNull();
        expect(draftNow().removing).toEqual(["nbook.canon.skill"]);
    });

    it("条目属性里把上级选成自己的下层：被拒，页脚写服务给的原因，填的留着（输出 29、41）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const starId = (await publish(other.canon, [star]))[star.id]!;
        const child = person("小弟", {type: "人物", parent: starId});
        await publish(other.canon, [child]);
        const {wrapper} = await open(starId);
        await openFact(wrapper, "kind");
        await openPlaceSection();
        const picker = document.body.querySelector<HTMLInputElement>("[data-entry-properties-parent] input[role='combobox']")!;
        picker.focus();
        picker.click();
        picker.value = "小弟";
        picker.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("高亮落在小弟", () => document.body.querySelector("[role='option'][data-highlighted]")?.textContent?.includes("小弟") === true);
        picker.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("选上了", () => picker.value === "小弟");
        propertiesSave().click();
        await waitUntil("服务给的原因", () => dialogText().includes("parent must be an existing, live entry without cycles"));
        expect(document.body.querySelector("[data-entry-properties]")).not.toBeNull();
        expect(picker.value).toBe("小弟");
        expect((await storedEntry(other, starId)).parent).toBeNull();
    });

    it("条目属性里勾上去掉过的模块再保存：分页回来、原来的数据还在（输出 41）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"}, 1234);
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        const body = new DOMWrapper(document.body);
        const tabs = () => wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""));
        await waitUntil("数值分页", () => tabs().includes("数值"));
        await editEntryElsewhere(other, [{op: "component", entry: id, type: "nbook.canon.panel", action: "remove"}], "去掉数值");
        await waitUntil("数值分页没了", () => !tabs().includes("数值"));
        await openFact(wrapper, "kind");
        await waitUntil("数值那一行写去掉过", () => body.find("[data-checklist-item='nbook.canon.panel'] [data-mark]").exists() && body.get("[data-checklist-item='nbook.canon.panel'] [data-mark]").text() === "去掉过");
        await body.get("[data-checklist-item='nbook.canon.panel']").trigger("click");
        expect(body.get("[data-checklist-item='nbook.canon.panel'] [data-mark]").text()).toBe("将添加");
        propertiesSave().click();
        await waitUntil("切到数值分页", () => wrapper.find("[role='tab'][aria-selected='true']").exists() && wrapper.get("[role='tab'][aria-selected='true']").text() === "数值");
        await waitUntil("原来的存款还在", () => wrapper.find("[role='tabpanel']").exists() && wrapper.get("[role='tabpanel']").text().includes("1,234 元"));
    });

    it("从“更多”里的“条目属性…”打开，Escape 关上以后焦点不丢到页面外（输出 38、41）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper} = await open(id);
        await waitUntil("页头", () => wrapper.find("button[aria-label='更多']").exists());
        const more = wrapper.get("button[aria-label='更多']").element as HTMLElement;
        more.focus();
        more.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        const item = (): HTMLElement | undefined => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((candidate) => candidate.textContent?.includes("条目属性"));
        await waitUntil("菜单里的条目属性", () => item() !== undefined);
        item()!.click();
        await waitUntil("条目属性", () => document.body.querySelector("[data-entry-properties]") !== null);
        // 从菜单打开的窗口：菜单收起时不把焦点抢回“更多”按钮，焦点留在窗口的种类上，Esc 才对窗口生效。
        await waitUntil("焦点在种类", () => document.activeElement === document.body.querySelector("[data-entry-properties-kind] input"));
        document.body.querySelector("[data-entry-properties]")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("关上", () => document.body.querySelector("[data-entry-properties]") === null);
        await waitUntil("焦点回到页面里", () => document.activeElement !== document.body && wrapper.element.contains(document.activeElement));
    });

    it("分页右键菜单里加的模块别处刚加上时，页面下方写“‘某某’模块已经加上了”；页头写入失败的原因切到别的分页时清掉（输出 38、43）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕", {type: "人物"});
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        const tabs = () => wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""));
        await waitUntil("分页", () => tabs().includes("数值"));
        // 菜单是弹出层，这里直接发它打开与选中的事件（同上一条用例）：菜单打开时还没有技能，别处随后加上了。
        wrapper.findComponent(EntryPage).vm.$emit("add-open");
        await editEntryElsewhere(other, [{op: "component", entry: id, type: "nbook.canon.skill", action: "add"}], "别处加技能");
        await waitUntil("技能分页出现", () => tabs().includes("技能"));
        wrapper.findComponent(EntryPage).vm.$emit("add-component", "nbook.canon.skill");
        await waitUntil("页面下方写指名的失败", () => wrapper.find("[data-page-error]").exists() && wrapper.get("[data-page-error]").text().includes("“技能”模块已经加上了"));
        // 失败的原因跟着页面：作者换到别的分页就清掉。
        await switchTab({wrapper, state}, "text");
        await waitUntil("换分页后清掉", () => !wrapper.find("[data-page-error]").exists());
    });

    it("引用与图片字段也能就地改：引用用条目选择器（按 targets 筛），图片填路径与说明", async () => {
        // 项目里另装一个只贡献一种类型的插件：一个引用字段（只能指向人物）、一个图片字段。
        const rival: PluginDefinition = {id: "test.rival", entries: [], contributions: [{capability: CANON_COMPONENTS_POINT, id: "test.rival.card", declaration: {label: "对头", namespace: "rival", version: 1, fields: [{id: "对头", label: "对头", kind: "ref", targets: ["人物"]}, {id: "画像", label: "画像", kind: "image"}]}}]};
        const {other, open} = await setup([rival]);
        const star = {...person("星瑕"), type: "人物"};
        star.init.data.rival = {type: "test.rival.card", version: 1, enabled: true, fields: {对头: null, 画像: null}};
        const enemy = {...person("雾崎"), type: "人物"};
        const place = {...person("学院"), type: "地点"};
        const ids = await publish(other.canon, [star, enemy, place]);
        const {wrapper, state} = await open(ids[star.id]!);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists() || wrapper.find("[data-edit]").exists());
        await switchTab({wrapper, state}, "data:rival");
        const bar = await startEdit(wrapper, "rival.对头");
        const input = bar.get("input[role='combobox']");
        await input.trigger("click");
        await waitUntil("只列人物", () => [...document.body.querySelectorAll("[role='option']")].map((option) => option.textContent ?? "").join("|").includes("雾崎"));
        expect([...document.body.querySelectorAll("[role='option']")].some((option) => option.textContent?.includes("学院"))).toBe(false);
        (input.element as HTMLInputElement).value = "雾崎";
        await input.trigger("input");
        await waitUntil("高亮雾崎", () => document.body.querySelector("[role='option'][data-highlighted]")?.textContent?.includes("雾崎") === true);
        await input.trigger("keydown", {key: "Enter"});
        await waitUntil("预览", () => everywhere().find("[data-previewed]").exists());
        await buttonByText(everywhere(), "保存")!.trigger("click");
        await waitUntil("写进去了", async () => {
            const stored = await other.canon.call("object", {ref: {kind: "entry", id: ids[star.id]!}});
            return stored.ok && JSON.stringify((stored.value.object as Entry).init.data.rival?.fields.对头) === JSON.stringify({ref: ids[enemy.id]});
        });

        const image = await startEdit(wrapper, "rival.画像");
        const [path, caption] = image.findAll("[data-image-input] input");
        await path!.setValue("图片/雾崎.png");
        await caption!.setValue("黑衣");
        await waitUntil("预览", () => everywhere().find("[data-previewed]").exists());
        await buttonByText(everywhere(), "保存")!.trigger("click");
        await waitUntil("图片写进去了", async () => {
            const stored = await other.canon.call("object", {ref: {kind: "entry", id: ids[star.id]!}});
            return stored.ok && JSON.stringify((stored.value.object as Entry).init.data.rival?.fields.画像) === JSON.stringify({图片: "图片/雾崎.png", 说明: "黑衣"});
        });
    });

    it("列表的元素：加一项（名字与子字段）、改一项的子字段、去掉一项；以条目为键的列表加一项时选指向的条目", async () => {
        // 项目里另装一个插件：一个普通列表（元素要有名字）、一个以条目为键的列表（键只能指向人物）。
        const bag: PluginDefinition = {id: "test.bag", entries: [], contributions: [{capability: CANON_COMPONENTS_POINT, id: "test.bag.card", declaration: {label: "随身", namespace: "kit", version: 1, fields: [
            {id: "物品", label: "物品", kind: "list", item: [{id: "数量", label: "数量", kind: "number"}]},
            {id: "关系", label: "关系", kind: "list", keyedBy: "ref", targets: ["人物"], item: [{id: "态度", label: "态度", kind: "enum", options: ["友好", "敌对"]}]},
        ]}}]};
        const {other, open} = await setup([bag]);
        const star = {...person("星瑕"), type: "人物"};
        star.init.data.kit = {type: "test.bag.card", version: 1, enabled: true, fields: {物品: [{id: "i1", label: "长剑", 数量: 1}], 关系: []}};
        const enemy = {...person("雾崎"), type: "人物"};
        const ids = await publish(other.canon, [star, enemy]);
        const stored = async () => {
            const read = await other.canon.call("object", {ref: {kind: "entry", id: ids[star.id]!}});
            if (!read.ok) throw new Error(JSON.stringify(read.failure));
            return (read.value.object as Entry).init.data.kit!.fields as Record<string, Array<Record<string, unknown>>>;
        };
        const dialogButton = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("[role='dialog'] button, [role='alertdialog'] button")].find((button) => button.textContent?.trim() === label)!;
        const typeInto = (input: HTMLInputElement, value: string) => {
            input.value = value;
            input.dispatchEvent(new Event("input", {bubbles: true}));
        };
        const {wrapper, state} = await open(ids[star.id]!);
        await waitUntil("页头", () => wrapper.find("h1").exists());
        await switchTab({wrapper, state}, "data:kit");
        await waitUntil("物品的“添加”", () => wrapper.find("[data-add-element='kit.物品']").exists());

        await wrapper.get("[data-add-element='kit.物品']").trigger("click");
        await waitUntil("元素对话框", () => document.body.querySelector("[data-element-dialog]") !== null);
        // 先不起名字就保存：对话框里写原因，不关。
        dialogButton("保存").click();
        await waitUntil("要名字", () => document.body.querySelector("[data-element-dialog] [role='alert']")?.textContent?.includes("给这一项起个名字") === true);
        const [name, count] = [...document.body.querySelectorAll<HTMLInputElement>("[data-element-dialog] input")];
        typeInto(name!, "盾");
        typeInto(count!, "2");
        await waitUntil("填进去了", () => count!.value === "2");
        dialogButton("保存").click();
        await waitUntil("加上了", async () => (await stored()).物品!.some((item) => item.label === "盾" && item.数量 === 2));
        await waitUntil("对话框关了", () => document.body.querySelector("[data-element-dialog]") === null || document.body.querySelector("[role='dialog']") === null);
        expect(wrapper.get("[data-notice-bar]").text()).toContain("给星瑕的物品加一项");
        // 改条目本身（加一项）不写位置。
        expect(wrapper.find("[data-notice-where]").exists()).toBe(false);

        await waitUntil("长剑的“改”", () => wrapper.find("[aria-label='改 长剑']").exists());
        await wrapper.get("[aria-label='改 长剑']").trigger("click");
        await waitUntil("对话框带着原值", () => document.body.querySelectorAll<HTMLInputElement>("[data-element-dialog] input")[1]?.value === "1");
        typeInto(document.body.querySelectorAll<HTMLInputElement>("[data-element-dialog] input")[1]!, "3");
        dialogButton("保存").click();
        await waitUntil("改了数量", async () => (await stored()).物品!.find((item) => item.id === "i1")?.数量 === 3);

        await waitUntil("盾的“去掉”", () => wrapper.find("[aria-label='去掉 盾']").exists());
        await wrapper.get("[aria-label='去掉 盾']").trigger("click");
        await waitUntil("去掉的确认", () => document.body.querySelector("[role='alertdialog']")?.textContent?.includes("去掉“盾”") === true);
        dialogButton("去掉").click();
        await waitUntil("去掉了", async () => !(await stored()).物品!.some((item) => item.label === "盾"));

        // 以条目为键：选指向的条目（只列人物），再给态度。
        await wrapper.get("[data-add-element='kit.关系']").trigger("click");
        await waitUntil("元素对话框", () => document.body.querySelector("[data-element-dialog] input[role='combobox']") !== null);
        const picker = document.body.querySelector<HTMLInputElement>("[data-element-dialog] input[role='combobox']")!;
        picker.focus();
        picker.click();
        typeInto(picker, "雾崎");
        await waitUntil("高亮雾崎", () => document.body.querySelector("[role='option'][data-highlighted]")?.textContent?.includes("雾崎") === true);
        picker.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("选上了", () => picker.value === "雾崎");
        dialogButton("保存").click();
        await waitUntil("关系加上了", async () => (await stored()).关系!.some((item) => item.id === ids[enemy.id]));
    });

    /** 条目存下来的初值主文字，各块的原文。 */
    const initText = async (canon: CanonNodeWindow["canon"], id: string): Promise<string[]> => {
        const read = await canon.call("object", {ref: {kind: "entry", id}});
        if (!read.ok) throw new Error(JSON.stringify(read.failure));
        return (read.value.object as Entry).init.text.map((block) => block.source);
    };
    /** 编辑视图里整篇的输入框（没有编辑器插件的窗口里是普通文本框）；没有编辑视图时为 null。 */
    const sourceArea = (wrapper: ReturnType<typeof mount>): HTMLTextAreaElement | null => (wrapper.find("[data-text-source] textarea").element as HTMLTextAreaElement | undefined) ?? null;
    /** 编辑视图里的输入框，没有就报错：断言之前先确认它在。 */
    const area = (wrapper: ReturnType<typeof mount>): HTMLTextAreaElement => {
        const found = sourceArea(wrapper);
        if (found === null) throw new Error("没有编辑视图");
        return found;
    };
    const typeInto = (area: HTMLTextAreaElement, value: string): void => {
        area.value = value;
        area.dispatchEvent(new Event("input", {bubbles: true}));
    };
    const dialogButton = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("[role='dialog'] button, [role='alertdialog'] button")].find((button) => button.textContent?.trim() === label)!;
    const startEditing = async (wrapper: ReturnType<typeof mount>): Promise<void> => {
        await waitUntil("“编辑”或“开始写”", () => wrapper.find("[data-text-edit]").exists());
        await wrapper.get("[data-text-edit]").trigger("click");
        await waitUntil("编辑视图", () => wrapper.find("[data-text-editor]").exists() && sourceArea(wrapper) !== null);
    };
    /** 别处对这个条目发布一次编辑（`ops` 里的 entry 都是这个条目）。 */
    const editElsewhere = async (canon: CanonNodeWindow["canon"], ops: readonly Record<string, unknown>[], extra: Record<string, unknown> = {}): Promise<void> => {
        const status = await canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const result = await canon.call("editEntries", {input: {requestId: `elsewhere-${nextId()}`, by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "别处改", ops, ...extra}} as never);
        expect(result.ok).toBe(true);
    };

    it("主文字整篇编辑（验收 16）：没有时点“写点什么…”（读屏名“开始写”），写两段（中间空一行）、提交成一条修订、世界里是一块；编辑期间位置锁住、标签报告有未提交的内容", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("文字分页也在", () => wrapper.findAll("[role='tab']").some((tab) => tab.text() === "文字"));
        // 没有主文字时缺省先看第一个模块。
        await waitUntil("缺省是一个模块", () => wrapper.find("[role='tab'][aria-selected='true']").exists() && wrapper.get("[role='tab'][aria-selected='true']").text() !== "文字");
        await switchTab({wrapper, state}, "text");
        await waitUntil("还没有主文字", () => wrapper.find("[data-text-empty]").exists());
        expect(wrapper.get("[data-text-edit]").attributes("aria-label")).toBe("开始写");

        await startEditing(wrapper);
        // 进来是一个空的输入框，还不算有改动：右边是“取消”，状态行没有“有未提交的修改”，标签没有未提交的内容。
        expect([area(wrapper).value, wrapper.find("[data-text-cancel]").exists(), wrapper.find("[data-text-dirty]").exists(), page.uncommitted!(id)]).toEqual(["", true, false, false]);
        expect(wrapper.find("[data-view-point-locked]").exists()).toBe(true);

        const whole = `星瑕是第三魔法学院的学生。\n\n她有 <V of="panel.存款" /> 元。`;
        typeInto(area(wrapper), whole);
        await waitUntil("有未提交的修改", () => wrapper.find("[data-text-dirty]").exists() && wrapper.get("[data-text-dirty]").text() === "有未提交的修改");
        expect(page.uncommitted!(id)).toBe(true);
        // 暂存不是修订：世界里还没有。
        expect(await initText(other.canon, id)).toEqual([]);

        await wrapper.get("[data-text-submit]").trigger("click");
        await waitUntil("发布了", async () => (await initText(other.canon, id)).length === 1);
        // 两段连成整篇写进一块。
        expect(await initText(other.canon, id)).toEqual([whole]);
        await waitUntil("回到阅读视图", () => wrapper.find("[data-entry-text]").exists() && wrapper.get("[data-entry-text]").text().includes("第三魔法学院的学生"));
        await waitUntil("提示", () => wrapper.find("[data-notice-bar]").exists() && wrapper.get("[data-notice-bar]").text().includes("改星瑕的主文字"));
        expect([page.uncommitted!(id), wrapper.find("[data-view-point-locked]").exists(), wrapper.get("[data-text-edit]").text()]).toEqual([false, false, "编辑"]);
        const revisions = await other.canon.call("revisions", {filter: {entry: id}});
        expect(revisions.ok && revisions.value.items.map((item) => item.title)).toEqual(["改星瑕的主文字", "写入"]);

        // 标签的保存命令（Ctrl+S）调页面的 commit：同样提交。
        await startEditing(wrapper);
        expect(area(wrapper).value).toBe(whole);
        const longer = `星瑕是第三魔法学院的学生。\n\n她有 <V of="panel.存款" /> 元，都存在学院的柜子里。`;
        typeInto(area(wrapper), longer);
        await waitUntil("有改动", () => page.uncommitted!(id));
        await page.commit!(id);
        expect(await initText(other.canon, id)).toEqual([longer]);
    });

    it("放弃：多块的主文字进编辑是连起来的整篇，改了字以后放弃先问一句，确认以后回到阅读视图、世界不变", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}, {id: "b2", source: "第二块。"}, {id: "b3", source: "第三块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        expect(area(wrapper).value).toBe("第一块。\n\n第二块。\n\n第三块。");

        typeInto(area(wrapper), "不要了的改动");
        await waitUntil("有改动", () => wrapper.find("[data-text-discard]").exists());
        await wrapper.get("[data-text-discard]").trigger("click");
        await waitUntil("确认放弃", () => document.body.textContent?.includes("放弃没提交的修改？") === true);
        expect(wrapper.find("[data-text-editor]").exists()).toBe(true);
        dialogButton("放弃").click();
        await waitUntil("回到阅读视图", () => wrapper.find("[data-entry-text]").exists());
        expect([page.uncommitted!(id), await initText(other.canon, id)]).toEqual([false, ["第一块。", "第二块。", "第三块。"]]);
    });

    it("输出 39、48：进编辑缺省是富文本，取值是小块、显示此刻的值，别处改了值跟着变；内容列不放宽；切到源文字记在标签上", async () => {
        const {other, page, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id, reactive(page.initialState!(id)));
        await switchTab({wrapper, state}, "text");
        await waitUntil("“编辑”", () => wrapper.find("[data-text-edit]").exists());
        await wrapper.get("[data-text-edit]").trigger("click");
        const chip = () => wrapper.find("[data-rich-input] [data-entry-chip='value']");
        await waitUntil("富文本里的取值小块", () => chip().exists() && chip().text().includes("1,000"));
        expect([state.textMode, wrapper.find("[data-text-source]").exists(), wrapper.get("[data-entry-page]").attributes("data-wide")]).toEqual(["rich", false, undefined]);
        await editElsewhere(other.canon, [{op: "set", at: {entry: id, path: "panel.存款"}, value: 250}]);
        await waitUntil("别处改了值，小块跟着变", () => chip().text().includes("250"));
        const option = [...wrapper.get("[data-text-mode]").element.querySelectorAll<HTMLElement>("button, [role='radio']")].find((item) => item.textContent?.trim() === "源文字")!;
        option.click();
        await waitUntil("源文字", () => wrapper.find("[data-text-source] textarea").exists());
        expect([state.textMode, area(wrapper).value]).toEqual(["source", `她有 <V of="panel.存款" /> 元。`]);
    });

    it("输出 48：不再请求值（条目被删了）时，没有值的小块画“没有算”，不画“计算中”", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: '她有 <V of="panel.存款" /> 元。'}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        // 稿与阅读视图那一块不同：值只能从请求来。
        typeInto(area(wrapper), '她有 <V of="panel.存款" /> 元，两倍是 <V expr="panel.存款 * 2" />。');
        await waitUntil("有改动", () => wrapper.find("[data-text-dirty]").exists());
        state.textMode = "rich";
        const calc = () => wrapper.find("[data-rich-input] [data-entry-chip='calc']");
        await waitUntil("算出来", () => calc().exists() && calc().attributes("data-chip-state") === "value");
        const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
        if (!stored.ok) throw new Error(JSON.stringify(stored.failure));
        await publish(other.canon, [{ref: {kind: "entry", id}, after: {...(stored.value.object as Entry), deleted: true}}]);
        await waitUntil("没有算", () => calc().exists() && calc().attributes("data-chip-state") === "uncomputed");
    });

    it("别处也改了主文字：提交时出一条对照，选“我的”以后以我的为准、选“现在的”放弃我的；别处改的是这个条目的字段或别的条目时不问，直接发布（验收 16）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}, {id: "b2", source: "第二块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        typeInto(area(wrapper), "第一块（我的）。\n\n第二块。");
        await waitUntil("有改动", () => wrapper.find("[data-text-dirty]").exists());
        // 别处改了这个条目的一个字段、又加了别的条目：主文字没人动，不问，提交以后都在。
        await editElsewhere(other.canon, [{op: "set", at: {entry: id, path: "character.性格"}, value: "银发"}]);
        await publish(other.canon, [person("别人")]);
        await wrapper.get("[data-text-submit]").trigger("click");
        await waitUntil("发布了", async () => (await initText(other.canon, id))[0] === "第一块（我的）。\n\n第二块。");
        expect(await initText(other.canon, id)).toEqual(["第一块（我的）。\n\n第二块。"]);
        expect(document.body.querySelector("[data-text-conflicts]")).toBeNull();
        const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
        expect(stored.ok && (stored.value.object as Entry).init.data.character?.fields.性格).toBe("银发");
        await waitUntil("回到阅读视图", () => wrapper.find("[data-entry-text]").exists());

        // 这回别处改的是主文字（多块的主文字提交以后是一块，id 还是第一块的）。
        await startEditing(wrapper);
        typeInto(area(wrapper), "第一块（我的第二版）。\n\n第二块。");
        await waitUntil("有改动", () => wrapper.find("[data-text-dirty]").exists());
        await editElsewhere(other.canon, [{op: "set", at: {entry: id, path: "text[b1]"}, value: "第一块（别处的第二版）。"}]);
        await wrapper.get("[data-text-submit]").trigger("click");
        await waitUntil("对照", () => document.body.querySelector("[data-text-conflicts]") !== null);
        // 整篇只问一条。
        expect([...document.body.querySelectorAll("[data-conflict]")].map((item) => item.getAttribute("data-conflict"))).toEqual(["whole"]);
        const picks = (name: string) => document.body.querySelector<HTMLButtonElement>(`[data-conflict="whole"] [data-pick="${name}"]`)!;
        expect([picks("theirs").textContent, picks("mine").textContent]).toEqual(["现在的第一块（别处的第二版）。", "我的第一块（我的第二版）。\n\n第二块。"]);
        expect(await initText(other.canon, id)).toEqual(["第一块（别处的第二版）。"]);
        // 没选就点提交：不发，页脚写一句。
        dialogButton("提交").click();
        await waitUntil("还没选", () => document.body.textContent?.includes("选了才能提交") === true);
        picks("mine").click();
        await waitUntil("选上了", () => picks("mine").getAttribute("aria-pressed") === "true");
        dialogButton("提交").click();
        await waitUntil("以我的为准", async () => (await initText(other.canon, id))[0] === "第一块（我的第二版）。\n\n第二块。");
        await waitUntil("回到阅读视图", () => wrapper.find("[data-entry-text]").exists());

        // 再来一次，这回选“现在的”：我的改动不要了，没有别的改动，不多出修订，回到阅读视图。
        await startEditing(wrapper);
        typeInto(area(wrapper), "第一块（我的第三版）。");
        await waitUntil("有改动", () => wrapper.find("[data-text-dirty]").exists());
        await editElsewhere(other.canon, [{op: "set", at: {entry: id, path: "text[b1]"}, value: "第一块（别处的第三版）。"}]);
        const before = await other.canon.call("status", {});
        await wrapper.get("[data-text-submit]").trigger("click");
        await waitUntil("对照", () => document.body.querySelector("[data-text-conflicts]") !== null);
        picks("theirs").click();
        await waitUntil("选上了", () => picks("theirs").getAttribute("aria-pressed") === "true");
        dialogButton("提交").click();
        await waitUntil("回到阅读视图", () => wrapper.find("[data-entry-text]").exists() && wrapper.get("[data-entry-text]").text().includes("别处的第三版"));
        const after = await other.canon.call("status", {});
        expect([await initText(other.canon, id), before.ok && after.ok && after.value.version === before.value.version]).toEqual([["第一块（别处的第三版）。"], true]);
    });

    it("主文字里有被剧情改过的块：点“编辑”留在阅读视图，页头下面写着现在不能在这里改，没有编辑视图；阅读视图没有每块的剧情入口", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}, {id: "b2", source: "第二块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        // 第 1 章：把第二块整块换掉，在第一块后面加一块。
        await editElsewhere(other.canon, [{op: "set", at: {entry: id, path: "text[b2]"}, value: "第二块（剧情里变了）。"}, {op: "addBlock", entry: id, source: "剧情加的一块。", after: "b1"}], {intent: "story", position: {kind: "chapter", chapter: "1", edge: "end"}});
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        // 选了某一章：以前每一块有剧情菜单、文末有“在剧情里加一块”，现在都没有。
        state.position = "2:end";
        await waitUntil("阅读视图", () => wrapper.find("[data-entry-text] [data-block]").exists() && wrapper.get("[data-entry-text]").text().includes("剧情加的一块"));
        expect([wrapper.find("[data-block-actions]").exists(), wrapper.find("[data-story-add]").exists()]).toEqual([false, false]);

        await wrapper.get("[data-text-edit]").trigger("click");
        await waitUntil("写明原因", () => wrapper.find("[data-page-error]").exists());
        expect([wrapper.get("[data-page-error]").text(), wrapper.find("[data-text-editor]").exists(), wrapper.find("[data-entry-text]").exists()]).toEqual(["这个条目的文字里有随剧情变的段落，现在不能在这里改", false, true]);
    });


    it("别的调用方独占写入时：提交点不了、原因写在那一行；用保存命令提交也不发、写明原因；释放以后连按两次保存只发一次", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        typeInto(area(wrapper), "第一块（改）。");
        await waitUntil("有改动", () => page.uncommitted!(id));

        const lease = await other.canon.hold("第 3 章记账");
        if (!lease.ok) throw new Error(JSON.stringify(lease.failure));
        await waitUntil("提交点不了", () => wrapper.get("[data-text-submit]").attributes("disabled") !== undefined);
        expect(wrapper.get("[data-text-submit-blocked]").text()).toContain("第 3 章记账");
        await page.commit!(id);
        await waitUntil("写明原因", () => wrapper.find("[data-text-message]").exists());
        // 原因照整批的说明显示，状态行里不再写一遍（那一句淡出以后才从页面上拿掉）。
        expect(wrapper.get("[data-text-message]").text()).toContain("第 3 章记账");
        await waitUntil("状态行里那一句收起", () => !wrapper.find("[data-text-submit-blocked]").exists());
        expect([await initText(other.canon, id), page.uncommitted!(id)]).toEqual([["第一块。"], true]);

        // 独占放开：原因没了，那句说明跟着收起。
        await lease.value.release();
        await waitUntil("能提交了", () => wrapper.get("[data-text-submit]").attributes("disabled") === undefined);
        await waitUntil("说明收起", () => !wrapper.find("[data-text-message]").exists());
        await Promise.all([page.commit!(id), page.commit!(id)]);
        expect(await initText(other.canon, id)).toEqual(["第一块（改）。"]);
        const revisions = await other.canon.call("revisions", {filter: {entry: id}});
        expect(revisions.ok && revisions.value.items.map((item) => item.title)).toEqual(["改星瑕的主文字", "写入"]);
    });

    it("条目在别处被删掉、稿还在：稿列在“已删除”下面，看得到、提交不可用并写原因，能放弃", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        typeInto(area(wrapper), "还没提交的整篇。");
        await waitUntil("有改动", () => page.uncommitted!(id));

        await editElsewhere(other.canon, [{op: "delete", entry: id}]);
        await waitUntil("已删除", () => wrapper.text().includes("这个条目已删除"));
        await waitUntil("稿还列着", () => sourceArea(wrapper) !== null);
        expect([area(wrapper).value, page.uncommitted!(id)]).toEqual(["还没提交的整篇。", true]);
        expect(wrapper.get("[data-text-submit]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-text-submit-blocked]").text()).toBe("条目已删除，恢复以后才能提交");
        await page.commit!(id);
        await waitUntil("写明原因", () => wrapper.find("[data-text-message]").exists());
        expect(wrapper.get("[data-text-message]").text()).toBe("条目已删除，恢复以后才能提交");

        await wrapper.get("[data-text-discard]").trigger("click");
        await waitUntil("确认放弃", () => document.body.textContent?.includes("放弃没提交的修改？") === true);
        dialogButton("放弃").click();
        await waitUntil("稿没了", () => !wrapper.find("[data-text-editor]").exists());
        expect([page.uncommitted!(id), wrapper.text().includes("这个条目已删除")]).toEqual([false, true]);
    });

    it("有稿时这一页停在稿开始的位置、按实际读：位置与“按计划”换了也不换读取；稿开始的那一章没了：输入框只读地显示稿里的整篇，只能放弃，放弃以后才跟到现在的位置", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: `她有 <V of="panel.存款" /> 元。`}, {id: "b2", source: "第二块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        state.position = "1:end";
        await waitUntil("第 1 章末尾的值", () => wrapper.find("[data-entry-text] [data-value]").exists() && valueText(wrapper) === "1,200");
        await startEditing(wrapper);
        expect(area(wrapper).value).toBe(`她有 <V of="panel.存款" /> 元。\n\n第二块。`);
        const edited = `她有 <V of="panel.存款" /> 元。\n\n改过的第二块。`;
        typeInto(area(wrapper), edited);
        await waitUntil("有改动", () => page.uncommitted!(id));

        // 标签的状态换了位置、开了“按计划”（页头的控件锁着，这里直接改状态：等于恢复出来的状态与稿不一致）。
        state.position = "2:end";
        state.planned = true;
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("数据分页", () => wrapper.find("[data-edit='panel.存款']").exists());
        // 读的还是第 1 章末尾；按实际读，所以就地改可用（按计划时不可用）。
        expect([wrapper.text().includes("1,200"), wrapper.text().includes("900")]).toEqual([true, false]);
        expect(wrapper.get("[data-edit='panel.存款']").attributes("disabled")).toBeUndefined();

        // 活页夹里拿掉第 1 章：稿对不上世界了。
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="2" title="打工"/></binder>');
        await waitUntil("章表变了", async () => {
            const chapters = await other.canon.call("chapters", {});
            return chapters.ok && chapters.value.items.length === 1;
        }, {timeoutMs: 10_000});
        await switchTab({wrapper, state}, "text");
        await waitUntil("编辑视图", () => wrapper.find("[data-text-editor]").exists());
        await page.commit!(id);
        await waitUntil("写明原因", () => wrapper.find("[data-text-message]").exists());
        expect(wrapper.get("[data-text-message]").text()).toContain("开始编辑时的那一章已经不在了");
        // 输入框只读地显示稿里的整篇，没有“插入”，不能提交。
        expect([area(wrapper).value, area(wrapper).readOnly, wrapper.find("[data-text-insert]").exists()]).toEqual([edited, true, false]);
        expect(wrapper.get("[data-text-submit]").attributes("disabled")).toBeDefined();

        await wrapper.get("[data-text-discard]").trigger("click");
        await waitUntil("确认放弃", () => document.body.textContent?.includes("放弃没提交的修改？") === true);
        dialogButton("放弃").click();
        await waitUntil("回到阅读视图，读现在的位置", () => wrapper.find("[data-entry-text] [data-value]").exists() && valueText(wrapper) !== "1,200");
        expect([page.uncommitted!(id), wrapper.find("[data-view-point-locked]").exists()]).toEqual([false, false]);
    });

    it("同一个条目在两个编辑组里各开一页：先挂的那一页卸载以后保存命令照样提交；一页都没挂时保存报没保存成功、稿还在", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "第一块。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const first = await open(id);
        const second = await open(id);
        await switchTab(first, "text");
        await switchTab(second, "text");
        await startEditing(second.wrapper);
        typeInto(area(second.wrapper), "第一块（改）。");
        await waitUntil("有改动", () => page.uncommitted!(id));

        second.wrapper.unmount();
        await waitUntil("另一页也在编辑", () => sourceArea(first.wrapper) !== null);
        await page.commit!(id);
        expect(await initText(other.canon, id)).toEqual(["第一块（改）。"]);

        await startEditing(first.wrapper);
        typeInto(area(first.wrapper), "第一块（再改）。");
        await waitUntil("有改动", () => page.uncommitted!(id));
        first.wrapper.unmount();
        await expect(page.commit!(id)).rejects.toThrow();
        expect([await initText(other.canon, id), page.uncommitted!(id)]).toEqual([["第一块（改）。"], true]);
    });

    it("“插入”：菜单里有值（下一级是字段）、计算、条件、条目，最后是插件的标签；选一项，写法落在输入框的光标处，焦点回到输入框", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "她有钱。"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await startEditing(wrapper);
        const input = area(wrapper);
        input.focus();
        input.setSelectionRange(2, 2);

        // 打开 nb-ui 的下拉菜单：聚焦触发器、按向下键。
        await waitUntil("“插入”", () => wrapper.find("[data-text-insert]").exists());
        const trigger = wrapper.get("[data-text-insert]").element as HTMLElement;
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
        await waitUntil("菜单", () => document.body.querySelector("[role='menuitem']") !== null);
        // 字段在“值”的下一级（展开下一级在编辑视图自己的测试里，这里的真实过渡下 happy-dom 收不了尾）：选顶层的“计算”，同样落在光标处。
        expect([...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].map((candidate) => candidate.textContent?.replace(/\s+/gu, ""))).toEqual(["值", "计算{", "条件{", "条目@", "插件的标签"]);
        const item = [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((candidate) => candidate.textContent?.trim().startsWith("计算"))!;
        item.click();
        await waitUntil("写进输入框", () => input.value === '她有<V expr="" />钱。');
        expect(document.activeElement).toBe(input);
        await waitUntil("算作有改动", () => wrapper.find("[data-text-dirty]").exists());
    });

    it("点“编辑”时读不出块：人还在阅读视图，原因写在页头下面", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "text");
        await waitUntil("阅读视图", () => wrapper.find("[data-text-edit]").exists());
        await venue!.endProject();
        await waitUntil("状态槽", () => wrapper.text().includes("世界已断开"), {timeoutMs: 10_000});
        // 断开以后“编辑”点不了；这里是点下去的那一刻刚断开：阅读视图已经发出了“编辑”。
        wrapper.findComponent(EntryText).vm.$emit("edit");
        await waitUntil("写明原因", () => wrapper.find("[data-page-error]").exists());
        expect([wrapper.get("[data-page-error]").text(), wrapper.find("[data-text-editor]").exists()]).toEqual(["读不到最新的文字", false]);
    });

    it("人物分页展开语义档的字段：来历下面能记一句，落在所选位置，值后面多一句", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("页头", () => wrapper.find("h1").exists());
        await switchTab({wrapper, state}, "data:character");
        // 语义档的项点了展开细节（输出 51）：之前记下的各句与“记一句”。
        await waitUntil("现在的状态", () => wrapper.find("[data-condition='现在的状态']").exists());
        await wrapper.get("[data-condition='现在的状态']").trigger("click");
        await waitUntil("记一句的表单", () => wrapper.find("[data-condition-detail] [data-record-form]").exists());
        expect(wrapper.findAll("[data-condition-detail] [data-record-form] input")).toHaveLength(1);
        const form = wrapper.get("[data-condition-detail] [data-record-form]");
        await form.get("input").setValue("对校长起了疑心");
        await form.trigger("submit");
        await waitUntil("记进去了", () => wrapper.find("[data-notice-bar]").exists() && wrapper.get("[data-notice-bar]").text().includes("对校长起了疑心"));
        await waitUntil("细节里多一句", () => wrapper.get("[data-condition-detail]").text().includes("对校长起了疑心"));
    });

    it("累出来的数：写“这个数是几笔累出来的”、保存不可用；记一笔精确档以后值卡少了、流水多了一行", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [change(id, "1", "领了工资", 200), change(id, "2", "买了书", -300)]);
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("流水", () => originRows(wrapper).length === 3);

        const bar = await startEdit(wrapper, "panel.存款");
        await bar.get("input").setValue("500");
        await waitUntil("累出来的数", () => new DOMWrapper(document.body).find("[data-confirm-bar] [role='alert']").exists() && new DOMWrapper(document.body).get("[data-confirm-bar] [role='alert']").text().includes("这个数是几笔累出来的"));
        expect(buttonByText(everywhere(), "保存")!.attributes("disabled")).toBeDefined();
        await buttonByText(everywhere(), "取消")!.trigger("click");

        const form = wrapper.get("[data-record-form]");
        const [what, delta] = form.findAll("input");
        await what!.setValue("捡到钱");
        await delta!.setValue("-200");
        await form.trigger("submit");
        await waitUntil("值卡少了 200", () => wrapper.get("[data-card='panel.存款']").text().includes("700 元"));
        await waitUntil("流水多了一行", () => originRows(wrapper).length === 4);
        expect(originRows(wrapper)[0]).toContain("捡到钱");
        expect(wrapper.get("[data-notice-bar]").text()).toContain("记了一笔：捡到钱");
        expect(wrapper.get("[data-notice-where]").text()).toBe("记在第 2 章");
        expect((wrapper.get("[data-record-form] input").element as HTMLInputElement).value).toBe("");
    });

    it("确认条开着时别处改了这个值：写“这个值刚刚变了”，再点保存就以新值为准写进去；切走再回来确认条与填的值还在", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const first = await open(id);
        await waitUntil("值", () => first.wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab(first, "data:character");
        const bar = await startEdit(first.wrapper, "character.性格");
        await bar.get("textarea").setValue("银发");
        await waitUntil("预览", () => everywhere().find("[data-previewed]").exists());

        first.wrapper.unmount();
        const again = first.remount();
        await waitUntil("回来以后编辑还在", () => everywhere().find("[data-inline-editor] textarea").exists());
        expect((everywhere().get("[data-inline-editor] textarea").element as HTMLTextAreaElement).value).toBe("银发");

        const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
        if (!stored.ok) throw new Error(JSON.stringify(stored.failure));
        const entry = stored.value.object as Entry;
        await publish(other.canon, [{...entry, init: {...entry.init, data: {...entry.init.data, character: {...entry.init.data.character!, fields: {...entry.init.data.character!.fields, 性格: "红发"}}}}}]);
        await waitUntil("这个值刚刚变了", () => everywhere().find("[data-inline-editor] [role='alert']").exists() && everywhere().get("[data-inline-editor] [role='alert']").text().includes("这个值刚刚变了"));
        // 就地改的那两行这时只写原因；保存在新的预览回来以后才可用。
        await waitUntil("重新预览", () => buttonByText(everywhere(), "保存")!.attributes("disabled") === undefined);
        await buttonByText(everywhere(), "保存")!.trigger("click");
        await waitUntil("写进去了", () => again.get("[data-edit='character.性格']").text().includes("银发"));
    });

    it("别的调用方独占写入时“改”不可用，写着它申请时给的那句；它释放以后恢复", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("“改”", () => wrapper.find("[data-edit='character.性格']").exists());

        const lease = await other.canon.hold("第 3 章记账");
        if (!lease.ok) throw new Error(JSON.stringify(lease.failure));
        await waitUntil("不可用", () => wrapper.get("[data-edit='character.性格']").attributes("disabled") !== undefined);
        expect(wrapper.get("[data-edit='character.性格']").attributes("title")).toContain("第 3 章记账");
        await lease.value.release();
        await waitUntil("恢复", () => wrapper.get("[data-edit='character.性格']").attributes("disabled") === undefined);
    });

    it("填的字太长、一次调用装不下：确认条写“这次改动太大，分开改”，不能保存，填的字还在（输出 29）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        await switchTab({wrapper, state}, "data:character");
        const bar = await startEdit(wrapper, "character.性格");
        const long = "长".repeat(Math.ceil(CANON_BUDGET_BYTES / 3) + 1);
        await bar.get("textarea").setValue(long);
        await waitUntil("太大", () => everywhere().get(EDITOR).text().includes("这次改动太大，分开改"), {timeoutMs: 10_000});
        expect(buttonByText(everywhere(), "保存")!.attributes("disabled")).toBeDefined();
        expect((everywhere().get(`${EDITOR.split(", ")[1]} textarea`).element as HTMLTextAreaElement).value).toBe(long);
    });

    it("删除条目：确认框写会牵动多少；确认以后标签留着、显示“这个条目已删除”，顶上有提示", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        await publish(other.canon, [{...person("魔杖"), parent: id}]);
        const {wrapper} = await open(id);
        await waitUntil("值", () => wrapper.find("[data-entry-text] [data-value]").exists());
        // “更多”是浮层菜单（经 Teleport），这里直接发页头的 delete 事件，确认对话框照常走。
        wrapper.findComponent(EntryPage).vm.$emit("delete");
        await waitUntil("确认对话框", () => document.body.textContent?.includes("删除“星瑕”？") ?? false);
        const confirm = [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "删除")!;
        // 没有剧情写到它：为 0 的不写。
        expect([...document.body.querySelectorAll("[data-delete-usage] li")].map((line) => line.textContent)).toEqual(["下面还有 1 个条目"]);
        confirm.click();
        await waitUntil("已删除", () => wrapper.text().includes("这个条目已删除"));
        expect(wrapper.get("[data-notice-bar]").text()).toContain("删除“星瑕”");
    });
});

describe("世界日志是旧格式（project.md 输出 36）", () => {
    it("日志里有格式 2 的一行：页面顶上的横幅写那一行的位置与转换用的命令，条目读不出来", async () => {
        venue = await canonNodeWorld(tmp);
        const writer = await venue.window("writer");
        const star = person("星瑕");
        const id = (await publish(writer.canon, [star]))[star.id]!;
        const status = await writer.canon.call("status", {});
        if (!status.ok) throw new Error(JSON.stringify(status.failure));
        await venue.close();
        const logDir = join(tmp, "Book", ".nbook", "world", "log");
        const segment = (await readdir(logDir)).filter((name) => name.endsWith(".jsonl")).sort().at(-1)!;
        await appendFile(join(logDir, segment), `${JSON.stringify({format: 2, version: status.value.version + 1})}\n`);

        const {open} = await setup();
        const {wrapper} = await open(id);
        await waitUntil("横幅写旧格式与那一行的位置", () => /世界日志还是旧格式（格式 2，.+ 第 \d+ 行）。.*nbook migrate <作品目录>/u.test(wrapper.text()));
        expect(wrapper.text()).not.toContain("世界只读");
    });
});

describe("世界只读（验收 8 的前一半）", () => {
    it("日志里有一行认不出的格式：重新打开以后页面顶上写原因，“改”与“记一笔”都不可用", async () => {
        venue = await canonNodeWorld(tmp);
        const writer = await venue.window("writer");
        const star = person("星瑕");
        const id = (await publish(writer.canon, [star]))[star.id]!;
        const status = await writer.canon.call("status", {});
        if (!status.ok) throw new Error(JSON.stringify(status.failure));
        await venue.close();
        // 接在最后一段末尾写一行认不出的格式（比现在的新）：重放读到它就停，世界只读（canon.project 输出 2、4）。
        const logDir = join(tmp, "Book", ".nbook", "world", "log");
        const segment = (await readdir(logDir)).filter((name) => name.endsWith(".jsonl")).sort().at(-1)!;
        await appendFile(join(logDir, segment), `${JSON.stringify({format: 99, version: status.value.version + 1})}\n`);

        const {open} = await setup();
        const {wrapper, state} = await open(id);
        await waitUntil("状态槽", () => wrapper.text().includes("世界只读"));
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("“改”", () => wrapper.find("[data-edit='panel.存款']").exists());
        expect(wrapper.get("[data-edit='panel.存款']").attributes("disabled")).toBeDefined();
        // 按钮在没填的时候本来就不可用，看输入框：只读时连输入都不让填。
        expect(wrapper.findAll("[data-record-form] input").map((input) => input.attributes("disabled") !== undefined)).toEqual([true, true]);
        // 模块分页的“编辑版式”收拢进“…”菜单，同样不可用且悬停写原因。
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物分页切入", () => wrapper.find("[data-facts-card]").exists() && wrapper.find("[data-layout-more]").exists());
        await wrapper.get("[data-layout-more]").trigger("click");
        await waitUntil("“编辑版式”菜单项", () => document.body.querySelector("[data-layout-edit]") !== null);
        const editItem = document.body.querySelector<HTMLElement>("[data-layout-edit]")!.closest<HTMLElement>("[role='menuitem']")!;
        expect([editItem.getAttribute("aria-disabled") ?? editItem.getAttribute("data-disabled"), editItem.getAttribute("title")]).toEqual([expect.anything(), expect.stringContaining("世界只读")]);
    });
});

describe("专门界面的接口（输出 51 与输入一节的 context）", () => {
    /**
     * 一种允许实例字段的类型“徽章”，默认版式摆它的视图标签 `<BadgeCard />`（tags.md 的视图标签），标签的界面每个字段一个值按钮，点了
     * 就地改；另把 context 的几项写在页上。
     */
    const BADGE = {label: "徽章", namespace: "badge", version: 1, instanceFields: true, fields: [{id: "图案", label: "图案", kind: "text", suggestions: ["龙", "虎"]}, {id: "介绍", label: "介绍", kind: "text"}], layout: "<BadgeCard />"};
    const BADGE_TAG = {title: "徽章卡", display: "block", component: "test.badge.card", uses: ["nbook.canon.panel", "nbook.canon.look", "x.missing"], usage: "徽章。", looks: "一张卡。", example: "<BadgeCard />"};
    const project: PluginDefinition = {id: "test.badge", entries: [], contributions: [{capability: CANON_COMPONENTS_POINT, id: "test.badge.card", declaration: BADGE}, {capability: CANON_TAGS_POINT, id: "test.badge.BadgeCard", declaration: BADGE_TAG}]};
    /** 关掉 `editors` 时不挂 `FieldEditor`（退回确认条）；`twice` 时同一路径挂两份。 */
    const editors = ref(true);
    const twice = ref(false);
    const BadgeView = defineComponent({
        props: TAG_VIEW_PROPS,
        setup(props) {
            const anchors = ref<Record<string, HTMLElement | null>>({});
            const result = ref("");
            return () => {
                const context = props.context as ComponentViewContext;
                const Editor = context.FieldEditor!;
                return h("div", {"data-badge": ""}, [
                    ...context.declarations.map((field) => h("div", {key: field.id, class: "relative"}, [
                        h("button", {"data-edit": `badge.${field.id}`, ref: (element: unknown) => void (anchors.value[field.id] = element as HTMLElement | null), onClick: () => context.edit(field.id, {inline: true})}, String(context.fields[field.id]?.value ?? "填写")),
                        editors.value ? h(Editor, {path: field.id, anchor: anchors.value[field.id] ?? null}) : null,
                        editors.value && twice.value ? h(Editor, {key: "second", path: field.id, anchor: anchors.value[field.id] ?? null}) : null,
                    ])),
                    h("p", {"data-other": ""}, ["nbook.canon.panel", "nbook.canon.look", "nbook.canon.person", "x.missing"].map((type) => context.other!(type).status).join("|")),
                    h("p", {"data-labels": ""}, context.declarations.map((field) => field.label).join("|")),
                    h("p", {"data-editing": ""}, String(context.editing ?? "")),
                    h("p", {"data-result": ""}, result.value),
                    h("button", {"data-add-look": "", onClick: async () => void (result.value = JSON.stringify(await context.addComponent!("nbook.canon.look")))}, "加形象"),
                    h("button", {"data-add-field": "", onClick: async () => void (result.value = JSON.stringify(await context.fieldAdd!({label: "种族", kind: "text"})))}, "加种族"),
                    h("button", {"data-add-taken": "", onClick: async () => {
                        const outcome = await context.fieldAdd!({label: "图案", kind: "text"});
                        result.value = outcome.ok ? "ok" : "refused";
                    }}, "加重名"),
                    h("button", {"data-remove-field": "", onClick: async () => void (result.value = JSON.stringify(await context.fieldRemove!("种族")))}, "去掉种族"),
                    h("button", {"data-rename-field": "", onClick: async () => void (result.value = JSON.stringify(await context.fieldRename!("种族", "血统")))}, "种族改名"),
                    h("button", {"data-restore-field": "", onClick: async () => void (result.value = JSON.stringify(await context.fieldRestore!("种族")))}, "恢复种族"),
                    h("button", {"data-show-missing": "", onClick: () => context.showTab!("x.missing")}, "切到没有的分页"),
                    h("p", {"data-removed": ""}, (context.removedFields ?? []).map((field) => field.label).join("|")),
                ]);
            };
        },
    });
    const browser: PluginDefinition = {
        id: "test.badge",
        entries: [{
            id: "browser", location: "browser", activationEvents: ["onStartup"],
            contributions: [{capability: CANON_TAG_VIEWS_POINT, id: "test.badge.BadgeCard", declaration: {title: "徽章卡"}}],
            activate: () => ({contributions: {[CANON_TAG_VIEWS_POINT]: {"test.badge.BadgeCard": {load: () => Promise.resolve(BadgeView)}}}}),
        }],
    };

    async function badgePage() {
        editors.value = true;
        twice.value = false;
        const {other, open} = await setup([project], [browser]);
        const star = person("星瑕");
        star.init.data.badge = {type: "test.badge.card", version: 1, enabled: true, fields: {图案: "龙", 介绍: null}, declared: []};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const opened = await open(id);
        await switchTab(opened, "data:badge");
        await waitUntil("徽章的界面", () => opened.wrapper.find("[data-badge]").exists());
        return {...opened, other, id};
    }
    const editorOf = (path: string): Element | null => document.body.querySelector(`[data-field-editor="${path}"]`);
    const buttonByText = (wrapper: ReturnType<typeof mount> | DOMWrapper<Element>, label: string) => wrapper.findAll("button").find((button) => button.text() === label);

    it("就地改：挂着编辑器时不出确认条，在浮层里改、保存（值没改时保存不可用）；Escape 放弃；没挂编辑器时退回确认条；同一路径挂两份卸一份照旧", async () => {
        const {wrapper, state} = await badgePage();
        await wrapper.get("[data-edit='badge.图案']").trigger("click");
        await waitUntil("浮层里的编辑器", () => editorOf("badge.图案") !== null);
        expect(new DOMWrapper(document.body).find("[data-confirm-bar]").exists()).toBe(false);
        expect(wrapper.get("[data-editing]").text()).toBe("图案");
        const saveOf = (path: string) => [...editorOf(path)!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "保存")!;
        // 打开时填的就是现在的值：预览回来了也没有可存的（输出 16）。
        await waitUntil("预览", () => editorOf("badge.图案")?.querySelector("[data-previewed]") != null);
        expect(saveOf("badge.图案").disabled).toBe(true);
        // 有建议值的文字：输入框加候选，值就是输入框里的字。
        const input = editorOf("badge.图案")!.querySelector<HTMLInputElement>("[data-suggest-input] input")!;
        input.value = "凤";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("改了以后保存可用", () => editorOf("badge.图案")?.querySelector("[data-previewed]") != null && !saveOf("badge.图案").disabled);
        saveOf("badge.图案").click();
        await waitUntil("保存了、编辑器收起", () => wrapper.get("[data-edit='badge.图案']").text() === "凤" && editorOf("badge.图案") === null);
        expect(state.edit).toBeNull();

        await wrapper.get("[data-edit='badge.介绍']").trigger("click");
        await waitUntil("编辑器", () => editorOf("badge.介绍") !== null);
        editorOf("badge.介绍")!.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("放弃了", () => state.edit === null && editorOf("badge.介绍") === null);

        // 焦点不在输入框里时，落到页面上的 Escape（浮层自己的监听）也是放弃：下面组字那一段的否定断言靠它才有意义。
        await wrapper.get("[data-edit='badge.图案']").trigger("click");
        await waitUntil("编辑器", () => editorOf("badge.图案") !== null);
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("页面上的 Escape 放弃了", () => state.edit === null && editorOf("badge.图案") === null);

        // 输入法组字中按 Escape 不算放弃。
        await wrapper.get("[data-edit='badge.图案']").trigger("click");
        await waitUntil("编辑器", () => editorOf("badge.图案") !== null);
        const composing = editorOf("badge.图案")!.querySelector<HTMLInputElement>("[data-suggest-input] input")!;
        composing.dispatchEvent(new CompositionEvent("compositionstart", {bubbles: true}));
        composing.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, isComposing: true}));
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, isComposing: true}));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        expect(state.edit?.path).toBe("badge.图案");
        composing.dispatchEvent(new CompositionEvent("compositionend", {bubbles: true}));
        composing.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("组字结束后 Escape 放弃", () => state.edit === null);

        editors.value = false;
        await wrapper.get("[data-edit='badge.介绍']").trigger("click");
        await waitUntil("确认条", () => new DOMWrapper(document.body).find("[data-confirm-bar]").exists());
        await buttonByText(new DOMWrapper(document.body), "取消")!.trigger("click");

        editors.value = true;
        twice.value = true;
        await wrapper.get("[data-edit='badge.介绍']").trigger("click");
        await waitUntil("编辑器", () => document.body.querySelectorAll("[data-field-editor='badge.介绍']").length > 0);
        twice.value = false;
        await waitUntil("卸掉一份", () => document.body.querySelectorAll("[data-field-editor='badge.介绍']").length === 1);
        expect(new DOMWrapper(document.body).find("[data-confirm-bar]").exists()).toBe(false);
    });

    it("就地改：保存在途时 Escape 与“取消”都不算放弃；这时点了另一个值，保存回来以后那一份留着；草稿所在的字段被去掉时草稿清掉，不退回确认条", async () => {
        const {wrapper, state} = await badgePage();
        await wrapper.get("[data-edit='badge.介绍']").trigger("click");
        await waitUntil("编辑器", () => editorOf("badge.介绍") !== null);
        const input = editorOf("badge.介绍")!.querySelector("input")!;
        input.value = "一枚旧徽章";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("预览", () => editorOf("badge.介绍")?.querySelector("[data-previewed]") != null);
        const buttons = () => [...editorOf("badge.介绍")!.querySelectorAll("button")];
        buttons().find((button) => button.textContent?.trim() === "保存")!.click();
        // 保存的请求已经发出（`saving` 在点下去的同一刻就是真）：这时的 Escape 与“取消”都不放弃。
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        buttons().find((button) => button.textContent?.trim() === "取消")!.click();
        expect(state.edit?.path).toBe("badge.介绍");
        // 还在保存时点了“图案”：保存回来只收起“介绍”那一份，“图案”的编辑留着。
        (wrapper.get("[data-edit='badge.图案']").element as HTMLButtonElement).click();
        expect(state.edit?.path).toBe("badge.图案");
        await waitUntil("保存了", () => wrapper.get("[data-edit='badge.介绍']").text() === "一枚旧徽章");
        await waitUntil("“介绍”的编辑器收起", () => editorOf("badge.介绍") === null);
        expect(state.edit?.path).toBe("badge.图案");
        expect(editorOf("badge.图案")).not.toBeNull();
        editorOf("badge.图案")!.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("放弃了“图案”", () => state.edit === null);

        await wrapper.get("[data-add-field]").trigger("click");
        await waitUntil("加上种族", () => wrapper.find("[data-edit='badge.种族']").exists());
        await wrapper.get("[data-edit='badge.种族']").trigger("click");
        await waitUntil("编辑器", () => editorOf("badge.种族") !== null);
        await wrapper.get("[data-remove-field]").trigger("click");
        await waitUntil("去掉了", () => wrapper.get("[data-removed]").text() === "种族");
        expect(state.edit).toBeNull();
        expect(new DOMWrapper(document.body).find("[data-confirm-bar]").exists()).toBe(false);
    });

    it("context：别的模块只认 uses 列了的，没加过、加上以后、去掉以后，没登记的；加一项、重名被拒、改名、去掉以后列在去掉过的里、恢复；切到没有的分页什么也不做", async () => {
        const {wrapper, state, other, id} = await badgePage();
        await waitUntil("别的模块", () => wrapper.get("[data-other]").text() === "present|absent|absent|unavailable");
        // 徽章类型没声明图标：分页用通用的“模块”图标（输出 9）。
        const badgeTab = wrapper.findAll('[role="tab"]').find((tab) => tab.text().trim() === "徽章");
        expect([...(badgeTab?.element.querySelector("[class*='i-lucide-']")?.classList ?? [])].find((item) => item.startsWith("i-lucide-"))).toBe("i-lucide-layers");
        await wrapper.get("[data-add-look]").trigger("click");
        await waitUntil("加上形象", () => wrapper.get("[data-other]").text() === "present|present|absent|unavailable");
        const status = await other.canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const removed = await other.canon.call("editEntries", {input: {requestId: "remove-look", by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "去掉形象", ops: [{op: "component", entry: id, type: "nbook.canon.look", action: "remove"}]}} as never);
        expect(removed.ok).toBe(true);
        await waitUntil("去掉过形象", () => wrapper.get("[data-other]").text() === "present|removed|absent|unavailable");
        await wrapper.get("[data-show-missing]").trigger("click");
        expect(state.tab).toBe("data:badge");

        await wrapper.get("[data-add-field]").trigger("click");
        await waitUntil("加上种族", () => wrapper.findAll("[data-edit]").some((button) => button.attributes("data-edit") === "badge.种族"));
        await wrapper.get("[data-add-taken]").trigger("click");
        await waitUntil("重名被拒", () => wrapper.get("[data-result]").text() === "refused");
        await wrapper.get("[data-rename-field]").trigger("click");
        await waitUntil("改了名", () => wrapper.get("[data-labels]").text() === "图案|介绍|血统");
        await wrapper.get("[data-remove-field]").trigger("click");
        await waitUntil("去掉过的", () => wrapper.get("[data-removed]").text() === "血统");
        expect(wrapper.findAll("[data-edit]").some((button) => button.attributes("data-edit") === "badge.种族")).toBe(false);
        await wrapper.get("[data-restore-field]").trigger("click");
        await waitUntil("恢复了", () => wrapper.get("[data-labels]").text() === "图案|介绍|血统" && wrapper.get("[data-removed]").text() === "");
    });
    it("视图标签按摆在哪里拿入口：自己模块的分页里可写；主文字与别的模块的分页里只读（写“去‘徽章’分页改”、记一笔被拒、没有编辑器与加字段）；没交界面的写原因、下面是字段表；<Fields> 画按属性挑的模块", async () => {
        /** 把拿到的入口写在页上：可不可写、`blocked` 的字、有没有写入的成员；按钮试记一笔。 */
        const ProbeView = defineComponent({
            props: TAG_VIEW_PROPS,
            setup(props) {
                const result = ref("");
                return () => {
                    const context = props.context as ComponentViewContext;
                    const parts = [context.blocked === null ? "可写" : port.t(context.blocked), context.FieldEditor === undefined ? "无编辑器" : "有编辑器", context.fieldAdd === undefined ? "无加字段" : "有加字段"];
                    return h("div", {"data-probe": ""}, [
                        h("p", {"data-probe-context": ""}, parts.join("|")),
                        h("button", {"data-probe-record": "", onClick: async () => {
                            const outcome = await context.record("介绍", {text: "一句"});
                            result.value = outcome.ok ? "ok" : port.t(outcome.reason);
                        }}, "记一笔"),
                        h("p", {"data-probe-result": ""}, result.value),
                    ]);
                };
            },
        });
        const probeProject: PluginDefinition = {...project, contributions: [
            ...project.contributions!,
            {capability: CANON_TAGS_POINT, id: "test.badge.BadgeProbe", declaration: {title: "徽章探针", display: "block", component: "test.badge.card", usage: "探针。", looks: "一行。", example: "<BadgeProbe />"}},
            {capability: CANON_TAGS_POINT, id: "test.badge.BadgeGone", declaration: {title: "徽章旧卡", display: "block", component: "test.badge.card", usage: "没交界面。", looks: "一行。", example: "<BadgeGone />"}},
        ]};
        const probeBrowser: PluginDefinition = {
            id: "test.badge",
            entries: [{
                id: "browser", location: "browser", activationEvents: ["onStartup"],
                contributions: [{capability: CANON_TAG_VIEWS_POINT, id: "test.badge.BadgeProbe", declaration: {title: "徽章探针"}}],
                activate: () => ({contributions: {[CANON_TAG_VIEWS_POINT]: {"test.badge.BadgeProbe": {load: () => Promise.resolve(ProbeView)}}}}),
            }],
        };
        const {other, open} = await setup([probeProject], [probeBrowser]);
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "<BadgeProbe />"}, {id: "b2", source: '<Fields module="badge" />'}];
        star.init.data.character!.layout = "<BadgeProbe />";
        star.init.data.badge = {type: "test.badge.card", version: 1, enabled: true, fields: {图案: "龙", 介绍: null}, declared: [], layout: '<BadgeProbe />\n\n<BadgeGone />\n\n<Fields module="badge" />'};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        const READ_ONLY = "去“徽章”分页改|无编辑器|无加字段";
        const probe = (): string => wrapper.find("[data-probe-context]").exists() ? wrapper.get("[data-probe-context]").text() : "";
        const editButtons = () => wrapper.findAll("[data-field-table] [data-edit]");

        await switchTab({wrapper, state}, "text");
        await waitUntil("主文字里的探针", () => probe() === READ_ONLY);
        await wrapper.get("[data-probe-record]").trigger("click");
        await waitUntil("记一笔被拒", () => wrapper.get("[data-probe-result]").text() === "去“徽章”分页改");
        await waitUntil("主文字里的字段表", () => editButtons().length > 0);
        expect(editButtons().every((button) => button.attributes("disabled") !== undefined)).toBe(true);
        // `<Fields>` 同视图标签整块画：字段表不套在标签小块的按钮里（按钮里不能再有“改”）。
        const unwrapped = (): boolean => wrapper.findAll("[data-field-table]").every((table) => table.element.parentElement?.closest("button") === null);
        expect(unwrapped()).toBe(true);

        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物分页里的探针", () => probe() === READ_ONLY);

        await switchTab({wrapper, state}, "data:badge");
        await waitUntil("徽章分页里的探针", () => probe() === "可写|有编辑器|有加字段");
        const fallback = wrapper.get("[data-tag-fallback]");
        expect(fallback.text()).toContain("徽章旧卡：插件没有交这个标签的界面");
        expect(fallback.find("[data-field-table]").exists()).toBe(true);
        expect(editButtons().length).toBeGreaterThan(0);
        expect(editButtons().every((button) => button.attributes("disabled") === undefined)).toBe(true);
        expect(unwrapped()).toBe(true);
        expect(wrapper.find("[data-module-value]").exists()).toBe(false);
    });
});

describe("人物与形象两个分页（输出 49 到 52）", () => {
    const LOOK = {type: "nbook.canon.look", version: 1, enabled: true, declared: [], fields: {
        立绘: {图片: "插图/星瑕.png", 说明: "立绘"},
        外貌: null,
        服装: [{id: "i1", label: "便装", 样子: "连帽衫", 图片: null}, {id: "i2", label: "学院制服", 样子: "藏青外套", 图片: null}],
        现在穿的: "便装",
    }};

    it("短项填完立刻回车：预览还没回来也保存进去，不吞掉这一下（输出 51）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("身份", () => wrapper.find("[data-edit='character.身份']").exists());
        await wrapper.get("[data-edit='character.身份']").trigger("click");
        const editor = (): Element | null => document.body.querySelector("[data-field-editor='character.身份']");
        await waitUntil("浮层", () => editor()?.querySelector("input") !== null && editor()?.querySelector("input") !== undefined);
        const input = editor()!.querySelector<HTMLInputElement>("input")!;
        input.value = "学生";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        // 回车是下一个键盘事件（真实输入里不会和这次输入在同一段同步代码里）；离 300 毫秒的预览停顿还远。
        await nextTick();
        expect(editor()!.querySelector("[data-previewed]")).toBeNull();
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("存进去、浮层收起", () => wrapper.get("[data-edit='character.身份']").text().includes("学生") && editor() === null);
        expect(state.edit).toBeNull();
    });

    it("短项回车：预览说有别的变化（多了一条待处理）时不存，停在预览上，再按一次才存；回车以后又打字，回车作废（输出 51）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const character = star.init.data.character!;
        star.init.data.character = {...character, fields: {...character.fields, 身高: 160}, declared: [{id: "身高", label: "身高", kind: "number", unit: "厘米"}]};
        const id = (await publish(other.canon, [star]))[star.id]!;
        // 第 2 章正文写身高 160：现在对得上，改成别的数就多一条“核对点不符”。
        const checkId = `tmp:${nextId()}`;
        await publish(other.canon, [{ref: {kind: "check", id: checkId}, after: {id: checkId, at: {entry: id, path: "character.身高"}, value: 160, told: {source: "note", quote: "身高 160"}, place: await endOf(other.canon, "2")}}]);
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        const editorOf = (path: string): Element | null => document.body.querySelector(`[data-field-editor='${path}']`);
        const type = async (path: string, value: string): Promise<HTMLInputElement> => {
            await waitUntil(path, () => wrapper.find(`[data-edit='${path}']`).exists());
            if (editorOf(path) === null) await wrapper.get(`[data-edit='${path}']`).trigger("click");
            await waitUntil("浮层", () => editorOf(path)?.querySelector("input") != null);
            const input = editorOf(path)!.querySelector<HTMLInputElement>("input")!;
            input.value = value;
            input.dispatchEvent(new Event("input", {bubbles: true}));
            await nextTick();
            return input;
        };
        const enter = (input: HTMLInputElement): void => void input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));

        const height = await type("character.身高", "170");
        enter(height);
        await waitUntil("预览写出多了的待处理", () => editorOf("character.身高")?.textContent?.includes("多了 1 条待处理") === true);
        expect(wrapper.get("[data-edit='character.身高']").text()).toContain("160");
        expect(state.edit).not.toBeNull();
        // 作者看过了，再按一次回车才存。
        enter(height);
        await waitUntil("存进去、浮层收起", () => wrapper.get("[data-edit='character.身高']").text().includes("170") && editorOf("character.身高") === null);

        // 回车以后、预览回来之前又改了字：那一下回车作废，新的预览回来也不存。
        const identity = await type("character.身份", "学生");
        enter(identity);
        await type("character.身份", "学生会长");
        await waitUntil("新的预览", () => editorOf("character.身份")?.querySelector("[data-previewed]") != null);
        // 预览回来的同一刻要是发出了保存，“保存”就已经不可用（保存在途）；它可用，说明没有替作者存。
        const save = [...editorOf("character.身份")!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "保存")!;
        expect(save.disabled).toBe(false);
        expect(wrapper.get("[data-edit='character.身份']").text()).not.toContain("学生");
    });

    it("藏书票：有立绘时画图，点了切到形象分页；没有图时画单字，点了在右侧抽屉里选图，没有形象模块的先加上（输出 6、49）", async () => {
        const {other, open} = await setup();
        const withLook = person("星瑕");
        withLook.init.data.look = structuredClone(LOOK);
        const without = person("星瑾");
        // 有形象模块、立绘没有图，第 2 章开头出场。
        const blankLook = person("哥哥", {appears: await startOf(other.canon, "2")});
        blankLook.init.data.look = {...structuredClone(LOOK), fields: {...structuredClone(LOOK.fields), 立绘: null}};
        const ids = await publish(other.canon, [withLook, without, blankLook]);
        const plate = (opened: Opened, kind: "image" | "glyph") => opened.wrapper.find(`[data-entry-portrait='${kind}']`);
        const first = await open(ids[withLook.id]!);
        await waitUntil("藏书票里的立绘", () => plate(first, "image").exists() && plate(first, "image").find("[data-canon-image='插图/星瑕.png']").exists());
        expect(first.wrapper.get("[data-entry-facts]").text()).toContain("一开始就在");
        await plate(first, "image").trigger("click");
        await waitUntil("切到形象分页", () => first.state.tab === "data:look" && first.wrapper.find("[data-look-card]").exists());

        const third = await open(ids[blankLook.id]!);
        await waitUntil("页头写第 2 章 · 那一拍之前", () => third.wrapper.find("[data-entry-facts]").exists() && third.wrapper.get("[data-entry-facts]").text().includes("第 2 章 · 「第 2 章的开头」之前"));
        expect(plate(third, "glyph").text()).toContain("哥");

        const second = await open(ids[without.id]!);
        await waitUntil("能点的单字", () => second.wrapper.find("button[data-entry-portrait='glyph']:not([disabled])").exists());
        expect(plate(second, "glyph").text()).toContain("瑾");
        await plate(second, "glyph").trigger("click");
        await waitUntil("加上形象、抽屉里选图", () => second.state.edit?.path === "look.立绘" && document.body.querySelector("[data-confirm-drawer]") !== null);
        const stored = await storedEntry(other, ids[without.id]!);
        expect(Object.keys(stored.init.data)).toContain("look");
    });

    it("形象分页：点某一套的“换上”，现在穿的的编辑里填好这一套、预选“剧情里变了”，保存以后在所选位置上换了，旁边写“第 2 章改过”", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.look = structuredClone(LOOK);
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:look");
        await waitUntil("衣柜", () => wrapper.find("[data-put-on='i2']").exists());
        expect(wrapper.get("[data-outfit='i1']").text()).toContain("穿着");
        await wrapper.get("[data-put-on='i2']").trigger("click");
        const editor = (): Element | null => document.body.querySelector("[data-field-editor='look.现在穿的']");
        await waitUntil("现在穿的的编辑", () => editor()?.querySelector("input") !== null && editor()?.querySelector("input") !== undefined);
        expect(editor()!.querySelector<HTMLInputElement>("[data-suggest-input] input")!.value).toBe("学院制服");
        expect(state.edit).toMatchObject({path: "look.现在穿的", intent: "story", value: "学院制服"});
        await waitUntil("预览", () => editor()?.querySelector("[data-previewed]") != null);
        [...editor()!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "保存")!.click();
        await waitUntil("换上了", () => wrapper.get("[data-outfit='i2']").text().includes("穿着") && wrapper.get("[data-fact='现在穿的']").text().includes("第 2 章改过"));
        // “剧情里变了”在所选位置记一条变更：提示写那一章。
        expect(wrapper.get("[data-notice-where]").text()).toBe("记在第 2 章");

        // 现在穿的的建议值是衣柜里各套的名字：清空输入框、聚焦时全列出来。
        await wrapper.get("[data-edit='look.现在穿的']").trigger("click");
        await waitUntil("现在穿的的编辑", () => editor()?.querySelector("[data-suggest-input] input") != null);
        const field = editor()!.querySelector<HTMLInputElement>("[data-suggest-input] input")!;
        field.value = "";
        field.dispatchEvent(new Event("input", {bubbles: true}));
        field.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
        await waitUntil("建议值", () => [...document.body.querySelectorAll("[role='option']")].map((option) => option.textContent?.trim()).join("|") === "便装|学院制服");
    });

    it("添加一项资料：点模板“种族”加上一项，是自己加的（行尾有“更多”），模板里不再列它", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物分页", () => wrapper.find("[data-add-field]").exists());
        await wrapper.get("[data-add-field]").trigger("click");
        await waitUntil("模板", () => document.body.querySelector("[data-preset='种族']") !== null);
        (document.body.querySelector("[data-preset='种族']") as HTMLElement).click();
        await waitUntil("加上了种族", () => wrapper.find("[data-fact='种族'] [data-more='种族']").exists());
        expect(document.body.querySelector("[data-preset='种族']")).toBeNull();
    });

    it("成段的文字：编辑层是原文下方的浮层、原文留着；点编辑层外面不收起，再点原文只回到输入框，填的字都还在（切走再回来也在，输出 7、51）；按 Escape 放弃，值不变", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        // 性格在人物的默认版式里是一段“小标题加值”（w00055 t08），值本身是就地改的按钮；原文那一节是它所在的块。
        await waitUntil("性格", () => wrapper.find("[data-edit='character.性格']").exists());
        const passage = () => wrapper.get("[data-module-value='character.性格']").element.closest("[data-block]")!;
        const before = passage().textContent;
        const editor = (): Element | null => document.body.querySelector("[data-field-editor='character.性格']");
        await wrapper.get("[data-edit='character.性格']").trigger("click");
        await waitUntil("编辑层", () => editor()?.querySelector("textarea") != null);
        const area = editor()!.querySelector("textarea")!;
        area.value = "嘴硬心软";
        area.dispatchEvent(new Event("input", {bubbles: true}));
        // 编辑层在浮层里，不在原文那一节里：原文留着、看得到（不藏起来）。
        expect(passage().contains(editor())).toBe(false);
        expect(passage().textContent).toBe(before);
        // 点别处（后一段的原文）不放弃，作者切到别的标签再回来时它还在。照浏览器的先后：先按下，焦点再移到点的那个按钮上
        // （在 happy-dom 里只发 pointerdown，短项的浮层也不会收起，这一条就测不出“点外面不收起”）。
        const outside = wrapper.get<HTMLElement>("[data-edit='character.说话方式']").element;
        outside.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        outside.focus();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await nextTick();
        expect(state.edit?.path).toBe("character.性格");
        expect(editor()?.querySelector("textarea")?.value).toBe("嘴硬心软");
        // 再点原文：不重开（重开会换回原文），焦点回到输入框。
        (document.activeElement as HTMLElement | null)?.blur();
        await wrapper.get("[data-edit='character.性格']").trigger("click");
        await nextTick();
        expect(editor()?.querySelector("textarea")?.value).toBe("嘴硬心软");
        expect(document.activeElement).toBe(editor()?.querySelector("textarea"));
        editor()!.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("放弃了", () => state.edit === null && editor() === null);
        expect(passage().textContent).toBe(before);
    });

    it("现在的状态：点开是细节，点“改起点”时编辑浮层锚在这一行下方、细节收起，不出页面顶上的确认条", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("现在的状态", () => wrapper.find("[data-condition='现在的状态']").exists());
        await wrapper.get("[data-condition='现在的状态']").trigger("click");
        await waitUntil("细节", () => wrapper.find("[data-condition-detail] [data-edit='character.现在的状态']").exists());
        await wrapper.get("[data-condition-detail] [data-edit='character.现在的状态']").trigger("click");
        await waitUntil("编辑层", () => document.body.querySelector("[data-field-editor='character.现在的状态'] textarea") !== null);
        expect(new DOMWrapper(document.body).find("[data-confirm-bar]").exists()).toBe(false);
        await waitUntil("细节收起", () => !wrapper.find("[data-condition-detail]").exists());
    });

    it("自己加的列表（Agent 能加别的种类）卡片画不了：在人物分页下面的通用字段表里，不从这一页消失", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const character = star.init.data.character!;
        star.init.data.character = {...character, declared: [{id: "随身物", label: "随身物", kind: "list", item: [{id: "说明", label: "说明", kind: "text"}]}], fields: {...character.fields, 随身物: [{id: "e1", label: "怀表", 说明: "旧的"}]}};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("通用字段表", () => wrapper.find("[data-character-view] [data-field-table]").exists() && wrapper.get("[data-character-view] [data-field-table]").text().includes("怀表"));
        expect(wrapper.find("[data-fact='随身物']").exists()).toBe(false);
    });
});

describe("技能、物品栏、关系三个分页（输出 58）", () => {
    it("物品栏：说明跟在名字后面，数量 1 不写、3 写“×3”；点数量在锚在它上面的浮层里改，保存以后写回这一项、焦点回到数量", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.bag = {type: "nbook.canon.bag", version: 1, enabled: true, fields: {物品: [{id: "b1", label: "魔杖", 说明: "折叠起来像一支笔", 数量: 1}, {id: "b2", label: "魔力结晶", 数量: 3}]}};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:bag");
        await waitUntil("物品栏", () => wrapper.find("[data-module-list='bag'] [data-count='b2']").exists());
        expect(wrapper.get("[data-element='b1']").text()).toContain("折叠起来像一支笔");
        expect(wrapper.get("[data-count='b1']").text()).toBe("");
        expect(wrapper.get("[data-count='b1']").attributes("aria-label")).toBe("魔杖的数量：1");
        expect(wrapper.get("[data-count='b2']").text()).toBe("×3");

        await wrapper.get("[data-count='b2']").trigger("click");
        const editor = (): Element | null => document.body.querySelector("[data-field-editor='bag.物品[b2].数量']");
        await waitUntil("数量的浮层", () => editor()?.querySelector("input") != null);
        const input = editor()!.querySelector<HTMLInputElement>("input")!;
        expect(input.value).toBe("3");
        // 一项的子字段说不出最近在哪一章定下（来历按元素算）：二选一写“改设定”，不写“从最初起”。
        expect(editor()!.textContent).toContain("改设定");
        expect(editor()!.textContent).not.toContain("从最初起");
        input.value = "5";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("写回这一项", () => wrapper.get("[data-count='b2']").text() === "×5" && editor() === null);
        await waitUntil("焦点回到数量", () => document.activeElement === wrapper.get("[data-count='b2']").element);
        const read = await other.canon.call("object", {ref: {kind: "entry", id}});
        if (!read.ok) throw new Error(JSON.stringify(read.failure));
        expect((read.value.object as Entry).init.data.bag!.fields.物品).toEqual([{id: "b1", label: "魔杖", 说明: "折叠起来像一支笔", 数量: 1}, {id: "b2", label: "魔力结晶", 数量: 5}]);
    });

    it("物品栏：没写数量的一项（Agent 与旧数据会这样写）点了照样就地改，不报“刚刚变了”；浮层开着时这一项在别处被去掉，浮层关上、草稿清掉", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.bag = {type: "nbook.canon.bag", version: 1, enabled: true, fields: {物品: [{id: "b1", label: "信"}, {id: "b2", label: "药", 数量: 2}]}};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:bag");
        await waitUntil("物品栏", () => wrapper.find("[data-count='b1']").exists());
        const editorOf = (element: string): Element | null => document.body.querySelector(`[data-field-editor='bag.物品[${element}].数量']`);
        await wrapper.get("[data-count='b1']").trigger("click");
        await waitUntil("浮层", () => editorOf("b1")?.querySelector("input") != null);
        const input = editorOf("b1")!.querySelector<HTMLInputElement>("input")!;
        input.value = "2";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("写回", () => wrapper.get("[data-count='b1']").text() === "×2" && editorOf("b1") === null);

        await wrapper.get("[data-count='b2']").trigger("click");
        await waitUntil("药的浮层", () => editorOf("b2")?.querySelector("input") != null);
        const status = await other.canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const removed = await other.canon.call("editEntries", {input: {requestId: `elsewhere-${nextId()}`, by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "别处去掉药", ops: [{op: "listRemove", at: {entry: id, path: "bag.物品[b2]"}}]}} as never);
        expect(removed.ok).toBe(true);
        await waitUntil("浮层关上、草稿清掉", () => editorOf("b2") === null && state.edit === null && !wrapper.find("[data-count='b2']").exists());
    });

    it("技能：一行写名字、等级、消耗，下面是说明；点名字打开这一项的对话框、带着原值；“添加技能”打开加一项的对话框；空着时写“还没有技能”", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.skill = {type: "nbook.canon.skill", version: 1, enabled: true, fields: {技能: [{id: "s1", label: "回溯", 说明: "倒回几秒", 等级: "熟练", 消耗: "魔力 1000"}]}};
        const empty = person("星瑾");
        empty.init.data.skill = {type: "nbook.canon.skill", version: 1, enabled: true, fields: {技能: []}};
        const ids = await publish(other.canon, [star, empty]);
        const {wrapper, state} = await open(ids[star.id]!);
        await switchTab({wrapper, state}, "data:skill");
        await waitUntil("技能分页", () => wrapper.find("[data-module-list='skill'] [data-element='s1']").exists());
        expect(wrapper.get("[data-element='s1']").text().replace(/\s+/gu, "")).toBe("回溯熟练倒回几秒消耗：魔力1000");

        await wrapper.get("[data-edit-element='s1']").trigger("click");
        await waitUntil("对话框带着原值", () => document.body.querySelector<HTMLInputElement>("[data-element-dialog] input")?.value === "回溯");
        // 说明、等级、消耗各一栏，带着原值。
        expect(["说明", "等级", "消耗"].map((label) => document.body.querySelector<HTMLTextAreaElement | HTMLInputElement>(`[data-element-dialog] [aria-label='${label}']`)?.value)).toEqual(["倒回几秒", "熟练", "魔力 1000"]);
        document.body.querySelector("[data-element-dialog]")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("对话框关了", () => document.body.querySelector("[data-element-dialog]") === null);
        await wrapper.get("[data-list-add]").trigger("click");
        await waitUntil("加一项的对话框", () => document.body.querySelector("[role='dialog']")?.textContent?.includes("给“技能”加一项") === true && document.body.querySelector<HTMLInputElement>("[data-element-dialog] input")?.value === "");

        const other2 = await open(ids[empty.id]!);
        await switchTab(other2, "data:skill");
        await waitUntil("空着", () => other2.wrapper.find("[data-module-list='skill'] [data-list-empty]").exists());
        expect(other2.wrapper.get("[data-list-empty]").text()).toBe("还没有技能");
    });

    it("关系：对象名是指向那个条目的链接，后面是关系、下面是备注；关系空着写“什么关系”", async () => {
        const {other, open} = await setup();
        const star = {...person("星瑕"), type: "人物"};
        const sister = {...person("星瑾"), type: "人物"};
        const spirit = {...person("魔法精灵"), type: "人物"};
        const ids = await publish(other.canon, [sister, spirit]);
        star.init.data.rel = {type: "nbook.canon.rel", version: 1, enabled: true, fields: {关系: [{id: ids[sister.id]!, 关系: "妹妹", 备注: "相依为命"}, {id: ids[spirit.id]!, 关系: null, 备注: null}]}};
        const starId = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(starId);
        await switchTab({wrapper, state}, "data:rel");
        await waitUntil("关系分页", () => wrapper.find(`[data-module-list='rel'] [data-open-entry='${ids[sister.id]!}']`).exists());
        const rows = wrapper.findAll("[data-module-list='rel'] [data-element]").map((row) => row.text().replace(/\s+/gu, ""));
        expect(rows).toEqual(["星瑾妹妹相依为命——", "魔法精灵什么关系——"]);
    });
});

describe("组织、地点、物品、物种的分页（输出 59）", () => {
    /** 一个只带某个第三期模块的条目：主文字里不提数值，免得混进别的分页。 */
    const withModule = (name: string, kind: string, namespace: string, type: string, fields: Record<string, unknown>): Entry => ({...person(name, {type: kind}), init: {name, aliases: [], summary: "", text: [], data: {[namespace]: {type, version: 1, enabled: true, fields}}}});

    it("组织：资料卡写性质、首领、据点、存续，下面是现状（空着写声明的提示）；没有徽记时短资料下面是“添加图片”，点了在原地打开选图；简介在卡下面一节；加上的预设项排进短资料", async () => {
        const {other, open} = await setup();
        const org = withModule("魔法少女部", "组织", "org", "nbook.canon.org", {性质: "秘密结社", 徽记: null, 简介: "替官方处理超凡事件", 首领: null, 据点: null, 成员: [], 存续: "存续", 现状: null});
        const id = (await publish(other.canon, [org]))[org.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:org");
        await waitUntil("组织资料", () => wrapper.find("[data-facts-card='org'] [data-fact='性质']").exists());
        const card = () => wrapper.get("[data-facts-card='org']");
        expect(card().findAll("[data-fact]").map((row) => row.attributes("data-fact"))).toEqual(["性质", "首领", "据点", "存续"]);
        expect(card().find("[data-character-card]").exists()).toBe(false);
        expect(card().get("[data-condition]").text()).toContain("此刻的处境");
        // 简介是版式里的一节（小标题加值），不在卡里。
        await waitUntil("简介一节", () => wrapper.text().includes("替官方处理超凡事件"));
        expect(card().text()).not.toContain("替官方处理超凡事件");

        await card().get("[data-add-image]").trigger("click");
        await waitUntil("原地选图", () => document.body.querySelector("[data-field-editor='org.徽记']") !== null);
        expect(state.edit?.path).toBe("org.徽记");
        document.body.querySelector("[data-field-editor='org.徽记']")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("选图关上", () => document.body.querySelector("[data-field-editor='org.徽记']") === null);

        await card().get("[data-add-field]").trigger("click");
        await waitUntil("预设", () => document.body.querySelector("[data-preset='规模']") !== null);
        (document.body.querySelector("[data-preset='规模']") as HTMLElement).click();
        await waitUntil("规模排进短资料", () => wrapper.find("[data-facts-card='org'] [data-fact='规模']").exists());
        expect(card().findAll("[data-fact]").map((row) => row.attributes("data-fact"))).toEqual(["性质", "首领", "据点", "存续", "规模"]);
    });

    it("地点的图是横版、物品的图是方的；有图时点图原地换；物品的短资料是性质、持有者、存放地，引用写成那个条目的名字", async () => {
        const {other, open} = await setup();
        const home = withModule("星家", "地点", "place", "nbook.canon.place", {性质: "建筑", 图片: {图片: "插图/星家.png", 说明: "客厅"}, 风貌: null, 归属: null, 现状: null});
        const homeId = (await publish(other.canon, [home]))[home.id]!;
        const doll = withModule("魔偶", "物品", "item", "nbook.canon.item", {性质: "法宝", 图片: {图片: "插图/魔偶.png", 说明: ""}, 样子: null, 作用: null, 持有者: null, 存放地: {ref: homeId}, 状态: null});
        const ids = {[home.id]: homeId, ...(await publish(other.canon, [doll]))};
        const place = await open(ids[home.id]!);
        await switchTab(place, "data:place");
        await waitUntil("地点的图", () => place.wrapper.find("[data-facts-card='place'] [data-own-image='image'] [data-canon-image='插图/星家.png']").exists());
        expect(place.wrapper.get("[data-own-image]").classes()).toContain("character-card__portrait--wide");
        await place.wrapper.get("[data-own-image]").trigger("click");
        await waitUntil("原地换图", () => document.body.querySelector("[data-field-editor='place.图片']") !== null);
        expect(place.wrapper.get("[data-facts-card='place'] [data-condition]").text()).toContain("此刻的样子");

        const item = await open(ids[doll.id]!);
        await switchTab(item, "data:item");
        await waitUntil("物品的图", () => item.wrapper.find("[data-facts-card='item'] [data-own-image='image']").exists());
        expect(item.wrapper.get("[data-own-image]").classes()).toContain("character-card__portrait--square");
        expect(item.wrapper.findAll("[data-facts-card='item'] [data-fact]").map((row) => row.attributes("data-fact"))).toEqual(["性质", "持有者", "存放地"]);
        expect(item.wrapper.get("[data-facts-card='item'] [data-fact='存放地'] [data-edit]").text()).toBe("星家");
        expect(item.wrapper.get("[data-facts-card='item'] [data-condition]").text()).toContain("此刻的状态");
    });

    it("物种的图与组织的徽记是方的，物种的“现在”是族群现状；人物的卡上引用同样写名字", async () => {
        const {other, open} = await setup();
        const elf = withModule("精灵", "物种", "species", "nbook.canon.species", {类别: "智慧种族", 图片: {图片: "插图/精灵.png", 说明: ""}, 外貌: null, 习性与能力: null, 弱点: null, 栖息地: null, 族群现状: null});
        const badge = withModule("魔法少女部", "组织", "org", "nbook.canon.org", {性质: null, 徽记: {图片: "插图/徽记.png", 说明: ""}, 简介: null, 首领: null, 据点: null, 成员: [], 存续: null, 现状: null});
        const home = withModule("星家", "地点", "place", "nbook.canon.place", {性质: null, 图片: null, 风貌: null, 归属: null, 现状: null});
        const ids = await publish(other.canon, [elf, badge, home]);
        const xia = withModule("星瑕", "人物", "character", "nbook.canon.person", {身份: null, 现在在哪: {ref: ids[home.id]!}, 现在的状态: null});
        const xiaId = (await publish(other.canon, [xia]))[xia.id]!;

        const species = await open(ids[elf.id]!);
        await switchTab(species, "data:species");
        await waitUntil("物种的图", () => species.wrapper.find("[data-facts-card='species'] [data-own-image='image']").exists());
        expect(species.wrapper.get("[data-own-image]").classes()).toContain("character-card__portrait--square");
        expect(species.wrapper.get("[data-facts-card='species'] [data-condition]").text()).toContain("繁盛");

        const group = await open(ids[badge.id]!);
        await switchTab(group, "data:org");
        await waitUntil("徽记", () => group.wrapper.find("[data-facts-card='org'] [data-own-image='image']").exists());
        expect(group.wrapper.get("[data-own-image]").classes()).toContain("character-card__portrait--square");

        const person = await open(xiaId);
        await switchTab(person, "data:character");
        await waitUntil("人物的卡", () => person.wrapper.find("[data-character-card] [data-fact='现在在哪'] [data-edit]").exists());
        expect(person.wrapper.get("[data-character-card] [data-fact='现在在哪'] [data-edit]").text()).toBe("星家");
    });
});

describe("成员与反查（输出 60）", () => {
    const withModules = (name: string, kind: string, data: Entry["init"]["data"]): Entry => ({...person(name, {type: kind}), init: {name, aliases: [], summary: "", text: [], data}});
    const org = (fields: Record<string, unknown>) => ({org: {type: "nbook.canon.org", version: 1, enabled: true, fields: {性质: null, 徽记: null, 简介: null, 首领: null, 据点: null, 成员: [], 存续: null, 现状: null, ...fields}}});
    const place = (fields: Record<string, unknown>) => ({place: {type: "nbook.canon.place", version: 1, enabled: true, fields: {性质: null, 图片: null, 风貌: null, 归属: null, 现状: null, ...fields}}});
    const character = (fields: Record<string, unknown>) => ({character: {type: "nbook.canon.person", version: 1, enabled: true, fields: {身份: null, 现在的状态: null, ...fields}}});

    it("组织：成员是以人物为键的列表（名字是链接、后面是职位）；地盘列出“归属”是它的地点，空着写“还没有”", async () => {
        const {other, open} = await setup();
        const people = await publish(other.canon, [withModules("星瑕", "人物", character({}))]);
        const xia = Object.values(people)[0]!;
        const group = withModules("魔法少女部", "组织", org({成员: [{id: xia, 职位: "前成员"}]}));
        const empty = withModules("联邦", "组织", org({}));
        const ids = await publish(other.canon, [group, empty]);
        const base = withModules("基地", "地点", place({归属: {ref: ids[group.id]!}}));
        const baseId = (await publish(other.canon, [base]))[base.id]!;
        const {wrapper, state} = await open(ids[group.id]!);
        await switchTab({wrapper, state}, "data:org");
        await waitUntil("成员", () => wrapper.find(`[data-module-list='org'] [data-open-entry='${xia}']`).exists());
        expect(wrapper.get(`[data-module-list='org'] [data-element='${xia}']`).text().replace(/\s+/gu, "")).toBe("星瑕前成员");
        await waitUntil("地盘", () => wrapper.find(`[data-referrers='Territory'] [data-referrer='${baseId}']`).exists());
        expect(wrapper.get("[data-referrers='Territory'] [data-referrers-state]").attributes("data-referrers-state")).toBe("ready");

        const other2 = await open(ids[empty.id]!);
        await switchTab(other2, "data:org");
        await waitUntil("联邦的地盘空着", () => other2.wrapper.find("[data-referrers='Territory'] [data-referrers-empty]").exists());
        expect(other2.wrapper.get("[data-referrers='Territory'] [data-referrers-empty]").text()).toBe("还没有");
        expect(other2.wrapper.get("[data-module-list='org'] [data-list-empty]").text()).toBe("还没有成员");
    });

    it("地点：在这里的人写身份、放在这里的东西；别处发布以后跟着变", async () => {
        const {other, open} = await setup();
        const home = withModules("星家", "地点", place({}));
        const homeId = (await publish(other.canon, [home]))[home.id]!;
        const xia = withModules("星瑕", "人物", character({身份: "高中生", 现在在哪: {ref: homeId}}));
        const doll = withModules("魔偶", "物品", {item: {type: "nbook.canon.item", version: 1, enabled: true, fields: {性质: null, 图片: null, 样子: null, 作用: null, 持有者: null, 存放地: {ref: homeId}, 状态: null}}});
        const ids = await publish(other.canon, [xia, doll]);
        const {wrapper, state} = await open(homeId);
        await switchTab({wrapper, state}, "data:place");
        await waitUntil("在这里的人", () => wrapper.find(`[data-referrers='PeopleHere'] [data-referrer='${ids[xia.id]!}']`).exists());
        expect(wrapper.get(`[data-referrers='PeopleHere'] [data-referrer='${ids[xia.id]!}'] [data-referrer-detail]`).text()).toBe("高中生");
        await waitUntil("放在这里的东西", () => wrapper.find(`[data-referrers='ItemsHere'] [data-referrer='${ids[doll.id]!}']`).exists());

        // 只读：块里没有改值、添加的按钮。
        expect(wrapper.findAll("[data-referrers] [data-edit], [data-referrers] [data-list-add]").length).toBe(0);

        const jin = withModules("星瑾", "人物", character({现在在哪: {ref: homeId}}));
        const jinId = (await publish(other.canon, [jin]))[jin.id]!;
        await waitUntil("别处加了一个人", () => wrapper.findAll("[data-referrers='PeopleHere'] [data-referrer]").length === 2);
        expect(wrapper.find(`[data-referrers='PeopleHere'] [data-referrer='${jinId}'] [data-referrer-detail]`).exists()).toBe(false);

        // 换位置跟着变：第 2 章才出场的人，在第 1 章末尾读不列。
        const late = withModules("彗", "人物", character({现在在哪: {ref: homeId}}));
        const lateId = (await publish(other.canon, [{...late, appears: await startOf(other.canon, "2")}]))[late.id]!;
        await waitUntil("最后一章读得到彗", () => wrapper.find(`[data-referrers='PeopleHere'] [data-referrer='${lateId}']`).exists());
        state.position = "1:end";
        await waitUntil("第 1 章末尾没有彗", () => wrapper.findAll("[data-referrers='PeopleHere'] [data-referrer]").length === 2 && !wrapper.find(`[data-referrers='PeopleHere'] [data-referrer='${lateId}']`).exists());
    });

    it("物品栏下面列出“持有者”是这个人的物品", async () => {
        const {other, open} = await setup();
        const xia = withModules("星瑕", "人物", {...character({}), bag: {type: "nbook.canon.bag", version: 1, enabled: true, fields: {物品: []}}});
        const xiaId = (await publish(other.canon, [xia]))[xia.id]!;
        const wand = withModules("法杖", "物品", {item: {type: "nbook.canon.item", version: 1, enabled: true, fields: {性质: null, 图片: null, 样子: null, 作用: null, 持有者: {ref: xiaId}, 存放地: null, 状态: null}}});
        const wandId = (await publish(other.canon, [wand]))[wand.id]!;
        const {wrapper, state} = await open(xiaId);
        await switchTab({wrapper, state}, "data:bag");
        await waitUntil("名下物品", () => wrapper.find(`[data-referrers='HeldItems'] [data-referrer='${wandId}']`).exists());
        expect(wrapper.get("[data-referrers='HeldItems']").text()).toContain("法杖");
    });
});

describe("数值的上限与添加数值（输出 14）", () => {
    it("点预设“体力”一次加上体力与体力上限（一条修订），合成一张卡；自己写一项选“新加上限”同样一次加两项；新加的那张被选中", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.panel = {type: "nbook.canon.panel", version: 1, enabled: true, declared: [{id: "存款", label: "存款", kind: "number", unit: "元"}], fields: {存款: 900}};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const version = async (): Promise<number> => {
            const status = await other.canon.call("status", {});
            if (!status.ok) throw new Error("读不到");
            return status.value.version;
        };
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("添加数值", () => wrapper.find("[data-add-number]").exists());
        const before = await version();
        await wrapper.get("[data-add-number]").trigger("click");
        await waitUntil("菜单", () => document.body.querySelector("[data-preset='体力']") !== null);
        expect(document.body.querySelector("[data-preset='体力上限']")).toBeNull();
        (document.body.querySelector("[data-preset='体力']") as HTMLElement).click();
        await waitUntil("体力那张带上限", () => wrapper.find("[data-card='panel.体力'] [data-card-max]").exists());
        expect(await version()).toBe(before + 1);
        expect(wrapper.find("[data-card='panel.体力上限']").exists()).toBe(false);
        expect(wrapper.get("[data-card='panel.体力']").attributes("aria-pressed")).toBe("true");

        await wrapper.get("[data-add-number]").trigger("click");
        await waitUntil("自己写的一栏", () => document.body.querySelector("[data-own-number]") !== null);
        const name = document.body.querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!;
        name.value = "好感度";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        // 上限选“新加上限”：nb-ui 的 Select，经它的组件改值。
        wrapper.findComponent(PanelAdd).findComponent({name: "Select"}).vm.$emit("update:modelValue", "new");
        await nextTick();
        document.body.querySelector<HTMLFormElement>("[data-own-number]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await waitUntil("好感度那张带上限", () => wrapper.find("[data-card='panel.好感度'] [data-card-max]").exists());
        expect(await version()).toBe(before + 2);
        expect(wrapper.find("[data-card='panel.好感度上限']").exists()).toBe(false);
        const read = await other.canon.call("object", {ref: {kind: "entry", id}});
        if (!read.ok) throw new Error(JSON.stringify(read.failure));
        expect((read.value.object as Entry).init.data.panel!.declared!.map((field) => [field.id, field.max ?? null])).toEqual([["存款", null], ["体力上限", null], ["体力", "体力上限"], ["好感度上限", null], ["好感度", "好感度上限"]]);

        // 写一个已经有的名字：被拒，原因是能照着改的中文，浮层不关、填的还在。
        await wrapper.get("[data-add-number]").trigger("click");
        await waitUntil("自己写的一栏", () => document.body.querySelector("[data-own-number]") !== null);
        const again = document.body.querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!;
        again.value = "存款";
        again.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        document.body.querySelector<HTMLFormElement>("[data-own-number]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await waitUntil("原因", () => document.body.querySelector("[data-add-number-panel] [role='alert']")?.textContent?.includes("这个模块里已经有同名的一项") === true);
        expect(document.body.querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!.value).toBe("存款");
    });

    it("流水切到上限记在切的那张卡上：看上限时点别的卡再回来是本体，再点正选中的那张也回到本体；看上限时记一笔记在上限上；选中写成合进卡里的上限字段时选那张卡、看上限", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.data.panel = {type: "nbook.canon.panel", version: 1, enabled: true, declared: [{id: "体力上限", label: "体力上限", kind: "number"}, {id: "体力", label: "体力", kind: "number", max: "体力上限"}, {id: "存款", label: "存款", kind: "number"}], fields: {体力上限: 100, 体力: 80, 存款: 900}};
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("体力那张", () => wrapper.find("[data-card='panel.体力']").exists());
        await wrapper.get("[data-card='panel.体力']").trigger("click");
        const heading = (): string => wrapper.get("[data-panel-view] h3").text();
        await waitUntil("本体的流水", () => heading() === "体力的流水");
        await wrapper.get("[data-ledger-switch] [role='radio']:last-child").trigger("click");
        await waitUntil("上限的流水", () => heading() === "体力上限的流水");
        await wrapper.get("[data-card='panel.存款']").trigger("click");
        await waitUntil("存款的流水", () => heading() === "存款的流水");
        await wrapper.get("[data-card='panel.体力']").trigger("click");
        await waitUntil("回到本体", () => heading() === "体力的流水");
        await wrapper.get("[data-ledger-switch] [role='radio']:last-child").trigger("click");
        await waitUntil("上限的流水", () => heading() === "体力上限的流水");
        await wrapper.get("[data-card='panel.体力']").trigger("click");
        await waitUntil("点正选中的那张也回到本体", () => heading() === "体力的流水");

        // 看上限时记一笔：落在上限上，卡上的上限变了、本体不变（记一笔要落在某一章，先有一章）。
        await publish(other.canon, [change(id, "1", "领了工资", 200)]);
        await wrapper.get("[data-ledger-switch] [role='radio']:last-child").trigger("click");
        await waitUntil("上限的流水", () => heading() === "体力上限的流水");
        const form = wrapper.get("[data-record-form]");
        const [what, delta] = form.findAll("input");
        await what!.setValue("练了一年");
        await delta!.setValue("20");
        await form.trigger("submit");
        await waitUntil("上限变成 120", () => wrapper.get("[data-card='panel.体力'] [data-card-max]").text().includes("120"));
        expect(wrapper.get("[data-card='panel.体力']").text()).toContain("80");
        // 累出来的数展开来历时，宿主把选中写成字段路径；上限合进了体力那张卡。
        (state.views as Record<string, Record<string, unknown>>).panel!.selected = "panel.体力上限";
        await waitUntil("选中体力、看上限", () => heading() === "体力上限的流水" && wrapper.get("[data-card='panel.体力']").attributes("aria-pressed") === "true");
    });
});

describe("编辑版式（w00055 t08）", () => {
    const sourceArea = (wrapper: ReturnType<typeof mount>): HTMLTextAreaElement | null => (wrapper.element as Element).querySelector<HTMLTextAreaElement>("[data-layout-editor] [data-text-source] textarea");
    const typeInto = (area: HTMLTextAreaElement, value: string): void => {
        area.value = value;
        area.dispatchEvent(new Event("input", {bubbles: true}));
    };
    const dialogButton = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("[role='dialog'] button, [role='alertdialog'] button")].find((button) => button.textContent?.trim() === label);
    const layoutSource = async (canon: CanonNodeWindow["canon"], id: string, namespace = "character") => {
        const read = await canon.call("layoutSource", {entry: id, namespace});
        if (!read.ok || read.value === null || "unavailable" in read.value) throw new Error(JSON.stringify(read));
        return read.value;
    };
    const startLayout = async (wrapper: ReturnType<typeof mount>): Promise<void> => {
        await waitUntil("“…”菜单或“编辑版式”", () => wrapper.find("[data-layout-more]").exists() || wrapper.find("[data-layout-edit]").exists());
        const direct = wrapper.find("[data-layout-edit]");
        if (direct.exists()) {
            await direct.trigger("click");
        } else {
            await wrapper.get("[data-layout-more]").trigger("click");
            await waitUntil("“编辑版式”菜单项", () => document.body.querySelector("[data-layout-edit]") !== null);
            document.body.querySelector<HTMLElement>("[data-layout-edit]")!.closest<HTMLElement>("[role='menuitem']")!.click();
        }
        await waitUntil("版式的编辑视图", () => sourceArea(wrapper) !== null);
    };

    it("右上角“编辑版式”进编辑、改源文字；有稿时标签有未提交的内容，保存命令提交它、回到阅读；删空以后是空态，空态里恢复默认版式", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await startLayout(wrapper);
        // 编辑视图里是这个模块现在的版式（没存过，是类型的默认）。
        expect(sourceArea(wrapper)!.value).toBe((await layoutSource(other.canon, id)).source);
        expect(wrapper.find("[data-layout-edit]").exists()).toBe(false);
        // “插入”里这个模块的字段按声明的顺序排在前面、只写字段名，别的模块的接在后面写“模块 · 字段”。
        const editor = wrapper.findAllComponents(EntryTextEditor).find((candidate) => candidate.attributes("data-layout-editor") !== undefined)!;
        const labels = (editor.props("inserts") as readonly {label: string}[]).map((item) => item.label);
        expect([labels.slice(0, 3), labels.some((label) => label.startsWith("数值 · "))]).toEqual([["性别", "年龄", "身份"], true]);

        const mine = '### 性格\n\n<V of="character.性格" />';
        typeInto(sourceArea(wrapper)!, mine);
        await waitUntil("有未提交的内容", () => page.uncommitted!(id));
        await page.commit!(id);
        await waitUntil("发布了", async () => (await layoutSource(other.canon, id)).source === mine);
        await waitUntil("回到阅读", () => sourceArea(wrapper) === null && wrapper.find("[data-module-value='character.性格']").exists());
        expect(page.uncommitted!(id)).toBe(false);
        const revisions = await other.canon.call("revisions", {filter: {entry: id}});
        expect(revisions.ok && revisions.value.items[0]!.title).toBe("改星瑕的“人物”版式");

        // 删空：空态，带“编辑版式”与“恢复默认版式”。
        await startLayout(wrapper);
        typeInto(sourceArea(wrapper)!, "");
        await waitUntil("能提交", () => wrapper.find("[data-layout-editor] [data-text-submit]").exists());
        await wrapper.get("[data-layout-editor] [data-text-submit]").trigger("click");
        await waitUntil("空态", () => wrapper.find("[data-layout-empty]").exists());
        expect(wrapper.find("[data-layout-empty] [data-layout-edit]").exists()).toBe(true);
        await wrapper.get("[data-layout-empty] [data-layout-restore]").trigger("click");
        await waitUntil("确认框", () => dialogButton("恢复默认版式") !== undefined);
        dialogButton("恢复默认版式")!.click();
        await waitUntil("恢复了", async () => (await layoutSource(other.canon, id)).isDefault);
        await waitUntil("不再是空态", () => !wrapper.find("[data-layout-empty]").exists() && wrapper.find("[data-chip-tag='PersonFacts']").exists());
    });

    it("富文本里照用户视图画：人物资料挂真实的资料卡（只读入口），没填的说话方式写字段的提示（输出 55，w00039 t52）", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        state.textMode = "rich";
        await waitUntil("“…”菜单", () => wrapper.find("[data-layout-more]").exists());
        await wrapper.get("[data-layout-more]").trigger("click");
        await waitUntil("“编辑版式”菜单项", () => document.body.querySelector("[data-layout-edit]") !== null);
        document.body.querySelector<HTMLElement>("[data-layout-edit]")!.closest<HTMLElement>("[role='menuitem']")!.click();
        const editor = (): Element | null => (wrapper.element as Element).querySelector("[data-layout-editor]");
        await waitUntil("资料卡挂上", () => (editor()?.querySelector("[data-chip-view='live'] [data-facts-card]") ?? null) !== null);
        const card = editor()!.querySelector<HTMLElement>("[data-chip-view='live']")!;
        expect([card.dataset.chipName, card.classList.contains("entry-atom--view")]).toEqual(["人物资料", true]);
        // 拿到的是只读的入口：资料卡里改值的按钮都不可用。
        const edits = [...card.querySelectorAll<HTMLButtonElement>("[data-facts-card] button[data-edit]")];
        expect(edits.length > 0 && edits.every((button) => button.disabled)).toBe(true);
        const speech = (): HTMLElement | null => editor()!.querySelector<HTMLElement>("[data-entry-chip='value'][data-chip-name='说话方式']");
        await waitUntil("说话方式的小块", () => speech() !== null);
        expect([speech()!.textContent?.trim(), speech()!.dataset.chipState]).toEqual(["口头禅、语气、对不同的人怎么称呼", "empty"]);
    });

    it("恢复默认版式：确认框写明恢复哪个模块与会丢什么；成功以后这个模块的版式稿作废", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        star.init.data.character!.layout = "改过的版式";
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await startLayout(wrapper);
        typeInto(sourceArea(wrapper)!, "又改了一次");
        await waitUntil("有稿", () => page.uncommitted!(id));
        await wrapper.get("[data-layout-more]").trigger("click");
        await waitUntil("菜单", () => document.body.querySelector("[data-layout-restore]") !== null);
        document.body.querySelector<HTMLElement>("[data-layout-restore]")!.closest<HTMLElement>("[role='menuitem']")!.click();
        await waitUntil("确认框", () => dialogButton("恢复默认版式") !== undefined);
        const dialog = document.body.querySelector("[data-layout-restore-dialog]") ?? document.body.querySelector("[role='alertdialog']");
        expect(dialog?.textContent).toContain("恢复“人物”的默认版式？");
        expect(dialog?.textContent).toContain("对版式的改动会丢掉，已填的值不变。");
        dialogButton("恢复默认版式")!.click();
        await waitUntil("恢复了", async () => (await layoutSource(other.canon, id)).isDefault);
        await waitUntil("稿作废、回到阅读", () => !page.uncommitted!(id) && sourceArea(wrapper) === null);
    });

    it("已经是默认版式时“恢复默认版式”不可用，悬停写原因", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("更多", () => wrapper.find("[data-layout-more]").exists());
        await wrapper.get("[data-layout-more]").trigger("click");
        await waitUntil("菜单", () => document.body.querySelector("[data-layout-restore]") !== null);
        const item = document.body.querySelector("[data-layout-restore]")!.closest("[role='menuitem']")!;
        expect([item.getAttribute("aria-disabled") ?? item.getAttribute("data-disabled"), item.getAttribute("title") ?? item.getAttribute("aria-description")]).toEqual([expect.stringMatching(/true|^$/u), "已经是默认版式"]);
    });

    it("另一个模块的版式稿有改动时开不了，写明先提交或放弃那一份；那个模块在别处被去掉以后页头下面写明、能放弃", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await startLayout(wrapper);
        typeInto(sourceArea(wrapper)!, "人物改了");
        await waitUntil("有稿", () => page.uncommitted!(id));

        await switchTab({wrapper, state}, "data:panel");
        await waitUntil("数值分页切入", () => wrapper.find("[data-panel-board]").exists() || wrapper.find("[data-edit='panel.存款']").exists());
        await wrapper.get("[data-layout-more]").trigger("click");
        await waitUntil("数值的“编辑版式”菜单项", () => document.body.querySelector("[data-layout-edit]") !== null);
        document.body.querySelector<HTMLElement>("[data-layout-edit]")!.closest<HTMLElement>("[role='menuitem']")!.click();
        await waitUntil("挡住了", () => wrapper.text().includes("先提交或放弃“人物”的版式改动"));
        expect(sourceArea(wrapper)).toBeNull();

        const status = await other.canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const removed = await other.canon.call("editEntries", {input: {requestId: "remove-character", by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "去掉人物", ops: [{op: "component", entry: id, type: "nbook.canon.person", action: "remove"}]}} as never);
        expect(removed.ok).toBe(true);
        await waitUntil("孤儿稿", () => wrapper.find("[data-layout-orphan]").exists());
        expect(wrapper.get("[data-layout-orphan]").text()).toContain("“人物”已经不在这个条目上");
        expect(page.uncommitted!(id)).toBe(true);
        // 模块加回来：那一行收起；再去掉，又出来。
        const toggle = async (action: "add" | "remove"): Promise<void> => {
            const now = await other.canon.call("status", {});
            if (!now.ok) throw new Error("读不到");
            const done = await other.canon.call("editEntries", {input: {requestId: `character-${action}-${String(now.value.version)}`, by: {kind: "author"}, what: "edit", baseVersion: now.value.version, title: "模块", ops: [{op: "component", entry: id, type: "nbook.canon.person", action}]}} as never);
            expect(done.ok).toBe(true);
        };
        await toggle("add");
        await waitUntil("加回来以后收起", () => !wrapper.find("[data-layout-orphan]").exists());
        await toggle("remove");
        await waitUntil("又去掉了", () => wrapper.find("[data-layout-orphan]").exists());
        // 有改动：先问（模块可以加回来，改动只在这份稿里）。
        await wrapper.get("[data-layout-orphan] button").trigger("click");
        await waitUntil("确认放弃", () => dialogButton("放弃") !== undefined);
        dialogButton("放弃")!.click();
        await waitUntil("放弃了", () => !wrapper.find("[data-layout-orphan]").exists() && !page.uncommitted!(id));
    });

    const editElsewhere = async (canon: CanonNodeWindow["canon"], ops: readonly Record<string, unknown>[]): Promise<void> => {
        const status = await canon.call("status", {});
        if (!status.ok) throw new Error("读不到");
        const result = await canon.call("editEntries", {input: {requestId: `layout-elsewhere-${String(Math.random())}`, by: {kind: "author"}, what: "edit", baseVersion: status.value.version, title: "别处改", ops}} as never);
        expect(result.ok).toBe(true);
    };

    it("进编辑版式焦点进输入框；条目在别处被删掉时写“条目已删除”，恢复以后那一行收起、接着编辑", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await startLayout(wrapper);
        await waitUntil("焦点在版式的输入框里", () => wrapper.get("[data-layout-editor]").element.contains(document.activeElement));
        typeInto(sourceArea(wrapper)!, "人物改了");
        await waitUntil("有稿", () => page.uncommitted!(id));

        await editElsewhere(other.canon, [{op: "delete", entry: id}]);
        await waitUntil("孤儿稿", () => wrapper.find("[data-layout-orphan]").exists());
        expect(wrapper.get("[data-layout-orphan]").text()).toContain("条目已删除");
        await editElsewhere(other.canon, [{op: "restore", entry: id}]);
        await waitUntil("收起、接着编辑", () => !wrapper.find("[data-layout-orphan]").exists() && sourceArea(wrapper)?.value === "人物改了");
        expect(page.uncommitted!(id)).toBe(true);
    });

    it("资料卡摆进主文字是只读的：展开“现在的状态”的细节，记一句的输入不可用；回到人物分页可用", async () => {
        const {other, open} = await setup();
        const star = person("星瑕");
        star.init.text = [{id: "b1", source: "<PersonFacts />"}];
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        const recordInput = (): HTMLInputElement | null => (wrapper.element as Element).querySelector<HTMLInputElement>("[data-field-detail='character.现在的状态'] [data-record-form] input");
        await switchTab({wrapper, state}, "text");
        await waitUntil("主文字里的资料卡", () => wrapper.find("[data-condition]").exists());
        await wrapper.get("[data-condition]").trigger("click");
        await waitUntil("细节展开", () => recordInput() !== null);
        expect(recordInput()!.disabled).toBe(true);
        await switchTab({wrapper, state}, "data:character");
        await waitUntil("人物分页里记一句能填", () => recordInput() !== null && !recordInput()!.disabled);
    });

    it("主文字稿与版式稿并存：在文字分页按保存命令只提交主文字，版式稿还在", async () => {
        const {other, open, page} = await setup();
        const star = person("星瑕");
        const id = (await publish(other.canon, [star]))[star.id]!;
        const {wrapper, state} = await open(id);
        await switchTab({wrapper, state}, "data:character");
        await startLayout(wrapper);
        typeInto(sourceArea(wrapper)!, "人物改了");
        await waitUntil("有版式稿", () => page.uncommitted!(id));
        const before = (await layoutSource(other.canon, id)).source;

        await switchTab({wrapper, state}, "text");
        await waitUntil("“编辑”", () => wrapper.find("[data-text-edit]").exists());
        await wrapper.get("[data-text-edit]").trigger("click");
        const textArea = (): HTMLTextAreaElement | null => (wrapper.element as Element).querySelector<HTMLTextAreaElement>("[data-text-editor]:not([data-layout-editor]) [data-text-source] textarea");
        await waitUntil("主文字的编辑视图", () => textArea() !== null);
        typeInto(textArea()!, "新的主文字。");
        await page.commit!(id);
        await waitUntil("主文字发布了", async () => {
            const read = await other.canon.call("render", {entry: id, mode: "actual", audience: "author"} as never);
            return read.ok && JSON.stringify(read.value).includes("新的主文字。");
        });
        expect([(await layoutSource(other.canon, id)).source, page.uncommitted!(id)]).toEqual([before, true]);
    });
});
