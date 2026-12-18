/**
 * 工作台的数据来源。两种实现同一个接口：
 * - `live`：各插件的 HTTP 路由；
 * - `sample`：后端没装整理插件（`/api/cosmos.digest/feed` 不存在）时用示例数据。改动只留在页面里，
 *   只有 `memory/` 的摘录与背单词真的落盘。
 *
 * 装了插件但还没有内容时用 `live`，界面走空态，不拿示例内容冒充用户的数据。
 */

import type {AgentModelConnection, AgentModelConnectionView} from "cosmos/plugins/agent/shared/contracts";
import type {QqPushRuleView} from "cosmos/plugins/channels-qq/shared/contracts";
import type {
    BilibiliCollectResult,
    BilibiliConfigPatch,
    BilibiliQrCodeView,
    BilibiliQrPollView,
    BilibiliStatusView,
} from "cosmos/plugins/collectors-bilibili/shared/contracts";
import type {RssCollectResult, RssProbeResult, RssSourceInput} from "cosmos/plugins/collectors-rss/shared/contracts";
import type {
    XCollectResult,
    XConfigPatch,
    XCredentialsInput,
    XStatusView,
} from "cosmos/plugins/collectors-x/shared/contracts";
import type {
    FeedbackOptions,
    FeedQueryOptions,
    InterestKind,
    PushKind,
    PushView,
    RecommendationConfig,
    RecommendationConfigPatch,
    RecommendationOverviewView,
    RecommendationRecomputeStats,
    UserEventInput,
} from "cosmos/plugins/digest/shared/contracts";
import type {MediaPruneResult} from "cosmos/plugins/media/shared/contracts";
import type {
    CosmosNetworkConfigUpdateInput,
    CosmosNetworkConfigView,
    CosmosNetworkTestInput,
    CosmosNetworkTestResult,
} from "cosmos/plugins/network/shared/contracts";
import type {
    EmailConfigInput,
    EmailConfigView,
    EmailProbeView,
    WatchdogRuleInput,
    WatchdogRuleView,
} from "cosmos/plugins/watchdog/shared/contracts";

import type {ApiRequest} from "../api/http";
import {CosmosApiError, RouteMissingError} from "../api/http";
import type {
    BriefView,
    DeepReadView,
    FeedCard,
    FeedView,
    MaintenanceOverviewView,
    QqConnectionView,
    QqGroupView,
    RssSourceView,
    SamplePayload,
    TopicView,
    VocabCardView,
    VocabReviewChoice,
    VocabTodayView,
    WatchdogAlertView,
    WatchdogStatusView,
} from "../../shared/dto";
import {readVocabLevels, writeVocabReview} from "./memory";
import type {MemoryPort} from "./memory";

export interface WatchdogSnapshot {
    /** 后端没有值守插件时为 null。 */
    readonly status: WatchdogStatusView | null;
    readonly alerts: ReadonlyArray<WatchdogAlertView>;
}

export interface ChannelsSnapshot {
    /** 某个渠道插件没装时对应项为 null。 */
    readonly rss: ReadonlyArray<RssSourceView> | null;
    readonly qqGroups: ReadonlyArray<QqGroupView> | null;
    readonly qqConnection: QqConnectionView | null;
    readonly bilibili: BilibiliStatusView | null;
    readonly x: XStatusView | null;
}

export interface ProbeOutcome {
    readonly ok: boolean;
    readonly latencyMs: number;
    readonly message: string;
}

export interface CosmosDataSource {
    readonly kind: "live" | "sample";
    feed(options?: FeedQueryOptions): Promise<FeedView>;
    watchdog(): Promise<WatchdogSnapshot>;
    /** 值守状态与告警的推送；示例数据没有推送。返回取消订阅。 */
    watch(listener: () => void): () => void;
    article(itemId: string): Promise<DeepReadView>;
    brief(briefId: string): Promise<BriefView>;
    topic(storyId: string): Promise<TopicView>;
    vocab(): Promise<VocabTodayView>;
    reviewVocab(card: VocabCardView, choice: VocabReviewChoice): Promise<{level: number; mastered: boolean}>;
    /** 这张卡片能不能记“多看、少看”：后端只按条目记。 */
    canRate(card: FeedCard): boolean;
    /** 记下反馈（支持条目/主题/作者/来源维度），返回撤回这一次的函数。撤回可以重复调用。 */
    rate(card: FeedCard, signal: "more" | "less", options?: FeedbackOptions): Promise<() => Promise<void>>;
    /** 上报曝光、阅读进度、秒关、摘录等行为信号。 */
    recordEvents?(events: ReadonlyArray<UserEventInput>): Promise<void>;
    /** 将主题词直接写入 memory/PROFILE.md 关注领域。 */
    addProfileTopic?(topic: string): Promise<{readonly added: boolean; readonly domains: ReadonlyArray<string>}>;
    /** 读取推荐引擎配置、双周期兴趣权重、屏蔽账本与重算统计。 */
    getRecommendationOverview?(): Promise<RecommendationOverviewView | null>;
    updateRecommendationConfig?(patch: RecommendationConfigPatch): Promise<RecommendationConfig>;
    recomputeRecommendation?(force?: boolean): Promise<RecommendationRecomputeStats>;
    deleteInterest?(kind: InterestKind, key: string): Promise<{readonly removed: boolean}>;
    unmuteInterest?(kind: InterestKind, key: string): Promise<{readonly restored: boolean}>;
    /** 把这张卡片推到 QQ；不给 `ruleId` 时由后端发到唯一的目标。 */
    push(card: FeedCard, ruleId?: string): Promise<PushOutcome>;
    resolveAlerts(ids: ReadonlyArray<string> | "all"): Promise<void>;
    channels(): Promise<ChannelsSnapshot>;
    probeQq(): Promise<ProbeOutcome>;
    probeRss(sourceId: string): Promise<ProbeOutcome>;
    probeRssUrl?(input: {readonly url?: string; readonly rsshubRoute?: string}): Promise<RssProbeResult>;
    addRssSource?(input: RssSourceInput): Promise<RssSourceView>;
    updateRssSource?(id: string, patch: {readonly name?: string; readonly enabled?: boolean; readonly intervalMinutes?: number}): Promise<RssSourceView>;
    removeRssSource?(id: string): Promise<void>;
    collectRssSource?(id: string): Promise<RssCollectResult>;
    saveQqConnection?(input: {readonly baseUrl?: string; readonly token?: string; readonly clearToken?: boolean}): Promise<QqConnectionView>;
    addQqGroup?(input: {readonly alias: string; readonly groupId: string; readonly enabled?: boolean}): Promise<QqGroupView>;
    updateQqGroup?(id: string, patch: {readonly alias?: string; readonly enabled?: boolean}): Promise<QqGroupView>;
    removeQqGroup?(id: string): Promise<void>;
    pollQqGroup?(id: string): Promise<void>;
    getModelConnection?(): Promise<AgentModelConnectionView | null>;
    saveModelConnection?(input: AgentModelConnection): Promise<AgentModelConnectionView>;
    clearModelKey?(): Promise<AgentModelConnectionView>;
    listWatchdogRules?(): Promise<ReadonlyArray<WatchdogRuleView> | null>;
    addWatchdogRule?(input: WatchdogRuleInput): Promise<WatchdogRuleView>;
    updateWatchdogRule?(id: string, patch: Partial<WatchdogRuleInput>): Promise<WatchdogRuleView>;
    removeWatchdogRule?(id: string): Promise<void>;
    getEmailConfig?(): Promise<EmailConfigView | null>;
    saveEmailConfig?(input: EmailConfigInput): Promise<EmailConfigView>;
    probeEmail?(): Promise<EmailProbeView>;
    sendTestEmail?(): Promise<{readonly ok: boolean; readonly code: string | null}>;
    bilibiliQrCode?(): Promise<BilibiliQrCodeView>;
    bilibiliPollQr?(qrcodeKey: string): Promise<BilibiliQrPollView>;
    bilibiliUpdateConfig?(patch: BilibiliConfigPatch): Promise<BilibiliStatusView>;
    bilibiliProbe?(): Promise<ProbeOutcome>;
    bilibiliCollect?(): Promise<BilibiliCollectResult>;
    bilibiliLogout?(): Promise<void>;
    xSetCredentials?(input: XCredentialsInput): Promise<XStatusView>;
    xUpdateConfig?(patch: XConfigPatch): Promise<XStatusView>;
    xProbe?(): Promise<ProbeOutcome>;
    xCollect?(): Promise<XCollectResult>;
    xClearCredentials?(): Promise<void>;
    getNetworkConfig?(): Promise<CosmosNetworkConfigView | null>;
    saveNetworkConfig?(input: CosmosNetworkConfigUpdateInput): Promise<CosmosNetworkConfigView>;
    testNetwork?(input?: CosmosNetworkTestInput): Promise<CosmosNetworkTestResult>;
    getMaintenanceOverview?(): Promise<MaintenanceOverviewView | null>;
    pruneMediaCache?(maxAgeDays?: number): Promise<MediaPruneResult>;
    exportMemoryBackupUrl?(format: "json" | "markdown"): string;
    /** 断连后的重连：探通后让监听群各拉一次，值守状态要拉取成功才会恢复。 */
    reconnectQq(): Promise<ProbeOutcome>;
    /** 让每个启用的订阅源与监听群立即拉取一次，返回其中失败的个数。 */
    sync(): Promise<{total: number; failed: number}>;
}

export interface PushTargetChoice {
    readonly ruleId: string;
    /** 规则名与目标别名；界面两个都显示，同一别名的两条规则靠名称分得开。 */
    readonly name: string;
    readonly alias: string;
}

export type PushOutcome =
    | ({readonly kind: "answered"} & PushView)
    /** 有不止一个推送目标，要用户选。 */
    | {readonly kind: "choose"; readonly targets: ReadonlyArray<PushTargetChoice>}
    /** 没有可用的推送目标，或后端没装推送。 */
    | {readonly kind: "unconfigured"};

/** 浏览器 `EventSource` 里用到的部分；没有它的环境不订阅。 */
export type EventStreamFactory = (url: string) => {addEventListener(type: string, listener: () => void): void; close(): void};

function pushContent(card: FeedCard): {kind: PushKind; id: string} | null {
    switch (card.kind) {
        case "deep_article":
            return {kind: card.kind, id: card.itemId};
        case "interactive_brief":
            return {kind: card.kind, id: card.briefId};
        case "qq_topic":
            return {kind: card.kind, id: card.storyId};
        case "vocab_app":
            return null;
    }
}

async function optional<T>(task: Promise<T>): Promise<T | null> {
    try {
        return await task;
    } catch (error) {
        if (error instanceof RouteMissingError) return null;
        throw error;
    }
}

export function createLiveSource(request: ApiRequest, firstFeed: FeedView, eventStream?: EventStreamFactory): CosmosDataSource {
    let pendingFeed: FeedView | null = firstFeed;

    /** 采集与轮询失败时回的是 200 带 `status: "failed"`；一个失败不拦别的，原因记在源上、渠道面板看得到。 */
    async function pull(paths: ReadonlyArray<string>): Promise<{total: number; failed: number}> {
        const results = await Promise.allSettled(paths.map((path) => request<{status: string}>("POST", path)));
        const failed = results.filter((result) => result.status === "rejected" || result.value.status === "failed").length;
        return {total: paths.length, failed};
    }
    const pollPath = (group: QqGroupView): string => `/api/cosmos.channels.qq/groups/${encodeURIComponent(group.id)}/poll`;

    const buildFeedUrl = (options?: FeedQueryOptions): string => {
        const params = new URLSearchParams();
        params.set("limit", String(options?.limit ?? 30));
        if (options?.mode !== undefined && options.mode !== "recommended") params.set("mode", options.mode);
        if (options?.hideRead === true) params.set("hideRead", "1");
        if (options?.refreshSeed !== undefined && options.refreshSeed > 0) params.set("refreshSeed", String(options.refreshSeed));
        return `/api/cosmos.digest/feed?${params.toString()}`;
    };

    const isDefaultFeedQuery = (options?: FeedQueryOptions): boolean =>
        (options?.mode === undefined || options.mode === "recommended")
        && options?.hideRead !== true
        && (options?.refreshSeed === undefined || options.refreshSeed === 0)
        && (options?.limit === undefined || options.limit === 30);

    return {
        kind: "live",
        async feed(options) {
            if (isDefaultFeedQuery(options)) {
                const cached = pendingFeed;
                pendingFeed = null;
                if (cached !== null) return cached;
            } else {
                pendingFeed = null;
            }
            return request<FeedView>("GET", buildFeedUrl(options));
        },
        async watchdog() {
            const status = await optional(request<WatchdogStatusView>("GET", "/api/cosmos.watchdog/status"));
            if (status === null) return {status: null, alerts: []};
            const {alerts} = await request<{alerts: WatchdogAlertView[]}>("GET", "/api/cosmos.watchdog/alerts?status=open&limit=20");
            return {status, alerts};
        },
        watch(listener) {
            if (eventStream === undefined) return () => {};
            const stream = eventStream("/api/cosmos.watchdog/events");
            stream.addEventListener("watchdog", listener);
            stream.addEventListener("alert", listener);
            return () => stream.close();
        },
        article: (itemId) => request<DeepReadView>("GET", `/api/cosmos.digest/items/${encodeURIComponent(itemId)}`),
        async brief(briefId) {
            const {brief} = await request<{brief: BriefView}>("GET", "/api/cosmos.digest/briefs/daily");
            // 后端只提供“当天的简报”；首页卡片停留到换日后，它指的可能已经不是这一份。
            if (brief.id !== briefId) throw new Error("这份简报已经换新，请刷新首页");
            return brief;
        },
        topic: async (storyId) => (await request<{topic: TopicView}>("GET", `/api/cosmos.digest/topics/${encodeURIComponent(storyId)}`)).topic,
        vocab: () => request<VocabTodayView>("GET", "/api/cosmos.digest/vocab/today"),
        async reviewVocab(card, choice) {
            const result = await request<{card: {level: number}; mastered: boolean}>("POST", "/api/cosmos.digest/vocab/review", {term: card.term, result: choice});
            return {level: result.card.level, mastered: result.mastered};
        },
        canRate: (card) => card.kind === "deep_article",
        async rate(card, signal, options) {
            if (card.kind !== "deep_article") return async () => {};
            // keepalive：点完马上关页面时请求也要送达
            const payload = {
                itemId: card.itemId,
                signal,
                ...(options?.scope !== undefined && options.scope !== "item" ? {scope: options.scope} : {}),
                ...(options?.targetValue !== undefined && options.targetValue !== "" ? {targetValue: options.targetValue} : {}),
            };
            const {feedbackId} = await request<{feedbackId: string}>("POST", "/api/cosmos.digest/feedback", payload, {keepalive: true});
            return async () => {
                await request("DELETE", `/api/cosmos.digest/feedback/${encodeURIComponent(feedbackId)}`, undefined, {keepalive: true});
            };
        },
        async recordEvents(events) {
            if (events.length === 0) return;
            await optional(request("POST", "/api/cosmos.digest/events", {events}, {keepalive: true}));
        },
        async addProfileTopic(topic) {
            const res = await request<{added: boolean; domains: string[]}>("POST", "/api/cosmos.digest/profile/topics", {topic});
            return {added: res.added, domains: res.domains};
        },
        getRecommendationOverview: () => optional(request<RecommendationOverviewView>("GET", "/api/cosmos.digest/recommendation/overview")),
        updateRecommendationConfig: async (patch) => (await request<{config: RecommendationConfig}>("PUT", "/api/cosmos.digest/recommendation/config", patch)).config,
        recomputeRecommendation: async (force = false) => (await request<{stats: RecommendationRecomputeStats}>("POST", "/api/cosmos.digest/recommendation/recompute", {force})).stats,
        deleteInterest: (kind, key) => request<{removed: boolean}>("DELETE", `/api/cosmos.digest/recommendation/interests/${encodeURIComponent(kind)}/${encodeURIComponent(key)}`),
        unmuteInterest: (kind, key) => request<{restored: boolean}>("POST", "/api/cosmos.digest/recommendation/interests/unmute", {kind, key}),
        async push(card, ruleId) {
            const content = pushContent(card);
            if (content === null) return {kind: "unconfigured"};
            try {
                const view = await request<PushView>("POST", "/api/cosmos.digest/push", {...content, ...(ruleId === undefined ? {} : {ruleId})});
                return {kind: "answered", ...view};
            } catch (error) {
                if (error instanceof RouteMissingError) return {kind: "unconfigured"};
                if (!(error instanceof CosmosApiError)) throw error;
                if (error.code === "qq_not_configured") return {kind: "unconfigured"};
                if (error.code !== "target_required") throw error;
                const {rules} = await request<{rules: QqPushRuleView[]}>("GET", "/api/cosmos.channels.qq/rules");
                return {kind: "choose", targets: rules.filter((rule) => rule.enabled).map((rule) => ({ruleId: rule.id, name: rule.name, alias: rule.targetLabel}))};
            }
        },
        async resolveAlerts(ids) {
            await request("POST", "/api/cosmos.watchdog/alerts/resolve", ids === "all" ? {all: true} : {ids});
        },
        async channels() {
            const [rss, groups, qqConnection, bilibili, x] = await Promise.all([
                optional(request<{sources: RssSourceView[]}>("GET", "/api/cosmos.collectors.rss/sources")),
                optional(request<{groups: QqGroupView[]}>("GET", "/api/cosmos.channels.qq/groups")),
                optional(request<QqConnectionView>("GET", "/api/cosmos.channels.qq/connection")),
                optional(request<BilibiliStatusView>("GET", "/api/cosmos.collectors.bilibili/status")),
                optional(request<XStatusView>("GET", "/api/cosmos.collectors.x/status")),
            ]);
            return {rss: rss?.sources ?? null, qqGroups: groups?.groups ?? null, qqConnection, bilibili, x};
        },
        async probeQq() {
            const result = await request<{ok: boolean; latencyMs: number; message: string}>("POST", "/api/cosmos.channels.qq/probe");
            return {ok: result.ok, latencyMs: result.latencyMs, message: result.message};
        },
        async probeRss(sourceId) {
            const result = await request<{ok: boolean; latencyMs: number; message: string}>("POST", "/api/cosmos.collectors.rss/probe", {sourceId});
            return {ok: result.ok, latencyMs: result.latencyMs, message: result.message};
        },
        probeRssUrl: (input) => request<RssProbeResult>("POST", "/api/cosmos.collectors.rss/probe", input),
        addRssSource: async (input) => (await request<{source: RssSourceView}>("POST", "/api/cosmos.collectors.rss/sources", input)).source,
        updateRssSource: async (id, patch) => (await request<{source: RssSourceView}>("PATCH", `/api/cosmos.collectors.rss/sources/${encodeURIComponent(id)}`, patch)).source,
        async removeRssSource(id) {
            await request("DELETE", `/api/cosmos.collectors.rss/sources/${encodeURIComponent(id)}`);
        },
        collectRssSource: (id) => request<RssCollectResult>("POST", `/api/cosmos.collectors.rss/sources/${encodeURIComponent(id)}/collect`),
        saveQqConnection: (input) => request<QqConnectionView>("PUT", "/api/cosmos.channels.qq/connection", input),
        addQqGroup: async (input) => (await request<{group: QqGroupView}>("POST", "/api/cosmos.channels.qq/groups", input)).group,
        updateQqGroup: async (id, patch) => (await request<{group: QqGroupView}>("PATCH", `/api/cosmos.channels.qq/groups/${encodeURIComponent(id)}`, patch)).group,
        async removeQqGroup(id) {
            await request("DELETE", `/api/cosmos.channels.qq/groups/${encodeURIComponent(id)}`);
        },
        async pollQqGroup(id) {
            await request("POST", `/api/cosmos.channels.qq/groups/${encodeURIComponent(id)}/poll`);
        },
        getModelConnection: () => optional(request<AgentModelConnectionView>("GET", "/api/cosmos.agent/model")),
        saveModelConnection: (input) => request<AgentModelConnectionView>("PUT", "/api/cosmos.agent/model", input),
        clearModelKey: () => request<AgentModelConnectionView>("POST", "/api/cosmos.agent/model/clear-key"),
        async listWatchdogRules() {
            const result = await optional(request<{rules: WatchdogRuleView[]}>("GET", "/api/cosmos.watchdog/rules"));
            return result?.rules ?? null;
        },
        addWatchdogRule: async (input) => (await request<{rule: WatchdogRuleView}>("POST", "/api/cosmos.watchdog/rules", input)).rule,
        updateWatchdogRule: async (id, patch) => (await request<{rule: WatchdogRuleView}>("PATCH", `/api/cosmos.watchdog/rules/${encodeURIComponent(id)}`, patch)).rule,
        async removeWatchdogRule(id) {
            await request("DELETE", `/api/cosmos.watchdog/rules/${encodeURIComponent(id)}`);
        },
        getEmailConfig: () => optional(request<EmailConfigView>("GET", "/api/cosmos.watchdog/email")),
        saveEmailConfig: (input) => request<EmailConfigView>("PUT", "/api/cosmos.watchdog/email", input),
        probeEmail: () => request<EmailProbeView>("POST", "/api/cosmos.watchdog/email/probe"),
        sendTestEmail: () => request<{ok: boolean; code: string | null}>("POST", "/api/cosmos.watchdog/email/test"),
        bilibiliQrCode: () => request<BilibiliQrCodeView>("POST", "/api/cosmos.collectors.bilibili/auth/qrcode"),
        bilibiliPollQr: (qrcodeKey) => request<BilibiliQrPollView>("GET", `/api/cosmos.collectors.bilibili/auth/poll?key=${encodeURIComponent(qrcodeKey)}`),
        bilibiliUpdateConfig: (patch) => request<BilibiliStatusView>("PATCH", "/api/cosmos.collectors.bilibili/config", patch),
        async bilibiliProbe() {
            const result = await request<{ok: boolean; latencyMs: number; message: string}>("POST", "/api/cosmos.collectors.bilibili/auth/probe");
            return {ok: result.ok, latencyMs: result.latencyMs, message: result.message};
        },
        bilibiliCollect: () => request<BilibiliCollectResult>("POST", "/api/cosmos.collectors.bilibili/collect", {}),
        async bilibiliLogout() {
            await request("POST", "/api/cosmos.collectors.bilibili/auth/logout");
        },
        xSetCredentials: (input) => request<XStatusView>("POST", "/api/cosmos.collectors.x/auth/credentials", input),
        xUpdateConfig: (patch) => request<XStatusView>("PATCH", "/api/cosmos.collectors.x/config", patch),
        async xProbe() {
            const result = await request<{ok: boolean; latencyMs: number; message: string}>("POST", "/api/cosmos.collectors.x/auth/probe");
            return {ok: result.ok, latencyMs: result.latencyMs, message: result.message};
        },
        xCollect: () => request<XCollectResult>("POST", "/api/cosmos.collectors.x/collect", {}),
        async xClearCredentials() {
            await request("POST", "/api/cosmos.collectors.x/auth/clear");
        },
        getNetworkConfig: () => optional(request<CosmosNetworkConfigView>("GET", "/api/cosmos.network/config")),
        saveNetworkConfig: (input) => request<CosmosNetworkConfigView>("PUT", "/api/cosmos.network/config", input),
        testNetwork: (input) => request<CosmosNetworkTestResult>("POST", "/api/cosmos.network/test", input ?? {}),
        getMaintenanceOverview: () => optional(request<MaintenanceOverviewView>("GET", "/api/cosmos.workbench-shell/maintenance/overview")),
        pruneMediaCache: (maxAgeDays = 30) => request<MediaPruneResult>("POST", "/api/cosmos.media/prune", {maxAgeDays}),
        exportMemoryBackupUrl: (format) => `/api/cosmos.workbench-shell/maintenance/memory-backup?format=${encodeURIComponent(format)}`,
        async reconnectQq() {
            const outcome = await this.probeQq();
            if (!outcome.ok) return outcome;
            const {qqGroups} = await this.channels();
            await pull((qqGroups ?? []).filter((group) => group.enabled).map(pollPath));
            return outcome;
        },
        async sync() {
            const {rss, qqGroups, bilibili, x} = await this.channels();
            return pull([
                ...(rss ?? []).filter((source) => source.enabled).map((source) => `/api/cosmos.collectors.rss/sources/${encodeURIComponent(source.id)}/collect`),
                ...(qqGroups ?? []).filter((group) => group.enabled).map(pollPath),
                ...(bilibili !== null && bilibili.loggedIn ? ["/api/cosmos.collectors.bilibili/collect"] : []),
                ...(x !== null && x.configured && !x.paused ? ["/api/cosmos.collectors.x/collect"] : []),
            ]);
        },
    };
}

export function createSampleSource(loadSample: () => Promise<SamplePayload>, memory: MemoryPort, now: () => number): CosmosDataSource {
    let payload: SamplePayload | null = null;
    const readIds = new Set<string>();
    let sampleConfig: RecommendationConfig = {explorationRatio: 0.12, enrichmentRole: "auto", autoEnrich: true};
    let sampleOverview: RecommendationOverviewView = {
        config: sampleConfig,
        longTermTopics: [
            {kind: "topic", key: "ai 算力", label: "AI 算力", longScore: 12.5, shortScore: 8.2, muted: false, updatedAt: now()},
            {kind: "topic", key: "本地优先", label: "本地优先", longScore: 9.4, shortScore: 5.1, muted: false, updatedAt: now()},
        ],
        shortTermTopics: [
            {kind: "topic", key: "液冷", label: "液冷", longScore: 6.2, shortScore: 9.8, muted: false, updatedAt: now()},
        ],
        mutedEntries: [],
        stats: {
            lastRunAt: now(),
            enrichedCount: 3,
            heuristicCount: 3,
            llmCount: 0,
            clusteredStories: 1,
            clusteredItems: 2,
            totalEligible: 3,
            modelId: "heuristic",
            lastError: null,
        },
    };
    const load = async (): Promise<SamplePayload> => (payload ??= await loadSample());
    const find = <T>(list: ReadonlyArray<T>, match: (entry: T) => boolean): T => {
        const found = list.find(match);
        if (found === undefined) throw new Error("示例数据里没有这一项");
        return found;
    };
    return {
        kind: "sample",
        async feed(options) {
            const base = (await load()).feed;
            const mode = options?.mode ?? "recommended";
            const hideRead = options?.hideRead === true;
            const refreshSeed = options?.refreshSeed ?? 0;
            const articles = base.cards
                .filter((card): card is Extract<FeedCard, {kind: "deep_article"}> => card.kind === "deep_article")
                .map((card) => ({...card, isRead: card.isRead === true || readIds.has(card.itemId)}))
                .filter((card) => !hideRead || !card.isRead);
            const others = base.cards.filter((card) => card.kind !== "deep_article");
            const sortedArticles = [...articles];
            if (mode === "latest") sortedArticles.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
            else if (mode === "deep") sortedArticles.sort((a, b) => b.readMinutes - a.readMinutes);
            else if (mode === "hot") sortedArticles.sort((a, b) => (b.cluster?.count ?? 0) - (a.cluster?.count ?? 0) || b.score - a.score);
            else if (refreshSeed > 0 && sortedArticles.length > 1) {
                const shift = refreshSeed % sortedArticles.length;
                sortedArticles.push(...sortedArticles.splice(0, shift));
            }
            const cards: FeedCard[] = [...sortedArticles, ...others];
            return {...base, cards, mode, hideRead, refreshSeed};
        },
        async watchdog() {
            const current = await load();
            return {status: current.watchdog, alerts: current.alerts.filter((alert) => alert.status === "open")};
        },
        watch: () => () => {},
        article: async (itemId) => find((await load()).reads, (read) => read.itemId === itemId),
        brief: async (briefId) => find((await load()).briefs, (brief) => brief.id === briefId),
        topic: async (storyId) => find((await load()).topics, (topic) => topic.storyId === storyId),
        async vocab() {
            const {vocab} = await load();
            const levels = await readVocabLevels(memory);
            return {...vocab, cards: vocab.cards.map((card) => ({...card, level: levels.get(card.term) ?? card.level, isNew: card.isNew && !levels.has(card.term)}))};
        },
        reviewVocab: (card, choice) => writeVocabReview(memory, card, choice, now()),
        canRate: (card) => card.kind !== "vocab_app",
        rate: async () => async () => {},
        async recordEvents(events) {
            for (const event of events) {
                if (
                    (event.eventType === "read_progress" && ((event.scrollRatio ?? 0) >= 0.6 || (event.dwellMs ?? 0) >= 45_000))
                    || event.eventType === "bookmark"
                    || event.eventType === "excerpt"
                ) {
                    readIds.add(event.itemId);
                }
            }
        },
        async addProfileTopic(topic) {
            return {added: true, domains: [topic]};
        },
        async getRecommendationOverview() {
            return {...sampleOverview, config: sampleConfig};
        },
        async updateRecommendationConfig(patch) {
            sampleConfig = {...sampleConfig, ...patch};
            sampleOverview = {...sampleOverview, config: sampleConfig};
            return sampleConfig;
        },
        async recomputeRecommendation() {
            const stats = {...sampleOverview.stats, lastRunAt: now()};
            sampleOverview = {...sampleOverview, stats};
            return stats;
        },
        async deleteInterest(kind, key) {
            sampleOverview = {
                ...sampleOverview,
                longTermTopics: sampleOverview.longTermTopics.filter((entry) => !(entry.kind === kind && entry.key === key)),
                shortTermTopics: sampleOverview.shortTermTopics.filter((entry) => !(entry.kind === kind && entry.key === key)),
                mutedEntries: sampleOverview.mutedEntries.filter((entry) => !(entry.kind === kind && entry.key === key)),
            };
            return {removed: true};
        },
        async unmuteInterest(kind, key) {
            sampleOverview = {
                ...sampleOverview,
                mutedEntries: sampleOverview.mutedEntries.filter((entry) => !(entry.kind === kind && entry.key === key)),
            };
            return {restored: true};
        },
        push: async () => ({kind: "unconfigured"}),
        async resolveAlerts(ids) {
            const current = await load();
            const alerts = current.alerts.map((alert) => (ids === "all" || ids.includes(alert.id) ? {...alert, status: "resolved" as const} : alert));
            payload = {...current, alerts, watchdog: {...current.watchdog, openAlerts: alerts.filter((alert) => alert.status === "open").length}};
        },
        async channels() {
            const current = await load();
            return {rss: current.rss, qqGroups: current.qqGroups, qqConnection: current.qqConnection, bilibili: null, x: null};
        },
        async probeQq() {
            const current = await load();
            // 降级示例里的“重连”成功一次，值守状态回到正常，用来走通恢复流程。
            if (current.watchdog.state === "degraded") {
                payload = {
                    ...current,
                    qqGroups: current.qqGroups.map((group) => ({...group, lastError: null})),
                    watchdog: {
                        ...current.watchdog,
                        state: "watching",
                        summary: "值守中",
                        activeSources: current.watchdog.activeSources + 1,
                        channels: current.watchdog.channels.map((channel) => (channel.status === "degraded" ? {...channel, status: "healthy", detail: "2 个监听群"} : channel)),
                    },
                };
            }
            return {ok: true, latencyMs: 18, message: "示例通道可用"};
        },
        probeRss: async () => ({ok: true, latencyMs: 240, message: "示例订阅源可用"}),
        async addRssSource(input) {
            const current = await load();
            const created: RssSourceView = {
                id: `sample_rss_${String(current.rss.length + 1)}`,
                name: input.name,
                enabled: input.enabled ?? true,
                url: input.url ?? input.rsshubRoute ?? "",
                intervalMinutes: input.intervalMinutes ?? 30,
                lastRunAt: null,
                lastError: null,
            };
            payload = {...current, rss: [created, ...current.rss]};
            return created;
        },
        async updateRssSource(id, patch) {
            const current = await load();
            let updated: RssSourceView | null = null;
            const rss = current.rss.map((entry) => {
                if (entry.id !== id) return entry;
                updated = {
                    ...entry,
                    ...(patch.name === undefined ? {} : {name: patch.name}),
                    ...(patch.enabled === undefined ? {} : {enabled: patch.enabled}),
                    ...(patch.intervalMinutes === undefined ? {} : {intervalMinutes: patch.intervalMinutes}),
                };
                return updated;
            });
            if (updated === null) throw new Error("示例数据里没有这一项");
            payload = {...current, rss};
            return updated;
        },
        async removeRssSource(id) {
            const current = await load();
            payload = {...current, rss: current.rss.filter((entry) => entry.id !== id)};
        },
        reconnectQq() {
            return this.probeQq();
        },
        sync: async () => ({total: 0, failed: 0}),
    };
}

/** 探一次整理插件决定用哪种来源。探测失败但不是“接口不存在”时照抛，界面显示加载失败。 */
export async function createDataSource(options: {
    readonly request: ApiRequest;
    readonly loadSample: () => Promise<SamplePayload>;
    readonly memory: MemoryPort;
    readonly now: () => number;
    readonly eventStream?: EventStreamFactory;
}): Promise<CosmosDataSource> {
    const feed = await optional(options.request<FeedView>("GET", "/api/cosmos.digest/feed?limit=30"));
    return feed === null
        ? createSampleSource(options.loadSample, options.memory, options.now)
        : createLiveSource(options.request, feed, options.eventStream);
}
