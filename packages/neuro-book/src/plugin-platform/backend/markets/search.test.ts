/**
 * 市场搜索（docs/specs/runtime/plugin-marketplace.md 输出 14，验收 8）：匹配与排序的各档、官方在前、封禁不列出、已装与待生效、
 * 不兼容的版本、只搜启用的市场、不联网。市场缓存经真实的刷新写出，被观察的是 `search` 交回的项。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {ACME_PROFILE} from "../../testing/profile";
import {marketIndexDocument, marketVersionItem} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import type {Markets} from "./markets";
import {createMarketSearch} from "./search";
import type {InstalledPlugin} from "./search";

let world: MarketsWorld;
beforeEach(async () => {
    world = await marketsWorld();
});
afterEach(async () => {
    await world.cleanup();
});

const ENV = ACME_PROFILE.officialMarket.urlEnv;
const OFFICIAL_URL = () => `${world.market.origin}/official.json`;
const ALPHA = "https://alpha.example/alpha.json";

type Version = string | {readonly version: string; readonly engines?: string; readonly contributes?: Record<string, unknown>; readonly hostFeatures?: ReadonlyArray<string>};

/** 索引里的一个插件条目；`versions` 缺省只有一个兼容的 1.0.0。 */
function entry(id: string, extra: Record<string, unknown> = {}, versions: ReadonlyArray<Version> = ["1.0.0"]) {
    return {
        id,
        ...extra,
        versions: versions.map((each) => {
            const spec = typeof each === "string" ? {version: each} : each;
            return marketVersionItem(ACME_PROFILE, id, spec.version, {
                ...(spec.engines === undefined ? {} : {engines: {acme: spec.engines}}),
                ...(spec.contributes === undefined ? {} : {contributes: spec.contributes}),
                ...(spec.hostFeatures === undefined ? {} : {hostFeatures: spec.hostFeatures}),
            });
        }),
    };
}

const blocked = (id: string, versions: string, reason = "有问题") => ({id, versions, reason, at: "2026-12-08"});

interface Setup {
    readonly official?: ReadonlyArray<unknown>;
    readonly officialBans?: ReadonlyArray<unknown>;
    readonly alpha?: ReadonlyArray<unknown>;
    readonly alphaBans?: ReadonlyArray<unknown>;
}

/** 官方市场（环境变量接入）加可选的第三方市场 alpha，都刷新过。 */
async function setup(spec: Setup) {
    world.market.put("/official.json", {body: marketIndexDocument(ACME_PROFILE, "official", {displayName: "官方市场", plugins: spec.official ?? [], blocked: spec.officialBans ?? []})});
    const markets = world.build({env: {[ENV]: OFFICIAL_URL()}, mirrors: world.mirrorOf("alpha.example"), relaxRemote: true});
    await markets.refresh("official");
    if (spec.alpha !== undefined) {
        world.market.put("/alpha.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {plugins: spec.alpha, blocked: spec.alphaBans ?? []})});
        expect(await markets.add(ALPHA)).toMatchObject({ok: true});
    }
    return markets;
}

function searcher(markets: Markets, installed: ReadonlyArray<InstalledPlugin> = []) {
    const search = createMarketSearch({markets, profile: ACME_PROFILE, installed: () => Promise.resolve(installed)});
    return async (query: string, extra: {readonly limit?: number; readonly market?: string} = {}) => {
        const found = await search.search({query, limit: extra.limit ?? 50, ...(extra.market === undefined ? {} : {market: extra.market})});
        if (!found.ok) throw new Error(`搜索失败：${found.code}`);
        return found;
    };
}

describe("匹配与排序", () => {
    it("id 或显示名完全相同 > 前缀 > id 或显示名里含有 > 关键词 > 说明，不区分大小写", async () => {
        const markets = await setup({official: [
            entry("example.dictionary", {displayName: "Dictionary", description: "Keep NOTES and words"}),
            entry("example.writer", {displayName: "Writer tools", keywords: ["Notes"]}),
            entry("example.sidenotes", {displayName: "Side"}),
            entry("example.zplus", {displayName: "Notes Plus"}),
            entry("example.notes", {displayName: "NOTES"}),
            entry("example.unrelated", {displayName: "Other", description: "nothing here"}),
        ]});
        const search = searcher(markets);
        expect((await search("Notes")).items.map((item) => item.id)).toEqual(["example.notes", "example.zplus", "example.sidenotes", "example.writer", "example.dictionary"]);
        expect((await search("notes")).total).toBe(5);
    });

    it("id 全写完全相同也算最靠前；同一档里按 id 排", async () => {
        const markets = await setup({official: [entry("example.b", {description: "pad"}), entry("example.a", {description: "pad"}), entry("example.pad", {})]});
        const search = searcher(markets);
        expect((await search("example.pad")).items.map((item) => item.id)).toEqual(["example.pad"]);
        expect((await search("pad")).items.map((item) => item.id)).toEqual(["example.pad", "example.a", "example.b"]);
    });

    it("同一档里官方在前，再按 id；同 id 的几个市场各出一项", async () => {
        const markets = await setup({
            official: [entry("example.notes", {displayName: "Notes"})],
            alpha: [entry("aaa.first", {displayName: "Notes"}), entry("example.notes", {displayName: "Notes"})],
        });
        const found = await searcher(markets)("notes");
        expect(found.items.map((item) => `${item.market.key}:${item.id}`)).toEqual(["official:example.notes", "alpha:aaa.first", "alpha:example.notes"]);
        expect(found.items[0]!.market).toEqual({key: "official", displayName: "官方市场", official: true});
        expect(found.items[1]!.market).toEqual({key: "alpha", displayName: "alpha", official: false});
    });

    it("空查询列出全部（官方在前，再按 id）；limit 截在排序之后，total 是截之前的命中数", async () => {
        const markets = await setup({official: [entry("example.b"), entry("example.a")], alpha: [entry("aaa.c")]});
        const search = searcher(markets);
        expect((await search("  ")).items.map((item) => item.id)).toEqual(["example.a", "example.b", "aaa.c"]);
        const limited = await search("", {limit: 2});
        expect(limited.items.map((item) => item.id)).toEqual(["example.a", "example.b"]);
        expect(limited.total).toBe(3);
    });

    it("每项带索引写的显示名、说明、发布者、代码仓库与最新兼容版本的贡献摘要", async () => {
        const markets = await setup({official: [entry("example.notes", {displayName: "Notes", description: "记笔记", publisher: {name: "Acme Inc", url: "https://example.example"}, repository: "https://github.com/acme/notes", homepage: "https://example.example/notes"}, [
            {version: "1.0.0", contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0}},
            {version: "1.1.0", contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 1, skills: 1, profiles: 0}},
            {version: "2.0.0", engines: "^9.0.0", contributes: {serverCode: true, browserCode: true, agentTools: 9, views: 9, skills: 9, profiles: 9}},
        ])]});
        const [item] = (await searcher(markets)("notes")).items;
        expect(item).toEqual({
            id: "example.notes",
            displayName: "Notes",
            description: "记笔记",
            market: {key: "official", displayName: "官方市场", official: true},
            publisher: {name: "Acme Inc", url: "https://example.example"},
            repository: "https://github.com/acme/notes",
            latest: {version: "1.1.0", engines: expect.any(String)},
            // 贡献摘要是最新兼容版本的，不是更新但不兼容的 2.0.0 的
            contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 1, skills: 1, profiles: 0},
            newestIncompatible: {version: "2.0.0", engines: "^9.0.0"},
            installed: null,
        });
    });
});

describe("版本：不兼容与不列出", () => {
    it("只有不兼容版本的插件列出，latest 与贡献摘要为空、给最新不兼容版本与它的要求", async () => {
        const markets = await setup({official: [entry("example.future", {}, [{version: "2.0.0", engines: "^9.0.0"}, {version: "3.0.0", engines: "^10.0.0"}])]});
        const [item] = (await searcher(markets)("future")).items;
        expect(item).toMatchObject({id: "example.future", latest: null, contributes: null, newestIncompatible: {version: "3.0.0", engines: "^10.0.0"}});
    });

    it("版本项要宿主没有的宿主特性：那个版本不兼容，最新不兼容版本带上缺的那几项；版本范围不合的不带", async () => {
        const markets = await setup({official: [
            entry("example.staged", {}, [{version: "1.0.0", hostFeatures: ["acme.views"]}, {version: "2.0.0", hostFeatures: ["acme.views", "acme.stages"]}]),
            entry("example.forked", {}, [{version: "1.0.0", hostFeatures: ["acme.stages", "acme.views/glass"]}]),
            entry("example.future", {}, [{version: "3.0.0", engines: "^10.0.0"}]),
        ]});
        const items = Object.fromEntries((await searcher(markets)("")).items.map((item) => [item.id, item]));
        expect(items["example.staged"]).toMatchObject({latest: {version: "1.0.0"}, newestIncompatible: {version: "2.0.0", missing: ["acme.stages"]}});
        expect(items["example.forked"]).toMatchObject({latest: null, newestIncompatible: {version: "1.0.0", missing: ["acme.stages", "acme.views/glass"]}});
        expect(items["example.future"]!.newestIncompatible).toEqual({version: "3.0.0", engines: "^10.0.0"});
    });

    it("只有预发布版本的插件没有可提供的版本，不列出", async () => {
        const markets = await setup({official: [entry("example.beta", {}, ["1.0.0-beta.1"]), entry("example.stable", {}, ["1.0.0", "2.0.0-rc.1"])]});
        const found = await searcher(markets)("");
        expect(found.items.map((item) => item.id)).toEqual(["example.stable"]);
        expect(found.items[0]!.latest?.version).toBe("1.0.0");
    });
});

describe("封禁", () => {
    it("全部版本被封禁的不列出；只封一部分时照常列出，被封禁的版本不参选", async () => {
        const markets = await setup({
            official: [entry("example.gone", {}, ["1.0.0", "1.1.0"]), entry("example.partly", {}, ["1.0.0", "2.0.0"]), entry("example.fine")],
            officialBans: [blocked("example.gone", "*"), blocked("example.partly", ">=2.0.0")],
        });
        const found = await searcher(markets)("");
        expect(found.items.map((item) => [item.id, item.latest?.version])).toEqual([["example.fine", "1.0.0"], ["example.partly", "1.0.0"]]);
    });

    it("预发布版本被 * 命中也算封禁", async () => {
        const markets = await setup({official: [entry("example.gone", {}, ["1.0.0-rc.1"])], officialBans: [blocked("example.gone", "*")]});
        expect((await searcher(markets)("")).total).toBe(0);
    });

    it("作用范围同安装：第三方市场的封禁只藏它自己的条目，官方的封禁藏所有市场里的同名条目", async () => {
        const markets = await setup({
            official: [entry("example.notes"), entry("example.core")],
            alpha: [entry("example.notes"), entry("example.core")],
            alphaBans: [blocked("example.notes", "*")],
            officialBans: [blocked("example.core", "*")],
        });
        const found = await searcher(markets)("");
        expect(found.items.map((item) => `${item.market.key}:${item.id}`)).toEqual(["official:example.notes"]);
    });

    it("官方市场停用后它最后一份缓存里的封禁照样生效，且停用的市场不被搜", async () => {
        const markets = await setup({official: [entry("example.notes")], alpha: [entry("example.notes"), entry("example.other")], officialBans: [blocked("example.notes", "*")]});
        expect(await markets.setOfficialEnabled(false)).toEqual({ok: true});
        expect((await searcher(markets)("")).items.map((item) => `${item.market.key}:${item.id}`)).toEqual(["alpha:example.other"]);
    });
});

describe("已装与待生效", () => {
    it("已登记的插件带已装版本与待生效的变化；装的是别处的同名插件时 fromThisMarket 为假", async () => {
        const markets = await setup({official: [entry("example.notes", {}, ["1.0.0", "1.1.0"])], alpha: [entry("example.notes"), entry("example.other")]});
        const installed: InstalledPlugin[] = [{id: "example.notes", version: "1.0.0", origin: {kind: "market", market: OFFICIAL_URL(), sha256: "a".repeat(64)}, pending: [{kind: "upgrade", version: "1.1.0"}]}];
        const found = await searcher(markets, installed)("");
        const byKey = Object.fromEntries(found.items.map((item) => [`${item.market.key}:${item.id}`, item.installed]));
        expect(byKey).toEqual({
            "official:example.notes": {version: "1.0.0", pending: [{kind: "upgrade", version: "1.1.0"}], fromThisMarket: true},
            "alpha:example.notes": {version: "1.0.0", pending: [{kind: "upgrade", version: "1.1.0"}], fromThisMarket: false},
            "alpha:example.other": null,
        });
    });

    it("待生效的安装也交回（界面写“重启后安装”）", async () => {
        const markets = await setup({official: [entry("example.notes")]});
        const found = await searcher(markets, [{id: "example.notes", version: "1.0.0", origin: null, pending: [{kind: "install"}]}])("notes");
        expect(found.items[0]!.installed).toEqual({version: "1.0.0", pending: [{kind: "install"}], fromThisMarket: false});
    });
});

describe("范围与失败", () => {
    it("market 只搜这一个市场；不存在的 key 是 market-missing", async () => {
        const markets = await setup({official: [entry("example.a")], alpha: [entry("example.b")]});
        const search = createMarketSearch({markets, profile: ACME_PROFILE, installed: () => Promise.resolve([])});
        const only = await search.search({query: "", limit: 10, market: "alpha"});
        expect(only).toMatchObject({ok: true, total: 1, items: [{id: "example.b"}]});
        expect(await search.search({query: "", limit: 10, market: "nope"})).toMatchObject({ok: false, code: "market-missing"});
    });

    it("官方站未开放时不搜它（也不发请求）；指定它得到空结果而不是失败", async () => {
        world.market.put("/alpha.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {plugins: [entry("example.b")]})});
        const markets = world.build({mirrors: world.mirrorOf("alpha.example"), relaxRemote: true});
        expect(await markets.add(ALPHA)).toMatchObject({ok: true});
        const search = createMarketSearch({markets, profile: ACME_PROFILE, installed: () => Promise.resolve([])});
        expect(await search.search({query: "", limit: 10})).toMatchObject({ok: true, total: 1});
        expect(await search.search({query: "", limit: 10, market: "official"})).toMatchObject({ok: true, total: 0, items: []});
    });

    it("只读缓存、不联网", async () => {
        const markets = await setup({official: [entry("example.a")], alpha: [entry("example.b")]});
        const before = world.market.requests.length;
        await searcher(markets)("a");
        await searcher(markets)("");
        expect(world.market.requests.length).toBe(before);
    });

    it("读不了市场源文件是 markets-file-failed，不当作没有市场", async () => {
        const markets = await setup({official: [entry("example.a")], alpha: [entry("example.b")]});
        await writeFile(join(world.root, "markets.json"), "不是 JSON");
        const search = createMarketSearch({markets, profile: ACME_PROFILE, installed: () => Promise.resolve([])});
        expect(await search.search({query: "", limit: 10})).toMatchObject({ok: false, code: "markets-file-failed"});
    });
});
