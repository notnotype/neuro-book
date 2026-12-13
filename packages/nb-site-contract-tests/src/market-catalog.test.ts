/**
 * 官方插件市场的公开目录与管理区（[`site.market`](../../../docs/specs/site/market.md) 输出 22 到 37，验收场景 10 到 13）：
 * 不登录的访客读到什么与读不到什么、精选的管理、分类与标签进索引、作者与管理区的补充列表。
 *
 * 场景的动作都在各组的 `beforeAll` 里按顺序做完、把结果记下来，用例只读。只经 HTTP 与假 GitHub 说话，不读市场的实现。
 *
 * 限流用例固定 `from`，并先把进程的时钟拨到下一分钟开头：窗口按整分钟对齐，不拨的话 121 个请求可能跨过分钟边界。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";

import {
    AdminPublisherListResponse,
    CatalogCategoriesResponse,
    CatalogFeaturedResponse,
    CatalogListResponse,
    CatalogPluginDetail,
    CatalogPublisherResponse,
    DelistedPluginListResponse,
    FeaturedAdminResponse,
    HostedProblemListResponse,
    MARKET_CATEGORIES,
    MARKET_LIMITS,
    MARKET_PATHS,
    type CatalogPlugin,
    type MarketMeResponse,
} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";
import type {Static, TSchema} from "typebox";

import {startFakeGithub, type FakeGithub, type FakeRepository} from "./testing/fake-github";
import type {CookieJar} from "./testing/identity";
import {addAdmin, marketApi, marketFetch, marketReadyWhen, startMarketSite, type MarketRequest, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {moderation, restartMarket, type Moderation} from "./testing/market-moderation";
import {marketDriver, outcome, refusal, releasePackage, type MarketDriver, type Released} from "./testing/market-publishing";
import {useSiteSandbox, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("market-catalog");
const SETUP_MS = 180_000;
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;
const MINUTE_MS = 60_000;

let github: FakeGithub;

beforeAll(() => {
    github = startFakeGithub();
});

afterAll(async () => {
    await github?.close();
});

/** 一个市场站与它的两套驱动。 */
interface Stage {
    readonly market: MarketSite;
    readonly driver: MarketDriver;
    readonly mod: Moderation;
}

async function openStage(): Promise<Stage> {
    const market = await startMarketSite(sandbox, github);
    return {market, driver: marketDriver(market), mod: moderation(market)};
}

const api = (stage: Stage, path: string, init: MarketRequest = {}): Promise<MarketResponse> => marketApi(stage.market.site.url, path, init);

/** 响应是 200 且符合合同 schema 时交回正文，否则抛错（造场景用，不当断言）。 */
function read<Schema extends TSchema>(schema: Schema, response: MarketResponse): Static<Schema> {
    if (response.status !== 200 || !Value.Check(schema, response.body)) throw new Error(`answered ${String(response.status)} or an unexpected shape: ${response.text.slice(0, 600)}`);
    return response.body as Static<Schema>;
}

const idsOf = (response: MarketResponse): string[] => read(CatalogListResponse, response).items.map((item) => item.id);
const listPath = (query = ""): string => (query === "" ? MARKET_PATHS.catalogPlugins : `${MARKET_PATHS.catalogPlugins}?${query}`);

interface ReleaseSpec {
    readonly version: string;
    readonly info?: Readonly<Record<string, unknown>>;
    readonly files?: Readonly<Record<string, string>>;
}

function release(repository: FakeRepository, id: string, spec: ReleaseSpec): Released {
    return releasePackage(repository, {id, version: spec.version, ...(spec.info === undefined ? {} : {info: spec.info}), ...(spec.files === undefined ? {} : {files: spec.files})});
}

/** 在假 GitHub 上发好这些版本、登记，再批准 `approve`（缺省全部）。`approve` 给空数组时只登记。 */
async function includePlugin(
    stage: Stage,
    author: MarketUser,
    id: string,
    repositoryPath: string,
    specs: readonly ReleaseSpec[],
    approve: readonly string[] = specs.map((spec) => spec.version),
): Promise<{readonly repository: FakeRepository; readonly released: Map<string, Released>}> {
    const repository = github.repository(repositoryPath);
    const released = new Map<string, Released>();
    for (const spec of specs) released.set(spec.version, release(repository, id, spec));
    await stage.driver.register(author.jar, id, repository.path);
    // 登记后的那次检查在负载高时可能还没把每个版本都记下来；等版本都在表里再批准。
    await stage.driver.settled(author.jar, id, (detail) => detail.versions.length >= specs.length, 40_000);
    if (approve.length > 0) {
        const approval = await stage.driver.approve(id, approve);
        if (outcome(approval) !== "2xx") throw new Error(`approving ${id} answered ${outcome(approval)}`);
    }
    return {repository, released};
}

/** 简单的单版本插件：显示名、分类与标签都在包说明里。 */
const plain = (displayName: string | undefined, extra: Readonly<Record<string, unknown>> = {}, version = "1.0.0"): ReleaseSpec => ({
    version,
    info: {...(displayName === undefined ? {} : {displayName}), ...extra},
});

describe("公开目录：可见性、字段白名单与不泄漏（场景 10，输出 22 到 27）", () => {
    /** 内部字段的金丝雀：每一个都独特，公开响应里出现任何一个就是泄漏。 */
    const MARKS = {
        authorName: "canaryauthorqz",
        adminName: "marketadmin",
        banNote: "CANARY-ban-note-4471",
        partialBanNote: "CANARY-partial-ban-note-4472",
        authorWithdraw: "CANARY-author-withdraw-5528",
        adminWithdraw: "CANARY-admin-withdraw-6193",
        galleryWithdraw: "CANARY-gamma-withdraw-6194",
        reject: "CANARY-reject-reason-7204",
        delist: "CANARY-delist-reason-8315",
        failedName: "CANARY-failed-displayname-9426",
        failedDescription: "CANARY-failed-description-1537",
        escapePath: "CANARY-escape-path-2648",
        pendingName: "CANARY-pending-displayname-3759",
        contribKey: "canaryContribKey4860",
        extra: "CANARY-extra-5971",
    } as const;

    const A = "pine.alpha";
    const B = "pine.beta";
    const C = "pine.gamma";
    const E = "pine.echo";
    const F = "pine.lone";

    /** 公开响应与它应当符合的合同 schema。 */
    const checks: {readonly label: string; readonly schema: TSchema; readonly response: MarketResponse}[] = [];

    interface Snapshot {
        readonly list: MarketResponse;
        readonly detail: MarketResponse;
        readonly publisher: MarketResponse;
        readonly featured: MarketResponse;
        readonly categories: MarketResponse;
    }

    let stage: Stage;
    let author: MarketUser;
    let released: Map<string, Released>;
    let publisherSince: string;
    let empty: Snapshot;
    let baseline: Snapshot;
    let asAdmin: Snapshot;
    let hidden: Record<string, MarketResponse>;
    let afterWithdrawals: Snapshot;
    let partialBan: Snapshot;
    let partialBanAt: string;
    let wholeBan: Snapshot;
    let wholeBanAt: string;
    let restored: Snapshot;
    let internal: {readonly alpha: string; readonly echo: string; readonly gamma: string; readonly bans: string; readonly delisted: string};

    async function snapshot(label: string, jar?: CookieJar): Promise<Snapshot> {
        const init: MarketRequest = jar === undefined ? {} : {jar};
        const taken: Snapshot = {
            list: await api(stage, MARKET_PATHS.catalogPlugins, init),
            detail: await api(stage, MARKET_PATHS.catalogPlugin(A), init),
            publisher: await api(stage, MARKET_PATHS.catalogPublisher("pine"), init),
            featured: await api(stage, MARKET_PATHS.catalogFeatured, init),
            categories: await api(stage, MARKET_PATHS.catalogCategories, init),
        };
        const schemas: Record<keyof Snapshot, TSchema> = {
            list: CatalogListResponse,
            detail: CatalogPluginDetail,
            publisher: CatalogPublisherResponse,
            featured: CatalogFeaturedResponse,
            categories: CatalogCategoriesResponse,
        };
        for (const key of Object.keys(taken) as (keyof Snapshot)[]) {
            if (taken[key].status === 200) checks.push({label: `${label} ${key}`, schema: schemas[key], response: taken[key]});
        }
        return taken;
    }

    const alphaInfo = (name: string): Record<string, unknown> => ({
        displayName: name,
        description: `${name} description`,
        license: "MIT",
        repository: "https://github.com/other/place",
        categories: ["writing", "nope"],
        keywords: ["Fantasy", "fantasy", "世界观"],
        contributes: {serverCode: true, browserCode: false, agentTools: 2, views: 1, skills: 0, profiles: 0, botPresets: 3, [MARKS.contribKey]: 9},
        extra: {note: MARKS.extra},
    });

    beforeAll(async () => {
        stage = await openStage();
        author = await stage.driver.author(MARKS.authorName, "pine");
        publisherSince = (await stage.mod.me(author.jar)).publishers.find((publisher) => publisher.name === "pine")!.createdAt;
        empty = await snapshot("empty");

        // A：四个可装版本（semver 与字符串序不同：1.10.0 比 1.2.0 高），一个检查不通过的版本把显示名与说明都带上金丝雀，一个包里路径越界的版本。
        const alpha = await includePlugin(
            stage,
            author,
            A,
            "pine/alpha",
            [
                {version: "0.9.0", info: alphaInfo("Alpha Zero")},
                {version: "1.0.0", info: alphaInfo("Alpha One")},
                {version: "1.2.0", info: alphaInfo("Alpha Two")},
                {version: "1.10.0", info: alphaInfo("Alpha Ten")},
                {version: "1.5.0", info: {sha256: "0".repeat(64), displayName: MARKS.failedName, description: MARKS.failedDescription, extra: {note: MARKS.failedDescription}}},
                {version: "1.6.0", files: {[`../${MARKS.escapePath}/x.txt`]: "x"}, info: {displayName: MARKS.failedName}},
            ],
            ["0.9.0", "1.0.0", "1.2.0", "1.10.0"],
        );
        released = alpha.released;
        // B：只有待批准的版本，显示名带金丝雀。
        await includePlugin(stage, author, B, "pine/beta", [plain(MARKS.pendingName)], []);
        // C：已收录后下架。
        await includePlugin(stage, author, C, "pine/gamma", [plain("Gamma One"), plain("Gamma Two", {}, "1.1.0")]);
        // E：待批准的版本被拒绝。F：登记了但没验证过。
        await includePlugin(stage, author, E, "pine/echo", [plain("Echo")], []);
        const loneRepository = github.repository("pine/lone");
        release(loneRepository, "pine.someone", {version: "1.0.0"});
        await stage.driver.register(author.jar, F, loneRepository.path);

        const withdrawnGamma = await stage.mod.withdraw(author.jar, C, "1.0.0", MARKS.galleryWithdraw);
        const delisted = await stage.mod.delist(author.jar, C, MARKS.delist);
        const rejected = await stage.driver.reject(E, "1.0.0", MARKS.reject);
        for (const response of [withdrawnGamma, delisted, rejected]) if (outcome(response) !== "2xx") throw new Error(`a setup operation answered ${outcome(response)}`);

        const featured = await api(stage, MARKET_PATHS.adminFeatured, {method: "PUT", jar: stage.market.admin.jar, body: {revision: 0, items: [{pluginId: A, note: "首页推荐"}]}});
        if (outcome(featured) !== "2xx") throw new Error(`featuring ${A} answered ${outcome(featured)}`);

        baseline = await snapshot("baseline");
        asAdmin = await snapshot("as admin", stage.market.admin.jar);
        hidden = {};
        for (const id of [B, C, E, F]) hidden[id] = await api(stage, MARKET_PATHS.catalogPlugin(id));

        // 撤下：作者撤最低版本，管理员撤最高版本。
        const byAuthor = await stage.mod.withdraw(author.jar, A, "0.9.0", MARKS.authorWithdraw);
        const byAdmin = await stage.mod.adminWithdraw(A, "1.10.0", MARKS.adminWithdraw);
        for (const response of [byAuthor, byAdmin]) if (outcome(response) !== "2xx") throw new Error(`withdrawing answered ${outcome(response)}`);
        afterWithdrawals = await snapshot("after withdrawals");

        // 封禁一个版本。
        const partial = await stage.mod.ban({id: A, versions: "1.2.0", reason: "公开理由-部分", note: MARKS.partialBanNote});
        if (outcome(partial) !== "2xx") throw new Error(`banning 1.2.0 answered ${outcome(partial)}`);
        partialBanAt = (await stage.mod.bans()).find((ban) => ban.pluginId === A && ban.versions === "1.2.0")!.at;
        partialBan = await snapshot("partial ban");
        await stage.mod.revokeBan(await stage.mod.activeBanId(A), "撤销部分封禁");

        // 封禁整个插件，再撤销。
        const whole = await stage.mod.ban({id: A, versions: "*", reason: "公开理由-全部", note: MARKS.banNote});
        if (outcome(whole) !== "2xx") throw new Error(`banning * answered ${outcome(whole)}`);
        wholeBanAt = (await stage.mod.bans()).find((ban) => ban.pluginId === A && ban.versions === "*")!.at;
        wholeBan = await snapshot("whole ban");
        const banList = await stage.mod.bans();
        const revoked = await stage.mod.revokeBan(await stage.mod.activeBanId(A), "撤销整个封禁");
        if (outcome(revoked) !== "2xx") throw new Error(`revoking answered ${outcome(revoked)}`);
        restored = await snapshot("restored");

        // 金丝雀真的在内部接口里：不然“公开响应里没有”什么也证明不了。
        const text = async (path: string, jar: CookieJar): Promise<string> => (await api(stage, path, {jar})).text;
        internal = {
            alpha: await text(MARKET_PATHS.plugin(A), author.jar),
            echo: await text(MARKET_PATHS.plugin(E), author.jar),
            gamma: await text(MARKET_PATHS.plugin(C), author.jar),
            bans: JSON.stringify(banList),
            delisted: await text(MARKET_PATHS.adminDelistedPlugins, stage.market.admin.jar),
        };
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    const detailOf = (taken: Snapshot) => read(CatalogPluginDetail, taken.detail);
    const itemsOf = (taken: Snapshot) => read(CatalogListResponse, taken.list).items;

    it("没有可见插件时：列表与精选为空，分类计数全是 0 且按分类表的顺序，详情与按发布者列都是 404 not_found", () => {
        expect(read(CatalogListResponse, empty.list)).toEqual({items: [], total: 0, page: 1, pageSize: 24});
        expect(read(CatalogFeaturedResponse, empty.featured)).toEqual({items: []});
        expect(read(CatalogCategoriesResponse, empty.categories).items).toEqual(MARKET_CATEGORIES.map((category) => ({id: category.id, count: 0})));
        expect(outcome(empty.detail)).toBe(refusal("not_found"));
        expect(outcome(empty.publisher)).toBe(refusal("not_found"));
    });

    it("每个公开响应都符合合同 schema（严格对象：多出来的键过不了）", () => {
        expect(checks.length).toBeGreaterThanOrEqual(25);
        for (const {label, schema, response} of checks) {
            expect({label, errors: [...Value.Errors(schema, response.body)].map((error) => `${error.instancePath} ${error.message}`)}).toEqual({label, errors: []});
        }
    });

    it("只有 A 公开可见：列表、按发布者列、精选里都只有它；B、C、E、F 的详情是 404 not_found", () => {
        expect(idsOf(baseline.list)).toEqual([A]);
        expect(read(CatalogListResponse, baseline.list).total).toBe(1);
        expect(read(CatalogPublisherResponse, baseline.publisher).items.map((item) => item.id)).toEqual([A]);
        expect(read(CatalogFeaturedResponse, baseline.featured).items.map((item) => item.id)).toEqual([A]);
        expect(read(CatalogCategoriesResponse, baseline.categories).items.find((item) => item.id === "writing")?.count).toBe(1);
        for (const id of [B, C, E, F]) expect({id, outcome: outcome(hidden[id]!)}).toEqual({id, outcome: refusal("not_found")});
    });

    it("列表项只给白名单字段：代表版本是 semver 最高的可装版本，仓库是钉住的来源，贡献摘要只有定义过的计数", () => {
        const [item] = itemsOf(baseline);
        expect(item).toEqual({
            id: A,
            publisher: "pine",
            displayName: "Alpha Ten",
            description: "Alpha Ten description",
            license: "MIT",
            categories: ["writing"],
            keywords: ["fantasy", "世界观"],
            repository: "https://github.com/pine/alpha",
            version: "1.10.0",
            engines: ">=0.1.0",
            hostFeatures: [],
            contributes: {serverCode: true, browserCode: false, agentTools: 2, views: 1, skills: 0, profiles: 0, botPresets: 3},
            firstIncludedAt: expect.stringMatching(RFC3339_UTC),
            updatedAt: expect.stringMatching(RFC3339_UTC),
        } satisfies CatalogPlugin | Record<string, unknown>);
    });

    it("按发布者列：响应带 publisher 的名字与占下它的时刻；名字按原样比较，大小写不同、写法不对、不存在的都是 404", async () => {
        expect(read(CatalogPublisherResponse, baseline.publisher)).toMatchObject({publisher: {name: "pine", since: publisherSince}, total: 1, page: 1, pageSize: 24});
        for (const name of ["Pine", "pine-", "no-such-publisher", "9pine", "pine%2Falpha"]) {
            expect({name, outcome: outcome(await api(stage, MARKET_PATHS.catalogPublisher(name)))}).toEqual({name, outcome: refusal("not_found")});
        }
    });

    it("单插件详情：安装写法、可装、版本总数与按 semver 从高到低的公开版本；检查不通过的版本不在其中", () => {
        const detail = detailOf(baseline);
        expect(detail).toMatchObject({id: A, install: `official:${A}`, installable: true, versionsTotal: 4, version: "1.10.0", displayName: "Alpha Ten"});
        expect(detail.versions.map((version) => version.version)).toEqual(["1.10.0", "1.2.0", "1.0.0", "0.9.0"]);
        for (const version of detail.versions) {
            const built = released.get(version.version)!;
            expect(version).toEqual({
                version: version.version,
                state: "included",
                engines: ">=0.1.0",
                hostFeatures: [],
                contributes: {serverCode: true, browserCode: false, agentTools: 2, views: 1, skills: 0, profiles: 0, botPresets: 3},
                sha256: built.package.sha256,
                size: built.package.bytes.byteLength,
                includedAt: expect.stringMatching(RFC3339_UTC),
                source: "pine/alpha",
                bans: [],
            });
        }
        expect(detail.firstIncludedAt).toBe(itemsOf(baseline)[0]!.firstIncludedAt);
    });

    it("带着会话来访按匿名处理：五个公开接口的响应与匿名的逐字节相同", () => {
        for (const key of ["list", "detail", "publisher", "featured", "categories"] as const) expect({key, text: asAdmin[key].text}).toEqual({key, text: baseline[key].text});
    });

    it("作者撤下最低版本、管理员撤下最高版本后：详情里它们是 withdrawn、代表版本换成次高的可装版本，列表的版本号随之换，撤下的理由不给", () => {
        const detail = detailOf(afterWithdrawals);
        expect(detail).toMatchObject({version: "1.2.0", displayName: "Alpha Two", installable: true, versionsTotal: 4});
        expect(detail.versions.map((version) => [version.version, version.state])).toEqual([
            ["1.10.0", "withdrawn"],
            ["1.2.0", "included"],
            ["1.0.0", "included"],
            ["0.9.0", "withdrawn"],
        ]);
        expect(itemsOf(afterWithdrawals)[0]).toMatchObject({id: A, version: "1.2.0", displayName: "Alpha Two"});
        expect(read(CatalogFeaturedResponse, afterWithdrawals.featured).items[0]).toMatchObject({id: A, version: "1.2.0", note: "首页推荐"});
    });

    it("封禁一个版本：插件仍公开可见，代表版本换成没被封的最高版本，被封的版本带着封禁的范围、公开理由与时刻（没有内部备注）", () => {
        const detail = detailOf(partialBan);
        expect(detail).toMatchObject({version: "1.0.0", displayName: "Alpha One", installable: true});
        expect(Object.fromEntries(detail.versions.map((version) => [version.version, version.bans]))).toEqual({
            "1.10.0": [],
            "1.2.0": [{versions: "1.2.0", reason: "公开理由-部分", at: partialBanAt}],
            "1.0.0": [],
            "0.9.0": [],
        });
        expect(idsOf(partialBan.list)).toEqual([A]);
    });

    it("用 * 封禁整个插件：从列表、按发布者列、分类计数与精选里消失；详情仍可读、installable 为假，每个版本都带这条封禁，代表版本是最高的已收录版本", () => {
        expect(read(CatalogListResponse, wholeBan.list)).toEqual({items: [], total: 0, page: 1, pageSize: 24});
        expect(outcome(wholeBan.publisher)).toBe(refusal("not_found"));
        expect(read(CatalogFeaturedResponse, wholeBan.featured)).toEqual({items: []});
        expect(read(CatalogCategoriesResponse, wholeBan.categories).items.every((item) => item.count === 0)).toBe(true);
        const detail = detailOf(wholeBan);
        expect(detail).toMatchObject({id: A, installable: false, version: "1.2.0", displayName: "Alpha Two", versionsTotal: 4});
        expect(detail.versions.map((version) => version.version)).toEqual(["1.10.0", "1.2.0", "1.0.0", "0.9.0"]);
        for (const version of detail.versions) expect({version: version.version, bans: version.bans}).toEqual({version: version.version, bans: [{versions: "*", reason: "公开理由-全部", at: wholeBanAt}]});
        expect(detail.updatedAt).toMatch(RFC3339_UTC);
    });

    it("撤销封禁后 A 回到列表、按发布者列、分类计数与精选（精选表没被改过）", () => {
        expect(idsOf(restored.list)).toEqual([A]);
        expect(read(CatalogPublisherResponse, restored.publisher).items.map((item) => item.id)).toEqual([A]);
        expect(read(CatalogFeaturedResponse, restored.featured).items.map((item) => item.id)).toEqual([A]);
        expect(read(CatalogCategoriesResponse, restored.categories).items.find((item) => item.id === "writing")?.count).toBe(1);
        expect(detailOf(restored)).toMatchObject({installable: true, version: "1.2.0"});
        for (const version of detailOf(restored).versions) expect(version.bans).toEqual([]);
    });

    it("金丝雀确实存在于作者与管理员能读到的接口里（否则下一条什么也证明不了）", () => {
        expect(internal.alpha).toContain(MARKS.authorWithdraw);
        expect(internal.alpha).toContain(MARKS.adminWithdraw);
        expect(internal.alpha).toContain('"check_failed"');
        expect(internal.gamma).toContain(MARKS.galleryWithdraw);
        expect(internal.echo).toContain(MARKS.reject);
        expect(internal.bans).toContain(MARKS.banNote);
        expect(internal.bans).toContain(MARKS.partialBanNote);
        expect(internal.delisted).toContain(MARKS.delist);
    });

    it("五个公开接口在每个阶段的响应里，一个内部标记都没有（作者与管理员的用户名、封禁的内部备注、撤下与拒绝与下架的理由、检查不通过的版本、待批准版本的显示名、包说明里多出的贡献摘要键与 extra）", () => {
        const body = [...checks.map((entry) => entry.response.text), ...Object.values(hidden).map((response) => response.text)].join("\n");
        expect(body.length).toBeGreaterThan(5_000);
        for (const [name, mark] of Object.entries(MARKS)) expect({name, leaked: body.includes(mark)}).toEqual({name, leaked: false});
        // 登记时填的仓库写法与数字仓库 id 也不在其中。
        expect(body).not.toContain("other/place");
        expect(body).not.toMatch(/"repoId"|"decisionReason"|"withdrawnReason"|"findings"|"failure"|"note":\s*"CANARY/u);
    });
});

describe("公开目录：筛选、排序、翻页与搜索词（场景 10，输出 23）", () => {
    let stage: Stage;
    let authorOak: MarketUser;
    const results = new Map<string, MarketResponse>();

    /** 这一组固定的数据：先后批准的顺序就是 first-included 的顺序。 */
    const catalogue: readonly {readonly id: string; readonly path: string; readonly name: string | undefined; readonly info: Readonly<Record<string, unknown>>}[] = [
        {id: "oak.cloud", path: "oak/cloud", name: "Cloud", info: {description: "reflects the moon light"}},
        {id: "oak.moon", path: "oak/moon", name: "Moon", info: {description: "alpha tools", categories: ["writing"], keywords: ["fantasy"]}},
        {id: "oak.moonlight", path: "oak/moonlight", name: "Moonlight Pro", info: {description: "other", categories: ["writing", "review"], keywords: ["poetry"]}},
        {id: "oak.river", path: "oak/river", name: "River of Moon", info: {description: "r", categories: ["review"], keywords: ["rivers"]}},
        {id: "oak.star", path: "oak/star", name: "Star", info: {description: "s", categories: ["plotting"], keywords: ["moon-phase"]}},
        {id: "oak.zed", path: "oak/zed", name: "Zed", info: {description: "z", categories: ["models"]}},
        {id: "oak.noname", path: "oak/noname", name: undefined, info: {categories: ["other"]}},
        {id: "ash.apple", path: "ash/apple", name: "apple", info: {description: "fruit", categories: ["writing"], keywords: ["fantasy", "fruit"]}},
    ];

    const query = async (key: string, text: string): Promise<void> => {
        results.set(key, await api(stage, listPath(text)));
    };
    const ids = (key: string): string[] => idsOf(results.get(key)!);

    beforeAll(async () => {
        stage = await openStage();
        authorOak = await stage.driver.author("olivia", "oak");
        const authorAsh = await stage.driver.author("asha", "ash");
        for (const entry of catalogue) {
            await includePlugin(stage, entry.id.startsWith("oak.") ? authorOak : authorAsh, entry.id, entry.path, [plain(entry.name, entry.info)]);
            await stage.market.site.advanceClock(1_000);
        }
        // oak.cloud 最先收录，现在发新版本：updated 排最前，first-included 排最后。
        release(github.repository("oak/cloud"), "oak.cloud", plain("Cloud", {description: "reflects the moon light"}, "1.1.0"));
        await stage.driver.pollPlugin(authorOak.jar, "oak.cloud");

        for (const [key, text] of [
            ["default", ""],
            ["updated", "sort=updated"],
            ["first", "sort=first-included"],
            ["name", "sort=name"],
            ["relevance without q", "sort=relevance"],
            ["moon", "q=moon"],
            ["moon padded", `q=${encodeURIComponent("  MOON  ")}`],
            ["oak", "q=oak"],
            ["moon by updated", "q=moon&sort=updated"],
            ["apple upper", "q=APPLE"],
            ["blank q", `q=${encodeURIComponent("   ")}`],
            ["writing", "category=writing"],
            ["blank category", `category=${encodeURIComponent("  ")}`],
            ["fantasy", "tag=fantasy"],
            ["Fantasy padded", `tag=${encodeURIComponent(" Fantasy ")}`],
            ["writing fantasy", "category=writing&tag=fantasy"],
            ["moon review", "q=moon&category=review"],
            ["moon none", "q=moon&category=models"],
            ["q 64", `q=${encodeURIComponent("𠮷".repeat(64))}`],
            ["page 1 of 3", "pageSize=3"],
            ["page 2 of 3", "pageSize=3&page=2"],
            ["page 3 of 3", "pageSize=3&page=3"],
            ["page 4 of 3", "pageSize=3&page=4"],
            ["page 48", "pageSize=48"],
            ["page 1 small", "pageSize=1"],
            ["page huge", "page=999999"],
            ["q 65", `q=${encodeURIComponent("𠮷".repeat(65))}`],
            ["bad category", "category=nope"],
            ["category case", "category=Writing"],
            ["bad tag", `tag=${encodeURIComponent("world building")}`],
            ["bad tag symbol", `tag=${encodeURIComponent("C++")}`],
            ["bad sort", "sort=popular"],
            ["page 0", "page=0"],
            ["page word", "page=abc"],
            ["page negative", "page=-1"],
            ["pageSize 0", "pageSize=0"],
            ["pageSize 49", "pageSize=49"],
            ["unknown parameter", "colour=red"],
        ] as const) {
            await query(key, text);
        }
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    const approvalOrder = catalogue.map((entry) => entry.id);

    it("不带参数：全部公开可见的插件，按最近更新从新到旧（新版本的 oak.cloud 在最前）；sort=updated 与它相同，没有 q 时 relevance 等同 updated", () => {
        const expected = ["oak.cloud", "ash.apple", "oak.noname", "oak.zed", "oak.star", "oak.river", "oak.moonlight", "oak.moon"];
        expect(ids("default")).toEqual(expected);
        expect(read(CatalogListResponse, results.get("default")!)).toMatchObject({total: 8, page: 1, pageSize: 24});
        expect(ids("updated")).toEqual(expected);
        expect(ids("relevance without q")).toEqual(expected);
    });

    it("sort=first-included：按首次收录从新到旧；oak.cloud 发了新版本也不改它的首次收录时刻", () => {
        expect(ids("first")).toEqual([...approvalOrder].reverse());
        const items = read(CatalogListResponse, results.get("first")!).items;
        for (let index = 1; index < items.length; index++) expect(Date.parse(items[index - 1]!.firstIncludedAt)).toBeGreaterThan(Date.parse(items[index]!.firstIncludedAt));
        const cloud = items.find((item) => item.id === "oak.cloud")!;
        expect(Date.parse(cloud.updatedAt)).toBeGreaterThan(Date.parse(cloud.firstIncludedAt));
    });

    it("sort=name：按显示名（没有时用 id）不分大小写的码位升序", () => {
        expect(ids("name")).toEqual(["ash.apple", "oak.cloud", "oak.moon", "oak.moonlight", "oak.noname", "oak.river", "oak.star", "oak.zed"]);
    });

    it("q 搜索：id 或显示名完全相同、前缀、含有、标签里含有、说明里含有依次排前后；不分大小写、去掉首尾空白；同档按 id", () => {
        expect(ids("moon")).toEqual(["oak.moon", "oak.moonlight", "oak.river", "oak.star", "oak.cloud"]);
        expect(read(CatalogListResponse, results.get("moon")!).total).toBe(5);
        expect(ids("moon padded")).toEqual(ids("moon"));
        expect(ids("oak")).toEqual(["oak.cloud", "oak.moon", "oak.moonlight", "oak.noname", "oak.river", "oak.star", "oak.zed"]);
        expect(ids("apple upper")).toEqual(["ash.apple"]);
    });

    it("q 与 sort=updated 同给时按排序走，不按相关度", () => {
        expect(ids("moon by updated")).toEqual(["oak.cloud", "oak.star", "oak.river", "oak.moonlight", "oak.moon"]);
    });

    it("q、category、tag 去掉首尾空白后为空的，与没给一样", () => {
        expect(ids("blank q")).toEqual(ids("default"));
        expect(ids("blank category")).toEqual(ids("default"));
    });

    it("category 与 tag 按分类里有它、标签规范化后相等来筛，几个条件取交集", () => {
        expect(ids("writing")).toEqual(["ash.apple", "oak.moonlight", "oak.moon"]);
        expect(ids("fantasy")).toEqual(["ash.apple", "oak.moon"]);
        expect(ids("Fantasy padded")).toEqual(["ash.apple", "oak.moon"]);
        expect(ids("writing fantasy")).toEqual(["ash.apple", "oak.moon"]);
        expect(ids("moon review")).toEqual(["oak.moonlight", "oak.river"]);
        expect(read(CatalogListResponse, results.get("moon none")!)).toEqual({items: [], total: 0, page: 1, pageSize: 24});
    });

    it("搜索词的上限按 Unicode 码位计：64 个码位（128 个 UTF-16 单元）可以，65 个是 400 bad_request", () => {
        expect(results.get("q 64")!.status).toBe(200);
        expect(outcome(results.get("q 65")!)).toBe(refusal("bad_request"));
    });

    it("翻页：每页 pageSize 条、total 是符合条件的总数，几页合起来不重不漏；超过最后一页时 items 为空、total 照给", () => {
        const pages = ["page 1 of 3", "page 2 of 3", "page 3 of 3"].map((key) => read(CatalogListResponse, results.get(key)!));
        expect(pages.map((page) => [page.items.length, page.total, page.page, page.pageSize])).toEqual([
            [3, 8, 1, 3],
            [3, 8, 2, 3],
            [2, 8, 3, 3],
        ]);
        expect(pages.flatMap((page) => page.items.map((item) => item.id))).toEqual(ids("default"));
        expect(read(CatalogListResponse, results.get("page 4 of 3")!)).toEqual({items: [], total: 8, page: 4, pageSize: 3});
        expect(read(CatalogListResponse, results.get("page huge")!)).toMatchObject({items: [], total: 8, page: 999_999});
        expect(read(CatalogListResponse, results.get("page 48")!)).toMatchObject({pageSize: 48, total: 8});
        expect(read(CatalogListResponse, results.get("page 1 small")!).items).toHaveLength(1);
    });

    it("写法不对的参数一律 400 bad_request：不在表里的分类、不合写法的标签、不认识的排序、越界或不是数字的页码与页大小、多余的参数", () => {
        for (const key of ["bad category", "category case", "bad tag", "bad tag symbol", "bad sort", "page 0", "page word", "page negative", "pageSize 0", "pageSize 49", "unknown parameter"]) {
            expect({key, outcome: outcome(results.get(key)!)}).toEqual({key, outcome: refusal("bad_request")});
        }
    });

    it("按发布者列：参数与响应同列表，只列这个发布者名下的插件", async () => {
        const all = read(CatalogPublisherResponse, await api(stage, MARKET_PATHS.catalogPublisher("oak")));
        expect(all.items.map((item) => item.id)).toEqual(["oak.cloud", "oak.noname", "oak.zed", "oak.star", "oak.river", "oak.moonlight", "oak.moon"]);
        expect(all.publisher.name).toBe("oak");
        const named = read(CatalogPublisherResponse, await api(stage, `${MARKET_PATHS.catalogPublisher("oak")}?q=moon&sort=name&pageSize=2&page=2`));
        expect({total: named.total, page: named.page, pageSize: named.pageSize, ids: named.items.map((item) => item.id)}).toEqual({total: 5, page: 2, pageSize: 2, ids: ["oak.moonlight", "oak.river"]});
        expect(outcome(await api(stage, `${MARKET_PATHS.catalogPublisher("oak")}?sort=popular`))).toBe(refusal("bad_request"));
        const other = read(CatalogPublisherResponse, await api(stage, MARKET_PATHS.catalogPublisher("ash")));
        expect(other.items.map((item) => item.id)).toEqual(["ash.apple"]);
    });

    it("分类计数：按分类表的顺序给出每个分类下的公开可见插件数，0 个的也给", async () => {
        const counts = read(CatalogCategoriesResponse, await api(stage, MARKET_PATHS.catalogCategories)).items;
        expect(counts.map((item) => item.id)).toEqual(MARKET_CATEGORIES.map((category) => category.id));
        expect(Object.fromEntries(counts.filter((item) => item.count > 0).map((item) => [item.id, item.count]))).toEqual({writing: 3, review: 2, plotting: 1, models: 1, other: 1});
    });
});

describe("公开目录：限流与缓存头（输出 29）", () => {
    let stage: Stage;
    let site: SiteProcess;

    /** 把进程的时钟拨到下一分钟的开头；返回拨过之后的当前时间。 */
    async function toNextMinute(): Promise<number> {
        const now = await site.advanceClock(1);
        return site.advanceClock(MINUTE_MS - (now % MINUTE_MS));
    }

    const limitHealth = async (match: (value: {readonly rejected: number; readonly sources: number}) => boolean): Promise<{readonly rejected: number; readonly sources: number}> => {
        const ready = await marketReadyWhen(site, (value) => {
            const limit = value.details?.catalogRateLimit as {rejected?: number; sources?: number} | undefined;
            return limit !== undefined && typeof limit.rejected === "number" && typeof limit.sources === "number" && match({rejected: limit.rejected, sources: limit.sources});
        });
        const limit = ready.details?.catalogRateLimit as {rejected: number; sources: number};
        return {rejected: limit.rejected, sources: limit.sources};
    };

    /** 轮流请求五个公开接口里的几个：限流是它们合计。 */
    const paths = (): readonly string[] => [
        MARKET_PATHS.catalogCategories,
        MARKET_PATHS.catalogFeatured,
        MARKET_PATHS.catalogPlugins,
        MARKET_PATHS.catalogPlugin("lime.tool"),
        MARKET_PATHS.catalogPublisher("lime"),
    ];
    const ask = (index: number, from: string): Promise<MarketResponse> => marketFetch(site.url, `/api/market/v1${paths()[index % paths().length]!}`, {from});

    let burst: MarketResponse[];
    let again: MarketResponse;
    let publicFiles: MarketResponse[];
    let otherAddress: MarketResponse;
    let afterBurst: {readonly rejected: number; readonly sources: number};
    let nextMinute: MarketResponse;
    let nextMinuteHealth: {readonly rejected: number; readonly sources: number};
    let v6: MarketResponse[];
    let v6Rejected: MarketResponse;
    let v6Other: MarketResponse;
    let v6Health: {readonly rejected: number; readonly sources: number};
    let unreadable: MarketResponse[];
    let unreadableBefore: {readonly rejected: number; readonly sources: number};
    let unreadableAfter: {readonly rejected: number; readonly sources: number};
    let headers: Record<string, MarketResponse>;

    beforeAll(async () => {
        stage = await openStage();
        site = stage.market.site;
        const author = await stage.driver.author("lena", "lime");
        await includePlugin(stage, author, "lime.tool", "lime/tool", [plain("Lime Tool")]);

        // 同一个 IPv4：第 120 个过、第 121 个 rate_limited；对外文件与 /meta 不受这个限流。
        await toNextMinute();
        const from = "203.0.113.7";
        burst = [];
        for (let index = 0; index < 121; index++) burst.push(await ask(index, from));
        again = await ask(0, from);
        publicFiles = [await marketFetch(site.url, "/nbook-marketplace.json", {from}), await marketFetch(site.url, "/nbook-marketplace.json.sig", {from}), await marketFetch(site.url, `/api/market/v1${MARKET_PATHS.meta}`, {from})];
        otherAddress = await ask(0, "203.0.113.8");
        afterBurst = await limitHealth((value) => value.rejected >= 2);

        // 下一分钟额度重新算：拨过去之后第一个请求又过，计数也从头算。
        await toNextMinute();
        nextMinute = await ask(0, from);
        nextMinuteHealth = await limitHealth((value) => value.rejected === 0 && value.sources === 1);

        // IPv6：同一个 /64 下的地址合计。
        await toNextMinute();
        v6 = [];
        for (let index = 0; index < 120; index++) v6.push(await ask(index, index % 2 === 0 ? "2001:db8:1:2:aaaa::1" : "2001:db8:1:2:bbbb::2"));
        v6Rejected = await ask(0, "2001:db8:1:2::3");
        v6Other = await ask(0, "2001:db8:1:3::1");
        v6Health = await limitHealth((value) => value.rejected >= 1);

        // 取不到来源地址的请求：不计数、不拦。
        await toNextMinute();
        unreadableBefore = await limitHealth(() => true);
        unreadable = [];
        for (let index = 0; index < 130; index++) unreadable.push(await ask(index, "not-an-ip"));
        unreadableAfter = await limitHealth(() => true);

        // 缓存头：每个来源地址都是新的，不吃额度。
        headers = {
            list: await marketApi(site.url, MARKET_PATHS.catalogPlugins),
            detail: await marketApi(site.url, MARKET_PATHS.catalogPlugin("lime.tool")),
            publisher: await marketApi(site.url, MARKET_PATHS.catalogPublisher("lime")),
            featured: await marketApi(site.url, MARKET_PATHS.catalogFeatured),
            categories: await marketApi(site.url, MARKET_PATHS.catalogCategories),
            missingDetail: await marketApi(site.url, MARKET_PATHS.catalogPlugin("lime.nothing")),
            missingPublisher: await marketApi(site.url, MARKET_PATHS.catalogPublisher("nobody")),
            badList: await marketApi(site.url, listPath("sort=popular")),
            badPage: await marketApi(site.url, listPath("page=0")),
        };
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    it("同一个 IPv4 每分钟前 120 个请求过（五个接口合计），第 121 个回 429 rate_limited，带 Retry-After 与 no-store；同一分钟里后面的仍被拒，别的地址不受影响", () => {
        expect(burst.slice(0, 120).map((response) => response.status)).toEqual(Array.from({length: 120}, () => 200));
        expect(outcome(burst[120]!)).toBe(refusal("rate_limited"));
        const retryAfter = Number(burst[120]!.headers.get("retry-after"));
        expect(Number.isInteger(retryAfter)).toBe(true);
        expect(retryAfter).toBeGreaterThanOrEqual(1);
        expect(retryAfter).toBeLessThanOrEqual(60);
        expect(burst[120]!.headers.get("cache-control")).toContain("no-store");
        expect(outcome(again)).toBe(refusal("rate_limited"));
        expect(otherAddress.status).toBe(200);
    });

    it("对外文件（索引、签名文件）与 /meta 不受这个限流：同一个地址被拒之后它们照常回 200", () => {
        expect(publicFiles.map((response) => response.status)).toEqual([200, 200, 200]);
    });

    it("健康检查的 details.market.catalogRateLimit 给当前窗口里被拒的次数与记着的来源数，不带地址", async () => {
        expect(afterBurst).toEqual({rejected: 2, sources: 2});
        const ready = await marketReadyWhen(site, () => true);
        expect(JSON.stringify(ready.details?.catalogRateLimit)).not.toContain("203.0.113");
        expect(Object.keys(ready.details?.catalogRateLimit as object).sort()).toEqual(["rejected", "sources"]);
    });

    it("窗口按整分钟对齐：拨到下一分钟，同一个地址的请求又过，计数也从头算", () => {
        expect(nextMinute.status).toBe(200);
        expect(nextMinuteHealth).toEqual({rejected: 0, sources: 1});
    });

    it("IPv6 按 /64 合并计数：同一个 /64 下两个地址合计 120 个过，同前缀的第三个地址被拒，别的 /64 照常", () => {
        expect(v6.map((response) => response.status)).toEqual(Array.from({length: 120}, () => 200));
        expect(outcome(v6Rejected)).toBe(refusal("rate_limited"));
        expect(v6Other.status).toBe(200);
        expect(v6Health).toEqual({rejected: 1, sources: 2});
    });

    it("取不到来源地址（X-Forwarded-For 的一跳不是合法地址）的请求不计数、不拦：连发 130 个都过，记着的来源数不变", () => {
        expect(unreadable.map((response) => response.status)).toEqual(Array.from({length: 130}, () => 200));
        expect(unreadableAfter).toEqual(unreadableBefore);
    });

    it("200 响应带 Cache-Control: public, max-age=60", () => {
        for (const key of ["list", "detail", "publisher", "featured", "categories"]) expect({key, status: headers[key]!.status, cache: headers[key]!.headers.get("cache-control")}).toEqual({key, status: 200, cache: "public, max-age=60"});
    });

    it("错误响应（not_found、bad_request）带 no-store，免得共享缓存存下它们", () => {
        expect(outcome(headers.missingDetail!)).toBe(refusal("not_found"));
        expect(outcome(headers.missingPublisher!)).toBe(refusal("not_found"));
        expect(outcome(headers.badList!)).toBe(refusal("bad_request"));
        expect(outcome(headers.badPage!)).toBe(refusal("bad_request"));
        for (const key of ["missingDetail", "missingPublisher", "badList", "badPage"]) expect({key, cache: headers[key]!.headers.get("cache-control")}).toEqual({key, cache: expect.stringContaining("no-store")});
    });
});

describe("精选的管理与公开（场景 11，输出 26、28）", () => {
    let stage: Stage;
    let second: MarketUser;
    let author: MarketUser;

    const A = "fig.alpha";
    const D = "fig.delta";
    const G = "fig.gamma";
    const H = "fig.hotel";
    const B = "fig.beta";

    const put = (jar: CookieJar, revision: number, items: readonly {readonly pluginId: string; readonly note?: string}[]): Promise<MarketResponse> =>
        api(stage, MARKET_PATHS.adminFeatured, {method: "PUT", jar, body: {revision, items}});
    const table = async (): Promise<Static<typeof FeaturedAdminResponse>> => read(FeaturedAdminResponse, await api(stage, MARKET_PATHS.adminFeatured, {jar: stage.market.admin.jar}));
    const publicItems = async (): Promise<Static<typeof CatalogFeaturedResponse>["items"]> => read(CatalogFeaturedResponse, await api(stage, MARKET_PATHS.catalogFeatured)).items;

    let initial: Static<typeof FeaturedAdminResponse>;
    let initialPublic: Static<typeof CatalogFeaturedResponse>["items"];
    let first: MarketResponse;
    let afterFirst: Static<typeof FeaturedAdminResponse>;
    let publicAfterFirst: Static<typeof CatalogFeaturedResponse>["items"];
    let rejections: Record<string, MarketResponse>;
    let afterRejections: Static<typeof FeaturedAdminResponse>;
    let raceResults: [MarketResponse, MarketResponse];
    let raceWinner: 0 | 1;
    let afterRace: Static<typeof FeaturedAdminResponse>;
    let addedBySecond: MarketResponse;
    let afterAdded: Static<typeof FeaturedAdminResponse>;
    let delistedFeatured: {readonly publicIds: string[]; readonly admin: Static<typeof FeaturedAdminResponse>};
    let keptWithDelisted: MarketResponse;
    let afterKept: Static<typeof FeaturedAdminResponse>;
    let restoredFeatured: string[];
    let bannedFeatured: {readonly publicIds: string[]; readonly admin: Static<typeof FeaturedAdminResponse>};
    let unbannedFeatured: string[];
    let cleared: MarketResponse;
    let afterCleared: Static<typeof FeaturedAdminResponse>;
    let publicAfterCleared: Static<typeof CatalogFeaturedResponse>["items"];
    let audit: Awaited<ReturnType<MarketDriver["audit"]>>;
    let firstAt: number;
    let secondAt: number;

    beforeAll(async () => {
        stage = await openStage();
        second = await addAdmin(sandbox, stage.market, "marketadmin2");
        author = await stage.driver.author("fiona", "fig");
        await includePlugin(stage, author, A, "fig/alpha", [plain("Fig Alpha")]);
        await includePlugin(stage, author, D, "fig/delta", [plain("Fig Delta")]);
        await includePlugin(stage, author, G, "fig/gamma", [plain("Fig Gamma")]);
        await includePlugin(stage, author, H, "fig/hotel", [plain("Fig Hotel")]);
        await includePlugin(stage, author, B, "fig/beta", [plain("Fig Beta")], []);
        const admin = stage.market.admin;

        initial = await table();
        initialPublic = await publicItems();

        firstAt = await stage.market.site.advanceClock(1_000);
        first = await put(admin.jar, 0, [{pluginId: A, note: "  编辑推荐  "}, {pluginId: D}]);
        afterFirst = await table();
        publicAfterFirst = await publicItems();

        const duplicate = await put(admin.jar, 1, [{pluginId: A}, {pluginId: A}]);
        const tooMany = await put(admin.jar, 1, [{pluginId: A}, {pluginId: D}, {pluginId: G}, {pluginId: H}, {pluginId: B}]);
        const longNote = await put(admin.jar, 1, [{pluginId: A, note: "x".repeat(MARKET_LIMITS.featuredNoteMax + 1)}]);
        const newline = await put(admin.jar, 1, [{pluginId: A, note: "第一行\n第二行"}]);
        const control = await put(admin.jar, 1, [{pluginId: A, note: "含控制字符\u0007"}]);
        const stale = await put(admin.jar, 0, [{pluginId: A}]);
        const invisible = await put(admin.jar, 1, [{pluginId: A}, {pluginId: B}]);
        const unknown = await put(admin.jar, 1, [{pluginId: A}, {pluginId: "fig.nothing"}]);
        const anonymous = await api(stage, MARKET_PATHS.adminFeatured, {method: "PUT", body: {revision: 1, items: []}});
        const byAuthor = await put(author.jar, 1, []);
        const readAnonymous = await api(stage, MARKET_PATHS.adminFeatured);
        const readByAuthor = await api(stage, MARKET_PATHS.adminFeatured, {jar: author.jar});
        rejections = {duplicate, tooMany, longNote, newline, control, stale, invisible, unknown, anonymous, byAuthor, readAnonymous, readByAuthor};
        afterRejections = await table();

        // 两个管理员带同一个修订号同时提交：只成一个，另一个 review_stale。
        raceResults = await Promise.all([put(admin.jar, 1, [{pluginId: D}, {pluginId: A, note: "编辑推荐"}]), put(second.jar, 1, [{pluginId: A, note: "编辑推荐"}, {pluginId: D}, {pluginId: G, note: "   "}])]);
        raceWinner = outcome(raceResults[0]) === "2xx" ? 0 : 1;
        afterRace = await table();

        // 新加的项记这次的时刻与管理员，原来的项不变。
        secondAt = await stage.market.site.advanceClock(5_000);
        addedBySecond = await put(second.jar, afterRace.revision, [...afterRace.items.map((item) => ({pluginId: item.pluginId, ...(item.note === null ? {} : {note: item.note})})), {pluginId: H, note: "新加的"}]);
        afterAdded = await table();

        // D 下架：公开接口跳过它（不补位），管理接口标为已失效，留着它照样能存。
        await stage.mod.delist(author.jar, D, "作者下架");
        delistedFeatured = {publicIds: (await publicItems()).map((item) => item.id), admin: await table()};
        keptWithDelisted = await put(
            admin.jar,
            delistedFeatured.admin.revision,
            delistedFeatured.admin.items.map((item) => ({pluginId: item.pluginId, note: item.pluginId === A ? "改过的编辑语" : (item.note ?? "")})),
        );
        afterKept = await table();
        await stage.mod.restore(D);
        restoredFeatured = (await publicItems()).map((item) => item.id);

        // 封禁 A：同样立即失效，撤销后回来；精选表不动。
        await stage.mod.ban({id: A, versions: "*", reason: "精选测试", note: "n"});
        bannedFeatured = {publicIds: (await publicItems()).map((item) => item.id), admin: await table()};
        await stage.mod.revokeBan(await stage.mod.activeBanId(A), "撤销");
        unbannedFeatured = (await publicItems()).map((item) => item.id);

        cleared = await put(admin.jar, (await table()).revision, []);
        afterCleared = await table();
        publicAfterCleared = await publicItems();
        audit = await stage.driver.audit();
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    const idsOfTable = (value: Static<typeof FeaturedAdminResponse>): string[] => value.items.map((item) => item.pluginId);

    it("从没存过时：管理接口给修订号 0 与空表，公开接口给空数组", () => {
        expect(initial).toEqual({revision: 0, items: []});
        expect(initialPublic).toEqual([]);
    });

    it("存进 A、D 两项后：修订号加一，管理接口给出各项的编辑语（去掉首尾空白）、创建时刻、创建者与显示名，公开接口按同样的顺序给出带编辑语的插件字段", () => {
        expect(outcome(first)).toBe("2xx");
        expect(afterFirst.revision).toBe(1);
        expect(afterFirst.items).toEqual([
            {pluginId: A, note: "编辑推荐", createdAt: expect.stringMatching(RFC3339_UTC), createdBy: {userId: stage.market.admin.userId, username: stage.market.admin.username}, visible: true, displayName: "Fig Alpha"},
            {pluginId: D, note: null, createdAt: expect.stringMatching(RFC3339_UTC), createdBy: {userId: stage.market.admin.userId, username: stage.market.admin.username}, visible: true, displayName: "Fig Delta"},
        ]);
        expect(Date.parse(afterFirst.items[0]!.createdAt)).toBeGreaterThanOrEqual(firstAt);
        expect(publicAfterFirst.map((item) => [item.id, item.note, item.displayName])).toEqual([
            [A, "编辑推荐", "Fig Alpha"],
            [D, null, "Fig Delta"],
        ]);
    });

    it("写不对的替换都不改表：重复的 id、超过 4 项、编辑语超过 40 个字符、含换行或控制字符都是 400 bad_request；修订号过期是 409 review_stale", () => {
        for (const key of ["duplicate", "tooMany", "longNote", "newline", "control"]) expect({key, outcome: outcome(rejections[key]!)}).toEqual({key, outcome: refusal("bad_request")});
        expect(outcome(rejections.stale!)).toBe(refusal("review_stale"));
    });

    it("新加一个不公开可见（只有待批准版本）或不存在的插件是 404 not_found，表不变", () => {
        expect(outcome(rejections.invisible!)).toBe(refusal("not_found"));
        expect(outcome(rejections.unknown!)).toBe(refusal("not_found"));
        expect(afterRejections).toEqual(afterFirst);
    });

    it("只有管理员能读与改：没登录 401，普通账号 403", () => {
        expect(outcome(rejections.anonymous!)).toBe(refusal("unauthenticated"));
        expect(outcome(rejections.byAuthor!)).toBe(refusal("forbidden"));
        expect(outcome(rejections.readAnonymous!)).toBe(refusal("unauthenticated"));
        expect(outcome(rejections.readByAuthor!)).toBe(refusal("forbidden"));
    });

    it("两个管理员带同一个修订号各提交一次：只成一个，另一个 409 review_stale，表是成功那个的内容、修订号只加一", () => {
        expect(raceResults.map(outcome).sort()).toEqual(["2xx", refusal("review_stale")].sort());
        expect(afterRace.revision).toBe(2);
        expect(idsOfTable(afterRace)).toEqual(raceWinner === 0 ? [D, A] : [A, D, G]);
    });

    it("只改顺序或编辑语时，留下的项保留原来的创建时刻与创建者；空白的编辑语存成 null", () => {
        for (const item of afterFirst.items) expect(afterRace.items.find((entry) => entry.pluginId === item.pluginId)).toMatchObject({createdAt: item.createdAt, createdBy: item.createdBy});
        if (raceWinner === 1) expect(afterRace.items.find((item) => item.pluginId === G)).toMatchObject({note: null, createdBy: {userId: second.userId, username: second.username}});
    });

    it("新加的项记这次的时刻与提交的管理员，原来的项不变", () => {
        expect(outcome(addedBySecond)).toBe("2xx");
        expect(afterAdded.revision).toBe(3);
        const added = afterAdded.items.find((item) => item.pluginId === H)!;
        expect(added).toMatchObject({note: "新加的", createdBy: {userId: second.userId, username: second.username}});
        expect(Date.parse(added.createdAt)).toBeGreaterThanOrEqual(secondAt);
        for (const item of afterRace.items) expect(afterAdded.items.find((entry) => entry.pluginId === item.pluginId)).toMatchObject({createdAt: item.createdAt, createdBy: item.createdBy});
    });

    it("D 下架后：公开接口跳过它且不补位，管理接口把它标为已失效（没有显示名）、精选表不变；留着它照样能存", () => {
        expect(delistedFeatured.publicIds).toEqual(idsOfTable(afterAdded).filter((id) => id !== D));
        expect(delistedFeatured.admin.revision).toBe(afterAdded.revision);
        expect(delistedFeatured.admin.items.map((item) => [item.pluginId, item.visible])).toEqual(afterAdded.items.map((item) => [item.pluginId, item.pluginId !== D]));
        expect(delistedFeatured.admin.items.find((item) => item.pluginId === D)?.displayName).toBeNull();
        expect(outcome(keptWithDelisted)).toBe("2xx");
        expect(idsOfTable(afterKept)).toEqual(idsOfTable(afterAdded));
        expect(afterKept.items.find((item) => item.pluginId === A)?.note).toBe("改过的编辑语");
        expect(restoredFeatured).toEqual(idsOfTable(afterAdded));
    });

    it("A 被封禁后同样立即从公开精选里消失、在管理接口里标为已失效，撤销后自动回来，精选表不改", () => {
        expect(bannedFeatured.publicIds).toEqual(idsOfTable(afterKept).filter((id) => id !== A));
        expect(bannedFeatured.admin.items.find((item) => item.pluginId === A)?.visible).toBe(false);
        expect(bannedFeatured.admin.revision).toBe(afterKept.revision);
        expect(unbannedFeatured).toEqual(idsOfTable(afterKept));
    });

    it("表清空后：管理接口给空表，公开接口给空数组", () => {
        expect(outcome(cleared)).toBe("2xx");
        expect(afterCleared.items).toEqual([]);
        expect(afterCleared.revision).toBe(afterKept.revision + 1);
        expect(publicAfterCleared).toEqual([]);
    });

    it("每次成功的替换各有一条审计：对象是新表里依次的插件 id（以空格分隔，清空时写 -），操作者是提交的管理员；失败的替换不写审计", () => {
        const replacements = audit.filter((item) => item.action === "replace_featured").sort((left, right) => left.id - right.id);
        const winnerId = raceWinner === 0 ? stage.market.admin.userId : second.userId;
        expect(replacements.map((item) => [item.object, item.actor])).toEqual([
            [`${A} ${D}`, {kind: "admin", userId: stage.market.admin.userId}],
            [raceWinner === 0 ? `${D} ${A}` : `${A} ${D} ${G}`, {kind: "admin", userId: winnerId}],
            [`${idsOfTable(afterAdded).join(" ")}`, {kind: "admin", userId: second.userId}],
            [`${idsOfTable(afterKept).join(" ")}`, {kind: "admin", userId: stage.market.admin.userId}],
            ["-", {kind: "admin", userId: stage.market.admin.userId}],
        ]);
    });
});

describe("分类与标签进索引（场景 12，输出 30 到 32）", () => {
    let stage: Stage;
    let author: MarketUser;
    const MAIN = "fern.main";
    const WEAK = "fern.weak";
    const TAGS = "fern.tags";

    type IndexPlugin = {readonly id: string; readonly versions: readonly Record<string, unknown>[]; readonly [field: string]: unknown};
    const entryOf = (index: {readonly plugins: readonly {readonly id: string}[]}, id: string): IndexPlugin => {
        const found = index.plugins.find((plugin) => plugin.id === id);
        if (found === undefined) throw new Error(`${id} is not in the index`);
        // 复制一份：Bun 的 toMatchObject 会把被比较对象上的值换成它的非对称匹配器，之后再读同一个对象就不是原值了。
        return structuredClone(found) as IndexPlugin;
    };

    let first: Awaited<ReturnType<MarketDriver["publish"]>>;
    let firstPublic: Static<typeof CatalogPluginDetail>;
    let queriesAfterFirst: Record<string, MarketResponse>;
    let second: Awaited<ReturnType<MarketDriver["publish"]>>;
    let queriesAfterSecond: Record<string, MarketResponse>;
    let afterRestore: Awaited<ReturnType<MarketDriver["publish"]>>;
    let afterWeak: Awaited<ReturnType<MarketDriver["publish"]>>;
    let weakStates: readonly string[];
    let tags: Static<typeof CatalogPluginDetail>;

    beforeAll(async () => {
        stage = await openStage();
        author = await stage.driver.author("fern", "fern");
        const main = await includePlugin(stage, author, MAIN, "fern/main", [
            {
                version: "1.0.0",
                info: {displayName: "Fern Main", description: "d", categories: ["writing", "nope"], keywords: ["Fantasy", "fantasy", "世界观"], repository: "https://github.com/someone/else"},
            },
        ]);
        first = await stage.driver.publish();
        firstPublic = read(CatalogPluginDetail, await api(stage, MARKET_PATHS.catalogPlugin(MAIN)));
        queriesAfterFirst = {
            category: await api(stage, listPath("category=writing")),
            tag: await api(stage, listPath("tag=fantasy")),
            tagUpper: await api(stage, listPath("tag=Fantasy")),
            tagCjk: await api(stage, listPath(`tag=${encodeURIComponent("世界观")}`)),
            unknownCategory: await api(stage, listPath("category=nope")),
            otherCategory: await api(stage, listPath("category=review")),
        };

        // 第二个版本：分类超过 3 个、标签超过 10 个，不合写法的标签先丢掉。
        await stage.market.site.advanceClock(1_000);
        release(main.repository, MAIN, {
            version: "1.1.0",
            info: {
                displayName: "Fern Main",
                categories: ["review", "writing", "review", "other", "media"],
                keywords: ["world building", ...Array.from({length: 12}, (_, index) => `k${String(index + 1)}`)],
            },
        });
        await stage.driver.pollPlugin(author.jar, MAIN);
        second = await stage.driver.publish();
        queriesAfterSecond = {
            category: await api(stage, listPath("category=writing")),
            fourth: await api(stage, listPath("category=media")),
            tenth: await api(stage, listPath("tag=k10")),
            eleventh: await api(stage, listPath("tag=k11")),
        };

        // 下架后恢复不改首次收录时刻。
        await stage.mod.adminDelist(MAIN, "测试");
        await stage.mod.restore(MAIN);
        afterRestore = await stage.driver.publish();

        // 写法不对只当作没写，版本照常收录。
        const weak = await includePlugin(stage, author, WEAK, "fern/weak", [{version: "1.0.0", info: {displayName: "Fern Weak", categories: "writing", keywords: 5}}]);
        weakStates = Object.values((await stage.driver.detail(author.jar, WEAK)).versions).map((version) => version.state);
        void weak;
        afterWeak = await stage.driver.publish();
        await includePlugin(stage, author, TAGS, "fern/tags", [{version: "1.0.0", info: {displayName: "Fern Tags", keywords: ["world building", "C++", "c#", "ok-tag", "日本・語"]}}]);
        tags = read(CatalogPluginDetail, await api(stage, MARKET_PATHS.catalogPlugin(TAGS)));
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    it("索引的插件条目带规范化后的 categories 与 keywords（表里没有的分类丢掉、标签转小写去重）、首次收录时刻，repository 是钉住的来源而不是包说明里的", () => {
        const entry = entryOf(first.index, MAIN);
        expect(entry).toMatchObject({
            id: MAIN,
            displayName: "Fern Main",
            categories: ["writing"],
            keywords: ["fantasy", "世界观"],
            repository: "https://github.com/fern/main",
            firstIncludedAt: expect.stringMatching(RFC3339_UTC),
        });
    });

    it("版本项里没有 categories 与 keywords，包说明里作者自填的 repository 不改写", () => {
        const entry = entryOf(first.index, MAIN);
        expect(entry.versions).toHaveLength(1);
        for (const version of entry.versions) {
            expect(Object.keys(version)).not.toContain("categories");
            expect(Object.keys(version)).not.toContain("keywords");
            expect(version.repository).toBe("https://github.com/someone/else");
        }
    });

    it("公开目录给的首次收录时刻、分类与标签与索引一致；按 category=writing 与 tag=fantasy（不分大小写、含非 ASCII）都查得到，表外的分类是 400", () => {
        expect(firstPublic).toMatchObject({categories: ["writing"], keywords: ["fantasy", "世界观"], firstIncludedAt: entryOf(first.index, MAIN).firstIncludedAt, repository: "https://github.com/fern/main"});
        for (const key of ["category", "tag", "tagUpper", "tagCjk"]) expect({key, ids: idsOf(queriesAfterFirst[key]!)}).toEqual({key, ids: [MAIN]});
        expect(idsOf(queriesAfterFirst.otherCategory!)).toEqual([]);
        expect(outcome(queriesAfterFirst.unknownCategory!)).toBe(refusal("bad_request"));
    });

    it("发新版本后：条目的显示字段取最高的已收录版本，分类至多 3 个、标签至多 10 个且不合写法的先丢，首次收录时刻不变", () => {
        const entry = entryOf(second.index, MAIN);
        expect(entry.versions.map((version) => version.version).sort()).toEqual(["1.0.0", "1.1.0"]);
        expect(entry).toMatchObject({categories: ["review", "writing", "other"], keywords: Array.from({length: 10}, (_, index) => `k${String(index + 1)}`)});
        expect(entry.firstIncludedAt).toBe(entryOf(first.index, MAIN).firstIncludedAt);
        for (const version of entry.versions) {
            expect(Object.keys(version)).not.toContain("categories");
            expect(Object.keys(version)).not.toContain("keywords");
        }
    });

    it("发新版本后公开目录跟着换：第 3 个以后的分类与第 10 个以后的标签不能用来查", () => {
        expect(idsOf(queriesAfterSecond.category!)).toEqual([MAIN]);
        expect(idsOf(queriesAfterSecond.fourth!)).toEqual([]);
        expect(idsOf(queriesAfterSecond.tenth!)).toEqual([MAIN]);
        expect(idsOf(queriesAfterSecond.eleventh!)).toEqual([]);
    });

    it("下架后恢复不改首次收录时刻", () => {
        expect(entryOf(afterRestore.index, MAIN).firstIncludedAt).toBe(entryOf(first.index, MAIN).firstIncludedAt);
    });

    it("categories 不是字符串数组、keywords 不是数组时只当作没写：版本照常收录，条目与公开目录里分类与标签为空", () => {
        expect(weakStates).toEqual(["included"]);
        const entry = entryOf(afterWeak.index, WEAK);
        expect(entry.categories ?? []).toEqual([]);
        expect(entry.keywords ?? []).toEqual([]);
    });

    it("标签只收字母、数字与连字符：含空格、符号、中点的整条丢掉，空格不转连字符", () => {
        expect(tags.keywords).toEqual(["ok-tag"]);
        expect(tags.categories).toEqual([]);
    });
});

describe("作者与管理区的补充（场景 13，输出 33 到 37）", () => {
    let stage: Stage;
    let quincy: MarketUser;
    let rhea: MarketUser;
    /** 只有账号、还没占发布者名：市场的登录要在进程时钟被拨远之前做（账号站的令牌按它自己的时间发）。 */
    let ursula: MarketUser;
    const P = "quill.main";

    const adminList = (path: string, query = "", jar: CookieJar | null = stage.market.admin.jar): Promise<MarketResponse> => api(stage, query === "" ? path : `${path}?${query}`, jar === null ? {} : {jar});
    const countsOf = (detail: {readonly versions: readonly {readonly state: string}[]}) => {
        const count = (state: string): number => detail.versions.filter((version) => version.state === state).length;
        return {check_failed: count("check_failed"), pending: count("pending"), included: count("included"), refused: count("refused"), withdrawn: count("withdrawn")};
    };

    describe("作者的插件摘要（输出 33）", () => {
        let registered: Awaited<ReturnType<MarketDriver["detail"]>>;
        let before: Awaited<ReturnType<MarketDriver["detail"]>>;
        let afterCheck: Awaited<ReturnType<MarketDriver["detail"]>>;
        let afterCheckMe: MarketMeResponse;
        let checkedAt: number;
        let afterCooldown: Awaited<ReturnType<MarketDriver["detail"]>>;
        let afterRecheck: Awaited<ReturnType<MarketDriver["detail"]>>;
        let afterRecheckResponse: MarketResponse;
        let lateNow: number;

        beforeAll(async () => {
            stage = await openStage();
            const site = stage.market.site;
            // 发布者名按先后各占一个，间隔一秒：管理区发布者列表按占下的时刻排。
            quincy = await stage.driver.author("quincy", "quill");
            await site.advanceClock(1_000);
            rhea = await stage.driver.author("rhea", "rowan");
            await site.advanceClock(1_000);
            const tess = await stage.driver.author("tess", "tern");
            void tess;
            ursula = await stage.market.register("ursula");

            const secretFiles = {"config/token.txt": `GITHUB_TOKEN=ghp_${"a1B2c3D4e5F6g7H8i9J0".repeat(2)}abcd\n`};
            const repository = github.repository("quill/main");
            release(repository, P, {version: "0.9.0"});
            registered = await stage.driver.register(quincy.jar, P, repository.path);
            const approval = await stage.driver.approve(P, ["0.9.0"]);
            if (outcome(approval) !== "2xx") throw new Error(`approving answered ${outcome(approval)}`);
            // 1.1.0 像密钥：待批准，再拒绝。
            release(repository, P, {version: "1.1.0", files: secretFiles});
            await stage.driver.pollPlugin(quincy.jar, P);
            const rejection = await stage.driver.reject(P, "1.1.0", "拒绝");
            // 1.3.0 收录后被作者撤下。
            release(repository, P, {version: "1.3.0"});
            await stage.driver.pollPlugin(quincy.jar, P);
            const withdrawal = await stage.mod.withdraw(quincy.jar, P, "1.3.0");
            // 1.4.0 的 sha256 对不上：检查不通过。1.5.0 像密钥：待批准。
            release(repository, P, {version: "1.4.0", info: {sha256: "0".repeat(64)}});
            release(repository, P, {version: "1.5.0", files: secretFiles});
            before = await stage.driver.pollPlugin(quincy.jar, P);
            if (outcome(rejection) !== "2xx" || outcome(withdrawal) !== "2xx") throw new Error("setup operations failed");

            // 立即检查：下次能手动检查的时刻是 5 分钟后。
            const checked = await stage.driver.checkNow(quincy.jar, P);
            afterCheck = checked.detail;
            afterCheckMe = await stage.mod.me(quincy.jar);
            checkedAt = await site.advanceClock(1);
            // 到点变回 null。
            await site.advanceClock(5 * 60_000);
            afterCooldown = await stage.driver.detail(quincy.jar, P);
            // 重新检查一个未收录的版本也进同一个冷却。
            afterRecheckResponse = await stage.driver.recheck(quincy.jar, P, "1.4.0");
            afterRecheck = await stage.driver.settled(quincy.jar, P, () => true);
            lateNow = await site.advanceClock(1);
        }, SETUP_MS);

        it("各状态的版本数：五种各一个数，0 也给，与版本表一致", () => {
            expect(registered.versionCounts).toEqual({check_failed: 0, pending: 1, included: 0, refused: 0, withdrawn: 0});
            expect(before.versionCounts).toEqual({check_failed: 1, pending: 1, included: 1, refused: 1, withdrawn: 1});
            expect(before.versionCounts).toEqual(countsOf(before));
            expect(afterCheck.versionCounts).toEqual(countsOf(afterCheck));
        });

        it("还没手动检查过时下次能手动检查的时刻是 null；“立即检查”之后是 5 分钟后，/me 的插件摘要里同样", () => {
            expect(registered.nextManualCheckAt).toBeNull();
            expect(before.nextManualCheckAt).toBeNull();
            expect(afterCheck.nextManualCheckAt).toMatch(RFC3339_UTC);
            const remaining = Date.parse(afterCheck.nextManualCheckAt!) - checkedAt;
            expect(remaining).toBeGreaterThan(5 * 60_000 - 60_000);
            expect(remaining).toBeLessThanOrEqual(5 * 60_000);
            expect(afterCheckMe.plugins.find((plugin) => plugin.id === P)).toMatchObject({nextManualCheckAt: afterCheck.nextManualCheckAt, versionCounts: afterCheck.versionCounts});
        });

        it("5 分钟到点后变回 null", () => {
            expect(afterCooldown.nextManualCheckAt).toBeNull();
        });

        it("“重新检查”一个未收录的版本与“立即检查”共用这个冷却", () => {
            expect(outcome(afterRecheckResponse)).toBe("2xx");
            expect(afterRecheck.nextManualCheckAt).toMatch(RFC3339_UTC);
            const remaining = Date.parse(afterRecheck.nextManualCheckAt!) - lateNow;
            expect(remaining).toBeGreaterThan(0);
            expect(remaining).toBeLessThanOrEqual(5 * 60_000);
        });
    });

    describe("已下架的插件（输出 35）", () => {
        let now: readonly number[];
        let list: MarketResponse;
        let afterRestore: MarketResponse;
        let restoreResponse: MarketResponse;
        let authorNoReason: string;
        let paged: MarketResponse;
        let denied: MarketResponse[];

        beforeAll(async () => {
            const names = [
                ["rowan.one", "rowan/one", ["1.0.0", "1.1.0"]],
                ["rowan.two", "rowan/two", ["1.0.0"]],
                ["rowan.three", "rowan/three", ["1.0.0"]],
            ] as const;
            for (const [id, path, versions] of names) await includePlugin(stage, rhea, id, path, versions.map((version) => ({version})));
            const site = stage.market.site;
            const stamps: number[] = [];
            stamps.push(await site.advanceClock(1_000));
            const first = await stage.mod.delist(rhea.jar, "rowan.one", "作者的理由");
            stamps.push(await site.advanceClock(1_000));
            const second = await stage.mod.adminDelist("rowan.two", "管理员的理由");
            stamps.push(await site.advanceClock(1_000));
            const third = await stage.mod.delist(rhea.jar, "rowan.three");
            stamps.push(await site.advanceClock(1_000));
            if ([first, second, third].some((response) => outcome(response) !== "2xx")) throw new Error("delisting failed");
            now = stamps;
            list = await adminList(MARKET_PATHS.adminDelistedPlugins);
            authorNoReason = "rowan.three";
            paged = await adminList(MARKET_PATHS.adminDelistedPlugins, "pageSize=1&page=2");
            denied = [await adminList(MARKET_PATHS.adminDelistedPlugins, "", null), await adminList(MARKET_PATHS.adminDelistedPlugins, "", rhea.jar), await adminList(MARKET_PATHS.adminDelistedPlugins, "pageSize=101"), await adminList(MARKET_PATHS.adminDelistedPlugins, "page=0")];
            restoreResponse = await stage.mod.restore("rowan.two");
            afterRestore = await adminList(MARKET_PATHS.adminDelistedPlugins);
        }, SETUP_MS);

        it("列出下架的插件：插件 id、发布者名、钉住的来源、下架时刻、下架者（作者带用户 id、管理员带用户 id）、理由（作者没写为 null）、已收录的版本数；按下架时刻从新到旧", () => {
            const body = read(DelistedPluginListResponse, list);
            expect(body).toMatchObject({total: 3, page: 1, pageSize: 20});
            expect(body.items).toEqual([
                {pluginId: authorNoReason, publisher: "rowan", repository: "rowan/three", delistedAt: expect.stringMatching(RFC3339_UTC), delistedBy: {kind: "author", userId: rhea.userId}, reason: null, includedVersions: 1},
                {pluginId: "rowan.two", publisher: "rowan", repository: "rowan/two", delistedAt: expect.stringMatching(RFC3339_UTC), delistedBy: {kind: "admin", userId: stage.market.admin.userId}, reason: "管理员的理由", includedVersions: 1},
                {pluginId: "rowan.one", publisher: "rowan", repository: "rowan/one", delistedAt: expect.stringMatching(RFC3339_UTC), delistedBy: {kind: "author", userId: rhea.userId}, reason: "作者的理由", includedVersions: 2},
            ]);
        });

        it("下架时刻是下架那一刻的进程时间", () => {
            const times = read(DelistedPluginListResponse, list).items.map((item) => Date.parse(item.delistedAt!));
            // 新的在前：three、two、one。
            expect(times[2]!).toBeGreaterThanOrEqual(now[0]!);
            expect(times[2]!).toBeLessThanOrEqual(now[1]!);
            expect(times[1]!).toBeGreaterThanOrEqual(now[1]!);
            expect(times[1]!).toBeLessThanOrEqual(now[2]!);
            expect(times[0]!).toBeGreaterThanOrEqual(now[2]!);
            expect(times[0]!).toBeLessThanOrEqual(now[3]!);
        });

        it("翻页参数同审计列表；恢复后离开列表", () => {
            expect(read(DelistedPluginListResponse, paged)).toMatchObject({total: 3, page: 2, pageSize: 1, items: [{pluginId: "rowan.two"}]});
            expect(outcome(restoreResponse)).toBe("2xx");
            expect(read(DelistedPluginListResponse, afterRestore).items.map((item) => item.pluginId)).toEqual(["rowan.three", "rowan.one"]);
        });

        it("只有管理员能读：没登录 401，普通账号 403；pageSize 超过 100 或 page 为 0 是 400 bad_request", () => {
            expect(denied.map(outcome)).toEqual([refusal("unauthenticated"), refusal("forbidden"), refusal("bad_request"), refusal("bad_request")]);
        });
    });

    describe("发布者列表（输出 34、37）", () => {
        let all: Static<typeof AdminPublisherListResponse>;
        let frozenOnly: Static<typeof AdminPublisherListResponse>;
        let searched: Static<typeof AdminPublisherListResponse>;
        let firstPage: Static<typeof AdminPublisherListResponse>;
        let secondWithAnchor: Static<typeof AdminPublisherListResponse>;
        let secondWithoutAnchor: Static<typeof AdminPublisherListResponse>;
        let beyond: Static<typeof AdminPublisherListResponse>;
        let denied: MarketResponse[];
        let invalid: MarketResponse[];
        let publisherPlugins: Record<string, {plugins: number; visiblePlugins: number}>;

        beforeAll(async () => {
            const frozen = await stage.mod.freeze("rowan", "测试冻结");
            if (outcome(frozen) !== "2xx") throw new Error(`freezing answered ${outcome(frozen)}`);
            all = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers));
            frozenOnly = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, "state=frozen"));
            searched = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, "q=ro"));
            publisherPlugins = Object.fromEntries(all.items.map((item) => [item.name, {plugins: item.plugins, visiblePlugins: item.visiblePlugins}]));

            firstPage = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, "pageSize=2"));
            // 翻页期间新占一个名字。
            await stage.market.site.advanceClock(5);
            const claimed = await api(stage, MARKET_PATHS.publishers, {method: "POST", jar: ursula.jar, body: {name: "umber"}});
            if (outcome(claimed) !== "2xx") throw new Error(`claiming umber answered ${outcome(claimed)}`);
            secondWithAnchor = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, `pageSize=2&page=2&anchor=${encodeURIComponent(firstPage.anchor)}`));
            secondWithoutAnchor = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, "pageSize=2&page=2"));
            beyond = read(AdminPublisherListResponse, await adminList(MARKET_PATHS.adminPublishers, `pageSize=2&page=9&anchor=${encodeURIComponent(firstPage.anchor)}`));
            denied = [await adminList(MARKET_PATHS.adminPublishers, "", null), await adminList(MARKET_PATHS.adminPublishers, "", quincy.jar)];
            invalid = [
                await adminList(MARKET_PATHS.adminPublishers, "pageSize=101"),
                await adminList(MARKET_PATHS.adminPublishers, "page=0"),
                await adminList(MARKET_PATHS.adminPublishers, "anchor=%21%21"),
                await adminList(MARKET_PATHS.adminPublishers, "state=gone"),
                await adminList(MARKET_PATHS.adminPublishers, `q=${"x".repeat(65)}`),
            ];
        }, SETUP_MS);

        it("列出全部发布者：名字、状态、冻结理由、属主账号、占下的时刻、名下登记的插件数与其中公开可见的数；按占下的时刻从新到旧", () => {
            expect(all.items.map((item) => item.name)).toEqual(["tern", "rowan", "quill"]);
            expect(all).toMatchObject({total: 3, page: 1, pageSize: 20});
            expect(all.items.find((item) => item.name === "rowan")).toEqual({
                name: "rowan",
                state: "frozen",
                frozenReason: "测试冻结",
                owner: {userId: rhea.userId, username: "rhea"},
                createdAt: expect.stringMatching(RFC3339_UTC),
                plugins: 3,
                visiblePlugins: 1,
            });
            expect(all.items.find((item) => item.name === "quill")).toMatchObject({state: "active", frozenReason: null, owner: {userId: quincy.userId, username: "quincy"}});
            const times = all.items.map((item) => Date.parse(item.createdAt));
            expect(times[0]!).toBeGreaterThan(times[1]!);
            expect(times[1]!).toBeGreaterThan(times[2]!);
        });

        it("插件数：下架的算登记的、不算公开可见的；有已收录版本的算公开可见", () => {
            expect(publisherPlugins).toEqual({tern: {plugins: 0, visiblePlugins: 0}, rowan: {plugins: 3, visiblePlugins: 1}, quill: {plugins: 1, visiblePlugins: 1}});
        });

        it("按状态与名字里含有的文字筛选；counts 是当前 q 下两种状态各有多少，不随 state 变", () => {
            expect(all.counts).toEqual({active: 2, frozen: 1});
            expect(frozenOnly.items.map((item) => item.name)).toEqual(["rowan"]);
            expect(frozenOnly).toMatchObject({total: 1, counts: {active: 2, frozen: 1}});
            expect(searched.items.map((item) => item.name)).toEqual(["rowan"]);
            expect(searched.counts).toEqual({active: 0, frozen: 1});
        });

        it("带着 anchor 翻第 2 页：翻页期间新占的名字不出现、total 与 counts 不变；不带 anchor 它排在最前、total 多 1", () => {
            expect(firstPage.items.map((item) => item.name)).toEqual(["tern", "rowan"]);
            expect(secondWithAnchor.items.map((item) => item.name)).toEqual(["quill"]);
            expect({total: secondWithAnchor.total, counts: secondWithAnchor.counts, anchor: secondWithAnchor.anchor}).toEqual({total: firstPage.total, counts: firstPage.counts, anchor: firstPage.anchor});
            expect(secondWithoutAnchor.total).toBe(firstPage.total + 1);
            expect(secondWithoutAnchor.counts.active).toBe(firstPage.counts.active + 1);
            expect(beyond).toMatchObject({items: [], total: firstPage.total});
        });

        it("只有管理员能读；写法不对的参数（pageSize 超过 100、page 为 0、坏的 anchor、不认识的状态、过长的 q）是 400 bad_request", () => {
            expect(denied.map(outcome)).toEqual([refusal("unauthenticated"), refusal("forbidden")]);
            expect(invalid.map(outcome)).toEqual(Array.from({length: 5}, () => refusal("bad_request")));
        });
    });
});

describe("副本有问题的版本（场景 13，输出 36）", () => {
    let stage: Stage;
    let author: MarketUser;
    const SWAPPED = "spruce.swapped";
    const FINE = "spruce.fine";
    let original: Released;
    let listed: Static<typeof HostedProblemListResponse>;
    let detailProblem: string | null;
    let backToExternal: Static<typeof HostedProblemListResponse>;
    let cleared: MarketResponse;
    let afterClear: Static<typeof HostedProblemListResponse>;
    let denied: MarketResponse[];
    let audit: Awaited<ReturnType<MarketDriver["audit"]>>;

    beforeAll(async () => {
        const first = await openStage();
        author = await first.driver.author("sven", "spruce");
        const swapped = await includePlugin(first, author, SWAPPED, "spruce/swapped", [{version: "1.0.0", files: {"data.txt": "one"}}]);
        await includePlugin(first, author, FINE, "spruce/fine", [{version: "1.0.0", files: {"data.txt": "two"}}]);
        original = swapped.released.get("1.0.0")!;
        // 收录之后、存副本之前作者换掉了附件。
        swapped.repository.upload(original.tag, original.package.fileName, "replaced after inclusion");
        await first.market.site.stop();

        const hosted = await restartMarket(sandbox, first.market, {NB_SITE_MARKET_DISTRIBUTION: "hosted"});
        stage = {market: hosted, driver: marketDriver(hosted), mod: moderation(hosted)};
        await waitUntil("the replaced asset to be noticed", async () => {
            await hosted.site.runJob("market", "hosted");
            return (await stage.driver.detail(author.jar, SWAPPED)).versions.find((version) => version.version === "1.0.0")?.hostedProblem != null ? true : undefined;
        });
        detailProblem = (await stage.driver.detail(author.jar, SWAPPED)).versions.find((version) => version.version === "1.0.0")?.hostedProblem ?? null;
        listed = read(HostedProblemListResponse, await api(stage, MARKET_PATHS.adminHostedProblems, {jar: hosted.admin.jar}));
        denied = [await api(stage, MARKET_PATHS.adminHostedProblems), await api(stage, MARKET_PATHS.adminHostedProblems, {jar: author.jar})];

        // 切回 external 后问题码仍在。
        await hosted.site.stop();
        const external = await restartMarket(sandbox, hosted, {NB_SITE_MARKET_DISTRIBUTION: "external"});
        stage = {market: external, driver: marketDriver(external), mod: moderation(external)};
        backToExternal = read(HostedProblemListResponse, await api(stage, MARKET_PATHS.adminHostedProblems, {jar: external.admin.jar}));

        cleared = await stage.mod.clearHostedProblem(SWAPPED, "1.0.0");
        afterClear = read(HostedProblemListResponse, await api(stage, MARKET_PATHS.adminHostedProblems, {jar: external.admin.jar}));
        audit = await stage.driver.audit();
    }, SETUP_MS);

    afterAll(async () => {
        await stage?.market.site.stop();
    });

    it("副本问题被记下后出现在列表里：插件 id、版本、问题码、记下的时刻、sha256、收录时刻与版本状态；没带问题码的版本不在其中", () => {
        expect(listed).toMatchObject({total: 1, page: 1, pageSize: 20});
        expect(listed.items).toEqual([
            {
                pluginId: SWAPPED,
                version: "1.0.0",
                problem: "checksum-mismatch",
                recordedAt: expect.stringMatching(RFC3339_UTC),
                sha256: original.package.sha256,
                includedAt: expect.stringMatching(RFC3339_UTC),
                state: "included",
            },
        ]);
        expect(detailProblem).not.toBeNull();
    });

    it("切回 external 后问题码仍在，照样列出", () => {
        expect(backToExternal.items.map((item) => [item.pluginId, item.version])).toEqual([[SWAPPED, "1.0.0"]]);
    });

    it("管理员清除问题码后它离开列表，并留一条审计", () => {
        expect(outcome(cleared)).toBe("2xx");
        expect(afterClear).toMatchObject({items: [], total: 0});
        expect(audit).toContainEqual(expect.objectContaining({action: "clear_hosted_problem", object: `${SWAPPED}@1.0.0`}));
    });

    it("只有管理员能读：没登录 401，普通账号 403", () => {
        expect(denied.map(outcome)).toEqual([refusal("unauthenticated"), refusal("forbidden")]);
    });
});
