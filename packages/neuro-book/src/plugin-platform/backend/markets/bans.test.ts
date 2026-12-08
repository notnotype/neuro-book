/**
 * 封禁的判断与待通知的封禁（docs/specs/runtime/plugin-marketplace.md 输出 9、10、12，验收 6）：作用范围、版本范围的匹配、
 * 哪些市场算数、通知文件的同步。市场缓存经真实的刷新写出，被观察的是 `banFor` 与文件读回来的结果。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {ACME_PROFILE} from "../../testing/profile";
import {marketIndexDocument} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import type {Origin} from "../../shared/origin";
import {versionInBanRange} from "../../shared/versions";
import {banFor, bannedVersion, marketUrlOf, readMarketBans} from "./bans";
import type {MarketBans} from "./bans";
import {BAN_NOTICES_FILE, ackNotice, pendingNotices, syncNotices} from "./notices";

let world: MarketsWorld;
beforeEach(async () => {
    world = await marketsWorld();
});
afterEach(async () => {
    await world.cleanup();
});

const ENV = ACME_PROFILE.officialMarket.urlEnv;
const blocked = (id: string, versions: string, reason: string) => ({id, versions, reason, at: "2026-12-08"});

/** 官方市场（经环境变量接入）与几个第三方市场；各自写进封禁列表并刷新。 */
async function setup(bans: {official?: unknown[]; alpha?: unknown[]; beta?: unknown[]}) {
    world.market.put("/official.json", {body: marketIndexDocument(ACME_PROFILE, "official", {blocked: bans.official ?? [], plugins: []})});
    world.market.put("/alpha.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {blocked: bans.alpha ?? [], plugins: []})});
    world.market.put("/beta.json", {body: marketIndexDocument(ACME_PROFILE, "beta", {blocked: bans.beta ?? [], plugins: []})});
    const markets = world.build({env: {[ENV]: `${world.market.origin}/official.json`}, mirrors: world.mirrorOf("alpha.example", "beta.example"), relaxRemote: true});
    await markets.refresh("official");
    await markets.add("https://alpha.example/alpha.json");
    await markets.add("https://beta.example/beta.json");
    return markets;
}

const market = (url: string): Origin => ({kind: "market", market: url, sha256: "a".repeat(64)});
const ALPHA = "https://alpha.example/alpha.json";
const BETA = "https://beta.example/beta.json";

describe("版本范围", () => {
    it("通配符命中全部版本，包括预发布；其它范围按 semver，预发布版本也按范围判断", () => {
        expect(versionInBanRange("1.2.3", "*")).toBe(true);
        expect(versionInBanRange("2.0.0-rc.1", "*")).toBe(true);
        expect(versionInBanRange("2.0.0-beta.1", "<2.0.0")).toBe(true);
        expect(versionInBanRange("2.0.0", "<2.0.0")).toBe(false);
        expect(versionInBanRange("1.5.0", ">=1.0.0 <2.0.0")).toBe(true);
    });
});

describe("作用范围", () => {
    it("官方市场的封禁对所有同 id 的插件生效，不论来源", async () => {
        const markets = await setup({official: [blocked("example.notes", "<2.0.0", "有漏洞")]});
        const bans = await markets.bans();
        expect(banFor("example.notes", "1.0.0", null, bans)).toMatchObject([{market: "official", official: true, reason: "有漏洞"}]);
        expect(banFor("example.notes", "1.0.0", ALPHA, bans)).toHaveLength(1);
        expect(banFor("example.notes", "2.0.0", null, bans)).toEqual([]);
        expect(banFor("example.other", "1.0.0", null, bans)).toEqual([]);
    });

    it("第三方市场的封禁只对来源是它的插件生效", async () => {
        const markets = await setup({alpha: [blocked("example.notes", "*", "下架")]});
        const bans = await markets.bans();
        expect(banFor("example.notes", "1.0.0", ALPHA, bans)).toMatchObject([{market: "alpha", official: false}]);
        expect(banFor("example.notes", "1.0.0", BETA, bans)).toEqual([]);
        expect(banFor("example.notes", "1.0.0", null, bans)).toEqual([]);
    });

    it("几个市场同时封禁时全部列出", async () => {
        const markets = await setup({official: [blocked("example.notes", "*", "官方原因")], alpha: [blocked("example.notes", "1.0.0", "第三方原因")]});
        const hits = banFor("example.notes", "1.0.0", ALPHA, await markets.bans());
        expect(hits.map((hit) => [hit.market, hit.reason])).toEqual([["official", "官方原因"], ["alpha", "第三方原因"]]);
    });

    it("选版本时排除被封禁的版本", async () => {
        const markets = await setup({alpha: [blocked("example.notes", "<2.0.0", "旧版有漏洞")]});
        const exclude = bannedVersion("example.notes", ALPHA, await markets.bans());
        expect([exclude({version: "1.9.0"}), exclude({version: "2.0.0"})]).toEqual([true, false]);
    });

    it("来源是市场时取它的索引地址，其它来源没有", () => {
        expect(marketUrlOf(market(ALPHA))).toBe(ALPHA);
        expect(marketUrlOf({kind: "local", path: null, file: false})).toBeNull();
    });
});

describe("哪些市场的封禁算数", () => {
    it("官方市场停用后它最后一份缓存的封禁照样算数", async () => {
        const markets = await setup({official: [blocked("example.notes", "*", "官方原因")]});
        await markets.setOfficialEnabled(false);
        expect(banFor("example.notes", "1.0.0", null, await markets.bans())).toHaveLength(1);
    });

    it("第三方市场移除后它的封禁不再读，即使封禁文件没删干净", async () => {
        const markets = await setup({alpha: [blocked("example.notes", "*", "下架")]});
        const before = await readFile(join(world.root, "markets", "alpha.bans.json"), "utf8");
        expect(await markets.remove("alpha")).toMatchObject({ok: true});
        await mkdir(join(world.root, "markets"), {recursive: true});
        await writeFile(join(world.root, "markets", "alpha.bans.json"), before);
        expect(banFor("example.notes", "1.0.0", ALPHA, await markets.bans())).toEqual([]);
    });

    it("封禁文件读不懂：当作没有封禁并记一条诊断，别的市场照常", async () => {
        await setup({official: [blocked("example.notes", "*", "官方原因")], alpha: [blocked("example.notes", "*", "下架")]});
        await writeFile(join(world.root, "markets", "alpha.bans.json"), "{坏的");
        const reported: string[] = [];
        const bans = await readMarketBans(world.root, ACME_PROFILE, (event) => void reported.push(event));
        expect(bans.map((each) => each.key)).toEqual(["official", "beta"]);
        expect(reported).toEqual(["markets.bans-invalid"]);
        expect(banFor("example.notes", "1.0.0", ALPHA, bans)).toHaveLength(1);
    });

    it("封禁文件取自的地址与市场源里的不同：不算数", async () => {
        await setup({alpha: [blocked("example.notes", "*", "下架")]});
        await writeFile(join(world.root, "markets", "alpha.bans.json"), JSON.stringify({url: "https://elsewhere.example/x.json", blocked: [blocked("example.notes", "*", "别处的")]}));
        const reported: string[] = [];
        const bans = await readMarketBans(world.root, ACME_PROFILE, (event) => void reported.push(event));
        expect(bans.map((each) => each.key)).toEqual(["official", "beta"]);
        expect(reported).toEqual(["markets.bans-invalid"]);
    });

    it("没有任何市场缓存时没有封禁", async () => {
        expect(await readMarketBans(world.root, ACME_PROFILE)).toEqual([]);
    });
});

describe("待通知的封禁", () => {
    const BANS: ReadonlyArray<MarketBans> = [{key: "alpha", url: ALPHA, official: false, blocked: [blocked("example.notes", "*", "下架")]}];
    const target = (version = "1.0.0", state: "enabled" | "disabled" | "uninstalling" = "enabled") => ({id: "example.notes", version, origin: market(ALPHA), state});

    it("新命中的已启用插件记为待通知，同一条不重复记", async () => {
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        expect(await pendingNotices(world.root)).toEqual([{id: "example.notes", version: "1.0.0", market: "alpha", reason: "下架", at: "2026-12-08", ackedAt: null}]);
    });

    it("已禁用、正在卸载的插件不通知；只删不加时（窗口取通知）不记新的", async () => {
        await syncNotices(world.root, {targets: [target("1.0.0", "disabled"), target("1.0.0", "uninstalling")], bans: BANS, add: true});
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: false});
        expect(await pendingNotices(world.root)).toEqual([]);
    });

    it("确认之后不再待通知，之后同步也不会重新记；封禁撤销或版本换了，这一条删掉，再封禁是新的一条", async () => {
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        expect(await ackNotice(world.root, {id: "example.notes", version: "1.0.0", market: "alpha"}, 123)).toEqual({ok: true});
        expect(await pendingNotices(world.root)).toEqual([]);
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        expect(await pendingNotices(world.root)).toEqual([]);
        // 换了一个没被封禁的版本：条目清掉；换回来再被封禁，重新通知。
        await syncNotices(world.root, {targets: [target("1.0.0")], bans: [{...BANS[0]!, blocked: []}], add: true});
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        expect(await pendingNotices(world.root)).toHaveLength(1);
    });

    it("通知文件读不懂：当作没有并记诊断，下一次同步重新写", async () => {
        await mkdir(world.root, {recursive: true});
        await writeFile(join(world.root, BAN_NOTICES_FILE), "不是 JSON");
        const reported: string[] = [];
        expect(await pendingNotices(world.root, (event) => void reported.push(event))).toEqual([]);
        expect(reported).toEqual(["markets.notices-invalid"]);
        await syncNotices(world.root, {targets: [target()], bans: BANS, add: true});
        expect(await pendingNotices(world.root)).toHaveLength(1);
    });
});
