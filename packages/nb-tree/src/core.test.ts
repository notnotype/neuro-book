/**
 * 核心的纯函数（docs/specs/ui/virtual-tree.md）：窗口、选择、起拖集合推导、导航键、按字母跳转。行按一棵小树手写：
 * 人物（展开）→ 星瑕（展开）→ 哥哥；人物 → 星瑾；组织（收起）；再显示（能聚焦、不能选中）；读取中（不能聚焦）。
 */

import {describe, expect, it} from "bun:test";

import {clampTop, click, contextSelect, depthAt, EMPTY_SELECTION, findByPrefix, levelX, navigate, prune, range, renderedRows, resolveDragSources, revealTop, rowIndent, selectAll} from "./index";
import type {NavOptions, Selection, TreeKey, TreeRow} from "./index";

const row = (id: string, depth: number, parent: string | null, extra: Partial<TreeRow> = {}): TreeRow => ({id, depth, parent, expandable: false, expanded: false, ...extra});
const ROWS: TreeRow[] = [
    row("人物", 0, null, {expandable: true, expanded: true}),
    row("星瑕", 1, "人物", {expandable: true, expanded: true}),
    row("哥哥", 2, "星瑕"),
    row("星瑾", 1, "人物"),
    row("组织", 0, null, {expandable: true}),
    row("more", 0, null, {selectable: false}),
    row("loading", 0, null, {focusable: false}),
];
const key = (name: string, extra: Partial<TreeKey> = {}): TreeKey => ({key: name, shift: false, toggle: false, alt: false, ...extra});
const at = (focus: string, selected: string[] = [focus]): Selection => ({selected, focus, anchor: focus});
const FILES: NavOptions = {selectOnMove: true};
const ENTRIES: NavOptions = {selectOnMove: false, multiple: false};

type OutlineSampleRow = TreeRow & {readonly kind: "group" | "chapter"};
const OUTLINE_ROWS: OutlineSampleRow[] = [
    {...row("group:1", 0, null, {expandable: true, expanded: true}), kind: "group"},
    {...row("ch:1", 1, "group:1"), kind: "chapter"},
    {...row("ch:2", 1, "group:1"), kind: "chapter"},
    {...row("group:2", 0, null, {expandable: true, expanded: true}), kind: "group"},
    {...row("ch:3", 1, "group:2"), kind: "chapter"},
    {...row("ch:4", 1, "group:2"), kind: "chapter"},
];
const isChapter = (item: OutlineSampleRow): boolean => item.kind === "chapter";

describe("窗口", () => {
    it("只渲染视口与上下各 10 行余量，另加要保持挂载的行", () => {
        expect(renderedRows({count: 1000, rowHeight: 26, viewport: 260, scrollTop: 2600, keep: [999]})).toEqual([...Array.from({length: 30}, (_, index) => 90 + index), 999]);
    });
    it("行在视口上方时滚到它的顶，在下方时滚到它的底，已经看得见时不动", () => {
        expect(revealTop(2, 26, 260, 260)).toBe(52);
        expect(revealTop(20, 26, 260, 0)).toBe(286);
        expect(revealTop(5, 26, 260, 0)).toBe(0);
    });
    it("内容变短以后滚动位置夹到合法范围：不超过最后一行贴底，不小于 0", () => {
        expect(clampTop(2600, 50, 26, 260)).toBe(1040);
        expect(clampTop(500, 5, 26, 260)).toBe(0);
        expect(clampTop(300, 50, 26, 260)).toBe(300);
    });
});

describe("几何", () => {
    it("第 d 层的行内容缩进、展开箭头中线与按横向位置选层是同一套：中线右边算这一层", () => {
        expect([rowIndent(0), rowIndent(2)]).toEqual([8, 32]);
        expect([levelX(0), levelX(2)]).toEqual([16, 40]);
        expect([depthAt(levelX(2)), depthAt(levelX(2) - 1), depthAt(levelX(2) + 11)]).toEqual([2, 1, 2]);
    });
});

describe("选择", () => {
    it("单击只选它；Ctrl（Meta）加减一项；Shift 是锚点到它的范围，Ctrl+Shift 并入已有选择", () => {
        let state = click(EMPTY_SELECTION, ROWS, "星瑕", {toggle: false, range: false});
        expect(state).toEqual(at("星瑕"));
        state = click(state, ROWS, "星瑾", {toggle: true, range: false});
        expect(state).toEqual({selected: ["星瑕", "星瑾"], focus: "星瑾", anchor: "星瑾"});
        state = click(state, ROWS, "星瑕", {toggle: true, range: false});
        expect(state.selected).toEqual(["星瑾"]);
        state = click({selected: ["人物"], focus: "星瑾", anchor: "星瑾"}, ROWS, "组织", {toggle: true, range: true});
        expect(state).toEqual({selected: ["人物", "星瑾", "组织"], focus: "组织", anchor: "星瑾"});
    });
    it("右键：已选的行保留整个选择，没选的行先只选它", () => {
        const two: Selection = {selected: ["星瑕", "星瑾"], focus: "星瑾", anchor: "星瑕"};
        expect(contextSelect(two, "星瑕")).toEqual({...two, focus: "星瑕"});
        expect(contextSelect(two, "组织")).toEqual(at("组织"));
    });
    it("Shift 范围只算能选中的行：跨过“再显示”与“读取中”", () => {
        expect(range(at("星瑾"), ROWS, "组织", false).selected).toEqual(["星瑾", "组织"]);
        expect(click(at("人物"), ROWS, "星瑾", {toggle: false, range: true}).selected).toEqual(["人物", "星瑕", "哥哥", "星瑾"]);
    });
    it("Shift 范围支持过滤谓词：跨卷连选自动跳过中间的卷头行，保持锚点不变", () => {
        const forward = range({selected: ["ch:1"], focus: "ch:1", anchor: "ch:1"}, OUTLINE_ROWS, "ch:4", false, isChapter);
        expect(forward).toEqual({selected: ["ch:1", "ch:2", "ch:3", "ch:4"], focus: "ch:4", anchor: "ch:1"});
        const backward = range({selected: ["ch:4"], focus: "ch:4", anchor: "ch:4"}, OUTLINE_ROWS, "ch:1", false, isChapter);
        expect(backward).toEqual({selected: ["ch:1", "ch:2", "ch:3", "ch:4"], focus: "ch:1", anchor: "ch:4"});
        const extended = range({selected: ["ch:1"], focus: "ch:3", anchor: "ch:3"}, OUTLINE_ROWS, "ch:4", true, isChapter);
        expect(extended).toEqual({selected: ["ch:1", "ch:3", "ch:4"], focus: "ch:4", anchor: "ch:3"});
    });
    it("全选按宿主给的条件筛，不选不能选中的行", () => {
        expect(selectAll(EMPTY_SELECTION, ROWS, (item) => item.depth > 0).selected).toEqual(["星瑕", "哥哥", "星瑾"]);
    });
    it("焦点行不见了：回到最近的仍在的上级，按宿主给的上级关系找", () => {
        const parents: Record<string, string | null> = {哥哥: "星瑕", 星瑕: "人物", 人物: null};
        const after = ROWS.filter((item) => item.id !== "哥哥" && item.id !== "星瑕");
        expect(prune(at("哥哥"), after, ROWS, (id) => parents[id] ?? null).focus).toBe("人物");
    });
    it("行刷新了、焦点停在能聚焦不能选中的“再显示”上：焦点留着，选择里没有它", () => {
        const refreshed = ROWS.map((item) => ({...item}));
        expect(prune({selected: ["组织", "more"], focus: "more", anchor: null}, refreshed, ROWS, () => null)).toEqual({selected: ["组织"], focus: "more", anchor: null});
    });
    it("还没读出来的 id（宿主的 pending 认它）不算不在了：选择、焦点与锚点都留着", () => {
        const state: Selection = {selected: ["星瑾", "新条目"], focus: "新条目", anchor: "新条目"};
        expect(prune(state, ROWS, ROWS, () => "人物", (id) => id === "新条目")).toEqual(state);
        expect(prune(state, ROWS, ROWS, () => "人物")).toEqual({selected: ["星瑾"], focus: "人物", anchor: null});
    });
    it("起拖源推导：按在已选行上时按可见阅读次序返回全部选中项（不因倒序点选乱序），按在未选行上时单拖该行", () => {
        const reversed: Selection = {selected: ["ch:4", "ch:1", "ch:3"], focus: "ch:3", anchor: "ch:3"};
        expect(resolveDragSources(reversed, OUTLINE_ROWS, "ch:3")).toEqual(["ch:1", "ch:3", "ch:4"]);
        expect(resolveDragSources(reversed, OUTLINE_ROWS, "ch:2")).toEqual(["ch:2"]);
        expect(resolveDragSources(reversed, OUTLINE_ROWS, "group:1")).toEqual(["group:1"]);
        expect(resolveDragSources(reversed, OUTLINE_ROWS, "missing")).toEqual([]);
    });
    it("起拖源推导：支持 outermost 父子去重与 canDrag/validate 校验", () => {
        const nested: Selection = {selected: ["哥哥", "人物", "组织"], focus: "组织", anchor: "组织"};
        expect(resolveDragSources(nested, ROWS, "哥哥", {outermost: true})).toEqual(["人物", "组织"]);
        expect(resolveDragSources(nested, ROWS, "哥哥", {canDrag: (item) => item.id !== "哥哥"})).toEqual([]);
        expect(resolveDragSources({selected: ["group:1", "ch:2"], focus: "ch:2", anchor: "ch:2"}, OUTLINE_ROWS, "ch:2", {
            validate: (chosen) => chosen.every((item) => item.kind === chosen[0]?.kind),
        })).toEqual([]);
    });
});

describe("导航键", () => {
    it("资源管理器：方向键同时移焦点与选择；设定树：只移焦点", () => {
        expect(navigate(ROWS, at("人物"), key("ArrowDown"), 10, FILES)).toEqual({kind: "select", selection: {selected: ["星瑕"], focus: "星瑕", anchor: "星瑕"}});
        expect(navigate(ROWS, at("人物"), key("ArrowDown"), 10, ENTRIES)).toEqual({kind: "select", selection: {...at("人物"), focus: "星瑕"}});
    });
    it("走到能聚焦、不能选中的“再显示”只移焦点；不能聚焦的“读取中”跳过", () => {
        expect(navigate(ROWS, at("组织"), key("ArrowDown"), 10, FILES)).toEqual({kind: "select", selection: {...at("组织"), focus: "more"}});
        expect(navigate(ROWS, at("more", []), key("ArrowDown"), 10, FILES)).toEqual({kind: "select", selection: {...at("more", []), focus: "more"}});
    });
    it("右键：收起的展开，展开的走到第一个下级；左键：展开的收起，否则跳到上级", () => {
        expect(navigate(ROWS, at("组织"), key("ArrowRight"), 10, ENTRIES)).toEqual({kind: "expand", id: "组织"});
        expect(navigate(ROWS, at("人物"), key("ArrowRight"), 10, ENTRIES)).toEqual({kind: "select", selection: {...at("人物"), focus: "星瑕"}});
        expect(navigate(ROWS, at("星瑕"), key("ArrowLeft"), 10, ENTRIES)).toEqual({kind: "collapse", id: "星瑕"});
        expect(navigate(ROWS, at("哥哥"), key("ArrowLeft"), 10, ENTRIES)).toEqual({kind: "select", selection: {...at("哥哥"), focus: "星瑕"}});
    });
    it("单选的树里 Shift、Space、Ctrl 加 A 不选；Enter、Delete 这些不是导航键，交回宿主", () => {
        expect(navigate(ROWS, at("人物"), key("ArrowDown", {shift: true}), 10, ENTRIES)).toEqual({kind: "select", selection: {...at("人物"), focus: "星瑕"}});
        expect(navigate(ROWS, at("人物"), key(" "), 10, ENTRIES)).toBeNull();
        expect(navigate(ROWS, at("人物"), key("a", {toggle: true}), 10, ENTRIES)).toBeNull();
        expect(navigate(ROWS, at("人物"), key("Enter"), 10, FILES)).toBeNull();
    });
    it("多选但不跟随移动选中（章节目录）：Shift+方向键跨过卷头只连选章，plainSpaceToggles=false 时仅 Ctrl+Space 切选", () => {
        const outlineNav: NavOptions<OutlineSampleRow> = {selectOnMove: false, multiple: true, rangeRows: isChapter, plainSpaceToggles: false};
        let state: Selection = {selected: [], focus: "ch:2", anchor: "ch:2"};
        const step1 = navigate(OUTLINE_ROWS, state, key("ArrowDown", {shift: true}), 10, outlineNav);
        expect(step1).toEqual({kind: "select", selection: {selected: ["ch:2"], focus: "group:2", anchor: "ch:2"}});
        if (step1?.kind === "select") state = step1.selection;
        const step2 = navigate(OUTLINE_ROWS, state, key("ArrowDown", {shift: true}), 10, outlineNav);
        expect(step2).toEqual({kind: "select", selection: {selected: ["ch:2", "ch:3"], focus: "ch:3", anchor: "ch:2"}});
        expect(navigate(OUTLINE_ROWS, {selected: ["ch:2"], focus: "ch:4", anchor: "ch:2"}, key(" "), 10, outlineNav)).toBeNull();
        expect(navigate(OUTLINE_ROWS, {selected: ["ch:2"], focus: "ch:4", anchor: "ch:2"}, key(" ", {toggle: true}), 10, outlineNav)).toEqual({
            kind: "select",
            selection: {selected: ["ch:2", "ch:4"], focus: "ch:4", anchor: "ch:4"},
        });
        expect(navigate(OUTLINE_ROWS, state, key("a", {toggle: true}), 10, outlineNav)).toEqual({
            kind: "select",
            selection: {...state, selected: ["ch:1", "ch:2", "ch:3", "ch:4"]},
        });
    });
    it("菜单键与 Shift+F10 在焦点行上开菜单", () => {
        expect(navigate(ROWS, at("星瑾"), key("ContextMenu"), 10, ENTRIES)).toEqual({kind: "menu", id: "星瑾"});
        expect(navigate(ROWS, at("星瑾"), key("F10", {shift: true}), 10, ENTRIES)).toEqual({kind: "menu", id: "星瑾"});
    });
});

describe("按字母跳转", () => {
    const label = (item: TreeRow): string => item.id;
    it("从焦点的下一行起找，到底绕回；同一个字连打在同字头的几行之间轮着走", () => {
        expect(findByPrefix(ROWS, "人物", "星", label)).toBe("星瑕");
        expect(findByPrefix(ROWS, "星瑕", "星星", label)).toBe("星瑾");
        expect(findByPrefix(ROWS, "星瑾", "星", label)).toBe("星瑕");
    });
    it("接着打的不同字先看当前行还对不对得上；对不上的为 null", () => {
        expect(findByPrefix(ROWS, "星瑕", "星瑕", label)).toBe("星瑕");
        expect(findByPrefix(ROWS, "人物", "火", label)).toBeNull();
    });
});
