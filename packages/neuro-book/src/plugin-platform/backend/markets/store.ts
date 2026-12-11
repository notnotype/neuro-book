/**
 * 市场源文件 `<状态根>/plugin-sources/markets.json`（docs/specs/runtime/plugin-marketplace.md 的“副作用与数据”）：官方市场的启停与
 * 用户添加的第三方市场（key、地址、添加时刻、可选的公钥）。服务端与命令行都写它，写入经 `replaceLocked`（`markets.ts`）；这里只管形状、
 * 读取与 key 的取法。
 *
 * 文件读不懂时整体不可用，调用方不得覆盖它：市场列表是用户亲手加的，悄悄覆盖等于丢了它们。
 */

import {MARKET_NAME_PATTERN} from "@notnotype/nb-plugin-format/marketplace";
import {parsePublicKey} from "@notnotype/nb-plugin-format/signature";
import {Type} from "typebox";
import {Value} from "typebox/value";

import type {PlatformProfile} from "../../shared/profile";

export const MARKETS_FILE = "markets.json";

/** key 是缓存文件名的一段：只许小写字母、数字、连字符，至多 48 个字符（名字至多 40 个，再加 `-m` 或 `-99` 之类的后缀）。 */
export const MARKET_KEY_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/u;
const NAME_MAX = 40;

/** Windows 的保留设备名：用作文件名时即使带扩展名也打不开，key 要避开它们。 */
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/u;

export interface MarketSource {
    readonly key: string;
    readonly url: string;
    /** 添加的时刻，ISO 8601。 */
    readonly addedAt: string;
    /** 添加时填的公钥（`ed25519:<base64>`）：有它就按签名刷新；没有这个字段就不验。 */
    readonly publicKey?: string;
}

export interface MarketSources {
    readonly official: {readonly enabled: boolean};
    readonly markets: ReadonlyArray<MarketSource>;
}

export const EMPTY_SOURCES: MarketSources = Object.freeze({official: Object.freeze({enabled: true}), markets: Object.freeze([])});

const SourcesSchema = (profile: PlatformProfile) => Type.Object({
    schema: Type.Union([Type.Literal(profile.marketSourcesSchema), Type.Literal(profile.marketSourcesLegacySchema)]),
    official: Type.Object({enabled: Type.Boolean()}),
    markets: Type.Array(Type.Object({key: Type.String({pattern: MARKET_KEY_PATTERN.source}), url: Type.String({minLength: 1}), addedAt: Type.String(), publicKey: Type.Optional(Type.String())})),
});

export type SourcesRead = {readonly ok: true; readonly sources: MarketSources} | {readonly ok: false; readonly detail: string};

/** 读市场源文件的文字；文件不存在（`text` 为 null）是缺省：官方启用、没有第三方市场。key 重复也算读不懂：缓存文件会互相覆盖。 */
export function parseSources(profile: PlatformProfile, text: string | null): SourcesRead {
    if (text === null) return {ok: true, sources: EMPTY_SOURCES};
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {ok: false, detail: "市场源文件不是合法 JSON"};
    }
    const schema = SourcesSchema(profile);
    if (!Value.Check(schema, parsed)) {
        const first = [...Value.Errors(schema, parsed)][0];
        return {ok: false, detail: `市场源文件不符合 ${profile.marketSourcesSchema}：${first === undefined ? "" : `${first.instancePath} ${first.message}`}`};
    }
    const keys = new Set<string>([profile.officialMarket.key]);
    for (const market of parsed.markets) {
        if (keys.has(market.key)) return {ok: false, detail: `市场源文件里的 key 重复或占用了官方市场的名字：${market.key}`};
        keys.add(market.key);
        // 公钥读不懂时整份不用：当作没写会让这个市场悄悄变成不验签。
        if (market.publicKey !== undefined && parsePublicKey(market.publicKey) === null) return {ok: false, detail: `市场 ${market.key} 的公钥写法不对`};
    }
    return {ok: true, sources: {official: parsed.official, markets: parsed.markets.map(({key, url, addedAt, publicKey}) => ({key, url, addedAt, ...(publicKey === undefined ? {} : {publicKey})}))}};
}

export function serializeSources(profile: PlatformProfile, sources: MarketSources): string {
    return `${JSON.stringify({schema: profile.marketSourcesSchema, official: sources.official, markets: sources.markets}, null, 4)}\n`;
}

/** 把市场自报的名字清洗成 key 的基础部分：小写、非法字符换成连字符、去掉首尾连字符、至多 40 个字符；清洗后是空的用 `market`。 */
function baseKey(name: string): string {
    const cleaned = name.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, NAME_MAX).replace(/-+$/u, "");
    return MARKET_NAME_PATTERN.test(cleaned) ? cleaned : "market";
}

/**
 * 给一个新市场取 key：取索引的 `name`，是 Windows 保留名或官方市场的名字时加 `-m`，与已有的重名时加 `-2`、`-3`……
 * 必须在写入锁里、对当前文件的内容调用：服务端与命令行同时添加时，各自在锁里看到对方已写的 key，不会撞。
 */
export function allocateKey(profile: PlatformProfile, name: string, taken: ReadonlySet<string>): string {
    let base = baseKey(name);
    if (WINDOWS_RESERVED.test(base) || base === profile.officialMarket.key) base = `${base}-m`;
    if (!taken.has(base) && base !== profile.officialMarket.key) return base;
    for (let suffix = 2; ; suffix += 1) {
        const candidate = `${base}-${String(suffix)}`;
        if (!taken.has(candidate)) return candidate;
    }
}
