/**
 * 官方插件市场的版本收录（[`site.market`](../../../docs/specs/site/market.md) 输出 5 到 9、11、12，版本状态表与验收 1、2、8）：
 * 读 Release、自动检查、待批准与批准、拒绝、重新检查与立即检查、暂时失败、出站主机限制。来源变化在
 * `market-source.test.ts`；撤下、下架、封禁、下载模式在别的文件。
 *
 * 场景的动作都在各组的 `beforeAll` 里做完、把结果记下来，用例只读。各组用自己的账号与仓库：手动检查按仓库限次、
 * 故障按仓库注入。进程的时钟只往前拨、整个文件累加，要拨一天以上的那一组放在最后。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {createHash, generateKeyPairSync, randomBytes} from "node:crypto";

import {CHECK_FAILURE_CODES, MARKET_LIMITS, MARKET_PATHS, type AdminQueueResponse, type AuditItem, type PluginDetail, type PluginVersion} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {startFakeGithub, type FakeGithub, type FakeRepository, type FakeRequest} from "./testing/fake-github";
import {fetchPublished, marketApi, startMarketSite, type MarketResponse, type MarketSite, type MarketUser} from "./testing/market";
import {
    assetUrl,
    byTag,
    byVersion,
    clobber,
    indexVersions,
    marketDriver,
    outcome,
    PACKAGE_INFO_FILE,
    parseIndex,
    refusal,
    releasePackage,
    sourceOf,
    type MarketDriver,
    type PublishedIndex,
    type Released,
} from "./testing/market-publishing";
import {verifiesWith} from "./testing/market-signature";
import {buildPluginPackage} from "./testing/plugin-package";
import {useSiteSandbox} from "./testing/site";

const sandbox = useSiteSandbox("market-publish");
const SETUP_MS = 60_000;
const DAY = 24 * 60 * 60 * 1000;
const MIB = 1024 * 1024;

let github: FakeGithub;
let market: MarketSite;
let driver: MarketDriver;

/** 账号名与它占的发布者名。都在拨钟之前建好：绕开拨钟超过 1 小时后登录回 401 的已知缺陷，见本包 `AGENTS.md`。 */
const ACCOUNTS = [
    ["amber", "aster"],
    ["bruno", "birch"],
    ["carla", "cedar"],
    ["dario", "dahlia"],
    ["elena", "elm"],
    ["fabio", "fir"],
    ["greta", "gum"],
    ["gunnar", "gorse"],
    ["hugo", "hazel"],
    ["ines", "ivy"],
    ["jonas", "juniper"],
    ["kira", "kauri"],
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

const atomPath = (repository: FakeRepository): string => `/${repository.path}/releases.atom`;
const requestsTo = (path: string): readonly FakeRequest[] => github.requests().filter((request) => request.path === path);
const states = (detail: PluginDetail): Record<string, string> => Object.fromEntries(detail.versions.map((version) => [version.version, version.state]));
const queuedFor = (queue: AdminQueueResponse, id: string): string[] => queue.versions.filter((item) => item.pluginId === id).map((item) => item.version.version).sort();

/**
 * 越界、清单与包说明不符、缺文件这几类，Spec 与合同包没写各用哪个码；这里只排除含义明确是别的事的几个。
 * 子进程崩溃与超内存不是对包内容的结论。
 */
const REJECTION_CODES = CHECK_FAILURE_CODES.filter((code) => !["checksum-mismatch", "info-too-large", "repository-taken", "worker-crashed", "resources-exceeded"].includes(code));

function expectRejected(version: PluginVersion | undefined): void {
    expect(version).toMatchObject({state: "check_failed", includedAt: null});
    expect(REJECTION_CODES as readonly string[]).toContain(version?.failure?.code ?? "no failure");
}

describe("首发到自动收录（验收 1）", () => {
    const id = "aster.tool";
    let author: MarketUser;
    let repository: FakeRepository;
    let first: Released;
    let second: Released;
    let registered: PluginDetail;
    let queueBefore: AdminQueueResponse;
    let indexBefore: PublishedIndex;
    let approval: MarketResponse;
    let approved: PluginDetail;
    let auditAfterApproval: readonly AuditItem[];
    let indexWithoutTrigger: PublishedIndex;
    let followUp: PluginDetail;
    let queueAfterFollowUp: AdminQueueResponse;
    let indexAfterFollowUp: PublishedIndex;
    let quietAtomRequests: readonly FakeRequest[];
    let quietDownloads: number;
    let deletion: MarketResponse;
    let afterDeletion: PluginDetail;

    beforeAll(async () => {
        author = authorOf("aster");
        repository = github.repository("aster/tool");
        first = releasePackage(repository, {id, version: "1.0.0", info: {displayName: "Aster Tool", description: "first release"}});
        registered = await driver.register(author.jar, id, repository.path);
        queueBefore = await driver.queue();
        indexBefore = await driver.publish();

        approval = await driver.approve(id, ["1.0.0"]);
        // 不跑 `publish`：生效延迟（输出 16）说的是一分钟内自己体现出来。
        indexWithoutTrigger = await waitUntil(
            "the approved version to appear in the index",
            async () => {
                const current = parseIndex(await fetchPublished(market.site.url));
                return indexVersions(current.index, id).length > 0 ? current : undefined;
            },
            {timeoutMs: 60_000, intervalMs: 100},
        );
        approved = await driver.detail(author.jar, id);
        auditAfterApproval = await driver.audit();

        second = releasePackage(repository, {id, version: "1.1.0", tag: "1.1.0"});
        releasePackage(repository, {id, version: "1.2.0-rc.1"});
        followUp = await driver.pollPlugin(author.jar, id);
        queueAfterFollowUp = await driver.queue();
        indexAfterFollowUp = await driver.publish();

        github.clearRequests();
        await driver.pollPlugin(author.jar, id);
        quietAtomRequests = requestsTo(atomPath(repository));
        quietDownloads = github.requests().filter((request) => request.path.startsWith(`/${repository.path}/releases/download/`)).length;

        deletion = await marketApi(market.site.url, MARKET_PATHS.plugin(id), {method: "DELETE", jar: author.jar});
        afterDeletion = await driver.detail(author.jar, id);
    }, 90_000);

    it("登记后立即检查：记下来源、登记算验证过、第一个版本待批准且原因只有 first，带检查时算出的 sha256 与大小", () => {
        expect(registered).toMatchObject({verified: true, source: sourceOf(repository), sourcePending: null, checkError: null, transientReason: null});
        expect(registered.lastCheckAt).not.toBeNull();
        expect(registered.versions).toEqual([
            expect.objectContaining({
                version: "1.0.0",
                tag: "v1.0.0",
                state: "pending",
                pendingReasons: ["first"],
                findings: [],
                failure: null,
                includedAt: null,
                sha256: first.package.sha256,
                size: first.package.bytes.byteLength,
                checkedSource: sourceOf(repository),
            }),
        ]);
    });

    it("审批队列里有这一项：插件、发布者、仓库与作者；发布者名就是仓库所有者时不标不一致", () => {
        expect(queueBefore.versions.filter((item) => item.pluginId === id)).toEqual([
            {
                pluginId: id,
                publisher: "aster",
                repository: "aster/tool",
                repositoryOwner: "aster",
                ownerMismatch: false,
                author: {userId: author.userId, username: author.username},
                version: expect.objectContaining({version: "1.0.0", state: "pending"}),
            },
        ]);
    });

    it("待批准的版本不在索引里，没有版本可列的插件不出现", () => {
        expect(indexBefore.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
    });

    it("批准后版本已收录、带收录时刻，审计记下批准人与对象", () => {
        expect(outcome(approval)).toBe("2xx");
        expect(approved.versions).toEqual([expect.objectContaining({version: "1.0.0", state: "included", pendingReasons: [], sha256: first.package.sha256})]);
        expect(approved.versions[0]?.includedAt).not.toBeNull();
        expect(auditAfterApproval).toContainEqual(expect.objectContaining({action: "approve_version", object: `${id}@1.0.0`, actor: {kind: "admin", userId: market.admin.userId}}));
    });

    it("批准后不经任何人触发，一分钟内进入索引（输出 16）", () => {
        expect(indexVersions(indexWithoutTrigger.index, id).map((entry) => entry.version)).toEqual(["1.0.0"]);
    });

    it("索引名是 official；版本项是包说明去掉 file、加上指向 Release 附件的 url，sha256 是检查时算出的", () => {
        expect(indexWithoutTrigger.index).toMatchObject({schema: "nbook.marketplace/v1", name: "official"});
        const entry = indexVersions(indexWithoutTrigger.index, id)[0]!;
        const {file: _file, schema: _schema, ...info} = first.package.info;
        expect(entry).toMatchObject({...info, sha256: first.package.sha256, url: assetUrl("aster/tool", "v1.0.0", first.package.fileName)});
        expect(Object.keys(entry)).not.toContain("file");
    });

    it("签名文件能用测试公钥验过，哈希对得上索引字节，有效期是签发时刻加 7 天", () => {
        const {published} = indexWithoutTrigger;
        const file = published.file!;
        expect(file.keyId).toBe(market.key.keyId);
        expect(verifiesWith(file, market.key)).toBe(true);
        expect(file.indexSha256).toBe(createHash("sha256").update(published.index.bytes).digest("hex"));
        expect(new Date(file.validUntil).getTime() - new Date(file.generatedAt).getTime()).toBe(7 * DAY);
    });

    it("之后的版本过了轮询间隔直接收录、不进队列；标签不带 v 也认", () => {
        expect(byVersion(followUp, "1.1.0")).toMatchObject({tag: "1.1.0", state: "included", pendingReasons: [], sha256: second.package.sha256});
        expect(queuedFor(queueAfterFollowUp, id)).toEqual([]);
        const entries = indexVersions(indexAfterFollowUp.index, id);
        expect(entries.map((entry) => entry.version).sort()).toEqual(["1.0.0", "1.1.0"]);
        expect(entries.find((entry) => entry.version === "1.1.0")).toMatchObject({url: assetUrl("aster/tool", "1.1.0", second.package.fileName), sha256: second.package.sha256});
    });

    it("预发布版本不收：版本与等包说明的标签里都没有", () => {
        expect(Object.keys(states(followUp)).sort()).toEqual(["1.0.0", "1.1.0"]);
        expect(followUp.waitingTags).toEqual([]);
    });

    it("再轮询时带上次的 ETag 读 releases.atom；处理过的版本不再下载", () => {
        expect(quietAtomRequests.length).toBeGreaterThan(0);
        for (const request of quietAtomRequests) expect(request.headers.get("if-none-match")).not.toBeNull();
        expect(quietDownloads).toBe(0);
    });

    it("验证过的登记作者删不掉", () => {
        expect(outcome(deletion)).not.toBe("2xx");
        expect(afterDeletion.versions.length).toBe(2);
    });
});

describe("批准清单（输出 7）", () => {
    const id = "birch.tool";
    let author: MarketUser;
    let repository: FakeRepository;
    let middle: Released;
    let registered: PluginDetail;
    let queue: AdminQueueResponse;
    let emptyList: MarketResponse;
    let byAuthor: MarketResponse;
    let partial: MarketResponse;
    let afterPartial: PluginDetail;
    let indexAfterPartial: PublishedIndex;
    let rest: MarketResponse;
    let indexAfterRest: PublishedIndex;
    let reused: PluginDetail;
    let indexAfterReuse: PublishedIndex;
    let firstRelease: Released;

    beforeAll(async () => {
        author = authorOf("birch");
        repository = github.repository("someone-else/birch-tool");
        firstRelease = releasePackage(repository, {id, version: "1.0.0"});
        middle = releasePackage(repository, {id, version: "1.1.0"});
        releasePackage(repository, {id, version: "1.2.0"});
        registered = await driver.register(author.jar, id, repository.path);
        queue = await driver.queue();

        emptyList = await driver.approve(id, []);
        byAuthor = await marketApi(market.site.url, MARKET_PATHS.adminApprove(id), {method: "POST", jar: author.jar, body: {versions: ["1.0.0"]}});
        partial = await driver.approve(id, ["1.0.0", "1.2.0"]);
        afterPartial = await driver.detail(author.jar, id);
        indexAfterPartial = await driver.publish();

        // 检查之后换掉附件：批准与收录用的仍是检查时算出的 sha256。
        clobber(repository, middle.tag, buildPluginPackage({id, version: "1.1.0", files: {"changed.txt": "after the check"}}));
        rest = await driver.approve(id, ["1.1.0"]);
        indexAfterRest = await driver.publish();

        releasePackage(repository, {id, version: "1.0.0", tag: "1.0.0", files: {"changed.txt": "same version, other tag"}});
        reused = await driver.pollPlugin(author.jar, id);
        indexAfterReuse = await driver.publish();
    }, SETUP_MS);

    it("第一次检查处理 atom 里全部稳定版，都待批准；发布者名与仓库所有者不同时队列标出来", () => {
        expect(states(registered)).toEqual({"1.0.0": "pending", "1.1.0": "pending", "1.2.0": "pending"});
        expect(queuedFor(queue, id)).toEqual(["1.0.0", "1.1.0", "1.2.0"]);
        for (const item of queue.versions.filter((entry) => entry.pluginId === id)) expect(item).toMatchObject({ownerMismatch: true, repositoryOwner: "someone-else"});
    });

    it("空清单是 400 bad_request，作者批准不了自己的版本（403 forbidden）", () => {
        expect(outcome(emptyList)).toBe(refusal("bad_request"));
        expect(outcome(byAuthor)).toBe(refusal("forbidden"));
    });

    it("只收录清单里的版本，清单外的仍待批准", () => {
        expect(outcome(partial)).toBe("2xx");
        expect(states(afterPartial)).toEqual({"1.0.0": "included", "1.1.0": "pending", "1.2.0": "included"});
        expect(indexVersions(indexAfterPartial.index, id).map((entry) => entry.version).sort()).toEqual(["1.0.0", "1.2.0"]);
    });

    it("检查之后附件被换过：批准收录的仍是检查时算出的 sha256", () => {
        expect(outcome(rest)).toBe("2xx");
        expect(indexVersions(indexAfterRest.index, id).find((entry) => entry.version === "1.1.0")?.sha256).toBe(middle.package.sha256);
    });

    it("版本号用过就不能再用：换个标签发同一版本，原记录与索引都不变", () => {
        expect(reused.versions.filter((version) => version.version === "1.0.0")).toEqual([expect.objectContaining({tag: "v1.0.0", state: "included", sha256: firstRelease.package.sha256})]);
        expect(indexVersions(indexAfterReuse.index, id).filter((entry) => entry.version === "1.0.0").map((entry) => entry.sha256)).toEqual([firstRelease.package.sha256]);
    });
});

describe("拒绝（输出 7、版本状态表）", () => {
    const id = "cedar.tool";
    let author: MarketUser;
    let repository: FakeRepository;
    let original: Released;
    let noReason: MarketResponse;
    let longReason: MarketResponse;
    let rejection: MarketResponse;
    let refused: PluginDetail;
    let auditAfter: readonly AuditItem[];
    let approveRefused: MarketResponse;
    let recheckRefused: MarketResponse;
    let afterRepublish: PluginDetail;
    let next: PluginDetail;
    let index: PublishedIndex;
    const reason = "名字与已有插件混淆，请改名后再发";

    beforeAll(async () => {
        author = authorOf("cedar");
        repository = github.repository("cedar/tool");
        original = releasePackage(repository, {id, version: "1.0.0"});
        await driver.register(author.jar, id, repository.path);
        noReason = await marketApi(market.site.url, MARKET_PATHS.adminReject(id, "1.0.0"), {method: "POST", jar: market.admin.jar, body: {}});
        longReason = await driver.reject(id, "1.0.0", "长".repeat(MARKET_LIMITS.reasonMax + 1));
        rejection = await driver.reject(id, "1.0.0", reason);
        refused = await driver.detail(author.jar, id);
        auditAfter = await driver.audit();
        approveRefused = await driver.approve(id, ["1.0.0"]);

        releasePackage(repository, {id, version: "1.0.0", files: {"changed.txt": "republished"}});
        await driver.pollPlugin(author.jar, id);
        afterRepublish = (await driver.checkNow(author.jar, id)).detail;
        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        recheckRefused = await driver.recheck(author.jar, id, "1.0.0");

        releasePackage(repository, {id, version: "1.1.0"});
        next = await driver.pollPlugin(author.jar, id);
        index = await driver.publish();
    }, SETUP_MS);

    it("拒绝要写理由，至多 500 字符", () => {
        expect(outcome(noReason)).toBe(refusal("bad_request"));
        expect(outcome(longReason)).toBe(refusal("bad_request"));
    });

    it("拒绝后版本是 refused，作者看得到理由，审计记下理由", () => {
        expect(outcome(rejection)).toBe("2xx");
        expect(refused.versions).toEqual([expect.objectContaining({version: "1.0.0", state: "refused", decisionReason: reason, includedAt: null})]);
        expect(auditAfter).toContainEqual(expect.objectContaining({action: "reject_version", object: `${id}@1.0.0`, reason, actor: {kind: "admin", userId: market.admin.userId}}));
    });

    it("拒绝是终态：批准不了、重新检查是 409 not_recheckable、同一版本号重发也不再检查", () => {
        expect(outcome(approveRefused)).not.toBe("2xx");
        expect(outcome(recheckRefused)).toBe(refusal("not_recheckable"));
        expect(afterRepublish.versions).toEqual([expect.objectContaining({version: "1.0.0", state: "refused", sha256: original.package.sha256})]);
    });

    it("插件还一个版本都没收录过时，下一个版本仍按首次收录待批准", () => {
        expect(byVersion(next, "1.1.0")).toMatchObject({state: "pending", pendingReasons: ["first"]});
        expect(index.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
    });
});

describe("密钥扫描（输出 6.5、7）", () => {
    const id = "dahlia.tool";
    const firstId = "dahlia.fresh";
    // 现场拼出来：写死在源码里会被仓库的密钥扫描当成泄露。
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const token = ["ghp", [...randomBytes(36)].map((byte) => alphabet[byte % alphabet.length]).join("")].join("_");
    const privateKey = generateKeyPairSync("rsa", {modulusLength: 2048}).privateKey.export({format: "pem", type: "pkcs8"}).toString();
    const files = {"config/token.txt": `GITHUB_TOKEN=${token}\n`, "keys/deploy.pem": privateKey};
    let author: MarketUser;
    let flagged: PluginDetail;
    let authorText: string;
    let queue: AdminQueueResponse;
    let indexWhilePending: PublishedIndex;
    let approval: MarketResponse;
    let indexAfter: PublishedIndex;
    let firstFlagged: PluginDetail;

    beforeAll(async () => {
        author = authorOf("dahlia");
        const repository = github.repository("dahlia/tool");
        releasePackage(repository, {id, version: "1.0.0"});
        await driver.register(author.jar, id, repository.path);
        const approvedFirst = await driver.approve(id, ["1.0.0"]);
        if (outcome(approvedFirst) !== "2xx") throw new Error(`approving ${id}@1.0.0 answered ${outcome(approvedFirst)}`);

        releasePackage(repository, {id, version: "1.1.0", files});
        flagged = await driver.pollPlugin(author.jar, id);
        authorText = (await marketApi(market.site.url, MARKET_PATHS.plugin(id), {jar: author.jar})).text;
        queue = await driver.queue();
        indexWhilePending = await driver.publish();
        approval = await driver.approve(id, ["1.1.0"]);
        indexAfter = await driver.publish();

        const fresh = github.repository("dahlia/fresh");
        releasePackage(fresh, {id: firstId, version: "1.0.0", files});
        firstFlagged = await driver.register(author.jar, firstId, fresh.path);
    }, SETUP_MS);

    it("像密钥的内容不算检查不通过：停在待批准、原因 secret，列出规则与包里的文件", () => {
        const version = byVersion(flagged, "1.1.0")!;
        expect(version).toMatchObject({state: "pending", pendingReasons: ["secret"], failure: null});
        expect([...new Set(version.findings.map((finding) => finding.path))].sort()).toEqual(["config/token.txt", "keys/deploy.pem"]);
        for (const finding of version.findings) expect(finding.rule.length).toBeGreaterThan(0);
    });

    it("命中的内容本身不出现在给作者与管理员的响应里", () => {
        expect(authorText).not.toContain(token);
        expect(JSON.stringify(queue)).not.toContain(token);
        expect(authorText).not.toContain(privateKey.split("\n")[1]!);
    });

    it("队列里带着命中清单；批准前不进索引，批准后收录", () => {
        const item = queue.versions.find((entry) => entry.pluginId === id);
        expect(item?.version).toMatchObject({version: "1.1.0", pendingReasons: ["secret"]});
        expect(item?.version.findings.length).toBeGreaterThanOrEqual(2);
        expect(indexVersions(indexWhilePending.index, id).map((entry) => entry.version)).toEqual(["1.0.0"]);
        expect(outcome(approval)).toBe("2xx");
        expect(indexVersions(indexAfter.index, id).map((entry) => entry.version).sort()).toEqual(["1.0.0", "1.1.0"]);
    });

    it("第一个版本就命中时两个原因都记上", () => {
        expect([...byVersion(firstFlagged, "1.0.0")!.pendingReasons].sort()).toEqual(["first", "secret"]);
    });
});

describe("包说明与下载检查不通过（输出 6.1 到 6.3、验收 2）", () => {
    const id = "elm.tool";
    const loneId = "elm.lone";
    let author: MarketUser;
    let detail: PluginDetail;
    let lone: PluginDetail;
    let queue: AdminQueueResponse;
    let approveFailed: MarketResponse;
    let index: PublishedIndex;

    beforeAll(async () => {
        author = authorOf("elm");
        const repository = github.repository("elm/tool");
        releasePackage(repository, {id, version: "0.9.0"});
        repository.release("v1.0.0", {...buildPluginPackage({id, version: "1.0.0"}).assets, [PACKAGE_INFO_FILE]: "not json {"});
        releasePackage(repository, {id: "elm.other", version: "1.1.0"});
        releasePackage(repository, {id, version: "1.2.1", tag: "v1.2.0"});
        releasePackage(repository, {id, version: "1.3.0", info: {sha256: "0".repeat(64)}});
        releasePackage(repository, {id, version: "1.4.0", info: {description: "长".repeat(MARKET_LIMITS.versionEntryMaxBytes)}});
        // 随机字节压不动：打出来的包超过 32 MiB。
        releasePackage(repository, {id, version: "1.5.0", files: {"big-a.bin": randomBytes(17 * MIB), "big-b.bin": randomBytes(17 * MIB)}});
        await driver.register(author.jar, id, repository.path);
        detail = await driver.settled(author.jar, id, (current) => current.versions.length >= 7, 30_000);
        queue = await driver.queue();
        approveFailed = await driver.approve(id, ["1.3.0"]);
        index = await driver.publish();

        const loneRepository = github.repository("elm/lone");
        releasePackage(loneRepository, {id: "elm.someone", version: "1.0.0"});
        lone = await driver.register(author.jar, loneId, loneRepository.path);
    }, SETUP_MS);

    it("同一仓库里合格的那个版本照常待批准", () => {
        expect(byTag(detail, "v0.9.0")).toMatchObject({state: "pending", failure: null});
    });

    it("包说明读不成是检查不通过", () => {
        expectRejected(byTag(detail, "v1.0.0"));
    });

    it("包说明的 id 与登记的不一致是检查不通过", () => {
        expectRejected(byTag(detail, "v1.1.0"));
    });

    it("包说明的版本与 Release 标签不一致是检查不通过", () => {
        expectRejected(byTag(detail, "v1.2.0"));
    });

    it("sha256 与包说明不符记 checksum-mismatch", () => {
        expect(byTag(detail, "v1.3.0")).toMatchObject({state: "check_failed", failure: {code: "checksum-mismatch"}});
    });

    it("版本项超过 8 KiB 记 info-too-large", () => {
        expect(byTag(detail, "v1.4.0")).toMatchObject({state: "check_failed", failure: {code: "info-too-large"}});
    });

    it("包超过 32 MiB 是检查不通过", () => {
        expectRejected(byTag(detail, "v1.5.0"));
    });

    it("检查不通过的版本不进审批队列与索引，批准不了", () => {
        expect(queuedFor(queue, id)).toEqual(["0.9.0"]);
        expect(outcome(approveFailed)).not.toBe("2xx");
        expect(index.index.plugins.map((plugin) => plugin.id)).not.toContain(id);
    });

    it("只有 id 对不上的版本时登记仍算没验证过", () => {
        expect(lone.verified).toBe(false);
        expect(lone.versions.map((version) => version.state)).toEqual(["check_failed"]);
    });
});

describe("解包与清单检查（输出 6.4、验收 2）", () => {
    const id = "fir.tool";
    const entries = {server: {location: "server", main: "server.js"}};
    const l10n = {source: "zh-CN", locales: ["zh-CN"]};
    const good = {"server.js": "export default {};\n", "locales/zh-CN.json": JSON.stringify({manifest: {displayName: "Fir"}})};
    let author: MarketUser;
    let repository: FakeRepository;
    let detail: PluginDetail;
    let fixed: Released;
    let recheckFixed: MarketResponse;
    let afterFix: PluginDetail;
    let recheckBroken: MarketResponse;
    let afterBroken: PluginDetail;

    beforeAll(async () => {
        author = authorOf("fir");
        repository = github.repository("fir/tool");
        releasePackage(repository, {id, version: "0.9.0", manifest: {entries, l10n}, files: good});
        releasePackage(repository, {id, version: "1.0.0", files: {"../escape.txt": "outside"}});
        releasePackage(repository, {id, version: "1.1.0", manifest: {name: "renamed"}});
        releasePackage(repository, {id, version: "1.2.0", manifest: {version: "9.9.9"}});
        releasePackage(repository, {id, version: "1.3.0", manifest: {entries}});
        releasePackage(repository, {id, version: "1.4.0", manifest: {l10n}});
        releasePackage(repository, {id, version: "1.5.0", manifest: {l10n}, files: {"locales/zh-CN.json": JSON.stringify({"a:b": "键里有冒号"})}});
        // 全零的内容压得很小，解开后单个文件超过 32 MiB。
        releasePackage(repository, {id, version: "1.6.0", files: {"zeros.bin": new Uint8Array(33 * MIB)}});
        releasePackage(repository, {id, version: "1.7.0", files: Object.fromEntries(Array.from({length: 10_000}, (_, index) => [`many/${String(index)}`, ""]))});
        await driver.register(author.jar, id, repository.path);
        detail = await driver.settled(author.jar, id, (current) => current.versions.length >= 9, 30_000);

        fixed = {tag: "v1.3.0", package: buildPluginPackage({id, version: "1.3.0", manifest: {entries}, files: good})};
        clobber(repository, fixed.tag, fixed.package);
        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        recheckFixed = await driver.recheck(author.jar, id, "1.3.0");
        afterFix = await driver.settled(author.jar, id, (current) => byVersion(current, "1.3.0")?.state !== "check_failed");

        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        const before = (await driver.detail(author.jar, id)).lastCheckAt;
        recheckBroken = await driver.recheck(author.jar, id, "1.1.0");
        afterBroken = await driver.settled(author.jar, id, (current) => current.lastCheckAt !== before);
    }, 90_000);

    it("带服务端入口与消息目录的合格包通过检查（下面几条各只坏一处）", () => {
        expect(byTag(detail, "v0.9.0")).toMatchObject({state: "pending", failure: null});
    });

    for (const [tag, title] of [
        ["v1.0.0", "解包越界（条目名带 ../）"],
        ["v1.1.0", "清单的 id 与包说明不一致"],
        ["v1.2.0", "清单的版本与包说明不一致"],
        ["v1.3.0", "缺清单声明的入口文件"],
        ["v1.4.0", "缺清单声明的消息目录"],
        ["v1.5.0", "消息目录不合格"],
        ["v1.6.0", "解开后单个文件超过上限"],
        ["v1.7.0", "文件数超过上限"],
    ] as const) {
        it(`${title}是检查不通过`, () => {
            expectRejected(byTag(detail, tag));
        });
    }

    it("修好附件后重新检查通过，记新的 sha256", () => {
        expect(outcome(recheckFixed)).toBe("2xx");
        expect(byVersion(afterFix, "1.3.0")).toMatchObject({state: "pending", failure: null, sha256: fixed.package.sha256});
    });

    it("没修好的重新检查仍是检查不通过", () => {
        expect(outcome(recheckBroken)).toBe("2xx");
        expectRejected(byVersion(afterBroken, "1.1.0"));
    });
});

describe("重新检查与立即检查的限制（输出 9、上限表、失败表）", () => {
    const id = "gum.tool";
    let author: MarketUser;
    let other: MarketUser;
    let first: MarketResponse;
    let second: MarketResponse;
    let recheckTooSoon: MarketResponse;
    let recheckLater: MarketResponse;
    let checkAfterRecheck: MarketResponse;
    let recheckPending: MarketResponse;
    let recheckIncluded: MarketResponse;
    let otherCheck: MarketResponse;
    let otherRecheck: MarketResponse;
    let unknownPlugin: MarketResponse;
    let unknownVersion: MarketResponse;

    beforeAll(async () => {
        author = authorOf("gum");
        other = authorOf("gorse");
        const repository = github.repository("gum/tool");
        releasePackage(repository, {id, version: "1.0.0", info: {sha256: "0".repeat(64)}});
        releasePackage(repository, {id, version: "1.1.0"});
        await driver.register(author.jar, id, repository.path);

        // 登记触发的那次检查不是“立即检查”，不占这 5 分钟一次的额度。
        first = await driver.check(author.jar, id);
        await driver.settled(author.jar, id, () => true);
        second = await driver.check(author.jar, id);
        recheckTooSoon = await driver.recheck(author.jar, id, "1.0.0");

        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        clobber(repository, "v1.0.0", buildPluginPackage({id, version: "1.0.0"}));
        recheckLater = await driver.recheck(author.jar, id, "1.0.0");
        await driver.settled(author.jar, id, (current) => byVersion(current, "1.0.0")?.state === "pending");
        checkAfterRecheck = await driver.check(author.jar, id);

        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        recheckPending = await driver.recheck(author.jar, id, "1.1.0");
        const approval = await driver.approve(id, ["1.1.0"]);
        if (outcome(approval) !== "2xx") throw new Error(`approving ${id}@1.1.0 answered ${outcome(approval)}`);
        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        recheckIncluded = await driver.recheck(author.jar, id, "1.1.0");

        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        otherCheck = await driver.check(other.jar, id);
        otherRecheck = await driver.recheck(other.jar, id, "1.0.0");
        unknownPlugin = await driver.check(author.jar, "gum.missing");
        unknownVersion = await driver.recheck(author.jar, id, "9.9.9");
    }, SETUP_MS);

    it("立即检查每个仓库 5 分钟一次：第二次是 429 rate_limited，带 Retry-After", () => {
        expect(outcome(first)).toBe("2xx");
        expect(outcome(second)).toBe(refusal("rate_limited"));
        const retryAfter = Number(second.headers.get("retry-after"));
        expect(retryAfter).toBeGreaterThan(0);
        expect(retryAfter).toBeLessThanOrEqual(MARKET_LIMITS.manualCheckIntervalMs / 1000);
    });

    it("重新检查与立即检查合计一个额度", () => {
        expect(outcome(recheckTooSoon)).toBe(refusal("rate_limited"));
        expect(outcome(recheckLater)).toBe("2xx");
        expect(outcome(checkAfterRecheck)).toBe(refusal("rate_limited"));
    });

    it("待批准与已收录的版本不能重新检查（409 not_recheckable）", () => {
        expect(outcome(recheckPending)).toBe(refusal("not_recheckable"));
        expect(outcome(recheckIncluded)).toBe(refusal("not_recheckable"));
    });

    it("别人的插件是 403 forbidden；没有的插件与版本是 404 not_found", () => {
        expect(outcome(otherCheck)).toBe(refusal("forbidden"));
        expect(outcome(otherRecheck)).toBe(refusal("forbidden"));
        expect(outcome(unknownPlugin)).toBe(refusal("not_found"));
        expect(outcome(unknownVersion)).toBe(refusal("not_found"));
    });
});

describe("暂时失败（输出 5、8）", () => {
    let author: MarketUser;
    const results = new Map<string, {readonly during: PluginDetail; readonly after: PluginDetail}>();
    let pushedOut: PluginDetail;
    let pushedOutFeed: string;

    beforeAll(async () => {
        author = authorOf("hazel");
        const cases = [
            {name: "feed-5xx", failure: {status: 503}, target: (path: string) => `/${path}/releases.atom`},
            {name: "feed-429", failure: {status: 429, retryAfterSeconds: 60}, target: (path: string) => `/${path}/releases.atom`},
            {name: "feed-403", failure: {status: 403, retryAfterSeconds: 60}, target: (path: string) => `/${path}/releases.atom`},
            {name: "info-5xx", failure: {status: 502}, target: (path: string) => `/${path}/releases/download/v1.0.0/${PACKAGE_INFO_FILE}`},
            {name: "package-5xx", failure: {status: 500}, target: (path: string) => `/${path}/releases/download/v1.0.0/hazel.package-5xx-1.0.0.nbook.zip`},
        ] as const;
        for (const {name, failure, target} of cases) {
            const id = `hazel.${name}`;
            const repository = github.repository(`hazel/${name}`);
            releasePackage(repository, {id, version: "1.0.0"});
            const path = target(repository.path);
            const restore = github.fail((request) => request.path === path, failure);
            let during: PluginDetail;
            try {
                during = await driver.register(author.jar, id, repository.path);
            } finally {
                restore();
            }
            results.set(name, {during, after: await driver.pollPlugin(author.jar, id)});
        }

        const id = "hazel.pushed-out";
        const repository = github.repository("hazel/pushed-out");
        releasePackage(repository, {id, version: "1.0.0"});
        const path = `/${repository.path}/releases/download/v1.0.0/${id}-1.0.0.nbook.zip`;
        const restore = github.fail((request) => request.path === path, {status: 503});
        try {
            await driver.register(author.jar, id, repository.path);
            // 10 个更新的预发布版把 v1.0.0 挤出 atom 的窗口。
            for (let index = 1; index <= 10; index++) repository.release(`v2.0.0-rc.${String(index)}`);
            await driver.pollPlugin(author.jar, id);
        } finally {
            restore();
        }
        pushedOutFeed = await (await fetch(`${github.url}/${repository.path}/releases.atom`, {headers: {"X-Fake-Host": "github.com"}})).text();
        pushedOut = await driver.pollPlugin(author.jar, id);
    }, SETUP_MS);

    for (const [name, title, reason] of [
        ["feed-5xx", "发布列表 5xx", "source-unreachable"],
        ["feed-429", "发布列表 429", "rate-limited"],
        ["feed-403", "发布列表 403 带 Retry-After", "rate-limited"],
        ["info-5xx", "包说明 5xx", "source-unreachable"],
        ["package-5xx", "包下载 5xx", "source-unreachable"],
    ] as const) {
        it(`${title}：不记在版本上，作者看到原因 ${reason} 与检查时刻；下一轮收下`, () => {
            const {during, after} = results.get(name)!;
            expect(during).toMatchObject({versions: [], transientReason: reason, checkError: null});
            expect(during.lastCheckAt).not.toBeNull();
            expect(after).toMatchObject({transientReason: null, checkError: null});
            expect(states(after)).toEqual({"1.0.0": "pending"});
        });
    }

    it("发现过的版本暂时失败后接着试，不要求它还在 atom 里", () => {
        expect(pushedOutFeed).not.toContain('releases/tag/v1.0.0"');
        expect(states(pushedOut)).toEqual({"1.0.0": "pending"});
    });
});

describe("请求的主机与读不到仓库（输出 11、验收 8）", () => {
    const id = "ivy.tool";
    let author: MarketUser;
    let detail: PluginDetail;
    let recheck: MarketResponse;
    let afterFix: PluginDetail;
    let feed: PluginDetail;
    let ghost: PluginDetail;

    beforeAll(async () => {
        author = authorOf("ivy");
        const repository = github.repository("ivy/tool");
        const first = releasePackage(repository, {id, version: "1.0.0"});
        repository.redirectAsset(first.tag, first.package.fileName, "https://evil.invalid/package.zip");
        releasePackage(repository, {id, version: "1.1.0"});
        repository.redirectAsset("v1.1.0", PACKAGE_INFO_FILE, "https://elsewhere.invalid/nbook-plugin.json");
        detail = await driver.register(author.jar, id, repository.path);

        clobber(repository, first.tag, first.package);
        await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
        recheck = await driver.recheck(author.jar, id, "1.0.0");
        afterFix = await driver.settled(author.jar, id, (current) => byVersion(current, "1.0.0")?.state === "pending");

        const feedRepository = github.repository("ivy/feed");
        releasePackage(feedRepository, {id: "ivy.feed", version: "1.0.0"});
        const restore = github.fail((request) => request.path === atomPath(feedRepository), {status: 302, location: "https://evil.invalid/releases.atom"});
        try {
            feed = await driver.register(author.jar, "ivy.feed", feedRepository.path);
        } finally {
            restore();
        }
        ghost = await driver.register(author.jar, "ivy.ghost", "ivy/no-such-repository");
    }, SETUP_MS);

    it("包跳到名单外的主机：这个版本检查不通过，原因写出那个主机，不算暂时失败", () => {
        expect(byTag(detail, "v1.0.0")).toMatchObject({state: "check_failed", failure: {host: "evil.invalid"}});
        expect(detail.transientReason).toBeNull();
    });

    it("包说明跳到名单外的主机同样检查不通过", () => {
        expect(byTag(detail, "v1.1.0")).toMatchObject({state: "check_failed", failure: {host: "elsewhere.invalid"}});
    });

    it("不再跳转后重新检查通过", () => {
        expect(outcome(recheck)).toBe("2xx");
        expect(byVersion(afterFix, "1.0.0")).toMatchObject({state: "pending", failure: null});
    });

    it("发布列表跳到名单外的主机：记在插件上、写出主机，没有版本记录", () => {
        expect(feed).toMatchObject({versions: [], transientReason: null, checkError: {host: "evil.invalid"}});
    });

    it("仓库不存在记在插件上：source-not-found", () => {
        expect(ghost).toMatchObject({versions: [], verified: false, transientReason: null, checkError: {code: "source-not-found"}});
    });
});

describe("同一个仓库同一时刻只有一次检查（输出 5）", () => {
    const id = "juniper.tool";
    let author: MarketUser;
    let manual: MarketResponse;
    let whileRunning: PluginDetail;
    let atomWhileRunning: number;
    let atomAfter: number;
    let finished: PluginDetail;

    beforeAll(async () => {
        author = authorOf("juniper");
        const repository = github.repository("juniper/tool");
        releasePackage(repository, {id, version: "1.0.0"});
        github.repository("juniper/barrier");
        github.clearRequests();
        const release = github.hold((request) => request.path === atomPath(repository));
        let registration: Promise<MarketResponse> | undefined;
        try {
            // 不等登记的响应：它回不回得来与检查做没做完无关，挡着的时候也能接着触发。
            registration = marketApi(market.site.url, MARKET_PATHS.plugins, {method: "POST", jar: author.jar, body: {id, repository: repository.path}});
            await waitUntil("the registration check to read the feed", () => requestsTo(atomPath(repository)).length > 0);
            manual = await driver.check(author.jar, id);
            // 屏障：另一个仓库的一整次检查做完时，上面那次若另起了读取，早该到了假 GitHub。
            await driver.register(author.jar, "juniper.barrier", "juniper/barrier");
            atomWhileRunning = requestsTo(atomPath(repository)).length;
            whileRunning = await driver.detail(author.jar, id);
        } finally {
            release();
        }
        await registration;
        finished = await driver.settled(author.jar, id, (current) => current.versions.length > 0);
        atomAfter = requestsTo(atomPath(repository)).length;
    }, SETUP_MS);

    it("检查进行中插件标着 checking；这时再点立即检查被受理但不另读一次，得到同一次的结果", () => {
        expect(whileRunning.checking).toBe(true);
        expect(outcome(manual)).toBe("2xx");
        expect(atomWhileRunning).toBe(1);
        expect(atomAfter).toBe(1);
        expect(states(finished)).toEqual({"1.0.0": "pending"});
    });
});

// 这一组把时钟拨过一天以上，放在最后。
describe("标签先出现、包说明后补（输出 5）", () => {
    const id = "kauri.tool";
    const lateId = "kauri.late";
    let author: MarketUser;
    let waiting: PluginDetail;
    let stillWaiting: PluginDetail;
    let arrived: PluginDetail;
    let gaveUp: PluginDetail;
    let ignored: PluginDetail;
    let manual: MarketResponse;
    let retried: PluginDetail;

    beforeAll(async () => {
        author = authorOf("kauri");
        const repository = github.repository("kauri/tool");
        repository.release("v1.0.0");
        waiting = await driver.register(author.jar, id, repository.path);
        stillWaiting = await driver.pollPlugin(author.jar, id);
        clobber(repository, "v1.0.0", buildPluginPackage({id, version: "1.0.0"}));
        arrived = await driver.pollPlugin(author.jar, id);

        const late = github.repository("kauri/late");
        late.release("v1.0.0");
        await driver.register(author.jar, lateId, late.path);
        await market.site.advanceClock(DAY);
        gaveUp = await driver.pollPlugin(author.jar, lateId);
        clobber(late, "v1.0.0", buildPluginPackage({id: lateId, version: "1.0.0"}));
        ignored = await driver.pollPlugin(author.jar, lateId);
        const checked = await driver.checkNow(author.jar, lateId);
        manual = checked.response;
        retried = await driver.settled(author.jar, lateId, (current) => current.versions.length > 0);
    }, SETUP_MS);

    it("还没有包说明时不记版本，列在等待的标签里，24 小时内反复再试", () => {
        for (const detail of [waiting, stillWaiting]) expect(detail).toMatchObject({versions: [], waitingTags: [{tag: "v1.0.0", gaveUp: false}], verified: false});
    });

    it("补上包说明后下一轮处理，版本号没有算作用过", () => {
        expect(states(arrived)).toEqual({"1.0.0": "pending"});
        expect(arrived.waitingTags).toEqual([]);
    });

    it("超过 24 小时跳过并在作者页列出，之后补上也不再轮询它", () => {
        expect(gaveUp).toMatchObject({versions: [], waitingTags: [{tag: "v1.0.0", gaveUp: true}]});
        expect(ignored).toMatchObject({versions: [], waitingTags: [{tag: "v1.0.0", gaveUp: true}]});
    });

    it("立即检查让它重新开始试", () => {
        expect(outcome(manual)).toBe("2xx");
        expect(states(retried)).toEqual({"1.0.0": "pending"});
        expect(retried.waitingTags).toEqual([]);
    });
});
