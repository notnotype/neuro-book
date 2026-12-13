import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {CatalogCategoriesResponse, CatalogListResponse, CatalogPluginDetail} from "@notnotype/nb-site-market-contract";

import {insertBan, insertPlugin, openMarketDb} from "../testing/db";
import {seedVersion} from "../testing/catalog";
import {catalogDetail, categoryCounts, listCatalog, parseListQuery} from "./query";
import {CatalogCache, compareCodePoints} from "./snapshot";

function world() {
    const db = openMarketDb();
    const add = (id: string, info: Record<string, unknown>, options: {firstIncludedAt?: number; includedAt?: number} = {}) => {
        insertPlugin(db, id, {visible: true, firstIncludedAt: options.firstIncludedAt ?? 0});
        seedVersion(db, id, "1.0.0", {info, includedAt: options.includedAt ?? 1000});
    };
    return {db, add, cache: new CatalogCache(db)};
}

const list = (cache: CatalogCache, query: Record<string, string> = {}, scope?: {publisher: string}) => listCatalog(cache.current(), parseListQuery(query), scope);
const idsOf = (response: {items: {id: string}[]}): string[] => response.items.map((item) => item.id);

describe("参数（输出 23）", () => {
    it("q、category、tag 为空或只有空白与没给一样", () => {
        const {add, cache} = world();
        add("a.one", {});
        expect(idsOf(list(cache, {q: "  ", category: "", tag: " "}))).toEqual(["a.one"]);
    });

    it("写法不对回 bad_request：未知分类、不合写法的标签、过长的 q、多余的参数、sort 与分页", () => {
        for (const query of ([{category: "nope"}, {tag: "bad tag!"}, {q: "x".repeat(65)}, {foo: "1"}, {sort: "random"}, {page: "0"}, {pageSize: "49"}, {pageSize: "0"}] as Record<string, string>[])) {
            expect(() => parseListQuery(query)).toThrow();
        }
        expect(parseListQuery({q: "x".repeat(64)}).q).toHaveLength(64);
        // 码位计数：64 个四字节字符放得下。
        expect(() => parseListQuery({q: "𠮷".repeat(64)})).not.toThrow();
        expect(() => parseListQuery({q: "𠮷".repeat(65)})).toThrow();
    });

    it("tag 规范化后比较", () => {
        const {add, cache} = world();
        add("a.one", {keywords: ["fantasy"]});
        add("a.two", {keywords: ["other"]});
        expect(idsOf(list(cache, {tag: "FANTASY"}))).toEqual(["a.one"]);
    });
});

describe("筛选、排序与翻页（输出 23）", () => {
    it("q 的档位：完全相同、前缀、名字里含有、标签、说明", () => {
        const {add, cache} = world();
        add("a.zeta", {displayName: "Other", description: "mentions moon here"});
        add("a.keyed", {displayName: "Other", keywords: ["moonlight"]});
        add("a.contains", {displayName: "The moon"});
        add("a.prefix", {displayName: "Moonpie"});
        add("a.exact", {displayName: "Moon"});
        const found = list(cache, {q: "MOON"});
        expect(idsOf(found)).toEqual(["a.exact", "a.prefix", "a.contains", "a.keyed", "a.zeta"]);
        expect(found.total).toBe(5);
    });

    it("category 只列分类里有它的", () => {
        const {add, cache} = world();
        add("a.one", {categories: ["writing"]});
        add("a.two", {categories: ["research"]});
        expect(idsOf(list(cache, {category: "writing"}))).toEqual(["a.one"]);
    });

    it("四种排序，并列的再按 id 升序", () => {
        const {add, cache} = world();
        add("a.b", {displayName: "Beta"}, {firstIncludedAt: 10, includedAt: 100});
        add("a.a", {displayName: "alpha"}, {firstIncludedAt: 30, includedAt: 100});
        add("a.c", {}, {firstIncludedAt: 20, includedAt: 300});
        expect(idsOf(list(cache, {sort: "updated"}))).toEqual(["a.c", "a.a", "a.b"]);
        expect(idsOf(list(cache))).toEqual(["a.c", "a.a", "a.b"]);
        expect(idsOf(list(cache, {sort: "first-included"}))).toEqual(["a.a", "a.c", "a.b"]);
        // 没有显示名时用 id：“a.c” 的第二个字符 "." 小于 "l"，排在 alpha 之前；不分大小写。
        expect(idsOf(list(cache, {sort: "name"}))).toEqual(["a.c", "a.a", "a.b"]);
        // 没有 q 时 relevance 等同 updated。
        expect(idsOf(list(cache, {sort: "relevance"}))).toEqual(["a.c", "a.a", "a.b"]);
    });

    it("name 按码位比较：四字节字符排在 U+FF21 之后，不像 UTF-16 单元那样排到前面", () => {
        expect(compareCodePoints("𠮷", "Ａ")).toBeGreaterThan(0);
        expect("𠮷" < "Ａ").toBe(true);
        const {add, cache} = world();
        add("a.wide", {displayName: "Ａ"});
        add("a.astral", {displayName: "𠮷"});
        expect(idsOf(list(cache, {sort: "name"}))).toEqual(["a.wide", "a.astral"]);
    });

    it("page 超过最后一页时 items 为空；pageSize 切页", () => {
        const {add, cache} = world();
        for (const name of ["a.a", "a.b", "a.c"]) add(name, {});
        const second = list(cache, {pageSize: "2", page: "2"});
        expect(second).toMatchObject({total: 3, page: 2, pageSize: 2});
        expect(second.items).toHaveLength(1);
        expect(list(cache, {pageSize: "2", page: "3"}).items).toEqual([]);
        expect(Value.Check(CatalogListResponse, second)).toBe(true);
    });
});

describe("详情页、分类与按发布者（输出 24 到 27）", () => {
    it("版本按 semver 从高到低、撤下的没有理由字段，封禁只给范围、理由与时刻", () => {
        const {db, add, cache} = world();
        add("a.one", {});
        seedVersion(db, "a.one", "1.9.0", {state: "withdrawn", withdrawnReason: "SECRET-WITHDRAW", includedAt: 500});
        seedVersion(db, "a.one", "1.10.0");
        db.query(`INSERT INTO bans (plugin_id, versions, reason, note, at, created_by_kind) VALUES ('a.one', '1.9.0', 'public why', 'INTERNAL-NOTE', 7, 'cli')`).run();
        const detail = catalogDetail(db, cache.current(), "a.one");
        expect(detail.versions.map((version) => [version.version, version.state])).toEqual([["1.10.0", "included"], ["1.9.0", "withdrawn"], ["1.0.0", "included"]]);
        expect(detail.versionsTotal).toBe(3);
        expect(detail.versions[1]!.bans).toEqual([{versions: "1.9.0", reason: "public why", at: "1970-01-01T00:00:00.007Z"}]);
        expect(detail.install).toBe("official:a.one");
        expect(JSON.stringify(detail)).not.toContain("SECRET-WITHDRAW");
        expect(JSON.stringify(detail)).not.toContain("INTERNAL-NOTE");
        expect(Value.Check(CatalogPluginDetail, detail)).toBe(true);
    });

    it("整个插件被 * 封禁时详情可读、installable 为假、每个版本带着封禁；不存在与不可读回 not_found", () => {
        const {db, add, cache} = world();
        add("a.one", {});
        insertBan(db, "a.one", "*", "malware", 9);
        const detail = catalogDetail(db, cache.current(), "a.one");
        expect(detail.installable).toBe(false);
        expect(detail.versions[0]!.bans).toHaveLength(1);
        expect(() => catalogDetail(db, cache.current(), "a.none")).toThrow("plugin not found");
        insertPlugin(db, "a.pending", {visible: true});
        seedVersion(db, "a.pending", "1.0.0", {state: "pending"});
        expect(() => catalogDetail(db, cache.current(), "a.pending")).toThrow("plugin not found");
    });

    it("版本多于 200 个时给最高的 200 个，versionsTotal 是全部，1.10.0 排在 1.9.0 前", () => {
        const {db, cache} = world();
        insertPlugin(db, "a.many", {visible: true});
        for (let minor = 0; minor < 201; minor += 1) seedVersion(db, "a.many", `1.${String(minor)}.0`);
        const detail = catalogDetail(db, cache.current(), "a.many");
        expect(detail.versionsTotal).toBe(201);
        expect(detail.versions).toHaveLength(200);
        expect(detail.versions.slice(0, 2).map((version) => version.version)).toEqual(["1.200.0", "1.199.0"]);
        expect(detail.versions.at(-1)!.version).toBe("1.1.0");
    });

    it("分类：0 个的也给，顺序同分类表，只数公开可见的", () => {
        const {add, cache} = world();
        add("a.one", {categories: ["research"]});
        const response = categoryCounts(cache.current());
        expect(response.items.map((item) => item.id).slice(0, 2)).toEqual(["writing", "review"]);
        expect(response.items.find((item) => item.id === "research")!.count).toBe(1);
        expect(Value.Check(CatalogCategoriesResponse, response)).toBe(true);
    });

    it("按发布者列：只列这个发布者的", () => {
        const {add, cache} = world();
        add("a.one", {});
        add("b.two", {});
        expect(idsOf(list(cache, {}, {publisher: "b"}))).toEqual(["b.two"]);
    });
});
