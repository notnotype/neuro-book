/**
 * “设定”视图的宿主（entries-view.ts；docs/specs/canon/author-ui.md 输出 1 到 3、5、27）接在进程内的真实世界服务上：分组、
 * 展开时才读那一层、别处发布后原地更新且展开状态保留、点了打开条目、没绑定项目、世界断开；新建条目与空状态的“新建人物”（输出 4、37）；
 * 拖动放下写成一次写入（输出 61；落点规则在 entry-drop 的测试里，手势在 canon-entry-tree-drag 的 e2e 里）。
 */

import {rm} from "node:fs/promises";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {isRef, nextTick, ref} from "vue";
import type {Component, Ref} from "vue";

import type {Entry, WriteRequest} from "@notnotype/nb-canon";
import {VirtualTree} from "@notnotype/nb-tree/vue";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {createViewHead} from "nbook/plugins/workbench/web/views/view-head";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {BUILTIN_ENTRY_KINDS} from "../shared/components";
import type {CanonClient} from "../shared/contracts";
import {mergeEntryKinds} from "../shared/entry-kinds";
import {countedClient} from "../testing/counted-client";
import {canonNodeWorld} from "../testing/node-world";
import type {CanonNodeWindow, CanonNodeWorld} from "../testing/node-world";
import EntryTree from "./components/entries/EntryTree.vue";
import NewEntryDialog from "./components/entries/NewEntryDialog.vue";
import {createEntriesViewHost, entriesViewState, startNewEntry} from "./entries-view";
import type {EntriesViewState} from "./entries-view";
import {createNotices} from "./notices";
import {canonCatalogs} from "./text";
import {createCanonWorld} from "./world";
import type {CanonWorld} from "./world";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "entries-view");
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

let sequence = 0;
function person(name: string, extra: Partial<Entry> = {}): Entry {
    return {id: `tmp:${String(++sequence)}`, type: "nbook.canon.person", parent: null, folder: "人物", order: sequence, init: {name, aliases: [], summary: "", text: [], data: {character: {type: "nbook.canon.person", version: 1, enabled: true, fields: {外观: null, 状态: null, 态度: null}}}}, ...extra};
}

async function publish(canon: CanonClient, entries: Entry[]): Promise<Record<string, string>> {
    const status = await canon.call("status", {});
    if (!status.ok) throw new Error(JSON.stringify(status.failure));
    const request: WriteRequest = {requestId: `req-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "写入", baseVersion: status.value.version, puts: entries.map((entry) => ({ref: {kind: "entry", id: entry.id}, after: entry}))};
    const result = await canon.publish(request);
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.value.ids;
}

/** `broken` 为真的读取当场出错，同调用途中断了一样。 */
async function setup(kinds = () => mergeEntryKinds(BUILTIN_ENTRY_KINDS), broken: (method: string, input: unknown) => boolean = () => false): Promise<{world: CanonWorld; other: CanonNodeWindow; state: EntriesViewState; opened: string[]; failures: string[][]; notices: ReturnType<typeof createNotices>; parents: () => Array<string | null>; view: (shown?: Ref<boolean> | ViewContext) => ReturnType<typeof mount>}> {
    venue = await canonNodeWorld(tmp);
    const mine = await venue.window("mine");
    const other = await venue.window("other");
    const {client, calls} = countedClient({...mine.canon, call: (method, input) => (broken(method, input) ? Promise.reject(new Error("读取出错")) : mine.canon.call(method, input))});
    /** `tree` 读取各读了哪个父条目。 */
    const parents = (): Array<string | null> => calls.filter((call) => call.method === "tree").map((call) => (call.input as {parent: string | null}).parent);
    const world = createCanonWorld(client);
    cleanups.push(() => world.dispose());
    const state = entriesViewState();
    const opened: string[] = [];
    const notices = createNotices();
    const failures: string[][] = [];
    const host = createEntriesViewHost(EntryTree, {world, state, open: (id) => opened.push(id), gallery: {page: "nbook.canon.gallery", open: () => opened.push("gallery")}, create: {dialog: NewEntryDialog, call: client.call, notices, kinds, failed: (title, message) => failures.push([title, message])}});
    return {
        world, other, state, opened, failures, notices, parents,
        // 给了可见与否时按工作台的做法给一份 `context`；不给时宿主按可见算。
        view: (shown) => {
            const context: ViewContext | undefined = shown === undefined || !isRef(shown) ? shown : {id: "nbook.canon.entries", generation: 1, visible: shown, location: ref("sidebar")};
            const wrapper = mount(host, {props: context === undefined ? {} : {context}, global: {provide: provideText(port)}, attachTo: document.body});
            cleanups.push(() => wrapper.unmount());
            return wrapper;
        },
    };
}

const rowTexts = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll("[role='treeitem']").map((row) => row.text());

describe("设定视图", () => {
    it("和别的分节上下叠着、或单独一节，头都是同一行：标题、看法切换与三枚按钮由视图接管", async () => {
        const {view} = await setup();
        const context: ViewContext = {id: "nbook.canon.entries", generation: 2, visible: ref(true), location: ref("sidebar")};
        const control = createViewHead(context, "start");
        control.setFoldable(true);
        const wrapper = view(context);
        expect(control.head.claim.value).toBe(true);
        await waitUntil("工具画出来", () => wrapper.find("[data-entries-modes]").exists());
        control.setFoldable(false);
        expect(control.head.claim.value).toBe(true);
    });

    it("图鉴墙入口上写整本书的条数，读到的简介补到条目旁边；目录树照旧只按展开的层读", async () => {
        const {other, view, state} = await setup();
        const star = person("星瑕");
        await publish(other.canon, [{...star, init: {...star.init, summary: "隐退的魔法少女"}}, person("学院", {folder: "地点"})]);
        const wrapper = view();
        await waitUntil("条数", () => wrapper.find("[data-entries-gallery-count]").text() === "2 条设定");
        expect(state.expanded.value).toEqual(["folder:人物"]);
        await waitUntil("简介", () => wrapper.findAll("[data-entry-brief]").map((item) => item.text()).join("|") === "隐退的魔法少女");
    });

    it("根下按分组列出；有子条目的展开时才读那一层；别处发布以后原地更新，展开状态还在", async () => {
        const {other, state, parents, view} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star, person("学院", {folder: "地点"})]);
        await publish(other.canon, [person("哥哥", {parent: ids[star.id]!})]);

        const wrapper = view();
        // 首次打开默认展开“人物”，“地点”保持收起（author-ui.md 输出 2）。
        await waitUntil("根这一层", () => rowTexts(wrapper).join("|") === "人物|星瑕|地点");
        state.expanded.value = ["folder:人物", "folder:地点"];
        await waitUntil("分组展开", () => rowTexts(wrapper).join("|") === "人物|星瑕|地点|学院");
        expect(parents()).not.toContain(ids[star.id]);

        state.expanded.value = [...state.expanded.value, ids[star.id]!];
        await waitUntil("读到星瑕下面那一层", () => rowTexts(wrapper).join("|") === "人物|星瑕|哥哥|地点|学院");
        expect(parents()).toContain(ids[star.id]);

        await publish(other.canon, [person("白灵")]);
        await waitUntil("新条目出现在人物下", () => rowTexts(wrapper).join("|") === "人物|星瑕|哥哥|白灵|地点|学院");
        expect(state.expanded.value).toContain(ids[star.id]);
    });

    it("一层超过一页（100 项）：点“再显示”读出后面的，直到读完；根这一层与子条目那一层都行（输出 2）", async () => {
        const {other, state, view} = await setup();
        const star = person("星瑕", {folder: "", order: 149});
        const ids = await publish(other.canon, [...Array.from({length: 149}, (_, at) => person(`条目${String(at)}`, {folder: "", order: at})), star]);
        const parent = ids[star.id]!;
        await publish(other.canon, Array.from({length: 120}, (_, at) => person(`子条目${String(at)}`, {parent, folder: "", order: at})));

        const wrapper = view();
        const tree = () => wrapper.getComponent(EntryTree);
        const read = (id: string): number => tree().props("layers")[id]?.items.length ?? 0;
        /** 只画看得见的行：按 End 把焦点移到末行，它就画出来了。 */
        const pressLast = async (): Promise<void> => {
            await wrapper.get("[role='tree']").trigger("keydown", {key: "End"});
            await nextTick();
        };
        await waitUntil("根的第一页", () => read("") === 100);
        await pressLast();
        expect(wrapper.get('[data-tree-id="more:"]').text()).toBe("再显示（还有 50 项）");
        await wrapper.get('[data-tree-id="more:"]').trigger("click");
        await waitUntil("根读完", () => read("") === 150);
        await nextTick();
        expect(wrapper.find('[data-tree-id="more:"]').exists()).toBe(false);
        await pressLast();
        expect(rowTexts(wrapper).at(-1)).toBe("星瑕");

        state.expanded.value = [parent];
        await waitUntil("子条目的第一页", () => read(parent) === 100);
        await pressLast();
        expect(wrapper.get(`[data-tree-id="more:${parent}"]`).text()).toBe("再显示（还有 20 项）");
        await wrapper.get(`[data-tree-id="more:${parent}"]`).trigger("click");
        await waitUntil("子条目读完", () => read(parent) === 120);
        expect(tree().props("layers")[parent]!.remaining).toBe(0);
        expect(read("")).toBe(150);
    });

    it("滚到底自动接着读：读失败就停住、不反复重试；点了从那里接着读完（输出 2）", async () => {
        let broken = false;
        const {other, parents, view} = await setup(undefined, (method, input) => broken && method === "tree" && (input as {cursor?: string}).cursor !== undefined);
        await publish(other.canon, Array.from({length: 350}, (_, at) => person(`地方${String(at)}`, {folder: "地点", order: at})));

        /** happy-dom 没有布局，共用树不报距离：替它报。 */
        const reachEnd = (wrapper: ReturnType<typeof mount>): void => {
            wrapper.findComponent(VirtualTree as Component).vm.$emit("end-distance", 0);
        };
        const read = (wrapper: ReturnType<typeof mount>): number => wrapper.getComponent(EntryTree).props("layers")[""]?.items.length ?? 0;

        const wrapper = view();
        await waitUntil("第一页", () => read(wrapper) === 100);
        expect(rowTexts(wrapper)).toEqual(["地点", "再显示（还有 250 项）"]);
        // 第一次就失败：停在原处，滚动再报多少次都不重发。
        broken = true;
        const before = parents().length;
        reachEnd(wrapper);
        await waitUntil("发了一次", () => parents().length === before + 1);
        for (let at = 0; at < 5; at += 1) {
            await nextTick();
            reachEnd(wrapper);
        }
        expect(parents()).toHaveLength(before + 1);
        expect(read(wrapper)).toBe(100);

        broken = false;
        await wrapper.get('[data-tree-id="more:"]').trigger("click");
        await waitUntil("点一次，后面的自己读完", () => read(wrapper) === 350);
        expect(parents()).toHaveLength(before + 4);
        wrapper.unmount();
    });

    it("滚到底只报一次距离，350 条全在收起的分组里也自动读完（输出 2）", async () => {
        const {other, parents, view} = await setup();
        await publish(other.canon, Array.from({length: 350}, (_, at) => person(`地方${String(at)}`, {folder: "地点", order: at})));
        const wrapper = view();
        const read = (): number => wrapper.getComponent(EntryTree).props("layers")[""]?.items.length ?? 0;
        await waitUntil("第一页", () => read() === 100);
        const before = parents().length;
        wrapper.findComponent(VirtualTree as Component).vm.$emit("end-distance", 0);
        await waitUntil("全部读完", () => read() === 350);
        await nextTick();
        expect(rowTexts(wrapper)).toEqual(["地点"]);
        expect(parents()).toHaveLength(before + 3);
    });

    it("视图停放时别处发布不重读；回到前台先显示留着的，同时重读（输出 26）", async () => {
        const {world, other, state, parents, view} = await setup();
        await publish(other.canon, [person("星瑕")]);
        const visible = ref(true);
        const wrapper = view(visible);
        await waitUntil("根这一层", () => rowTexts(wrapper).join("|") === "人物|星瑕");

        visible.value = false;
        await nextTick();
        const read = parents().length;
        await publish(other.canon, [person("白灵")]);
        const version = (await other.canon.call("status", {}));
        if (!version.ok) throw new Error(JSON.stringify(version.failure));
        // 读取层收到这次发布、重读完状态时，要重读的读取已经和状态一起发出去了。
        await waitUntil("读取层知道了新版本", () => world.status.value.data?.version === version.value.version);
        expect(parents()).toHaveLength(read);

        visible.value = true;
        await nextTick();
        expect(rowTexts(wrapper).join("|")).toBe("人物|星瑕");
        await waitUntil("回到前台以后重读", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵");
    });

    it("点条目打开它的条目页，并成为选中项", async () => {
        const {other, state, opened, view} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star]);
        state.expanded.value = ["folder:人物"];
        const wrapper = view();
        await waitUntil("条目出现", () => rowTexts(wrapper).includes("星瑕"));
        await wrapper.get(`[data-tree-id="${ids[star.id]!}"]`).trigger("click");
        expect(opened).toEqual([ids[star.id]]);
        await waitUntil("选中", () => wrapper.get(`[data-tree-id="${ids[star.id]!}"]`).attributes("aria-selected") === "true");
    });

    it("拖动放下（输出 61）：一次 place、一条修订“移动“某某””，树跟着变、给保存后的提示；被拒时一条错误通知写原因，树不变", async () => {
        const {other, state, failures, notices, view} = await setup();
        const star = person("星瑕");
        const white = person("白灵");
        const ids = await publish(other.canon, [star, white, person("学院", {folder: "地点"})]);
        state.expanded.value = ["folder:人物", "folder:地点"];
        const wrapper = view();
        await waitUntil("树", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵|地点|学院");
        const tree = wrapper.findComponent(EntryTree);
        expect(tree.props("movable")).toBe(true);

        tree.vm.$emit("move", {placement: {entry: ids[white.id]!, parent: null, folder: "人物", after: null}, keep: null});
        await waitUntil("白灵排到前面", () => rowTexts(wrapper).join("|") === "人物|白灵|星瑕|地点|学院");
        expect(notices.current.value?.title).toBe("移动“白灵”");

        tree.vm.$emit("move", {placement: {entry: ids[white.id]!, parent: ids[star.id]!}, keep: null});
        state.expanded.value = [...state.expanded.value, ids[star.id]!];
        await waitUntil("白灵到了星瑕下面", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵|地点|学院" && wrapper.get(`[data-tree-id="${ids[white.id]!}"]`).attributes("aria-level") === "3");

        // 排在一个不在这一层的条目之后：内核拒收。
        tree.vm.$emit("move", {placement: {entry: ids[white.id]!, parent: ids[star.id]!, after: "tmp:nope"}, keep: null});
        await waitUntil("错误通知", () => failures.length === 1);
        expect(failures[0]![0]).toBe("移动“白灵”");
        expect(failures[0]![1]).not.toBe("");
        expect(rowTexts(wrapper).join("|")).toBe("人物|星瑕|白灵|地点|学院");
    });

    it("拖走一组的第一个条目：接替它的那一条与它同一次写入，这一组留在原处", async () => {
        const {other, state, view} = await setup();
        const star = person("星瑕");
        const white = person("白灵");
        const ids = await publish(other.canon, [star, person("联邦", {folder: ""}), white]);
        state.expanded.value = ["folder:人物"];
        const wrapper = view();
        await waitUntil("树", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵|联邦");
        const status = async (): Promise<number> => {
            const read = await other.canon.call("status", {});
            if (!read.ok) throw new Error(JSON.stringify(read.failure));
            return read.value.version;
        };
        const before = await status();
        wrapper.findComponent(EntryTree).vm.$emit("move", {placement: {entry: ids[star.id]!, parent: null, folder: "人物", after: ids[white.id]!}, keep: {entry: ids[white.id]!, parent: null, after: null}});
        await waitUntil("组里换了先后、组还在最前", () => rowTexts(wrapper).join("|") === "人物|白灵|星瑕|联邦");
        expect(await status()).toBe(before + 1);
    });

    it("项目实例停止：树上面有“世界已断开”与“重试”，树留着、不能拖（输出 61）", async () => {
        const {other, state, view} = await setup();
        await publish(other.canon, [person("星瑕")]);
        state.expanded.value = ["folder:人物"];
        const wrapper = view();
        await waitUntil("条目出现", () => rowTexts(wrapper).includes("星瑕"));
        await venue!.endProject();
        await waitUntil("断开提示", () => wrapper.text().includes("世界已断开"), {timeoutMs: 10_000});
        expect(wrapper.findAll("button").map((button) => button.text())).toContain("重试");
        expect(rowTexts(wrapper)).toContain("星瑕");
        expect(wrapper.findComponent(EntryTree).props("movable")).toBe(false);
    });

    it("按分类平铺：子条目也直接列出来；切回目录树，展开的还展开着", async () => {
        const {other, state, view} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star, person("学院", {folder: "旧稿"})]);
        await publish(other.canon, [person("哥哥", {parent: ids[star.id]!})]);
        state.expanded.value = ["folder:人物", ids[star.id]!];
        const wrapper = view();
        await waitUntil("目录树", () => rowTexts(wrapper).join("|") === "人物|星瑕|哥哥|旧稿");

        await wrapper.find("[data-entries-modes]").findAll("button")[1]!.trigger("click");
        await waitUntil("按分类", () => wrapper.find("[data-entries-panel]").attributes("data-mode") === "kind" && ["星瑕", "哥哥", "学院"].every((name) => rowTexts(wrapper).some((row) => row.startsWith(name))));
        expect(rowTexts(wrapper)).not.toContain("旧稿");
        expect(wrapper.findComponent(EntryTree).props("movable")).toBe(false);

        await wrapper.find("[data-entries-modes]").findAll("button")[0]!.trigger("click");
        await waitUntil("回到目录树", () => rowTexts(wrapper).join("|") === "人物|星瑕|哥哥|旧稿");
    });

    it("搜索：命中的连上级一起列出来，不看它有没有展开；回车打开第一个；没有命中时写一句；Escape 收起后回到原来的树", async () => {
        const {other, state, opened, view} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star, person("白灵")]);
        const brother = person("哥哥", {parent: ids[star.id]!});
        const created = await publish(other.canon, [brother]);
        const wrapper = view();
        await waitUntil("目录树", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵");

        await wrapper.find("[data-entries-find]").trigger("click");
        const input = wrapper.find("input[data-entries-find-input], [data-entries-find-input] input");
        await input.setValue("哥");
        await waitUntil("命中连上级", () => {
            const rows = rowTexts(wrapper).join("|");
            return rows.includes("哥哥") && rows.includes("星瑕") && !rows.includes("白灵");
        });
        await input.trigger("keydown", {key: "Enter"});
        expect(opened).toEqual([created[brother.id]!]);

        await input.setValue("没有这个人");
        await waitUntil("没有命中", () => wrapper.find("[data-entries-none]").exists());

        await input.trigger("keydown", {key: "Escape"});
        await waitUntil("回到原来的树", () => rowTexts(wrapper).join("|") === "人物|星瑕|白灵");
        expect(state.finding.value).toBe(false);
    });

    it("窗口没有绑定项目：只有一句“打开作品后可用”", () => {
        const host = createEntriesViewHost(EntryTree, {world: null, state: entriesViewState(), open: () => undefined});
        const wrapper = mount(host, {global: {provide: provideText(port)}});
        cleanups.push(() => wrapper.unmount());
        expect(wrapper.text()).toBe("打开作品后可用");
    });

    it("新建条目：在“星瑕”下面建一个启用面板的物品，树里出现它、打开它的条目页；名字为空时“新建”不可用", async () => {
        const {other, state, opened, view} = await setup();
        const star = person("星瑕");
        const ids = await publish(other.canon, [star]);
        const starId = ids[star.id]!;
        state.expanded.value = ["folder:人物"];
        const wrapper = view();
        await waitUntil("条目出现", () => rowTexts(wrapper).includes("星瑕"));

        startNewEntry(state, starId);
        await waitUntil("对话框", () => document.body.querySelector("[data-new-entry]") !== null);
        // 右键只给了上级的 id：名字由宿主从读到的条目里补上，段头写出来。
        await waitUntil("上级的名字补上", () => document.body.querySelector("[data-new-entry-place-summary]")?.textContent?.includes("在星瑕下面") ?? false);
        const dialog = (): Element => document.body.querySelector("[role='dialog']")!;
        const create = (): HTMLButtonElement => [...dialog().querySelectorAll("button")].find((button) => button.textContent?.trim() === "新建")!;
        expect(create().disabled).toBe(true);
        const [name, kind] = [...dialog().querySelectorAll("input")] as HTMLInputElement[];
        const type = (input: HTMLInputElement, value: string): void => {
            input.value = value;
            input.dispatchEvent(new Event("input", {bubbles: true}));
        };
        // 一个控件一次：对话框是受控的，每次改动以宿主写回的草稿为准，同一拍里连改两个控件后一个会盖掉前一个。
        type(name!, "魔杖");
        await waitUntil("名字写进草稿", () => state.creating.value?.name === "魔杖");
        type(kind!, "物品");
        await waitUntil("登记的类型", () => dialog().textContent?.includes("数值") ?? false);
        dialog().querySelector<HTMLElement>("[data-checklist-item='nbook.canon.panel']")!.click();
        await waitUntil("“新建”可用", () => !create().disabled);
        create().click();

        await waitUntil("打开了它的条目页", () => opened.length === 1);
        await waitUntil("树里出现在星瑕下面", () => rowTexts(wrapper).join("|") === "人物|星瑕|魔杖");
        expect(state.creating.value).toBeNull();
        const stored = await other.canon.call("object", {ref: {kind: "entry", id: opened[0]!}});
        if (!stored.ok) throw new Error(JSON.stringify(stored.failure));
        expect(stored.value.object).toMatchObject({type: "物品", folder: "物品", parent: starId, init: {name: "魔杖", data: {panel: {type: "nbook.canon.panel", enabled: true}}}});
    });

    it("同一种类里已有同名的条目（输出 4）：没等提示就按新建也先停下；“打开它”去看那一个；再按一次才建", async () => {
        const {other, state, opened, view} = await setup();
        const ids = await publish(other.canon, [person("星瑕", {type: "人物"})]);
        const existing = Object.values(ids)[0]!;
        view();
        const dialog = (): Element | null => document.body.querySelector("[data-new-entry]")?.closest("[role='dialog']") ?? null;
        const button = (label: string): HTMLButtonElement | undefined => [...(dialog()?.querySelectorAll("button") ?? [])].find((item) => item.textContent?.trim() === label);
        startNewEntry(state, null);
        await waitUntil("对话框", () => dialog() !== null);
        state.creating.value = {...state.creating.value!, name: "星瑕", kind: "人物"};
        await waitUntil("“新建”可用", () => button("新建")?.disabled === false);
        button("新建")!.click();
        await waitUntil("停在提示上", () => dialog()?.querySelector("[data-same-name]")?.textContent?.includes("人物里已经有“星瑕”") === true && button("仍然新建")?.disabled === false);
        expect(opened).toEqual([]);

        dialog()!.querySelector<HTMLElement>("[data-same-name-open]")!.click();
        await waitUntil("打开已有的那一个", () => opened.length === 1 && dialog() === null);
        expect(opened).toEqual([existing]);

        startNewEntry(state, null);
        await waitUntil("对话框", () => dialog() !== null);
        state.creating.value = {...state.creating.value!, name: "星瑕", kind: "人物"};
        await waitUntil("提示", () => button("仍然新建")?.disabled === false);
        button("仍然新建")!.click();
        await waitUntil("建出第二个", () => opened.length === 2);
        expect(opened[1]).not.toBe(existing);
    });

    it("空作品里点“新建人物”：种类是人物，勾上人物与形象两个模块；新建以后条目上启用的是这两个模块", async () => {
        const {opened, view, other} = await setup();
        const wrapper = view();
        await waitUntil("空状态", () => wrapper.find("[data-entries-empty]").exists());
        const person = wrapper.get("[data-entries-empty]").findAll("button").find((button) => button.text() === "新建人物")!;
        await person.trigger("click");
        const dialog = (): Element => document.body.querySelector("[role='dialog']")!;
        // 登记的类型是对话框开了才读的：读到以后勾选补上人物与形象。
        const checked = (): string[] => [...dialog().querySelectorAll<HTMLElement>("[role='option'][aria-selected='true']")].map((option) => option.textContent?.trim() ?? "");
        await waitUntil("人物与形象勾上", () => document.body.querySelector("[data-new-entry]") !== null && checked().sort().join("|") === ["人物", "形象"].sort().join("|"));
        const [name, kind] = [...dialog().querySelectorAll("input")] as HTMLInputElement[];
        expect(kind!.value).toBe("人物");
        expect(dialog().textContent).toContain("新建人物");
        // 种类的候选：登记的四个在前。
        expect([...dialog().querySelectorAll("[data-new-entry-kinds] button")].map((button) => button.textContent?.trim())).toEqual(["人物", "组织", "地点", "物品", "物种"]);
        name!.value = "星瑾";
        name!.dispatchEvent(new Event("input", {bubbles: true}));
        const create = (): HTMLButtonElement => [...dialog().querySelectorAll("button")].find((button) => button.textContent?.trim() === "新建")!;
        await waitUntil("“新建”可用", () => !create().disabled);
        create().click();
        await waitUntil("打开了它的条目页", () => opened.length === 1);
        const stored = await other.canon.call("object", {ref: {kind: "entry", id: opened[0]!}});
        if (!stored.ok) throw new Error(JSON.stringify(stored.failure));
        const entry = stored.value.object as Entry;
        expect(entry).toMatchObject({type: "人物", folder: "人物", init: {name: "星瑾"}});
        expect(Object.keys(entry.init.data)).toEqual(["character", "look"]);
    });

    it("标题栏的“新建条目”：树里选中了一项时，预填成它同一层（上级，与不等于它种类的分组）；右键空白处、没选中时都空着", async () => {
        const {other, state, view} = await setup();
        const academy = person("学院", {type: "组织", folder: "组织"});
        const council = person("学生会", {type: "组织", folder: "学院组织", parent: academy.id});
        const club = person("棋社", {type: "组织", folder: "组织", parent: academy.id});
        const ids = await publish(other.canon, [academy, council, club]);
        state.expanded.value = ["folder:组织", ids[academy.id]!];
        const wrapper = view();
        await waitUntil("条目出现", () => rowTexts(wrapper).includes("学生会") && rowTexts(wrapper).includes("棋社"));

        startNewEntry(state, null, {nearSelected: true});
        expect(state.creating.value).toMatchObject({parent: null, folder: "", folderTouched: false});
        state.creating.value = null;

        state.selected.value = ids[council.id]!;
        await waitUntil("记下选中的那一项的位置", () => state.near.value !== null);
        startNewEntry(state, null, {nearSelected: true});
        expect(state.creating.value).toMatchObject({parent: ids[academy.id], parentName: "学院", folder: "学院组织", folderTouched: true});
        // 窗口开着时再点“新建”：不重置作者填的草稿，只通知宿主把窗口提到最上。
        const draft = state.creating.value;
        const raised = state.raised!.value;
        startNewEntry(state, null);
        expect(state.creating.value).toBe(draft);
        expect(state.raised!.value).toBe(raised + 1);
        state.creating.value = null;
        // 树里右键空白处、分组行（不带 nearSelected）：照旧建在最上面一层，不跟着选中项。
        startNewEntry(state, null);
        expect(state.creating.value).toMatchObject({parent: null, parentName: "", folder: "", folderTouched: false});
        state.creating.value = null;

        // 选中项的分组就是它种类的缺省：只预填上级，分组留给新条目的种类。
        state.selected.value = ids[club.id]!;
        await waitUntil("换了选中项", () => state.near.value !== null && !("folder" in state.near.value));
        startNewEntry(state, null, {nearSelected: true});
        expect(state.creating.value).toMatchObject({parent: ids[academy.id], folder: "", folderTouched: false});
    });

    it("是谁的马甲按别名在整个世界里找（树里没展开过的也找得到）：选上以后本体与上级都是它", async () => {
        const {other, state, view} = await setup();
        const star = person("星瑕");
        star.init.aliases = ["阿瑕"];
        const ids = await publish(other.canon, [star]);
        // 手动标记已调整过展开状态以保持“人物”收起：星瑕没被树读到，候选只能来自世界里的查找。
        state.expandedTouched!.value = true;
        const wrapper = view();
        await waitUntil("分组出现", () => rowTexts(wrapper).includes("人物"));
        expect(rowTexts(wrapper)).not.toContain("星瑕");

        startNewEntry(state, null);
        await waitUntil("对话框", () => document.body.querySelector("[data-new-entry-place]") !== null);
        document.body.querySelector<HTMLElement>("[data-new-entry-place]")!.click();
        await waitUntil("位置与出场展开", () => document.body.querySelector("[data-new-entry-same-as] input[role='combobox']") !== null);
        const picker = document.body.querySelector<HTMLInputElement>("[data-new-entry-same-as] input[role='combobox']")!;
        picker.focus();
        picker.click();
        picker.value = "阿瑕";
        picker.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("高亮落在星瑕", () => document.body.querySelector("[role='option'][data-highlighted]")?.textContent?.includes("星瑕") === true);
        picker.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("选上了", () => state.creating.value?.sameAs === ids[star.id]);
        expect(state.creating.value).toMatchObject({sameAs: ids[star.id], sameAsName: "星瑕", parent: ids[star.id], parentName: "星瑕"});
    });

    it("“人物”这个种类没登记时，空状态里没有“新建人物”", async () => {
        const {view} = await setup(() => mergeEntryKinds(BUILTIN_ENTRY_KINDS.filter((item) => item.declaration.kind !== "人物")));
        const wrapper = view();
        await waitUntil("空状态", () => wrapper.find("[data-entries-empty]").exists());
        expect(wrapper.get("[data-entries-empty]").findAll("button").map((button) => button.text())).toEqual(["新建条目"]);
    });

    it("种类的候选：登记的种类排在作品里用过的词前面，同一个词只列一次", async () => {
        const {other, state, view} = await setup();
        await publish(other.canon, [person("魔杖", {type: "法器", folder: "法器"}), person("短剑", {type: "物品", folder: "物品"})]);
        state.expanded.value = ["folder:法器", "folder:物品"];
        const wrapper = view();
        await waitUntil("条目出现", () => rowTexts(wrapper).includes("魔杖") && rowTexts(wrapper).includes("短剑"));
        startNewEntry(state, null);
        await waitUntil("对话框", () => document.body.querySelector("[data-new-entry-kinds]") !== null);
        expect([...document.body.querySelectorAll("[data-new-entry-kinds] button")].map((button) => button.textContent?.trim())).toEqual(["人物", "组织", "地点", "物品", "物种", "法器"]);
    });
});
