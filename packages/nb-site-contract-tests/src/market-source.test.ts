/**
 * 官方插件市场的来源（[`site.market`](../../../docs/specs/site/market.md) 输出 2、3、7 与验收 3）：仓库改名与换仓库、
 * 来源待批准与批准、拒绝、作者改仓库地址、一个仓库只归一个验证过的登记。
 *
 * 场景的动作都在各组的 `beforeAll` 里做完、把结果记下来，用例只读。各组用自己的账号与仓库。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";

import {MARKET_PATHS, type AdminQueueResponse, type AuditItem, type PluginDetail, type PluginSource} from "@notnotype/nb-site-market-contract";

import {startFakeGithub, type FakeGithub, type FakeRepository} from "./testing/fake-github";
import {marketApi, startMarketSite, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {
    assetUrl,
    byVersion,
    indexVersions,
    marketDriver,
    outcome,
    PACKAGE_INFO_FILE,
    refusal,
    releasePackage,
    sourceOf,
    type MarketDriver,
    type PublishedIndex,
    type Released,
} from "./testing/market-publishing";
import {useSiteSandbox} from "./testing/site";

const sandbox = useSiteSandbox("market-source");
const SETUP_MS = 60_000;

let github: FakeGithub;
let market: MarketSite;
let driver: MarketDriver;

/** 账号名与它占的发布者名。都在拨钟之前建好：绕开拨钟超过 1 小时后登录回 401 的已知缺陷，见本包 `AGENTS.md`。 */
const ACCOUNTS = [
    ["lars", "larch"],
    ["mona", "maple"],
    ["nils", "nettle"],
    ["omar", "olive"],
    ["petra", "poplar"],
    ["quentin", "quince"],
    ["rosa", "rowan"],
    ["sami", "sorrel"],
    ["tove", "tansy"],
    ["ulla", "ulmus"],
    ["viktor", "viburnum"],
] as const;
const authors = new Map<string, MarketUser>();

function authorOf(publisher: (typeof ACCOUNTS)[number][1]): MarketUser {
    const found = authors.get(publisher);
    if (found === undefined) throw new Error(`no author holds ${publisher}`);
    return found;
}

beforeAll(async () => {
    github = startFakeGithub();
    market = await startMarketSite(sandbox, github);
    driver = marketDriver(market);
    for (const [username, publisher] of ACCOUNTS) authors.set(publisher, await driver.author(username, publisher));
}, 90_000);

afterAll(async () => {
    await github?.close();
});

const sourcesFor = (queue: AdminQueueResponse, id: string): AdminQueueResponse["sources"] => queue.sources.filter((item) => item.pluginId === id);
const included = (index: PublishedIndex, id: string): string[] => indexVersions(index.index, id).map((entry) => entry.version).sort();

/** 登记一个仓库里只有 v1.0.0 的插件并批准它：来源已记下、登记验证过、插件收录过。 */
async function publishedPlugin(author: MarketUser, id: string, repositoryPath: string): Promise<FakeRepository> {
    const repository = github.repository(repositoryPath);
    releasePackage(repository, {id, version: "1.0.0"});
    await driver.register(author.jar, id, repository.path);
    const approval = await driver.approve(id, ["1.0.0"]);
    if (outcome(approval) !== "2xx") throw new Error(`approving ${id}@1.0.0 answered ${outcome(approval)}`);
    return repository;
}

describe("仓库改名（输出 3、验收 3）", () => {
    const id = "larch.tool";
    let author: MarketUser;
    let before: PluginSource;
    let after: PluginSource;
    let held: Released;
    let pending: PluginDetail;
    let queue: AdminQueueResponse;
    let indexWhilePending: PublishedIndex;
    let approveVersionFirst: MarketResponse;
    let wrongPath: MarketResponse;
    let wrongId: MarketResponse;
    let byAuthor: MarketResponse;
    let approval: MarketResponse;
    let approved: PluginDetail;
    let queueAfter: AdminQueueResponse;
    let auditAfter: readonly AuditItem[];
    let followUp: PluginDetail;
    let followUpRelease: Released;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("larch");
        const repository = await publishedPlugin(author, id, "larch/tool");
        before = sourceOf(repository);
        repository.rename("larch/renamed");
        after = sourceOf(repository);
        held = releasePackage(repository, {id, version: "1.1.0"});
        pending = await driver.pollPlugin(author.jar, id);
        queue = await driver.queue();
        indexWhilePending = await driver.publish();

        approveVersionFirst = await driver.approve(id, ["1.1.0"]);
        wrongPath = await driver.approveSource(id, {repoId: after.repoId, path: before.path});
        wrongId = await driver.approveSource(id, {repoId: after.repoId + 1, path: after.path});
        byAuthor = await marketApi(market.site.url, MARKET_PATHS.adminSourceApprove(id), {method: "POST", jar: author.jar, body: after});
        approval = await driver.approveSource(id, after);
        approved = await driver.detail(author.jar, id);
        queueAfter = await driver.queue();
        auditAfter = await driver.audit();

        followUpRelease = releasePackage(repository, {id, version: "1.2.0"});
        followUp = await driver.pollPlugin(author.jar, id);
        index = await driver.publish();
    }, SETUP_MS);

    it("改名后插件标出来源待批准：新路径、数字 id 不变，是市场发现的；记下的来源还是原来的", () => {
        expect(after).toEqual({repoId: before.repoId, path: "larch/renamed"});
        expect(pending.sourcePending).toEqual({...after, requested: false});
        expect(pending.source).toEqual(before);
    });

    it("批准来源之前新版本停在待批准、原因是 source，不进索引", () => {
        expect(byVersion(pending, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["source"], checkedSource: after, sha256: held.package.sha256});
        expect(included(indexWhilePending, id)).toEqual(["1.0.0"]);
    });

    it("队列里单独有一项来源，带记下的与新的来源；发布者名与仓库所有者一致时不标不一致", () => {
        expect(sourcesFor(queue, id)).toEqual([
            expect.objectContaining({publisher: "larch", ownerMismatch: false, author: {userId: author.userId, username: author.username}, current: before, proposed: {...after, requested: false}}),
        ]);
    });

    it("来源没批时批不了版本（409 review_stale）", () => {
        expect(outcome(approveVersionFirst)).toBe(refusal("review_stale"));
    });

    it("批准要带上看到的新来源：路径或数字 id 对不上是 409 review_stale；作者批准不了（403 forbidden）", () => {
        expect(outcome(wrongPath)).toBe(refusal("review_stale"));
        expect(outcome(wrongId)).toBe(refusal("review_stale"));
        expect(outcome(byAuthor)).toBe(refusal("forbidden"));
    });

    it("批准来源后记下新来源、队列清掉、停着的版本收录，审计记下", () => {
        expect(outcome(approval)).toBe("2xx");
        expect(approved).toMatchObject({source: after, repository: "larch/renamed", sourcePending: null});
        expect(byVersion(approved, "1.1.0")).toMatchObject({state: "included", pendingReasons: []});
        expect(sourcesFor(queueAfter, id)).toEqual([]);
        expect(auditAfter).toContainEqual(expect.objectContaining({action: "approve_source", object: id, actor: {kind: "admin", userId: market.admin.userId}}));
    });

    it("之后的版本照常自动收录，下载地址指向新路径", () => {
        expect(byVersion(followUp, "1.2.0")).toMatchObject({state: "included", pendingReasons: []});
        expect(followUp.sourcePending).toBeNull();
        expect(indexVersions(index.index, id).find((entry) => entry.version === "1.2.0")?.url).toBe(assetUrl("larch/renamed", "v1.2.0", followUpRelease.package.fileName));
        expect(included(index, id)).toEqual(["1.0.0", "1.1.0", "1.2.0"]);
    });
});

describe("同名换了仓库（输出 3、验收 3）", () => {
    const id = "maple.tool";
    let author: MarketUser;
    let before: PluginSource;
    let after: PluginSource;
    let pending: PluginDetail;
    let queue: AdminQueueResponse;
    let approval: MarketResponse;
    let approved: PluginDetail;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("maple");
        const repository = await publishedPlugin(author, id, "outsider/maple");
        before = sourceOf(repository);
        repository.setId(before.repoId + 100_000);
        after = sourceOf(repository);
        releasePackage(repository, {id, version: "1.1.0"});
        pending = await driver.pollPlugin(author.jar, id);
        queue = await driver.queue();
        approval = await driver.approveSource(id, after);
        approved = await driver.detail(author.jar, id);
        index = await driver.publish();
    }, SETUP_MS);

    it("数字仓库 id 变了：新版本停在待批准，队列里的来源项标出发布者名与仓库所有者不一致", () => {
        expect(pending.sourcePending).toEqual({...after, requested: false});
        expect(byVersion(pending, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["source"]});
        expect(sourcesFor(queue, id)).toEqual([expect.objectContaining({ownerMismatch: true, current: before, proposed: {...after, requested: false}})]);
    });

    it("批准后继续收录", () => {
        expect(outcome(approval)).toBe("2xx");
        expect(approved).toMatchObject({source: after, sourcePending: null});
        expect(included(index, id)).toEqual(["1.0.0", "1.1.0"]);
    });
});

describe("批准时来源又变了（输出 3）", () => {
    const id = "nettle.tool";
    let author: MarketUser;
    let seen: PluginDetail;
    let latest: PluginDetail;
    let stale: MarketResponse;
    let fresh: MarketResponse;
    let newest: PluginSource;

    beforeAll(async () => {
        author = authorOf("nettle");
        const repository = await publishedPlugin(author, id, "nettle/tool");
        repository.rename("nettle/second");
        seen = await driver.pollPlugin(author.jar, id);
        const shown = sourceOf(repository);
        repository.rename("nettle/third");
        newest = sourceOf(repository);
        latest = await driver.pollPlugin(author.jar, id);
        stale = await driver.approveSource(id, shown);
        fresh = await driver.approveSource(id, newest);
    }, SETUP_MS);

    it("待批准的来源跟着最新的走；带旧的去批准是 409 review_stale，带现在的才成", () => {
        expect(seen.sourcePending?.path).toBe("nettle/second");
        expect(latest.sourcePending).toEqual({...newest, requested: false});
        expect(outcome(stale)).toBe(refusal("review_stale"));
        expect(outcome(fresh)).toBe("2xx");
    });
});

describe("来源又变回原样（输出 3）", () => {
    const id = "olive.tool";
    let author: MarketUser;
    let original: PluginSource;
    let pending: PluginDetail;
    let reverted: PluginDetail;
    let queue: AdminQueueResponse;
    let rereads: number;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("olive");
        const repository = await publishedPlugin(author, id, "olive/tool");
        original = sourceOf(repository);
        repository.rename("olive/away");
        releasePackage(repository, {id, version: "1.1.0"});
        pending = await driver.pollPlugin(author.jar, id);
        repository.rename("olive/tool");
        github.clearRequests();
        await driver.pollPlugin(author.jar, id);
        reverted = await driver.settled(author.jar, id, (current) => byVersion(current, "1.1.0")?.state === "included");
        rereads = github.requests().filter((request) => request.path === `/olive/tool/releases/download/v1.1.0/${PACKAGE_INFO_FILE}`).length;
        queue = await driver.queue();
        index = await driver.publish();
    }, SETUP_MS);

    it("来源项撤掉；期间检查过的版本重新检查，不再等批准", () => {
        expect(byVersion(pending, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["source"]});
        expect(reverted).toMatchObject({sourcePending: null, source: original});
        expect(sourcesFor(queue, id)).toEqual([]);
        expect(rereads).toBeGreaterThan(0);
        expect(byVersion(reverted, "1.1.0")).toMatchObject({state: "included", pendingReasons: [], checkedSource: original});
        expect(included(index, id)).toEqual(["1.0.0", "1.1.0"]);
    });
});

describe("首次收录与来源变化叠在一起：先批来源再批版本（输出 3、7）", () => {
    const id = "poplar.tool";
    let author: MarketUser;
    let pending: PluginDetail;
    let early: MarketResponse;
    let sourceApproval: MarketResponse;
    let between: PluginDetail;
    let versionApproval: MarketResponse;
    let done: PluginDetail;

    beforeAll(async () => {
        author = authorOf("poplar");
        const repository = github.repository("poplar/tool");
        releasePackage(repository, {id, version: "1.0.0"});
        await driver.register(author.jar, id, repository.path);
        repository.rename("poplar/renamed");
        releasePackage(repository, {id, version: "1.1.0"});
        pending = await driver.pollPlugin(author.jar, id);
        early = await driver.approve(id, ["1.1.0"]);
        sourceApproval = await driver.approveSource(id, sourceOf(repository));
        between = await driver.detail(author.jar, id);
        versionApproval = await driver.approve(id, ["1.1.0"]);
        done = await driver.detail(author.jar, id);
    }, SETUP_MS);

    it("两个原因都记着；来源没批时批版本是 409 review_stale", () => {
        expect([...byVersion(pending, "1.1.0")!.pendingReasons].sort()).toEqual(["first", "source"]);
        expect(outcome(early)).toBe(refusal("review_stale"));
    });

    it("批了来源只去掉 source，仍按首次收录等批准；再批版本才收录", () => {
        expect(outcome(sourceApproval)).toBe("2xx");
        expect(byVersion(between, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["first"]});
        expect(outcome(versionApproval)).toBe("2xx");
        expect(byVersion(done, "1.1.0")).toMatchObject({state: "included", pendingReasons: []});
    });
});

describe("作者改仓库地址（输出 3）", () => {
    const id = "quince.tool";
    let author: MarketUser;
    let before: PluginSource;
    let next: PluginSource;
    let byOther: MarketResponse;
    let malformed: MarketResponse;
    let change: MarketResponse;
    let pending: PluginDetail;
    let queue: AdminQueueResponse;
    let indexWhilePending: PublishedIndex;
    let approval: MarketResponse;
    let approved: PluginDetail;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("quince");
        const repository = await publishedPlugin(author, id, "quince/tool");
        before = sourceOf(repository);
        const moved = github.repository("quince/next");
        releasePackage(moved, {id, version: "2.0.0"});
        next = sourceOf(moved);

        byOther = await driver.changeRepository(authorOf("viburnum").jar, id, moved.path);
        malformed = await driver.changeRepository(author.jar, id, "https://github.com/quince/next");
        change = await driver.changeRepository(author.jar, id, moved.path);
        // 老仓库在这期间发的版本，批准之前同样不收录。
        releasePackage(repository, {id, version: "1.1.0"});
        pending = await driver.pollPlugin(author.jar, id);
        queue = await driver.queue();
        indexWhilePending = await driver.publish();
        approval = await driver.approveSource(id, next);
        approved = await driver.settled(author.jar, id, (current) => byVersion(current, "2.0.0")?.state === "included");
        index = await driver.publish();
    }, SETUP_MS);

    it("别人改不了（403 forbidden）；不是 owner/repo 的写法是 400 bad_request", () => {
        expect(outcome(byOther)).toBe(refusal("forbidden"));
        expect(outcome(malformed)).toBe(refusal("bad_request"));
    });

    it("改了之后走来源批准：标明是作者要求的，记下的来源还是原来的", () => {
        expect(outcome(change)).toBe("2xx");
        expect(change.body).toMatchObject({requestedRepository: "quince/next"});
        expect(pending).toMatchObject({requestedRepository: "quince/next", source: before, sourcePending: {...next, requested: true}});
        expect(sourcesFor(queue, id)).toEqual([expect.objectContaining({current: before, proposed: {...next, requested: true}})]);
    });

    it("批准之前新旧两个仓库的新版本都不收录", () => {
        expect(byVersion(pending, "2.0.0")).toMatchObject({state: "pending", pendingReasons: ["source"]});
        expect(byVersion(pending, "1.1.0")?.state).not.toBe("included");
        expect(included(indexWhilePending, id)).toEqual(["1.0.0"]);
    });

    it("批准后换到新仓库，停着的版本收录", () => {
        expect(outcome(approval)).toBe("2xx");
        expect(approved).toMatchObject({source: next, repository: "quince/next", requestedRepository: null, sourcePending: null});
        expect(included(index, id)).toEqual(["1.0.0", "2.0.0"]);
    });
});

describe("改回原地址等于撤销（输出 3）", () => {
    const id = "rowan.tool";
    let author: MarketUser;
    let original: PluginSource;
    let proposed: PluginSource;
    let pending: PluginDetail;
    let revert: MarketResponse;
    let reverted: PluginDetail;
    let queue: AdminQueueResponse;
    let approveWithdrawn: MarketResponse;
    let approveForeignVersion: MarketResponse;
    let later: PluginDetail;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("rowan");
        const repository = await publishedPlugin(author, id, "rowan/tool");
        original = sourceOf(repository);
        const other = github.repository("rowan/other");
        releasePackage(other, {id, version: "2.0.0"});
        proposed = sourceOf(other);
        await driver.changeRepository(author.jar, id, other.path);
        pending = await driver.pollPlugin(author.jar, id);

        revert = await driver.changeRepository(author.jar, id, repository.path);
        reverted = await driver.pollPlugin(author.jar, id);
        queue = await driver.queue();
        approveWithdrawn = await driver.approveSource(id, proposed);
        approveForeignVersion = await driver.approve(id, ["2.0.0"]);

        releasePackage(repository, {id, version: "1.1.0"});
        later = await driver.pollPlugin(author.jar, id);
        index = await driver.publish();
    }, SETUP_MS);

    it("来源项撤掉，记下的来源没变", () => {
        expect(pending.sourcePending).toEqual({...proposed, requested: true});
        expect(outcome(revert)).toBe("2xx");
        expect(reverted).toMatchObject({requestedRepository: null, sourcePending: null, source: original});
        expect(sourcesFor(queue, id)).toEqual([]);
    });

    it("撤销后的那个来源批不了（409 review_stale）", () => {
        expect(outcome(approveWithdrawn)).toBe(refusal("review_stale"));
    });

    it("从没批准过的仓库里检查出的版本进不了索引", () => {
        expect(outcome(approveForeignVersion)).not.toBe("2xx");
        expect(byVersion(later, "2.0.0")?.state).not.toBe("included");
        expect(included(index, id)).not.toContain("2.0.0");
    });

    it("原仓库的新版本照常自动收录", () => {
        expect(byVersion(later, "1.1.0")).toMatchObject({state: "included", pendingReasons: []});
        expect(included(index, id)).toEqual(["1.0.0", "1.1.0"]);
    });
});

describe("读不到数字仓库 id 的来源（输出 3）", () => {
    const id = "sorrel.tool";
    let author: MarketUser;
    let original: PluginSource;
    let pending: PluginDetail;
    let queue: AdminQueueResponse;
    let approval: MarketResponse;
    let after: PluginDetail;

    beforeAll(async () => {
        author = authorOf("sorrel");
        original = sourceOf(await publishedPlugin(author, id, "sorrel/tool"));
        // 一个没有任何 Release 的仓库：发布列表里读不到数字 id。
        const empty = github.repository("sorrel/empty");
        await driver.changeRepository(author.jar, id, empty.path);
        pending = await driver.pollPlugin(author.jar, id);
        queue = await driver.queue();
        approval = await driver.approveSource(id, sourceOf(empty));
        after = await driver.detail(author.jar, id);
    }, SETUP_MS);

    it("不进批准队列，也批不了；记下的来源不变", () => {
        expect(pending).toMatchObject({requestedRepository: "sorrel/empty", sourcePending: null, source: original});
        expect(sourcesFor(queue, id)).toEqual([]);
        expect(outcome(approval)).not.toBe("2xx");
        expect(after.source).toEqual(original);
    });
});

describe("拒绝来源（输出 3、21）", () => {
    const id = "tansy.tool";
    const reason = "新仓库的所有者没法核实";
    let author: MarketUser;
    let original: PluginSource;
    let noReason: MarketResponse;
    let rejection: MarketResponse;
    let auditAfter: readonly AuditItem[];
    let later: PluginDetail;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("tansy");
        const repository = await publishedPlugin(author, id, "tansy/tool");
        original = sourceOf(repository);
        repository.rename("stranger/tansy");
        releasePackage(repository, {id, version: "1.1.0"});
        await driver.pollPlugin(author.jar, id);
        noReason = await marketApi(market.site.url, MARKET_PATHS.adminSourceReject(id), {method: "POST", jar: market.admin.jar, body: {}});
        rejection = await driver.rejectSource(id, reason);
        auditAfter = await driver.audit();
        releasePackage(repository, {id, version: "1.2.0"});
        later = await driver.pollPlugin(author.jar, id);
        index = await driver.publish();
    }, SETUP_MS);

    it("拒绝要写理由，审计里记下", () => {
        expect(outcome(noReason)).toBe(refusal("bad_request"));
        expect(outcome(rejection)).toBe("2xx");
        expect(auditAfter).toContainEqual(expect.objectContaining({action: "reject_source", object: id, reason, actor: {kind: "admin", userId: market.admin.userId}}));
    });

    it("拒绝后记下的来源不变，那个仓库的版本照样不收录", () => {
        expect(later.source).toEqual(original);
        expect(later.versions.filter((version) => version.state === "included").map((version) => version.version)).toEqual(["1.0.0"]);
        expect(included(index, id)).toEqual(["1.0.0"]);
    });
});

describe("一个仓库只归一个验证过的登记（输出 2）", () => {
    const winnerId = "ulmus.tool";
    const loserId = "viburnum.tool";
    let winner: PluginDetail;
    let loser: PluginDetail;
    let again: MarketResponse;
    let otherCase: MarketResponse;
    let moveApproval: MarketResponse;
    let movedAway: PluginDetail;
    let home: PluginSource;

    beforeAll(async () => {
        const first = authorOf("ulmus");
        const second = authorOf("viburnum");
        const shared = github.repository("ulmus/shared");
        // 仓库里还没有版本时两个登记都占不住它。
        await driver.register(first.jar, winnerId, shared.path);
        await driver.register(second.jar, loserId, shared.path);
        releasePackage(shared, {id: winnerId, version: "1.0.0"});
        winner = (await driver.checkNow(first.jar, winnerId)).detail;
        releasePackage(shared, {id: loserId, version: "2.0.0"});
        loser = (await driver.checkNow(second.jar, loserId)).detail;

        const late = (repository: string): Promise<MarketResponse> => marketApi(market.site.url, MARKET_PATHS.plugins, {method: "POST", jar: second.jar, body: {id: "viburnum.late", repository}});
        again = await late(shared.path);
        otherCase = await late("Ulmus/Shared");

        const own = await publishedPlugin(second, "viburnum.mover", "viburnum/mover");
        home = sourceOf(own);
        await driver.changeRepository(second.jar, "viburnum.mover", shared.path);
        await driver.pollPlugin(second.jar, "viburnum.mover");
        moveApproval = await driver.approveSource("viburnum.mover", sourceOf(shared));
        movedAway = await driver.detail(second.jar, "viburnum.mover");
    }, SETUP_MS);

    it("第一个读到自己 id 的登记验证通过；另一个检查时才发现，记 repository-taken、仍算没验证过", () => {
        expect(winner.verified).toBe(true);
        expect(byVersion(winner, "1.0.0")?.state).toBe("pending");
        expect(byVersion(loser, "2.0.0")).toMatchObject({state: "check_failed", failure: {code: "repository-taken"}});
        expect(loser.verified).toBe(false);
    });

    it("仓库被占着时再登记是 409 already_registered，换大小写也一样", () => {
        expect(outcome(again)).toBe(refusal("already_registered"));
        expect(outcome(otherCase)).toBe(refusal("already_registered"));
    });

    it("已验证的登记改不到别人占着的仓库上", () => {
        expect(outcome(moveApproval)).not.toBe("2xx");
        expect(movedAway.source).toEqual(home);
    });
});
