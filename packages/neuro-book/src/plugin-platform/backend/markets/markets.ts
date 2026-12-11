/**
 * 市场源的管理与刷新（docs/specs/runtime/plugin-marketplace.md 输出 2 到 5、18 到 21）：服务端与命令行用同一个 `createMarkets`，各自传入
 * 自己的网络出口、镜像表与环境，读写同一份 `<状态根>/plugin-sources/` 下的文件。
 *
 * 几处要先想清楚的并发与时序：
 * - 市场源文件的读改写都在 `replaceLocked` 里，key 在 `decide` 回调里按“锁里读到的当前内容”分配：服务端与命令行同时添加同名市场
 *   时，后到的那个在锁里看到对方的 key，取下一个后缀。`decide` 可能被重做，所以只依赖当前文件的内容。
 * - 添加先取索引、校验通过才进锁写文件，所以不会留下取不到的市场；取索引期间不持锁。写完文件之后才写缓存，缓存丢了只是
 *   “还没取过”，下一次刷新补上。
 * - 刷新单飞：同一个 key 进行中再请求，得到同一次的结果（含失败）。跨进程不去重，两个进程各取一次，写缓存时各自在缓存的锁里
 *   按当前内容决定写不写（`commit`）：较旧的签名不盖较新的；这期间被移除或换了公钥的市场不写。
 * - 缓存算不算某个市场的只由 `usableCache` 判断：地址要对，带签名的市场还要它的签名出自现在认的钥。
 * - 官方市场的地址与上线开关来自平台档案；`urlEnv` 指名的环境变量有值时换掉地址并视为已上线。这个地址是运行者亲手设的
 *   （与镜像表同等），所以按 `user` 的规则收（可以是本机的 http 地址）；档案里的默认地址按 `remote` 收。
 */

import {mkdir, readFile} from "node:fs/promises";
import {join} from "node:path";

import {errno, replaceLocked} from "@notnotype/nb-file-lock";
import {parsePublicKey, signatureTime} from "@notnotype/nb-plugin-format/signature";
import type {SignatureFile} from "@notnotype/nb-plugin-format/signature";

import {addressProblem} from "../../shared/address";
import type {Trust} from "../../shared/address";
import type {MarketIndex} from "../../shared/marketplace-format";
import type {Mirror} from "../../shared/mirrors";
import type {PlatformProfile} from "../../shared/profile";
import type {SourceFetch} from "../sources/download";
import {readMarketBans} from "./bans";
import type {MarketBans} from "./bans";
import {readCache, readGeneration, removeCache, updateCache} from "./cache";
import type {CacheWrite, MarketCache} from "./cache";
import {fetchIndex, fetchSignedIndex} from "./refresh";
import type {FetchedIndex, FetchedSignedIndex, IndexFailureCode} from "./refresh";
import {allocateKey, MARKETS_FILE, parseSources, serializeSources} from "./store";
import type {MarketSource, MarketSources} from "./store";
import {officialSigners, thirdPartySigners} from "./trust";
import type {MarketSigners} from "./trust";

export type MarketFailureCode =
    | IndexFailureCode
    /** 地址已经添加过。 */
    | "market-exists"
    /** 没有这个 key 的市场。 */
    | "market-missing"
    /** 官方市场不能删。 */
    | "market-official"
    /** 添加时给的不是 https 地址，也不是 `o/r`。 */
    | "source-invalid"
    /** 添加时给的公钥写法不对。 */
    | "public-key-invalid"
    /** 市场源文件读不懂或写不了：不覆盖它。 */
    | "markets-file-failed";

export interface MarketFailure {
    readonly ok: false;
    readonly code: MarketFailureCode;
    readonly detail: string;
}

/** 状态表（Spec“状态与转换”）：尚未开放、最新、旧副本、失败。 */
export type MarketState = "unavailable" | "fresh" | "stale" | "failed";

export interface MarketStatus {
    readonly key: string;
    readonly url: string;
    readonly official: boolean;
    /** 第三方市场总是启用（停用等于移除）。 */
    readonly enabled: boolean;
    readonly state: MarketState;
    /** 市场自己写的显示名（没写取 `name`）；没取到过索引时为 null。 */
    readonly displayName: string | null;
    readonly addedAt: string | null;
    /** 最近一次成功取得（或确认没变）的时刻，毫秒；没有成功过为 null。 */
    readonly fetchedAt: number | null;
    readonly pluginCount: number | null;
    /** 最近一次成功刷新里被跳过的项数。 */
    readonly problems: number;
    /** 最近一次刷新失败的原因（状态为旧副本或失败时）。 */
    readonly error: {readonly code: string; readonly detail: string} | null;
}

export type RefreshOutcome =
    | {readonly ok: true; readonly key: string; readonly kind: "updated" | "not-modified"; readonly pluginCount: number; readonly problems: ReadonlyArray<string>; readonly fetchedAt: number}
    /** 官方站还没上线：没有发请求。 */
    | {readonly ok: true; readonly key: string; readonly kind: "unavailable"}
    /** 官方市场被用户停用：不刷新。 */
    | {readonly ok: true; readonly key: string; readonly kind: "disabled"}
    | (MarketFailure & {readonly key: string});

export interface MarketsOptions {
    /** `<状态根>/plugin-sources`。 */
    readonly root: string;
    readonly profile: PlatformProfile;
    readonly fetch: SourceFetch;
    /** 镜像表每次用时现读（用户改了设置，下一次请求就生效）。 */
    readonly mirrors: () => ReadonlyArray<Mirror>;
    /** 读官方市场地址的环境变量；缺省空。 */
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly relaxRemote?: boolean;
    readonly now?: () => number;
    /** 服务端停止时中止进行中的刷新。 */
    readonly signal?: AbortSignal;
    /** 收尾时的次要错误与读不懂的缓存：调用方写诊断。 */
    readonly report?: (event: string, error: unknown) => void;
}

/** 安装与检查更新读到的缓存超过这个年纪就先刷新（plugin-marketplace 输出 6）。 */
export const MARKET_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** 一个市场加上它此刻的缓存，给“从市场安装”“检查更新”“封禁判断”读（不联网）。 */
export interface MarketEntry {
    readonly key: string;
    readonly url: string;
    readonly official: boolean;
    /** 官方市场可以停用；第三方市场总是启用。 */
    readonly enabled: boolean;
    /** 官方站是否已上线；第三方市场总是 true。 */
    readonly live: boolean;
    /** 取得它的地址与现在的市场地址一致的缓存；没取到过或地址换了为 null。 */
    readonly cache: MarketCache | null;
}

export interface Markets {
    /** 官方市场在前；每个市场带上它的缓存。读不了市场源文件时是失败，不当作没有市场。 */
    entries(): Promise<{readonly ok: true; readonly entries: ReadonlyArray<MarketEntry>} | MarketFailure>;
    /**
     * 缓存没有或比 `maxAgeMs` 老就刷新这个市场，交回刷新的结果；够新、官方站未开放或官方市场已停用时不联网，交回 null。
     * 失败照常交回，调用方决定是用旧缓存还是报错。
     */
    ensureFresh(key: string, maxAgeMs: number): Promise<RefreshOutcome | null>;
    /**
     * 现在算数的封禁列表（plugin-marketplace 输出 9）：官方市场不论是否停用都算，第三方市场只算还在市场源里的。读的是刷新时另存
     * 的封禁文件，不联网；读不懂的当没有并记诊断。
     */
    bans(): Promise<ReadonlyArray<MarketBans>>;
    /** 官方市场在前，之后是第三方市场（添加的先后）。 */
    list(): Promise<{readonly ok: true; readonly markets: ReadonlyArray<MarketStatus>} | MarketFailure>;
    /** 添加第三方市场：先取一次并校验，成功才写。调用方先给用户看警告。给了 `publicKey`（`ed25519:<base64>`）就按签名取。 */
    add(text: string, publicKey?: string): Promise<{readonly ok: true; readonly market: MarketStatus} | MarketFailure>;
    remove(key: string): Promise<{readonly ok: true} | MarketFailure>;
    setOfficialEnabled(enabled: boolean): Promise<{readonly ok: true} | MarketFailure>;
    /** 刷新一个市场；不给 key 时刷新全部启用且已开放的市场。 */
    refresh(key?: string): Promise<ReadonlyArray<RefreshOutcome>>;
}

/** GitHub 简写 `owner/仓库`：两段，各段不是纯点号（`..` 会在地址里被规范掉）。 */
const GITHUB_SHORTHAND = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u;

/** 添加市场的写法 → 索引地址：https 地址，或 `o/r`（展开成 raw 地址，镜像表照样生效）。 */
export function marketAddress(profile: PlatformProfile, text: string): {readonly ok: true; readonly url: string} | {readonly ok: false; readonly detail: string} {
    const trimmed = text.trim();
    if (GITHUB_SHORTHAND.test(trimmed) && !trimmed.split("/").some((part) => /^\.+$/u.test(part))) {
        return {ok: true, url: `https://raw.githubusercontent.com/${trimmed}/HEAD/${profile.marketFile}`};
    }
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        return {ok: false, detail: `不是 https 地址，也不是 owner/仓库 的写法：${trimmed}`};
    }
    const problem = addressProblem(url, "user");
    return problem === null ? {ok: true, url: url.href} : {ok: false, detail: problem};
}

interface Target {
    readonly key: string;
    readonly url: string;
    readonly official: boolean;
    readonly trust: Trust;
    /** 第三方市场添加时填的公钥。 */
    readonly publicKey?: string;
}

const targetOf = (source: MarketSource): Target & {readonly live: true} => ({key: source.key, url: source.url, official: false, trust: "user", live: true, ...(source.publicKey === undefined ? {} : {publicKey: source.publicKey})});

/** 取到的、要写进缓存的东西。 */
type Obtained = Extract<FetchedIndex | FetchedSignedIndex, {readonly ok: true}>;

const generatedAt = (file: SignatureFile): number => signatureTime(file.generatedAt) ?? 0;

/**
 * 取到的东西落到当前缓存上要写什么；null 是不写。`current` 是锁里读到的、算数的缓存，`recorded` 是锁里读到的最大代号。
 * 取索引期间别的进程可能已经写过，所以每一支都按当前内容判断。
 */
function writeFor(obtained: Obtained, url: string, current: MarketCache | null, recorded: number, at: number): CacheWrite | null {
    if (obtained.kind === "not-modified") return current === null ? null : {cache: {...current, fetchedAt: at, error: null}, bans: false, generation: null};
    const signed = "signed" in obtained ? obtained.signed : null;
    const generation = "generation" in obtained ? obtained.generation : null;
    if (generation !== null && generation < recorded) return null;
    if (signed !== null && current?.signed != null && generatedAt(current.signed) > generatedAt(signed)) return null;
    if (obtained.kind === "unchanged") {
        // 签名说索引没变，指的是取签名时缓存里的那份；缓存已经换了就放弃这一次。
        if (current === null || current.signed?.indexSha256 !== obtained.signed.indexSha256) return null;
        // 封禁文件按缓存里的索引重写：它可能被删过，或上一次写到一半。
        return {cache: {...current, signed, fetchedAt: at, error: null}, bans: true, generation};
    }
    const etag = "etag" in obtained ? obtained.etag : null;
    return {cache: {url, etag, fetchedAt: at, index: obtained.index, problems: obtained.problems, error: null, signed}, bans: true, generation};
}

export function createMarkets(options: MarketsOptions): Markets {
    const {profile, root} = options;
    const now = options.now ?? Date.now;
    const sourcesFile = join(root, MARKETS_FILE);
    const cacheOptions = {profile, ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}), ...(options.report === undefined ? {} : {report: options.report})};
    const report = options.report ?? (() => undefined);
    /**
     * 只记在这个进程里的刷新失败：没有缓存可记，或缓存写不进（`unrecordedAt` 是那一刻）。后一种情况旧缓存上看不出失败，
     * 状态要靠这里；之后有谁写成了更新的缓存就作废。
     */
    const lastFailure = new Map<string, {readonly code: string; readonly detail: string; readonly unrecordedAt?: number}>();
    const inflight = new Map<string, Promise<RefreshOutcome>>();

    const signersOf = (target: Target): MarketSigners | null => (target.official ? officialSigners(profile, options.env ?? {}, report) : thirdPartySigners(target.publicKey));

    function usableCache(target: Target, cache: MarketCache | null): MarketCache | null {
        if (cache === null || cache.url !== target.url) return null;
        const signers = signersOf(target);
        if (signers === null) return cache;
        const signed = cache.signed;
        return signed !== null && signers.keys.some((key) => key.keyId === signed.keyId) ? cache : null;
    }

    const official = (): Target & {readonly live: boolean} => {
        const spec = profile.officialMarket;
        const override = options.env?.[spec.urlEnv]?.trim();
        if (override !== undefined && override !== "") return {key: spec.key, url: override, official: true, trust: "user", live: true};
        return {key: spec.key, url: spec.url, official: true, trust: "remote", live: spec.live};
    };

    async function readSources(): Promise<{readonly ok: true; readonly sources: MarketSources} | MarketFailure> {
        let text: string | null = null;
        try {
            text = await readFile(sourcesFile, "utf8");
        } catch (error) {
            // 文件不存在是缺省；其它文件系统错误不能当缺省：照缺省去写会覆盖掉读不出来的那份。
            if (errno(error) === null) throw error;
            if (errno(error) !== "ENOENT") return {ok: false, code: "markets-file-failed", detail: `读取市场源文件失败：${errno(error) ?? ""}`};
        }
        const parsed = parseSources(profile, text);
        return parsed.ok ? parsed : {ok: false, code: "markets-file-failed", detail: parsed.detail};
    }

    /**
     * 持锁改市场源文件：`change` 是当前内容的纯函数（锁里可能重做），交回新内容、一个失败，或“不用改”。成功时交回写入后的内容
     * （不用改时为 null）。
     */
    async function mutate(change: (sources: MarketSources) => {readonly write: MarketSources} | {readonly fail: MarketFailure} | {readonly unchanged: true}): Promise<{readonly ok: true; readonly written: MarketSources | null} | MarketFailure> {
        try {
            await mkdir(root, {recursive: true});
        } catch (error) {
            return {ok: false, code: "markets-file-failed", detail: `无法创建 ${root}：${errno(error) ?? "未知错误"}`};
        }
        const replaced = await replaceLocked<MarketFailure | null, string>(sourcesFile, {
            lockPath: `${sourcesFile}.lock`,
            decide: (current) => {
                const parsed = parseSources(profile, current === null ? null : Buffer.from(current.bytes).toString("utf8"));
                if (!parsed.ok) return {done: {ok: false, code: "markets-file-failed", detail: parsed.detail}};
                const decision = change(parsed.sources);
                if ("write" in decision) return {write: serializeSources(profile, decision.write)};
                return {done: "fail" in decision ? decision.fail : null};
            },
            report: (event, error) => report(`markets.${event}`, error),
        });
        if (!replaced.ok) return {ok: false, code: "markets-file-failed", detail: replaced.detail};
        if ("done" in replaced) return replaced.done === null ? {ok: true, written: null} : replaced.done;
        const written = parseSources(profile, replaced.written);
        return {ok: true, written: written.ok ? written.sources : null};
    }

    function statusOf(target: Target & {readonly live?: boolean}, source: {readonly addedAt: string | null; readonly enabled: boolean}, cache: MarketCache | null): MarketStatus {
        const usable = usableCache(target, cache);
        const local = lastFailure.get(target.key);
        const unrecorded = usable !== null && local?.unrecordedAt !== undefined && usable.fetchedAt <= local.unrecordedAt;
        const error = usable?.error ?? local ?? null;
        const state: MarketState = target.live === false ? "unavailable" : usable === null ? "failed" : usable.error !== null || unrecorded ? "stale" : "fresh";
        return {
            key: target.key,
            url: target.url,
            official: target.official,
            enabled: source.enabled,
            state,
            displayName: usable === null ? null : (usable.index.displayName ?? (usable.index.name === "" ? null : usable.index.name)),
            addedAt: source.addedAt,
            fetchedAt: usable?.fetchedAt ?? null,
            pluginCount: usable?.index.plugins.length ?? null,
            problems: usable?.problems.length ?? 0,
            error: state === "fresh" || state === "unavailable" ? null : error === null ? null : {code: error.code, detail: error.detail},
        };
    }

    async function list(): Promise<{readonly ok: true; readonly markets: ReadonlyArray<MarketStatus>} | MarketFailure> {
        const read = await readSources();
        if (!read.ok) return read;
        const top = official();
        const markets: MarketStatus[] = [statusOf(top, {addedAt: null, enabled: read.sources.official.enabled}, await readCache(root, top.key, cacheOptions))];
        for (const source of read.sources.markets) {
            markets.push(statusOf(targetOf(source), {addedAt: source.addedAt, enabled: true}, await readCache(root, source.key, cacheOptions)));
        }
        return {ok: true, markets};
    }

    /** 取索引期间这个市场有没有被移除或换过地址、公钥。官方市场的地址在一个进程里不变。 */
    async function sameSource(target: Target): Promise<boolean> {
        if (target.official) return true;
        const read = await readSources();
        return read.ok && read.sources.markets.some((market) => market.key === target.key && market.url === target.url && market.publicKey === target.publicKey);
    }

    /** 沿用旧缓存，只把失败记在上面：命令行与服务端因此看到同一个“旧副本”状态。 */
    async function failed(target: Target, failure: {readonly code: string; readonly detail: string}, code: MarketFailureCode): Promise<RefreshOutcome> {
        const {key} = target;
        const error = {code: failure.code, detail: failure.detail};
        const at = now();
        lastFailure.set(key, error);
        const recorded = await updateCache(root, key, cacheOptions, async ({cache}) => {
            const current = usableCache(target, cache);
            return current !== null && await sameSource(target) ? {cache: {...current, error: {...error, at}}, bans: false, generation: null} : null;
        });
        if (!recorded.ok) {
            lastFailure.set(key, {...error, unrecordedAt: at});
            report("markets.failure-not-recorded", new Error(recorded.detail));
        }
        return {ok: false, key, code, detail: failure.detail};
    }

    async function commit(target: Target, obtained: Obtained): Promise<RefreshOutcome> {
        const {key} = target;
        const at = now();
        let written: MarketCache | null = null;
        const updated = await updateCache(root, key, cacheOptions, async ({cache, generation}) => {
            if (!await sameSource(target)) return null;
            const write = writeFor(obtained, target.url, usableCache(target, cache), generation(target.url), at);
            written = write?.cache ?? null;
            return write;
        });
        if (!updated.ok) {
            lastFailure.set(key, {code: "markets-file-failed", detail: updated.detail, unrecordedAt: at});
            return {ok: false, key, code: "markets-file-failed", detail: updated.detail};
        }
        // 没写成是别的进程先一步：交回它写下的那份。
        const cache = updated.written ? (written as MarketCache | null) : await sameSource(target) ? usableCache(target, await readCache(root, key, cacheOptions)) : null;
        if (cache === null) return {ok: false, key, code: "market-unreachable", detail: "刷新期间这个市场或它的缓存变了，再刷新一次"};
        lastFailure.delete(key);
        const kind = updated.written && obtained.kind === "updated" ? "updated" : "not-modified";
        return {ok: true, key, kind, pluginCount: cache.index.plugins.length, problems: cache.problems, fetchedAt: cache.fetchedAt};
    }

    async function fetchFor(target: Target, signers: MarketSigners | null, cache: MarketCache | null): Promise<FetchedIndex | FetchedSignedIndex> {
        const common = {
            profile,
            fetch: options.fetch,
            mirrors: options.mirrors(),
            trust: target.trust,
            ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
            ...(options.signal === undefined ? {} : {signal: options.signal}),
        };
        if (signers === null) return await fetchIndex(target.url, {...common, etag: cache?.etag ?? null});
        const minGeneration = signers.official ? await readGeneration(root, target.key, target.url, options.report) : 0;
        return await fetchSignedIndex(target.url, {...common, signers, cached: cache?.signed ?? null, minGeneration, now: now()});
    }

    async function refreshTarget(target: Target & {readonly live: boolean}, enabled: boolean): Promise<RefreshOutcome> {
        const {key} = target;
        if (!target.live) return {ok: true, key, kind: "unavailable"};
        if (!enabled) return {ok: true, key, kind: "disabled"};
        const cache = usableCache(target, await readCache(root, key, cacheOptions));
        const fetched = await fetchFor(target, signersOf(target), cache);
        if (!fetched.ok) return await failed(target, fetched, fetched.code);
        // 304 却没有缓存可沿用（我们没发 If-None-Match 它也回 304）：服务端不合规矩，按取不到处理。
        if (fetched.kind === "not-modified" && cache === null) return await failed(target, {code: "market-unreachable", detail: "市场应答 304，但本机没有它的缓存"}, "market-unreachable");
        return await commit(target, fetched);
    }

    function refreshOne(key: string): Promise<RefreshOutcome> {
        const running = inflight.get(key);
        if (running !== undefined) return running;
        const task = (async (): Promise<RefreshOutcome> => {
            if (key === profile.officialMarket.key) {
                const read = await readSources();
                if (!read.ok) return {...read, key};
                return await refreshTarget(official(), read.sources.official.enabled);
            }
            const read = await readSources();
            if (!read.ok) return {...read, key};
            const source = read.sources.markets.find((market) => market.key === key);
            if (source === undefined) return {ok: false, key, code: "market-missing", detail: `没有名为 ${key} 的市场`};
            return await refreshTarget(targetOf(source), true);
        })().finally(() => inflight.delete(key));
        inflight.set(key, task);
        return task;
    }

    async function entries(): Promise<{readonly ok: true; readonly entries: ReadonlyArray<MarketEntry>} | MarketFailure> {
        const read = await readSources();
        if (!read.ok) return read;
        const top = official();
        const result: MarketEntry[] = [{key: top.key, url: top.url, official: true, enabled: read.sources.official.enabled, live: top.live, cache: usableCache(top, await readCache(root, top.key, cacheOptions))}];
        for (const source of read.sources.markets) {
            result.push({key: source.key, url: source.url, official: false, enabled: true, live: true, cache: usableCache(targetOf(source), await readCache(root, source.key, cacheOptions))});
        }
        return {ok: true, entries: result};
    }

    return {
        list,
        entries,
        bans: () => readMarketBans(root, profile, options.report),

        async ensureFresh(key, maxAgeMs) {
            const read = await entries();
            if (!read.ok) return {...read, key};
            const entry = read.entries.find((candidate) => candidate.key === key);
            if (entry === undefined) return {ok: false, key, code: "market-missing", detail: `没有名为 ${key} 的市场`};
            if (!entry.live || !entry.enabled) return null;
            if (entry.cache !== null && now() - entry.cache.fetchedAt < maxAgeMs) return null;
            return await refreshOne(key);
        },

        async add(text, publicKey) {
            const address = marketAddress(profile, text);
            if (!address.ok) return {ok: false, code: "source-invalid", detail: address.detail};
            const {url} = address;
            // 只有没给公钥才是不验签：空串（例如命令行里没设的变量）与写错的都拒绝。
            const key = publicKey?.trim();
            if (key !== undefined && parsePublicKey(key) === null) return {ok: false, code: "public-key-invalid", detail: "公钥要写成 ed25519:<base64>"};
            const top = official();
            const existing = await readSources();
            if (!existing.ok) return existing;
            if (existing.sources.markets.some((market) => market.url === url) || (top.live && top.url === url)) return {ok: false, code: "market-exists", detail: `这个地址已经添加过：${url}`};
            const target = {url, official: false, trust: "user", ...(key === undefined ? {} : {publicKey: key})} as const;
            const fetched = await fetchFor({...target, key: ""}, thirdPartySigners(key), null);
            if (!fetched.ok) return fetched;
            if (fetched.kind !== "updated") return {ok: false, code: "market-unreachable", detail: "市场应答了 304，但没有可读的内容"};
            const addedAt = new Date(now()).toISOString();
            const changed = await mutate((sources) => {
                // 锁里重查：取索引期间别的进程可能已经加了同一个地址。
                if (sources.markets.some((market) => market.url === url)) return {fail: {ok: false, code: "market-exists", detail: `这个地址已经添加过：${url}`}};
                const taken = new Set(sources.markets.map((market) => market.key));
                const allocated = allocateKey(profile, fetched.index.name, taken);
                return {write: {...sources, markets: [...sources.markets, {key: allocated, url, addedAt, ...(key === undefined ? {} : {publicKey: key})}]}};
            });
            if (!changed.ok) return changed;
            const source = changed.written?.markets.find((market) => market.url === url);
            if (source === undefined) return {ok: false, code: "markets-file-failed", detail: "写入后没有读到刚添加的市场"};
            // 新加的市场直接替换缓存：同名的残留缓存不是它的，不拿来比时刻。
            const stored = await updateCache(root, source.key, cacheOptions, async () => await sameSource(targetOf(source)) ? writeFor(fetched, url, null, 0, now()) : null);
            if (!stored.ok) report("markets.cache-not-written", new Error(stored.detail));
            const cache = await readCache(root, source.key, cacheOptions);
            return {ok: true, market: statusOf(targetOf(source), {addedAt, enabled: true}, cache)};
        },

        async remove(key) {
            if (key === profile.officialMarket.key) return {ok: false, code: "market-official", detail: "官方市场不能删除，可以停用"};
            const changed = await mutate((sources) => {
                if (!sources.markets.some((market) => market.key === key)) return {fail: {ok: false, code: "market-missing", detail: `没有名为 ${key} 的市场`}};
                return {write: {...sources, markets: sources.markets.filter((market) => market.key !== key)}};
            });
            if (!changed.ok) return changed;
            // 先删记录再删缓存：中途失败时留下的是没人引用的缓存文件，不是指向空缓存的记录。
            await removeCache(root, key, options.report);
            lastFailure.delete(key);
            return {ok: true};
        },

        async setOfficialEnabled(enabled) {
            const changed = await mutate((sources) => (sources.official.enabled === enabled ? {unchanged: true} : {write: {...sources, official: {enabled}}}));
            return changed.ok ? {ok: true} : changed;
        },

        async refresh(key) {
            if (key !== undefined) return [await refreshOne(key)];
            const read = await readSources();
            if (!read.ok) return [{...read, key: ""}];
            const top = official();
            const keys = [...(top.live && read.sources.official.enabled ? [top.key] : []), ...read.sources.markets.map((market) => market.key)];
            return await Promise.all(keys.map((each) => refreshOne(each)));
        },
    };
}
