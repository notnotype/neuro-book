/**
 * 按来源写法取得插件（docs/specs/runtime/plugin-sources.md 输出 3 到 10 的取得部分）：把已解析的非本地来源（`SourceSpec`）
 * 变成“来源记录、是否固定与一个把包放进目录的 `fill`”。服务端的暂存（`stage`）与命令行（临时目录）共用，各自决定 `fill`
 * 把内容放在哪、什么时候调用。
 *
 * 分两步是为了让来源记录先于下载确定：暂存区的 `adopt(origin, fill)` 要先知道来源；而选版本只读 Atom 与包说明，不下载包。
 * 之后 `fill` 才下载、核对 sha256、解包，并核对包里的清单与包说明一致。
 */

import {cp, mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename, dirname, join} from "node:path";

import {installedManifest} from "../version-dir";
import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import type {Mirror} from "../../shared/mirrors";
import {PackageInvalidError, unpackPackage} from "./archive";
import type {SourceFetch} from "./download";
import {failure, SourceFailureError} from "./failure";
import type {SourceFailure} from "./failure";
import {downloadGithubPackage, githubOrigin, resolveGithub} from "./github";
import type {GithubCache} from "./github";
import {resolveGit} from "./git";
import type {GitRoute} from "./git";
import {acquireMarket} from "./market";
import {bannedVersion} from "../markets/bans";
import type {Markets} from "../markets/markets";
import {noCompatibleDetail} from "./select";
import type {SourceSpec} from "../../shared/source-spec";

export type RemoteSpec = Exclude<SourceSpec, {readonly kind: "local"}>;

export interface AcquireOptions {
    readonly profile: PlatformProfile;
    readonly fetch: SourceFetch;
    readonly mirrors: ReadonlyArray<Mirror>;
    /** 取消：选版本与下载都按它中止。 */
    readonly signal?: AbortSignal;
    readonly cache?: GithubCache;
    /** git 的 https 地址按出口选路（服务端 `networkKey` 的 `routeFor()`，命令行 `egress.routeFor()`）；不给时直连。 */
    readonly route?: GitRoute;
    /** 测试用：来自应答的地址也按用户的规则（`download` 的 `relaxRemote`）。 */
    readonly relaxRemote?: boolean;
    readonly now?: () => number;
    /** 更新时已装插件的 id：取到的是别的插件时 `package-invalid`（仓库换了东西）。 */
    readonly expectId?: string;
    /** 市场来源要用（`<id>` 与 `<市场>:<id>` 的写法与市场来源的更新）；没给时市场来源报 `source-invalid`。 */
    readonly markets?: Markets;
}

export interface Acquisition {
    readonly ok: true;
    /** 取到的插件版本（选出的最新兼容版本）；一键更新拿它与已装版本比，判断有没有更新。 */
    readonly version: string;
    /** 装上后登记表里的来源记录，服务端自己得出。 */
    readonly origin: Origin;
    /** 用户指定了版本、标签、分支或提交：装上即固定（输出 12）。 */
    readonly pinned: boolean;
    /**
     * 下载并解包到 `directory`（空目录或不存在）。下载失败抛 `SourceFailureError`，包不合格抛 `PackageInvalidError`，取消抛
     * 取消的原因；失败时 `directory` 里不留半成品由调用方负责删（暂存区与命令行的临时目录都会整个删掉）。
     */
    readonly fill: (directory: string, signal: AbortSignal) => Promise<void>;
    /**
     * 放弃这次取得时释放它占的临时目录（git 来源在选版本时已经克隆了仓库）；`fill` 结束（成功或失败）会自己调用，调用方在
     * 没有调用 `fill` 就放弃（暂存被拒、命令行中途失败）时也要调用一次。幂等；GitHub 来源没有这一项。
     */
    readonly release?: () => Promise<void>;
    /**
     * 这次取得需要用户明确同意才能继续（命令行要 `--yes`）：只写了 id、官方市场没有、恰有一个第三方市场有这个插件时，装的是
     * 第三方市场的东西（plugin-marketplace 输出 6）。插件页的确认框本来就总会显示来源，不看它。
     */
    readonly confirm?: "third-party-market";
}

export type AcquireResult = Acquisition | SourceFailure;

/**
 * 更新时（已知插件 id）选版本要跳过被市场封禁的版本（plugin-marketplace 输出 11）；GitHub 与 git 来源不是从市场来的，只有官方市场
 * 的封禁作数。首次安装时还不知道 id，由插件管理的安装核对（`plugin-banned`）把关。
 */
async function banExclusion(options: AcquireOptions): Promise<{readonly exclude?: (candidate: {readonly version: string}) => boolean}> {
    if (options.expectId === undefined || options.markets === undefined) return {};
    return {exclude: bannedVersion(options.expectId, null, await options.markets.bans())};
}

/** 来源写法已经解析、不是本地的来源：选版本，交回来源记录与 `fill`。 */
export async function acquireRemote(spec: RemoteSpec, options: AcquireOptions): Promise<AcquireResult> {
    switch (spec.kind) {
        case "github": return acquireGithub(spec, options);
        case "git": return acquireGit(spec, options);
        case "market": return acquireMarket(spec, options);
    }
}

async function acquireGithub(spec: Extract<RemoteSpec, {readonly kind: "github"}>, options: AcquireOptions): Promise<AcquireResult> {
    const resolved = await resolveGithub({repo: spec.repo, sel: spec.sel, ...(spec.exactTag === true ? {exactTag: true} : {})}, {
        profile: options.profile,
        fetch: options.fetch,
        mirrors: options.mirrors,
        current: null,
        ...(await banExclusion(options)),
        ...(options.expectId === undefined ? {} : {expectId: options.expectId}),
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        ...(options.cache === undefined ? {} : {cache: options.cache}),
        ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        ...(options.now === undefined ? {} : {now: options.now}),
    });
    if (!resolved.ok) return resolved;
    const latest = resolved.selection.latest;
    if (latest === null) return failure("no-compatible-version", noCompatibleDetail(resolved.selection, options.profile) ?? "没有可安装的版本");
    const plan = latest.fetch;
    return {
        ok: true,
        version: latest.version,
        origin: githubOrigin(plan),
        pinned: spec.sel !== null,
        fill: async (directory, signal) => {
            const downloaded = await downloadGithubPackage(plan, {
                fetch: options.fetch,
                mirrors: options.mirrors,
                signal,
                ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
                ...(options.now === undefined ? {} : {now: options.now}),
            });
            if (!downloaded.ok) throw new SourceFailureError(downloaded);
            await unpackPackage(downloaded.bytes, directory, {signal});
            // 包说明与包对不上（id、版本）：包说明是选版本的依据，对不上说明发布有误或被调换。清单本身不合格留给预览报告。
            const manifest = await installedManifest(directory, options.profile.format);
            if (manifest.ok && (manifest.manifest.id !== plan.info.id || manifest.manifest.version !== plan.info.version)) {
                throw new PackageInvalidError(`包说明写的是 ${plan.info.id}@${plan.info.version}，包里的清单是 ${manifest.manifest.id}@${manifest.manifest.version}`);
            }
        },
    };
}

/**
 * git 来源：与 GitHub 不同，来源记录里的提交要克隆之后才知道，所以选版本时就克隆进系统临时目录的一个新子目录；`fill` 再把构建产物
 * （仓库根或 `dist/`，不含 `.git`）复制进暂存区或命令行给的目录，随后删掉临时目录。清单不兼容时报 `no-compatible-version`，
 * 没写 `#ref` 的说明里带“可以写 #<旧标签>”。
 */
async function acquireGit(spec: Extract<RemoteSpec, {readonly kind: "git"}>, options: AcquireOptions): Promise<AcquireResult> {
    const scratch = await mkdtemp(join(tmpdir(), "plugin-git-"));
    const release = (): Promise<void> => rm(scratch, {recursive: true, force: true});
    try {
        const resolved = await resolveGit({url: spec.url, ref: spec.ref}, {
            profile: options.profile,
            mirrors: options.mirrors,
            into: join(scratch, "clone"),
            current: null,
            ...(await banExclusion(options)),
            ...(options.expectId === undefined ? {} : {expectId: options.expectId}),
            ...(options.route === undefined ? {} : {route: options.route}),
            ...(options.signal === undefined ? {} : {signal: options.signal}),
        });
        if (!resolved.ok) {
            await release();
            return resolved;
        }
        if (resolved.selection.latest === null) {
            await release();
            return failure("no-compatible-version", resolved.incompatible ?? noCompatibleDetail(resolved.selection, options.profile) ?? "没有可安装的版本");
        }
        const from = resolved.directory;
        return {
            ok: true,
            version: resolved.manifest.version,
            origin: resolved.origin,
            pinned: resolved.pinned,
            release,
            fill: async (directory, signal) => {
                try {
                    signal.throwIfAborted();
                    // 仓库根作插件目录时带着 `.git`；安装按复制范围本来就排除它，这里不复制，暂存区里不留仓库历史。
                    await cp(from, directory, {recursive: true, verbatimSymlinks: true, filter: (path) => basename(path) !== ".git" || dirname(path) !== from});
                } finally {
                    await release();
                }
            },
        };
    } catch (error) {
        await release();
        throw error;
    }
}

/** 把 `fill` 抛出的来源失败与包不合格还原成失败结果；别的错误（取消、系统错误）不认，返回 null 由调用方处理。 */
export function failureOfThrown(error: unknown): SourceFailure | null {
    if (error instanceof SourceFailureError) return error.failure;
    if (error instanceof PackageInvalidError) return failure("package-invalid", error.message);
    return null;
}
