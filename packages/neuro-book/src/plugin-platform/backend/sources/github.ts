/**
 * GitHub 来源（docs/specs/runtime/plugin-sources.md 输出 7）：只读 Release，不调用 GitHub 的 REST API。
 *
 * 为什么不走 API：未登录时 API 每小时 60 次，带 ETag 的 304 也计数（w00038 t03 的实测）；`releases.atom` 与 Release 下载地址
 * 不计这个限额。所以候选分两步取：Atom 给最近 10 个 Release 的标签，再按固定文件名从 `releases/download/<标签>/` 取包说明，
 * 包说明里的版本与兼容范围才是选择的依据（选择不看标签的名字与先后）。
 *
 * 本模块只回答“有什么候选、该下载哪个”，交回候选与下载计划；暂存、解包与安装是调用方的事。地址、订阅的读法与包说明的
 * 读取在 `@notnotype/nb-plugin-format/github`。所有请求经 `download`，地址按 `remote` 信任分级：主机固定是 github.com，
 * 重定向去哪里由应答说了算，所以不能指向内网。
 */

import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";
import type {DownloadResult, Mirror, SourceFetch} from "@notnotype/nb-plugin-format/fetch";
import {atomUrl, downloadOptions, parseAtomReleases, readPackageInfo, releaseAssetUrl} from "@notnotype/nb-plugin-format/github";
import type {PackageInfoCache, SkippedRelease} from "@notnotype/nb-plugin-format/github";
import type {PackageInfo} from "@notnotype/nb-plugin-format/package";
import semver from "semver";

import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import {hostAccepts} from "../../shared/versions";
import {failure} from "./failure";
import type {SourceFailure} from "./failure";
import {pickVersion} from "./select";
import type {Candidate, Selection} from "./select";

const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+$/u;

/**
 * 检查状态里的缓存（docs/specs/runtime/plugin-sources.md“副作用与数据”）：这里只定读写的形状，存放是检查状态的事。包说明那
 * 一半的约定见 `PackageInfoCache`。同步读写：检查状态在内存里，落盘由它自己做。
 */
export interface GithubCache extends PackageInfoCache {
    /** 上次的 Atom 应答：`etag` 与当时读出的标签（按 Atom 的先后）。 */
    atom(repo: string): {readonly etag: string; readonly tags: ReadonlyArray<string>} | null | undefined;
    setAtom(repo: string, entry: {readonly etag: string; readonly tags: ReadonlyArray<string>}): void;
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

export type GithubResolution = {readonly ok: true; readonly selection: Selection<GithubPlan>; readonly skipped: ReadonlyArray<SkippedRelease>} | SourceFailure;

/** 来源记录：装的是这个计划时写进登记表的 `origin`。 */
export function githubOrigin(plan: GithubPlan): Origin {
    return {kind: "github", repo: plan.repo, tag: plan.tag, sha256: plan.info.sha256};
}

/** 从 Atom 读出标签，保持 Atom 的先后。写法认不出时返回 null。 */
export function parseAtomTags(text: string): string[] | null {
    return parseAtomReleases(text)?.map((release) => release.tag) ?? null;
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

function candidateOf(profile: PlatformProfile, repo: string, tag: string, info: PackageInfo): Candidate<GithubPlan> {
    return {
        version: info.version,
        engines: info.engines[profile.format.platform.engine]!,
        ...(info.hostFeatures === undefined ? {} : {hostFeatures: info.hostFeatures}),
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
    const host = options.profile;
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
        const usable = semver.prerelease(candidate.version) === null && hostAccepts(host, candidate) && !(options.exclude?.(candidate) ?? false);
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
