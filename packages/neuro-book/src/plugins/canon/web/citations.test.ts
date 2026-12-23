/** 正文引处（docs/specs/canon/author-ui.md 输出 49）：哪些依据算引处、看到哪一章为止、列表的一项算到列表上。 */

import {describe, expect, it} from "bun:test";

import {citationsByPath} from "./citations";
import type {CitationInput} from "./citations";
import type {CanonBoundText} from "./positions";

const text = ((key: string, params?: Readonly<Record<string, unknown>>) => (params === undefined ? key : `${key}(${Object.values(params).join(",")})`)) as CanonBoundText;
const chapters = ["c1", "c2", "c3"].map((id, index) => ({id, index: index + 1, title: ""}));
type Patch = {readonly path: string; readonly basis?: unknown; readonly entry?: string};
const change = (id: string, chapter: string, patches: readonly Patch[], told: readonly {readonly quote?: string}[] = [], extra: Record<string, unknown> = {}) => ({
    chapter,
    change: {id, status: "active", booked: true, told, patches: patches.map(({path, basis, entry = "e1"}) => ({at: {entry, path}, ...(basis === undefined ? {} : {basis})})), ...extra},
});
const quote = (words: string) => ({kind: "quote", quote: words});
const cited = (given: Partial<Omit<CitationInput, "changes" | "initBasis">> & {readonly changes?: unknown; readonly initBasis?: unknown}) => citationsByPath({entry: "e1", changes: [], chapters, position: {kind: "chapter", chapter: "c3", edge: "end"}, ...given} as unknown as CitationInput, text);

describe("正文引处", () => {
    it("初值与改动里依据是原文引用的算；估计的不算；同一句只列一次", () => {
        const found = cited({initBasis: {"look.外貌": quote("淡金长发"), "panel.存款": {kind: "estimate", note: "大概"}}, changes: [change("a", "c1", [{path: "look.外貌", basis: quote("淡金长发")}]), change("b", "c2", [{path: "look.外貌", basis: quote("剪短了头发")}])]});
        expect(found.get("look.外貌")).toEqual([{quote: "淡金长发", where: ""}, {quote: "剪短了头发", where: "place.chapter(2)"}]);
        expect(found.has("panel.存款")).toBe(false);
    });
    it("只看到所在的位置为止：停在一章开头不算这一章，最初只有初值", () => {
        const changes = [change("a", "c1", [{path: "x.y", basis: quote("一")}]), change("b", "c2", [{path: "x.y", basis: quote("二")}])];
        const at = (position: unknown) => (cited({changes, position} as never).get("x.y") ?? []).map((item) => item.quote);
        expect(at({kind: "chapter", chapter: "c2", edge: "end"})).toEqual(["一", "二"]);
        expect(at({kind: "chapter", chapter: "c2", edge: "start"})).toEqual(["一"]);
        expect(at({kind: "initial"})).toEqual([]);
        expect(at({kind: "before", change: "a"})).toEqual(["一"]);
    });
    it("改动自己没带引文时用这条变更在正文里的讲述；别的条目上的改动不算；列表的一项算到列表上", () => {
        const found = cited({changes: [change("a", "c1", [{path: "bag.items[wand].名字"}, {path: "x.y", entry: "e2"}], [{quote: " 她拔出魔杖。 "}, {}])]});
        expect([...found.entries()]).toEqual([["bag.items", [{quote: "她拔出魔杖。", where: "place.chapter(1)"}]]]);
    });
    it("撤销的、还没记账的变更不算", () => {
        const given = [{path: "x.y", basis: quote("一")}];
        expect(cited({changes: [change("a", "c1", given, [], {status: "undone"}), change("b", "c1", given, [], {booked: false})]}).size).toBe(0);
    });
});
