/**
 * 官方插件市场的下载分发（[`site.market`](../../../docs/specs/site/market.md) 输出 10、17、21，验收 6、7；
 * `site.operations` 输出 16 的副本进备份）：`hosted` 与 `external` 切换、副本补齐与下载、附件被换、外链失效自动撤下。
 *
 * 数据分区可用空间低于 1 GB 时停止存副本没有测：合同测试造不出这个条件。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";

import {MARKET_PACKAGES_PREFIX, MARKET_PATHS, type AuditItem, type PluginDetail} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {backupsDir} from "./testing/backup";
import {startFakeGithub, type FakeGithub, type FakeRepository, type FakeRequest} from "./testing/fake-github";
import {fetchPublished, MARKET_URL, marketApi, marketFetch, startMarketSite, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {backupMarket, moderation, publishedWhen, restartMarket, versionsIn} from "./testing/market-moderation";
import {assetUrl, byVersion, indexVersions, marketDriver, outcome, parseIndex, refusal, releasePackage, type MarketDriver, type PublishedIndex, type Released} from "./testing/market-publishing";
import {useSiteSandbox, type CommandResult, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("market-distribution");
const DAY = 24 * 60 * 60 * 1000;
const SETUP_MS = 120_000;

let github: FakeGithub;

beforeAll(() => {
    github = startFakeGithub();
});

afterAll(async () => {
    await github?.close();
});

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** 一个版本在索引里的下载地址。 */
const urlIn = (published: PublishedIndex, id: string, version: string): string | undefined => indexVersions(published.index, id).find((entry) => entry.version === version)?.url;
const copyPath = (id: string, version: string, released: Released): string => `${MARKET_PACKAGES_PREFIX}/${id}/${version}/${released.package.fileName}`;
const copyUrl = (id: string, version: string, released: Released): string => `${MARKET_URL}${copyPath(id, version, released)}`;

/** 假 GitHub 上对某个仓库附件的请求（`github.com` 上的下载地址）。 */
const assetRequests = (repository: string, method: "GET" | "HEAD", file?: string): FakeRequest[] =>
    github.requests().filter((request) => request.method === method && request.path.startsWith(`/${repository}/releases/download/`) && (file === undefined || request.path.endsWith(`/${file}`)));

/** 反复跑 `hosted` 与 `publish`，直到索引成了要的样子；超时交回最后一次读到的。 */
async function afterHostedJobs(site: SiteProcess, match: (published: PublishedIndex) => boolean, timeoutMs = 15_000): Promise<PublishedIndex> {
    let last = parseIndex(await fetchPublished(site.url));
    try {
        await waitUntil(
            "the hosted copies",
            async () => {
                await site.runJob("market", "hosted");
                await site.runJob("market", "publish");
                last = parseIndex(await fetchPublished(site.url));
                return match(last) ? true : undefined;
            },
            {timeoutMs, intervalMs: 100},
        );
    } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("the hosted copies")) throw error;
    }
    return last;
}

/** 目录下全部普通文件内容的 sha256；目录不存在时为空。 */
function contentHashes(directory: string): Set<string> {
    let entries;
    try {
        entries = readdirSync(directory, {recursive: true, withFileTypes: true});
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
        throw error;
    }
    return new Set(entries.filter((entry) => entry.isFile()).map((entry) => sha256(readFileSync(join(entry.parentPath, entry.name)))));
}

async function includedPlugin(driver: MarketDriver, author: MarketUser, id: string, repositoryPath: string, versions: readonly string[]): Promise<{repository: FakeRepository; released: Map<string, Released>}> {
    const repository = github.repository(repositoryPath);
    const released = new Map<string, Released>();
    for (const version of versions) released.set(version, releasePackage(repository, {id, version, files: {"data.txt": `${id}@${version}`}}));
    await driver.register(author.jar, id, repository.path);
    const approval = await driver.approve(id, versions);
    if (outcome(approval) !== "2xx") throw new Error(`approving ${id} answered ${outcome(approval)}`);
    return {repository, released};
}

describe("external 与 hosted 的切换（输出 17、验收 6）", () => {
    const tool = "olive.tool";
    const swapped = "olive.swapped";
    const gone = "olive.gone";
    const released = new Map<string, Released>();
    const key = (id: string, version: string): string => `${id}@${version}`;
    const packageOf = (id: string, version: string): Released => {
        const found = released.get(key(id, version));
        if (found === undefined) throw new Error(`nothing released for ${key(id, version)}`);
        return found;
    };

    let external: PublishedIndex;
    let externalCopy: MarketResponse;
    let copying: PublishedIndex;
    let copyingCopy: MarketResponse;
    let hosted: PublishedIndex;
    const downloads = new Map<string, MarketResponse>();
    let wrongName: MarketResponse;
    let wrongVersion: MarketResponse;
    let swappedDetail: PluginDetail;
    let swappedAgain: number;
    let clearByAuthor: MarketResponse;
    let cleared: MarketResponse;
    let swappedHosted: PublishedIndex;
    let swappedCleared: PluginDetail;
    let audit: readonly AuditItem[];
    let fresh: PublishedIndex;
    let withdrawnCopy: MarketResponse;
    let keptCopy: MarketResponse;
    let delistedCopy: MarketResponse;
    let restoredCopy: MarketResponse;
    let backup: CommandResult;
    let liveHashes: Set<string>;
    let poolHashes: Set<string>;
    let back: PublishedIndex;
    let backCopy: MarketResponse;
    let again: PublishedIndex;
    let againDownloads: number;
    let againCopy: MarketResponse;
    let hostedLinks: PluginDetail;
    let hostedLinksCopy: MarketResponse;

    beforeAll(async () => {
        const first = await startMarketSite(sandbox, github);
        const firstDriver = marketDriver(first);
        const olga = await firstDriver.author("olga", "olive");
        const publish = async (id: string, path: string, versions: readonly string[]): Promise<FakeRepository> => {
            const result = await includedPlugin(firstDriver, olga, id, path, versions);
            for (const [version, value] of result.released) released.set(key(id, version), value);
            return result.repository;
        };
        const toolRepository = await publish(tool, "olive/tool", ["1.0.0", "1.1.0"]);
        const swappedRepository = await publish(swapped, "olive/swapped", ["1.0.0"]);
        await publish(gone, "olive/gone", ["1.0.0"]);
        external = await firstDriver.publish();
        externalCopy = await marketFetch(first.site.url, copyPath(tool, "1.0.0", packageOf(tool, "1.0.0")));

        // 收录之后、存副本之前作者换掉了附件。
        const original = packageOf(swapped, "1.0.0");
        swappedRepository.upload(original.tag, original.package.fileName, "replaced after inclusion");
        await first.site.stop();

        // 挡住附件下载再切到 hosted：还没补齐时看到的是原地址。
        const letThrough = github.hold((request) => request.method === "GET" && (request.path.includes("/releases/download/") || request.host === "release-assets.githubusercontent.com"));
        let market: MarketSite = await restartMarket(sandbox, first, {NB_SITE_MARKET_DISTRIBUTION: "hosted"});
        copying = parseIndex(await fetchPublished(market.site.url));
        copyingCopy = await marketFetch(market.site.url, copyPath(tool, "1.0.0", packageOf(tool, "1.0.0")));
        letThrough();

        let driver = marketDriver(market);
        let mod = moderation(market);
        const wanted: readonly (readonly [string, string])[] = [
            [tool, "1.0.0"],
            [tool, "1.1.0"],
            [gone, "1.0.0"],
        ];
        hosted = await afterHostedJobs(market.site, (published) => wanted.every(([id, version]) => urlIn(published, id, version) === copyUrl(id, version, packageOf(id, version))));
        for (const [id, version] of wanted) downloads.set(key(id, version), await marketFetch(market.site.url, copyPath(id, version, packageOf(id, version))));
        wrongName = await marketFetch(market.site.url, `${MARKET_PACKAGES_PREFIX}/${tool}/1.0.0/other.nbook.zip`);
        wrongVersion = await marketFetch(market.site.url, `${MARKET_PACKAGES_PREFIX}/${tool}/9.9.9/${packageOf(tool, "1.0.0").package.fileName}`);

        // 换过附件的那个版本：标出来、不再重下。
        await waitUntil("the replaced asset to be noticed", async () => {
            await market.site.runJob("market", "hosted");
            return byVersion(await driver.detail(olga.jar, swapped), "1.0.0")?.hostedProblem != null ? true : undefined;
        });
        swappedDetail = await driver.detail(olga.jar, swapped);
        swappedRepository.upload(original.tag, original.package.fileName, original.package.bytes);
        github.clearRequests();
        await market.site.runJob("market", "hosted");
        await market.site.runJob("market", "hosted");
        swappedAgain = assetRequests("olive/swapped", "GET").length;

        clearByAuthor = await marketApi(market.site.url, MARKET_PATHS.adminClearHostedProblem(swapped, "1.0.0"), {method: "POST", jar: olga.jar});
        cleared = await mod.clearHostedProblem(swapped, "1.0.0");
        swappedHosted = await afterHostedJobs(market.site, (published) => urlIn(published, swapped, "1.0.0") === copyUrl(swapped, "1.0.0", original));
        swappedCleared = await driver.detail(olga.jar, swapped);
        audit = await driver.audit();

        // hosted 模式下新收录的版本。
        released.set(key(tool, "1.2.0"), releasePackage(toolRepository, {id: tool, version: "1.2.0", files: {"data.txt": "third"}}));
        await driver.pollPlugin(olga.jar, tool);
        fresh = await publishedWhen(market.site.url, (published) => urlIn(published, tool, "1.2.0") === copyUrl(tool, "1.2.0", packageOf(tool, "1.2.0")), 15_000);

        await mod.withdraw(olga.jar, tool, "1.1.0");
        await driver.publish();
        withdrawnCopy = await marketFetch(market.site.url, copyPath(tool, "1.1.0", packageOf(tool, "1.1.0")));
        keptCopy = await marketFetch(market.site.url, copyPath(tool, "1.0.0", packageOf(tool, "1.0.0")));
        await mod.delist(olga.jar, gone);
        await driver.publish();
        delistedCopy = await marketFetch(market.site.url, copyPath(gone, "1.0.0", packageOf(gone, "1.0.0")));
        await mod.restore(gone);
        await driver.publish();
        restoredCopy = await marketFetch(market.site.url, copyPath(gone, "1.0.0", packageOf(gone, "1.0.0")));

        backup = await backupMarket(sandbox, market);
        liveHashes = contentHashes(join(market.dataDir, "blobs", "market"));
        poolHashes = contentHashes(join(backupsDir(market.dataDir), "_blobs"));
        await market.site.stop();

        market = await restartMarket(sandbox, market, {NB_SITE_MARKET_DISTRIBUTION: "external"});
        back = await publishedWhen(market.site.url, (published) => urlIn(published, tool, "1.0.0")?.startsWith("https://github.com/") === true, 5_000);
        backCopy = await marketFetch(market.site.url, copyPath(tool, "1.0.0", packageOf(tool, "1.0.0")));
        await market.site.stop();

        github.clearRequests();
        market = await restartMarket(sandbox, market, {NB_SITE_MARKET_DISTRIBUTION: "hosted"});
        again = await afterHostedJobs(market.site, (published) => urlIn(published, tool, "1.0.0") === copyUrl(tool, "1.0.0", packageOf(tool, "1.0.0")));
        againDownloads = assetRequests("olive/tool", "GET").length;
        againCopy = await marketFetch(market.site.url, copyPath(tool, "1.0.0", packageOf(tool, "1.0.0")));

        // hosted 模式下不做外链可达检查。放在最后：拨过一天之后再重启会因为时间回退拒签。
        driver = marketDriver(market);
        mod = moderation(market);
        const removed = packageOf(tool, "1.0.0");
        toolRepository.removeAsset(removed.tag, removed.package.fileName);
        await market.site.runJob("market", "links");
        await market.site.advanceClock(DAY + 60_000);
        await market.site.runJob("market", "links");
        await market.site.advanceClock(DAY + 60_000);
        await market.site.runJob("market", "links");
        hostedLinks = await driver.detail(olga.jar, tool);
        hostedLinksCopy = await marketFetch(market.site.url, copyPath(tool, "1.0.0", removed));
    }, SETUP_MS);

    it("external：索引里的 url 是 Release 附件的地址，/packages 404", () => {
        const original = packageOf(tool, "1.0.0");
        expect(urlIn(external, tool, "1.0.0")).toBe(assetUrl("olive/tool", original.tag, original.package.fileName));
        expect(externalCopy.status).toBe(404);
    });

    it("切到 hosted 后，副本还没补齐的版本继续用原地址", () => {
        expect(urlIn(copying, tool, "1.0.0")).toBe(urlIn(external, tool, "1.0.0"));
        expect(copyingCopy.status).toBe(404);
    });

    it("补齐后 url 是 <市场地址>/packages/<id>/<version>/<文件名>，sha256 不变，下载到的就是收录时的字节", () => {
        for (const [id, version] of [
            [tool, "1.0.0"],
            [tool, "1.1.0"],
            [gone, "1.0.0"],
        ] as const) {
            const expected = packageOf(id, version);
            const entry = indexVersions(hosted.index, id).find((item) => item.version === version);
            expect({url: entry?.url, sha256: entry?.sha256}).toEqual({url: copyUrl(id, version, expected), sha256: expected.package.sha256});
            const download = downloads.get(key(id, version))!;
            expect(download.status).toBe(200);
            expect(sha256(download.bytes)).toBe(expected.package.sha256);
        }
        expect([wrongName.status, wrongVersion.status]).toEqual([404, 404]);
    });

    it("附件被换过的版本继续用原地址、不撤下，在版本上标出，不再重下", () => {
        const original = packageOf(swapped, "1.0.0");
        expect(urlIn(hosted, swapped, "1.0.0")).toBe(assetUrl("olive/swapped", original.tag, original.package.fileName));
        expect(byVersion(swappedDetail, "1.0.0")).toMatchObject({state: "included", hostedProblem: expect.any(String), sha256: original.package.sha256});
        expect(swappedAgain).toBe(0);
    });

    it("管理员清掉标记后重试，补上副本；作者清不了；审计记下", () => {
        const original = packageOf(swapped, "1.0.0");
        expect(outcome(clearByAuthor)).toBe(refusal("forbidden"));
        expect(outcome(cleared)).toBe("2xx");
        expect(urlIn(swappedHosted, swapped, "1.0.0")).toBe(copyUrl(swapped, "1.0.0", original));
        expect(byVersion(swappedCleared, "1.0.0")?.hostedProblem).toBeNull();
        expect(audit).toContainEqual(expect.objectContaining({action: "clear_hosted_problem", object: `${swapped}@1.0.0`, actor: expect.objectContaining({kind: "admin"})}));
    });

    it("hosted 模式下新收录的版本直接带着副本地址", () => {
        expect(urlIn(fresh, tool, "1.2.0")).toBe(copyUrl(tool, "1.2.0", packageOf(tool, "1.2.0")));
    });

    it("撤下与下架后副本 404，别的版本照常；恢复后又能下载", () => {
        expect(withdrawnCopy.status).toBe(404);
        expect(keptCopy.status).toBe(200);
        expect(delistedCopy.status).toBe(404);
        expect(restoredCopy.status).toBe(200);
    });

    it("备份带上副本：数据目录 blobs/market/ 里的副本在备份对象池里各有一份", () => {
        expect(backup.exitCode).toBe(0);
        for (const [id, version] of [
            [tool, "1.0.0"],
            [tool, "1.2.0"],
            [swapped, "1.0.0"],
            [gone, "1.0.0"],
        ] as const) {
            const expected = packageOf(id, version).package.sha256;
            expect({id, version, live: liveHashes.has(expected), pool: poolHashes.has(expected)}).toEqual({id, version, live: true, pool: true});
        }
    });

    it("切回 external：换回原地址，/packages 404", () => {
        expect(urlIn(back, tool, "1.0.0")).toBe(urlIn(external, tool, "1.0.0"));
        expect(backCopy.status).toBe(404);
        expect(versionsIn(back, tool)).toEqual(["1.0.0", "1.2.0"]);
    });

    it("副本保留：再切到 hosted 不用重新下载", () => {
        expect(urlIn(again, tool, "1.0.0")).toBe(copyUrl(tool, "1.0.0", packageOf(tool, "1.0.0")));
        expect(againDownloads).toBe(0);
        expect(againCopy.status).toBe(200);
    });

    it("hosted 模式下原附件没了也不撤下版本，副本照样能下载", () => {
        expect(byVersion(hostedLinks, "1.0.0")).toMatchObject({state: "included"});
        expect(hostedLinksCopy.status).toBe(200);
    });
});

describe("external 模式的外链可达检查（输出 10、21，验收 7）", () => {
    const tool = "pine.tool";
    const redirected = "pine.redirect";
    let site: SiteProcess;
    interface Day {
        readonly states: Readonly<Record<string, string>>;
        readonly heads: number;
    }
    const days: Day[] = [];
    let sameDay: Day;
    let detail: PluginDetail;
    let redirectDetail: PluginDetail;
    let index: PublishedIndex;
    let audit: readonly AuditItem[];
    let downloadsDuringChecks: number;
    let redirectWarnings: readonly Readonly<Record<string, unknown>>[];

    beforeAll(async () => {
        const market = await startMarketSite(sandbox, github);
        site = market.site;
        const driver = marketDriver(market);
        const paul = await driver.author("paul", "pine");
        // 先只有跳到名单外主机的那一个插件、只有这一种异常：这一轮检查记的告警只能是为它记的。
        const other = await includedPlugin(driver, paul, redirected, "pine/redirect", ["1.0.0"]);
        const away = other.released.get("1.0.0")!;
        other.repository.redirectAsset(away.tag, away.package.fileName, "https://downloads.elsewhere.test/package.zip");
        const seen = site.logs().length;
        await site.runJob("market", "links");
        redirectWarnings = site
            .logs()
            .slice(seen)
            .filter((line) => line.level === "warn" && String(line.event).startsWith("market."));
        const {repository, released} = await includedPlugin(driver, paul, tool, "pine/tool", ["1.0.0", "1.1.0", "1.2.0", "1.3.0"]);
        const fileOf = (version: string): {tag: string; file: string; bytes: Uint8Array} => {
            const value = released.get(version)!;
            return {tag: value.tag, file: value.package.fileName, bytes: value.package.bytes};
        };
        const remove = (version: string): void => repository.removeAsset(fileOf(version).tag, fileOf(version).file);

        remove("1.0.0");
        github.fail((request) => request.path.endsWith(`/${fileOf("1.1.0").file}`), {status: 500});
        remove("1.2.0");

        let downloads = 0;
        const check = async (): Promise<Day> => {
            github.clearRequests();
            const job = await site.runJob("market", "links");
            if (job.status !== 200) throw new Error(`the links job answered ${String(job.status)}`);
            downloads += assetRequests("pine/tool", "GET").length;
            const current = await driver.detail(paul.jar, tool);
            return {states: Object.fromEntries(current.versions.map((entry) => [entry.version, entry.state])), heads: assetRequests("pine/tool", "HEAD").length};
        };
        const nextDay = async (): Promise<void> => {
            await site.advanceClock(DAY + 60_000);
            days.push(await check());
        };

        days.push(await check());
        await site.advanceClock(60 * 60 * 1000);
        sameDay = await check();

        // 第二天：1.2.0 的附件回来了。
        repository.upload(fileOf("1.2.0").tag, fileOf("1.2.0").file, fileOf("1.2.0").bytes);
        await site.advanceClock(23 * 60 * 60 * 1000);
        days.push(await check());
        // 第三天又没了，第四天还是没有。
        remove("1.2.0");
        await nextDay();
        await nextDay();
        downloadsDuringChecks = downloads;

        detail = await driver.detail(paul.jar, tool);
        redirectDetail = await driver.detail(paul.jar, redirected);
        index = await driver.publish();
        audit = await driver.audit();
    }, SETUP_MS);

    const included = {"1.0.0": "included", "1.1.0": "included", "1.2.0": "included", "1.3.0": "included"};

    it("每次检查对已收录版本的下载地址发 HEAD；第一天 404 与同一天再查一次都不撤", () => {
        expect(days[0]!.heads).toBeGreaterThanOrEqual(4);
        expect(days[0]!.states).toEqual(included);
        expect(sameDay.states).toEqual(included);
    });

    it("连续两天 404 的版本撤下，原因记下载地址已失效；别的错误（500）不撤", () => {
        expect(days[1]!.states).toEqual({...included, "1.0.0": "withdrawn"});
        expect(byVersion(detail, "1.0.0")).toMatchObject({state: "withdrawn", withdrawnReason: "下载地址已失效"});
        expect(byVersion(detail, "1.1.0")).toMatchObject({state: "included"});
        expect(byVersion(detail, "1.3.0")).toMatchObject({state: "included"});
    });

    it("中间好过一天的要重新数：隔天的两次 404 不算连续，再连续一天才撤", () => {
        expect(days[2]!.states["1.2.0"]).toBe("included");
        expect(days[3]!.states["1.2.0"]).toBe("withdrawn");
    });

    it("撤下的版本不在索引里；检查不重新下载附件", () => {
        expect(versionsIn(index, tool)).toEqual(["1.1.0", "1.3.0"]);
        expect(downloadsDuringChecks).toBe(0);
    });

    it("下载地址跳到名单外的主机只记告警，不撤下", () => {
        expect(byVersion(redirectDetail, "1.0.0")).toMatchObject({state: "included"});
        expect(redirectWarnings.length).toBeGreaterThan(0);
    });

    it("市场自动做的撤下记进审计，操作者是市场自己", () => {
        expect(audit.filter((item) => item.object === `${tool}@1.0.0` && item.action === "withdraw_version")).toEqual([
            expect.objectContaining({actor: {kind: "system", userId: null}, reason: "下载地址已失效"}),
        ]);
    });
});
