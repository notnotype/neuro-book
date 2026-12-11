/**
 * 插件页里“市场”的状态与请求（docs/specs/runtime/plugin-marketplace.md 输出 14 到 16）：市场源列表、刷新、添加与移除、官方市场的停用，
 * 以及浏览与搜索。页面（`PluginsPage.vue`）持有它、把状态交给 `PluginMarketPage.vue` 画；从市场安装不在这里：它走页面的
 * stage、预览、确认流程（市场只给出 `<市场 key>:<插件 id>` 这个来源写法）。
 *
 * 约定：
 * - 市场页上的失败（刷新、停用或启用官方市场、从市场安装的取得与预览）写进 `notice`，由市场页画在自己的固定位置；不走页面顶部的失败说明区，
 *   那里出现时会推动整页内容。添加与移除的失败交回调用方，写在各自的对话框里；
 * - 刷新、添加、移除、停用或启用官方市场、从市场安装互不并行：刷新进行中其余写操作都等它结束（方法直接返回，界面同时停用按钮并写明原因），
 *   刷新自己也一次一个；
 * - 搜索只读本地缓存、不联网，所以输入不做防抖；只采用最新一次发出的搜索的结果（`searchSerial`）；
 * - 刷新失败不是方法失败，在各市场的结果里；这里刷新后一律重读市场列表，状态（最新、旧副本、失败）以列表为准；
 * - 会让封禁变化的操作（刷新、移除、停用或启用官方市场）完成后调 `onChanged`，页面据此重读插件列表；
 * - 页面卸载时调 `dispose`：在途请求中止，之后返回的结果不再写进状态。
 */

import type {TextRef} from "@notnotype/nb-ui/text";
import {computed, ref, shallowRef, watch} from "vue";

import type {MarketSearchItem, MarketStatusWire} from "nbook/plugin-platform/shared/market-types";

import {MARKET_SEARCH_MAX} from "../shared/contracts";
import type {PluginMarkets} from "../shared/contracts";
import {marketDisplayName} from "./plugin-status";
import type {PluginText} from "./plugin-status";

/** 页面选中“市场”时 `selected` 的取值；插件 id 不含 `@`，不会与它相撞。 */
export const MARKET_SELECTION = "@market";

export interface MarketStateOptions {
    readonly client: PluginMarkets;
    readonly text: PluginText;
    /** 失败码的一句原因（页面的 `reasonOf`，再加市场自己的两个码）。 */
    readonly reasonOf: (code: string, detail?: unknown) => string;
    /** 刷新、移除、停用或启用之后：封禁可能变了，页面重读插件列表。 */
    readonly onChanged: () => void;
}

export type SearchState = "idle" | "loading" | "ready" | "failed";
export type LoadState = "loading" | "ready" | "failed";

/** 方法交回的失败（`load` 的返回）。 */
export type MarketFailure = {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 一个市场此刻能搜到东西：启用着、取到过索引（最新或旧副本）。 */
export const isAvailable = (source: MarketStatusWire): boolean => source.enabled && (source.state === "fresh" || source.state === "stale");

export function useMarkets(options: MarketStateOptions) {
    const {client, text} = options;
    const abort = new AbortController();
    const signal = abort.signal;

    const sources = ref<ReadonlyArray<MarketStatusWire>>([]);
    /** 添加市场前要给用户看的警告（服务端交回的文字引用）。 */
    const warning = shallowRef<TextRef | null>(null);
    const loadState = ref<LoadState>("loading");
    const loadFailure = ref("");

    /** 正在刷新的市场 key。 */
    const refreshing = ref<ReadonlySet<string>>(new Set());
    /** 本页会话里刷新或添加成功的市场 key：状态写“刚刚更新”，其余写时刻。 */
    const justUpdated = ref<ReadonlySet<string>>(new Set());
    /** 添加、移除、停用或启用在进行（它们互斥，刷新另算）。 */
    const writing = ref(false);
    /** 市场页自己的失败说明（固定位置，见文件头约定）；没有为空串。 */
    const notice = ref("");

    const query = ref("");
    const scope = ref("all");
    const items = ref<ReadonlyArray<MarketSearchItem>>([]);
    const total = ref(0);
    const searchState = ref<SearchState>("idle");
    const searchFailure = ref("");
    /** 结果对应的搜索词（已去掉首尾空白）：“没有匹配”写的是它，不是输入框里此刻的字。 */
    const searchedQuery = ref("");

    const available = computed(() => sources.value.filter(isAvailable));
    const pluginTotal = computed(() => available.value.reduce((sum, source) => sum + (source.pluginCount ?? 0), 0));
    /** 市场自己的写操作（含刷新）在进行：别的市场写操作都等它。 */
    const working = computed(() => writing.value || refreshing.value.size > 0);

    /** 市场在界面上的名字（规则在 `plugin-status.ts` 的 `marketDisplayName`，各处共用）。 */
    const sourceName = (source: MarketStatusWire): string => marketDisplayName(text, source);

    /** 本地 key 写成给人看的名字；市场已被移除时原样交回 key。 */
    const nameOfKey = (key: string): string => {
        const source = sources.value.find((candidate) => candidate.key === key);
        return source === undefined ? key : sourceName(source);
    };

    /** 来源记录里的索引地址对应的市场；认不出（市场已被移除）时为 `null`。 */
    const sourceOfUrl = (url: string): MarketStatusWire | null => sources.value.find((candidate) => candidate.url === url) ?? null;

    /** 搜索结果里一项所属市场的显示名：结果自带名字。 */
    const itemMarketName = (item: MarketSearchItem): string => marketDisplayName(text, item.market);

    let searchSerial = 0;

    async function runSearch(): Promise<void> {
        const sourcesNow = available.value;
        searchSerial += 1;
        const mine = searchSerial;
        if (sourcesNow.length === 0) {
            items.value = [];
            total.value = 0;
            searchState.value = "idle";
            return;
        }
        const wanted = query.value.trim();
        searchState.value = "loading";
        const result = scope.value === "all"
            ? await client.search({query: wanted, limit: MARKET_SEARCH_MAX}, {signal})
            : await client.browse({key: scope.value, ...(wanted === "" ? {} : {query: wanted})}, {signal});
        if (signal.aborted || mine !== searchSerial) return;
        searchedQuery.value = wanted;
        if (!result.ok) {
            items.value = [];
            total.value = 0;
            searchFailure.value = options.reasonOf(result.code, result.detail);
            searchState.value = "failed";
            return;
        }
        items.value = result.value.items;
        total.value = result.value.total;
        searchState.value = "ready";
    }

    /** 范围选的市场不再可用（停用、移除）时回到“全部市场”。 */
    function keepScope(): void {
        if (scope.value !== "all" && !available.value.some((source) => source.key === scope.value)) scope.value = "all";
    }

    watch([query, scope], () => void runSearch());

    /** 读市场列表；成功后范围与搜索结果跟着更新。 */
    async function load(): Promise<MarketFailure | null> {
        const result = await client.list({}, {signal});
        if (signal.aborted) return null;
        if (!result.ok) {
            // 已经读到过的列表保留（写操作之后的重读失败不该把页面清空）。
            if (loadState.value !== "ready") {
                loadFailure.value = options.reasonOf(result.code, result.detail);
                loadState.value = "failed";
            }
            return result;
        }
        sources.value = result.value.markets;
        warning.value = result.value.warning;
        loadState.value = "ready";
        keepScope();
        await runSearch();
        return null;
    }

    function fail(failure: MarketFailure): void {
        notice.value = options.reasonOf(failure.code, failure.detail);
    }

    /** 页面把市场页上发生的别的失败（从市场安装的取得与预览）写进同一个位置；空串清掉。 */
    function setNotice(reason: string): void {
        notice.value = reason;
    }

    const withKey = (set: ReadonlySet<string>, key: string, present: boolean): ReadonlySet<string> => {
        const next = new Set(set);
        if (present) next.add(key);
        else next.delete(key);
        return next;
    };

    /** 刷新一个市场。结果（成功、旧副本、失败）都在重读后的列表状态里；只有方法本身失败才写失败说明。 */
    async function refreshOne(key: string): Promise<void> {
        if (refreshing.value.has(key) || working.value) return;
        notice.value = "";
        refreshing.value = withKey(refreshing.value, key, true);
        const result = await client.refresh({key}, {signal});
        refreshing.value = withKey(refreshing.value, key, false);
        if (signal.aborted) return;
        if (!result.ok) {
            fail(result);
            return;
        }
        for (const one of result.value.results) {
            justUpdated.value = withKey(justUpdated.value, one.key, one.ok && (one.kind === "updated" || one.kind === "not-modified"));
        }
        await load();
        options.onChanged();
    }

    /**
     * 添加第三方市场：成功交回 `null`，失败交回原因（写在添加框里，框不关）。服务端取索引并校验之后才写入，所以这一步可能要几秒。
     */
    async function add(source: string, publicKey?: string): Promise<{readonly code: string; readonly reason: string} | null> {
        const unloaded = {code: "", reason: ""};
        if (working.value) return unloaded;
        writing.value = true;
        const result = await client.add({source, ...(publicKey === undefined ? {} : {publicKey})}, {signal});
        writing.value = false;
        if (signal.aborted) return unloaded;
        if (!result.ok) return {code: result.code, reason: options.reasonOf(result.code, result.detail)};
        justUpdated.value = withKey(justUpdated.value, result.value.market.key, true);
        await load();
        options.onChanged();
        return null;
    }

    /** 移除第三方市场；失败交回原因（写在确认框里）。 */
    async function remove(key: string): Promise<string | null> {
        if (working.value) return "";
        writing.value = true;
        const result = await client.remove({key}, {signal});
        writing.value = false;
        if (signal.aborted) return "";
        if (!result.ok) return options.reasonOf(result.code, result.detail);
        justUpdated.value = withKey(justUpdated.value, key, false);
        await load();
        options.onChanged();
        return null;
    }

    /** 停用或启用官方市场。 */
    async function setOfficialEnabled(enabled: boolean): Promise<void> {
        if (working.value) return;
        notice.value = "";
        writing.value = true;
        const result = await client.setOfficialEnabled({enabled}, {signal});
        writing.value = false;
        if (signal.aborted) return;
        if (!result.ok) {
            fail(result);
            return;
        }
        await load();
        options.onChanged();
    }

    /** 安装、更新完成后重读：结果里的“已安装”要跟着变。 */
    const reloadResults = (): Promise<void> => runSearch();

    function dispose(): void {
        abort.abort();
    }

    return {
        sources, warning, loadState, loadFailure, refreshing, justUpdated, writing, working, notice,
        query, scope, items, total, searchState, searchFailure, searchedQuery,
        available, pluginTotal,
        sourceName, nameOfKey, sourceOfUrl, itemMarketName,
        setNotice, load, refreshOne, add, remove, setOfficialEnabled, reloadResults, dispose,
    };
}

export type MarketState = ReturnType<typeof useMarkets>;
