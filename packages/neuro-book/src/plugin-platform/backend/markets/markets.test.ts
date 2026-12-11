/**
 * 市场源的增删与 key（plugin-marketplace 输出 2、3、4，验收 1）：本机的假市场经镜像表接入，市场源文件与缓存落在真实的临时目录。
 * “先给警告、没有 --yes 以 2 退出”是命令行的事，在 `src/cli/cli.test.ts`。
 */

import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {ACME_PROFILE} from "../../testing/profile";
import {marketIndexDocument} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import {marketAddress} from "./markets";

let world: MarketsWorld;
beforeEach(async () => {
    world = await marketsWorld();
});
afterEach(async () => {
    await world.cleanup();
});

/** 在假市场上放一份索引，返回指到它的 https 地址（经镜像表落到假市场）。 */
function publish(host: string, name: string, overrides: Record<string, unknown> = {}): string {
    world.market.put(`/${host}.json`, {body: marketIndexDocument(ACME_PROFILE, name, overrides)});
    return `https://${host}.example/${host}.json`;
}

const mirrors = () => world.mirrorOf("m1.example", "m2.example", "m3.example", "m4.example", "raw.githubusercontent.com");

async function sourcesFile(): Promise<{official: {enabled: boolean}; markets: Array<{key: string; url: string}>} | null> {
    try {
        return JSON.parse(await readFile(join(world.root, "markets.json"), "utf8"));
    } catch {
        return null;
    }
}

const files = async (): Promise<string[]> => (await readdir(join(world.root, "markets")).catch(() => [])).sort();

describe("添加", () => {
    it("先取到并校验、成功才写：市场源文件与缓存都有，状态是最新", async () => {
        world.market.put("/m1.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {displayName: "阿尔法"})});
        const markets = world.build({mirrors: mirrors()});
        const added = await markets.add("https://m1.example/m1.json");
        expect(added).toMatchObject({ok: true, market: {key: "alpha", url: "https://m1.example/m1.json", official: false, state: "fresh", displayName: "阿尔法", pluginCount: 1, fetchedAt: world.clock.now}});
        expect((await sourcesFile())?.markets).toMatchObject([{key: "alpha", url: "https://m1.example/m1.json"}]);
        expect(await files()).toEqual(["alpha.bans.json", "alpha.json"]);
        const listed = await markets.list();
        expect(listed.ok && listed.markets.map((each) => each.key)).toEqual(["official", "alpha"]);
    });

    it("GitHub 简写 o/r 展开成 raw 地址，镜像表照样生效", async () => {
        world.market.put("/o/r/HEAD/acme-marketplace.json", {body: marketIndexDocument(ACME_PROFILE, "from-github")});
        const added = await world.build({mirrors: mirrors()}).add("o/r");
        expect(added).toMatchObject({ok: true, market: {key: "from-github", url: "https://raw.githubusercontent.com/o/r/HEAD/acme-marketplace.json"}});
        expect(world.market.requests.map((request) => request.path)).toEqual(["/o/r/HEAD/acme-marketplace.json"]);
        // 简写里写的 `..` 不会走出仓库路径。
        expect(marketAddress(ACME_PROFILE, "../x")).toMatchObject({ok: false});
    });

    it("重名改 key（-2、-3）；Windows 保留名与 official 加 -m", async () => {
        const urls = [publish("m1", "same"), publish("m2", "same"), publish("m3", "same"), publish("m4", "con")];
        const markets = world.build({mirrors: mirrors()});
        const keys: string[] = [];
        for (const url of urls) {
            const added = await markets.add(url);
            keys.push(added.ok ? added.market.key : added.code);
        }
        expect(keys).toEqual(["same", "same-2", "same-3", "con-m"]);

        const other = await marketsWorld();
        try {
            other.market.put("/a.json", {body: marketIndexDocument(ACME_PROFILE, "official")});
            other.market.put("/b.json", {body: marketIndexDocument(ACME_PROFILE, "LPT1")});
            const second = other.build({mirrors: other.mirrorOf("a.example", "b.example")});
            const official = await second.add("https://a.example/a.json");
            const lpt = await second.add("https://b.example/b.json");
            expect([official, lpt].map((each) => (each.ok ? each.market.key : each.code))).toEqual(["official-m", "lpt1-m"]);
        } finally {
            await other.cleanup();
        }
    });

    it("同一个地址再添加是 market-exists，不写、不联网", async () => {
        const url = publish("m1", "alpha");
        const markets = world.build({mirrors: mirrors()});
        await markets.add(url);
        const before = world.market.requests.length;
        expect(await markets.add(url)).toMatchObject({ok: false, code: "market-exists"});
        expect(world.market.requests).toHaveLength(before);
        expect((await sourcesFile())?.markets).toHaveLength(1);
    });

    it("取不到（404、连不上）是 market-unreachable，索引不合格是 index-invalid，都什么也不写", async () => {
        const markets = world.build({mirrors: mirrors()});
        expect(await markets.add("https://m1.example/missing.json")).toMatchObject({ok: false, code: "market-unreachable"});
        world.market.put("/broken.json", {body: "{not json"});
        expect(await markets.add("https://m1.example/broken.json")).toMatchObject({ok: false, code: "index-invalid"});
        world.market.put("/wrong.json", {body: {schema: "other/v1", plugins: []}});
        expect(await markets.add("https://m1.example/wrong.json")).toMatchObject({ok: false, code: "index-invalid"});
        world.market.put("/error.json", {body: "", status: 503});
        expect(await markets.add("https://m1.example/error.json")).toMatchObject({ok: false, code: "market-unreachable"});
        // 地址本身连不上：没有镜像，https 的假域名在沙箱里解析不了。
        expect(await world.build().add("https://unreachable.invalid/index.json")).toMatchObject({ok: false, code: "market-unreachable"});
        expect(await sourcesFile()).toBeNull();
        expect(await files()).toEqual([]);
    });

    it("不是 https 地址也不是 o/r 的写法：source-invalid，不联网", async () => {
        const markets = world.build({mirrors: mirrors()});
        for (const text of ["ftp://m1.example/a.json", "http://example.com/a.json", "https://user:pw@m1.example/a.json", "not an address", "a/b/c"]) {
            expect(await markets.add(text)).toMatchObject({ok: false, code: "source-invalid"});
        }
        expect(world.market.requests).toEqual([]);
    });

    it("服务端与命令行同时添加：两个实例读写同一份文件，key 不撞；同一地址只成功一次", async () => {
        const first = world.build({mirrors: mirrors()});
        const second = world.build({mirrors: mirrors()});
        const urls = [publish("m1", "same"), publish("m2", "same")];
        const added = await Promise.all([first.add(urls[0]!), second.add(urls[1]!)]);
        expect(added.every((each) => each.ok)).toBe(true);
        const keys = (await sourcesFile())!.markets.map((each) => each.key).sort();
        expect(keys).toEqual(["same", "same-2"]);

        const duplicate = publish("m3", "dup");
        const raced = await Promise.all([first.add(duplicate), second.add(duplicate)]);
        expect(raced.filter((each) => each.ok)).toHaveLength(1);
        expect(raced.find((each) => !each.ok)).toMatchObject({code: "market-exists"});
        expect((await sourcesFile())!.markets).toHaveLength(3);
    });

    it("市场源文件读不懂时不覆盖它：添加失败，文件原样", async () => {
        await mkdir(world.root, {recursive: true});
        await writeFile(join(world.root, "markets.json"), "{broken");
        const added = await world.build({mirrors: mirrors()}).add(publish("m1", "alpha"));
        expect(added).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await readFile(join(world.root, "markets.json"), "utf8")).toBe("{broken");
    });
});

describe("移除与官方市场", () => {
    it("移除删记录与两份缓存；没有这个 key 是 market-missing；官方市场不能删", async () => {
        const markets = world.build({mirrors: mirrors()});
        await markets.add(publish("m1", "alpha"));
        await markets.add(publish("m2", "beta"));
        expect(await files()).toEqual(["alpha.bans.json", "alpha.json", "beta.bans.json", "beta.json"]);
        expect(await markets.remove("alpha")).toEqual({ok: true});
        expect(await files()).toEqual(["beta.bans.json", "beta.json"]);
        expect((await sourcesFile())!.markets.map((each) => each.key)).toEqual(["beta"]);
        expect(await markets.remove("alpha")).toMatchObject({ok: false, code: "market-missing"});
        expect(await markets.remove("official")).toMatchObject({ok: false, code: "market-official"});
    });

    it("官方市场可以停用与启用，设置落在市场源文件里，别的实例也看得到", async () => {
        const markets = world.build();
        expect(await markets.setOfficialEnabled(false)).toEqual({ok: true});
        expect((await sourcesFile())?.official).toEqual({enabled: false});
        const listed = await world.build().list();
        expect(listed.ok && listed.markets[0]).toMatchObject({key: "official", official: true, enabled: false});
        expect(await markets.setOfficialEnabled(true)).toEqual({ok: true});
        expect((await sourcesFile())?.official).toEqual({enabled: true});
    });

    it("没有任何市场时列表只有官方市场，状态是尚未开放；列表不建文件", async () => {
        const listed = await world.build().list();
        expect(listed).toMatchObject({ok: true, markets: [{key: "official", state: "unavailable", url: ACME_PROFILE.officialMarket.url, fetchedAt: null, pluginCount: null}]});
        expect(await sourcesFile()).toBeNull();
    });
});

describe("市场源文件的版本（场景 13）", () => {
    const v1 = (markets: unknown[]): string => JSON.stringify({schema: ACME_PROFILE.marketSourcesLegacySchema, official: {enabled: true}, markets});
    const old = {key: "m1", url: "https://m1.example/m1.json", addedAt: "2026-12-01T00:00:00Z"};
    const stored = async (): Promise<{schema: string; markets: unknown[]}> => JSON.parse(await readFile(join(world.root, "markets.json"), "utf8"));

    it("上一版的文件照常读，第一次写入时升到现在的版本", async () => {
        await mkdir(world.root, {recursive: true});
        await writeFile(join(world.root, "markets.json"), v1([old]));
        const markets = world.build();
        const listed = await markets.list();
        expect(listed.ok && listed.markets.map((market) => market.key)).toEqual(["official", "m1"]);
        expect((await stored()).schema).toBe(ACME_PROFILE.marketSourcesLegacySchema);
        await markets.setOfficialEnabled(false);
        expect(await stored()).toMatchObject({schema: ACME_PROFILE.marketSourcesSchema, markets: [old]});
    });

    it("不认识的版本按读不懂处理：列出与改动都报 markets-file-failed，文件原样留着", async () => {
        await mkdir(world.root, {recursive: true});
        const text = JSON.stringify({schema: ACME_PROFILE.marketSourcesSchema.replace(/\/v\d+$/, "/v99"), official: {enabled: true}, markets: [old]});
        await writeFile(join(world.root, "markets.json"), text);
        const markets = world.build({mirrors: mirrors()});
        expect(await markets.list()).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await markets.setOfficialEnabled(false)).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await readFile(join(world.root, "markets.json"), "utf8")).toBe(text);
        expect(world.market.requests).toEqual([]);
    });

    it("存下的公钥读不懂时整份按读不懂处理，不当作没填、也不覆盖", async () => {
        await mkdir(world.root, {recursive: true});
        const text = JSON.stringify({schema: ACME_PROFILE.marketSourcesSchema, official: {enabled: true}, markets: [{...old, publicKey: "ed25519:改坏了"}]});
        await writeFile(join(world.root, "markets.json"), text);
        const markets = world.build({mirrors: mirrors()});
        expect(await markets.list()).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await markets.refresh("m1")).toMatchObject([{ok: false, code: "markets-file-failed"}]);
        expect(await markets.setOfficialEnabled(false)).toMatchObject({ok: false, code: "markets-file-failed"});
        expect(await readFile(join(world.root, "markets.json"), "utf8")).toBe(text);
        expect(world.market.requests).toEqual([]);
    });
});
