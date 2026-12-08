/**
 * 取一份市场索引并读懂它（docs/specs/runtime/plugin-marketplace.md 输出 5 与 1）：添加市场与刷新市场共用。
 *
 * 一次取索引 = 一次 `download`（经镜像表与网络出口，30 秒截止，正文至多 8 MiB），带上次的 ETag 时 304 表示没变。失败分两类：
 * 取不到（`market-unreachable`）、读不懂（`index-invalid`，含超过上限与不认识的格式版本）。
 */

import {MARKET_INDEX_MAX_BYTES, readMarketplace} from "../../shared/marketplace-format";
import type {MarketIndex} from "../../shared/marketplace-format";
import type {Mirror} from "../../shared/mirrors";
import type {Trust} from "../../shared/address";
import type {PlatformProfile} from "../../shared/profile";
import {download, DOWNLOAD_LIMITS} from "../sources/download";
import type {SourceFetch} from "../sources/download";

export type IndexFailureCode = "market-unreachable" | "index-invalid";

export type FetchedIndex =
    | {readonly ok: true; readonly kind: "updated"; readonly index: MarketIndex; readonly problems: ReadonlyArray<string>; readonly etag: string | null}
    | {readonly ok: true; readonly kind: "not-modified"}
    | {readonly ok: false; readonly code: IndexFailureCode; readonly detail: string};

export interface FetchIndexOptions {
    readonly profile: PlatformProfile;
    readonly fetch: SourceFetch;
    readonly mirrors: ReadonlyArray<Mirror>;
    readonly trust: Trust;
    readonly relaxRemote?: boolean;
    /** 上次的 ETag：给了就发 `If-None-Match`。 */
    readonly etag?: string | null;
    readonly signal?: AbortSignal;
}

export async function fetchIndex(url: string, options: FetchIndexOptions): Promise<FetchedIndex> {
    const downloaded = await download(url, {
        fetch: options.fetch,
        mirrors: options.mirrors,
        limit: MARKET_INDEX_MAX_BYTES,
        trust: options.trust,
        timeoutMs: DOWNLOAD_LIMITS.queryTimeoutMs,
        ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(options.etag === null || options.etag === undefined ? {} : {headers: {"If-None-Match": options.etag}}),
    });
    if (!downloaded.ok) {
        if (downloaded.cause === "too-large") return {ok: false, code: "index-invalid", detail: `索引超过 ${String(MARKET_INDEX_MAX_BYTES / 1024 / 1024)} MiB 的上限`};
        return {ok: false, code: "market-unreachable", detail: downloaded.detail};
    }
    if (downloaded.status === 304) return {ok: true, kind: "not-modified"};
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder().decode(downloaded.bytes));
    } catch {
        return {ok: false, code: "index-invalid", detail: "索引不是合法的 JSON"};
    }
    // 相对的下载地址按应答所在的地址解析（跟过重定向之后的那一跳）。
    const read = readMarketplace(options.profile, parsed, {baseUrl: downloaded.url, ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote})});
    if (!read.ok) return {ok: false, code: "index-invalid", detail: read.detail};
    return {ok: true, kind: "updated", index: read.index, problems: read.problems, etag: downloaded.etag};
}
