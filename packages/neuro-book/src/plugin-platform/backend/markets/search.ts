/**
 * 市场搜索（docs/specs/runtime/plugin-marketplace.md 输出 14）：只在启用且已开放的市场的本地缓存上做，不联网。插件页的搜索与浏览、
 * 命令行的 `plugin search`、以后的 Agent 工具共用这一个函数，所以排序与“哪些不列出”只在这里定。
 *
 * 匹配按档，数字小的在前；同一档里官方市场在前，再按 id（同 id 的几个市场按市场 key，保证输出稳定）：
 * 0. id 或显示名与查询完全相同；
 * 1. id 或显示名以查询开头；
 * 2. id 或显示名里含有查询。Spec 的档位表没有单列这一档：id 是 `发布者.名字`，用户常只记得名字，不放在前缀与关键词之间的话，
 *    只能靠说明或关键词碰到它；
 * 3. 某个关键词含有查询；
 * 4. 说明里含有查询。
 * 查询为空时不筛选，全部列出（同档，只按官方在前与 id 排）。比较前都转小写，不做别的规范化。
 *
 * 不列出的插件：没有任何可提供的版本，即全部版本都被封禁、或只剩预发布版本（`pickVersion` 不把预发布当最新）。被封禁的版本
 * 按 `bannedVersion` 排除，作用范围同安装：官方市场的封禁对所有同 id 的插件生效，第三方市场的封禁只对它自己的插件生效。
 * 部分版本被封禁而其余可用时照常列出，只是封禁的版本不参选。
 */

import type {MarketPlugin} from "@notnotype/nb-plugin-format/marketplace";
import type {ContributionSummary} from "@notnotype/nb-plugin-format/package";

import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import type {MarketSearchItem, MarketSearchOutput} from "../../shared/market-types";
import type {MarketFailure, MarketEntry, Markets} from "./markets";
import type {PendingChange} from "../../shared/types";
import {bannedVersion} from "./bans";
import type {MarketBans} from "./bans";
import {missingHostFeatures} from "../../shared/versions";
import {pickVersion} from "../sources/select";
import type {Candidate} from "../sources/select";

/** 一个已登记的第三方插件：搜索只用它给结果标“已装”。 */
export interface InstalledPlugin {
    readonly id: string;
    /** 登记表里的版本：有运行实例时是运行中的，否则是目标版本（同插件列表的 `version`）。 */
    readonly version: string;
    readonly origin: Origin | null;
    readonly pending: ReadonlyArray<PendingChange>;
}

export interface MarketSearchInput {
    /** 空串（去掉首尾空白后）列出全部。 */
    readonly query: string;
    /** 至多交回几项；排序在截断之前。 */
    readonly limit: number;
    /** 只搜这一个市场（`browse`）；不给搜全部启用的市场。 */
    readonly market?: string;
}

export type MarketSearchResult =
    | ({readonly ok: true} & MarketSearchOutput)
    /** `market-missing`：给的 key 不在市场源里；`markets-file-failed`：读不了市场源文件。 */
    | {readonly ok: false; readonly code: Extract<MarketFailure["code"], "market-missing" | "markets-file-failed">; readonly detail: string};

export interface MarketSearch {
    search(input: MarketSearchInput): Promise<MarketSearchResult>;
}

export interface MarketSearchOptions {
    readonly markets: Markets;
    readonly profile: PlatformProfile;
    /** 此刻登记的第三方插件；每次搜索现读（装完立刻在搜索里变成“已装”）。 */
    readonly installed: () => Promise<ReadonlyArray<InstalledPlugin>>;
}

/** 档位，越小越靠前；`ALL` 是空查询。 */
const TIER = {exact: 0, prefix: 1, name: 2, keyword: 3, description: 4, all: 5} as const;

/** 查询（已小写）对一个插件命中的最靠前的档；没命中为 null。 */
function tierOf(plugin: MarketPlugin, query: string): number | null {
    if (query === "") return TIER.all;
    const names = [plugin.id.toLowerCase(), ...(plugin.displayName === undefined ? [] : [plugin.displayName.toLowerCase()])];
    if (names.some((name) => name === query)) return TIER.exact;
    if (names.some((name) => name.startsWith(query))) return TIER.prefix;
    if (names.some((name) => name.includes(query))) return TIER.name;
    if (plugin.keywords.some((keyword) => keyword.toLowerCase().includes(query))) return TIER.keyword;
    if (plugin.description?.toLowerCase().includes(query) === true) return TIER.description;
    return null;
}

/** 市场的显示名：市场自己写的，没写取 `name`；没有取到过索引时为 null。同市场状态与安装预览用同一个规则。 */
function marketDisplayName(entry: MarketEntry): string | null {
    const index = entry.cache?.index;
    if (index === undefined) return null;
    return index.displayName ?? (index.name === "" ? null : index.name);
}

function itemOf(entry: MarketEntry, plugin: MarketPlugin, options: {readonly profile: PlatformProfile; readonly bans: ReadonlyArray<MarketBans>; readonly installed: ReadonlyMap<string, InstalledPlugin>}): MarketSearchItem | null {
    const {profile} = options;
    const engine = profile.format.platform.engine;
    const candidates: ReadonlyArray<Candidate<(typeof plugin.versions)[number]>> = plugin.versions.map((item) => ({version: item.version, engines: item.engines[engine]!, ...(item.hostFeatures === undefined ? {} : {hostFeatures: item.hostFeatures}), fetch: item}));
    const selection = pickVersion(candidates, {
        host: profile,
        current: null,
        exclude: bannedVersion(plugin.id, entry.url, options.bans),
    });
    if (selection.latest === null && selection.newestIncompatible === null) return null;
    const contributes: ContributionSummary | null = selection.latest?.fetch.contributes ?? null;
    const installed = options.installed.get(plugin.id);
    return {
        id: plugin.id,
        displayName: plugin.displayName ?? null,
        description: plugin.description ?? null,
        market: {key: entry.key, displayName: marketDisplayName(entry), official: entry.official},
        publisher: plugin.publisher === undefined ? null : {name: plugin.publisher.name, ...(plugin.publisher.url === undefined ? {} : {url: plugin.publisher.url})},
        repository: plugin.repository ?? null,
        latest: selection.latest === null ? null : {version: selection.latest.version, engines: selection.latest.engines},
        contributes,
        newestIncompatible: selection.newestIncompatible === null ? null : requirementOf(profile, selection.newestIncompatible),
        installed: installed === undefined ? null : {version: installed.version, pending: [...installed.pending], fromThisMarket: installed.origin?.kind === "market" && installed.origin.market === entry.url},
    };
}

/** 不兼容版本的要求：缺宿主特性时带上缺的那几项，界面据此写“需要 X”而不是“要求更新的版本”。 */
function requirementOf(profile: PlatformProfile, candidate: Candidate): NonNullable<MarketSearchItem["newestIncompatible"]> {
    const missing = missingHostFeatures(profile, candidate);
    return {version: candidate.version, engines: candidate.engines, ...(missing.length === 0 ? {} : {missing})};
}

/** 稳定、不依赖语言环境的字符串比较。 */
const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export function createMarketSearch(options: MarketSearchOptions): MarketSearch {
    return {
        async search(input) {
            const read = await options.markets.entries();
            if (!read.ok) return {ok: false, code: "markets-file-failed", detail: read.detail};
            if (input.market !== undefined && !read.entries.some((entry) => entry.key === input.market)) return {ok: false, code: "market-missing", detail: `没有名为 ${input.market} 的市场`};
            // 停用的官方市场与未开放的官方站不浏览（Spec 输出 4）；没有缓存的市场没有东西可搜。
            const searchable = read.entries.filter((entry) => entry.enabled && entry.live && entry.cache !== null && (input.market === undefined || entry.key === input.market));
            const bans = await options.markets.bans();
            const installed = new Map((await options.installed()).map((plugin) => [plugin.id, plugin]));
            const query = input.query.trim().toLowerCase();
            const hits: Array<{readonly tier: number; readonly item: MarketSearchItem}> = [];
            for (const entry of searchable) {
                for (const plugin of entry.cache!.index.plugins) {
                    const tier = tierOf(plugin, query);
                    if (tier === null) continue;
                    const item = itemOf(entry, plugin, {profile: options.profile, bans, installed});
                    if (item !== null) hits.push({tier, item});
                }
            }
            hits.sort((left, right) => left.tier - right.tier
                || Number(right.item.market.official) - Number(left.item.market.official)
                || compareText(left.item.id, right.item.id)
                || compareText(left.item.market.key, right.item.market.key));
            return {ok: true, total: hits.length, items: hits.slice(0, Math.max(0, Math.floor(input.limit))).map((hit) => hit.item)};
        },
    };
}
