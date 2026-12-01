/**
 * 共用树里不靠布局的合同（docs/specs/ui/virtual-tree.md 输出 3 到 6）：哪些行响应按下、双击与右键，单选不带修饰，空白处右键，
 * 参考线加深哪一层，宿主要求开菜单。行高、滚动、拖动与动画要真实布局，在资源管理器与设定树的 e2e 里。
 * 行插槽照宿主的做法写：把 `bind` 绑在行的根元素上，按下、双击、右键交回树给的回调。
 */

import {afterEach, describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {defineComponent, h} from "vue";
import type {Component} from "vue";

import type {TreeRow} from "../rows";
import type {TreeRowSlot} from "./tree-types";
import VirtualTree from "./VirtualTree.vue";

const row = (id: string, depth: number, parent: string | null, extra: Partial<TreeRow> = {}): TreeRow => ({id, depth, parent, expandable: false, expanded: false, ...extra});
/** 人物（展开）→ 星瑕（展开）→ 哥哥、妹妹；“再显示”能聚焦不能选中；“读取中”不能聚焦。 */
const ROWS: TreeRow[] = [
    row("人物", 0, null, {expandable: true, expanded: true}),
    row("星瑕", 1, "人物", {expandable: true, expanded: true}),
    row("哥哥", 2, "星瑕"),
    row("妹妹", 2, "星瑕"),
    row("more", 0, null, {selectable: false}),
    row("loading", 0, null, {focusable: false}),
];

let wrapper: VueWrapper | null = null;
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
});

type Props = Partial<{multiple: boolean; blankMenu: boolean; guideFrom: number; focus: string | null; handleKey: () => "none" | "handled" | {readonly menu: string}}>;

/** 树发出的事件按名字记下（参数原样）。 */
type Emitted = Record<string, unknown[][] | undefined>;

function mountTree(props: Props = {}) {
    const events: Emitted = {};
    const record = (name: string) => (...args: unknown[]): void => {
        (events[name] ??= []).push(args);
    };
    const Host = defineComponent({
        setup() {
            // 泛型 SFC 交给 h() 时 vue-tsc 推不出插槽的类型：按普通组件传，属性与插槽的形状由下面的写法与 VirtualTree.md 对照。
            return () => h(VirtualTree as Component, {
                rows: ROWS,
                selected: [],
                focus: props.focus ?? null,
                label: "设定",
                multiple: props.multiple,
                blankMenu: props.blankMenu,
                guideFrom: props.guideFrom,
                handleKey: props.handleKey ?? (() => "none"),
                onRowPress: record("row-press"),
                onRowActivate: record("row-activate"),
                onRowContext: record("row-context"),
                onBlankContext: record("blank-context"),
            }, {
                row: (slot: TreeRowSlot<TreeRow>) => h("div", {
                    ...slot.bind,
                    id: slot.domId,
                    role: "treeitem",
                    "data-guide": slot.guideActive === null ? "none" : String(slot.guideActive),
                    onClick: (event: MouseEvent) => slot.press(event, "row"),
                    onDblclick: () => slot.activate(),
                    onContextmenu: (event: MouseEvent) => {
                        event.preventDefault();
                        slot.context(event);
                    },
                }, slot.row.id),
            });
        },
    });
    wrapper = mount(Host, {attachTo: document.body});
    const tree = {emitted: (name: string) => events[name]};
    const rowEl = (id: string) => wrapper!.get(`[data-tree-row="${id}"]`);
    return {tree, rowEl, root: wrapper.get("[data-tree]")};
}

describe("按下、双击与右键", () => {
    it("不能聚焦的行按下不发 row-press，但焦点照样放到树上", async () => {
        const {tree, rowEl, root} = mountTree();
        await rowEl("loading").trigger("click");
        expect(tree.emitted("row-press")).toBeUndefined();
        expect(document.activeElement).toBe(root.element);
    });

    it("能聚焦、不能选中的行：按下发 row-press，双击与右键不发", async () => {
        const {tree, rowEl} = mountTree();
        await rowEl("more").trigger("click");
        await rowEl("more").trigger("dblclick");
        await rowEl("more").trigger("contextmenu");
        expect(tree.emitted("row-press")).toEqual([["more", {toggle: false, range: false}, "row"]]);
        expect(tree.emitted("row-activate")).toBeUndefined();
        expect(tree.emitted("row-context")).toBeUndefined();
    });

    it("能选中的行双击发 row-activate、右键发 row-context", async () => {
        const {tree, rowEl} = mountTree();
        await rowEl("哥哥").trigger("dblclick");
        await rowEl("哥哥").trigger("contextmenu", {clientX: 30, clientY: 40});
        expect(tree.emitted("row-activate")).toEqual([["哥哥"]]);
        expect(tree.emitted("row-context")).toEqual([["哥哥", 30, 40]]);
    });

    it("单选的树：aria-multiselectable 为 false，Ctrl、Shift 点击交给宿主时不带修饰", async () => {
        const single = mountTree({multiple: false});
        expect(single.root.attributes("aria-multiselectable")).toBe("false");
        await single.rowEl("哥哥").trigger("click", {ctrlKey: true, shiftKey: true});
        expect(single.tree.emitted("row-press")).toEqual([["哥哥", {toggle: false, range: false}, "row"]]);
        wrapper?.unmount();
        const multi = mountTree();
        await multi.rowEl("哥哥").trigger("click", {ctrlKey: true, shiftKey: true});
        expect(multi.tree.emitted("row-press")).toEqual([["哥哥", {toggle: true, range: true}, "row"]]);
    });
});

describe("空白处右键", () => {
    it("blankMenu 打开时行以外的空白处右键发 blank-context 并挡掉浏览器的菜单；行上右键不发", async () => {
        const {tree, rowEl, root} = mountTree({blankMenu: true});
        const blank = new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 5, clientY: 300});
        root.element.dispatchEvent(blank);
        await rowEl("哥哥").trigger("contextmenu");
        expect(blank.defaultPrevented).toBe(true);
        expect(tree.emitted("blank-context")).toEqual([[5, 300]]);
    });

    it("缺省不接空白处右键，浏览器的菜单照常", () => {
        const {tree, root} = mountTree();
        const blank = new MouseEvent("contextmenu", {bubbles: true, cancelable: true});
        root.element.dispatchEvent(blank);
        expect(blank.defaultPrevented).toBe(false);
        expect(tree.emitted("blank-context")).toBeUndefined();
    });
});

describe("缩进参考线与按键", () => {
    it("加深焦点行与连续同层兄弟上级的那一层；浅于 guideFrom 的不加深", () => {
        const deep = mountTree({focus: "哥哥", guideFrom: 1});
        expect(["星瑕", "哥哥", "妹妹"].map((id) => deep.rowEl(id).attributes("data-guide"))).toEqual(["none", "1", "1"]);
        wrapper?.unmount();
        const shallow = mountTree({focus: "哥哥", guideFrom: 2});
        expect(shallow.rowEl("哥哥").attributes("data-guide")).toBe("none");
    });

    it("宿主要求开菜单时，树在那一行发 row-context 并挡掉按键的默认行为", async () => {
        const {tree, root} = mountTree({focus: "哥哥", handleKey: () => ({menu: "哥哥"})});
        const key = new KeyboardEvent("keydown", {key: "F10", shiftKey: true, bubbles: true, cancelable: true});
        root.element.dispatchEvent(key);
        expect(key.defaultPrevented).toBe(true);
        expect(tree.emitted("row-context")?.[0]?.[0]).toBe("哥哥");
    });
});
