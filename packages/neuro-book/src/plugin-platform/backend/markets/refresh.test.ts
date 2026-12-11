/**
 * 刷新（plugin-marketplace 输出 1、4、5，验收 2、3、7）：ETag 与 304、顶层坏了沿用缓存、官方市场上线前不发请求、经环境变量接入、
 * 镜像替换索引地址、单飞、停用与上限。假市场是本机的 `Bun.serve`，缓存读回来的内容与状态是被观察的结果。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {MARKET_INDEX_MAX_BYTES} from "@notnotype/nb-plugin-format/marketplace";
import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";

import {ACME_PROFILE} from "../../testing/profile";
import {marketIndexDocument, marketVersionItem} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import type {PlatformProfile} from "../../shared/profile";
import {readBans, readCache} from "./cache";

let world: MarketsWorld;
beforeEach(async () => {
    world = await marketsWorld();
});
afterEach(async () => {
    await world.cleanup();
});

/** 档案里就上线的官方市场：给档案地址上的那份索引签名，公钥进档案的表。 */
function live(): PlatformProfile {
    const key = generateSigningKey();
    world.market.sign("/acme-marketplace.json", {format: ACME_PROFILE.marketSignature, privateKeyPem: key.privateKeyPem, now: () => world.clock.now});
    return {...ACME_PROFILE, officialMarket: {...ACME_PROFILE.officialMarket, live: true, keys: [{generation: 1, publicKey: key.publicKey.text}]}};
}

async function stateOf(markets: ReturnType<MarketsWorld["build"]>, key: string) {
    const listed = await markets.list();
    if (!listed.ok) throw new Error(listed.detail);
    return listed.markets.find((each) => each.key === key)!;
}

describe("第三方市场的刷新", () => {
    async function added() {
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha"), etag: '"v1"'});
        const markets = world.build({mirrors: world.mirrorOf("m.example")});
        expect(await markets.add("https://m.example/index.json")).toMatchObject({ok: true});
        return markets;
    }

    it("带上次的 ETag：304 只更新时刻，内容不变、状态仍是最新", async () => {
        const markets = await added();
        world.clock.now += 60_000;
        const outcome = await markets.refresh("alpha");
        expect(outcome).toEqual([{ok: true, key: "alpha", kind: "not-modified", pluginCount: 1, problems: [], fetchedAt: world.clock.now}]);
        expect(world.market.requests.at(-1)).toEqual({path: "/index.json", ifNoneMatch: '"v1"'});
        expect(await stateOf(markets, "alpha")).toMatchObject({state: "fresh", fetchedAt: world.clock.now, pluginCount: 1});
    });

    it("缓存文件不是合法 JSON：当作没有缓存并记一条 markets.cache-invalid，不抛错；重新刷新后恢复", async () => {
        const markets = await added();
        const reported: string[] = [];
        const watched = world.build({mirrors: world.mirrorOf("m.example"), report: (event) => void reported.push(event)});
        await writeFile(join(world.root, "markets", "alpha.json"), "{这不是 JSON");
        expect(await stateOf(watched, "alpha")).toMatchObject({state: "failed", pluginCount: null});
        expect(reported).toContain("markets.cache-invalid");
        expect(new Set(reported)).toEqual(new Set(["markets.cache-invalid"]));
        expect(await markets.refresh("alpha")).toMatchObject([{ok: true, key: "alpha"}]);
        reported.length = 0;
        expect(await stateOf(watched, "alpha")).toMatchObject({state: "fresh", pluginCount: 1});
        expect(reported).toEqual([]);
    });

    it("索引变了就换上新内容与新 ETag，封禁文件跟着更新", async () => {
        const markets = await added();
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {blocked: [{id: "example.notes", versions: "<2.0.0", reason: "有漏洞", at: "2026-12-08"}], plugins: []}), etag: '"v2"'});
        world.clock.now += 1000;
        expect(await markets.refresh("alpha")).toMatchObject([{ok: true, kind: "updated", pluginCount: 0}]);
        expect((await readCache(world.root, "alpha", {profile: ACME_PROFILE}))?.etag).toBe('"v2"');
        expect(await readBans(world.root, "alpha")).toMatchObject({blocked: [{id: "example.notes", versions: "<2.0.0", reason: "有漏洞"}]});
        // 下一次带的是新的 ETag。
        await markets.refresh("alpha");
        expect(world.market.requests.at(-1)?.ifNoneMatch).toBe('"v2"');
    });

    it("顶层坏了：这次刷新失败、沿用旧缓存，状态是旧副本；之后好了恢复最新", async () => {
        const markets = await added();
        const goodAt = world.clock.now;
        world.market.put("/index.json", {body: {schema: "other/v1", plugins: []}, etag: '"v2"'});
        world.clock.now += 5000;
        expect(await markets.refresh("alpha")).toMatchObject([{ok: false, key: "alpha", code: "index-invalid"}]);
        const stale = await stateOf(markets, "alpha");
        expect(stale).toMatchObject({state: "stale", fetchedAt: goodAt, pluginCount: 1, error: {code: "index-invalid"}});
        // 缓存里的内容还是旧的，下一次仍带旧的 ETag。
        expect((await readCache(world.root, "alpha", {profile: ACME_PROFILE}))?.index.plugins).toHaveLength(1);
        // 另一个实例（像命令行）看到同一个状态：失败记在缓存里。
        expect(await stateOf(world.build(), "alpha")).toMatchObject({state: "stale"});

        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha"), etag: '"v3"'});
        world.clock.now += 5000;
        expect(await markets.refresh("alpha")).toMatchObject([{ok: true, kind: "updated"}]);
        expect(await stateOf(markets, "alpha")).toMatchObject({state: "fresh", error: null});
    });

    it("单个坏条目只丢它自己：刷新成功，问题清单记下被跳过的项", async () => {
        const markets = await added();
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {plugins: [{id: "example.ok", versions: [marketVersionItem(ACME_PROFILE, "example.ok", "1.0.0")]}, {id: "example.bad", versions: [{id: "example.bad"}]}]})});
        const [outcome] = await markets.refresh("alpha");
        expect(outcome).toMatchObject({ok: true, kind: "updated", pluginCount: 1});
        expect(outcome!.ok && outcome!.kind === "updated" && outcome!.problems).toHaveLength(2);
        expect(await stateOf(markets, "alpha")).toMatchObject({state: "fresh", pluginCount: 1, problems: 2});
    });

    it("网络失败与 5xx 是 market-unreachable；不认识的格式版本写“需要更新”；超过上限是 index-invalid", async () => {
        const markets = await added();
        world.market.put("/index.json", {body: "", status: 500});
        expect(await markets.refresh("alpha")).toMatchObject([{ok: false, code: "market-unreachable"}]);
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {schema: "acme.marketplace/v2"})});
        const [future] = await markets.refresh("alpha");
        expect(future).toMatchObject({ok: false, code: "index-invalid"});
        expect(!future!.ok && future!.detail).toContain("需要更新 Acme");
        world.market.put("/index.json", {body: " ".repeat(MARKET_INDEX_MAX_BYTES + 1)});
        const [large] = await markets.refresh("alpha");
        expect(large).toMatchObject({ok: false, code: "index-invalid"});
        expect(!large!.ok && large!.detail).toContain("上限");
    });

    it("没有这个 key 是 market-missing；刷新全部时每个启用的市场各取一次", async () => {
        const markets = await added();
        expect(await markets.refresh("nope")).toMatchObject([{ok: false, code: "market-missing"}]);
        world.market.put("/two.json", {body: marketIndexDocument(ACME_PROFILE, "beta")});
        await markets.add("https://m.example/two.json");
        world.market.requests.length = 0;
        const outcomes = await markets.refresh();
        expect(outcomes.map((each) => each.key).sort()).toEqual(["alpha", "beta"]);
        expect(world.market.requests.map((request) => request.path).sort()).toEqual(["/index.json", "/two.json"]);
    });

    it("刷新单飞：进行中再请求得到同一次的结果，只发一次请求", async () => {
        const markets = await added();
        const release = Promise.withResolvers<void>();
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha"), etag: '"v9"', gate: release.promise});
        world.market.requests.length = 0;
        const first = markets.refresh("alpha");
        const second = markets.refresh("alpha");
        release.resolve();
        const [a, b] = await Promise.all([first, second]);
        expect(a).toEqual(b);
        expect(world.market.requests).toHaveLength(1);
    });

    it("服务端停止时中止进行中的刷新：失败是 market-unreachable，缓存不动", async () => {
        const stop = new AbortController();
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha")});
        const markets = world.build({mirrors: world.mirrorOf("m.example"), signal: stop.signal});
        await markets.add("https://m.example/index.json");
        const release = Promise.withResolvers<void>();
        world.market.put("/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {plugins: []}), gate: release.promise});
        const running = markets.refresh("alpha");
        stop.abort();
        expect(await running).toMatchObject([{ok: false, code: "market-unreachable"}]);
        release.resolve();
        expect((await readCache(world.root, "alpha", {profile: ACME_PROFILE}))?.index.plugins).toHaveLength(1);
    });
});

describe("官方市场", () => {
    it("上线前（档案里 live 为 false）不发任何请求：刷新是 unavailable，状态是尚未开放，刷新全部时跳过它", async () => {
        const markets = world.build({mirrors: world.mirrorOf("market.acme.example")});
        world.market.put("/acme-marketplace.json", {body: marketIndexDocument(ACME_PROFILE, "official")});
        expect(await markets.refresh("official")).toEqual([{ok: true, key: "official", kind: "unavailable"}]);
        expect(await markets.refresh()).toEqual([]);
        expect(await stateOf(markets, "official")).toMatchObject({state: "unavailable", error: null});
        expect(world.market.requests).toEqual([]);
    });

    it("经环境变量接入后视为已上线：照常刷新，地址换成环境变量的，缓存与状态照常", async () => {
        world.market.put("/official.json", {body: marketIndexDocument(ACME_PROFILE, "official", {displayName: "官方"}), etag: '"o1"'});
        // 假官方市场在回环地址上走 http：索引里的下载地址要另外放宽（测试环境变量的作用，同 t03 的假 GitHub）。
        const markets = world.build({env: world.officialEnv("/official.json"), relaxRemote: true});
        expect(await markets.refresh("official")).toMatchObject([{ok: true, key: "official", kind: "updated", pluginCount: 1}]);
        expect(await stateOf(markets, "official")).toMatchObject({state: "fresh", url: `${world.market.origin}/official.json`, displayName: "官方", official: true});
        expect(await markets.refresh()).toMatchObject([{key: "official", kind: "not-modified"}]);
        // 索引没变：只取了签名文件。
        expect(world.market.requests.at(-1)?.path).toBe("/official.json.sig");
    });

    it("上线后的失败照常报，不当作没开放", async () => {
        const markets = world.build({profile: live(), mirrors: world.mirrorOf("market.acme.example")});
        world.market.put("/acme-marketplace.json.sig", {body: "", status: 503});
        expect(await markets.refresh("official")).toMatchObject([{ok: false, code: "market-unreachable"}]);
        expect(await stateOf(markets, "official")).toMatchObject({state: "failed", error: {code: "market-unreachable"}});
        world.market.documents.delete("/acme-marketplace.json.sig");
        world.market.put("/acme-marketplace.json", {body: marketIndexDocument(ACME_PROFILE, "official")});
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        expect(await stateOf(markets, "official")).toMatchObject({state: "fresh"});
    });

    it("停用后不刷新；缓存留着，启用后又刷新", async () => {
        world.market.put("/acme-marketplace.json", {body: marketIndexDocument(ACME_PROFILE, "official")});
        const markets = world.build({profile: live(), mirrors: world.mirrorOf("market.acme.example")});
        await markets.refresh("official");
        await markets.setOfficialEnabled(false);
        world.market.requests.length = 0;
        expect(await markets.refresh("official")).toEqual([{ok: true, key: "official", kind: "disabled"}]);
        expect(await markets.refresh()).toEqual([]);
        expect(world.market.requests).toEqual([]);
        expect(await stateOf(markets, "official")).toMatchObject({enabled: false, pluginCount: 1});
        await markets.setOfficialEnabled(true);
        expect(await markets.refresh()).toMatchObject([{ok: true, key: "official"}]);
    });

    it("官方地址换了（环境变量改了）：旧地址的缓存不再算它的，也不带旧 ETag", async () => {
        world.market.put("/old.json", {body: marketIndexDocument(ACME_PROFILE, "official"), etag: '"old"'});
        world.market.put("/new.json", {body: marketIndexDocument(ACME_PROFILE, "official", {plugins: []}), etag: '"new"'});
        await world.build({env: world.officialEnv("/old.json"), relaxRemote: true}).refresh("official");
        const moved = world.build({env: world.officialEnv("/new.json"), relaxRemote: true});
        expect(await stateOf(moved, "official")).toMatchObject({state: "failed", pluginCount: null});
        await moved.refresh("official");
        expect(world.market.requests.at(-1)).toEqual({path: "/new.json", ifNoneMatch: null});
    });
});

describe("镜像", () => {
    it("索引地址经镜像表替换，请求落在镜像上；缓存里记的仍是逻辑地址，索引里的相对地址按逻辑地址解析", async () => {
        world.market.put("/mirrored/index.json", {body: marketIndexDocument(ACME_PROFILE, "alpha")});
        const markets = world.build({mirrors: [{from: "https://market.example/", to: `${world.market.origin}/mirrored/`}]});
        expect(await markets.add("https://market.example/index.json")).toMatchObject({ok: true, market: {url: "https://market.example/index.json"}});
        expect(world.market.requests.map((request) => request.path)).toEqual(["/mirrored/index.json"]);
        const cache = await readCache(world.root, "alpha", {profile: ACME_PROFILE});
        expect(cache?.url).toBe("https://market.example/index.json");
        expect(cache?.index.plugins[0]!.versions[0]!.url).toBe("https://market.example/packages/example.notes-1.0.0.zip");
    });
});
