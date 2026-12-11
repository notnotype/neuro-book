/**
 * 官方插件市场的账号、发布者名与登记（[`site.market`](../../../docs/specs/site/market.md) 的“角色与权限”、输出 1、2 与
 * 失败表）。版本收录与批准不在这里；登记后的立即检查打到假 GitHub 上的空仓库，不断言检查结果。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {copyFile, readdir} from "node:fs/promises";
import {join} from "node:path";

import {identityPath} from "@notnotype/nb-site-identity-contract";
import {
    AdminQueueResponse,
    AuditListResponse,
    MARKET_AUTH_PREFIX,
    MARKET_ERROR_STATUS,
    MARKET_LIMITS,
    MARKET_PATHS,
    MARKET_RESERVED_PUBLISHERS,
    MarketErrorBody,
    MarketMeResponse,
    MarketMetaResponse,
    NameAlertListResponse,
    PluginDetail,
    type MarketErrorCode,
} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import {backupsDir, listBackups, quickCheck} from "./testing/backup";
import {startFakeGithub, type FakeGithub} from "./testing/fake-github";
import {identityRequest, type CookieJar} from "./testing/identity";
import {loginToMarket, MARKET_URL, marketApi, marketFetch, nextIp, startMarketSite, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {useSiteSandbox, type CommandResult, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("market-accounts");

let github: FakeGithub;
let market: MarketSite;
const users = new Map<string, MarketUser>();

const USERNAMES = ["alice", "bruno", "carla", "dario", "elena", "fabio", "greta", "hugo", "ines", "jonas", "kira", "liam", "mona", "nils", "omar", "petra", "quinn"] as const;
type Username = (typeof USERNAMES)[number];

function user(name: Username): MarketUser {
    const found = users.get(name);
    if (found === undefined) throw new Error(`user ${name} was not set up`);
    return found;
}

function get(path: string, jar?: CookieJar): Promise<MarketResponse> {
    return marketApi(market.site.url, path, jar === undefined ? {} : {jar});
}

function send(method: "POST" | "DELETE", path: string, jar?: CookieJar, body?: unknown, origin?: string | null): Promise<MarketResponse> {
    return marketApi(market.site.url, path, {method, ...(jar === undefined ? {} : {jar}), ...(body === undefined ? {} : {body}), ...(origin === undefined ? {} : {origin})});
}

const claim = (jar: CookieJar | undefined, name: string): Promise<MarketResponse> => send("POST", MARKET_PATHS.publishers, jar, {name});

/** 登记一个插件；先在假 GitHub 上建出那个仓库，检查读到的是一个没有 Release 的仓库。 */
function register(jar: CookieJar, id: string, repository: string): Promise<MarketResponse> {
    github.repository(repository);
    return send("POST", MARKET_PATHS.plugins, jar, {id, repository});
}

/** 成功的状态码 Spec 没写，只要求是 2xx；失败时把响应体带进断言信息。 */
function expectOk(response: MarketResponse): void {
    expect(response.status >= 200 && response.status < 300 ? "2xx" : `${String(response.status)} ${response.text.slice(0, 200)}`).toBe("2xx");
}

function expectFailure(response: MarketResponse, code: MarketErrorCode): void {
    expect({status: response.status, body: response.body}).toMatchObject({status: MARKET_ERROR_STATUS[code], body: {error: code}});
    expect(Value.Check(MarketErrorBody, response.body)).toBe(true);
}

async function me(jar: CookieJar): Promise<MarketMeResponse> {
    const response = await get(MARKET_PATHS.me, jar);
    expect(response.status).toBe(200);
    expect(Value.Check(MarketMeResponse, response.body)).toBe(true);
    return response.body as MarketMeResponse;
}

const publisherNames = async (jar: CookieJar): Promise<string[]> => (await me(jar)).publishers.map((publisher) => publisher.name).sort();
const pluginIds = async (jar: CookieJar): Promise<string[]> => (await me(jar)).plugins.map((plugin) => plugin.id).sort();

beforeAll(async () => {
    github = startFakeGithub();
    market = await startMarketSite(sandbox, github);
    for (const name of USERNAMES) users.set(name, await market.register(name));
}, 90_000);

afterAll(async () => {
    await github?.close();
});

describe("登录与会话", () => {
    it("GET /meta 不用登录，给出市场与账号站的地址", async () => {
        const response = await get(MARKET_PATHS.meta);
        expect(response.status).toBe(200);
        expect(Value.Check(MarketMetaResponse, response.body)).toBe(true);
        expect(response.body).toEqual({
            siteUrl: "https://site.test",
            accountUrl: "https://site.test/account",
            termsUrl: "https://site.test/terms",
            privacyUrl: "https://site.test/privacy",
            marketUrl: MARKET_URL,
        });
    });

    it("没登录与带编出来的会话 Cookie 访问 GET /me 是 401 unauthenticated", async () => {
        expectFailure(await get(MARKET_PATHS.me), "unauthenticated");
        const names = user("alice").jar.names();
        expect(names.length).toBeGreaterThan(0);
        const forged = await marketApi(market.site.url, MARKET_PATHS.me, {headers: {Cookie: names.map((name) => `${name}=forged`).join("; ")}});
        expectFailure(forged, "unauthenticated");
    });

    it("登录后 GET /me 给出账号 id、用户名与角色；普通账号是 user，站点管理员是 admin", async () => {
        const author = await me(user("alice").jar);
        expect(author.user).toMatchObject({id: user("alice").userId, username: "alice", role: "user"});
        expect((await me(market.admin.jar)).user).toMatchObject({id: market.admin.userId, role: "admin"});
    });

    it("市场的会话 Cookie 是 HttpOnly、Secure、SameSite=Lax、Path=/", () => {
        const jar = user("alice").jar;
        expect(jar.names().length).toBeGreaterThan(0);
        for (const name of jar.names()) {
            const attributes = jar.last(name)!.attributes;
            expect([name, attributes.has("httponly"), attributes.has("secure"), attributes.get("samesite")?.toLowerCase(), attributes.get("path")]).toEqual([name, true, true, "lax", "/"]);
        }
    });

    it("登出后原来的 Cookie 不再认", async () => {
        const jar = await loginToMarket(market.site.url, user("bruno").accountJar, market.client);
        const cookie = jar.header()!;
        expectOk(await marketFetch(market.site.url, `${MARKET_AUTH_PREFIX}/logout`, {method: "POST", jar}));
        expectFailure(await marketApi(market.site.url, MARKET_PATHS.me, {headers: {Cookie: cookie}}), "unauthenticated");
    });
});

describe("占发布者名（输出 1）", () => {
    it("占成后出现在 GET /me 里，状态是 active", async () => {
        expectOk(await claim(user("alice").jar, "aurora"));
        expect((await me(user("alice").jar)).publishers).toEqual([expect.objectContaining({name: "aurora", state: "active"})]);
    });

    it("写法不合格的名字与多余字段是 400 bad_request，什么都没占", async () => {
        const jar = user("bruno").jar;
        const invalid = ["Bright", "1bright", "-bright", "bri_ght", "bri.ght", "bri ght", "brïght", "", "b".repeat(MARKET_LIMITS.publisherNameMax + 1)];
        for (const name of invalid) expectFailure(await claim(jar, name), "bad_request");
        expectFailure(await send("POST", MARKET_PATHS.publishers, jar, {name: "bright", userId: 1}), "bad_request");
        expect(await publisherNames(jar)).toEqual([]);
    });

    it("保留名单里的名字是 409 publisher_taken", async () => {
        const jar = user("bruno").jar;
        for (const name of MARKET_RESERVED_PUBLISHERS) expectFailure(await claim(jar, name), "publisher_taken");
        expect(await publisherNames(jar)).toEqual([]);
    });

    it("已被别人或自己占着的名字是 409 publisher_taken", async () => {
        expectOk(await claim(user("carla").jar, "borealis"));
        expectFailure(await claim(user("dario").jar, "borealis"), "publisher_taken");
        expectFailure(await claim(user("carla").jar, "borealis"), "publisher_taken");
        expect(await publisherNames(user("dario").jar)).toEqual([]);
        expect(await publisherNames(user("carla").jar)).toEqual(["borealis"]);
    });

    it("每个账号至多 3 个，第 4 个是 409 publisher_limit", async () => {
        const jar = user("elena").jar;
        for (const name of ["cobalt", "dynamo", "ember-tide"]) expectOk(await claim(jar, name));
        expectFailure(await claim(jar, "falconer"), "publisher_limit");
        expect(await publisherNames(jar)).toEqual(["cobalt", "dynamo", "ember-tide"]);
    });

    it("两个账号同时占同一个名字：只成一个，另一个 publisher_taken", async () => {
        const [left, right] = await Promise.all([claim(user("fabio").jar, "fjordland"), claim(user("greta").jar, "fjordland")]);
        const [winner, loser] = left.status < 300 ? [left, right] : [right, left];
        expectOk(winner);
        expectFailure(loser, "publisher_taken");
        expect([...(await publisherNames(user("fabio").jar)), ...(await publisherNames(user("greta").jar))]).toEqual(["fjordland"]);
    });

    it("已有 2 个名字时同时占两个新名字：只成一个，另一个 publisher_limit", async () => {
        const jar = user("hugo").jar;
        for (const name of ["granite", "harbor"]) expectOk(await claim(jar, name));
        const [left, right] = await Promise.all([claim(jar, "indigo-sea"), claim(jar, "juniper")]);
        const [winner, loser] = left.status < 300 ? [left, right] : [right, left];
        expectOk(winner);
        expectFailure(loser, "publisher_limit");
        expect((await publisherNames(jar)).length).toBe(3);
    });

    it("近似名照样占成，管理员能查到提醒：编辑距离 1 记 edit，去掉连字符后相同记 hyphen，新的在前；差得远的不记", async () => {
        expectOk(await claim(user("ines").jar, "quillfox"));
        expectOk(await claim(user("jonas").jar, "quillfix"));
        expectOk(await claim(user("ines").jar, "moon-light-pen"));
        expectOk(await claim(user("jonas").jar, "moonlightpen"));
        expectOk(await claim(user("jonas").jar, "quillbook"));
        const response = await get(MARKET_PATHS.adminNameAlerts, market.admin.jar);
        expect(response.status).toBe(200);
        expect(Value.Check(NameAlertListResponse, response.body)).toBe(true);
        const mine = (response.body as NameAlertListResponse).items.filter((item) => /^(?:quill|moon)/u.test(item.publisher));
        expect(mine.map(({publisher, similarTo, rule}) => ({publisher, similarTo, rule}))).toEqual([
            {publisher: "moonlightpen", similarTo: "moon-light-pen", rule: "hyphen"},
            {publisher: "quillfix", similarTo: "quillfox", rule: "edit"},
        ]);
    });
});

describe("登记插件（输出 2）", () => {
    beforeAll(async () => {
        for (const [owner, name] of [["kira", "kestrel"], ["liam", "lantern"], ["nils", "nimbus"], ["nils", "nacre"]] as const) {
            const response = await claim(user(owner).jar, name);
            if (response.status >= 300) throw new Error(`claiming ${name} answered ${String(response.status)}: ${response.text}`);
        }
    });

    it("登记成功回插件详情：未验证、没下架、没有版本；详情与 GET /me 里都看得到", async () => {
        const jar = user("kira").jar;
        const response = await register(jar, "kestrel.alpha", "kira/alpha");
        expectOk(response);
        expect(Value.Check(PluginDetail, response.body)).toBe(true);
        expect(response.body).toMatchObject({id: "kestrel.alpha", publisher: "kestrel", repository: "kira/alpha", verified: false, delisted: false, versions: []});
        const detail = await get(MARKET_PATHS.plugin("kestrel.alpha"), jar);
        expect(detail.status).toBe(200);
        expect(Value.Check(PluginDetail, detail.body)).toBe(true);
        expect((await me(jar)).plugins).toContainEqual(expect.objectContaining({id: "kestrel.alpha", repository: "kira/alpha", verified: false}));
    });

    it("id 的前一段不是自己的发布者名：别人的与没人占的都是 403 forbidden", async () => {
        const jar = user("liam").jar;
        expectFailure(await register(jar, "kestrel.stolen", "liam/stolen"), "forbidden");
        expectFailure(await register(jar, "unclaimed.thing", "liam/thing"), "forbidden");
        expect(await pluginIds(jar)).not.toContain("kestrel.stolen");
        expect(await pluginIds(jar)).not.toContain("unclaimed.thing");
    });

    it("id 或仓库地址写法不合格是 400 bad_request", async () => {
        const jar = user("liam").jar;
        const before = await pluginIds(jar);
        for (const id of ["lantern", "lantern.", "lantern.Tool", "lantern.1tool", "lantern.a_b", "lantern.a.b", `lantern.${"a".repeat(MARKET_LIMITS.pluginIdMax)}`]) {
            expectFailure(await send("POST", MARKET_PATHS.plugins, jar, {id, repository: "liam/tool"}), "bad_request");
        }
        for (const repository of ["liam", "liam/", "/tool", "liam/tool/extra", "liam/to ol", "https://github.com/liam/tool", `liam/${"a".repeat(MARKET_LIMITS.repositoryMax)}`]) {
            expectFailure(await send("POST", MARKET_PATHS.plugins, jar, {id: "lantern.tool", repository}), "bad_request");
        }
        expect(await pluginIds(jar)).toEqual(before);
    });

    it("同一个 id 再登记是 409 already_registered；未验证的登记占不住仓库，另一个 id 可以指同一个仓库", async () => {
        const jar = user("liam").jar;
        expectOk(await register(jar, "lantern.once", "liam/shared"));
        expectFailure(await register(jar, "lantern.once", "liam/other"), "already_registered");
        expectOk(await register(jar, "lantern.twice", "liam/shared"));
    });

    it("同一个 id 同时登记两次：只成一次，另一次 already_registered", async () => {
        const jar = user("liam").jar;
        github.repository("liam/race");
        const attempt = (): Promise<MarketResponse> => send("POST", MARKET_PATHS.plugins, jar, {id: "lantern.race", repository: "liam/race"});
        const [left, right] = await Promise.all([attempt(), attempt()]);
        const [winner, loser] = left.status < 300 ? [left, right] : [right, left];
        expectOk(winner);
        expectFailure(loser, "already_registered");
        expect((await pluginIds(jar)).filter((id) => id === "lantern.race")).toEqual(["lantern.race"]);
    });

    it("别人看不到也删不掉我的登记（403 forbidden）；不存在的插件是 404 not_found", async () => {
        const owner = user("kira").jar;
        const other = user("mona").jar;
        expectOk(await register(owner, "kestrel.private", "kira/private"));
        expectFailure(await get(MARKET_PATHS.plugin("kestrel.private"), other), "forbidden");
        expectFailure(await send("DELETE", MARKET_PATHS.plugin("kestrel.private"), other), "forbidden");
        expect(await pluginIds(other)).toEqual([]);
        expect(await pluginIds(owner)).toContain("kestrel.private");
        expectFailure(await get(MARKET_PATHS.plugin("kestrel.missing"), owner), "not_found");
        expectFailure(await send("DELETE", MARKET_PATHS.plugin("kestrel.missing"), owner), "not_found");
    });

    it("未验证的登记作者可以删，删后详情是 404，同一个 id 能再登记", async () => {
        const jar = user("kira").jar;
        expectOk(await register(jar, "kestrel.removable", "kira/removable"));
        expectOk(await send("DELETE", MARKET_PATHS.plugin("kestrel.removable"), jar));
        expectFailure(await get(MARKET_PATHS.plugin("kestrel.removable"), jar), "not_found");
        expect(await pluginIds(jar)).not.toContain("kestrel.removable");
        expectOk(await register(jar, "kestrel.removable", "kira/removable"));
    });

    it("管理员释放一个未验证的登记：作者那里没有了、能重新登记，审计里记下操作者", async () => {
        const jar = user("kira").jar;
        expectOk(await register(jar, "kestrel.released", "kira/released"));
        expectOk(await send("POST", MARKET_PATHS.adminRelease("kestrel.released"), market.admin.jar));
        expect(await pluginIds(jar)).not.toContain("kestrel.released");
        const audit = await get(MARKET_PATHS.adminAudit, market.admin.jar);
        expect(audit.status).toBe(200);
        expect(Value.Check(AuditListResponse, audit.body)).toBe(true);
        expect((audit.body as AuditListResponse).items).toContainEqual(expect.objectContaining({action: "release_plugin", actor: {kind: "admin", userId: market.admin.userId}}));
        expectOk(await register(jar, "kestrel.released", "kira/released"));
    });

    // 超出 200 毫秒的预算：要登记 20 次，每次等上一次的立即检查做完，免得撞上每账号排队中的检查上限。
    it("每个账号至多 20 个插件（跨发布者名合计），第 21 个是 409 plugin_limit；删一个后又能登记", async () => {
        const jar = user("nils").jar;
        const ids = Array.from({length: MARKET_LIMITS.pluginsPerAccount}, (_, index) => `${index < 10 ? "nimbus" : "nacre"}.plugin-${String(index)}`);
        for (const id of ids) {
            expectOk(await register(jar, id, `nils/${id.replace(".", "-")}`));
            await waitUntil(`the first check of ${id}`, async () => (((await get(MARKET_PATHS.plugin(id), jar)).body as {checking?: boolean}).checking === false ? true : undefined), {timeoutMs: 5_000});
        }
        expectFailure(await register(jar, "nacre.one-too-many", "nils/one-too-many"), "plugin_limit");
        expect((await pluginIds(jar)).length).toBe(MARKET_LIMITS.pluginsPerAccount);
        expectOk(await send("DELETE", MARKET_PATHS.plugin(ids[0]!), jar));
        expectOk(await register(jar, "nacre.one-too-many", "nils/one-too-many"));
    }, 30_000);

    it("登记与检查发出的请求都带着认得的主机名到了假 GitHub", () => {
        expect(github.unexpected()).toEqual([]);
        expect(github.requests().some((request) => request.host === "github.com" && request.path === "/kira/alpha/releases.atom")).toBe(true);
    });
});

describe("权限与来源头", () => {
    const writes: readonly {readonly title: string; readonly method: "POST" | "DELETE"; readonly path: string; readonly body?: unknown}[] = [
        {title: "占发布者名", method: "POST", path: MARKET_PATHS.publishers, body: {name: "zephyr"}},
        {title: "登记插件", method: "POST", path: MARKET_PATHS.plugins, body: {id: "orchard.tool", repository: "omar/tool"}},
        {title: "删除登记", method: "DELETE", path: MARKET_PATHS.plugin("orchard.kept")},
    ];

    beforeAll(async () => {
        const claimed = await claim(user("omar").jar, "orchard");
        if (claimed.status >= 300) throw new Error(`claiming orchard answered ${String(claimed.status)}: ${claimed.text}`);
        const registered = await register(user("omar").jar, "orchard.kept", "omar/kept");
        if (registered.status >= 300) throw new Error(`registering orchard.kept answered ${String(registered.status)}: ${registered.text}`);
    });

    it("没登录访问作者与管理接口都是 401 unauthenticated", async () => {
        for (const entry of writes) expectFailure(await send(entry.method, entry.path, undefined, entry.body), "unauthenticated");
        for (const path of [MARKET_PATHS.plugin("orchard.kept"), MARKET_PATHS.adminQueue, MARKET_PATHS.adminNameAlerts, MARKET_PATHS.adminAudit]) expectFailure(await get(path), "unauthenticated");
        expectFailure(await send("POST", MARKET_PATHS.adminRelease("orchard.kept")), "unauthenticated");
    });

    it("普通账号访问管理接口是 403 forbidden", async () => {
        const jar = user("omar").jar;
        for (const path of [MARKET_PATHS.adminQueue, MARKET_PATHS.adminNameAlerts, MARKET_PATHS.adminAudit]) expectFailure(await get(path, jar), "forbidden");
        expectFailure(await send("POST", MARKET_PATHS.adminRelease("orchard.kept"), jar), "forbidden");
        expect(await pluginIds(jar)).toEqual(["orchard.kept"]);
    });

    it("管理员的审批队列这时是空的", async () => {
        const queue = await get(MARKET_PATHS.adminQueue, market.admin.jar);
        expect(queue.status).toBe(200);
        expect(Value.Check(AdminQueueResponse, queue.body)).toBe(true);
        expect(queue.body).toEqual({versions: [], sources: []});
    });

    for (const [label, origin] of [
        ["没有 Origin", null],
        ["Origin 是账号站", "https://site.test"],
    ] as const) {
        it(`写请求${label}是 403 forbidden，什么都没改`, async () => {
            const jar = user("omar").jar;
            for (const entry of writes) expectFailure(await send(entry.method, entry.path, jar, entry.body, origin), "forbidden");
            expectFailure(await send("POST", MARKET_PATHS.adminRelease("orchard.kept"), market.admin.jar, undefined, origin), "forbidden");
            expect((await marketFetch(market.site.url, `${MARKET_AUTH_PREFIX}/logout`, {method: "POST", jar, origin})).status).toBe(403);
            expect(await publisherNames(jar)).toEqual(["orchard"]);
            expect(await pluginIds(jar)).toEqual(["orchard.kept"]);
        });
    }
});

/**
 * 两个恢复出来的数据目录只差市场库这一份：一份用停机时的现库（对照），一份用备份里的 `market.db`。账号库两边都是现库，
 * 旧 Cookie 在一边认、另一边不认，原因只能在市场的备份副本。
 */
describe("写请求限流（site.market 上限）", () => {
    it("同一账号写得太快回 429 rate_limited，等待时间在一分钟之内", async () => {
        const {jar} = user("quinn");
        // 对齐的时间窗里至多跨一次边界：两个窗口加起来放行 120 次，第 121 次一定被挡。
        let limited: MarketResponse | undefined;
        for (let attempt = 0; attempt <= 120 && limited === undefined; attempt++) {
            const response = await claim(jar, "not a publisher name");
            if (response.status === 429) limited = response;
        }
        expect(limited?.body).toMatchObject({error: "rate_limited"});
        const retryAfter = Number(limited?.headers.get("Retry-After"));
        expect(retryAfter).toBeGreaterThan(0);
        expect(retryAfter).toBeLessThanOrEqual(60);
    });
});

describe("备份副本不带会话；账号侧撤权后市场不再认（site.market 失败表）", () => {
    let backup: CommandResult;
    let copy: string;
    let live: MarketResponse;
    let fromBackup: MarketResponse;
    let restored: MarketMeResponse;
    let adminBefore: MarketResponse;
    let authorBefore: MarketResponse;
    let revokedAuthor: MarketResponse;
    let revokedAdmin: MarketResponse;

    beforeAll(async () => {
        const jar = user("petra").jar;
        const claimed = await claim(jar, "pinecone");
        if (claimed.status >= 300) throw new Error(`claiming pinecone answered ${String(claimed.status)}: ${claimed.text}`);
        const registered = await register(jar, "pinecone.target", "petra/target");
        if (registered.status >= 300) throw new Error(`registering pinecone.target answered ${String(registered.status)}: ${registered.text}`);
        const oldCookie = jar.header()!;

        backup = await sandbox.run("backup", {dataDir: market.dataDir, env: {...market.env, NB_SITE_MARKET_TEST_GITHUB: undefined}});
        if (backup.exitCode !== 0) throw new Error(`backup exited ${String(backup.exitCode)}: ${backup.stderr}`);
        const latest = join(backupsDir(market.dataDir), listBackups(market.dataDir).at(-1)!);
        copy = join(latest, "market.db");
        // 本文件到这里为止都用完了主进程：停掉它，现库的文件才能原样拷走。
        await market.site.stop();
        const databases = (await readdir(market.dataDir)).filter((name) => /\.db(?:-wal)?$/u.test(name));
        const startCopy = async (marketFromBackup: boolean): Promise<SiteProcess> => {
            const dir = await sandbox.dataDir();
            for (const name of databases) if (!marketFromBackup || !name.startsWith("market.db")) await copyFile(join(market.dataDir, name), join(dir, name));
            if (marketFromBackup) await copyFile(copy, join(dir, "market.db"));
            const site = await sandbox.start({dataDir: dir, env: market.env});
            await site.ready();
            return site;
        };

        const control = await startCopy(false);
        live = await marketApi(control.url, MARKET_PATHS.me, {headers: {Cookie: oldCookie}});
        await control.stop();

        const site = await startCopy(true);
        fromBackup = await marketApi(site.url, MARKET_PATHS.me, {headers: {Cookie: oldCookie}});
        const accountJar = await market.accountLogin(site.url, "petra");
        const author = await loginToMarket(site.url, accountJar, market.client);
        restored = (await marketApi(site.url, MARKET_PATHS.me, {jar: author})).body as MarketMeResponse;

        const adminAccountJar = await market.accountLogin(site.url, market.admin.username);
        const admin = await loginToMarket(site.url, adminAccountJar, market.client);
        adminBefore = await marketApi(site.url, MARKET_PATHS.adminQueue, {jar: admin});
        authorBefore = await marketApi(site.url, MARKET_PATHS.publishers, {method: "POST", jar: author, body: {name: "sequoia"}});
        // 账号中心退出单次会话不吊销派生会话（site.oauth-provider 输出 18），这里用“管理员结束全部会话”。管理员自己放最后。
        for (const id of [user("petra").userId, market.admin.userId]) {
            const revoked = await identityRequest(site.url, identityPath.adminUserAction(id, "revoke-sessions"), {method: "POST", jar: adminAccountJar, from: nextIp()});
            if (revoked.status !== 200) throw new Error(`revoke-sessions answered ${String(revoked.status)}`);
        }
        // 管理员操作当场复核会话；作者的写操作按缓存复核（site.novels 缺省 60 秒），拨过它再试。
        revokedAdmin = await marketApi(site.url, MARKET_PATHS.adminRelease("pinecone.target"), {method: "POST", jar: admin});
        await site.advanceClock(2 * 60 * 1000);
        revokedAuthor = await marketApi(site.url, MARKET_PATHS.publishers, {method: "POST", jar: author, body: {name: "redwood"}});
    }, 60_000);

    it("备份里有完好的 market.db", () => {
        expect(backup.exitCode).toBe(0);
        expect(quickCheck(copy)).toEqual(["ok"]);
    });

    it("旧的市场会话在现库上认、在备份副本上不认；用备份副本重新登录后之前占的发布者名还在", () => {
        expect(live.status).toBe(200);
        expectFailure(fromBackup, "unauthenticated");
        expect(restored.publishers.map((publisher) => publisher.name)).toEqual(["pinecone"]);
    });

    it("账号站结束全部会话后：管理员操作立即 401，作者的写操作过了复核缓存后 401", () => {
        expect(adminBefore.status).toBe(200);
        expectOk(authorBefore);
        expectFailure(revokedAdmin, "unauthenticated");
        expectFailure(revokedAuthor, "unauthenticated");
    });
});
