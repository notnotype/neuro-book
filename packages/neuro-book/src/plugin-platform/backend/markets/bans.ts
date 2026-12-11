/**
 * 封禁的判断（docs/specs/runtime/plugin-marketplace.md 输出 9、10）：某个插件的某个版本是否被封禁，只看当下各市场缓存里的封禁
 * 列表，不往登记表写任何标记，所以换版本、撤销封禁、移除市场之后下一次启动自然恢复。
 *
 * 读的是每个市场刷新时另存的 `<key>.bans.json`（几 KB），启动时不读整份索引。哪些市场算数由 `markets.json` 决定：第三方市场只要
 * 还在名单里就算数，移除之后它的封禁文件即使没删干净也不再读；官方市场不论是否停用都读（停用只是不浏览、不安装、不刷新，
 * 它最后一份缓存的封禁照样是安全上的权威）。
 *
 * 作用范围：官方市场的封禁对所有同 id 的插件生效，不论从哪里装的；第三方市场的封禁只对来源是它的插件生效（来源记录里的索引地址
 * 等于它的地址），免得一个第三方市场封掉别人的插件。
 */

import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {errno} from "@notnotype/nb-file-lock";
import type {MarketBan} from "@notnotype/nb-plugin-format/marketplace";
import {versionInBanRange} from "@notnotype/nb-plugin-format/package";

import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import {readBans} from "./cache";
import {EMPTY_SOURCES, MARKETS_FILE, parseSources} from "./store";
import type {MarketSources} from "./store";

/** 一个市场此刻的封禁列表。 */
export interface MarketBans {
    /** 市场的本地名字，给人看（通知、插件页）。 */
    readonly key: string;
    readonly url: string;
    readonly official: boolean;
    readonly blocked: ReadonlyArray<MarketBan>;
}

/** 命中的一条封禁：哪个市场、为什么。 */
export interface BanHit {
    readonly market: string;
    readonly official: boolean;
    readonly reason: string;
    /** 封禁项的记账时刻；索引没写时为空串。 */
    readonly at: string;
}

/** 来源是市场时它的索引地址，其余来源（本地、GitHub、git）没有。 */
export function marketUrlOf(origin: Origin): string | null {
    return origin.kind === "market" ? origin.market : null;
}

/**
 * 命中 `id@version` 的全部封禁（几个市场都封时都列出）。`marketUrl` 是这个插件来源的市场地址，不是从市场来的为 null：这时只有
 * 官方市场的封禁作数。
 */
export function banFor(id: string, version: string, marketUrl: string | null, bans: ReadonlyArray<MarketBans>): ReadonlyArray<BanHit> {
    const hits: BanHit[] = [];
    for (const market of bans) {
        if (!market.official && market.url !== marketUrl) continue;
        for (const ban of market.blocked) {
            if (ban.id === id && versionInBanRange(version, ban.versions)) hits.push({market: market.key, official: market.official, reason: ban.reason, at: ban.at});
        }
    }
    return hits;
}

/** 选版本时用的排除判断（`pickVersion` 的 `exclude`）：这个插件的这个版本被封禁就排除。 */
export function bannedVersion(id: string, marketUrl: string | null, bans: ReadonlyArray<MarketBans>): (candidate: {readonly version: string}) => boolean {
    return (candidate) => banFor(id, candidate.version, marketUrl, bans).length > 0;
}

/** 读市场源文件；不存在是缺省，读不懂时只留官方市场（第三方市场名单不可信，宁可少封也不读来路不明的缓存）。 */
async function readSources(root: string, profile: PlatformProfile, report: ((event: string, error: unknown) => void) | undefined): Promise<MarketSources> {
    let text: string | null = null;
    try {
        text = await readFile(join(root, MARKETS_FILE), "utf8");
    } catch (error) {
        if (errno(error) === null) throw error;
        if (errno(error) !== "ENOENT") {
            report?.("markets.sources-unreadable", new Error(`读不了市场源文件（${errno(error) ?? ""}），封禁只按官方市场判断`));
            return EMPTY_SOURCES;
        }
    }
    const parsed = parseSources(profile, text);
    if (parsed.ok) return parsed.sources;
    report?.("markets.sources-unreadable", new Error(`${parsed.detail}，封禁只按官方市场判断`));
    return EMPTY_SOURCES;
}

/**
 * 读现在算数的全部封禁列表：官方市场在前，之后是第三方市场（添加的先后）。文件读不懂的市场当作没有封禁并经 `report` 记诊断。
 * 启动、列表与拒装都经这一个函数，所以看到的是同一份。
 */
export async function readMarketBans(root: string, profile: PlatformProfile, report?: (event: string, error: unknown) => void): Promise<ReadonlyArray<MarketBans>> {
    const sources = await readSources(root, profile, report);
    const result: MarketBans[] = [];
    const official = await readBans(root, profile.officialMarket.key, report);
    // 官方市场的地址可以被环境变量换掉：封禁文件自己写着取得它的地址，官方封禁不看来源，地址只用来展示。
    if (official !== null) result.push({key: profile.officialMarket.key, url: official.url, official: true, blocked: official.blocked});
    for (const source of sources.markets) {
        const bans = await readBans(root, source.key, report);
        if (bans === null) continue;
        if (bans.url !== source.url) {
            report?.("markets.bans-invalid", new Error(`市场 ${source.key} 的封禁文件取自 ${bans.url}，与市场源里的地址不同，当作没有封禁`));
            continue;
        }
        result.push({key: source.key, url: source.url, official: false, blocked: bans.blocked});
    }
    return result;
}
