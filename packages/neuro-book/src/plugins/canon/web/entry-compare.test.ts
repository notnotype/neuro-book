/** 双章对比的锚与行（docs/specs/canon/author-ui.md 的“双章对比”）。 */

import {describe, expect, test} from "bun:test";

import {diffEntryBetweenChapters} from "../shared/entry-diff";
import type {EntryDiffSide} from "../shared/entry-diff";
import type {BandNode} from "./components/entry-page/timeline-band";
import {chooseAnchors, compareGroups, defaultBase, moveAnchor} from "./entry-compare";
import type {CanonBoundText} from "./positions";

const chapters = ["c1", "c2", "c3", "c4", "c5"].map((id, index) => ({id, index: index + 1, title: ""}));
const node = (value: string, count: number): BandNode => ({value, count, chapter: null, label: value, note: "", planned: false, volume: -1});
/** 文字只要认得出是哪一条：键加参数。 */
const text = ((key: string, params?: Readonly<Record<string, unknown>>) => {
    return params === undefined ? key : `${key}(${Object.values(params).join(",")})`;
}) as CanonBoundText;

describe("两个锚", () => {
    test("缺省的基准是对照之前最近一章有变动的；没有就是最初", () => {
        const nodes = [node("initial", 0), node("c1:end", 2), node("c3:end", 1), node("c5:end", 0)];
        expect(defaultBase("c5:end", nodes, chapters)).toBe("c3:end");
        expect(defaultBase("c3:end", nodes, chapters)).toBe("c1:end");
        expect(defaultBase("c1:end", nodes, chapters)).toBe("initial");
    });
    test("点基准之前移基准，点对照之后移对照，点中间移近的，点锚自己不动", () => {
        const anchors = {base: "c2:end", target: "c4:end"};
        expect(moveAnchor(anchors, "c1:end", chapters)).toEqual({base: "c1:end", target: "c4:end"});
        expect(moveAnchor(anchors, "c5:end", chapters)).toEqual({base: "c2:end", target: "c5:end"});
        expect(moveAnchor(anchors, "c4:end", chapters)).toBe(anchors);
        expect(moveAnchor({base: "c1:end", target: "c5:end"}, "c2:end", chapters)).toEqual({base: "c2:end", target: "c5:end"});
        expect(moveAnchor({base: "c1:end", target: "c5:end"}, "c4:end", chapters)).toEqual({base: "c1:end", target: "c4:end"});
    });
    test("同一章里开头在末尾之前：基准能停在这一章开头，选反了照样对调", () => {
        const nodes = [node("c2:end", 1), node("c3:start", 1), node("c3:end", 1)];
        expect(defaultBase("c3:end", nodes, chapters)).toBe("c3:start");
        expect(chooseAnchors({base: "c1:end", target: "c3:start"}, {base: "c3:end"}, chapters)).toEqual({base: "c3:start", target: "c3:end"});
    });
    test("下拉里选反了对调，选成同一处不动", () => {
        const anchors = {base: "c2:end", target: "c4:end"};
        expect(chooseAnchors(anchors, {base: "c5:end"}, chapters)).toEqual({base: "c4:end", target: "c5:end"});
        expect(chooseAnchors(anchors, {base: "c4:end"}, chapters)).toBe(anchors);
    });
});

describe("对比的行", () => {
    const side = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}): EntryDiffSide => ({
        view: {name: "星瑕", aliases: [], summary: "", text: [], namespaces: {bag: {type: "x.bag", fields: Object.fromEntries(Object.entries(fields).map(([id, value]) => [id, {value}]))}}, ...extra} as never,
        declarations: {bag: [{id: "money", label: "存款", kind: "number", unit: "元"}, {id: "boss", label: "上司", kind: "ref"}, {id: "items", label: "物品", kind: "list"}] as never},
    });
    const rowsOf = (before: EntryDiffSide, after: EntryDiffSide) => compareGroups(diffEntryBetweenChapters(before, after), {module: () => "行囊", before: {e1: "老周"}, after: {}}, text).find((group) => group.namespace === "bag")!;

    test("数写差与单位；引用写名字，查不到名字不写 id；没有名字的字段不写标识符", () => {
        const group = rowsOf(side({money: 1200, boss: {ref: "e1"}, secretCode: "x"}), side({money: 900, boss: {ref: "e9"}, secretCode: "x"}));
        const [money, boss, unnamed] = group.rows;
        expect(money).toMatchObject({label: "存款", note: "−300 元", trend: "down", changed: true});
        expect(boss!.before.text).toBe("老周");
        expect(boss!.after.text).toBe("names.someEntry");
        expect(unnamed).toMatchObject({label: "names.someField", changed: false, note: ""});
        expect(group.changed).toBe(2);
    });
    test("列表按项对：少了的标在基准一侧，多出、改了的标在对照一侧", () => {
        const row = rowsOf(side({items: [{id: "a", label: "钥匙"}, {id: "b", label: "旧账本", 数量: 1}]}), side({items: [{id: "b", label: "旧账本", 数量: 2}, {id: "c", label: "车票"}]})).rows[0]!;
        expect(row.before.items?.map((item) => [item.text, item.mark])).toEqual([["钥匙", "gone"], ["旧账本", "changed"]]);
        expect(row.after.items?.map((item) => [item.text, item.mark])).toEqual([["旧账本", "changed"], ["车票", "added"]]);
        expect(row.note).toBe("compare.added(1)gallery.joincompare.gone(1)");
    });
    test("基准那时还没有这个模块", () => {
        const before = {view: {name: "星瑕", aliases: [], summary: "", text: [], namespaces: {}} as never};
        expect(rowsOf(before, side({money: 5})).rows[0]).toMatchObject({before: {text: "compare.absent", empty: true}, after: {text: "5 元"}, note: "compare.appeared"});
    });
});
