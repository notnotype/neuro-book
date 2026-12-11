/**
 * 检查更新（docs/specs/runtime/plugin-sources.md 输出 15 到 18）：对登记表里来源是 GitHub、git 或市场、没有固定、不在卸载中的插件，
 * 求“最新兼容版本”与“比已装版本新的最新不兼容版本”，结果记在检查状态里；以及一键更新要用的“重新求一次最新版本”（`prepareUpdate`）。
 *
 * 检查状态 `<状态根>/plugin-sources/updates.json` 是缓存，不是接口：丢了、坏了都当没有，下一次检查重写。只有服务端写它（原子
 * 替换）；命令行用 `readOnly` 打开，读出来当缓存，自己这一次的检查结果只留在内存。GitHub 的 Atom 与包说明缓存（`GithubCache`）
 * 也存在这里，每天的检查只为新出现的标签发请求。
 *
 * 去重与并发：同一来源（同一个 GitHub 仓库、同一个 git 地址）只取一次；不同来源至多 4 个同时进行；某个主机 `rate-limited`
 * 之后，这一轮对它的请求立即停止，没取到的插件记同一个失败。单个来源失败只记进状态与诊断，不影响别的来源。
 *
 * 本模块不认识插件管理与界面：输入是 `UpdateTarget`（登记表里的目标版本、来源与是否固定），输出是 `UpdateEntry`。
 */

import {randomUUID} from "node:crypto";
import {mkdir, mkdtemp, readFile, rename, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";

import {errno} from "@notnotype/nb-file-lock";
import type {Mirror, SourceFetch} from "@notnotype/nb-plugin-format/fetch";
import {compareVersions} from "@notnotype/nb-plugin-format/package";
import type {PackageInfo} from "@notnotype/nb-plugin-format/package";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {originSourceChanged, readOrigin} from "../../shared/origin";
import type {Origin} from "../../shared/origin";
import type {PlatformProfile} from "../../shared/profile";
import {acquireRemote} from "./acquire";
import type {AcquireOptions, Acquisition, RemoteSpec} from "./acquire";
import {failure} from "./failure";
import type {SourceFailure} from "./failure";
import {bannedVersion} from "../markets/bans";
import type {MarketBans} from "../markets/bans";
import type {MarketEntry, Markets} from "../markets/markets";
import {listGitCandidates, resolveGit} from "./git";
import type {GitRoute} from "./git";
import {resolveGithub} from "./github";
import type {GithubCache} from "./github";
import {pickVersion} from "./select";
import type {Candidate} from "./select";

export const UPDATE_STATE_SCHEMA = "plugin-sources.updates/v1";

/** 不同来源同时进行的个数（输出 15）。 */
export const UPDATE_CONCURRENCY = 4;

/** 检查状态里记的失败：码是来源失败的码，说明给人看。 */
export interface UpdateFailure {
    readonly code: string;
    readonly detail: string;
}

/**
 * 一个插件的检查结果。`for` 是检查时的目标版本与来源：目标版本或来源变了（装了新版、换了来源），这条结果就作废（`entryIsCurrent`）。
 * `latest` 是最新兼容版本（可以等于或早于已装的：没有更新），`newestIncompatible` 是比已装版本新、当前宿主不兼容的最新一个。
 * 检查失败时 `latest` 与 `newestIncompatible` 保留上一次对同一版本与来源的结论，只换上 `error`：离线几天不该让“可更新”的标记消失。
 */
export interface UpdateEntry {
    readonly for: {readonly version: string; readonly origin: Origin};
    readonly checkedAt: number;
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly error: UpdateFailure | null;
}

/** 登记表里一个第三方插件对检查更新有用的几项。 */
export interface UpdateTarget {
    readonly id: string;
    /** 目标版本：`pendingVersion ?? version`。 */
    readonly version: string;
    readonly origin: Origin;
    readonly pinned: boolean;
    readonly state: "enabled" | "disabled" | "uninstalling";
}

/** git 标签克隆一次得到的结论；兼容判断每次按当前宿主重算，所以只记清单里的版本与兼容范围。 */
interface GitConclusion {
    readonly version: string;
    readonly engines: string;
    /** 有宿主特性之前写下的旧结论没有它：读到这样的结论当作没有缓存，重新克隆一次（见 `gitVerdict`）。 */
    readonly hostFeatures?: ReadonlyArray<string>;
    readonly pluginVersions?: Readonly<Record<string, string>>;
}

// ---------------------------------------------------------------- 检查状态

const EntryWire = Type.Object({
    for: Type.Object({version: Type.String({minLength: 1}), origin: Type.Unknown()}),
    checkedAt: Type.Number(),
    latest: Type.Union([Type.String(), Type.Null()]),
    newestIncompatible: Type.Union([Type.String(), Type.Null()]),
    error: Type.Union([Type.Object({code: Type.String(), detail: Type.String()}), Type.Null()]),
});
const AtomWire = Type.Object({etag: Type.String(), tags: Type.Array(Type.String())});
const GitWire = Type.Object({version: Type.String({minLength: 1}), engines: Type.String({minLength: 1}), hostFeatures: Type.Optional(Type.Array(Type.String())), pluginVersions: Type.Optional(Type.Record(Type.String(), Type.String()))});
/** 外壳只核对顶层形状；各项在读出时逐项校验，坏掉的一项只丢它自己。 */
const FileWire = Type.Object({
    schema: Type.Literal(UPDATE_STATE_SCHEMA),
    checkedAt: Type.Union([Type.Number(), Type.Null()]),
    plugins: Type.Record(Type.String(), Type.Unknown()),
    atoms: Type.Record(Type.String(), Type.Unknown()),
    infos: Type.Record(Type.String(), Type.Record(Type.String(), Type.Unknown())),
    git: Type.Record(Type.String(), Type.Unknown()),
});

export interface UpdateStore extends GithubCache {
    /** 上次检查结束的时刻（自动或手动）；没查过为 null。 */
    checkedAt(): number | null;
    setCheckedAt(at: number): void;
    entry(id: string): UpdateEntry | undefined;
    setEntry(id: string, entry: UpdateEntry): void;
    gitConclusion(url: string, tag: string, commit: string): GitConclusion | undefined;
    setGitConclusion(url: string, tag: string, commit: string, conclusion: GitConclusion): void;
    /** 删掉不再被跟踪的东西（已卸载的插件、没有插件用的仓库与地址），状态不无限增长。 */
    prune(keep: {readonly ids: ReadonlySet<string>; readonly repos: ReadonlySet<string>; readonly urls: ReadonlySet<string>}): void;
    /** 原子落盘；`readOnly` 时什么也不做。同时发起的几次排成一列；写失败交给 `onSaveError`，不抛出。 */
    save(): Promise<void>;
}

export interface UpdateStoreOptions {
    /** 命令行只读：读出来当缓存，本次命令里的改动留在内存，永不落盘。 */
    readonly readOnly?: boolean;
    readonly onSaveError?: (error: unknown) => void;
}

const gitKey = (url: string, tag: string, commit: string): string => JSON.stringify([url, tag, commit]);

/** 读检查状态：文件不存在、读不了、写坏了都得到空状态；里面个别坏项只丢它自己。 */
export async function openUpdateStore(file: string, options: UpdateStoreOptions = {}): Promise<UpdateStore> {
    let checkedAt: number | null = null;
    const plugins = new Map<string, UpdateEntry>();
    const atoms = new Map<string, {readonly etag: string; readonly tags: ReadonlyArray<string>}>();
    const infos = new Map<string, Map<string, unknown>>();
    const git = new Map<string, GitConclusion>();

    let text: string | null = null;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        // 不存在、是目录、没权限都按没有处理；不是文件系统错误的才是程序错误。
        if (errno(error) === null) throw error;
    }
    let parsed: unknown = null;
    try {
        parsed = text === null ? null : JSON.parse(text);
    } catch {
        parsed = null;
    }
    if (Value.Check(FileWire, parsed)) {
        checkedAt = parsed.checkedAt;
        for (const [id, wire] of Object.entries(parsed.plugins)) {
            if (Value.Check(EntryWire, wire)) plugins.set(id, {...wire, for: {version: wire.for.version, origin: readOrigin(wire.for.origin)}});
        }
        for (const [repo, wire] of Object.entries(parsed.atoms)) if (Value.Check(AtomWire, wire)) atoms.set(repo, wire);
        for (const [repo, byTag] of Object.entries(parsed.infos)) infos.set(repo, new Map(Object.entries(byTag)));
        for (const [key, wire] of Object.entries(parsed.git)) if (Value.Check(GitWire, wire)) git.set(key, wire);
    }

    let saving: Promise<void> = Promise.resolve();
    const write = async (): Promise<void> => {
        const body = {
            schema: UPDATE_STATE_SCHEMA,
            checkedAt,
            plugins: Object.fromEntries(plugins),
            atoms: Object.fromEntries(atoms),
            infos: Object.fromEntries([...infos].map(([repo, byTag]) => [repo, Object.fromEntries(byTag)])),
            git: Object.fromEntries(git),
        };
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await mkdir(dirname(file), {recursive: true});
            await writeFile(temporary, `${JSON.stringify(body, null, 2)}\n`, "utf8");
            await rename(temporary, file);
        } catch (error) {
            await rm(temporary, {force: true}).catch(() => undefined);
            throw error;
        }
    };

    return {
        checkedAt: () => checkedAt,
        setCheckedAt: (at) => void (checkedAt = at),
        entry: (id) => plugins.get(id),
        setEntry: (id, entry) => void plugins.set(id, entry),
        gitConclusion: (url, tag, commit) => git.get(gitKey(url, tag, commit)),
        setGitConclusion: (url, tag, commit, conclusion) => void git.set(gitKey(url, tag, commit), conclusion),
        atom: (repo) => atoms.get(repo),
        setAtom: (repo, entry) => void atoms.set(repo, entry),
        info: (repo, tag) => infos.get(repo)?.get(tag),
        setInfo: (repo, tag, info: PackageInfo) => {
            const byTag = infos.get(repo) ?? new Map<string, unknown>();
            byTag.set(tag, info);
            infos.set(repo, byTag);
        },
        prune: (keep) => {
            for (const id of [...plugins.keys()]) if (!keep.ids.has(id)) plugins.delete(id);
            for (const repo of [...atoms.keys()]) if (!keep.repos.has(repo)) atoms.delete(repo);
            for (const [repo, byTag] of [...infos]) {
                if (!keep.repos.has(repo)) {
                    infos.delete(repo);
                    continue;
                }
                // 包说明只留 Atom 里还在的标签：Release 发出后不再改，Atom 里已经没有的标签不会再被问到。
                const live = new Set(atoms.get(repo)?.tags ?? []);
                for (const tag of [...byTag.keys()]) if (!live.has(tag)) byTag.delete(tag);
            }
            for (const key of [...git.keys()]) {
                const [url] = JSON.parse(key) as [string];
                if (!keep.urls.has(url)) git.delete(key);
            }
        },
        save: () => {
            if (options.readOnly === true) return Promise.resolve();
            saving = saving.then(write).catch((error: unknown) => options.onSaveError?.(error));
            return saving;
        },
    };
}

// ---------------------------------------------------------------- 谁要查

/** 来源是 GitHub、git 或市场、没有固定、不在卸载中的才查（输出 15）。本地来源不查。 */
export function isCheckable(target: UpdateTarget): boolean {
    return (target.origin.kind === "github" || target.origin.kind === "git" || target.origin.kind === "market") && !target.pinned && target.state !== "uninstalling";
}

/**
 * 跟踪最新版本用的来源写法：GitHub 仓库的最新 Release，git 地址的最新 semver 标签，市场里这个 id 的最新版本。分支与提交来源取消
 * 固定之后也走这里，所以改为跟踪最新标签（输出 12）：取消固定只改登记表里的 `pinned`，不需要另存“跟踪什么”。市场来源要知道
 * 插件 id（来源记录里只有索引地址），没给 `id` 时没有可跟踪的东西。
 */
export function trackingSpec(origin: Origin, id?: string): RemoteSpec | null {
    switch (origin.kind) {
        case "github": return {kind: "github", repo: origin.repo, sel: null};
        case "git": return {kind: "git", url: origin.url, ref: null};
        case "market": return id === undefined ? null : {kind: "market", market: null, id, version: null, marketUrl: origin.market};
        default: return null;
    }
}

/** 一个来源所在的主机：限流按主机停止。scp 写法取主机名，本机 `file://` 记为 `file`。 */
export function hostOfOrigin(origin: Origin): string {
    if (origin.kind === "github") return "github.com";
    if (origin.kind !== "git") return "";
    const scp = /^[^@/\s]+@([^:/\s]+):/u.exec(origin.url);
    if (scp !== null) return scp[1]!.toLowerCase();
    try {
        const url = new URL(origin.url.replace(/^git\+/u, ""));
        return url.protocol === "file:" ? "file" : url.hostname.toLowerCase();
    } catch {
        return origin.url;
    }
}

/**
 * 这条检查结果现在还有没有效（输出 16）：目标版本变了或来源指向了别处（装了新版、换了来源）就作废，等下次检查。同一仓库的
 * 另一个标签算同一个来源：版本变了的话前一条本来就已经不符。
 */
export function entryIsCurrent(entry: UpdateEntry, target: UpdateTarget): boolean {
    return entry.for.version === target.version && !originSourceChanged(entry.for.origin, target.origin);
}

/** `list` 与命令行要的结果；目标不检查、没查过或已作废时为 null。 */
export interface UpdateInfo {
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly checkedAt: number;
    readonly error: UpdateFailure | null;
}

export function currentUpdate(store: UpdateStore, target: UpdateTarget): UpdateInfo | null {
    if (!isCheckable(target)) return null;
    const entry = store.entry(target.id);
    if (entry === undefined || !entryIsCurrent(entry, target)) return null;
    return {latest: entry.latest, newestIncompatible: entry.newestIncompatible, checkedAt: entry.checkedAt, error: entry.error};
}

/** 这个结果对已装版本算不算“可更新”：要有比已装版本新的兼容版本。 */
export function hasUpdate(info: UpdateInfo, installed: string): boolean {
    return info.latest !== null && compareVersions(info.latest, installed) > 0;
}

// ---------------------------------------------------------------- 检查

export interface CheckerOptions {
    readonly store: UpdateStore;
    readonly profile: PlatformProfile;
    readonly fetch: SourceFetch;
    readonly route?: GitRoute;
    /**
     * 市场来源的候选取自这里的缓存：不联网，刷新是调用方在检查之前做的（服务端的检查服务、命令行的 `plugin outdated`）。
     * 没给时市场来源的插件记 `market-missing`。
     */
    readonly markets?: Markets;
    /** 镜像表每次用时现读（用户改了设置，下一次检查就生效）。 */
    readonly mirrors: () => ReadonlyArray<Mirror>;
    readonly relaxRemote?: boolean;
    /** 注入的时钟（毫秒）。 */
    readonly now: () => number;
    readonly concurrency?: number;
    /** 某个来源检查失败（不含取消）：调用方写诊断。 */
    readonly onFailure?: (failure: SourceFailure, target: UpdateTarget) => void;
}

export interface CheckResult {
    readonly id: string;
    readonly entry: UpdateEntry;
}

export interface UpdateChecker {
    /**
     * 检查这些目标里要查的，结果写进检查状态（不落盘：落盘归调用方的 `store.save()`）。`targets` 要是登记表里的全部第三方插件：
     * 检查完会按它清理状态里不再被跟踪的东西。取消时已经取得的结果保留，没取到的不写，也不更新“上次检查”的时刻。
     */
    check(targets: ReadonlyArray<UpdateTarget>, signal?: AbortSignal): Promise<ReadonlyArray<CheckResult>>;
}

/**
 * `delisted`：插件已不在市场的索引里（plugin-marketplace 输出 8）。它不是失败：已装的照常可用，结论就是“没有可更新的”，
 * 只是检查结果里带一条说明，界面写“市场里已没有这个插件”。
 */
type Delisted = {readonly ok: false; readonly code: "delisted"; readonly detail: string};
type Verdict = {readonly ok: true; readonly latest: string | null; readonly newestIncompatible: string | null} | SourceFailure | Delisted;

export function createUpdateChecker(options: CheckerOptions): UpdateChecker {
    const {store, profile} = options;
    const host = profile;

    async function githubVerdict(repo: string, expectId: string | undefined, signal: AbortSignal | undefined, bans: ReadonlyArray<MarketBans>): Promise<Verdict> {
        const resolved = await resolveGithub({repo, sel: null}, {
            profile,
            // 被封禁的版本不当最新（plugin-marketplace 输出 11）；几个插件共用一个仓库、不知道是哪个 id 时不排除。
            ...(expectId === undefined ? {} : {exclude: bannedVersion(expectId, null, bans)}),
            fetch: options.fetch,
            mirrors: options.mirrors(),
            current: null,
            cache: store,
            now: options.now,
            ...(expectId === undefined ? {} : {expectId}),
            ...(signal === undefined ? {} : {signal}),
            ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
        });
        if (!resolved.ok) return resolved;
        return {ok: true, latest: resolved.selection.latest?.version ?? null, newestIncompatible: resolved.selection.newestIncompatible?.version ?? null};
    }

    async function gitVerdict(url: string, expectId: string | undefined, signal: AbortSignal | undefined, bans: ReadonlyArray<MarketBans>): Promise<Verdict> {
        const network = {mirrors: options.mirrors(), ...(options.route === undefined ? {} : {route: options.route}), ...(signal === undefined ? {} : {signal})};
        const listed = await listGitCandidates(url, network);
        if (!listed.ok) return listed;
        if (listed.latest === null) return failure("source-not-found", "这个仓库没有 semver 标签（形如 v1.2.0 的稳定版），无法检查更新");
        const tag = listed.latest;
        // 旧版本写下的结论不带 hostFeatures，判断不了宿主特性：当作没有缓存，克隆一次补上。新结论总带着它（清单读出时没写就是空数组）。
        let conclusion = store.gitConclusion(url, tag.name, tag.commit);
        if (conclusion?.hostFeatures === undefined) conclusion = undefined;
        if (conclusion === undefined) {
            // 新标签才克隆一次，读清单里的版本与兼容范围，用完删掉；结论按 `(地址, 标签, 提交)` 记下。
            const scratch = await mkdtemp(join(tmpdir(), "plugin-git-"));
            try {
                const resolved = await resolveGit({url, ref: tag.name}, {profile, ...network, into: join(scratch, "clone"), current: null, ...(expectId === undefined ? {} : {expectId})});
                if (!resolved.ok) return resolved;
                const manifest = resolved.manifest;
                conclusion = {version: manifest.version, engines: manifest.engine, hostFeatures: manifest.hostFeatures, ...(manifest.pluginVersions === undefined ? {} : {pluginVersions: manifest.pluginVersions})};
                store.setGitConclusion(url, tag.name, tag.commit, conclusion);
            } finally {
                await rm(scratch, {recursive: true, force: true});
            }
        }
        const selection = pickVersion([{version: conclusion.version, engines: conclusion.engines, ...(conclusion.hostFeatures === undefined ? {} : {hostFeatures: conclusion.hostFeatures}), ...(conclusion.pluginVersions === undefined ? {} : {pluginVersions: conclusion.pluginVersions}), fetch: null}], {host, current: null, ...(expectId === undefined ? {} : {exclude: bannedVersion(expectId, null, bans)})});
        return {ok: true, latest: selection.latest?.version ?? null, newestIncompatible: selection.newestIncompatible?.version ?? null};
    }

    /** 市场来源：用刚刷新的缓存求候选，按索引地址找市场（用户删了再加、key 变了也认得）。 */
    function marketVerdict(target: UpdateTarget, entries: ReadonlyArray<MarketEntry> | SourceFailure, bans: ReadonlyArray<MarketBans>): Verdict {
        if (!Array.isArray(entries)) return entries as SourceFailure;
        if (target.origin.kind !== "market") throw new Error("marketVerdict 只处理市场来源");
        const url = target.origin.market;
        const entry = (entries as ReadonlyArray<MarketEntry>).find((candidate) => candidate.url === url);
        if (entry === undefined) return failure("market-missing", `装它的市场已经移除（${url}），不再检查更新`);
        if (!entry.enabled) return failure("market-missing", "官方市场已停用，不检查更新");
        if (entry.cache === null) return failure("market-unreachable", "还没有取到这个市场的索引");
        const plugin = entry.cache.index.plugins.find((candidate) => candidate.id === target.id);
        if (plugin === undefined) return {ok: false, code: "delisted", detail: "市场里已没有这个插件"};
        const candidates = plugin.versions.map((item): Candidate<null> => ({version: item.version, engines: item.engines[profile.format.platform.engine]!, ...(item.hostFeatures === undefined ? {} : {hostFeatures: item.hostFeatures}), ...(item.pluginVersions === undefined ? {} : {pluginVersions: item.pluginVersions}), fetch: null}));
        const selection = pickVersion(candidates, {host, current: null, exclude: bannedVersion(target.id, url, bans)});
        return {ok: true, latest: selection.latest?.version ?? null, newestIncompatible: selection.newestIncompatible?.version ?? null};
    }

    async function check(targets: ReadonlyArray<UpdateTarget>, signal?: AbortSignal): Promise<ReadonlyArray<CheckResult>> {
        const wanted = targets.filter(isCheckable);
        // 封禁列表这一轮读一次：刷新是检查之前做的，读的是刷新后的文件。
        const bans = options.markets === undefined ? [] : await options.markets.bans();
        // 按来源去重：同一个仓库、同一个地址只取一次。
        const groups = new Map<string, UpdateTarget[]>();
        for (const target of wanted) {
            const key = target.origin.kind === "github" ? `github\u0000${target.origin.repo}` : target.origin.kind === "market" ? `market\u0000${target.id}` : `git\u0000${target.origin.kind === "git" ? target.origin.url : ""}`;
            groups.set(key, [...(groups.get(key) ?? []), target]);
        }
        const results: CheckResult[] = [];
        /** 限流了的主机与它的失败：这一轮不再请求它。 */
        const limited = new Map<string, SourceFailure>();
        /** 市场缓存这一轮只读一次；没接入市场管理时市场来源的插件都按“市场已移除”处理。 */
        let marketEntries: Promise<ReadonlyArray<MarketEntry> | SourceFailure> | null = null;
        const readMarkets = (): Promise<ReadonlyArray<MarketEntry> | SourceFailure> => {
            marketEntries ??= options.markets === undefined
                ? Promise.resolve([])
                : options.markets.entries().then((read) => (read.ok ? read.entries : failure("markets-file-failed", read.detail)));
            return marketEntries;
        };

        const record = (target: UpdateTarget, verdict: Verdict): void => {
            const previous = store.entry(target.id);
            const kept = previous !== undefined && entryIsCurrent(previous, target) ? previous : undefined;
            const base = {for: {version: target.version, origin: target.origin}, checkedAt: options.now()};
            const entry: UpdateEntry = verdict.ok || verdict.code === "delisted"
                ? {...base, latest: verdict.ok ? verdict.latest : null, newestIncompatible: verdict.ok && verdict.newestIncompatible !== null && compareVersions(verdict.newestIncompatible, target.version) > 0 ? verdict.newestIncompatible : null, error: verdict.ok ? null : {code: verdict.code, detail: verdict.detail}}
                : {...base, latest: kept?.latest ?? null, newestIncompatible: kept?.newestIncompatible ?? null, error: {code: verdict.code, detail: verdict.detail}};
            store.setEntry(target.id, entry);
            results.push({id: target.id, entry});
        };

        // 函数而不是变量：`await` 之后它的值会变，类型收窄看不出来。
        const cancelled = (): boolean => signal?.aborted === true;
        const run = async (members: UpdateTarget[]): Promise<void> => {
            if (cancelled()) return;
            const first = members[0]!;
            const hostName = hostOfOrigin(first.origin);
            const blocked = limited.get(hostName);
            let verdict: Verdict;
            if (blocked !== undefined) {
                verdict = blocked;
            } else {
                // 一个来源对应一个插件时核对 id；几个插件共用一个来源（少见）不核对，留给安装时的预览。
                const expectId = members.length === 1 ? first.id : undefined;
                try {
                    verdict = first.origin.kind === "market" ? marketVerdict(first, await readMarkets(), bans) : first.origin.kind === "github" ? await githubVerdict(first.origin.repo, expectId, signal, bans) : await gitVerdict(first.origin.kind === "git" ? first.origin.url : "", expectId, signal, bans);
                } catch (error) {
                    verdict = failure("source-unreachable", `检查更新时出错：${error instanceof Error ? error.message : String(error)}`);
                }
                // 取消不是失败：不记状态，也不报。
                if (cancelled()) return;
                if (!verdict.ok && verdict.code === "rate-limited") limited.set(hostName, verdict);
            }
            for (const member of members) {
                record(member, verdict);
                if (!verdict.ok && verdict.code !== "delisted" && blocked === undefined) options.onFailure?.(verdict, member);
            }
        };

        const queue = [...groups.values()];
        const workers = Array.from({length: Math.min(options.concurrency ?? UPDATE_CONCURRENCY, queue.length)}, async () => {
            for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next);
        });
        await Promise.all(workers);

        if (!cancelled()) {
            store.setCheckedAt(options.now());
            store.prune({
                ids: new Set(targets.map((target) => target.id)),
                repos: new Set(wanted.flatMap((target) => (target.origin.kind === "github" ? [target.origin.repo] : []))),
                urls: new Set(wanted.flatMap((target) => (target.origin.kind === "git" ? [target.origin.url] : []))),
            });
        }
        return results;
    }

    return {check};
}

// ---------------------------------------------------------------- 一键更新

export type PreparedUpdate =
    | {readonly ok: true; readonly upToDate: true}
    | {readonly ok: true; readonly upToDate: false; readonly acquisition: Acquisition}
    | SourceFailure;

/**
 * 一键更新的取得（输出 18）：重新求一次最新兼容版本（检查之后目标可能又移动了），比已装的新才交回取得结果；之后照安装走暂存与预览，
 * 预览的关系只会是升级。没有更新交回 `upToDate`。交回取得结果时 `release` 由调用方负责（见 `Acquisition`）。
 * 固定的插件与本地来源的插件没有可更新的东西，按 `source-invalid` 拒绝。
 */
export async function prepareUpdate(target: UpdateTarget, options: Omit<AcquireOptions, "expectId">): Promise<PreparedUpdate> {
    if (target.pinned) return failure("source-invalid", `${target.id} 已固定在 ${target.version}，先取消固定再更新`);
    const spec = trackingSpec(target.origin, target.id);
    if (spec === null) return failure("source-invalid", `${target.id} 的来源不是 GitHub、git 或市场，没有可更新的地方`);
    const acquired = await acquireRemote(spec, {...options, expectId: target.id});
    if (!acquired.ok) return acquired;
    if (compareVersions(acquired.version, target.version) <= 0) {
        await acquired.release?.();
        return {ok: true, upToDate: true};
    }
    return {ok: true, upToDate: false, acquisition: acquired};
}
