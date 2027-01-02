/**
 * 设定树的落点规则（canon/author-ui.md 输出 61）：落在条目、分组的中段，两行之间按指针选层，树下的空白；“排在谁之后”按各层的
 * 原始顺序算、跳过已删除的；原地放下、放进自己的下层与已删除的条目没有落点；拖走一组的第一个条目时下一个接替它；一层没列完时不排到
 * 读到的最后一项之后。
 */

import {describe, expect, it} from "bun:test";

import {levelX} from "@notnotype/nb-tree";

import {entryDrop, entryDropKey} from "./entry-drop";
import type {EntryDropOver} from "./entry-drop";
import {entryRows} from "./entry-tree";
import type {EntryTreeItem, EntryTreeLayer} from "./entry-tree";

const item = (id: string, extra: Partial<EntryTreeItem> = {}): EntryTreeItem => ({id, name: id, type: "人物", folder: "", hasChildren: false, appeared: true, deleted: false, ...extra});
const layer = (items: EntryTreeItem[]): EntryTreeLayer => ({items, remaining: 0, loading: false});

// 原始顺序 a p b d c；树上是：人物[a[a1 a2] b]、p、d（已删除，有子条目）、地点[c]。
const layers: Record<string, EntryTreeLayer> = {
    "": layer([item("a", {folder: "人物", hasChildren: true}), item("p"), item("b", {folder: "人物"}), item("d", {deleted: true, hasChildren: true}), item("c", {folder: "地点"})]),
    a: layer([item("a1"), item("a2")]),
};
const rows = entryRows(layers, ["folder:人物", "folder:地点", "a"]);
/** 指针在第 `depth` 层展开箭头中线右边一点。 */
const at = (id: string, offset: number, depth = 0): EntryDropOver => ({kind: "row", id, offset, x: levelX(depth) + 2});
const drop = (source: string, over: EntryDropOver) => entryDrop(source, rows, layers, over);

describe("entryDrop", () => {
    it("树上的行与原始顺序对得上（下面各条的前提）", () => {
        expect(rows.map((row) => `${row.id}@${row.depth}`)).toEqual(["folder:人物@0", "a@1", "a1@2", "a2@2", "b@1", "p@0", "d@0", "folder:地点@0", "c@1"]);
    });

    it("落在条目行的中段：成为它的子条目、排在最后（不写 after）；已经是它的子条目、自己、自己的下层、已删除的条目没有落点", () => {
        expect(drop("p", at("a", 0.5))).toEqual({kind: "into", target: "a", placement: {entry: "p", parent: "a"}, keep: null});
        expect(drop("a1", at("a", 0.5)).kind).toBe("none");
        expect(drop("a", at("a", 0.5)).kind).toBe("none");
        expect(drop("a", at("a1", 0.5)).kind).toBe("none");
        expect(drop("p", at("d", 0.5)).kind).toBe("none");
    });

    it("落在分组行的中段：移到这个分组、根这一层最后；已经在这个分组的根层没有落点", () => {
        expect(drop("a1", at("folder:地点", 0.5))).toEqual({kind: "folder", target: "folder:地点", title: "地点", placement: {entry: "a1", parent: null, folder: "地点", after: "c"}, keep: null});
        expect(drop("b", at("folder:人物", 0.5)).kind).toBe("none");
    });

    it("展开的分组、条目与第一项之间只有一层：放成第一项", () => {
        expect(drop("p", at("folder:人物", 0.9))).toMatchObject({kind: "place", placement: {parent: null, folder: "人物", after: null}, band: "folder:人物", line: {row: "folder:人物", depth: 1}, anchor: {id: "a", side: "before"}});
        expect(drop("p", at("a", 0.9))).toMatchObject({kind: "place", placement: {parent: "a", after: null}, band: "a", anchor: {id: "a1", side: "before"}});
    });

    it("子树末尾按指针的横向位置在上下两行的层之间选层，锚点是上一行在那一层的祖先", () => {
        // a2 与 b 之间可选第 1、2 层。
        expect(drop("p", at("a2", 0.9, 2))).toMatchObject({placement: {parent: "a", after: "a2"}, band: "a", line: {row: "a2", depth: 2}, anchor: {id: "a2", side: "after"}});
        expect(drop("p", at("a2", 0.9, 1))).toMatchObject({placement: {parent: null, folder: "人物", after: "a"}, band: "folder:人物", line: {row: "a2", depth: 1}});
        // 指针比可选的层更靠左或更靠右：夹到范围里。
        expect(drop("p", at("a2", 0.9, 0))).toMatchObject({line: {depth: 1}});
        expect(drop("p", at("a2", 0.9, 5))).toMatchObject({line: {depth: 2}});
        // 缝是下一行的上四分之一：同一条缝。
        expect(entryDropKey(drop("p", at("b", 0.1, 1)))).toBe(entryDropKey(drop("p", at("a2", 0.9, 1))));
    });

    it("一整组之后、根这一层：不分组，排在下一个根层元素的第一个条目之前，才出现在这一组与它之间", () => {
        expect(drop("a1", at("b", 0.9, 0))).toMatchObject({placement: {parent: null, folder: "", after: "a"}, band: null, line: {row: "b", depth: 0}, anchor: {id: "folder:人物", side: "after"}});
    });

    it("锚点已删除时排在它前面最近的没删除的之后（内核不把已删除的算作同级）", () => {
        expect(drop("p", at("d", 0.9, 0))).toMatchObject({placement: {parent: null, folder: "", after: "b"}, anchor: {id: "d", side: "after"}});
    });

    it("树下的空白：根这一层、不分组、排在最后", () => {
        expect(drop("a1", {kind: "blank"})).toMatchObject({kind: "place", placement: {parent: null, folder: "", after: "c"}, line: {row: "c", depth: 0}, anchor: {id: "folder:地点", side: "after"}});
    });

    it("原地放下没有落点；放到自己的下层没有落点；已删除的条目拖不起来", () => {
        // p 原来就在人物一组之后、a 之后。
        expect(drop("p", at("b", 0.9, 0)).kind).toBe("none");
        expect(drop("a2", at("a1", 0.9, 2)).kind).toBe("none");
        expect(drop("a", at("a1", 0.9, 2)).kind).toBe("none");
        expect(drop("d", at("p", 0.5)).kind).toBe("none");
    });

    it("分组的成员在组里排在谁后面没变就是原地（原始顺序里夹着别的条目也一样）", () => {
        // 原始顺序 a p b：b 在人物组里本来就排在 a 后面。
        expect(drop("b", at("a2", 0.9, 1)).kind).toBe("none");
    });

    it("拖走一组的第一个条目：同一次写入里下一个没删除的成员先接替它原来的位置，这一组不跳", () => {
        expect(drop("a", at("b", 0.9, 1))).toMatchObject({placement: {parent: null, folder: "人物", after: "b"}, keep: {entry: "b", parent: null, after: null}});
        expect(drop("a", at("c", 0.9, 1))).toMatchObject({placement: {folder: "地点", after: "c"}, keep: {entry: "b", parent: null, after: null}});
        // 拖它落回自己上下的缝（分组行与它之间、它的子树末尾选第 1 层）：是原地，没有落点。
        expect(drop("a", at("folder:人物", 0.9)).kind).toBe("none");
        expect(drop("a", at("a2", 0.9, 1)).kind).toBe("none");
        // 不是第一个：不用接替。
        expect(drop("b", at("c", 0.9, 1))).toMatchObject({keep: null});
    });

    it("一层没列完（有“再显示”）时，排到读到的最后一项之后的放法没有落点：树下的空白、移到分组、“再显示”上面的缝", () => {
        const partial = {...layers, "": {...layers[""]!, remaining: 5}};
        const partialRows = entryRows(partial, ["folder:人物", "folder:地点", "a"]);
        const dropPartial = (source: string, over: EntryDropOver) => entryDrop(source, partialRows, partial, over);
        expect(dropPartial("a1", {kind: "blank"}).kind).toBe("none");
        expect(dropPartial("a1", at("folder:地点", 0.5)).kind).toBe("none");
        expect(dropPartial("a1", at("c", 0.9, 1)).kind).toBe("none");
        // 排在中间的照常。
        expect(dropPartial("a1", at("b", 0.9, 1))).toMatchObject({kind: "place", placement: {after: "b"}});
    });

    it("“再显示”“读取中”行上没有落点；它们下沿的缝选到上一层时，是上一棵子树之后的那条缝", () => {
        // 根：x（展开，只读到 x1、还剩 3 项）、y、w（展开，还在读）、z。
        const status = {"": layer([item("x", {hasChildren: true}), item("y"), item("w", {hasChildren: true}), item("z")]), x: {...layer([item("x1")]), remaining: 3}};
        const statusRows = entryRows(status, ["x", "w"]);
        expect(statusRows.map((row) => `${row.id}@${row.depth}`)).toEqual(["x@0", "x1@1", "more:x@1", "y@0", "w@0", "loading:w@1", "z@0"]);
        const dropStatus = (source: string, over: EntryDropOver) => entryDrop(source, statusRows, status, over);
        expect(dropStatus("z", at("more:x", 0.5, 1)).kind).toBe("none");
        expect(dropStatus("z", at("more:x", 0.9, 1)).kind).toBe("none");
        expect(dropStatus("z", at("loading:w", 0.1, 1)).kind).toBe("none");
        expect(dropStatus("z", at("more:x", 0.9, 0))).toMatchObject({kind: "place", placement: {parent: null, folder: "", after: "x"}, line: {row: "more:x", depth: 0}});
        expect(dropStatus("y", at("loading:w", 0.9, 0))).toMatchObject({kind: "place", placement: {parent: null, folder: "", after: "w"}, line: {row: "loading:w", depth: 0}});
    });

    it("比较键只含写入的三项：插入线不同、写法相同算同一个动作", () => {
        expect(entryDropKey({kind: "none"})).toBeNull();
        expect(entryDropKey(drop("p", at("a", 0.5)))).toBe(JSON.stringify(["a", null, "last"]));
    });
});
