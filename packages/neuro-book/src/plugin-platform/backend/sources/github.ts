/**
 * GitHub 来源（docs/specs/runtime/plugin-sources.md 输出 7）：只读 Release，不调用 GitHub 的 REST API。
 *
 * 为什么不走 API：未登录时 API 每小时 60 次，带 ETag 的 304 也计数（w00038 t03 的实测）；`releases.atom` 与 Release 下载地址
 * 不计这个限额。所以候选分两步取：Atom 给最近 10 个 Release 的标签，再按固定文件名从 `releases/download/<标签>/` 取包说明，
 * 包说明里的版本与兼容范围才是选择的依据（选择不看标签的名字与先后）。
 *
 * 本模块只回答“有什么候选、该下载哪个”，交回候选与下载计划；暂存、解包与安装是调用方的事。所有请求经 `download`，地址
 * 按 `remote` 信任分级：主机固定是 github.com，重定向去哪里由应答说了算，所以不能指向内网。
 */

import {XMLParser} from "fast-xml-parser";
import semver from "semver";

import type {Origin} from "../../shared/origin";
import {parsePackageInfo} from "../../shared/package-format";
import type {PackageInfo} from "../../shared/package-format";
import type {PlatformProfile} from "../../shared/profile";
import {engineAccepts} from "../../shared/versions";
import type {Mirror} from "../../shared/mirrors";
import {download, DOWNLOAD_LIMITS} from "./download";
import type {DownloadResult, SourceFetch} from "./download";
import {failure} from "./failure";
import type {SourceFailure} from "./failure";
import {pickVersion} from "./select";
import type {Candidate, Selection} from "./select";

/** Atom 只有最近 10 个 Release，已知限制（Spec 的“已知限制”）。 */
export const ATOM_RELEASE_LIMIT = 10;

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+$/u;

/**
 * 检查状态里的缓存（docs/specs/runtime/plugin-sources.md“副作用与数据”）：这里只定读写的形状，存放是检查状态的事。缓存里的
 * 值按“不可信的旧数据”对待：包说明读出来再校验一遍，读不懂就当没有。同步读写：检查状态在内存里，落盘由它自己做。
 */
export interface GithubCache {
    /** 上次的 Atom 应答：`etag` 与当时读出的标签（按 Atom 的先后）。 */
    atom(repo: string): {readonly etag: string; readonly tags: ReadonlyArray<string>} | null | undefined;
    setAtom(repo: string, entry: {readonly etag: string; readonly tags: ReadonlyArray<string>}): void;
    /** `(仓库, 标签)` 的包说明：Release 发出后不应再改动，所以每天的检查只为新出现的标签发请求。 */
    info(repo: string, tag: string): unknown;
    setInfo(repo: string, tag: string, info: PackageInfo): void;
}

export interface GithubOptions {
    readonly profile: PlatformProfile;
    readonly fetch: SourceFetch;
    readonly mirrors: ReadonlyArray<Mirror>;
    readonly signal?: AbortSignal;
    readonly cache?: GithubCache;
    /** 已装的目标版本；没装时为 null。 */
    readonly current: string | null;
    /** 更新时已装插件的 id：Release 里的插件不是它时 `package-invalid`（仓库换了东西）。 */
    readonly expectId?: string;
    /** 版本的排除判断，见 `pickVersion`。 */
    readonly exclude?: (candidate: Candidate) => boolean;
    /** 测试用，见 `DownloadOptions`。 */
    readonly relaxRemote?: boolean;
    readonly now?: () => number;
}

/** 下载计划：包的地址与核对用的 sha256、字节数。 */
export interface GithubPlan {
    readonly repo: string;
    readonly tag: string;
    readonly info: PackageInfo;
    readonly url: string;
}

export interface SkippedRelease {
    readonly tag: string;
    /** `no-package-info` 没有包说明；`invalid-package-info` 包说明不合格；`too-large` 包超过上限；`version-mismatch` `@sel` 与包说明的版本对不上。 */
    readonly reason: "no-package-info" | "invalid-package-info" | "too-large" | "version-mismatch";
    readonly detail?: string;
}

export type GithubResolution = {readonly ok: true; readonly selection: Selection<GithubPlan>; readonly skipped: ReadonlyArray<SkippedRelease>} | SourceFailure;

export function atomUrl(repo: string): string {
    return `https://github.com/${repo}/releases.atom`;
}

/** Release 附件的地址；标签与文件名按一段路径编码，里面的 `/`、`+` 不会改变路径的层次。 */
export function releaseAssetUrl(repo: string, tag: string, file: string): string {
    return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`;
}

/** 来源记录：装的是这个计划时写进登记表的 `origin`。 */
export function githubOrigin(plan: GithubPlan): Origin {
    return {kind: "github", repo: plan.repo, tag: plan.tag, sha256: plan.info.sha256};
}

const parser = new XMLParser({ignoreAttributes: false, attributeNamePrefix: "@_", isArray: (name) => name === "entry" || name === "link"});

/** 从 Atom 读出标签：取每个条目指向 `/releases/tag/<标签>` 的链接，保持 Atom 的先后。写法认不出时返回 null。 */
export function parseAtomTags(text: string): string[] | null {
    let document: unknown;
    try {
        document = parser.parse(text);
    } catch {
        return null;
    }
    const feed = (document as {feed?: unknown} | null)?.feed;
    if (typeof feed !== "object" || feed === null) return null;
    const entries = (feed as {entry?: unknown}).entry;
    const tags: string[] = [];
    for (const entry of Array.isArray(entries) ? entries as unknown[] : []) {
        const links = typeof entry === "object" && entry !== null ? (entry as {link?: unknown}).link : undefined;
        for (const link of Array.isArray(links) ? links as unknown[] : []) {
            const href = typeof link === "object" && link !== null ? (link as Record<string, unknown>)["@_href"] : undefined;
            if (typeof href !== "string") continue;
            const match = /\/releases\/tag\/([^?#]+)/u.exec(href);
            if (match === null) continue;
            try {
                tags.push(decodeURIComponent(match[1]!));
            } catch {
                tags.push(match[1]!);
            }
            break;
        }
    }
    return tags.slice(0, ATOM_RELEASE_LIMIT);
}

function downloadOptions(options: GithubOptions, extra: {readonly headers?: Readonly<Record<string, string>>}): Parameters<typeof download>[1] {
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

/** 最近的 Release 标签，从新到旧。带上次的 ETag：没变（304）时用缓存里的标签。 */
export async function listReleaseTags(repo: string, options: GithubOptions): Promise<{readonly ok: true; readonly tags: ReadonlyArray<string>} | SourceFailure> {
    const cached = options.cache?.atom(repo) ?? null;
    const result = await download(atomUrl(repo), downloadOptions(options, cached === null ? {} : {headers: {"If-None-Match": cached.etag}}));
    if (!result.ok) {
        return result.code === "source-not-found" ? failure("source-not-found", `找不到 GitHub 仓库 ${repo}（不存在，或不是公开仓库）`, {status: 404}) : result;
    }
    if (result.status === 304) {
        if (cached !== null) return {ok: true, tags: cached.tags};
        return failure("source-unreachable", "GitHub 在没有条件请求时应答了 304", {cause: "parse", status: 304});
    }
    const tags = parseAtomTags(new TextDecoder().decode(result.bytes));
    if (tags === null) return failure("source-unreachable", `读不懂 ${repo} 的 releases.atom：不是 Atom 订阅`, {cause: "parse"});
    if (result.etag !== null) options.cache?.setAtom(repo, {etag: result.etag, tags});
    return {ok: true, tags};
}

type InfoResult = {readonly ok: true; readonly info: PackageInfo} | {readonly ok: false; readonly skip: SkippedRelease} | SourceFailure;

/** 一个标签的包说明：先看缓存；404、读不懂、包太大是“这个 Release 不能用”（跳过），别的失败（网络、限流）整体失败。 */
async function readPackageInfo(repo: string, tag: string, options: GithubOptions): Promise<InfoResult> {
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

function candidateOf(profile: PlatformProfile, repo: string, tag: string, info: PackageInfo): Candidate<GithubPlan> {
    return {
        version: info.version,
        engines: info.engines[profile.format.platform.engine]!,
        ...(info.pluginVersions === undefined ? {} : {pluginVersions: info.pluginVersions}),
        fetch: {repo, tag, info, url: releaseAssetUrl(repo, tag, info.file)},
    };
}

function noPackageInfo(profile: PlatformProfile, repo: string, skipped: ReadonlyArray<SkippedRelease>): SourceFailure {
    const invalid = skipped.filter((item) => item.reason !== "no-package-info");
    const why = invalid.length === 0 ? "" : `；有 ${String(invalid.length)} 个 Release 的 ${profile.packageInfoFile} 不能用（${invalid[0]!.tag}：${invalid[0]!.detail ?? invalid[0]!.reason}）`;
    return failure("source-not-found", `这个仓库的 Release 里没有 ${profile.packageInfoFile}${why}。仓库在 ${repo}；也可以改用 git+https://github.com/${repo}`);
}

/**
 * 求 GitHub 仓库的候选与最新兼容版本。
 * - 不写 `sel`：读 Atom，从新到旧取每个 Release 的包说明，找到第一个兼容的稳定版就停（只看最近 10 个）；
 * - 写了 `sel`：不读 Atom，依次试标签 `sel` 与 `v<sel>`，包说明的版本必须等于 `sel` 或去掉 `v` 的 `sel`；用户指定的版本不去预发布；
 * - `exactTag`（粘贴的 Release 页面地址，`sel` 是页面上的标签）：只取这个标签，不试 `v<sel>`，也不比对包说明的版本（标签叫什么
 *   与里面的版本无关，页面地址指的就是这个 Release）；同样不去预发布。
 * 结果的 `selection.latest` 为 null 表示一个兼容的都没有，安装时按 `noCompatibleDetail` 报 `no-compatible-version`。
 */
export async function resolveGithub(source: {readonly repo: string; readonly sel: string | null; readonly exactTag?: boolean}, options: GithubOptions): Promise<GithubResolution> {
    const {repo, sel, exactTag = false} = source;
    if (!REPO.test(repo)) return failure("source-invalid", `仓库写得不对：${repo}`);
    const host = {productVersion: options.profile.productVersion, pluginApiSince: options.profile.pluginApiSince};
    const skipped: SkippedRelease[] = [];
    const collected: Candidate<GithubPlan>[] = [];

    const accept = (tag: string, info: PackageInfo): SourceFailure | null => {
        if (options.expectId !== undefined && info.id !== options.expectId) {
            return failure("package-invalid", `这个仓库的 Release ${tag} 里是插件 ${info.id}，不是已装的 ${options.expectId}`);
        }
        collected.push(candidateOf(options.profile, repo, tag, info));
        return null;
    };

    if (sel !== null) {
        const wanted = new Set([sel, sel.replace(/^v/u, "")]);
        const tried = exactTag ? [sel] : [...new Set([sel, `v${sel}`])];
        for (const tag of tried) {
            const read = await readPackageInfo(repo, tag, options);
            if ("skip" in read) {
                skipped.push(read.skip);
                continue;
            }
            if (!read.ok) return read;
            if (!exactTag && !wanted.has(read.info.version)) {
                skipped.push({tag, reason: "version-mismatch", detail: `包说明的版本是 ${read.info.version}`});
                continue;
            }
            const refused = accept(tag, read.info);
            if (refused !== null) return refused;
            break;
        }
        if (collected.length === 0) {
            return failure("source-not-found", `找不到 ${repo} 的 Release ${sel}（试过标签 ${[...new Set([sel, `v${sel}`])].join("、")}；Release 里要有 ${options.profile.packageInfoFile}）`);
        }
        return {ok: true, selection: pickVersion(collected, {host, current: options.current, explicit: true, ...(options.exclude === undefined ? {} : {exclude: options.exclude})}), skipped};
    }

    const listed = await listReleaseTags(repo, options);
    if (!listed.ok) return listed;
    if (listed.tags.length === 0) return failure("source-not-found", `${repo} 还没有发布 Release；也可以改用 git+https://github.com/${repo}`);
    for (const tag of listed.tags) {
        const read = await readPackageInfo(repo, tag, options);
        if ("skip" in read) {
            skipped.push(read.skip);
            continue;
        }
        if (!read.ok) return read;
        const refused = accept(tag, read.info);
        if (refused !== null) return refused;
        const candidate = collected[collected.length - 1]!;
        const usable = semver.prerelease(candidate.version) === null && engineAccepts(host, candidate.engines) && !(options.exclude?.(candidate) ?? false);
        if (usable) break;
    }
    if (collected.length === 0) return noPackageInfo(options.profile, repo, skipped);
    return {ok: true, selection: pickVersion(collected, {host, current: options.current, ...(options.exclude === undefined ? {} : {exclude: options.exclude})}), skipped};
}

/**
 * 进程内的 Atom 与包说明缓存。持久的检查状态（w00038 t03 切片 6）接上之前，服务端用它让同一次运行里重复的安装、预览不必
 * 反复读 Atom；进程退出就丢，丢了只是多请求一次。
 */
export function createMemoryGithubCache(): GithubCache {
    const atoms = new Map<string, {readonly etag: string; readonly tags: ReadonlyArray<string>}>();
    const infos = new Map<string, PackageInfo>();
    return {
        atom: (repo) => atoms.get(repo),
        setAtom: (repo, entry) => void atoms.set(repo, entry),
        info: (repo, tag) => infos.get(`${repo}\u0000${tag}`),
        setInfo: (repo, tag, info) => void infos.set(`${repo}\u0000${tag}`, info),
    };
}

/** 下载计划里的包：上限取包说明里写的字节数，sha256 按包说明核对；取回的字节交给解包。 */
export async function downloadGithubPackage(plan: GithubPlan, options: Pick<GithubOptions, "fetch" | "mirrors" | "signal" | "relaxRemote" | "now">): Promise<DownloadResult> {
    return await download(plan.url, {
        fetch: options.fetch,
        mirrors: options.mirrors,
        limit: plan.info.size,
        sha256: plan.info.sha256,
        trust: "remote",
        timeoutMs: DOWNLOAD_LIMITS.packageTimeoutMs,
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        ...(options.now === undefined ? {} : {now: options.now}),
    });
}
