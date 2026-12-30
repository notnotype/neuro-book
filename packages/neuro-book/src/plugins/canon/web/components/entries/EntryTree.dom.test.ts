/**
 * EntryTree（同名 .md，docs/specs/canon/author-ui.md 输出 2、5）：分组行、次级色与说明、“再显示”、展开了还没读到的一层、
 * 点了发什么事件。
 */

import {mount} from "@vue/test-utils";
import type {Component} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import {VirtualTree} from "@notnotype/nb-tree/vue";
import type {TreeDropTarget} from "@notnotype/nb-tree/vue";

import EntryTree from "./EntryTree.vue";
import type {EntryTreeItem, EntryTreeLayer} from "./entry-tree";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const item = (id: string, name: string, extra: Partial<EntryTreeItem> = {}): EntryTreeItem => ({id, name, type: "人物", folder: "", hasChildren: false, appeared: true, deleted: false, ...extra});
const layer = (items: EntryTreeItem[], remaining = 0, loading = false): EntryTreeLayer => ({items, remaining, loading});

function tree(layers: Record<string, EntryTreeLayer>, expanded: string[] = [], selected?: string) {
    const wrapper = mount(EntryTree, {props: {layers, expanded, ...(selected === undefined ? {} : {selected})}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    const rows = () => wrapper.findAll("[role='treeitem']").map((row) => ({id: row.attributes("data-tree-id"), text: row.text()}));
    const row = (id: string) => wrapper.get(`[data-tree-id="${id}"]`);
    return {wrapper, rows, row};
}

describe("EntryTree", () => {
    it("根下按分组插分组行，分组按第一个条目出现的先后；没有分组的留在原位；一层没列完时末尾是“再显示”", () => {
        const {rows} = tree({"": layer([item("a", "星瑕", {folder: "人物"}), item("p", "联邦"), item("b", "白灵", {folder: "人物"}), item("c", "学院", {folder: "地点"})], 3)}, ["folder:人物", "folder:地点"]);
        expect(rows()).toEqual([
            {id: "folder:人物", text: "人物"},
            {id: "a", text: "星瑕"},
            {id: "b", text: "白灵"},
            {id: "p", text: "联邦"},
            {id: "folder:地点", text: "地点"},
            {id: "c", text: "学院"},
            {id: "more:", text: "再显示（还有 3 项）"},
        ]);
    });

    it("图标：条目是它的种类，登记的优先；分组认名字、再认成员共同的种类，混着的是文件夹；“再显示”没有", async () => {
        const root = layer([
            item("a", "星瑕", {folder: "人物"}), item("s", "银狼", {folder: "人物", type: "物种"}),
            item("b", "学院", {folder: "主角常去", type: "地点"}),
            item("c", "魔杖", {folder: "物品与概念", type: "物品"}), item("d", "魔力潮汐", {folder: "物品与概念", type: "潮汐"}),
        ], 2);
        const {wrapper, row} = tree({"": root}, ["folder:人物", "folder:主角常去", "folder:物品与概念"]);
        await wrapper.setProps({kindIcons: {物种: "i-lucide-dog"}});
        const icon = (id: string) => row(id).find(".entry-tree-row__icon");
        const cases = {"folder:人物": "i-lucide-user-round", a: "i-lucide-user-round", s: "i-lucide-dog", "folder:主角常去": "i-lucide-map-pin", "folder:物品与概念": "i-lucide-folder-open", c: "i-lucide-package", d: "i-lucide-bookmark"};
        for (const [id, name] of Object.entries(cases)) expect({id, classes: icon(id).classes()}).toEqual({id, classes: expect.arrayContaining([name])});
        expect(icon("a").attributes("aria-hidden")).toBe("true");
        expect(icon("more:").exists()).toBe(false);
        await wrapper.setProps({expanded: []});
        expect(icon("folder:物品与概念").classes()).toContain("i-lucide-folder");
    });

    it("读屏的同级位置：根下是分组与没分组的条目，分组下是它的成员；“再显示”不算", () => {
        const {wrapper} = tree({"": layer([item("a", "星瑕", {folder: "人物"}), item("p", "联邦"), item("b", "白灵", {folder: "人物"}), item("c", "学院", {folder: "地点"})], 3)}, ["folder:人物"]);
        const positions = wrapper.findAll("[role='treeitem']").map((row) => [row.attributes("data-tree-id"), row.attributes("aria-posinset"), row.attributes("aria-setsize")]);
        expect(positions).toEqual([
            ["folder:人物", "1", "3"],
            ["a", "1", "2"],
            ["b", "2", "2"],
            ["p", "2", "3"],
            ["folder:地点", "3", "3"],
            ["more:", undefined, undefined],
        ]);
    });

    it("没出场的名字用次级色、后面写“未出场”；已删除的写“已删除”", () => {
        const {row} = tree({"": layer([item("a", "星瑕"), item("b", "哥哥", {appeared: false}), item("c", "旧人", {deleted: true, appeared: false})])});
        expect(row("a").text()).toBe("星瑕");
        expect(row("b").text()).toBe("哥哥未出场");
        expect(row("b").find(".truncate").classes()).toContain("entry-tree-row__muted");
        expect(row("a").find(".truncate").classes()).not.toContain("entry-tree-row__muted");
        expect(row("c").text()).toBe("旧人已删除");
    });

    it("展开了还没读到的一层下面是“读取中…”；读到以后是那一层的条目与它的“再显示”", async () => {
        const {rows, wrapper} = tree({"": layer([item("a", "星瑕", {hasChildren: true})])}, ["a"]);
        expect(rows()).toEqual([{id: "a", text: "星瑕"}, {id: "loading:a", text: "读取中…"}]);
        await wrapper.setProps({layers: {"": layer([item("a", "星瑕", {hasChildren: true})]), a: layer([item("b", "哥哥")], 2)}});
        expect(rows()).toEqual([{id: "a", text: "星瑕"}, {id: "b", text: "哥哥"}, {id: "more:a", text: "再显示（还有 2 项）"}]);
    });

    it("点条目发 open、不动展开（有子条目的也是）；点箭头只展开收起、不打开；点“再显示”发 more（根是 null）；点分组是展开收起；点“读取中”什么也不做", async () => {
        const {row, wrapper} = tree({"": layer([item("a", "星瑕", {folder: "人物", hasChildren: true})], 1), a: layer([], 0, true)}, ["folder:人物", "a"]);
        await row("a").trigger("click");
        expect(wrapper.emitted("open")).toEqual([["a"]]);
        expect(wrapper.emitted("update:expanded")).toBeUndefined();
        await row("a").get("[data-tree-toggle]").trigger("click");
        expect(wrapper.emitted("update:expanded")).toEqual([[["folder:人物"]]]);
        expect(wrapper.emitted("open")).toEqual([["a"]]);
        await row("more:").trigger("click");
        await row("folder:人物").trigger("click");
        expect(wrapper.emitted("update:expanded")?.at(-1)).toEqual([["a"]]);
        await row("loading:a").trigger("click");
        expect(wrapper.emitted("open")).toEqual([["a"]]);
        expect(wrapper.emitted("more")).toEqual([[null]]);
        expect(wrapper.emitted("update:expanded")).toHaveLength(2);
    });

    it("根这一层还没读到时只有“读取中…”；读到了一项也没有时是“还没有条目”", async () => {
        const {wrapper} = tree({});
        expect(wrapper.text()).toBe("读取中…");
        await wrapper.setProps({layers: {"": layer([])}});
        expect(wrapper.text()).toBe("还没有条目");
    });

    it("可以新建时，空着是带两个新建按钮的空状态：新建人物发 create-person，新建条目发 create(null)；不能写时按钮禁用、写原因", async () => {
        const {wrapper} = tree({"": layer([])});
        await wrapper.setProps({creatable: true});
        const empty = wrapper.get("[data-entries-empty]");
        expect(empty.text()).toContain("还没有设定");
        const buttons = empty.findAll("button");
        expect(buttons.map((button) => button.text())).toEqual(["新建人物", "新建条目"]);
        await buttons[0]!.trigger("click");
        await buttons[1]!.trigger("click");
        expect(wrapper.emitted("create-person")).toHaveLength(1);
        expect(wrapper.emitted("create")).toEqual([[null]]);
        await wrapper.setProps({blockedReason: "世界只读"});
        const blocked = wrapper.get("[data-entries-empty]").findAll("button");
        expect(blocked.every((button) => (button.element as HTMLButtonElement).disabled && button.attributes("title") === "世界只读")).toBe(true);
        // “人物”这个种类没登记时只有“新建条目”。
        await wrapper.setProps({blockedReason: "", createPerson: false});
        expect(wrapper.get("[data-entries-empty]").findAll("button").map((button) => button.text())).toEqual(["新建条目"]);
    });

    it("世界断开时树下面停靠一条提示与“重试”，树照常显示；点“重试”发 retry", async () => {
        const wrapper = mount(EntryTree, {props: {layers: {"": layer([item("a", "星瑕")])}, expanded: [], disconnected: true}, global: {provide: provideText(port)}, attachTo: document.body});
        mounted.push(wrapper);
        expect(wrapper.get("[role='status']").text()).toContain("世界已断开");
        expect(wrapper.find("[data-tree-id='a']").exists()).toBe(true);
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
    });

    it("选中项由宿主给", () => {
        const {row} = tree({"": layer([item("a", "星瑕"), item("b", "白灵")])}, [], "b");
        expect(row("b").attributes("aria-selected")).toBe("true");
        expect(row("a").attributes("aria-selected")).toBe("false");
    });

    it("键盘：焦点在树上，方向键、Home、End 只移焦点不选中、右键展开、Enter 打开、打字跳到名字开头的行；菜单键在焦点行开“在它下面新建”（输出 5）", async () => {
        const wrapper = mount(EntryTree, {props: {layers: {"": layer([item("a", "星瑕", {hasChildren: true}), item("b", "白灵"), item("c", "学院")])}, expanded: [], selected: "a", creatable: true}, global: {provide: provideText(port)}, attachTo: document.body});
        mounted.push(wrapper);
        const root = wrapper.get("[role='tree']");
        const press = async (key: string, init: KeyboardEventInit = {}): Promise<void> => {
            root.element.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init}));
            await wrapper.vm.$nextTick();
        };
        const active = (): string | undefined => document.getElementById(root.attributes("aria-activedescendant") ?? "")?.getAttribute("data-tree-id") ?? undefined;
        (root.element as HTMLElement).focus();
        await wrapper.vm.$nextTick();
        // 进树时从选中的条目开始。
        expect(active()).toBe("a");
        await press("ArrowDown");
        expect([active(), wrapper.emitted("open")]).toEqual(["b", undefined]);
        await press("End");
        expect([active(), wrapper.emitted("open")]).toEqual(["c", undefined]);
        await press("Home");
        expect([active(), wrapper.emitted("open")]).toEqual(["a", undefined]);
        await press("ArrowRight");
        expect(wrapper.emitted("update:expanded")).toEqual([[["a"]]]);
        await press("学");
        expect(active()).toBe("c");
        await press("Enter");
        expect(wrapper.emitted("open")).toEqual([["c"]]);
        await press("ContextMenu");
        const entry = [...document.body.querySelectorAll("[role='menuitem']")].find((node) => node.textContent?.includes("在它下面新建")) as HTMLElement;
        entry.click();
        await wrapper.vm.$nextTick();
        expect(wrapper.emitted("create")).toEqual([["c"]]);
    });

    it("键盘焦点跟着宿主换的选中走；焦点行被收起回到上级；Space 同 Enter；读完最后一页落到新读出的第一项", async () => {
        const items = [item("a", "星瑕", {hasChildren: true}), item("b", "白灵"), item("c", "学院")];
        const wrapper = mount(EntryTree, {props: {layers: {"": layer(items), a: layer([item("a1", "旧日")], 2)}, expanded: ["a"], selected: "b"}, global: {provide: provideText(port)}, attachTo: document.body});
        mounted.push(wrapper);
        const root = wrapper.get("[role='tree']");
        const press = async (key: string): Promise<void> => {
            root.element.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
            await wrapper.vm.$nextTick();
        };
        const active = (): string | undefined => document.getElementById(root.attributes("aria-activedescendant") ?? "")?.getAttribute("data-tree-id") ?? undefined;
        (root.element as HTMLElement).focus();
        await wrapper.vm.$nextTick();
        await press("ArrowDown");
        expect(active()).toBe("c");
        // 作者在别处换了打开的条目：回到树上从它开始。
        await wrapper.setProps({selected: "a1"});
        expect(active()).toBe("a1");
        await press(" ");
        expect(wrapper.emitted("open")).toEqual([["a1"]]);
        // 焦点行所在的那一层被收起：回到上级。
        await wrapper.setProps({expanded: []});
        expect(active()).toBe("a");
        await wrapper.setProps({expanded: ["a"]});
        await press("ArrowDown");
        await press("ArrowDown");
        expect(active()).toBe("more:a");
        await press("Enter");
        expect(wrapper.emitted("more")).toEqual([["a"]]);
        await wrapper.setProps({layers: {"": layer(items), a: layer([item("a1", "旧日"), item("a2", "新日"), item("a3", "后日")])}});
        expect(active()).toBe("a2");
    });

    describe("滚到底自动接着读", () => {
        const page = (from: number, count: number) => Array.from({length: count}, (_, at) => item(`e${String(from + at)}`, `条目${String(from + at)}`));
        /** happy-dom 没有布局，共用树不报距离：替它报。 */
        const endAt = (wrapper: ReturnType<typeof mount>, distance: number) => wrapper.findComponent(VirtualTree as Component).vm.$emit("end-distance", distance);

        it("离底不到 120 像素读一页；读失败（条数没变）不再自动读，点了仍会读；读成了到底再读下一页", async () => {
            const {wrapper, row} = tree({"": layer(page(0, 5), 20)});
            endAt(wrapper, 120);
            expect(wrapper.emitted("more")).toBeUndefined();
            endAt(wrapper, 119);
            expect(wrapper.emitted("more")).toEqual([[null]]);
            // 失败：宿主给的层没有变，滚动还在报距离。
            for (const distance of [80, 0, 40]) endAt(wrapper, distance);
            await wrapper.setProps({layers: {"": layer(page(0, 5), 20)}});
            endAt(wrapper, 0);
            expect(wrapper.emitted("more")).toHaveLength(1);
            await row("more:").trigger("click");
            expect(wrapper.emitted("more")).toHaveLength(2);

            // 读成了：旧的距离作废，不接着多读一页，等新的距离。
            await wrapper.setProps({layers: {"": layer(page(0, 10), 15)}});
            expect(wrapper.emitted("more")).toHaveLength(2);
            endAt(wrapper, 30);
            expect(wrapper.emitted("more")).toHaveLength(3);
        });

        it("新的一页全在收起的分组里、行数没变：还没填满就接着读，读完为止", async () => {
            const hidden = (count: number) => page(0, count).map((entry) => ({...entry, folder: "地点"}));
            const {wrapper} = tree({"": layer(hidden(5), 10)});
            endAt(wrapper, 0);
            await wrapper.setProps({layers: {"": layer(hidden(10), 5)}});
            expect(wrapper.emitted("more")).toEqual([[null], [null]]);
            await wrapper.setProps({layers: {"": layer(hidden(15), 0)}});
            endAt(wrapper, 0);
            expect(wrapper.emitted("more")).toHaveLength(2);
        });

        it("末行是展开的条目那一层的“再显示”时读那一层；夹在中间的不自动读；世界断开时不读", async () => {
            const layers = {"": layer([item("a", "星瑕", {hasChildren: true})]), a: layer(page(0, 3), 4)};
            const {wrapper} = tree(layers, ["a"]);
            await wrapper.setProps({disconnected: true});
            endAt(wrapper, 0);
            expect(wrapper.emitted("more")).toBeUndefined();
            await wrapper.setProps({disconnected: false});
            endAt(wrapper, 0);
            expect(wrapper.emitted("more")).toEqual([["a"]]);

            const middle = tree({...layers, "": layer([item("a", "星瑕", {hasChildren: true}), item("b", "白灵")])}, ["a"]);
            endAt(middle.wrapper, 0);
            expect(middle.wrapper.emitted("more")).toBeUndefined();
        });
    });

    it("不能新建时行上的右键照浏览器的；能新建时接住、出自己的菜单", async () => {
        const contextOn = (wrapper: ReturnType<typeof mount>, id: string): boolean => {
            const event = new MouseEvent("contextmenu", {bubbles: true, cancelable: true});
            wrapper.get(`[data-tree-id="${id}"]`).element.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const plain = tree({"": layer([item("a", "星瑕")])});
        expect(contextOn(plain.wrapper, "a")).toBe(false);
        await plain.wrapper.setProps({creatable: true});
        expect(contextOn(plain.wrapper, "a")).toBe(true);
    });

    it("拖动的门（输出 61）：movable 时没删除的条目能拖，已删除的、不 movable 时拖不起来；树外没有落点", async () => {
        const {wrapper} = tree({"": layer([item("a", "星瑕"), item("c", "旧人", {deleted: true, hasChildren: true})])});
        // 手势要真实的布局（elementFromPoint），在 e2e 里；这里只看交给共用树的两个判定。泛型组件按 Component 找。
        const shared = () => wrapper.findComponent(VirtualTree as Component);
        const props = (): Record<string, unknown> => shared().props() as Record<string, unknown>;
        const startDrag = () => props().startDrag as (id: string) => boolean;
        expect(startDrag()("a")).toBe(false);
        await wrapper.setProps({movable: true});
        expect(startDrag()("c")).toBe(false);
        expect(startDrag()("a")).toBe(true);
        const resolveDrop = props().resolveDrop as (target: TreeDropTarget) => unknown;
        expect(resolveDrop({kind: "outside", root: document.body, top: null, point: {x: 0, y: 0}})).toBeNull();
        expect(resolveDrop({kind: "row", id: "a", offset: 0.5, x: 20})).toMatchObject({action: {kind: "none"}});
    });

    it("creatable 时右键一行有“在它下面新建”，选了发 create（右键分组是根这一层）；不是 creatable 时没有菜单", async () => {
        const plain = tree({"": layer([item("a", "星瑕", {folder: "人物"})])}, ["folder:人物"]);
        await plain.row("a").trigger("contextmenu");
        expect(document.body.textContent).not.toContain("在它下面新建");
        plain.wrapper.unmount();

        const wrapper = mount(EntryTree, {props: {layers: {"": layer([item("a", "星瑕", {folder: "人物"})])}, expanded: ["folder:人物"], creatable: true}, global: {provide: provideText(port)}, attachTo: document.body});
        mounted.push(wrapper);
        const choose = async (id: string): Promise<void> => {
            await wrapper.get(`[data-tree-id="${id}"]`).trigger("contextmenu");
            await wrapper.vm.$nextTick();
            const entry = [...document.body.querySelectorAll("[role='menuitem']")].find((node) => node.textContent?.includes("在它下面新建")) as HTMLElement;
            entry.click();
            await wrapper.vm.$nextTick();
        };
        await choose("a");
        await choose("folder:人物");
        expect(wrapper.emitted("create")).toEqual([["a"], [null]]);
    });
});
