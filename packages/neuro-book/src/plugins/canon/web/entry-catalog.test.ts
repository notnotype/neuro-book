/** 条目目录的折法（docs/specs/canon/author-ui.md 的“设定目录”“图鉴墙”）：变动计数的口径、筛选、按分类与命中树。 */

import {describe, expect, test} from "bun:test";

import {entryRows} from "./components/entries/entry-tree";
import {buildCatalog, catalogKinds, hitTree, kindTree, matchCatalog, NO_FILTER} from "./entry-catalog";
import type {CatalogChange, CatalogInput} from "./entry-catalog";

const entry = (id: string, kind: string, parent: string | null = null, extra: Partial<CatalogInput["entries"][number]> = {}) => ({id, name: id, kind, parent, aliases: [], summary: "", appeared: true, ...extra});
const change = (chapter: string | undefined, over: Partial<CatalogChange["change"]>): CatalogChange => ({...(chapter === undefined ? {} : {chapter}), change: {text: "", status: "active", booked: true, involves: [], patches: [], ...over}});

const input: CatalogInput = {
    entries: [entry("林晚", "人物", null, {aliases: ["晚儿"]}), entry("书店", "地点"), entry("暗格", "地点", "书店", {summary: "藏着账本"}), entry("账本", "物品", "暗格", {appeared: false}), entry("目标一", "目标")],
    changes: [
        change("c1", {involves: ["林晚"], patches: [{at: {entry: "书店", path: "a.b"}, op: "set", value: 1}]}),
        change("c3", {involves: ["林晚", "林晚"], cast: [{who: "林晚", role: "present"}, {label: "路人", role: "present"}, {who: "x", as: "账本", role: "mentioned"}]}),
        change("c3", {involves: ["书店"], status: "undone"}),
        change("c2", {involves: ["书店"], booked: undefined}),
        change(undefined, {involves: ["暗格"]}),
    ],
    chapters: [{id: "c1"}, {id: "c2"}, {id: "c3"}],
    groups: [{kind: "group", title: "卷一", children: [{kind: "chapter", id: "c1"}, {kind: "chapter", id: "c2"}]}, {kind: "group", title: "卷二", children: [{kind: "group", title: "上", children: [{kind: "chapter", id: "c3"}]}]}],
    hiddenKinds: ["目标"],
};
const items = buildCatalog(input);
const at = (id: string) => items.find((item) => item.id === id)!;
/** 画出来的行：名字按层缩进。 */
const drawn = (tree: ReturnType<typeof kindTree>): string[] => entryRows(tree.layers, tree.expanded).map((row) => `${"  ".repeat(row.depth)}${row.kind === "folder" ? `[${row.title}]` : row.kind === "entry" ? row.item.name : row.kind}`);

describe("条目目录", () => {
    test("只数已经发生的变更，一条变更里同一个条目只算一次；没讲到章上的也算，但不进卷", () => {
        expect(at("林晚")).toMatchObject({changes: 2, first: "c1", latest: "c3"});
        expect([...at("林晚").volumes]).toEqual([0, 1]);
        expect(at("林晚")).toMatchObject({perVolume: [1, 1], companions: ["书店", "账本"]});
        expect(at("书店").changes).toBe(1);
        expect(at("账本")).toMatchObject({changes: 1, first: "c3"});
        expect(at("暗格")).toMatchObject({changes: 1, first: null, latest: null});
        expect(at("目标一")).toBeUndefined();
    });

    test("种类按登记的先后排，没登记的在后", () => {
        expect(catalogKinds(items, ["物品", "人物", "组织"])).toEqual([{kind: "物品", count: 1}, {kind: "人物", count: 1}, {kind: "地点", count: 2}]);
    });

    test("搜名字、别名与简介；筛选条件同时满足；伏笔还没读到时筛不出东西", () => {
        const names = (query: string, filter = {}, links: ReadonlyMap<string, number> | null = null) => matchCatalog(items, query, {...NO_FILTER, ...filter}, links).map((item) => item.name);
        expect(names("晚儿")).toEqual(["林晚"]);
        expect(names("账本")).toEqual(["暗格", "账本"]);
        expect(names("账本", {appeared: false})).toEqual(["账本"]);
        expect(names("", {kind: "地点", volume: 0})).toEqual(["书店"]);
        expect(names("", {foreshadowed: true})).toEqual([]);
        expect(names("", {foreshadowed: true}, new Map([["暗格", 2]]))).toEqual(["暗格"]);
    });

    test("按分类平铺：一类一组、不分上下级，收起的种类只剩组名", () => {
        expect(drawn(kindTree(items, ["人物"], ["人物"], "未分类"))).toEqual(["[人物]", "[地点]", "  书店", "  暗格", "[物品]", "  账本"]);
    });

    test("命中的连同上级一起画，分组照设定树的；没命中的旁支不画", () => {
        const hits = matchCatalog(items, "", {...NO_FILTER, appeared: false}, null);
        expect(drawn(hitTree(items, hits, new Map([["书店", "南城"]])))).toEqual(["[南城]", "  书店", "    暗格", "      账本"]);
    });
});
