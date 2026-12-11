/**
 * 取一份市场索引并读懂它（docs/specs/runtime/plugin-marketplace.md 输出 5 与 1）：添加市场与刷新市场共用。
 *
 * 不带签名的市场：一次取索引 = 一次 `download`（经镜像表与网络出口，30 秒截止，正文至多 8 MiB），带上次的 ETag 时 304 表示没变。
 * 失败分两类：取不到（`market-unreachable`）、读不懂（`index-invalid`，含超过上限与不认识的格式版本）。
 *
 * 带签名的市场（输出 18）：先取签名文件、判它算不算数，哈希与缓存相同就到此为止；不同才下载索引，按原始字节比过 sha256 才解析。
 * 这条路不用 ETag：要不要下载由签名里的哈希决定。
 */

import {parseSignatureFile, SIGNATURE_FILE_MAX_BYTES, SIGNATURE_SUFFIX} from "@notnotype/nb-plugin-format/signature";
import type {SignatureFile} from "@notnotype/nb-plugin-format/signature";

import {MARKET_INDEX_MAX_BYTES, readMarketplace} from "../../shared/marketplace-format";
import type {MarketIndex} from "../../shared/marketplace-format";
import type {Mirror} from "../../shared/mirrors";
import type {Trust} from "../../shared/address";
import type {PlatformProfile} from "../../shared/profile";
import {download, DOWNLOAD_LIMITS} from "../sources/download";
import type {SourceFetch} from "../sources/download";
import type {SourceFailure} from "../sources/failure";
import {checkSignature} from "./trust";
import type {MarketSigners, SignatureFailureCode} from "./trust";

export type IndexFailureCode = "market-unreachable" | "index-invalid" | SignatureFailureCode;

interface IndexFailure {
    readonly ok: false;
    readonly code: IndexFailureCode;
    readonly detail: string;
}

export type FetchedIndex =
    | {readonly ok: true; readonly kind: "updated"; readonly index: MarketIndex; readonly problems: ReadonlyArray<string>; readonly etag: string | null}
    | {readonly ok: true; readonly kind: "not-modified"}
    | IndexFailure;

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

function get(url: string, options: FetchIndexOptions, limit: number, headers?: Record<string, string>) {
    return download(url, {
        fetch: options.fetch,
        mirrors: options.mirrors,
        limit,
        trust: options.trust,
        timeoutMs: DOWNLOAD_LIMITS.queryTimeoutMs,
        ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(headers === undefined ? {} : {headers}),
    });
}

const indexFailure = (failed: SourceFailure): IndexFailure =>
    failed.cause === "too-large"
        ? {ok: false, code: "index-invalid", detail: `索引超过 ${String(MARKET_INDEX_MAX_BYTES / 1024 / 1024)} MiB 的上限`}
        : {ok: false, code: "market-unreachable", detail: failed.detail};

/** 读索引的字节。相对的下载地址按 `baseUrl`（跟过重定向之后的那一跳）解析。 */
function parseIndex(bytes: Uint8Array, baseUrl: string, options: FetchIndexOptions): {readonly ok: true; readonly index: MarketIndex; readonly problems: ReadonlyArray<string>} | IndexFailure {
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return {ok: false, code: "index-invalid", detail: "索引不是合法的 JSON"};
    }
    const read = readMarketplace(options.profile, parsed, {baseUrl, ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote})});
    return read.ok ? {ok: true, index: read.index, problems: read.problems} : {ok: false, code: "index-invalid", detail: read.detail};
}

export async function fetchIndex(url: string, options: FetchIndexOptions): Promise<FetchedIndex> {
    const downloaded = await get(url, options, MARKET_INDEX_MAX_BYTES, options.etag === null || options.etag === undefined ? undefined : {"If-None-Match": options.etag});
    if (!downloaded.ok) return indexFailure(downloaded);
    if (downloaded.status === 304) return {ok: true, kind: "not-modified"};
    const read = parseIndex(downloaded.bytes, downloaded.url, options);
    return read.ok ? {ok: true, kind: "updated", index: read.index, problems: read.problems, etag: downloaded.etag} : read;
}

export interface FetchSignedIndexOptions extends FetchIndexOptions {
    readonly signers: MarketSigners;
    /** 缓存里那份索引的签名；没有可用缓存为 null。 */
    readonly cached: SignatureFile | null;
    /** 接受过的最大钥代号；第三方市场是 0。 */
    readonly minGeneration: number;
    readonly now: number;
}

export type FetchedSignedIndex =
    | {readonly ok: true; readonly kind: "updated"; readonly index: MarketIndex; readonly problems: ReadonlyArray<string>; readonly signed: SignatureFile; readonly generation: number}
    /** 签名里的哈希与缓存的相同：索引没下载。 */
    | {readonly ok: true; readonly kind: "unchanged"; readonly signed: SignatureFile; readonly generation: number}
    | IndexFailure;

/** 地址解析不了时原样交回：下载那一步按不带签名时同样的方式报“地址不对”。 */
function signatureAddress(url: string): string {
    if (!URL.canParse(url)) return url;
    const address = new URL(url);
    address.pathname = `${address.pathname}${SIGNATURE_SUFFIX}`;
    return address.href;
}

export async function fetchSignedIndex(url: string, options: FetchSignedIndexOptions): Promise<FetchedSignedIndex> {
    const signature = await get(signatureAddress(url), options, SIGNATURE_FILE_MAX_BYTES);
    if (!signature.ok) {
        // 不存在与超限是市场给错了东西；别的是这次没连上。
        if (signature.code === "source-not-found") return {ok: false, code: "index-signature-invalid", detail: "市场没有给出签名文件"};
        if (signature.cause === "too-large") return {ok: false, code: "index-signature-invalid", detail: "签名文件超过上限"};
        return {ok: false, code: "market-unreachable", detail: signature.detail};
    }
    const parsed = parseSignatureFile(options.profile.marketSignature, signature.bytes);
    if (!parsed.ok) return {ok: false, code: "index-signature-invalid", detail: parsed.detail};
    const signed = parsed.file;
    const checked = checkSignature(options.profile, options.signers, signed, {now: options.now, cachedGeneratedAt: options.cached?.generatedAt ?? null, minGeneration: options.minGeneration});
    if (!checked.ok) return checked;
    if (options.cached?.indexSha256 === signed.indexSha256) return {ok: true, kind: "unchanged", signed, generation: checked.generation};
    // 市场换索引时先写签名、再写索引，两次请求可能正好跨在中间：对不上时再取一次。
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        const downloaded = await get(url, options, MARKET_INDEX_MAX_BYTES);
        if (!downloaded.ok) return indexFailure(downloaded);
        if (downloaded.sha256 !== signed.indexSha256) continue;
        const read = parseIndex(downloaded.bytes, downloaded.url, options);
        return read.ok ? {ok: true, kind: "updated", index: read.index, problems: read.problems, signed, generation: checked.generation} : read;
    }
    return {ok: false, code: "index-signature-invalid", detail: "索引与签名对不上"};
}
