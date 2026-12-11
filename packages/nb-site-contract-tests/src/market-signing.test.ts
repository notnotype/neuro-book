/**
 * 官方插件市场的签名与从备份恢复（[`site.market`](../../../docs/specs/site/market.md) 输出 13 到 16、20，验收 5、9）：
 * 何时重签、签发时刻单调、换钥、签名失败时照发原来那一对、恢复旧库后用线上索引补回。
 *
 * 空索引与签名文件的形状、没变化时 24 小时重签、时间回退拒签、库退回旧备份时继续发盘上那一对，在 `market-config.test.ts`。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {chmod, copyFile, mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {MARKET_INDEX_PATH, type AuditItem, type Ban, type PluginDetail} from "@notnotype/nb-site-market-contract";

import {backupsDir, listBackups} from "./testing/backup";
import {startFakeGithub, type FakeGithub, type FakeRepository} from "./testing/fake-github";
import {fetchPublished, loginToMarket, marketEnv, marketFetch, marketReady, marketReadyWhen, startMarketSite, writeKeyFile, type MarketReady, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {backupMarket, blockedFor, marketCommand, moderation, paired, publishedWhen, reloginAdmin, restartMarket, versionsIn, type Moderation} from "./testing/market-moderation";
import {byVersion, marketDriver, outcome, parseIndex, releasePackage, type MarketDriver, type PublishedIndex} from "./testing/market-publishing";
import {generateSigningKey, signSample, verifiesWith, type SigningKey} from "./testing/market-signature";
import {useSiteSandbox, type CommandResult, type Env, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("market-signing");
const HOUR = 60 * 60 * 1000;
const SETUP_MS = 90_000;

let github: FakeGithub;

beforeAll(() => {
    github = startFakeGithub();
});

afterAll(async () => {
    await github?.close();
});

/** 只有市场（没有账号）的一个进程：内容变化经应急命令行做。 */
interface Bare {
    readonly dataDir: string;
    readonly env: Env;
    readonly key: SigningKey;
}

async function bareMarket(): Promise<Bare> {
    const key = generateSigningKey();
    const env = marketEnv({keyFile: await writeKeyFile(sandbox, key.privatePem), githubUrl: github.url});
    return {dataDir: await sandbox.dataDir(), env, key};
}

async function serve(bare: Bare, env: Env = bare.env): Promise<SiteProcess> {
    const site = await sandbox.start({dataDir: bare.dataDir, env});
    await site.ready();
    return site;
}

const read = async (site: SiteProcess): Promise<PublishedIndex> => parseIndex(await fetchPublished(site.url));

async function publishNow(site: SiteProcess): Promise<PublishedIndex> {
    await site.runJob("market", "publish");
    return read(site);
}

async function banByCommand(bare: Bare, id: string): Promise<void> {
    const result = await marketCommand(sandbox, bare, ["ban", id, "*", "--reason", "signing"]);
    if (result.exitCode !== 0) throw new Error(`market ban ${id} exited ${String(result.exitCode)}: ${result.stderr}`);
}

/** 经命令行封禁并跑一次 `publish`，等它进对外文件。服务自己多久发现命令行做的改动在 `market-moderation.test.ts` 里测。 */
async function change(bare: Bare, site: SiteProcess, id: string): Promise<PublishedIndex> {
    await banByCommand(bare, id);
    await site.runJob("market", "publish");
    return publishedWhen(site.url, (published) => blockedFor(published, id).length === 1);
}

const signedAt = (published: PublishedIndex): number => Date.parse(published.published.file!.generatedAt);
const samePair = (published: PublishedIndex): {index: string; signature: string} => ({index: published.published.index.text, signature: published.published.signature.text});

describe("何时重签（输出 14）", () => {
    let bare: Bare;
    let initial: PublishedIndex;
    let idle: PublishedIndex;
    let idleHourLater: PublishedIndex;
    let changed: PublishedIndex;
    let oldEtag: MarketResponse;
    let almostDay: PublishedIndex;
    let day: PublishedIndex;

    beforeAll(async () => {
        bare = await bareMarket();
        const site = await serve(bare);
        initial = await read(site);
        idle = await publishNow(site);
        await site.advanceClock(HOUR);
        idleHourLater = await publishNow(site);
        changed = await change(bare, site, "sign.changed");
        oldEtag = await marketFetch(site.url, MARKET_INDEX_PATH, {headers: {"If-None-Match": initial.published.index.headers.get("etag")!}});
        await site.advanceClock(23 * HOUR);
        almostDay = await publishNow(site);
        await site.advanceClock(HOUR);
        day = await publishNow(site);
    }, SETUP_MS);

    it("内容没变、不到 24 小时：两个文件都不动", () => {
        expect(samePair(idle)).toEqual(samePair(initial));
        expect(samePair(idleHourLater)).toEqual(samePair(initial));
    });

    it("索引变了就重签：新签名对应新索引、能验过、签发时刻更晚；旧 ETag 的条件请求拿到新内容", () => {
        expect(changed.published.index.text).not.toBe(initial.published.index.text);
        expect(changed.published.index.headers.get("etag")).not.toBe(initial.published.index.headers.get("etag"));
        expect(paired(changed)).toBe(true);
        expect(verifiesWith(changed.published.file!, bare.key)).toBe(true);
        expect(signedAt(changed)).toBeGreaterThan(signedAt(initial));
        expect(oldEtag.status).toBe(200);
        expect(oldEtag.bytes).toEqual(changed.published.index.bytes);
    });

    it("24 小时从最近一次签发起算：23 小时时不动，满 24 小时只换签名文件", () => {
        expect(samePair(almostDay)).toEqual(samePair(changed));
        expect(day.published.index.text).toBe(changed.published.index.text);
        expect(day.published.signature.text).not.toBe(changed.published.signature.text);
        expect(signedAt(day) - signedAt(changed)).toBeGreaterThanOrEqual(24 * HOUR);
        expect(verifiesWith(day.published.file!, bare.key)).toBe(true);
    });
});

describe("签发时刻单调与换钥（输出 15、边界与兼容）", () => {
    let bare: Bare;
    let next: SigningKey;
    let ahead: PublishedIndex;
    let restarted: PublishedIndex;
    let second: PublishedIndex;
    let third: PublishedIndex;
    let rekeyed: PublishedIndex;

    beforeAll(async () => {
        bare = await bareMarket();
        const forward = await serve(bare);
        await forward.advanceClock(12 * HOUR);
        ahead = await change(bare, forward, "sign.ahead");
        await forward.stop();

        // 重启后偏移归零：本机时间比上次签发早 12 小时，不到一天。
        const back = await serve(bare);
        restarted = await publishNow(back);
        second = await change(bare, back, "sign.second");
        third = await change(bare, back, "sign.third");
        await back.stop();

        next = generateSigningKey();
        const rekeyedSite = await serve(bare, {...bare.env, NB_SITE_MARKET_SIGNING_KEY_FILE: await writeKeyFile(sandbox, next.privatePem)});
        rekeyed = await read(rekeyedSite);
    }, SETUP_MS);

    it("重启后内容没变：照发原来那一对", () => {
        expect(signedAt(ahead) - Date.now()).toBeGreaterThan(11 * HOUR);
        expect(samePair(restarted)).toEqual(samePair(ahead));
    });

    it("本机时间落后于上次签发（不到一天）时照签，签发时刻取上次加 1 秒", () => {
        expect(signedAt(second) - signedAt(ahead)).toBe(1_000);
        expect(signedAt(third) - signedAt(second)).toBe(1_000);
        expect(verifiesWith(third.published.file!, bare.key)).toBe(true);
        expect(Date.parse(third.published.file!.validUntil) - signedAt(third)).toBe(7 * 24 * HOUR);
    });

    it("换一把钥启动：监听时就发新钥签的一对，签发时刻仍往后走", () => {
        expect(rekeyed.published.file!.keyId).toBe(next.keyId);
        expect(verifiesWith(rekeyed.published.file!, next)).toBe(true);
        expect(paired(rekeyed)).toBe(true);
        expect(signedAt(rekeyed)).toBeGreaterThan(signedAt(third));
    });
});

/** 故障注入：把对外文件所在的目录（`site.operations` 数据目录布局里的 `market/public/`）改成不可写，签名就写不出去。 */
describe("签名写不出去时已发布的文件不动，超过 48 小时记告警（输出 15、失败与恢复）", () => {
    let bare: Bare;
    let publicDir: string;
    let before: PublishedIndex;
    let failed: PublishedIndex;
    let failedReady: MarketReady;
    let muchLater: PublishedIndex;
    let warnings: readonly Readonly<Record<string, unknown>>[];
    let recovered: PublishedIndex;
    let recoveredReady: MarketReady;

    beforeAll(async () => {
        bare = await bareMarket();
        publicDir = join(bare.dataDir, "market", "public");
        const site = await serve(bare);
        before = await change(bare, site, "sign.before");
        await chmod(publicDir, 0o500);
        await banByCommand(bare, "sign.blocked");
        failed = await publishNow(site);
        failedReady = await marketReadyWhen(site, (ready) => typeof ready.details?.lastPublishError === "string");
        const seen = site.logs().length;
        await site.advanceClock(49 * HOUR);
        muchLater = await publishNow(site);
        warnings = site
            .logs()
            .slice(seen)
            .filter((line) => line.level === "warn" && String(line.event).startsWith("market."));

        await chmod(publicDir, 0o700);
        await site.runJob("market", "publish");
        recovered = await publishedWhen(site.url, (published) => blockedFor(published, "sign.blocked").length === 1);
        recoveredReady = await marketReadyWhen(site, (ready) => ready.details?.lastPublishError === null);
    }, SETUP_MS);

    afterAll(async () => {
        // 沙箱要删得掉这个目录。
        await chmod(publicDir, 0o700).catch(() => undefined);
    });

    it("两个文件保持原样，健康检查报出失败码与最近一次成功签名的时刻", () => {
        expect(samePair(failed)).toEqual(samePair(before));
        expect(samePair(muchLater)).toEqual(samePair(before));
        expect(typeof failedReady.details?.lastPublishError).toBe("string");
        expect(Math.abs(Date.parse(String(failedReady.details?.lastSignedAt)) - signedAt(before))).toBeLessThan(5_000);
    });

    it("超过 48 小时没签成记告警诊断", () => {
        expect(warnings.length).toBeGreaterThan(0);
    });

    it("能写之后重新签发，失败码清掉", () => {
        expect(blockedFor(recovered, "sign.blocked")).toHaveLength(1);
        expect(verifiesWith(recovered.published.file!, bare.key)).toBe(true);
        expect(recoveredReady.details?.lastPublishError).toBeNull();
    });
});

/**
 * 拒签比的是“上次发布的签发时刻”（输出 15）。写不出去的那几次没有发布过任何东西：本机时间超前时签名失败、
 * 时间改回来之后，上次发布的仍是超前之前那一次。
 */
describe("没写出去的签名不算上次发布：失败期间本机时间超前，改回后照常签发（输出 15）", () => {
    let bare: Bare;
    let publicDir: string;
    let recovered: PublishedIndex;
    let ready: MarketReady;

    beforeAll(async () => {
        bare = await bareMarket();
        publicDir = join(bare.dataDir, "market", "public");
        const ahead = await serve(bare);
        await chmod(publicDir, 0o500);
        await ahead.advanceClock(49 * HOUR);
        await banByCommand(bare, "sign.skew");
        await ahead.runJob("market", "publish");
        await ahead.stop();
        await chmod(publicDir, 0o700);

        const back = await serve(bare);
        await back.runJob("market", "publish");
        recovered = await publishedWhen(back.url, (published) => blockedFor(published, "sign.skew").length === 1, 3_000);
        ready = await marketReady(back);
    }, SETUP_MS);

    afterAll(async () => {
        await chmod(publicDir, 0o700).catch(() => undefined);
    });

    it("改回时间并能写之后签得出来", () => {
        expect(ready.details?.lastPublishError).toBeNull();
        expect(blockedFor(recovered, "sign.skew")).toHaveLength(1);
    });
});

describe("启动时签名失败：先发盘上原来那一对（输出 16）", () => {
    let bare: Bare;
    let publicDir: string;
    let before: PublishedIndex;
    let started: PublishedIndex;
    let ready: MarketReady;
    let recovered: PublishedIndex;

    beforeAll(async () => {
        bare = await bareMarket();
        publicDir = join(bare.dataDir, "market", "public");
        const first = await serve(bare);
        before = await read(first);
        await first.stop();
        await banByCommand(bare, "sign.offline");
        await chmod(publicDir, 0o500);
        const second = await serve(bare);
        started = await read(second);
        ready = await marketReadyWhen(second, (value) => typeof value.details?.lastPublishError === "string");
        await chmod(publicDir, 0o700);
        await second.runJob("market", "publish");
        recovered = await publishedWhen(second.url, (published) => blockedFor(published, "sign.offline").length === 1);
    }, SETUP_MS);

    afterAll(async () => {
        await chmod(publicDir, 0o700).catch(() => undefined);
    });

    it("服务照常起来，发的还是原来那一对，健康检查报出", () => {
        expect(samePair(started)).toEqual(samePair(before));
        expect(ready.modules.market).toBe("ready");
        expect(typeof ready.details?.lastPublishError).toBe("string");
    });

    it("之后签得成时停机期间的封禁进索引", () => {
        expect(blockedFor(recovered, "sign.offline")).toHaveLength(1);
        expect(paired(recovered)).toBe(true);
    });
});

/**
 * 验收 9。备份之后做的事：撤下 `maple.tool@1.1.0`、下架 `maple.extra`、封禁 `maple.late`、撤销备份前就有的 `maple.old` 封禁、
 * 收录 `maple.tool@1.2.0`（之后又发十个预发布把它挤出 `releases.atom`，所以只有从索引补回才会再去查它）、
 * 登记并收录一个新插件 `maple.newer`。
 * 然后停服、只换回库文件、启动。
 */
describe("从备份恢复（输出 20、21，验收 9）", () => {
    const tool = "maple.tool";
    const extra = "maple.extra";
    let market: MarketSite;
    let author: MarketUser;
    let driver: MarketDriver;
    let mod: Moderation;
    let latest: PublishedIndex;
    let served: PublishedIndex;
    let servedAfterJob: PublishedIndex;
    let pendingReady: MarketReady;

    interface Snapshot {
        readonly bans: readonly string[];
        readonly tool: readonly string[];
        readonly extraDelisted: boolean;
    }
    let untouched: Snapshot;
    const rejections = new Map<string, {readonly result: CommandResult; readonly after: Snapshot}>();
    let beforeImport: PluginDetail;
    let dry: CommandResult;
    let dryBans: readonly Ban[];
    let dryState: Snapshot;
    let dryReady: MarketReady;
    let dryServed: PublishedIndex;
    let queued: PluginDetail;
    let applied: CommandResult;
    let rebuilt: PublishedIndex;
    let appliedReady: MarketReady;
    let appliedTool: PluginDetail;
    let appliedExtra: PluginDetail;
    let appliedBans: readonly Ban[];
    let audit: readonly AuditItem[];
    let reapproved: string;
    let reapprovedIndex: PublishedIndex;

    const active = (bans: readonly Ban[]): string[] =>
        bans
            .filter((ban) => ban.revokedAt === null)
            .map((ban) => ban.pluginId)
            .sort();

    const state = async (): Promise<Snapshot> => ({
        bans: active(await mod.bans()),
        tool: (await driver.detail(author.jar, tool)).versions.map((entry) => `${entry.version} ${entry.state}`).sort(),
        extraDelisted: (await driver.detail(author.jar, extra)).delisted,
    });

    beforeAll(async () => {
        const first = await startMarketSite(sandbox, github);
        const firstDriver = marketDriver(first);
        const firstMod = moderation(first);
        const mia = await firstDriver.author("mia", "maple");
        const include = async (id: string, path: string, versions: readonly string[]): Promise<FakeRepository> => {
            const repository = github.repository(path);
            for (const version of versions) releasePackage(repository, {id, version});
            await firstDriver.register(mia.jar, id, repository.path);
            const approval = await firstDriver.approve(id, versions);
            if (outcome(approval) !== "2xx") throw new Error(`approving ${id} answered ${outcome(approval)}`);
            return repository;
        };
        const repository = await include(tool, "maple/tool", ["1.0.0", "1.1.0"]);
        await include(extra, "maple/extra", ["1.0.0"]);
        const ban = async (id: string, note?: string): Promise<void> => {
            const response = await firstMod.ban({id, versions: "*", reason: `public ${id}`, ...(note === undefined ? {} : {note})});
            if (outcome(response) !== "2xx") throw new Error(`banning ${id} answered ${outcome(response)}`);
        };
        await ban("maple.kept");
        await ban("maple.old");
        // 一对比备份旧的：里面有一条后来撤销了的封禁，被收下就看得出来。
        await ban("maple.stale");
        const older = await firstDriver.publish();
        await firstMod.revokeBan(await firstMod.activeBanId("maple.stale"), "撤销");
        await firstDriver.publish();
        await backupMarket(sandbox, first);
        const copy = join(backupsDir(first.dataDir), listBackups(first.dataDir).at(-1)!, "market.db");

        await firstMod.withdraw(mia.jar, tool, "1.1.0", "出事了");
        await firstMod.delist(mia.jar, extra);
        await ban("maple.late", "备份之后加的");
        await firstMod.revokeBan(await firstMod.activeBanId("maple.old"), "撤销");
        releasePackage(repository, {id: tool, version: "1.2.0"});
        await firstDriver.pollPlugin(mia.jar, tool);
        for (let index = 0; index < 10; index += 1) repository.release(`v2.0.0-pre.${String(index)}`);
        await include("maple.newer", "maple/newer", ["1.0.0"]);
        latest = await firstDriver.publish();
        if (versionsIn(latest, tool).join() !== "1.0.0,1.2.0") throw new Error(`unexpected index before the restore: ${latest.published.index.text}`);
        await first.site.stop();

        for (const suffix of ["", "-wal", "-shm"]) await rm(join(first.dataDir, `market.db${suffix}`), {force: true});
        await copyFile(copy, join(first.dataDir, "market.db"));
        market = await reloginAdmin(await restartMarket(sandbox, first));
        driver = marketDriver(market);
        mod = moderation(market);
        const accountJar = await market.accountLogin(market.site.url, "mia");
        author = {...mia, accountJar, jar: await loginToMarket(market.site.url, accountJar, market.client)};

        served = await read(market.site);
        servedAfterJob = await publishNow(market.site);
        pendingReady = await marketReady(market.site);
        untouched = await state();

        // 被拒的几种。每种都带上一条库里没有的封禁，部分被收下就看得出来。
        const forged = new TextEncoder().encode(
            `${JSON.stringify({...latest.index, blocked: [...(latest.index.blocked ?? []), {id: "maple.forged", versions: "*", reason: "forged", at: "2026-01-01T00:00:00.000Z"}]})}\n`,
        );
        const attempt = async (name: string, index: Uint8Array, signature: string | undefined): Promise<void> => {
            const directory = join(sandbox.root, `restore-${String(rejections.size)}`);
            await mkdir(directory);
            await writeFile(join(directory, "index.json"), index);
            if (signature !== undefined) await writeFile(join(directory, "index.json.sig"), signature);
            const result = await marketCommand(sandbox, market, ["import-bans", join(directory, "index.json"), "--apply"]);
            rejections.set(name, {result, after: await state()});
        };
        // 本站的钥签的、签发时刻合格，但内容有一项不合格：旁边那条合格的新封禁也不能进库。
        const malformed = new TextEncoder().encode(
            `${JSON.stringify({
                ...latest.index,
                blocked: [...(latest.index.blocked ?? []), {id: "maple.forged", versions: "*", reason: "fine", at: "2026-01-01T00:00:00.000Z"}, {id: "maple.broken", versions: "not a range", reason: "broken", at: "2026-01-01T00:00:00.000Z"}],
            })}\n`,
        );
        await attempt("本站签的但内容不合格", malformed, JSON.stringify(signSample(market.key, malformed, new Date(Date.now() + HOUR))));
        await attempt("索引被改过（与签名对不上）", forged, latest.published.signature.text);
        await attempt("别的钥签的", forged, JSON.stringify(signSample(generateSigningKey(), forged, new Date(Date.now() + HOUR))));
        await attempt("签发时刻早于库里记的", older.published.index.bytes, older.published.signature.text);
        await attempt("旁边没有签名文件", latest.published.index.bytes, undefined);

        beforeImport = await driver.pollPlugin(author.jar, tool);

        const exported = join(sandbox.root, "restore-latest");
        await mkdir(exported);
        await writeFile(join(exported, "index.json"), latest.published.index.bytes);
        await writeFile(join(exported, "index.json.sig"), latest.published.signature.bytes);
        dry = await marketCommand(sandbox, market, ["import-bans", join(exported, "index.json")]);
        dryBans = await mod.bans();
        dryState = await state();
        dryReady = await marketReady(market.site);
        dryServed = await publishNow(market.site);
        await driver.poll();
        queued = await driver.settled(author.jar, tool, (detail) => byVersion(detail, "1.2.0")?.sha256 != null);

        applied = await marketCommand(sandbox, market, ["import-bans", join(exported, "index.json"), "--apply"]);
        // 不跑任务：应急命令做的改动由服务自己在一分钟内体现。
        rebuilt = await publishedWhen(market.site.url, (published) => blockedFor(published, "maple.late").length === 1 && signedAt(published) > signedAt(latest));
        appliedReady = await marketReadyWhen(market.site, (ready) => ready.details?.restorePending === false);
        appliedTool = await driver.detail(author.jar, tool);
        appliedExtra = await driver.detail(author.jar, extra);
        appliedBans = await mod.bans();
        audit = await driver.audit();

        reapproved = outcome(await driver.approve(tool, ["1.1.0"]));
        reapprovedIndex = await driver.publish();
    }, 3 * 60_000);

    it("启动后对外仍是恢复前的那一对（跑过 publish 也不换），健康检查报 restorePending", () => {
        expect(samePair(served)).toEqual(samePair(latest));
        expect(samePair(servedAfterJob)).toEqual(samePair(latest));
        expect(pendingReady.details?.restorePending).toBe(true);
    });

    it("换回来的库是备份时的样子", () => {
        expect(untouched).toEqual({bans: ["maple.kept", "maple.old"], tool: ["1.0.0 included", "1.1.0 included"], extraDelisted: false});
    });

    for (const name of ["本站签的但内容不合格", "索引被改过（与签名对不上）", "别的钥签的", "签发时刻早于库里记的", "旁边没有签名文件"]) {
        it(`${name}：整次失败，库不变`, () => {
            const {result, after} = rejections.get(name)!;
            expect(result.exitCode).not.toBe(0);
            expect(typeof result.failure?.code).toBe("string");
            expect(result.failure?.code).not.toBe("internal");
            expect(after).toEqual(untouched);
        });
    }

    it("不带 --apply：只补进库里没有的封禁（备注记从索引补回），版本与插件不动，仍是 restorePending、仍发原来那一对", () => {
        expect(dry.exitCode).toBe(0);
        expect(dryBans.filter((ban) => ban.pluginId === "maple.late")).toEqual([expect.objectContaining({versions: "*", reason: "public maple.late", note: "从索引补回", revokedAt: null})]);
        expect(dryState).toEqual({...untouched, bans: ["maple.kept", "maple.late", "maple.old"]});
        expect(dryReady.details?.restorePending).toBe(true);
        expect(samePair(dryServed)).toEqual(samePair(latest));
    });

    it("不带 --apply 时列出库与索引的差异：被撤下的版本所在插件、整个缺掉的插件、索引里没有的封禁", () => {
        const listed = `${dry.stdout}\n${dry.stderr}`;
        expect([tool, extra, "maple.old"].filter((id) => !listed.includes(id))).toEqual([]);
    });

    it("列出的差异含索引里有而库里没登记的插件", () => {
        expect(`${dry.stdout}\n${dry.stderr}`).toContain("maple.newer");
    });

    it("索引里有、库里没有记录的版本排进检查：已经不在发布列表里的版本也查到了", () => {
        expect(byVersion(beforeImport, "1.2.0")).toBeUndefined();
        expect(byVersion(queued, "1.2.0")).toMatchObject({version: "1.2.0", sha256: expect.any(String)});
    });

    it("带 --apply：restorePending 解除，一分钟内签出新索引，补回的封禁在里面、库里还生效的封禁没被撤", () => {
        expect(applied.exitCode).toBe(0);
        expect(appliedReady.details?.restorePending).toBe(false);
        expect((rebuilt.index.blocked ?? []).map((ban) => ban.id).sort()).toEqual(["maple.kept", "maple.late", "maple.old"]);
        expect(active(appliedBans)).toEqual(["maple.kept", "maple.late", "maple.old"]);
        expect(paired(rebuilt)).toBe(true);
        expect(verifiesWith(rebuilt.published.file!, market.key)).toBe(true);
    });

    it("带 --apply：备份之后撤下的版本退回待批准、下架的插件下架，新索引里都没有", () => {
        expect(byVersion(appliedTool, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["restore"]});
        expect(byVersion(appliedTool, "1.0.0")).toMatchObject({state: "included"});
        expect(appliedExtra.delisted).toBe(true);
        expect(versionsIn(rebuilt, tool)).toEqual(["1.0.0", "1.2.0"]);
        expect(rebuilt.index.plugins.map((plugin) => plugin.id)).not.toContain(extra);
    });

    it("从索引补回记进审计，操作者是应急命令行", () => {
        expect(audit).toContainEqual(expect.objectContaining({action: "import_bans", actor: {kind: "cli", userId: null}}));
    });

    it("退回待批准的版本能重新批准收录", () => {
        expect(reapproved).toBe("2xx");
        expect(versionsIn(reapprovedIndex, tool)).toEqual(["1.0.0", "1.1.0", "1.2.0"]);
    });
});
