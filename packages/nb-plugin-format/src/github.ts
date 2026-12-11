/**
 * 公开子路径 `./github`：从 GitHub 的 Release 读东西的那一半——订阅与附件的地址、`releases.atom` 的读法、一个 Release 的
 * 包说明（docs/specs/runtime/plugin-sources.md 输出 7）。选哪个版本由调用方决定。只给后端。
 *
 * 为什么不走 REST API：未登录时 API 每小时 60 次，带 ETag 的 304 也计数（w00038 t03 的实测）；`releases.atom` 与 Release
 * 下载地址不计这个限额。
 */

import {XMLParser} from "fast-xml-parser";

import type {DistributionFormat} from "./distribution";
import {download, DOWNLOAD_LIMITS} from "./download";
import type {DownloadResult, SourceFetch} from "./download";
import type {DownloadFailure} from "./download-failure";
import type {Mirror} from "./mirrors";
import {parsePackageInfo} from "./package-format";
import type {PackageInfo} from "./package-format";

/** Atom 只有最近 10 个 Release，已知限制（Spec 的“已知限制”）。 */
export const ATOM_RELEASE_LIMIT = 10;

export function atomUrl(repo: string): string {
    return `https://github.com/${repo}/releases.atom`;
}

/** Release 附件的地址；标签与文件名按一段路径编码，里面的 `/`、`+` 不会改变路径的层次。 */
export function releaseAssetUrl(repo: string, tag: string, file: string): string {
    return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`;
}

export interface AtomRelease {
    readonly tag: string;
    /** GitHub 的仓库编号，取自条目 id 里的 `Repository/<数字>`；仓库改名、转让后不变。认不出时为 null。 */
    readonly repositoryId: number | null;
}

const parser = new XMLParser({ignoreAttributes: false, attributeNamePrefix: "@_", isArray: (name) => name === "entry" || name === "link"});

function repositoryIdOf(entry: unknown): number | null {
    const id = typeof entry === "object" && entry !== null ? (entry as {id?: unknown}).id : undefined;
    const match = typeof id === "string" ? /:Repository\/(\d+)\//u.exec(id) : null;
    const value = match === null ? Number.NaN : Number(match[1]);
    return Number.isSafeInteger(value) ? value : null;
}

/** 从 Atom 读出 Release：取每个条目指向 `/releases/tag/<标签>` 的链接，保持 Atom 的先后。写法认不出时返回 null。 */
export function parseAtomReleases(text: string): AtomRelease[] | null {
    let document: unknown;
    try {
        document = parser.parse(text);
    } catch {
        return null;
    }
    const feed = (document as {feed?: unknown} | null)?.feed;
    if (typeof feed !== "object" || feed === null) return null;
    const entries = (feed as {entry?: unknown}).entry;
    const releases: AtomRelease[] = [];
    for (const entry of Array.isArray(entries) ? entries as unknown[] : []) {
        const links = typeof entry === "object" && entry !== null ? (entry as {link?: unknown}).link : undefined;
        for (const link of Array.isArray(links) ? links as unknown[] : []) {
            const href = typeof link === "object" && link !== null ? (link as Record<string, unknown>)["@_href"] : undefined;
            if (typeof href !== "string") continue;
            const match = /\/releases\/tag\/([^?#]+)/u.exec(href);
            if (match === null) continue;
            let tag: string;
            try {
                tag = decodeURIComponent(match[1]!);
            } catch {
                tag = match[1]!;
            }
            releases.push({tag, repositoryId: repositoryIdOf(entry)});
            break;
        }
    }
    return releases.slice(0, ATOM_RELEASE_LIMIT);
}

/** `(仓库, 标签)` 的包说明缓存。读出来的值按“不可信的旧数据”对待：再校验一遍，读不懂就当没有。 */
export interface PackageInfoCache {
    /** Release 发出后不应再改动，所以每天的检查只为新出现的标签发请求。 */
    info(repo: string, tag: string): unknown;
    setInfo(repo: string, tag: string, info: PackageInfo): void;
}

export interface ReleaseReadOptions {
    readonly profile: DistributionFormat;
    readonly fetch: SourceFetch;
    readonly mirrors: ReadonlyArray<Mirror>;
    readonly signal?: AbortSignal;
    readonly cache?: PackageInfoCache;
    /** 测试用，见 `DownloadOptions`。 */
    readonly relaxRemote?: boolean;
    readonly now?: () => number;
}

export interface SkippedRelease {
    readonly tag: string;
    /** `no-package-info` 没有包说明；`invalid-package-info` 包说明不合格；`too-large` 包超过上限；`version-mismatch` `@sel` 与包说明的版本对不上。 */
    readonly reason: "no-package-info" | "invalid-package-info" | "too-large" | "version-mismatch";
    readonly detail?: string;
}

/** 查询类请求（订阅、包说明）的下载选项。地址按 `remote`：主机固定是 github.com，重定向去哪里由应答说了算，不能指向内网。 */
export function downloadOptions(options: Omit<ReleaseReadOptions, "profile" | "cache">, extra: {readonly headers?: Readonly<Record<string, string>>}): Parameters<typeof download>[1] {
    return {
        fetch: options.fetch,
        mirrors: options.mirrors,
        limit: DOWNLOAD_LIMITS.queryBytes,
        trust: "remote",
        timeoutMs: DOWNLOAD_LIMITS.queryTimeoutMs,
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        ...(options.now === undefined ? {} : {now: options.now}),
        ...extra,
    };
}

export type PackageInfoRead = {readonly ok: true; readonly info: PackageInfo} | {readonly ok: false; readonly skip: SkippedRelease} | DownloadFailure;

/** 一个标签的包说明：先看缓存；404、读不懂、包太大是“这个 Release 不能用”（跳过），别的失败（网络、限流）整体失败。 */
export async function readPackageInfo(repo: string, tag: string, options: ReleaseReadOptions): Promise<PackageInfoRead> {
    const cached = options.cache?.info(repo, tag);
    if (cached !== undefined && cached !== null) {
        const reread = parsePackageInfo(options.profile, cached);
        if (reread.ok) return reread;
    }
    const url = releaseAssetUrl(repo, tag, options.profile.packageInfoFile);
    const result: DownloadResult = await download(url, downloadOptions(options, {}));
    if (!result.ok) {
        if (result.code === "source-not-found") return {ok: false, skip: {tag, reason: "no-package-info"}};
        if (result.cause === "too-large") return {ok: false, skip: {tag, reason: "invalid-package-info", detail: "包说明超过 1 MiB"}};
        return result;
    }
    let json: unknown;
    try {
        json = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(result.bytes));
    } catch {
        return {ok: false, skip: {tag, reason: "invalid-package-info", detail: "不是合法的 JSON"}};
    }
    const parsed = parsePackageInfo(options.profile, json);
    if (!parsed.ok) return {ok: false, skip: {tag, reason: "invalid-package-info", detail: parsed.problems.join("；")}};
    if (parsed.info.size > DOWNLOAD_LIMITS.packageBytes) return {ok: false, skip: {tag, reason: "too-large", detail: `包有 ${String(parsed.info.size)} 字节`}};
    options.cache?.setInfo(repo, tag, parsed.info);
    return parsed;
}
