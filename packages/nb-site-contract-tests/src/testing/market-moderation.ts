/**
 * 处置、签名恢复与分发用例的底座（`site.market` 输出 14 到 21）：管理员与作者的处置请求、应急命令行、等对外文件变成某个样子、
 * 在同一个数据目录上换个进程。只经 HTTP 与命令行说话。不含断言；只有造场景要的读取不成功时才抛错。
 */

import {createHash} from "node:crypto";

import {BanListResponse, MARKET_PATHS, MarketMeResponse, type Ban, type CreateBanRequest} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import type {CookieJar} from "./identity";
import {fetchPublished, loginToMarket, marketApi, type MarketResponse, type MarketSite} from "./market";
import {indexVersions, parseIndex, type IndexBan, type PublishedIndex} from "./market-publishing";
import type {CommandResult, Env, SiteSandbox} from "./process";

/** `site.market` 输出 16：服务在运行时，处置在这个时间内体现到对外文件。 */
export const EFFECT_DEADLINE_MS = 60_000;

export interface Moderation {
    withdraw(jar: CookieJar, id: string, version: string, reason?: string): Promise<MarketResponse>;
    delist(jar: CookieJar, id: string, reason?: string): Promise<MarketResponse>;
    adminWithdraw(id: string, version: string, reason: string): Promise<MarketResponse>;
    adminDelist(id: string, reason: string): Promise<MarketResponse>;
    restore(id: string): Promise<MarketResponse>;
    release(id: string): Promise<MarketResponse>;
    ban(body: CreateBanRequest): Promise<MarketResponse>;
    revokeBan(banId: number, reason: string): Promise<MarketResponse>;
    bans(): Promise<readonly Ban[]>;
    /** 某个插件还没撤销的那条封禁的编号。 */
    activeBanId(pluginId: string): Promise<number>;
    freeze(publisher: string, reason: string): Promise<MarketResponse>;
    unfreeze(publisher: string, reason: string): Promise<MarketResponse>;
    transfer(publisher: string, username: string): Promise<MarketResponse>;
    clearHostedProblem(id: string, version: string): Promise<MarketResponse>;
    me(jar: CookieJar): Promise<MarketMeResponse>;
}

export function moderation(market: MarketSite): Moderation {
    const url = market.site.url;
    const post = (jar: CookieJar, path: string, body?: unknown): Promise<MarketResponse> => marketApi(url, path, {method: "POST", jar, ...(body === undefined ? {} : {body})});
    const admin = (path: string, body?: unknown): Promise<MarketResponse> => post(market.admin.jar, path, body);
    const optionalReason = (reason: string | undefined): {reason?: string} => (reason === undefined ? {} : {reason});
    const bans = async (): Promise<readonly Ban[]> => {
        const response = await marketApi(url, MARKET_PATHS.adminBans, {jar: market.admin.jar});
        if (response.status !== 200 || !Value.Check(BanListResponse, response.body)) throw new Error(`GET ${MARKET_PATHS.adminBans} answered ${String(response.status)} or an unexpected shape: ${response.text.slice(0, 600)}`);
        return response.body.items;
    };
    return {
        withdraw: (jar, id, version, reason) => post(jar, MARKET_PATHS.versionWithdraw(id, version), optionalReason(reason)),
        delist: (jar, id, reason) => post(jar, MARKET_PATHS.pluginDelist(id), optionalReason(reason)),
        adminWithdraw: (id, version, reason) => admin(MARKET_PATHS.adminWithdraw(id, version), {reason}),
        adminDelist: (id, reason) => admin(MARKET_PATHS.adminDelist(id), {reason}),
        restore: (id) => admin(MARKET_PATHS.adminRestore(id)),
        release: (id) => admin(MARKET_PATHS.adminRelease(id)),
        ban: (body) => admin(MARKET_PATHS.adminBans, body),
        revokeBan: (banId, reason) => admin(MARKET_PATHS.adminRevokeBan(banId), {reason}),
        bans,
        activeBanId: async (pluginId) => {
            const found = (await bans()).find((ban) => ban.pluginId === pluginId && ban.revokedAt === null);
            if (found === undefined) throw new Error(`no active ban for ${pluginId}`);
            return found.id;
        },
        freeze: (publisher, reason) => admin(MARKET_PATHS.adminFreezePublisher(publisher), {reason}),
        unfreeze: (publisher, reason) => admin(MARKET_PATHS.adminUnfreezePublisher(publisher), {reason}),
        transfer: (publisher, username) => admin(MARKET_PATHS.adminTransferPublisher(publisher), {username}),
        clearHostedProblem: (id, version) => admin(MARKET_PATHS.adminClearHostedProblem(id, version)),
        me: async (jar) => {
            const response = await marketApi(url, MARKET_PATHS.me, {jar});
            if (response.status !== 200 || !Value.Check(MarketMeResponse, response.body)) throw new Error(`GET ${MARKET_PATHS.me} answered ${String(response.status)}: ${response.text.slice(0, 600)}`);
            return response.body;
        },
    };
}

/** 索引里的版本号，从小到大按字符串排。 */
export function versionsIn(published: PublishedIndex, id: string): string[] {
    return indexVersions(published.index, id)
        .map((entry) => entry.version)
        .sort();
}

export function blockedFor(published: PublishedIndex, id: string): readonly IndexBan[] {
    return (published.index.blocked ?? []).filter((ban) => ban.id === id);
}

/** 签名文件说的哈希是不是这份索引字节的哈希。 */
export function paired(published: PublishedIndex): boolean {
    return published.published.file?.indexSha256 === createHash("sha256").update(published.published.index.bytes).digest("hex");
}

/**
 * 只读对外的两个文件（不跑任何任务），等到它们配得上且 `match` 成立；超时交回最后一次读到的，由用例断言。
 */
export async function publishedWhen(processUrl: string, match: (published: PublishedIndex) => boolean, timeoutMs = EFFECT_DEADLINE_MS): Promise<PublishedIndex> {
    let last = parseIndex(await fetchPublished(processUrl));
    try {
        await waitUntil(
            "the published files to change",
            async () => {
                last = parseIndex(await fetchPublished(processUrl));
                return paired(last) && match(last) ? true : undefined;
            },
            {timeoutMs, intervalMs: 50},
        );
    } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("the published files to change")) throw error;
    }
    return last;
}

/**
 * 跑 `nb-site market <args…>`。应急命令不带测试控制口令，所以去掉假 GitHub 的变量（否则是 `config_invalid`，`test_only`）。
 */
export function marketCommand(sandbox: SiteSandbox, market: Pick<MarketSite, "dataDir" | "env">, args: readonly string[], env: Env = {}): Promise<CommandResult> {
    return sandbox.run("market", {dataDir: market.dataDir, args, env: {...market.env, NB_SITE_MARKET_TEST_GITHUB: undefined, ...env}, timeoutMs: 20_000});
}

/** 跑 `nb-site backup`，非零退出时抛错。 */
export async function backupMarket(sandbox: SiteSandbox, market: Pick<MarketSite, "dataDir" | "env">): Promise<CommandResult> {
    const result = await sandbox.run("backup", {dataDir: market.dataDir, env: {...market.env, NB_SITE_MARKET_TEST_GITHUB: undefined}, timeoutMs: 20_000});
    if (result.exitCode !== 0) throw new Error(`backup exited ${String(result.exitCode)}: ${result.stderr}`);
    return result;
}

/**
 * 在同一个数据目录上另起一个市场进程（原来的要先停掉）。时钟偏移归零。`env` 盖在原来的变量上。
 * 返回的 `register`、`createAccount` 仍指着最初那个进程，要的账号在换进程之前建好。
 */
export async function restartMarket(sandbox: SiteSandbox, market: MarketSite, env: Env = {}): Promise<MarketSite> {
    const merged = {...market.env, ...env};
    const site = await sandbox.start({dataDir: market.dataDir, env: merged});
    await site.ready();
    return {...market, site, env: merged};
}

/** 管理员重新登录账号站与市场：换回备份里的市场库之后旧的市场会话不再认。 */
export async function reloginAdmin(market: MarketSite): Promise<MarketSite> {
    const accountJar = await market.accountLogin(market.site.url, market.admin.username);
    return {...market, admin: {...market.admin, accountJar, jar: await loginToMarket(market.site.url, accountJar, market.client)}};
}
