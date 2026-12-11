/**
 * 带签名的市场（plugin-marketplace 输出 18 到 22，场景 11 到 13）：验签、时效、换钥、第三方公钥，以及几个进程同时写缓存。
 * 假市场是本机的 `Bun.serve`，签名用真实的 Ed25519 钥；观察的是刷新结果、市场状态、缓存与封禁文件。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {marketIndexDocument} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import {ACME_PROFILE} from "../../testing/profile";
import type {PlatformProfile} from "../../shared/profile";
import {readBans, readCache} from "./cache";
import type {Markets} from "./markets";

const DAY = 24 * 60 * 60 * 1000;
const PATH = "/official.json";
const SIG = `${PATH}.sig`;

let world: MarketsWorld;
beforeEach(async () => {
    world = await marketsWorld();
});
afterEach(async () => {
    await world.cleanup();
});

type Key = ReturnType<typeof generateSigningKey>;

const signWith = (path: string, key: Key): void => world.market.sign(path, {format: ACME_PROFILE.marketSignature, privateKeyPem: key.privateKeyPem, now: () => world.clock.now});

/** 官方市场的环境变量：`keys` 按代号 1、2… 排。 */
const officialEnv = (...keys: Key[]): Record<string, string> => ({
    ACME_OFFICIAL_MARKET_URL: `${world.market.origin}${PATH}`,
    ACME_OFFICIAL_MARKET_KEYS: JSON.stringify(keys.map((key, index) => ({generation: index + 1, publicKey: key.publicKey.text}))),
});

const publish = (path: string, version: number, overrides: Record<string, unknown> = {}): void =>
    world.market.put(path, {body: marketIndexDocument(ACME_PROFILE, "official", {description: `第 ${String(version)} 版`, ...overrides})});

const ban = (reason: string) => ({blocked: [{id: "example.notes", versions: "*", reason, at: "2026-12-11"}]});

/** 一个签好第一版索引、刷新过一次的官方市场。 */
async function official(): Promise<{markets: Markets; key: Key; env: Record<string, string>}> {
    const key = generateSigningKey();
    publish(PATH, 1);
    signWith(PATH, key);
    const env = officialEnv(key);
    const markets = world.build({env, relaxRemote: true});
    expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
    world.clock.now += 1000;
    return {markets, key, env};
}

const description = async (): Promise<string | undefined> => (await readCache(world.root, "official", {profile: ACME_PROFILE, relaxRemote: true}))?.index.description;
const requested = (): string[] => world.market.requests.map((request) => request.path);

async function rejected(markets: Markets, code: string, detail?: string): Promise<void> {
    const [outcome] = await markets.refresh("official");
    expect(outcome).toMatchObject({ok: false, code, ...(detail === undefined ? {} : {detail: expect.stringContaining(detail)})});
    const listed = await markets.list();
    expect(listed.ok && listed.markets[0]).toMatchObject({state: "stale", error: {code}});
    expect(await description()).toBe("第 1 版");
}

describe("验签（场景 11）", () => {
    it("签名文件缺失、不是这把钥签的、钥不认识、被改过、索引与签名对不上：各报 index-signature-invalid，沿用旧缓存", async () => {
        const {markets, key} = await official();
        publish(PATH, 2);
        const good = world.market.signatureOf(PATH);

        world.market.put(SIG, {body: "", status: 404});
        await rejected(markets, "index-signature-invalid", "没有给出签名文件");

        world.market.put(SIG, {body: {...good, validUntil: "2099-01-01T00:00:00.000Z"}});
        await rejected(markets, "index-signature-invalid", "验不过");

        world.market.documents.delete(SIG);
        signWith(PATH, generateSigningKey());
        await rejected(markets, "index-signature-invalid", "需要更新 Acme");

        // 签名是第 2 版的，索引给的是别的内容：再取一次，仍对不上。
        signWith(PATH, key);
        world.market.put(SIG, {body: world.market.signatureOf(PATH)});
        publish(PATH, 3);
        world.market.requests.length = 0;
        await rejected(markets, "index-signature-invalid", "对不上");
        expect(requested()).toEqual([SIG, PATH, PATH]);
    });

    it("索引没变只取签名文件，并按缓存重写封禁文件", async () => {
        const key = generateSigningKey();
        publish(PATH, 1, ban("有漏洞"));
        signWith(PATH, key);
        const markets = world.build({env: officialEnv(key), relaxRemote: true});
        await markets.refresh("official");
        await rm(join(world.root, "markets", "official.bans.json"));
        world.clock.now += DAY;
        world.market.requests.length = 0;
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "not-modified", fetchedAt: world.clock.now}]);
        expect(requested()).toEqual([SIG]);
        expect((await readBans(world.root, "official"))?.blocked).toMatchObject([{reason: "有漏洞"}]);
    });

    it("回放旧签名、签发时刻太靠后、过期：各自拒收；已经缓存的过了有效期照常能用", async () => {
        const {markets, key} = await official();
        const first = world.market.signatureOf(PATH);
        world.clock.now += DAY;
        await markets.refresh("official");
        world.market.put(SIG, {body: first});
        await rejected(markets, "index-signature-invalid", "比已有的索引旧");

        world.market.documents.delete(SIG);
        world.market.sign(PATH, {format: ACME_PROFILE.marketSignature, privateKeyPem: key.privateKeyPem, now: () => world.clock.now + 2 * DAY});
        await rejected(markets, "index-expired", "检查本机时钟");

        signWith(PATH, key);
        world.market.put(SIG, {body: world.market.signatureOf(PATH)});
        world.clock.now += 8 * DAY;
        await rejected(markets, "index-expired", "已过期");
        const entries = await markets.entries();
        expect(entries.ok && entries.entries[0]?.cache?.index.plugins).toHaveLength(1);
    });

    it("缓存里没有签名记录（别处写的、升级前的）不算官方市场的缓存", async () => {
        const {markets} = await official();
        const file = join(world.root, "markets", "official.json");
        const stored = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
        delete stored.signed;
        await writeFile(file, JSON.stringify(stored));
        const listed = await markets.list();
        expect(listed.ok && listed.markets[0]).toMatchObject({state: "failed", pluginCount: null});
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
    });
});

describe("换钥（场景 12）", () => {
    it("接受过代号 2 之后不再认代号 1，索引没变时换钥也算；重启、删缓存之后仍不认", async () => {
        const first = generateSigningKey();
        const second = generateSigningKey();
        const env = officialEnv(first, second);
        publish(PATH, 1);
        signWith(PATH, first);
        const markets = world.build({env, relaxRemote: true});
        await markets.refresh("official");

        // 只换钥、索引字节不变。
        world.clock.now += 1000;
        signWith(PATH, second);
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "not-modified"}]);

        world.clock.now += 1000;
        signWith(PATH, first);
        await rejected(markets, "index-signature-invalid", "不再接受旧钥");

        await rm(join(world.root, "markets", "official.json"));
        const restarted = world.build({env, relaxRemote: true});
        expect(await restarted.refresh("official")).toMatchObject([{ok: false, code: "index-signature-invalid"}]);
    });
});

describe("测试公钥（输出 22）", () => {
    const builtin = (key: Key): PlatformProfile => ({...ACME_PROFILE, officialMarket: {...ACME_PROFILE.officialMarket, live: true, keys: [{generation: 1, publicKey: key.publicKey.text}]}});

    it("没换官方地址时忽略钥的环境变量，只认档案里的表", async () => {
        const real = generateSigningKey();
        const other = generateSigningKey();
        publish("/acme-marketplace.json", 1);
        signWith("/acme-marketplace.json", other);
        const markets = world.build({profile: builtin(real), env: {ACME_OFFICIAL_MARKET_KEYS: JSON.stringify([{generation: 1, publicKey: other.publicKey.text}])}, mirrors: world.mirrorOf("market.acme.example")});
        expect(await markets.refresh("official")).toMatchObject([{ok: false, code: "index-signature-invalid"}]);
        signWith("/acme-marketplace.json", real);
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
    });

    it("写错时一把钥也不认，不退回档案里的表，并记诊断", async () => {
        const real = generateSigningKey();
        publish(PATH, 1);
        signWith(PATH, real);
        const events: string[] = [];
        const markets = world.build({profile: builtin(real), env: {ACME_OFFICIAL_MARKET_URL: `${world.market.origin}${PATH}`, ACME_OFFICIAL_MARKET_KEYS: "[{"}, relaxRemote: true, report: (event) => events.push(event)});
        expect(await markets.refresh("official")).toMatchObject([{ok: false, code: "index-signature-invalid"}]);
        expect(events).toContain("markets.keys-invalid");
    });
});

describe("第三方市场的公钥（场景 13）", () => {
    const URL_ = "https://alpha.example/alpha.json";
    const build = (): Markets => world.build({mirrors: world.mirrorOf("alpha.example")});
    const alpha = (version: number, overrides: Record<string, unknown> = {}): void => world.market.put("/alpha.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {description: `第 ${String(version)} 版`, ...overrides})});

    it("带公钥添加按签名刷新；钥不对时添加失败、什么都不写", async () => {
        const key = generateSigningKey();
        alpha(1);
        signWith("/alpha.json", key);
        const markets = build();
        expect(await markets.add(URL_, generateSigningKey().publicKey.text)).toMatchObject({ok: false, code: "index-signature-invalid", detail: expect.stringContaining("公钥不一致")});
        const before = await markets.list();
        expect(before.ok && before.markets.map((market) => market.key)).toEqual(["official"]);

        expect(await markets.add(URL_, key.publicKey.text)).toMatchObject({ok: true, market: {key: "alpha", state: "fresh"}});
        alpha(2);
        signWith("/alpha.json", generateSigningKey());
        expect(await markets.refresh("alpha")).toMatchObject([{ok: false, code: "index-signature-invalid"}]);
        signWith("/alpha.json", key);
        expect(await markets.refresh("alpha")).toMatchObject([{ok: true, kind: "updated"}]);
    });

    it("公钥写法不对或是空串：public-key-invalid，不联网；没给公钥照旧不验", async () => {
        alpha(1);
        const markets = build();
        for (const bad of ["", "  ", "abc", "ed25519:AAAA"]) expect(await markets.add(URL_, bad)).toMatchObject({ok: false, code: "public-key-invalid"});
        expect(world.market.requests).toEqual([]);
        expect(await markets.add(URL_)).toMatchObject({ok: true});
        expect(requested()).toEqual(["/alpha.json"]);
    });

    it("在途的旧刷新写不进移除后带公钥重新添加的市场", async () => {
        alpha(1);
        const markets = build();
        await markets.add(URL_);
        const release = Promise.withResolvers<void>();
        // 旧刷新拿到的是带着新封禁、没签名的一份，应答压着。
        world.market.put("/alpha.json", {body: marketIndexDocument(ACME_PROFILE, "alpha", {description: "未签名", ...ban("伪造的封禁")}), gate: release.promise});
        const stale = markets.refresh("alpha");
        await waitUntil("慢的一次已取到签名、正等索引", () => requested().length >= 2);

        const key = generateSigningKey();
        alpha(2);
        signWith("/alpha.json", key);
        const other = build();
        expect(await other.remove("alpha")).toMatchObject({ok: true});
        expect(await other.add(URL_, key.publicKey.text)).toMatchObject({ok: true});
        release.resolve();
        await stale;
        expect((await readCache(world.root, "alpha", {profile: ACME_PROFILE}))?.index.description).toBe("第 2 版");
        expect((await readBans(world.root, "alpha"))?.blocked).toEqual([]);
    });
});

describe("几个进程同时刷新", () => {
    it("取得早、写得晚的那次不把较新的缓存与封禁盖回去", async () => {
        const {markets, env} = await official();
        const release = Promise.withResolvers<void>();
        world.market.put(PATH, {body: marketIndexDocument(ACME_PROFILE, "official", {description: "第 2 版"}), gate: release.promise});
        world.market.requests.length = 0;
        const slow = markets.refresh("official");
        // 慢的这次已经拿到第 2 版的签名、正等索引。
        await waitUntil("慢的一次已取到签名、正等索引", () => requested().length >= 2);

        world.clock.now += 1000;
        publish(PATH, 3, ban("第 3 版加的封禁"));
        expect(await world.build({env, relaxRemote: true}).refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        release.resolve();
        expect(await slow).toMatchObject([{ok: true, kind: "not-modified"}]);
        expect(await description()).toBe("第 3 版");
        expect((await readBans(world.root, "official"))?.blocked).toHaveLength(1);
    });

    it("旧钥签的时刻更晚、又赶在新钥之后落盘：代号在锁里复核，照样不写", async () => {
        const first = generateSigningKey();
        const second = generateSigningKey();
        const env = officialEnv(first, second);
        publish(PATH, 1);
        signWith(PATH, first);
        const markets = world.build({env, relaxRemote: true});
        await markets.refresh("official");

        const start = world.clock.now;
        const release = Promise.withResolvers<void>();
        world.market.put(PATH, {body: marketIndexDocument(ACME_PROFILE, "official", {description: "旧钥的一版"}), gate: release.promise});
        world.clock.now = start + 10_000;
        world.market.requests.length = 0;
        const slow = markets.refresh("official");
        await waitUntil("慢的一次已取到签名、正等索引", () => requested().length >= 2);

        world.clock.now = start + 5_000;
        publish(PATH, 2);
        signWith(PATH, second);
        expect(await world.build({env, relaxRemote: true}).refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        release.resolve();
        await slow;
        expect(await description()).toBe("第 2 版");
    });
});

describe("写不进缓存与写错的地址", () => {
    it("一个市场的缓存锁被占：只有它报 markets-file-failed 并标成旧副本，别的市场照常；之后写成了就恢复", async () => {
        const {env} = await official();
        publish("/alpha.json", 1);
        const markets = world.build({env, relaxRemote: true});
        expect(await markets.add(`${world.market.origin}/alpha.json`)).toMatchObject({ok: true});
        const lock = join(world.root, "markets", "official.lock");
        await mkdir(lock);
        publish(PATH, 2);

        expect(await markets.refresh()).toMatchObject([{key: "official", ok: false, code: "markets-file-failed"}, {ok: true}]);
        const listed = await markets.list();
        expect(listed.ok && listed.markets.map((market) => market.state)).toEqual(["stale", "fresh"]);
        expect(await description()).toBe("第 1 版");

        await rm(lock, {recursive: true});
        world.clock.now += 1000;
        expect(await world.build({env, relaxRemote: true}).refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        const after = await markets.list();
        expect(after.ok && after.markets[0]).toMatchObject({state: "fresh", error: null});
    }, 30_000);

    it("带签名市场的地址不是合法的 URL：照常报取不到，不抛出", async () => {
        const key = generateSigningKey();
        const markets = world.build({env: {...officialEnv(key), ACME_OFFICIAL_MARKET_URL: "not a url"}, relaxRemote: true});
        expect(await markets.refresh("official")).toMatchObject([{ok: false, code: "market-unreachable"}]);
    });
});

describe("签名文件与缓存的边角", () => {
    it("超过 4 KiB 的签名文件按签名无效拒收", async () => {
        const {markets} = await official();
        world.market.put(SIG, {body: JSON.stringify({...world.market.signatureOf(PATH), padding: "x".repeat(4096)})});
        await rejected(markets, "index-signature-invalid");
    });

    it("钥从公钥表里撤掉后，它签过的缓存不再算数", async () => {
        const {env} = await official();
        const listed = await world.build({env: {...env, ...officialEnv(generateSigningKey())}, relaxRemote: true}).list();
        expect(listed.ok && listed.markets[0]).toMatchObject({state: "failed", pluginCount: null});
    });

    it("索引地址的查询串在签名文件的地址上保留", async () => {
        const key = generateSigningKey();
        publish("/alpha.json", 1);
        signWith("/alpha.json", key);
        const markets = world.build({mirrors: world.mirrorOf("alpha.example")});
        expect(await markets.add("https://alpha.example/alpha.json?channel=beta", key.publicKey.text)).toMatchObject({ok: true});
        expect(world.market.addresses).toContain("/alpha.json.sig?channel=beta");
    });

    it("取到“索引没变”的签名之后缓存已被换过：这次不写，新缓存与它的签名保持一对", async () => {
        const {markets, env} = await official();
        const start = world.clock.now;
        const release = Promise.withResolvers<void>();
        world.clock.now = start + 10_000;
        world.market.put(SIG, {body: world.market.signatureOf(PATH), gate: release.promise});
        world.market.requests.length = 0;
        const slow = markets.refresh("official");
        await waitUntil("慢的一次正等签名文件", () => requested().length >= 1);

        world.market.documents.delete(SIG);
        world.clock.now = start + 5_000;
        publish(PATH, 2);
        expect(await world.build({env, relaxRemote: true}).refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        release.resolve();
        await slow;

        world.market.requests.length = 0;
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "not-modified"}]);
        expect(requested()).toEqual([SIG]);
    });
});
