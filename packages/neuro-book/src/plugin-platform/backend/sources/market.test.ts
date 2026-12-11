/**
 * 市场来源的取得（market.ts，plugin-marketplace 输出 6、7、验收 4）：假市场放真实的索引与真实的 zip 包，市场管理（`Markets`）与
 * 临时目录都是真的；索引地址与包地址经镜像表落到假市场。官方市场用环境变量指到假市场（运行者亲设的地址，视为已开放）。
 */

import {mkdtemp, readFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {PackageInvalidError} from "@notnotype/nb-plugin-format/archive";

import {marketIndexDocument} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import type {MarketsWorld} from "../../testing/markets-world";
import {publish} from "../../testing/market-packages";
import {ACME_PROFILE} from "../../testing/profile";
import type {Markets} from "../markets/markets";
import {createMarketSearch} from "../markets/search";
import {acquireRemote} from "./acquire";
import type {Acquisition, RemoteSpec} from "./acquire";
import {SourceFailureError} from "./failure";
import {createUpdateChecker, openUpdateStore} from "./updates";

const OFFICIAL_URL = "https://off.example/off.json";
const thirdParty = (host: string) => `https://${host}.example/${host}.json`;

let world: MarketsWorld;
let markets: Markets;
beforeEach(async () => {
    world = await marketsWorld();
    markets = world.build({mirrors: world.mirrorOf("off.example", "m1.example", "m2.example", "pkg.example"), env: world.officialEnv("/off.json", OFFICIAL_URL)});
});
afterEach(async () => {
    await world.cleanup();
});

type Versions = ReadonlyArray<readonly [version: string, options?: Parameters<typeof publish>[5]]>;

/** 放一份索引：每个插件带几个版本，包也一起放进假市场。 */
function putIndex(path: string, name: string, plugins: Record<string, Versions>): void {
    world.market.put(path, {
        body: marketIndexDocument(ACME_PROFILE, name, {
            plugins: Object.entries(plugins).map(([id, versions]) => ({id, displayName: id, versions: versions.map(([version, options]) => publish(ACME_PROFILE, world.market, name, id, version, options))})),
        }),
    });
}

async function addThirdParty(host: string): Promise<void> {
    const added = await markets.add(thirdParty(host));
    if (!added.ok) throw new Error(`添加市场失败：${added.detail}`);
}

const spec = (id: string, extra: {version?: string; market?: string} = {}): RemoteSpec => ({kind: "market", market: extra.market ?? null, id, version: extra.version ?? null});

function acquire(remote: RemoteSpec) {
    return acquireRemote(remote, {profile: ACME_PROFILE, fetch: (input, init) => fetch(input, init), mirrors: world.mirrorOf("pkg.example"), markets, now: () => world.clock.now});
}

async function acquired(remote: RemoteSpec): Promise<Acquisition> {
    const result = await acquire(remote);
    if (!result.ok) throw new Error(`取得失败：${result.code} ${result.detail}`);
    return result;
}

/** 照安装的做法把包放进一个临时目录，交回目录。 */
async function fillOf(acquisition: Acquisition): Promise<string> {
    const directory = await mkdtemp(join(world.root, "..", "fill-"));
    await acquisition.fill(join(directory, "package"), new AbortController().signal);
    return join(directory, "package");
}

describe("签名不对", () => {
    it("官方市场没有缓存、签名验不过：安装报 index-signature-invalid，不说成取不到（输出 18）", async () => {
        putIndex("/off.json", "official", {"example.notes": [["1.0.0"]]});
        world.market.put("/off.json.sig", {body: "{}"});
        expect(await acquire(spec("example.notes", {market: "official"}))).toMatchObject({ok: false, code: "index-signature-invalid"});
    });
});

describe("缓存过了有效期", () => {
    it("刷新报 index-expired 之后照常搜索、安装、检查更新，封禁照旧（输出 20、场景 11）", async () => {
        world.market.put("/off.json", {
            body: marketIndexDocument(ACME_PROFILE, "official", {
                plugins: [{id: "example.notes", displayName: "Notes", versions: ["1.0.0", "1.1.0"].map((version) => publish(ACME_PROFILE, world.market, "official", "example.notes", version))}],
                blocked: [{id: "example.notes", versions: "1.1.0", reason: "会弄丢数据", at: "2026-12-11"}],
            }),
        });
        expect(await markets.refresh("official")).toMatchObject([{ok: true, kind: "updated"}]);
        // 固定住这一份签名（假市场平时按请求时刻现签），再让时间走过它的有效期。
        world.market.put("/off.json.sig", {body: world.market.signatureOf("/off.json")});
        world.clock.now += 8 * 24 * 60 * 60 * 1000;
        expect(await markets.refresh("official")).toMatchObject([{ok: false, code: "index-expired"}]);

        const search = createMarketSearch({markets, profile: ACME_PROFILE, installed: () => Promise.resolve([])});
        expect(await search.search({query: "notes", limit: 10})).toMatchObject({ok: true, total: 1, items: [{id: "example.notes"}]});

        const result = await acquired(spec("example.notes"));
        expect(result.version).toBe("1.0.0");
        expect(JSON.parse(await readFile(join(await fillOf(result), "package.json"), "utf8"))).toMatchObject({version: "1.0.0"});
        expect(await acquire(spec("example.notes", {version: "1.1.0"}))).toMatchObject({ok: false, code: "plugin-banned"});

        const store = await openUpdateStore(join(world.root, "..", "updates.json"));
        const checker = createUpdateChecker({store, profile: ACME_PROFILE, fetch: (input, init) => fetch(input, init), mirrors: () => world.mirrorOf("pkg.example"), now: () => world.clock.now, markets});
        const [checked] = await checker.check([{id: "example.notes", version: "0.9.0", origin: {kind: "market", market: OFFICIAL_URL, sha256: "0".repeat(64)}, pinned: false, state: "enabled"}]);
        expect(checked).toMatchObject({entry: {latest: "1.0.0", error: null}});
    });
});

describe("只写 id", () => {
    it("官方市场有就只用官方：来源记录是官方索引的地址与包的 sha256，不要用户确认，也不为第三方联网", async () => {
        putIndex("/off.json", "official", {"example.notes": [["1.0.0"]]});
        putIndex("/m1.json", "third", {"example.notes": [["9.0.0"]]});
        await addThirdParty("m1");
        const before = world.market.requests.length;

        const result = await acquired(spec("example.notes"));
        expect(result).toMatchObject({version: "1.0.0", pinned: false, origin: {kind: "market", market: OFFICIAL_URL}});
        expect(result.confirm).toBeUndefined();
        // 官方缓存是新的：没有请求第三方的索引。
        expect(world.market.requests.slice(before).filter((request) => request.path === "/m1.json")).toEqual([]);

        const directory = await fillOf(result);
        expect(JSON.parse(await readFile(join(directory, "package.json"), "utf8"))).toMatchObject({name: "notes", version: "1.0.0"});
    });

    it("官方有这个 id、但没有兼容版本：报没有兼容版本，不退到第三方市场顶替（验收 4）", async () => {
        putIndex("/off.json", "official", {"example.notes": [["1.0.0", {item: {engines: {acme: "^9.0.0"}}}]]});
        putIndex("/m1.json", "third", {"example.notes": [["2.0.0"]]});
        await addThirdParty("m1");

        expect(await acquire(spec("example.notes"))).toMatchObject({ok: false, code: "no-compatible-version"});
    });

    it("只有一个第三方市场有：取它，并要求用户确认", async () => {
        putIndex("/off.json", "official", {"example.other": [["1.0.0"]]});
        putIndex("/m1.json", "third", {"example.notes": [["1.0.0"]]});
        await addThirdParty("m1");

        const result = await acquired(spec("example.notes"));
        expect(result).toMatchObject({confirm: "third-party-market", origin: {kind: "market", market: thirdParty("m1")}});
    });

    it("两个以上第三方市场都有：source-ambiguous，说明里列出各市场的 key", async () => {
        putIndex("/m1.json", "alpha", {"example.notes": [["1.0.0"]]});
        putIndex("/m2.json", "beta", {"example.notes": [["1.1.0"]]});
        await addThirdParty("m1");
        await addThirdParty("m2");

        const result = await acquire(spec("example.notes"));
        expect(result).toMatchObject({ok: false, code: "source-ambiguous"});
        expect(!result.ok && result.detail).toContain("alpha:example.notes");
        expect(!result.ok && result.detail).toContain("beta:example.notes");
    });

    it("哪里都没有：source-not-found；缓存超过 24 小时先刷新，新上架的插件装得上", async () => {
        putIndex("/off.json", "official", {"example.other": [["1.0.0"]]});
        putIndex("/m1.json", "third", {"example.notes": [["1.0.0"]]});
        await addThirdParty("m1");
        expect(await acquire(spec("example.late"))).toMatchObject({ok: false, code: "source-not-found"});

        putIndex("/m1.json", "third", {"example.notes": [["1.0.0"]], "example.late": [["1.0.0"]]});
        // 缓存还新：不重新取，仍然没有。
        expect(await acquire(spec("example.late"))).toMatchObject({ok: false, code: "source-not-found"});
        world.clock.now += 25 * 60 * 60 * 1000;
        expect(await acquire(spec("example.late"))).toMatchObject({ok: true, version: "1.0.0"});
    });
});

describe("指定市场与版本", () => {
    it("<key>:<id> 只看那个市场，不要确认；写了版本就固定，没写取最新兼容版本", async () => {
        putIndex("/m1.json", "alpha", {"example.notes": [["1.0.0"], ["1.5.0"], ["2.0.0", {item: {engines: {acme: "^9.0.0"}}}]]});
        putIndex("/m2.json", "beta", {"example.notes": [["3.0.0"]]});
        await addThirdParty("m1");
        await addThirdParty("m2");

        const latest = await acquired(spec("example.notes", {market: "alpha"}));
        expect(latest).toMatchObject({version: "1.5.0", pinned: false, origin: {market: thirdParty("m1")}});
        expect(latest.confirm).toBeUndefined();

        const pinned = await acquired(spec("example.notes", {market: "alpha", version: "1.0.0"}));
        expect(pinned).toMatchObject({version: "1.0.0", pinned: true});

        expect(await acquire(spec("example.notes", {market: "alpha", version: "7.7.7"}))).toMatchObject({ok: false, code: "source-not-found"});
        expect(await acquire(spec("example.notes", {market: "nope"}))).toMatchObject({ok: false, code: "market-missing"});
        expect(await acquire(spec("example.absent", {market: "alpha"}))).toMatchObject({ok: false, code: "source-not-found"});
    });
});

describe("下载与核对", () => {
    it("包的 sha256 与索引写的不符：下载被拒（checksum-mismatch）", async () => {
        putIndex("/m1.json", "third", {"example.notes": [["1.0.0", {item: {sha256: "b".repeat(64)}}]]});
        await addThirdParty("m1");

        const result = await acquired(spec("example.notes", {market: "third"}));
        const error = await fillOf(result).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(SourceFailureError);
        expect((error as SourceFailureError).failure.code).toBe("checksum-mismatch");
    });

    it("包里的清单与索引写的版本对不上：package-invalid", async () => {
        putIndex("/m1.json", "third", {"example.notes": [["1.0.0", {packagedVersion: "1.0.1"}]]});
        await addThirdParty("m1");

        const result = await acquired(spec("example.notes", {market: "third"}));
        expect(await fillOf(result).catch((caught: unknown) => caught)).toBeInstanceOf(PackageInvalidError);
    });

    it("版本项的下载地址指到私网：这一项被索引读取丢掉，不会去下载（验收 4）", async () => {
        putIndex("/m1.json", "third", {"example.notes": [["1.0.0", {item: {url: "https://192.168.1.5/notes.zip"}}]]});
        await addThirdParty("m1");
        const before = world.market.requests.length;

        expect(await acquire(spec("example.notes", {market: "third"}))).toMatchObject({ok: false});
        expect(world.market.requests.slice(before).filter((request) => request.path.endsWith(".zip"))).toEqual([]);
    });
});

describe("官方市场不可用", () => {
    it("没有开放的官方市场、也没有第三方：说清楚是没有可用的市场", async () => {
        const closed = world.build({mirrors: world.mirrorOf("pkg.example")});
        const result = await acquireRemote(spec("example.notes"), {profile: ACME_PROFILE, fetch: (input, init) => fetch(input, init), mirrors: [], markets: closed});
        expect(result).toMatchObject({ok: false, code: "source-not-found"});
    });

    it("官方市场停用后不再从它安装：只写 id 时官方里有也当作没有，不请求官方索引；第三方市场有同 id 才装第三方并要确认", async () => {
        putIndex("/off.json", "official", {"example.notes": [["1.0.0"]]});
        expect(await acquired(spec("example.notes"))).toMatchObject({origin: {market: OFFICIAL_URL}});
        expect(await markets.setOfficialEnabled(false)).toMatchObject({ok: true});
        world.clock.now += 25 * 60 * 60 * 1000;
        const before = world.market.requests.length;

        expect(await acquire(spec("example.notes"))).toMatchObject({ok: false, code: "source-not-found"});
        expect(world.market.requests.slice(before).filter((request) => request.path === "/off.json")).toEqual([]);

        putIndex("/m1.json", "third", {"example.notes": [["2.0.0"]]});
        await addThirdParty("m1");
        expect(await acquired(spec("example.notes"))).toMatchObject({version: "2.0.0", confirm: "third-party-market", origin: {market: thirdParty("m1")}});
    });

    it("<key>:<id> 指定官方市场：已停用报 market-missing，尚未开放报 source-not-found，都不请求索引；启用后恢复", async () => {
        putIndex("/off.json", "official", {"example.notes": [["1.0.0"]]});
        expect(await markets.setOfficialEnabled(false)).toMatchObject({ok: true});
        const before = world.market.requests.length;
        expect(await acquire(spec("example.notes", {market: "official"}))).toMatchObject({ok: false, code: "market-missing"});
        expect(world.market.requests.length).toBe(before);

        expect(await markets.setOfficialEnabled(true)).toMatchObject({ok: true});
        expect(await acquire(spec("example.notes", {market: "official"}))).toMatchObject({ok: true, version: "1.0.0", origin: {market: OFFICIAL_URL}});

        const closed = world.build({mirrors: world.mirrorOf("pkg.example")});
        const requests = world.market.requests.length;
        const result = await acquireRemote(spec("example.notes", {market: "official"}), {profile: ACME_PROFILE, fetch: (input, init) => fetch(input, init), mirrors: [], markets: closed});
        expect(result).toMatchObject({ok: false, code: "source-not-found"});
        expect(world.market.requests.length).toBe(requests);
    });
});
