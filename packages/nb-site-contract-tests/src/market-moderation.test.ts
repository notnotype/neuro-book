/**
 * 官方插件市场的处置（[`site.market`](../../../docs/specs/site/market.md) 输出 1、4、16、18、19、21，状态与转换，验收 4）：
 * 撤下、下架与恢复、封禁与撤销、冻结与转让、账号被封禁、应急命令行封禁、一分钟内体现在索引里。
 *
 * 场景的动作都在各组的 `beforeAll` 里按顺序做完、把结果记下来，用例只读。审计（输出 21）在各组里顺带核对。
 * 释放未验证的登记在 `market-accounts.test.ts`，这里只测验证过的登记释放不了。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {identityPath} from "@notnotype/nb-site-identity-contract";
import {MARKET_AUTH_PREFIX, MARKET_LIMITS, MARKET_PATHS, type AuditItem, type Ban, type CreateBanRequest, type MarketMeResponse, type PluginDetail} from "@notnotype/nb-site-market-contract";

import {startFakeGithub, type FakeGithub, type FakeRepository} from "./testing/fake-github";
import {countFirstPartyGrants, readPublisherFreeze} from "./testing/backup";
import {identityRequest} from "./testing/identity";
import {fetchPublished, loginToMarket, marketApi, marketFetch, nextIp, startMarketSite, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {blockedFor, marketCommand, moderation, paired, publishedWhen, versionsIn, type Moderation} from "./testing/market-moderation";
import {byVersion, marketDriver, outcome, parseIndex, refusal, releasePackage, type IndexBan, type MarketDriver, type PublishedIndex} from "./testing/market-publishing";
import {signSample, verifiesWith} from "./testing/market-signature";
import {useSiteSandbox, type CommandResult} from "./testing/site";

const sandbox = useSiteSandbox("market-moderation");
const SETUP_MS = 90_000;
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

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

/** 登记一个插件并批准给出的版本：仓库里这些版本都发好，批准后都已收录。 */
async function includedPlugin(stage: Stage, author: MarketUser, id: string, repositoryPath: string, versions: readonly string[]): Promise<FakeRepository> {
    const repository = github.repository(repositoryPath);
    for (const version of versions) releasePackage(repository, {id, version});
    await stage.driver.register(author.jar, id, repository.path);
    const approval = await stage.driver.approve(id, versions);
    if (outcome(approval) !== "2xx") throw new Error(`approving ${id} answered ${outcome(approval)}`);
    return repository;
}

/** 登记一个插件、让第一个版本停在待批准。 */
async function pendingPlugin(stage: Stage, author: MarketUser, id: string, repositoryPath: string): Promise<FakeRepository> {
    const repository = github.repository(repositoryPath);
    releasePackage(repository, {id, version: "1.0.0"});
    const detail = await stage.driver.register(author.jar, id, repository.path);
    if (byVersion(detail, "1.0.0")?.state !== "pending") throw new Error(`${id}@1.0.0 is not pending: ${JSON.stringify(detail.versions)}`);
    return repository;
}

/** 轮询一次，等这个插件没有检查在进行或排队。冻结与下架的插件可以根本不检查，所以不等 `lastCheckAt` 变。 */
async function pollIdle(stage: Stage, author: MarketUser, id: string): Promise<PluginDetail> {
    await stage.driver.poll();
    return stage.driver.settled(author.jar, id, () => true);
}

const auditOf = (items: readonly AuditItem[], object: string): AuditItem[] => items.filter((item) => item.object === object);

/** 封禁与撤销封禁的审计里指着某个插件的那些；对象怎么写另有用例核对。 */
const banAudit = (items: readonly AuditItem[], pluginId: string): AuditItem[] =>
    items.filter((item) => (item.action === "add_ban" || item.action === "revoke_ban") && (item.object === pluginId || item.object.startsWith(`${pluginId}@`) || item.object.startsWith(`${pluginId} `)));

describe("撤下、下架、封禁、冻结与转让", () => {
    let stage: Stage;
    const authors = new Map<string, MarketUser>();
    const author = (publisher: string): MarketUser => {
        const found = authors.get(publisher);
        if (found === undefined) throw new Error(`no author holds ${publisher}`);
        return found;
    };
    let neverInMarket: {readonly userId: number};
    const adminActor = (): AuditItem["actor"] => ({kind: "admin", userId: stage.market.admin.userId});

    beforeAll(async () => {
        stage = await openStage();
        for (const [username, publisher] of [
            ["ana", "aspen"],
            ["bob", "birch"],
            ["cora", "cedar"],
            ["dina", "dahlia"],
            ["emil", "elm"],
            ["fay", "fir"],
            ["gus", "gorse"],
            ["hal", "hazel"],
        ] as const) {
            authors.set(publisher, await stage.driver.author(username, publisher));
        }
        for (const name of ["holly", "heath"]) {
            const claimed = await marketApi(stage.market.site.url, MARKET_PATHS.publishers, {method: "POST", jar: author("hazel").jar, body: {name}});
            if (outcome(claimed) !== "2xx") throw new Error(`claiming ${name} answered ${outcome(claimed)}`);
        }
        neverInMarket = await stage.market.createAccount("ivy");
    }, SETUP_MS);

    describe("撤下版本（输出 18、21）", () => {
        const id = "aspen.tool";
        let anonymous: MarketResponse;
        let byOther: MarketResponse;
        let unknownVersion: MarketResponse;
        let adminNoReason: MarketResponse;
        let adminLongReason: MarketResponse;
        let byAuthor: MarketResponse;
        let byAdmin: MarketResponse;
        let again: MarketResponse;
        let afterWithdrawals: PluginDetail;
        let indexAfterWithdrawals: PublishedIndex;
        let recheck: MarketResponse;
        let reused: PluginDetail;
        let indexAfterReuse: PublishedIndex;
        let releaseVerified: MarketResponse;
        let stillThere: PluginDetail;
        let lastWithdrawal: MarketResponse;
        let indexEmpty: PublishedIndex;
        let audit: readonly AuditItem[];

        beforeAll(async () => {
            const ana = author("aspen");
            const repository = await includedPlugin(stage, ana, id, "aspen/tool", ["1.0.0", "1.1.0", "1.2.0"]);
            anonymous = await marketApi(stage.market.site.url, MARKET_PATHS.versionWithdraw(id, "1.0.0"), {method: "POST", body: {}});
            byOther = await stage.mod.withdraw(author("birch").jar, id, "1.0.0");
            unknownVersion = await stage.mod.withdraw(ana.jar, id, "9.9.9");
            adminNoReason = await marketApi(stage.market.site.url, MARKET_PATHS.adminWithdraw(id, "1.0.0"), {method: "POST", jar: stage.market.admin.jar, body: {}});
            adminLongReason = await stage.mod.adminWithdraw(id, "1.0.0", "x".repeat(MARKET_LIMITS.reasonMax + 1));

            byAuthor = await stage.mod.withdraw(ana.jar, id, "1.1.0", "作者撤下的理由");
            byAdmin = await stage.mod.adminWithdraw(id, "1.2.0", "管理员撤下的理由");
            again = await stage.mod.adminWithdraw(id, "1.2.0", "再撤一次");
            afterWithdrawals = await stage.driver.detail(ana.jar, id);
            indexAfterWithdrawals = await stage.driver.publish();

            recheck = await stage.driver.recheck(ana.jar, id, "1.1.0");
            // 撤下的版本号换一个标签、换一份内容再发：版本号已经用过。
            releasePackage(repository, {id, version: "1.1.0", tag: "1.1.0", files: {"changed.txt": "second try"}});
            await stage.driver.pollPlugin(ana.jar, id);
            reused = (await stage.driver.checkNow(ana.jar, id)).detail;
            indexAfterReuse = await stage.driver.publish();

            releaseVerified = await stage.mod.release(id);
            stillThere = await stage.driver.detail(ana.jar, id);

            lastWithdrawal = await stage.mod.withdraw(ana.jar, id, "1.0.0");
            indexEmpty = await stage.driver.publish();
            audit = await stage.driver.audit();
        }, SETUP_MS);

        it("只有作者与管理员能撤：没登录 401，别的作者 403，没有的版本 404", () => {
            expect(outcome(anonymous)).toBe(refusal("unauthenticated"));
            expect(outcome(byOther)).toBe(refusal("forbidden"));
            expect(outcome(unknownVersion)).toBe(refusal("not_found"));
        });

        it("管理员撤下要写理由：没写或超过 500 字符是 400 bad_request", () => {
            expect(outcome(adminNoReason)).toBe(refusal("bad_request"));
            expect(outcome(adminLongReason)).toBe(refusal("bad_request"));
        });

        it("作者与管理员撤下后版本是已撤下、带理由，从索引里拿掉，其余照旧", () => {
            expect([outcome(byAuthor), outcome(byAdmin)]).toEqual(["2xx", "2xx"]);
            expect(byVersion(afterWithdrawals, "1.1.0")).toMatchObject({state: "withdrawn", withdrawnReason: "作者撤下的理由"});
            expect(byVersion(afterWithdrawals, "1.2.0")).toMatchObject({state: "withdrawn", withdrawnReason: "管理员撤下的理由"});
            expect(byVersion(afterWithdrawals, "1.0.0")).toMatchObject({state: "included", withdrawnReason: null});
            expect(versionsIn(indexAfterWithdrawals, id)).toEqual(["1.0.0"]);
        });

        it("只有已收录的版本能撤下：撤过的再撤是 409 review_stale", () => {
            expect(outcome(again)).toBe(refusal("review_stale"));
        });

        it("撤下是终态：不能重新检查（409 not_recheckable）；版本号换标签换内容再发也不收录", () => {
            expect(outcome(recheck)).toBe(refusal("not_recheckable"));
            expect(reused.versions.filter((entry) => entry.version === "1.1.0" && entry.state !== "withdrawn" && entry.state !== "check_failed")).toEqual([]);
            expect(versionsIn(indexAfterReuse, id)).toEqual(["1.0.0"]);
        });

        it("验证过的登记不能释放", () => {
            expect(releaseVerified.status).toBeGreaterThanOrEqual(400);
            expect(releaseVerified.status).toBeLessThan(500);
            expect(stillThere).toMatchObject({id, verified: true});
        });

        it("没有版本可列的插件不出现在索引里", () => {
            expect(outcome(lastWithdrawal)).toBe("2xx");
            expect(indexEmpty.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
        });

        it("审计记下管理员的撤下（操作者、对象、时刻、理由），不记作者的", () => {
            expect(auditOf(audit, `${id}@1.2.0`).filter((item) => item.action === "withdraw_version")).toEqual([
                expect.objectContaining({actor: adminActor(), reason: "管理员撤下的理由", at: expect.stringMatching(RFC3339_UTC)}),
            ]);
            expect(auditOf(audit, `${id}@1.1.0`).filter((item) => item.action === "withdraw_version")).toEqual([]);
            expect(auditOf(audit, `${id}@1.0.0`).filter((item) => item.action === "withdraw_version")).toEqual([]);
        });
    });

    describe("下架与恢复（输出 18、21）", () => {
        const id = "cedar.tool";
        const waiting = "cedar.waiting";
        let byOther: MarketResponse;
        let delisted: MarketResponse;
        let detailDelisted: PluginDetail;
        let indexDelisted: PublishedIndex;
        let whileDelisted: PluginDetail;
        let checkWhileDelisted: MarketResponse;
        let indexStill: PublishedIndex;
        let restoreByAuthor: MarketResponse;
        let restored: MarketResponse;
        let detailRestored: PluginDetail;
        let indexRestored: PublishedIndex;
        let collected: PluginDetail;
        let indexCollected: PublishedIndex;
        let adminDelisted: MarketResponse;
        let adminNoReason: MarketResponse;
        let indexAdminDelisted: PublishedIndex;
        let approveDelisted: MarketResponse;
        let withdrawPending: MarketResponse;
        let audit: readonly AuditItem[];

        beforeAll(async () => {
            const cora = author("cedar");
            const repository = await includedPlugin(stage, cora, id, "cedar/tool", ["1.0.0"]);
            byOther = await stage.mod.delist(author("birch").jar, id);
            delisted = await stage.mod.delist(cora.jar, id, "作者下架");
            detailDelisted = await stage.driver.detail(cora.jar, id);
            indexDelisted = await stage.driver.publish();

            releasePackage(repository, {id, version: "1.1.0"});
            whileDelisted = await pollIdle(stage, cora, id);
            checkWhileDelisted = (await stage.driver.checkNow(cora.jar, id)).response;
            indexStill = await stage.driver.publish();

            restoreByAuthor = await marketApi(stage.market.site.url, MARKET_PATHS.adminRestore(id), {method: "POST", jar: cora.jar});
            restored = await stage.mod.restore(id);
            detailRestored = await stage.driver.detail(cora.jar, id);
            indexRestored = await stage.driver.publish();
            collected = (await stage.driver.checkNow(cora.jar, id)).detail;
            indexCollected = await stage.driver.publish();

            adminNoReason = await marketApi(stage.market.site.url, MARKET_PATHS.adminDelist(id), {method: "POST", jar: stage.market.admin.jar, body: {}});
            adminDelisted = await stage.mod.adminDelist(id, "管理员下架的理由");
            indexAdminDelisted = await stage.driver.publish();

            await pendingPlugin(stage, cora, waiting, "cedar/waiting");
            withdrawPending = await stage.mod.withdraw(cora.jar, waiting, "1.0.0");
            await stage.mod.delist(cora.jar, waiting);
            approveDelisted = await stage.driver.approve(waiting, ["1.0.0"]);
            audit = await stage.driver.audit();
        }, SETUP_MS);

        it("别的作者下架不了（403 forbidden）；作者下架后标成已下架、整个插件从索引里拿掉", () => {
            expect(outcome(byOther)).toBe(refusal("forbidden"));
            expect(outcome(delisted)).toBe("2xx");
            expect(detailDelisted.delisted).toBe(true);
            expect(indexDelisted.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
        });

        it("下架期间不收录新版本；立即检查回 409 publisher_frozen", () => {
            expect(byVersion(whileDelisted, "1.1.0")?.state).not.toBe("included");
            expect(outcome(checkWhileDelisted)).toBe(refusal("publisher_frozen"));
            expect(indexStill.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
        });

        it("只有管理员能恢复；恢复后原来的版本回到索引", () => {
            expect(outcome(restoreByAuthor)).toBe(refusal("forbidden"));
            expect(outcome(restored)).toBe("2xx");
            expect(detailRestored.delisted).toBe(false);
            expect(versionsIn(indexRestored, id)).toContain("1.0.0");
        });

        it("恢复后下架期间发的版本经检查收录", () => {
            expect(byVersion(collected, "1.1.0")).toMatchObject({state: "included"});
            expect(versionsIn(indexCollected, id)).toEqual(["1.0.0", "1.1.0"]);
        });

        it("管理员下架任何插件，要写理由", () => {
            expect(outcome(adminNoReason)).toBe(refusal("bad_request"));
            expect(outcome(adminDelisted)).toBe("2xx");
            expect(indexAdminDelisted.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
        });

        it("待批准的版本撤不了（409 review_stale）", () => {
            expect(outcome(withdrawPending)).toBe(refusal("review_stale"));
        });

        it("下架的插件批准不了（409 publisher_frozen）", () => {
            expect(outcome(approveDelisted)).toBe(refusal("publisher_frozen"));
        });

        it("审计记下管理员的下架与恢复，不记作者的下架", () => {
            const records = auditOf(audit, id);
            expect(records.filter((item) => item.action === "delist_plugin")).toEqual([expect.objectContaining({actor: adminActor(), reason: "管理员下架的理由"})]);
            expect(records.filter((item) => item.action === "restore_plugin")).toEqual([expect.objectContaining({actor: adminActor()})]);
            expect(auditOf(audit, waiting).filter((item) => item.action === "delist_plugin")).toEqual([]);
        });
    });

    describe("封禁与撤销（输出 19、21，验收 4）", () => {
        const id = "dahlia.tool";
        const request: CreateBanRequest = {id, versions: "<2.0.0", reason: "公开的理由：1.x 带恶意代码", note: "内部备注 internal-only-7f3a"};
        const invalid: readonly (readonly [string, unknown])[] = [
            ["id 不是插件写法", {id: "no-dot", versions: "*", reason: "r"}],
            ["版本范围不是 semver 范围", {id, versions: "not a range", reason: "r"}],
            ["版本范围超过 256 字符", {id, versions: Array.from({length: 30}, () => "1.0.0").join(" || "), reason: "r"}],
            ["理由为空", {id, versions: "*", reason: ""}],
            ["理由超过 500 字符", {id, versions: "*", reason: "x".repeat(MARKET_LIMITS.reasonMax + 1)}],
            ["内部备注超过 500 字符", {id, versions: "*", reason: "r", note: "x".repeat(MARKET_LIMITS.reasonMax + 1)}],
            ["没给理由", {id, versions: "*"}],
            ["没给版本范围", {id, reason: "r"}],
            ["多了字段", {id, versions: "*", reason: "r", public: true}],
        ];
        const invalidResults = new Map<string, MarketResponse>();
        let byAuthor: MarketResponse;
        let bansAfterInvalid: readonly Ban[];
        let added: MarketResponse;
        let indexBanned: PublishedIndex;
        let listed: readonly Ban[];
        let indexDelisted: PublishedIndex;
        let revokeByAuthor: MarketResponse;
        let revokeNoReason: MarketResponse;
        let revokeUnknown: MarketResponse;
        let revoked: MarketResponse;
        let revokedTwice: MarketResponse;
        let indexRevoked: PublishedIndex;
        let listedAfter: readonly Ban[];
        let audit: readonly AuditItem[];

        beforeAll(async () => {
            const dina = author("dahlia");
            await includedPlugin(stage, dina, id, "dahlia/tool", ["1.0.0", "2.0.0"]);
            for (const [title, body] of invalid) {
                invalidResults.set(title, await marketApi(stage.market.site.url, MARKET_PATHS.adminBans, {method: "POST", jar: stage.market.admin.jar, body}));
            }
            byAuthor = await marketApi(stage.market.site.url, MARKET_PATHS.adminBans, {method: "POST", jar: dina.jar, body: request});
            bansAfterInvalid = await stage.mod.bans();

            added = await stage.mod.ban(request);
            indexBanned = await stage.driver.publish();
            listed = await stage.mod.bans();

            await stage.mod.delist(dina.jar, id);
            indexDelisted = await stage.driver.publish();

            const banId = await stage.mod.activeBanId(id);
            revokeByAuthor = await marketApi(stage.market.site.url, MARKET_PATHS.adminRevokeBan(banId), {method: "POST", jar: dina.jar, body: {reason: "r"}});
            revokeNoReason = await marketApi(stage.market.site.url, MARKET_PATHS.adminRevokeBan(banId), {method: "POST", jar: stage.market.admin.jar, body: {}});
            revokeUnknown = await stage.mod.revokeBan(999_999, "r");
            revoked = await stage.mod.revokeBan(banId, "撤销的理由");
            revokedTwice = await stage.mod.revokeBan(banId, "再撤一次");
            indexRevoked = await stage.driver.publish();
            listedAfter = await stage.mod.bans();
            audit = await stage.driver.audit();
        }, SETUP_MS);

        for (const [title] of invalid) {
            it(`写法不合格（${title}）是 400 bad_request`, () => {
                expect(outcome(invalidResults.get(title)!)).toBe(refusal("bad_request"));
            });
        }

        it("作者不能封禁（403 forbidden）；被拒的请求没有留下封禁", () => {
            expect(outcome(byAuthor)).toBe(refusal("forbidden"));
            expect(bansAfterInvalid.filter((ban) => ban.pluginId === id)).toEqual([]);
        });

        it("封禁带 id、范围、公开理由与时刻进索引的 blocked；版本仍列着，内部备注不出现在索引里", () => {
            expect(outcome(added)).toBe("2xx");
            expect(blockedFor(indexBanned, id)).toEqual([{id, versions: request.versions, reason: request.reason, at: expect.stringMatching(RFC3339_UTC)}]);
            expect(versionsIn(indexBanned, id)).toEqual(["1.0.0", "2.0.0"]);
            expect(indexBanned.published.index.text).not.toContain("internal-only-7f3a");
            expect(paired(indexBanned)).toBe(true);
            expect(verifiesWith(indexBanned.published.file!, stage.market.key)).toBe(true);
        });

        it("管理页看得到内部备注与操作者", () => {
            expect(listed.filter((ban) => ban.pluginId === id)).toEqual([
                expect.objectContaining({versions: request.versions, reason: request.reason, note: request.note, createdBy: adminActor(), revokedAt: null, revokedBy: null}),
            ]);
        });

        it("下架不带走封禁", () => {
            expect(indexDelisted.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
            expect(blockedFor(indexDelisted, id)).toHaveLength(1);
        });

        it("撤销只有管理员能做、要写理由，没有的编号 404", () => {
            expect(outcome(revokeByAuthor)).toBe(refusal("forbidden"));
            expect(outcome(revokeNoReason)).toBe(refusal("bad_request"));
            expect(outcome(revokeUnknown)).toBe(refusal("not_found"));
        });

        it("撤销后从索引里消失，管理页仍列着并标出撤销时刻与操作者", () => {
            expect(outcome(revoked)).toBe("2xx");
            expect(blockedFor(indexRevoked, id)).toEqual([]);
            expect(listedAfter.filter((ban) => ban.pluginId === id)).toEqual([expect.objectContaining({revokedAt: expect.stringMatching(RFC3339_UTC), revokedBy: adminActor()})]);
        });

        it("撤销已经撤销过的是 409 review_stale", () => {
            expect(outcome(revokedTwice)).toBe(refusal("review_stale"));
        });

        it("审计记下封禁与撤销（操作者、理由、时刻，对象指着这个插件）", () => {
            const records = banAudit(audit, id);
            expect(records.filter((item) => item.action === "add_ban")).toEqual([expect.objectContaining({actor: adminActor(), reason: request.reason, at: expect.stringMatching(RFC3339_UTC)})]);
            expect(records.filter((item) => item.action === "revoke_ban")).toEqual([expect.objectContaining({actor: adminActor(), reason: "撤销的理由"})]);
        });

        it("封禁审计的对象是合同包写明的写法：`插件 id 版本范围`", () => {
            expect(banAudit(audit, id).length).toBeGreaterThan(0);
            for (const item of banAudit(audit, id)) expect(item.object.startsWith(`${id} `) ? "ok" : item.object).toBe("ok");
        });
    });

    describe("冻结与解冻发布者（输出 1、21）", () => {
        const id = "elm.tool";
        const waiting = "elm.waiting";
        const broken = "elm.broken";
        let byAuthor: MarketResponse;
        let noReason: MarketResponse;
        let frozen: MarketResponse;
        let meFrozen: MarketMeResponse;
        let whileFrozen: PluginDetail;
        let check: MarketResponse;
        let recheck: MarketResponse;
        let approve: MarketResponse;
        let indexFrozen: PublishedIndex;
        let unfrozen: MarketResponse;
        let meActive: MarketMeResponse;
        let collected: PluginDetail;
        let audit: readonly AuditItem[];

        beforeAll(async () => {
            const emil = author("elm");
            const repository = await includedPlugin(stage, emil, id, "elm/tool", ["1.0.0"]);
            await pendingPlugin(stage, emil, waiting, "elm/waiting");
            const brokenRepository = github.repository("elm/broken");
            releasePackage(brokenRepository, {id: broken, version: "1.0.0", info: {sha256: "0".repeat(64)}});
            const brokenDetail = await stage.driver.register(emil.jar, broken, brokenRepository.path);
            if (byVersion(brokenDetail, "1.0.0")?.state !== "check_failed") throw new Error(`expected a failed check: ${JSON.stringify(brokenDetail.versions)}`);

            byAuthor = await marketApi(stage.market.site.url, MARKET_PATHS.adminFreezePublisher("elm"), {method: "POST", jar: emil.jar, body: {reason: "r"}});
            noReason = await marketApi(stage.market.site.url, MARKET_PATHS.adminFreezePublisher("elm"), {method: "POST", jar: stage.market.admin.jar, body: {}});
            frozen = await stage.mod.freeze("elm", "冻结的理由");
            meFrozen = await stage.mod.me(emil.jar);
            releasePackage(repository, {id, version: "1.1.0"});
            whileFrozen = await pollIdle(stage, emil, id);
            check = (await stage.driver.checkNow(emil.jar, id)).response;
            recheck = await stage.driver.recheck(emil.jar, broken, "1.0.0");
            approve = await stage.driver.approve(waiting, ["1.0.0"]);
            indexFrozen = await stage.driver.publish();

            unfrozen = await stage.mod.unfreeze("elm", "解冻的理由");
            meActive = await stage.mod.me(emil.jar);
            collected = (await stage.driver.checkNow(emil.jar, id)).detail;
            audit = await stage.driver.audit();
        }, SETUP_MS);

        it("只有管理员能冻结，要写理由", () => {
            expect(outcome(byAuthor)).toBe(refusal("forbidden"));
            expect(outcome(noReason)).toBe(refusal("bad_request"));
            expect(outcome(frozen)).toBe("2xx");
            expect(meFrozen.publishers.map(({name, state}) => ({name, state}))).toEqual([{name: "elm", state: "frozen"}]);
        });

        it("冻结后不收录新版本，已收录的保持原状", () => {
            expect(byVersion(whileFrozen, "1.1.0")?.state).not.toBe("included");
            expect(versionsIn(indexFrozen, id)).toEqual(["1.0.0"]);
            expect(indexFrozen.index.plugins.map((plugin) => plugin.id)).not.toContain(waiting);
        });

        it("冻结后立即检查、重新检查与批准都回 409 publisher_frozen", () => {
            expect(outcome(check)).toBe(refusal("publisher_frozen"));
            expect(outcome(recheck)).toBe(refusal("publisher_frozen"));
            expect(outcome(approve)).toBe(refusal("publisher_frozen"));
        });

        it("解冻后恢复收录", () => {
            expect(outcome(unfrozen)).toBe("2xx");
            expect(meActive.publishers[0]?.state).toBe("active");
            expect(byVersion(collected, "1.1.0")).toMatchObject({state: "included"});
        });

        it("审计记下冻结与解冻，对象是发布者名", () => {
            const records = auditOf(audit, "elm");
            expect(records.filter((item) => item.action === "freeze_publisher")).toEqual([expect.objectContaining({actor: adminActor(), reason: "冻结的理由"})]);
            expect(records.filter((item) => item.action === "unfreeze_publisher")).toEqual([expect.objectContaining({actor: adminActor(), reason: "解冻的理由"})]);
        });
    });

    describe("转让发布者名（输出 1、21）", () => {
        const id = "fir.tool";
        let byAuthor: MarketResponse;
        let toNobody: MarketResponse;
        let toNeverLoggedIn: MarketResponse;
        let toFull: MarketResponse;
        let ownerAfterRefusals: MarketMeResponse;
        let transferred: MarketResponse;
        let former: MarketMeResponse;
        let target: MarketMeResponse;
        let formerWithdraw: MarketResponse;
        let collected: PluginDetail;
        let audit: readonly AuditItem[];

        beforeAll(async () => {
            const fay = author("fir");
            const gus = author("gorse");
            const repository = await includedPlugin(stage, fay, id, "fir/tool", ["1.0.0"]);
            await stage.mod.freeze("fir", "转让前先冻结");
            byAuthor = await marketApi(stage.market.site.url, MARKET_PATHS.adminTransferPublisher("fir"), {method: "POST", jar: fay.jar, body: {username: "gus"}});
            toNobody = await stage.mod.transfer("fir", "nobody-here");
            toNeverLoggedIn = await stage.mod.transfer("fir", "ivy");
            toFull = await stage.mod.transfer("fir", "hal");
            ownerAfterRefusals = await stage.mod.me(fay.jar);

            transferred = await stage.mod.transfer("fir", "gus");
            former = await stage.mod.me(fay.jar);
            target = await stage.mod.me(gus.jar);
            formerWithdraw = await stage.mod.withdraw(fay.jar, id, "1.0.0");
            releasePackage(repository, {id, version: "1.1.0"});
            collected = (await stage.driver.checkNow(gus.jar, id)).detail;
            audit = await stage.driver.audit();
        }, SETUP_MS);

        it("只有管理员能转让；目标账号不存在或没登录过市场是 404 not_found", () => {
            expect(neverInMarket.userId).toBeGreaterThan(0);
            expect(outcome(byAuthor)).toBe(refusal("forbidden"));
            expect(outcome(toNobody)).toBe(refusal("not_found"));
            expect(outcome(toNeverLoggedIn)).toBe(refusal("not_found"));
        });

        it("目标账号已有 3 个发布者名时是 409 publisher_limit", () => {
            expect(outcome(toFull)).toBe(refusal("publisher_limit"));
        });

        it("被拒的转让什么都没改", () => {
            expect(ownerAfterRefusals.publishers.map(({name, state}) => ({name, state}))).toEqual([{name: "fir", state: "frozen"}]);
        });

        it("转让后名下的插件归目标账号并解冻", () => {
            expect(outcome(transferred)).toBe("2xx");
            expect(former.publishers).toEqual([]);
            expect(former.plugins.map((plugin) => plugin.id)).not.toContain(id);
            expect(target.publishers.map(({name, state}) => `${name} ${state}`).sort()).toEqual(["fir active", "gorse active"]);
            expect(target.plugins.map((plugin) => plugin.id)).toContain(id);
            expect(byVersion(collected, "1.1.0")).toMatchObject({state: "included"});
        });

        it("原作者不能再动它（403 forbidden）；审计记下转让", () => {
            expect(outcome(formerWithdraw)).toBe(refusal("forbidden"));
            expect(auditOf(audit, "fir").filter((item) => item.action === "transfer_publisher")).toEqual([expect.objectContaining({actor: adminActor()})]);
        });
    });
});

describe("作者账号被封禁后经 accounts 任务冻结发布者（输出 1、4）", () => {
    const id = "juniper.tool";
    const waiting = "juniper.waiting";
    const loggedOutId = "kapok.tool";
    let stage: Stage;
    let job: {readonly status: number};
    let signedIn: MarketMeResponse;
    let loggedOut: MarketMeResponse;
    let transferToBanned: MarketResponse;
    let transferAfterUnban: MarketResponse;
    let check: MarketResponse;
    let approve: MarketResponse;
    let whileFrozen: PluginDetail;
    let index: PublishedIndex;
    let collected: PluginDetail;
    let auditBeforeJob: readonly AuditItem[];
    let audit: readonly AuditItem[];

    beforeAll(async () => {
        stage = await openStage();
        const jan = await stage.driver.author("jan", "juniper");
        const kim = await stage.driver.author("kim", "kapok");
        await stage.driver.author("lou", "lilac");
        const repository = await includedPlugin(stage, jan, id, "juniper/tool", ["1.0.0"]);
        await pendingPlugin(stage, jan, waiting, "juniper/waiting");
        await includedPlugin(stage, kim, loggedOutId, "kapok/tool", ["1.0.0"]);
        // kim 退出市场：之后市场只能凭他最近一次登录得到的复核凭证发现账号状态。
        const logout = await marketFetch(stage.market.site.url, `${MARKET_AUTH_PREFIX}/logout`, {method: "POST", jar: kim.jar});
        if (logout.status >= 400) throw new Error(`market logout answered ${String(logout.status)}`);

        const act = async (userId: number, action: "ban" | "unban"): Promise<void> => {
            const response = await identityRequest(stage.market.site.url, identityPath.adminUserAction(userId, action), {method: "POST", jar: stage.market.admin.accountJar, from: nextIp()});
            if (response.status !== 200) throw new Error(`${action} answered ${String(response.status)}`);
        };
        await act(jan.userId, "ban");
        await act(kim.userId, "ban");
        // 读审计只用管理员的会话：任务跑之前市场还没有机会发现这两个账号的状态。
        auditBeforeJob = await stage.driver.audit();
        job = await stage.market.site.runJob("market", "accounts");
        audit = await stage.driver.audit();

        // 转让给被封禁的账号：先查转让，目标条件里“没被封禁”。
        transferToBanned = await stage.mod.transfer("lilac", "jan");

        await act(jan.userId, "unban");
        await act(kim.userId, "unban");
        // 解封后一小时内复核把 last_status 刷回 active：被封期间的转让拒绝不再成立（发布者仍冻结，解冻要管理员做）。
        await stage.market.site.runJob("market", "accounts");
        transferAfterUnban = await stage.mod.transfer("lilac", "jan");
        const again = async (user: MarketUser): Promise<MarketUser> => {
            const accountJar = await stage.market.accountLogin(stage.market.site.url, user.username);
            return {...user, accountJar, jar: await loginToMarket(stage.market.site.url, accountJar, stage.market.client)};
        };
        const janAgain = await again(jan);
        const kimAgain = await again(kim);
        signedIn = await stage.mod.me(janAgain.jar);
        loggedOut = await stage.mod.me(kimAgain.jar);

        releasePackage(repository, {id, version: "1.1.0"});
        whileFrozen = await pollIdle(stage, janAgain, id);
        check = (await stage.driver.checkNow(janAgain.jar, id)).response;
        approve = await stage.driver.approve(waiting, ["1.0.0"]);
        index = await stage.driver.publish();

        await stage.mod.unfreeze("juniper", "账号已解封");
        collected = (await stage.driver.checkNow(janAgain.jar, id)).detail;
    }, SETUP_MS);

    it("accounts 任务成功，账号解封后发布者仍是冻结的（解冻要管理员做），登录着与退出过的作者都一样", () => {
        expect(job.status).toBe(200);
        // jan 解封后又接了 lilac 转来的发布者（见下一条），那一个不是冻结的。
        expect(signedIn.publishers.map(({name, state}) => ({name, state})).sort((x, y) => x.name.localeCompare(y.name))).toEqual([
            {name: "juniper", state: "frozen"},
            {name: "lilac", state: "active"},
        ]);
        expect(loggedOut.publishers.map(({name, state}) => ({name, state}))).toEqual([{name: "kapok", state: "frozen"}]);
    });

    it("不能转让给被封禁的账号（400 bad_request）；解封并经下一轮复核后可以", () => {
        expect(outcome(transferToBanned)).toBe(refusal("bad_request"));
        expect(outcome(transferAfterUnban)).toBe("2xx");
    });

    it("冻结后不收录新版本、检查与批准回 409 publisher_frozen，已收录的版本保持原状", () => {
        expect(byVersion(whileFrozen, "1.1.0")?.state).not.toBe("included");
        expect(outcome(check)).toBe(refusal("publisher_frozen"));
        expect(outcome(approve)).toBe(refusal("publisher_frozen"));
        expect(versionsIn(index, id)).toEqual(["1.0.0"]);
        expect(versionsIn(index, loggedOutId)).toEqual(["1.0.0"]);
    });

    it("冻结是任务做的，记进审计，操作者是市场自己（输出 21）", () => {
        for (const publisher of ["juniper", "kapok"]) {
            expect(auditOf(auditBeforeJob, publisher)).toEqual([]);
            expect(auditOf(audit, publisher)).toEqual([expect.objectContaining({action: "freeze_publisher", actor: {kind: "system", userId: null}})]);
        }
    });

    it("管理员解冻后恢复收录", () => {
        expect(byVersion(collected, "1.1.0")).toMatchObject({state: "included"});
    });
});

describe("作者很久没登录市场、账号站的复核凭证早已清掉之后被封，accounts 任务仍冻结发布者（输出 4）", () => {
    const id = "mallow.tool";
    let stage: Stage;
    let job: {readonly status: number};
    let grantsAfterPurge: number;
    let publisher: {readonly state: string; readonly frozen_reason: string | null} | null;

    beforeAll(async () => {
        stage = await openStage();
        const mia = await stage.driver.author("mia", "mallow");
        await includedPlugin(stage, mia, id, "mallow/tool", ["1.0.0"]);
        // 过 14 天凭证到期、再过 1 天宽限，账号站的清理任务把凭证行删掉：之后拿凭证问不出任何东西，只能按用户 id 问。
        await stage.market.site.advanceClock(16 * 24 * 3_600_000);
        if ((await stage.market.site.runJob("identity", "purge")).status !== 200) throw new Error("identity purge failed");
        grantsAfterPurge = countFirstPartyGrants(stage.market.dataDir);
        const response = await identityRequest(stage.market.site.url, identityPath.adminUserAction(mia.userId, "ban"), {method: "POST", jar: stage.market.admin.accountJar, from: nextIp()});
        if (response.status !== 200) throw new Error(`ban answered ${String(response.status)}`);
        job = await stage.market.site.runJob("market", "accounts");
        // 拨过的是模块的时钟，账号站库用的 id_token 仍按真实时间签发，市场验它时按拨过的时间算：拨了之后没法再登录市场，
        // 所以直接读市场库里发布者的状态，不经过市场的会话。
        publisher = readPublisherFreeze(stage.market.dataDir, "mallow");
    }, SETUP_MS);

    it("前提：账号站里已经没有这个作者的凭证行", () => {
        expect(grantsAfterPurge).toBe(0);
    });

    it("accounts 任务成功，他的发布者因账号被封而冻结", () => {
        expect(job.status).toBe(200);
        expect(publisher).toEqual({state: "frozen", frozen_reason: "account_banned"});
    });
});

/** 这一组从不跑 `publish` 任务：对外文件的变化只能来自服务自己。 */
describe("处置在一分钟内体现在对外的索引与签名文件上（输出 16）", () => {
    const id = "linden.tool";
    let stage: Stage;
    const seen = new Map<string, PublishedIndex>();

    beforeAll(async () => {
        stage = await openStage();
        const lee = await stage.driver.author("lee", "linden");
        const repository = github.repository("linden/tool");
        releasePackage(repository, {id, version: "1.0.0"});
        releasePackage(repository, {id, version: "1.1.0"});
        await stage.driver.register(lee.jar, id, repository.path);
        const url = stage.market.site.url;
        const step = async (name: string, response: MarketResponse, match: (published: PublishedIndex) => boolean): Promise<void> => {
            if (outcome(response) !== "2xx") throw new Error(`${name} answered ${outcome(response)}`);
            seen.set(name, await publishedWhen(url, match));
        };
        const has = (...versions: string[]) => (published: PublishedIndex): boolean => versionsIn(published, id).join() === versions.join();

        seen.set("before", parseIndex(await fetchPublished(url)));
        await step("approve", await stage.driver.approve(id, ["1.0.0", "1.1.0"]), has("1.0.0", "1.1.0"));
        releasePackage(repository, {id, version: "1.2.0"});
        await stage.driver.pollPlugin(lee.jar, id);
        seen.set("auto", await publishedWhen(url, has("1.0.0", "1.1.0", "1.2.0")));
        await step("withdraw", await stage.mod.withdraw(lee.jar, id, "1.2.0"), has("1.0.0", "1.1.0"));
        await step("ban", await stage.mod.ban({id, versions: "*", reason: "latency"}), (published) => blockedFor(published, id).length === 1);
        await step("revoke", await stage.mod.revokeBan(await stage.mod.activeBanId(id), "latency over"), (published) => blockedFor(published, id).length === 0);
        await step("delist", await stage.mod.delist(lee.jar, id), has());
        await step("restore", await stage.mod.restore(id), has("1.0.0", "1.1.0"));
    }, 7 * 60_000);

    it("批准收录与自动收录", () => {
        expect(versionsIn(seen.get("before")!, id)).toEqual([]);
        expect(versionsIn(seen.get("approve")!, id)).toEqual(["1.0.0", "1.1.0"]);
        expect(versionsIn(seen.get("auto")!, id)).toEqual(["1.0.0", "1.1.0", "1.2.0"]);
    });

    it("撤下、封禁、撤销封禁、下架、恢复", () => {
        expect(versionsIn(seen.get("withdraw")!, id)).toEqual(["1.0.0", "1.1.0"]);
        expect(blockedFor(seen.get("ban")!, id)).toHaveLength(1);
        expect(blockedFor(seen.get("revoke")!, id)).toEqual([]);
        expect(versionsIn(seen.get("delist")!, id)).toEqual([]);
        expect(versionsIn(seen.get("restore")!, id)).toEqual(["1.0.0", "1.1.0"]);
    });

    it("每次变化后两个文件配得上、签名能验过", () => {
        for (const [name, published] of seen) {
            expect({name, paired: paired(published), verified: verifiesWith(published.published.file!, stage.market.key)}).toEqual({name, paired: true, verified: true});
        }
    });
});

describe("应急命令行封禁（输出 16、19、21，验收 4）", () => {
    let stage: Stage;
    let running: CommandResult;
    let indexRunning: PublishedIndex;
    let audit: readonly AuditItem[];
    const badArguments: readonly (readonly [string, readonly string[]])[] = [
        ["id 不是插件写法", ["ban", "no-dot", "*", "--reason", "r"]],
        ["版本范围不是 semver 范围", ["ban", "cli.bad", "not a range", "--reason", "r"]],
        ["理由超过 500 字符", ["ban", "cli.bad", "*", "--reason", "x".repeat(MARKET_LIMITS.reasonMax + 1)]],
        ["内部备注超过 500 字符", ["ban", "cli.bad", "*", "--reason", "r", "--note", "x".repeat(MARKET_LIMITS.reasonMax + 1)]],
        ["版本范围超过 256 字符", ["ban", "cli.bad", Array.from({length: 30}, () => "1.0.0").join(" || "), "--reason", "r"]],
    ];
    const badResults = new Map<string, CommandResult>();
    let bansAfterBad: readonly Ban[];
    let disabled: CommandResult;
    let missingReason: CommandResult;
    let withoutKey: CommandResult;
    let offline: CommandResult;
    let firstAfterStart: PublishedIndex;

    beforeAll(async () => {
        stage = await openStage();
        running = await marketCommand(sandbox, stage.market, ["ban", "cli.running", ">=1.0.0 <1.2.0", "--reason", "应急理由", "--note", "cli-secret-note-91c2"]);
        indexRunning = await publishedWhen(stage.market.site.url, (published) => blockedFor(published, "cli.running").length === 1);
        for (const [title, args] of badArguments) badResults.set(title, await marketCommand(sandbox, stage.market, args));
        missingReason = await marketCommand(sandbox, stage.market, ["ban", "cli.bad", "*"]);
        bansAfterBad = await stage.mod.bans();
        audit = await stage.driver.audit();
        disabled = await marketCommand(sandbox, stage.market, ["ban", "cli.disabled", "*", "--reason", "r"], {NB_SITE_MARKET_URL: undefined});
        withoutKey = await marketCommand(sandbox, stage.market, ["ban", "cli.nokey", "*", "--reason", "r"], {NB_SITE_MARKET_SIGNING_KEY_FILE: "/nonexistent/market.pem"});

        await stage.market.site.stop();
        offline = await marketCommand(sandbox, stage.market, ["ban", "cli.offline", "*", "--reason", "停机时封的"]);
        const site = await sandbox.start({dataDir: stage.market.dataDir, env: stage.market.env});
        // 监听之后的第一个请求就要带上：不等就绪、不重试。
        firstAfterStart = parseIndex(await fetchPublished(site.url));
    }, SETUP_MS);

    it("服务在运行时封禁：命令以 0 退出，一分钟内进签好的索引，内部备注不进索引", () => {
        expect(running.exitCode).toBe(0);
        expect(blockedFor(indexRunning, "cli.running")).toEqual([{id: "cli.running", versions: ">=1.0.0 <1.2.0", reason: "应急理由", at: expect.stringMatching(RFC3339_UTC)}]);
        expect(indexRunning.published.index.text).not.toContain("cli-secret-note-91c2");
        expect(verifiesWith(indexRunning.published.file!, stage.market.key)).toBe(true);
    });

    it("管理页看得到内部备注，操作者是应急命令行；审计记下", () => {
        const cli = {kind: "cli", userId: null} as const;
        expect(bansAfterBad.filter((ban) => ban.pluginId === "cli.running")).toEqual([expect.objectContaining({note: "cli-secret-note-91c2", createdBy: cli})]);
        expect(banAudit(audit, "cli.running")).toEqual([expect.objectContaining({action: "add_ban", actor: cli, reason: "应急理由"})]);
    });

    for (const [title] of badArguments) {
        it(`参数不合格（${title}）：非零退出，标准错误给失败码`, () => {
            const result = badResults.get(title)!;
            expect(result.exitCode).not.toBe(0);
            expect(typeof result.failure?.code).toBe("string");
            expect(result.failure?.code).not.toBe("internal");
        });
    }

    // 缺参数是命令行用法错误：只保证非零退出（`site.operations` 的边界与兼容）。
    it("没给理由：非零退出", () => {
        expect(missingReason.exitCode).not.toBe(0);
    });

    it("被拒的命令没有留下封禁", () => {
        expect(bansAfterBad.map((ban) => ban.pluginId)).toEqual(["cli.running"]);
    });

    it("没启用市场时是 module_disabled", () => {
        expect(disabled.exitCode).not.toBe(0);
        expect(disabled.failure).toMatchObject({code: "module_disabled", module: "market"});
    });

    it("应急命令不读签名私钥文件", () => {
        expect(withoutKey.exitCode).toBe(0);
    });

    it("服务没在运行时封禁：下次启动、开始受理请求之前进索引", () => {
        expect(offline.exitCode).toBe(0);
        expect(blockedFor(firstAfterStart, "cli.offline")).toHaveLength(1);
        expect(blockedFor(firstAfterStart, "cli.nokey")).toHaveLength(1);
        expect(blockedFor(firstAfterStart, "cli.disabled")).toEqual([]);
        expect(paired(firstAfterStart)).toBe(true);
    });
});

/**
 * 把生效中的封禁堆到 2 MiB（输出 19）。管理接口按账号限流，逐条堆不动；这里用本站的钥自己签一份带一千多条封禁的索引，
 * 经 `import-bans` 补进库（从索引补回的不受上限限制），垫到差几条的地方，再经管理接口一条条加到被拒。
 * 每条写到各字段的上限附近、理由用汉字。
 */
describe("生效中的封禁合计超过 2 MiB 时新增被拒，从索引补回的不受此限（输出 19、20）", () => {
    const publisher = "z".repeat(60);
    const range = Array.from({length: 9}, (_, index) => `>=${String(100_000 + index)}.0.0 <${String(100_001 + index)}.0.0`)
        .join(" || ")
        .slice(0, 256)
        .replace(/[^0]*$/u, "");
    const reason = "封".repeat(MARKET_LIMITS.reasonMax);
    const banId = (index: number): string => `${publisher}.${"y".repeat(50)}-${String(index).padStart(5, "0")}`;
    const request = (index: number): CreateBanRequest => ({id: banId(index), versions: range, reason});
    const entry = (index: number): IndexBan => ({...request(index), at: "2026-01-01T00:00:00.000Z"});
    const bytesOf = (bans: readonly IndexBan[]): number => bans.reduce((sum, ban) => sum + Buffer.byteLength(JSON.stringify(ban)), 0);
    /** 垫到离上限大约 6 条。 */
    const preload = Math.floor(MARKET_LIMITS.banListMaxBytes / bytesOf([entry(0)])) - 6;

    let stage: Stage;
    let seeded: CommandResult;
    let accepted = 0;
    let refused: MarketResponse | undefined;
    let full: PublishedIndex;
    let cliWhenFull: CommandResult;
    let afterRevoke: MarketResponse;
    let beyond: CommandResult;
    let activeBeyond = 0;
    let indexBeyond: PublishedIndex;
    let refusedBeyond: MarketResponse;

    beforeAll(async () => {
        stage = await openStage();
        const importSigned = async (name: string, blocked: readonly IndexBan[]): Promise<CommandResult> => {
            const directory = join(sandbox.root, name);
            await mkdir(directory);
            const bytes = new TextEncoder().encode(`${JSON.stringify({schema: "nbook.marketplace/v1", name: "official", plugins: [], blocked})}\n`);
            await writeFile(join(directory, "index.json"), bytes);
            // 签发时刻不能早于库里记的；服务连着签几次时它会走在本机时间前面（输出 15），所以取得比现在发布的晚。
            const published = (await fetchPublished(stage.market.site.url)).file!;
            const at = new Date(Math.max(Date.now(), Date.parse(published.generatedAt) + 60_000));
            await writeFile(join(directory, "index.json.sig"), JSON.stringify(signSample(stage.market.key, bytes, at)));
            return marketCommand(sandbox, stage.market, ["import-bans", join(directory, "index.json")]);
        };
        seeded = await importSigned("ban-limit-seed", Array.from({length: preload}, (_, index) => entry(index)));

        for (let next = 50_000; refused === undefined && next < 50_030; next += 1) {
            const response = await stage.mod.ban(request(next));
            if (outcome(response) === "2xx") accepted += 1;
            else refused = response;
        }
        full = await publishedWhen(stage.market.site.url, (published) => (published.index.blocked?.length ?? 0) === preload + accepted);
        cliWhenFull = await marketCommand(sandbox, stage.market, ["ban", banId(90_000), range, "--reason", reason]);

        await stage.mod.revokeBan(await stage.mod.activeBanId(banId(0)), "腾位置");
        afterRevoke = await stage.mod.ban(request(80_000));

        beyond = await importSigned(
            "ban-limit-beyond",
            Array.from({length: 20}, (_, index) => entry(60_000 + index)),
        );
        activeBeyond = (await stage.mod.bans()).filter((ban) => ban.revokedAt === null).length;
        indexBeyond = await publishedWhen(stage.market.site.url, (published) => (published.index.blocked?.length ?? 0) === preload + accepted + 20);
        refusedBeyond = await stage.mod.ban(request(95_000));
    }, 3 * 60_000);

    it("加到上限后管理页新增回 409 ban_limit", () => {
        expect(seeded.exitCode).toBe(0);
        expect(accepted).toBeGreaterThan(0);
        expect(outcome(refused!)).toBe(refusal("ban_limit"));
    });

    it("被拒时索引里的封禁合计接近且不超过 2 MiB，一条不少", () => {
        const blocked = full.index.blocked ?? [];
        expect(blocked.length).toBe(preload + accepted);
        expect(bytesOf(blocked)).toBeLessThanOrEqual(MARKET_LIMITS.banListMaxBytes);
        expect(bytesOf(blocked)).toBeGreaterThan(MARKET_LIMITS.banListMaxBytes - 2 * bytesOf([entry(0)]));
    });

    it("应急命令行同样被拒", () => {
        expect(cliWhenFull.exitCode).not.toBe(0);
        expect(typeof cliWhenFull.failure?.code).toBe("string");
        expect(cliWhenFull.failure?.code).not.toBe("internal");
    });

    it("撤销一条后又能新增", () => {
        expect(outcome(afterRevoke)).toBe("2xx");
    });

    it("从索引补回的不受上限限制：补回后超过上限，仍全部进索引，再新增还是 ban_limit", () => {
        expect(beyond.exitCode).toBe(0);
        expect(activeBeyond).toBe(preload + accepted + 20);
        expect(indexBeyond.index.blocked).toHaveLength(preload + accepted + 20);
        expect(bytesOf(indexBeyond.index.blocked!)).toBeGreaterThan(MARKET_LIMITS.banListMaxBytes);
        expect(outcome(refusedBeyond)).toBe(refusal("ban_limit"));
    });
});
