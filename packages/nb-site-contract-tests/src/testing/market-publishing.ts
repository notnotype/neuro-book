/**
 * 收录与来源用例的底座（`site.market` 输出 3、5 到 9、11、12）：造作者与登记、往假 GitHub 发版本、触发检查并等它做完、
 * 管理员的批准与拒绝、读签好的索引。只经 HTTP 与假 GitHub 说话。不含断言；只有造场景要的读取不成功时才抛错。
 *
 * 等检查做完：`checking` 为 false 且 `lastCheckAt` 变了。每次触发前都把时钟往前拨过（轮询间隔或手动检查的间隔），
 * 所以“变了”一定成立。超时交回最后一次读到的详情，由用例对着它报出差在哪里。
 */

import {
    AdminQueueResponse,
    AuditListResponse,
    MARKET_ERROR_STATUS,
    MARKET_LIMITS,
    MARKET_PATHS,
    MarketErrorBody,
    PluginDetail,
    type AuditItem,
    type MarketErrorCode,
    type PluginSource,
    type PluginVersion,
} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import type {FakeRepository} from "./fake-github";
import type {CookieJar} from "./identity";
import {fetchPublished, marketApi, type MarketResponse, type MarketSite, type MarketUser, type Published} from "./market";
import {buildPluginPackage, PACKAGE_INFO_FILE, type PluginPackage, type PluginPackageOptions} from "./plugin-package";

/** 缺省的轮询间隔（`NB_SITE_MARKET_POLL_MINUTES` 的缺省）。 */
export const POLL_INTERVAL_MS = 30 * 60 * 1000;
const SETTLE_TIMEOUT_MS = 8_000;

/** 成功是 `"2xx"`（成功的状态码 Spec 没写）；合格的失败体是 `"<状态> <码>"`；别的原样带出来，让断言信息看得懂。 */
export function outcome(response: MarketResponse): string {
    if (response.status >= 200 && response.status < 300) return "2xx";
    if (Value.Check(MarketErrorBody, response.body)) return `${String(response.status)} ${response.body.error}`;
    return `${String(response.status)} ${response.text.slice(0, 200)}`;
}

/** 失败表里一个码该有的 `outcome`。 */
export function refusal(code: MarketErrorCode): string {
    return `${String(MARKET_ERROR_STATUS[code])} ${code}`;
}

export interface Released {
    readonly tag: string;
    readonly package: PluginPackage;
}

/** 打一个包发成一个 Release。`tag` 缺省 `v<版本>`。 */
export function releasePackage(repository: FakeRepository, options: PluginPackageOptions & {readonly tag?: string}): Released {
    const {tag = `v${options.version}`, ...build} = options;
    const built = buildPluginPackage(build);
    repository.release(tag, built.assets);
    return {tag, package: built};
}

/** 换掉已有标签的包说明与包（`--clobber`）。 */
export function clobber(repository: FakeRepository, tag: string, built: PluginPackage): void {
    for (const [file, content] of Object.entries(built.assets)) repository.upload(tag, file, content);
}

/** Release 附件在 `github.com` 上的地址：`external` 模式下索引里的 `url`。 */
export function assetUrl(repositoryPath: string, tag: string, file: string): string {
    return `https://github.com/${repositoryPath}/releases/download/${tag}/${file}`;
}

export {PACKAGE_INFO_FILE};

export const byTag = (detail: PluginDetail, tag: string): PluginVersion | undefined => detail.versions.find((version) => version.tag === tag);
export const byVersion = (detail: PluginDetail, version: string): PluginVersion | undefined => detail.versions.find((entry) => entry.version === version);
export const sourceOf = (repository: FakeRepository): PluginSource => ({repoId: repository.id, path: repository.path});

export interface IndexVersion {
    readonly version: string;
    readonly url: string;
    readonly sha256: string;
    readonly [field: string]: unknown;
}

/** 索引 `blocked` 的一项（`runtime.plugin-marketplace` 的索引格式）。 */
export interface IndexBan {
    readonly id: string;
    readonly versions: string;
    readonly reason: string;
    readonly at: string;
}

export interface MarketIndex {
    readonly schema: string;
    readonly name: string;
    readonly plugins: readonly {readonly id: string; readonly versions: readonly IndexVersion[]}[];
    readonly blocked?: readonly IndexBan[];
}

export interface PublishedIndex {
    readonly published: Published;
    readonly index: MarketIndex;
}

export interface MarketDriver {
    /** 注册一个账号、登录市场并占一个发布者名。 */
    author(username: string, publisher: string): Promise<MarketUser>;
    /** 登记一个插件并等登记后的那次检查做完。仓库要先在假 GitHub 上建好。 */
    register(jar: CookieJar, id: string, repository: string): Promise<PluginDetail>;
    detail(jar: CookieJar, id: string): Promise<PluginDetail>;
    /** 等到没有检查在进行、`match` 成立；超时交回最后一次读到的。 */
    settled(jar: CookieJar, id: string, match: (detail: PluginDetail) => boolean, timeoutMs?: number): Promise<PluginDetail>;
    /** 拨过一个轮询间隔、跑一次 `poll`，不等某个插件。 */
    poll(): Promise<void>;
    /** `poll`，再等这个插件的这一轮检查做完。 */
    pollPlugin(jar: CookieJar, id: string): Promise<PluginDetail>;
    /** 拨过手动检查的间隔后点“立即检查”，等它做完。 */
    checkNow(jar: CookieJar, id: string): Promise<{readonly response: MarketResponse; readonly detail: PluginDetail}>;
    check(jar: CookieJar, id: string): Promise<MarketResponse>;
    recheck(jar: CookieJar, id: string, version: string): Promise<MarketResponse>;
    changeRepository(jar: CookieJar, id: string, repository: string): Promise<MarketResponse>;
    approve(id: string, versions: readonly string[]): Promise<MarketResponse>;
    reject(id: string, version: string, reason: string): Promise<MarketResponse>;
    approveSource(id: string, source: PluginSource): Promise<MarketResponse>;
    rejectSource(id: string, reason: string): Promise<MarketResponse>;
    queue(): Promise<AdminQueueResponse>;
    /** 最新的一页审计（100 条）。 */
    audit(): Promise<readonly AuditItem[]>;
    /** 跑一次 `publish` 后读对外的两个文件。 */
    publish(): Promise<PublishedIndex>;
}

/** 索引里某个插件的版本项；插件不在索引里时为空数组。 */
export function indexVersions(index: MarketIndex, id: string): readonly IndexVersion[] {
    return index.plugins.find((plugin) => plugin.id === id)?.versions ?? [];
}

export function parseIndex(published: Published): PublishedIndex {
    const body = published.index.body as Partial<MarketIndex> | null;
    if (published.index.status !== 200 || !Array.isArray(body?.plugins)) throw new Error(`the index answered ${String(published.index.status)}: ${published.index.text.slice(0, 200)}`);
    return {published, index: body as MarketIndex};
}

export function marketDriver(market: MarketSite): MarketDriver {
    const url = market.site.url;
    const post = (jar: CookieJar, path: string, body?: unknown): Promise<MarketResponse> => marketApi(url, path, {method: "POST", jar, ...(body === undefined ? {} : {body})});

    const read = async <T>(jar: CookieJar, path: string, accepts: (body: unknown) => body is T): Promise<T> => {
        const response = await marketApi(url, path, {jar});
        if (response.status !== 200 || !accepts(response.body)) throw new Error(`GET ${path} answered ${String(response.status)} or an unexpected shape: ${response.text.slice(0, 600)}`);
        return response.body;
    };

    const detail = (jar: CookieJar, id: string): Promise<PluginDetail> => read(jar, MARKET_PATHS.plugin(id), (body): body is PluginDetail => Value.Check(PluginDetail, body));

    const settled = async (jar: CookieJar, id: string, match: (detail: PluginDetail) => boolean, timeoutMs = SETTLE_TIMEOUT_MS): Promise<PluginDetail> => {
        let last = await detail(jar, id);
        try {
            await waitUntil(
                `the check of ${id}`,
                async () => {
                    last = await detail(jar, id);
                    return !last.checking && match(last) ? true : undefined;
                },
                {timeoutMs, intervalMs: 25},
            );
        } catch (error) {
            // 超时交回最后一次读到的；读取本身失败照常抛出。
            if (!(error instanceof Error) || !error.message.includes("the check of")) throw error;
        }
        return last;
    };

    const poll = async (): Promise<void> => {
        await market.site.advanceClock(POLL_INTERVAL_MS);
        const job = await market.site.runJob("market", "poll");
        if (job.status !== 200) throw new Error(`running the poll job answered ${String(job.status)}: ${JSON.stringify(job.body)}`);
    };

    const check = (jar: CookieJar, id: string): Promise<MarketResponse> => post(jar, MARKET_PATHS.pluginCheck(id));

    return {
        author: async (username, publisher) => {
            const user = await market.register(username);
            const claimed = await post(user.jar, MARKET_PATHS.publishers, {name: publisher});
            if (outcome(claimed) !== "2xx") throw new Error(`claiming ${publisher} answered ${outcome(claimed)}`);
            return user;
        },
        register: async (jar, id, repository) => {
            const response = await post(jar, MARKET_PATHS.plugins, {id, repository});
            if (outcome(response) !== "2xx") throw new Error(`registering ${id} answered ${outcome(response)}`);
            return settled(jar, id, (current) => current.lastCheckAt !== null);
        },
        detail,
        settled,
        poll,
        pollPlugin: async (jar, id) => {
            const before = (await detail(jar, id)).lastCheckAt;
            await poll();
            return settled(jar, id, (current) => current.lastCheckAt !== before);
        },
        checkNow: async (jar, id) => {
            await market.site.advanceClock(MARKET_LIMITS.manualCheckIntervalMs);
            const before = (await detail(jar, id)).lastCheckAt;
            const response = await check(jar, id);
            const after = outcome(response) === "2xx" ? await settled(jar, id, (current) => current.lastCheckAt !== before) : await detail(jar, id);
            return {response, detail: after};
        },
        check,
        recheck: (jar, id, version) => post(jar, MARKET_PATHS.versionRecheck(id, version)),
        changeRepository: (jar, id, repository) => post(jar, MARKET_PATHS.pluginRepository(id), {repository}),
        approve: (id, versions) => post(market.admin.jar, MARKET_PATHS.adminApprove(id), {versions}),
        reject: (id, version, reason) => post(market.admin.jar, MARKET_PATHS.adminReject(id, version), {reason}),
        approveSource: (id, source) => post(market.admin.jar, MARKET_PATHS.adminSourceApprove(id), {repoId: source.repoId, path: source.path}),
        rejectSource: (id, reason) => post(market.admin.jar, MARKET_PATHS.adminSourceReject(id), {reason}),
        queue: () => read(market.admin.jar, MARKET_PATHS.adminQueue, (body): body is AdminQueueResponse => Value.Check(AdminQueueResponse, body)),
        audit: async () => (await read(market.admin.jar, `${MARKET_PATHS.adminAudit}?pageSize=100`, (body): body is AuditListResponse => Value.Check(AuditListResponse, body))).items,
        publish: async () => {
            const job = await market.site.runJob("market", "publish");
            if (job.status !== 200) throw new Error(`running the publish job answered ${String(job.status)}: ${JSON.stringify(job.body)}`);
            return parseIndex(await fetchPublished(url));
        },
    };
}
