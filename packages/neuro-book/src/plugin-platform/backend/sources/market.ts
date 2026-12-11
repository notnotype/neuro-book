/**
 * 市场来源（docs/specs/runtime/plugin-marketplace.md 输出 6、7）：把 `<id>[@版本]`、`<市场>:<id>[@版本]` 变成取得结果。
 * 选哪个市场、选哪个版本都只读市场缓存；缓存没有或超过 24 小时才刷新（刷新失败而又没有旧缓存时才算失败）。
 *
 * 按 id 找时官方市场优先，并且只要官方市场（已开放、已启用）的缓存里有这个 id，就只看官方：不论它那里有没有兼容的版本，
 * 否则第三方市场可以用同一个 id 顶替官方插件（依赖混淆）。官方没有时看第三方：一个有就装它（调用方要用户确认），两个以上
 * 报 `source-ambiguous`。
 *
 * 版本项里的下载地址在读索引时已经按“来自应答的地址”核对过（只收 https、不指向私网），这里下载仍按 `remote` 的规则再收一次。
 */

import {PackageInvalidError, unpackPackage} from "@notnotype/nb-plugin-format/archive";
import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";
import {installedManifest, manifestMismatch} from "@notnotype/nb-plugin-format/manifest-file";
import type {MarketPlugin, MarketVersion} from "@notnotype/nb-plugin-format/marketplace";

import {banFor, bannedVersion} from "../markets/bans";
import type {MarketBans} from "../markets/bans";
import type {MarketEntry, MarketFailure, Markets, RefreshOutcome} from "../markets/markets";
import {MARKET_CACHE_MAX_AGE_MS} from "../markets/markets";
import type {Origin} from "../../shared/origin";
import type {AcquireOptions, AcquireResult} from "./acquire";
import {failure, SourceFailureError} from "./failure";
import type {SourceFailure} from "./failure";
import {noCompatibleDetail, pickVersion} from "./select";
import type {Candidate} from "./select";
import type {SourceSpec} from "../../shared/source-spec";

export type MarketSpec = Extract<SourceSpec, {readonly kind: "market"}>;

/** 市场失败（读不了市场源文件、刷新失败）成来源失败：码两边一致。 */
function asSourceFailure(error: Pick<MarketFailure, "code" | "detail">): SourceFailure {
    switch (error.code) {
        case "market-unreachable":
        case "index-invalid":
        case "index-signature-invalid":
        case "index-expired":
        case "market-missing":
        case "markets-file-failed":
        case "source-invalid":
            return failure(error.code, error.detail);
        default:
            // `market-exists`、`market-official` 只由添加与移除产生，取得的路上不会遇到。
            return failure("market-unreachable", error.detail);
    }
}

interface Found {
    readonly entry: MarketEntry;
    readonly plugin: MarketPlugin;
}

/** 这些市场里先把过期的缓存刷新一遍；返回刷新失败的（含失败但仍有旧缓存的）。 */
async function refreshStale(markets: Markets, keys: ReadonlyArray<string>): Promise<ReadonlyArray<Extract<RefreshOutcome, {readonly ok: false}>>> {
    const outcomes = await Promise.all(keys.map((key) => markets.ensureFresh(key, MARKET_CACHE_MAX_AGE_MS)));
    return outcomes.flatMap((outcome) => (outcome !== null && !outcome.ok ? [outcome] : []));
}

/** 要取的市场的记录：从取得的最新缓存里找这个 id。 */
function findIn(entry: MarketEntry, id: string): Found | null {
    const plugin = entry.cache?.index.plugins.find((candidate) => candidate.id === id);
    return plugin === undefined ? null : {entry, plugin};
}

/** 指定了市场（`<key>:` 或更新时的索引地址）：它必须在、已启用、已开放。 */
function usableMarket(entries: ReadonlyArray<MarketEntry>, spec: MarketSpec): MarketEntry | SourceFailure {
    const entry = spec.marketUrl !== undefined ? entries.find((candidate) => candidate.url === spec.marketUrl) : entries.find((candidate) => candidate.key === spec.market);
    if (entry === undefined) {
        return failure("market-missing", spec.marketUrl !== undefined ? `装它的市场已经移除（${spec.marketUrl}），没有地方可以检查更新` : `没有名为 ${spec.market ?? ""} 的市场`);
    }
    if (!entry.live) return failure("source-not-found", "官方市场尚未开放");
    if (!entry.enabled) return failure("market-missing", "官方市场已停用，先启用它再从它安装或更新");
    return entry;
}

async function currentEntries(markets: Markets): Promise<ReadonlyArray<MarketEntry> | SourceFailure> {
    const read = await markets.entries();
    return read.ok ? read.entries : asSourceFailure(read);
}

const isFailure = (value: unknown): value is SourceFailure => typeof value === "object" && value !== null && "ok" in value && value.ok === false;

export async function acquireMarket(spec: MarketSpec, options: AcquireOptions): Promise<AcquireResult> {
    const {markets} = options;
    if (markets === undefined) return failure("source-invalid", "这个环境没有接入插件市场");
    let entries = await currentEntries(markets);
    if (isFailure(entries)) return entries;

    let found: Found;
    let confirm: "third-party-market" | undefined;
    if (spec.market !== null || spec.marketUrl !== undefined) {
        const chosen = usableMarket(entries, spec);
        if (isFailure(chosen)) return chosen;
        const failed = await refreshStale(markets, [chosen.key]);
        entries = await currentEntries(markets);
        if (isFailure(entries)) return entries;
        const entry = entries.find((candidate) => candidate.key === chosen.key) ?? chosen;
        if (entry.cache === null) return failed[0] === undefined ? failure("market-unreachable", `市场 ${entry.key} 还没有取到索引`) : asSourceFailure(failed[0]);
        const hit = findIn(entry, spec.id);
        if (hit === null) return failure("source-not-found", spec.marketUrl !== undefined ? `市场里已没有 ${spec.id}` : `市场 ${entry.key} 里没有 ${spec.id}`);
        found = hit;
    } else {
        const picked = await pickByIdentifier(markets, spec.id);
        if (isFailure(picked)) return picked;
        found = picked.found;
        confirm = picked.confirm;
    }
    return selectAndPlan(spec, found, confirm, options, await markets.bans());
}

/** 只写了 id：官方优先，官方没有再看第三方（一个装它并要确认，多个报歧义）。 */
async function pickByIdentifier(markets: Markets, id: string): Promise<{readonly found: Found; readonly confirm?: "third-party-market"} | SourceFailure> {
    let entries = await currentEntries(markets);
    if (isFailure(entries)) return entries;
    const candidates = (list: ReadonlyArray<MarketEntry>) => list.filter((entry) => entry.live && entry.enabled);
    // 先只刷新官方：它有这个 id 就不必为第三方联网。
    const failures: Array<Extract<RefreshOutcome, {readonly ok: false}>> = [];
    const official = candidates(entries).find((entry) => entry.official);
    if (official !== undefined) {
        failures.push(...await refreshStale(markets, [official.key]));
        entries = await currentEntries(markets);
        if (isFailure(entries)) return entries;
        const hit = entries.filter((entry) => entry.official).map((entry) => findIn(entry, id)).find((value) => value !== null);
        if (hit !== null && hit !== undefined) return {found: hit};
    }
    failures.push(...await refreshStale(markets, candidates(entries).filter((entry) => !entry.official).map((entry) => entry.key)));
    entries = await currentEntries(markets);
    if (isFailure(entries)) return entries;
    const hits = candidates(entries).filter((entry) => !entry.official).flatMap((entry) => {
        const hit = findIn(entry, id);
        return hit === null ? [] : [hit];
    });
    if (hits.length === 1) return {found: hits[0]!, confirm: "third-party-market"};
    if (hits.length > 1) {
        const keys = hits.map((hit) => hit.entry.key);
        return failure("source-ambiguous", `${keys.join("、")} 这几个第三方市场都有 ${id}：请写成 ${keys.map((key) => `${key}:${id}`).join(" 或 ")}`);
    }
    // 一个市场也没找到：有市场连缓存都没取到时，原因更可能是网络，而不是“没有这个插件”。
    const unreached = failures.find((outcome) => candidates(entries as ReadonlyArray<MarketEntry>).some((entry) => entry.key === outcome.key && entry.cache === null));
    if (unreached !== undefined) return asSourceFailure(unreached);
    return failure("source-not-found", candidates(entries).length === 0 ? "没有可用的插件市场（官方市场尚未开放或已停用，也没有添加第三方市场）" : `启用的市场里都没有 ${id}`);
}

/** 版本项变成候选；兼容范围取平台引擎键下的。 */
function candidateOf(options: AcquireOptions, item: MarketVersion): Candidate<MarketVersion> {
    return {version: item.version, engines: item.engines[options.profile.format.platform.engine]!, ...(item.hostFeatures === undefined ? {} : {hostFeatures: item.hostFeatures}), ...(item.pluginVersions === undefined ? {} : {pluginVersions: item.pluginVersions}), fetch: item};
}

function selectAndPlan(spec: MarketSpec, found: Found, confirm: "third-party-market" | undefined, options: AcquireOptions, bans: ReadonlyArray<MarketBans>): AcquireResult {
    const {entry, plugin} = found;
    const host = options.profile;
    const candidates = plugin.versions.map((item) => candidateOf(options, item)).filter((candidate) => spec.version === null || candidate.version === spec.version);
    if (candidates.length === 0) return failure("source-not-found", `${spec.id} 在市场 ${entry.key} 里没有版本 ${spec.version ?? ""}`);
    // 指定了被封禁的版本要明说；没指定时被封禁的版本只是不参选（plugin-marketplace 输出 11）。
    if (spec.version !== null) {
        const hits = banFor(spec.id, spec.version, entry.url, bans);
        if (hits.length > 0) return failure("plugin-banned", `${spec.id}@${spec.version} 已被${hits.map((hit) => `${hit.market}`).join("、")}封禁：${hits.map((hit) => hit.reason).join("；")}`);
    }
    const selection = pickVersion(candidates, {host, current: null, explicit: spec.version !== null, exclude: bannedVersion(spec.id, entry.url, bans)});
    const latest = selection.latest;
    if (latest === null) return failure("no-compatible-version", noCompatibleDetail(selection, options.profile) ?? "没有可安装的版本");
    const item = latest.fetch;
    const origin: Origin = {kind: "market", market: entry.url, sha256: item.sha256};
    return {
        ok: true,
        version: item.version,
        origin,
        pinned: spec.version !== null,
        ...(confirm === undefined ? {} : {confirm}),
        fill: async (directory, signal) => {
            const downloaded = await download(item.url, {
                fetch: options.fetch,
                mirrors: options.mirrors,
                limit: item.size,
                sha256: item.sha256,
                trust: "remote",
                timeoutMs: DOWNLOAD_LIMITS.packageTimeoutMs,
                signal,
                ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
                ...(options.now === undefined ? {} : {now: options.now}),
            });
            if (!downloaded.ok) throw new SourceFailureError(downloaded);
            await unpackPackage(downloaded.bytes, directory, {signal});
            // 索引写的与包里的清单对不上：索引是选版本的依据，对不上说明发布有误或被调换。清单本身不合格留给预览报告。
            const manifest = await installedManifest(directory, options.profile.format);
            const mismatch = manifest.ok ? manifestMismatch("索引", item, manifest.manifest) : null;
            if (mismatch !== null) throw new PackageInvalidError(mismatch);
        },
    };
}
