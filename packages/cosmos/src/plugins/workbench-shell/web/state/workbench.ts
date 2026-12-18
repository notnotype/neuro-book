/**
 * 工作台的状态与动作：界面组件只读这里的值、调这里的动作。
 *
 * 所有失败都在这里收口成界面状态或通知，组件里点击处理不会留下未处理的 rejection。
 */

import {computed, ref, shallowRef} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {NotificationQueue} from "@notnotype/nb-ui/notifications";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {AgentModelConnection, AgentModelConnectionView} from "cosmos/plugins/agent/shared/contracts";
import type {BilibiliConfigPatch, BilibiliQrCodeView, BilibiliQrPollView} from "cosmos/plugins/collectors-bilibili/shared/contracts";
import type {RssProbeResult, RssSourceInput} from "cosmos/plugins/collectors-rss/shared/contracts";
import type {XConfigPatch, XCredentialsInput} from "cosmos/plugins/collectors-x/shared/contracts";
import type {
    FeedbackScope,
    InterestKind,
    RecommendationConfigPatch,
    RecommendationOverviewView,
    UserEventInput,
} from "cosmos/plugins/digest/shared/contracts";
import type {MediaPruneResult} from "cosmos/plugins/media/shared/contracts";
import type {
    CosmosNetworkConfigUpdateInput,
    CosmosNetworkConfigView,
    CosmosNetworkTestInput,
    CosmosNetworkTestResult,
} from "cosmos/plugins/network/shared/contracts";
import type {EmailConfigInput, EmailConfigView, EmailProbeView, WatchdogRuleInput, WatchdogRuleView} from "cosmos/plugins/watchdog/shared/contracts";
import type {CosmosAppearance, CosmosThemeId} from "cosmos/shared/palette";
import {
    DEFAULT_COSMOS_UI_PREFERENCES,
    normalizeCosmosPreferences,
    resolveActiveThemeId,
    resolveEffectiveAppearance,
} from "cosmos/shared/preferences";
import type {CosmosUiPreferences} from "cosmos/shared/preferences";

import {feedCardKey, feedCardTitle} from "../../shared/dto";
import type {FeedCard, FeedSortMode, MaintenanceOverviewView, VocabReviewChoice, VocabTodayView, WatchdogAlertView, WatchdogStatusView} from "../../shared/dto";
import type {CosmosServices} from "../api/services";
import {appendExcerpt} from "../data/memory";
import type {MemoryPort} from "../data/memory";
import type {ChannelsSnapshot, CosmosDataSource, ProbeOutcome, PushOutcome, PushTargetChoice} from "../data/source";
import {cosmosRef} from "../text";
import {createMemoryEditor} from "./memory-editor";
import type {MemoryEditor} from "./memory-editor";
import {createResearchSession} from "./research";
import type {ResearchSession} from "./research";

/** “少看”撤销条停留多久。反馈在点击时就记给后端，撤销是向后端撤回。 */
export const MUTE_UNDO_MS = 5_000;

export type Channel = "all" | FeedCard["kind"];
export const CHANNELS: ReadonlyArray<Channel> = ["all", "deep_article", "interactive_brief", "qq_topic", "vocab_app"];
export const FEED_SORT_MODES: ReadonlyArray<FeedSortMode> = ["recommended", "latest", "deep", "hot"];

export type LoadPhase = "loading" | "ready" | "failed";
export type RecoveryPhase = "hidden" | "down" | "reconnecting" | "recovered" | "failed";
export type SidePanelKind = "research" | "channels" | "companion";
export type WorkbenchViewMode = "home" | "settings";
export type SettingsSection = "channels" | "network" | "models" | "watchdog" | "appearance" | "profile" | "recommendation" | "maintenance";
export type SettingsPlatform = "bilibili" | "x" | "qq" | "rss";
export const SETTINGS_SECTIONS: ReadonlyArray<SettingsSection> = ["channels", "network", "models", "watchdog", "appearance", "profile", "recommendation", "maintenance"];
export const SETTINGS_PLATFORMS: ReadonlyArray<SettingsPlatform> = ["bilibili", "x", "qq", "rss"];

/** 打开精读时卡片在视口里的位置；精读弹层从这里展开、关闭时收回这里。 */
export interface SourceRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface ReadingRequest {
    readonly card: FeedCard;
    readonly origin: SourceRect | null;
}

export interface PushChoice {
    /** 等用户选目标的卡片（`feedCardKey`）。 */
    readonly key: string;
    readonly targets: ReadonlyArray<PushTargetChoice>;
}

export interface Ticket {
    readonly alert: WatchdogAlertView;
    readonly resolved: boolean;
}

export type ProbeState = {readonly phase: "probing"} | {readonly phase: "done"; readonly outcome: ProbeOutcome};

export interface PreferencesPort {
    readonly initial?: CosmosUiPreferences;
    readonly apply?: (prefs: CosmosUiPreferences, systemDark: boolean) => void;
    readonly save?: (prefs: CosmosUiPreferences) => Promise<void>;
    readonly systemDark?: () => boolean;
    readonly onSystemDarkChange?: (listener: (dark: boolean) => void) => () => void;
}

export interface WorkbenchDeps {
    readonly loadSource: () => Promise<CosmosDataSource>;
    readonly services: CosmosServices;
    readonly memory: MemoryPort;
    readonly clock: RuntimeClock;
    readonly notifications: NotificationQueue;
    readonly applyAppearance: (appearance: CosmosAppearance) => void;
    readonly preferences?: PreferencesPort;
    readonly copyText: (text: string) => Promise<void>;
    readonly connection: {state(): "online" | "offline"; onChange(listener: (state: "online" | "offline") => void): () => void};
}

export interface Workbench {
    readonly services: CosmosServices;
    readonly memory: MemoryPort;
    readonly memoryEditor: MemoryEditor;
    readonly notifications: NotificationQueue;
    readonly research: ResearchSession;
    readonly source: ShallowRef<CosmosDataSource | null>;
    readonly phase: Ref<LoadPhase>;
    readonly failure: Ref<string>;
    readonly channel: Ref<Channel>;
    readonly sortMode: Ref<FeedSortMode>;
    readonly hideRead: Ref<boolean>;
    readonly refreshSeed: Ref<number>;
    readonly feedLoading: Ref<boolean>;
    /** 当前灵动岛搜索关键词；为空时不过滤。 */
    readonly searchQuery: Ref<string>;
    /** 当前频道与搜索词下还没被“少看”收起的卡片。 */
    readonly cards: ComputedRef<ReadonlyArray<FeedCard>>;
    /** 全部没收起的卡片（首页右栏的脉络速览不随频道变）。 */
    readonly allCards: ComputedRef<ReadonlyArray<FeedCard>>;
    readonly counts: ComputedRef<Readonly<Record<Channel, number>>>;
    readonly preferences: ShallowRef<CosmosUiPreferences>;
    readonly appearance: ComputedRef<CosmosAppearance>;
    readonly themeId: ComputedRef<CosmosThemeId>;
    readonly offline: Ref<boolean>;
    readonly watchdog: ShallowRef<WatchdogStatusView | null>;
    readonly tickets: ShallowRef<ReadonlyArray<Ticket>>;
    readonly recovery: Ref<RecoveryPhase>;
    readonly recoveryReason: Ref<string>;
    readonly vocab: ShallowRef<VocabTodayView | null>;
    readonly vocabIndex: Ref<number>;
    readonly vocabFlipped: Ref<boolean>;
    /** 最近一次写回成功的词；卡片据此亮一下“已写入”。 */
    readonly vocabSaved: Ref<string>;
    readonly vocabBusy: Ref<boolean>;
    readonly reading: ShallowRef<ReadingRequest | null>;
    /** 推送请求还没回来的卡片（`feedCardKey`）。 */
    readonly pushing: ShallowRef<ReadonlySet<string>>;
    readonly pushChoice: ShallowRef<PushChoice | null>;
    readonly panel: Ref<SidePanelKind | null>;
    readonly viewMode: Ref<WorkbenchViewMode>;
    readonly settingsSection: Ref<SettingsSection>;
    readonly settingsPlatform: Ref<SettingsPlatform>;
    readonly onboardingOpen: Ref<boolean>;
    readonly syncing: Ref<boolean>;
    readonly channels: ShallowRef<ChannelsSnapshot | null>;
    /** 渠道列表没取到的原因；空串表示没有失败。 */
    readonly channelsFailure: Ref<string>;
    readonly probes: ShallowRef<Readonly<Record<string, ProbeState>>>;
    readonly modelConnection: ShallowRef<AgentModelConnectionView | null>;
    readonly watchdogRules: ShallowRef<ReadonlyArray<WatchdogRuleView> | null>;
    readonly emailConfig: ShallowRef<EmailConfigView | null>;
    readonly emailProbe: ShallowRef<EmailProbeView | null>;
    readonly profileDomains: ShallowRef<ReadonlyArray<string>>;
    readonly profileMicroApps: ShallowRef<ReadonlyArray<string>>;
    readonly networkConfig: ShallowRef<CosmosNetworkConfigView | null>;
    readonly networkTest: ShallowRef<CosmosNetworkTestResult | null>;
    readonly networkTesting: Ref<boolean>;
    readonly maintenance: ShallowRef<MaintenanceOverviewView | null>;
    readonly maintenanceLoading: Ref<boolean>;
    readonly pruneBusy: Ref<boolean>;
    readonly lastPruneResult: ShallowRef<MediaPruneResult | null>;
    readonly recommendationOverview: ShallowRef<RecommendationOverviewView | null>;
    readonly recommendationLoading: Ref<boolean>;
    readonly recomputing: Ref<boolean>;
    start(): Promise<void>;
    reload(): Promise<void>;
    setChannel(channel: Channel): void;
    setSortMode(mode: FeedSortMode): Promise<void>;
    toggleHideRead(): Promise<void>;
    shuffleFeed(): Promise<void>;
    setSearchQuery(query: string): void;
    open(card: FeedCard, origin: SourceRect | null): void;
    close(): void;
    mute(card: FeedCard): void;
    boost(card: FeedCard): Promise<void>;
    tuneFeedback(card: FeedCard, signal: "more" | "less", options: {readonly scope: FeedbackScope; readonly targetValue?: string}): void;
    addProfileTopic(topic: string): Promise<void>;
    reportImpressions(itemIds: ReadonlyArray<string>): void;
    reportReadingEvent(event: UserEventInput): void;
    loadRecommendationOverview(): Promise<void>;
    updateRecommendationConfig(patch: RecommendationConfigPatch): Promise<void>;
    recomputeRecommendation(force?: boolean): Promise<void>;
    deleteInterest(kind: InterestKind, key: string): Promise<void>;
    unmuteInterest(kind: InterestKind, key: string): Promise<void>;
    refreshWatchdog(): Promise<void>;
    resolve(ids: ReadonlyArray<string> | "all"): Promise<void>;
    /** 清掉已经结单的告警行。 */
    pruneTickets(): void;
    reloadVocab(): Promise<void>;
    loadChannels(): Promise<void>;
    reconnect(): Promise<void>;
    dismissRecovery(): void;
    reviewVocab(choice: VocabReviewChoice): Promise<void>;
    nextWord(): void;
    excerpt(quote: string, title: string, source: string): Promise<void>;
    pushToQq(card: FeedCard, ruleId?: string): Promise<void>;
    cancelPushChoice(): void;
    toggleAppearance(): void;
    setAppearance(next: CosmosAppearance): void;
    updatePreferences(patch: Partial<CosmosUiPreferences>): Promise<void>;
    resetPreferences(): Promise<void>;
    applyExternalPreferences(next: CosmosUiPreferences): void;
    openSettings(section?: SettingsSection, platform?: SettingsPlatform): Promise<void>;
    closeSettings(): void;
    setSettingsSection(section: SettingsSection): void;
    setSettingsPlatform(platform: SettingsPlatform): void;
    loadSettingsExtras(): Promise<void>;
    loadNetworkConfig(): Promise<void>;
    saveNetworkConfig(input: CosmosNetworkConfigUpdateInput): Promise<boolean>;
    testNetwork(input?: CosmosNetworkTestInput): Promise<CosmosNetworkTestResult | null>;
    loadMaintenance(): Promise<void>;
    pruneMediaCache(maxAgeDays?: number): Promise<MediaPruneResult | null>;
    memoryBackupUrl(format: "json" | "markdown"): string | null;
    openPanel(panel: SidePanelKind): Promise<void>;
    closePanel(): void;
    probeChannels(): Promise<void>;
    sync(): Promise<void>;
    probeRssUrl(url: string): Promise<RssProbeResult>;
    addRssSource(input: RssSourceInput): Promise<boolean>;
    updateRssSource(id: string, patch: {readonly name?: string; readonly enabled?: boolean; readonly intervalMinutes?: number}): Promise<void>;
    removeRssSource(id: string): Promise<void>;
    probeRssSource(id: string): Promise<void>;
    collectRssSource(id: string): Promise<void>;
    saveQqConnection(input: {readonly baseUrl?: string; readonly token?: string; readonly clearToken?: boolean}): Promise<void>;
    probeQqChannel(): Promise<void>;
    addQqGroup(input: {readonly alias: string; readonly groupId: string}): Promise<boolean>;
    updateQqGroup(id: string, patch: {readonly alias?: string; readonly enabled?: boolean}): Promise<void>;
    removeQqGroup(id: string): Promise<void>;
    pollQqGroup(id: string): Promise<void>;
    saveModelConnection(input: AgentModelConnection): Promise<boolean>;
    clearModelKey(): Promise<void>;
    addWatchdogRule(input: WatchdogRuleInput): Promise<boolean>;
    updateWatchdogRule(id: string, patch: Partial<WatchdogRuleInput>): Promise<void>;
    removeWatchdogRule(id: string): Promise<void>;
    saveEmailConfig(input: EmailConfigInput): Promise<boolean>;
    probeEmail(): Promise<EmailProbeView | null>;
    sendTestEmail(): Promise<boolean>;
    bilibiliQrCode(): Promise<BilibiliQrCodeView>;
    bilibiliPollQr(qrcodeKey: string): Promise<BilibiliQrPollView>;
    bilibiliUpdateConfig(patch: BilibiliConfigPatch): Promise<void>;
    bilibiliProbe(): Promise<void>;
    bilibiliCollect(): Promise<void>;
    bilibiliLogout(): Promise<void>;
    xSetCredentials(input: XCredentialsInput): Promise<void>;
    xUpdateConfig(patch: XConfigPatch): Promise<void>;
    xProbe(): Promise<void>;
    xCollect(): Promise<void>;
    xClearCredentials(): Promise<void>;
    dispose(): void;
}

function reason(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export function createWorkbench(deps: WorkbenchDeps): Workbench {
    const source = shallowRef<CosmosDataSource | null>(null);
    const phase = ref<LoadPhase>("loading");
    const failure = ref("");
    const channel = ref<Channel>("all");
    const sortMode = ref<FeedSortMode>("recommended");
    const hideRead = ref(false);
    const refreshSeed = ref(0);
    const feedLoading = ref(false);
    const searchQuery = ref("");
    const feed = shallowRef<ReadonlyArray<FeedCard>>([]);
    const muted = shallowRef<ReadonlySet<string>>(new Set());
    const systemDark = ref<boolean>(deps.preferences?.systemDark?.() ?? false);
    const preferences = shallowRef<CosmosUiPreferences>(normalizeCosmosPreferences(deps.preferences?.initial ?? DEFAULT_COSMOS_UI_PREFERENCES));
    const appearance = computed<CosmosAppearance>(() => resolveEffectiveAppearance(preferences.value.appearanceMode, systemDark.value));
    const themeId = computed<CosmosThemeId>(() => resolveActiveThemeId(preferences.value, systemDark.value));
    const offline = ref(deps.connection.state() === "offline");
    const watchdog = shallowRef<WatchdogStatusView | null>(null);
    const tickets = shallowRef<ReadonlyArray<Ticket>>([]);
    const recovery = ref<RecoveryPhase>("hidden");
    const recoveryReason = ref("");
    const vocab = shallowRef<VocabTodayView | null>(null);
    const vocabIndex = ref(0);
    const vocabFlipped = ref(false);
    const vocabSaved = ref("");
    const vocabBusy = ref(false);
    const reading = shallowRef<ReadingRequest | null>(null);
    const pushing = shallowRef<ReadonlySet<string>>(new Set());
    const pushChoice = shallowRef<PushChoice | null>(null);
    const panel = ref<SidePanelKind | null>(null);
    const viewMode = ref<WorkbenchViewMode>("home");
    const settingsSection = ref<SettingsSection>("channels");
    const settingsPlatform = ref<SettingsPlatform>("bilibili");
    const onboardingOpen = ref(false);
    const syncing = ref(false);
    const channels = shallowRef<ChannelsSnapshot | null>(null);
    const channelsFailure = ref("");
    const probes = shallowRef<Readonly<Record<string, ProbeState>>>({});
    const modelConnection = shallowRef<AgentModelConnectionView | null>(null);
    const watchdogRules = shallowRef<ReadonlyArray<WatchdogRuleView> | null>(null);
    const emailConfig = shallowRef<EmailConfigView | null>(null);
    const emailProbe = shallowRef<EmailProbeView | null>(null);
    const profileDomains = shallowRef<ReadonlyArray<string>>([]);
    const profileMicroApps = shallowRef<ReadonlyArray<string>>([]);
    const networkConfig = shallowRef<CosmosNetworkConfigView | null>(null);
    const networkTest = shallowRef<CosmosNetworkTestResult | null>(null);
    const networkTesting = ref(false);
    const maintenance = shallowRef<MaintenanceOverviewView | null>(null);
    const maintenanceLoading = ref(false);
    const pruneBusy = ref(false);
    const lastPruneResult = shallowRef<MediaPruneResult | null>(null);
    const recommendationOverview = shallowRef<RecommendationOverviewView | null>(null);
    const recommendationLoading = ref(false);
    const recomputing = ref(false);
    const sentImpressions = new Set<string>();

    const applyPrefs = (next: CosmosUiPreferences): void => {
        if (deps.preferences?.apply !== undefined) {
            deps.preferences.apply(next, systemDark.value);
        } else {
            deps.applyAppearance(resolveEffectiveAppearance(next.appearanceMode, systemDark.value));
        }
    };

    const unsubscribeSystemDark = deps.preferences?.onSystemDarkChange?.((dark) => {
        systemDark.value = dark;
        applyPrefs(preferences.value);
    }) ?? (() => {});

    function matchesSearch(card: FeedCard, keyword: string): boolean {
        const haystacks: string[] = [feedCardTitle(card)];
        switch (card.kind) {
            case "deep_article":
                if (card.summary) haystacks.push(card.summary);
                haystacks.push(card.sourceName);
                if (card.authorName) haystacks.push(card.authorName);
                if (card.authorHandle) haystacks.push(card.authorHandle);
                haystacks.push(...card.reasons);
                break;
            case "interactive_brief":
                haystacks.push(card.summary);
                break;
            case "qq_topic":
                haystacks.push(card.summary, card.term, ...card.groups);
                break;
            case "vocab_app":
                haystacks.push(...card.preview);
                break;
        }
        return haystacks.some((part) => part.toLowerCase().includes(keyword));
    }

    const allCards = computed(() => feed.value.filter((card) => !muted.value.has(feedCardKey(card))));
    const cards = computed(() => {
        const scoped = channel.value === "all" ? allCards.value : allCards.value.filter((card) => card.kind === channel.value);
        const keyword = searchQuery.value.trim().toLowerCase();
        return keyword === "" ? scoped : scoped.filter((card) => matchesSearch(card, keyword));
    });
    const counts = computed(() => {
        const result: Record<Channel, number> = {all: allCards.value.length, deep_article: 0, interactive_brief: 0, qq_topic: 0, vocab_app: 0};
        for (const card of allCards.value) result[card.kind] += 1;
        return result;
    });

    /** 还开着的撤销条的到点计时。 */
    const undoTimers = new Set<() => void>();
    /** 首页读取按发起顺序编号；回来得晚的旧读取不盖掉已经应用的新结果，新读取失败时旧读取仍然算数。 */
    let issuedFeed = 0;
    let appliedFeed = 0;
    function applyFeed(feedId: number, view: {readonly cards: ReadonlyArray<FeedCard>}): void {
        if (feedId <= appliedFeed || disposed) return;
        appliedFeed = feedId;
        feed.value = view.cards;
    }
    let unwatch = (): void => {};
    let latestLoad = 0;
    let disposed = false;

    const unsubscribeConnection = deps.connection.onChange((state) => {
        offline.value = state === "offline";
    });

    function fail(key: Parameters<typeof cosmosRef>[0], error: unknown): void {
        deps.notifications.notify({tone: "danger", message: cosmosRef(key, {reason: reason(error)})});
    }

    let watchdogStale = false;
    let watchdogRefresh: Promise<void> | null = null;
    let qqDown = false;

    /** 推送和手动刷新会叠在一起：一次只读一轮，读的途中又有人要就再读一轮，旧结果盖不掉新的。 */
    function refreshWatchdog(): Promise<void> {
        watchdogStale = true;
        watchdogRefresh ??= (async () => {
            try {
                while (watchdogStale) {
                    watchdogStale = false;
                    await readWatchdog();
                }
            } finally {
                watchdogRefresh = null;
            }
        })();
        return watchdogRefresh;
    }

    async function readWatchdog(): Promise<void> {
        const current = source.value;
        if (current === null) return;
        try {
            const snapshot = await current.watchdog();
            watchdog.value = snapshot.status;
            const open = new Set(snapshot.alerts.map((alert) => alert.id));
            // 刚结掉的单子留在列表里淡显，下次打开面板前不让它凭空消失。
            tickets.value = [
                ...snapshot.alerts.map((alert) => ({alert, resolved: false})),
                ...tickets.value.filter((ticket) => ticket.resolved && !open.has(ticket.alert.id)),
            ];
            const down = snapshot.status?.channels.some((entry) => entry.id === "qq" && entry.status === "degraded") === true;
            // 只在“通、断”变化时动提示条：关掉过的同一次断连不再弹；重连进行中由 reconnect 收尾。
            if (down !== qqDown && recovery.value !== "reconnecting") recovery.value = down ? "down" : "hidden";
            qqDown = down;
        } catch {
            // 值守状态读不到不挡首页；胶囊停在上一次的样子
        }
    }

    async function loadVocab(current: CosmosDataSource, loadId: number): Promise<void> {
        try {
            const today = await current.vocab();
            if (loadId !== latestLoad) return;
            vocab.value = today;
            if (vocabIndex.value >= today.cards.length) vocabIndex.value = 0;
        } catch {
            if (loadId === latestLoad) vocab.value = null;
        }
    }

    async function loadChannels(): Promise<void> {
        const current = source.value;
        if (current === null) return;
        channelsFailure.value = "";
        try {
            channels.value = await current.channels();
        } catch (error) {
            channelsFailure.value = reason(error);
        }
    }

    async function loadNetworkConfig(): Promise<void> {
        const current = source.value;
        if (current?.getNetworkConfig === undefined) return;
        try {
            networkConfig.value = await current.getNetworkConfig();
        } catch {
            // 网络配置接口未就绪时不阻塞其它设置项
        }
    }

    async function loadMaintenance(): Promise<void> {
        const current = source.value;
        if (current?.getMaintenanceOverview === undefined) return;
        maintenanceLoading.value = true;
        try {
            maintenance.value = await current.getMaintenanceOverview();
        } catch {
            // 维护统计读取失败时不阻塞页面
        } finally {
            maintenanceLoading.value = false;
        }
    }

    async function loadRecommendationOverview(): Promise<void> {
        const current = source.value;
        if (current?.getRecommendationOverview === undefined) return;
        recommendationLoading.value = true;
        try {
            recommendationOverview.value = await current.getRecommendationOverview();
        } catch {
            // 推荐概览读取失败时不阻塞其它设置页
        } finally {
            recommendationLoading.value = false;
        }
    }

    async function loadSettingsExtras(): Promise<void> {
        const current = source.value;
        const tasks: Array<Promise<void>> = [];
        if (current?.getModelConnection !== undefined) {
            tasks.push(current.getModelConnection().then((value) => {
                modelConnection.value = value;
            }).catch(() => undefined));
        }
        if (current?.listWatchdogRules !== undefined) {
            tasks.push(current.listWatchdogRules().then((value) => {
                watchdogRules.value = value;
            }).catch(() => undefined));
        }
        if (current?.getEmailConfig !== undefined) {
            tasks.push(current.getEmailConfig().then((value) => {
                emailConfig.value = value;
            }).catch(() => undefined));
        }
        tasks.push(loadNetworkConfig());
        tasks.push(loadMaintenance());
        tasks.push(loadRecommendationOverview());
        tasks.push(deps.services.onboardingStatus().then((status) => {
            profileDomains.value = status.profile.domains;
            profileMicroApps.value = status.profile.microApps;
        }).catch(() => undefined));
        await Promise.all(tasks);
    }

    async function load(): Promise<void> {
        const loadId = ++latestLoad;
        phase.value = "loading";
        try {
            let current = source.value;
            if (current === null) {
                current = await deps.loadSource();
                if (disposed || loadId !== latestLoad) return;
                source.value = current;
                unwatch = current.watch(() => void refreshWatchdog());
                // 数据源没就绪时就打开了设置中心
                if (viewMode.value === "settings") {
                    void loadChannels();
                    void loadSettingsExtras();
                }
            }
            const feedId = ++issuedFeed;
            const view = await current.feed({mode: sortMode.value, hideRead: hideRead.value, refreshSeed: refreshSeed.value});
            if (loadId !== latestLoad) return;
            await Promise.all([loadVocab(current, loadId), refreshWatchdog()]);
            if (loadId !== latestLoad) return;
            applyFeed(feedId, view);
            phase.value = "ready";
        } catch (error) {
            if (loadId !== latestLoad) return;
            failure.value = reason(error);
            phase.value = "failed";
        }
    }

    function unmute(key: string): void {
        const next = new Set(muted.value);
        next.delete(key);
        muted.value = next;
    }

    async function refreshFeed(current: CosmosDataSource): Promise<void> {
        const feedId = ++issuedFeed;
        feedLoading.value = true;
        try {
            applyFeed(feedId, await current.feed({mode: sortMode.value, hideRead: hideRead.value, refreshSeed: refreshSeed.value}));
        } finally {
            feedLoading.value = false;
        }
    }

    function markItemReadLocally(itemId: string): void {
        let changed = false;
        const next = feed.value.map((card) => {
            if (card.kind === "deep_article" && card.itemId === itemId && card.isRead !== true) {
                changed = true;
                return {...card, isRead: true};
            }
            return card;
        });
        if (changed) {
            feed.value = hideRead.value
                ? next.filter((card) => !(card.kind === "deep_article" && card.itemId === itemId))
                : next;
        }
    }

    /** 向后端撤回一次“少看”。撤不掉时把卡片重新收起（后端仍记着它），提示里可以重试。 */
    async function retract(current: CosmosDataSource, key: string, revert: () => Promise<void>): Promise<void> {
        try {
            await revert();
        } catch (error) {
            muted.value = new Set([...muted.value, key]);
            const toast = deps.notifications.notify({
                tone: "danger",
                message: cosmosRef("toast.undoFailed", {reason: reason(error)}),
                // 不处理就一直留着：它消失后，这张卡没有别的入口能撤回。
                duration: 0,
                action: {
                    label: cosmosRef("toast.retry"),
                    run: () => {
                        deps.notifications.remove(toast);
                        unmute(key);
                        void retract(current, key, revert);
                    },
                },
            });
            return;
        }
        // 排序权重在撤回时就恢复了；期间同步过的首页里可能没有这张卡，重读一次。读不到不算撤销失败。
        await refreshFeed(current).catch((error: unknown) => fail("toast.undoRefreshFailed", error));
    }

    /**
     * 复制分享文字。推送请求回来后才复制时，有的浏览器认为已经不在点击手势里而拒绝；
     * 失败提示上的按钮给一次新的手势。
     */
    async function copyShareText(card: FeedCard, copied: "toast.copied" | "toast.pushCopied"): Promise<void> {
        const summary = card.kind === "vocab_app" ? "" : card.summary ?? "";
        try {
            await deps.copyText([feedCardTitle(card), summary].filter((line) => line !== "").join("\n"));
            deps.notifications.notify({tone: "info", message: cosmosRef(copied)});
        } catch {
            const toast = deps.notifications.notify({
                tone: "danger",
                message: cosmosRef("toast.copyFailed"),
                action: {
                    label: cosmosRef("toast.copyText"),
                    run: () => {
                        deps.notifications.remove(toast);
                        void copyShareText(card, copied);
                    },
                },
            });
        }
    }

    function reportPush(card: FeedCard, outcome: Extract<PushOutcome, {kind: "answered"}>): void {
        const target = outcome.target;
        if (outcome.status === "sent") {
            deps.notifications.notify({tone: "success", message: cosmosRef("toast.pushed", {target})});
        } else if (outcome.status === "duplicate") {
            deps.notifications.notify({tone: "info", message: cosmosRef("toast.pushDuplicate", {target})});
        } else if (outcome.errorCode === "cooldown") {
            deps.notifications.notify({tone: "warning", message: cosmosRef("toast.pushCooldown", {target})});
        } else {
            const code = outcome.errorCode ?? "unknown";
            const toast = deps.notifications.notify({
                tone: "danger",
                // 超时不等于没发出去：请求可能已经到了 LLBot
                message: code === "timeout" ? cosmosRef("toast.pushTimeout", {target})
                    : code === "network" ? cosmosRef("toast.pushUnreachable", {target})
                    : code === "auth" ? cosmosRef("toast.pushAuth", {target})
                    : cosmosRef("toast.pushRejected", {target, code}),
                action: {
                    label: cosmosRef("toast.copyText"),
                    run: () => {
                        deps.notifications.remove(toast);
                        void copyShareText(card, "toast.copied");
                    },
                },
            });
        }
    }

    return {
        services: deps.services,
        memory: deps.memory,
        memoryEditor: createMemoryEditor(deps.memory),
        notifications: deps.notifications,
        research: createResearchSession(deps.services),
        source,
        phase,
        failure,
        channel,
        sortMode,
        hideRead,
        refreshSeed,
        feedLoading,
        searchQuery,
        cards,
        allCards,
        counts,
        preferences,
        appearance,
        themeId,
        offline,
        watchdog,
        tickets,
        recovery,
        recoveryReason,
        vocab,
        vocabIndex,
        vocabFlipped,
        vocabSaved,
        vocabBusy,
        reading,
        pushing,
        pushChoice,
        panel,
        viewMode,
        settingsSection,
        settingsPlatform,
        onboardingOpen,
        syncing,
        channels,
        channelsFailure,
        probes,
        modelConnection,
        watchdogRules,
        emailConfig,
        emailProbe,
        profileDomains,
        profileMicroApps,
        networkConfig,
        networkTest,
        networkTesting,
        maintenance,
        maintenanceLoading,
        pruneBusy,
        lastPruneResult,
        recommendationOverview,
        recommendationLoading,
        recomputing,
        loadChannels,
        loadSettingsExtras,
        loadNetworkConfig,
        loadMaintenance,
        loadRecommendationOverview,
        async reloadVocab() {
            if (source.value !== null) await loadVocab(source.value, latestLoad);
        },
        pruneTickets() {
            tickets.value = tickets.value.filter((ticket) => !ticket.resolved);
        },
        start: load,
        reload: load,
        setChannel(next) {
            channel.value = next;
        },
        async setSortMode(next) {
            if (sortMode.value === next) return;
            sortMode.value = next;
            const current = source.value;
            if (current === null) return;
            try {
                await refreshFeed(current);
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async toggleHideRead() {
            hideRead.value = !hideRead.value;
            const current = source.value;
            if (current === null) return;
            try {
                await refreshFeed(current);
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async shuffleFeed() {
            refreshSeed.value += 1;
            sentImpressions.clear();
            const current = source.value;
            if (current === null) return;
            try {
                await refreshFeed(current);
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        setSearchQuery(next) {
            searchQuery.value = next;
        },
        open(card, origin) {
            pushChoice.value = null;
            reading.value = {card, origin};
        },
        close() {
            pushChoice.value = null;
            reading.value = null;
        },
        mute(card) {
            const current = source.value;
            if (current === null || !current.canRate(card)) return;
            const key = feedCardKey(card);
            // 弹层里对已经收起的内容再点一次不再记一条：撤销只撤得掉最后那条。
            if (muted.value.has(key)) return;
            muted.value = new Set([...muted.value, key]);
            const recorded = current.rate(card, "less");
            let undone = false;
            // 提示不自己计时：它在悬停时会暂停倒数，撤销窗口不会。到点由这里一起收走。
            const toast = deps.notifications.notify({
                tone: "neutral",
                message: cosmosRef("toast.muted"),
                duration: 0,
                action: {
                    label: cosmosRef("toast.undo"),
                    run: () => {
                        if (undone) return;
                        undone = true;
                        close();
                        unmute(key);
                        // 记录请求还在路上时先等它：撤回要带它返回的 id。它失败了就没有东西可撤。
                        void recorded.then((revert) => retract(current, key, revert), () => undefined);
                    },
                },
            });
            const cancel = deps.clock.schedule(() => close(), MUTE_UNDO_MS);
            undoTimers.add(cancel);
            function close(): void {
                cancel();
                undoTimers.delete(cancel);
                deps.notifications.remove(toast);
            }
            recorded.catch((error: unknown) => {
                if (undone) return;
                close();
                unmute(key);
                fail("toast.feedbackFailed", error);
            });
        },
        async boost(card) {
            const current = source.value;
            if (current === null || !current.canRate(card)) return;
            try {
                await current.rate(card, "more");
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.boosted")});
            } catch (error) {
                fail("toast.feedbackFailed", error);
            }
        },
        tuneFeedback(card, signal, options) {
            const current = source.value;
            if (current === null || !current.canRate(card)) return;
            if (signal === "more") {
                void current.rate(card, "more", options).then(
                    () => {
                        deps.notifications.notify({tone: "success", message: cosmosRef("toast.boosted")});
                        void refreshFeed(current).catch(() => undefined);
                    },
                    (error: unknown) => fail("toast.feedbackFailed", error),
                );
                return;
            }
            const key = feedCardKey(card);
            muted.value = new Set([...muted.value, key]);
            const recorded = current.rate(card, "less", options);
            let undone = false;
            const toast = deps.notifications.notify({
                tone: "neutral",
                message: cosmosRef("toast.muted"),
                duration: 0,
                action: {
                    label: cosmosRef("toast.undo"),
                    run: () => {
                        if (undone) return;
                        undone = true;
                        close();
                        unmute(key);
                        void recorded.then((revert) => retract(current, key, revert), () => undefined);
                    },
                },
            });
            const cancel = deps.clock.schedule(() => close(), MUTE_UNDO_MS);
            undoTimers.add(cancel);
            function close(): void {
                cancel();
                undoTimers.delete(cancel);
                deps.notifications.remove(toast);
            }
            recorded.then(
                () => {
                    if (!undone && options.scope !== "item") {
                        void refreshFeed(current).catch(() => undefined);
                    }
                },
                (error: unknown) => {
                    if (undone) return;
                    close();
                    unmute(key);
                    fail("toast.feedbackFailed", error);
                },
            );
        },
        async addProfileTopic(topic) {
            const current = source.value;
            if (current === null || current.addProfileTopic === undefined) return;
            try {
                const res = await current.addProfileTopic(topic);
                profileDomains.value = res.domains;
                deps.notifications.notify({
                    tone: "success",
                    message: cosmosRef(res.added ? "toast.topicAddedProfile" : "toast.topicExistsProfile", {topic}),
                });
                await refreshFeed(current).catch(() => undefined);
            } catch (error) {
                fail("toast.feedbackFailed", error);
            }
        },
        reportImpressions(itemIds) {
            const current = source.value;
            if (current?.recordEvents === undefined) return;
            const fresh = itemIds.filter((id) => !sentImpressions.has(id));
            if (fresh.length === 0) return;
            for (const id of fresh) sentImpressions.add(id);
            void current.recordEvents(fresh.map((itemId) => ({itemId, eventType: "impression"}))).catch(() => undefined);
        },
        reportReadingEvent(event) {
            const current = source.value;
            if (
                (event.eventType === "read_progress" && ((event.scrollRatio ?? 0) >= 0.6 || (event.dwellMs ?? 0) >= 45_000))
                || event.eventType === "bookmark"
                || event.eventType === "excerpt"
            ) {
                markItemReadLocally(event.itemId);
            }
            if (current?.recordEvents === undefined) return;
            void current.recordEvents([event]).catch(() => undefined);
        },
        async updateRecommendationConfig(patch) {
            const current = source.value;
            if (current?.updateRecommendationConfig === undefined) return;
            try {
                const config = await current.updateRecommendationConfig(patch);
                if (recommendationOverview.value !== null) {
                    recommendationOverview.value = {...recommendationOverview.value, config};
                }
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                await refreshFeed(current).catch(() => undefined);
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async recomputeRecommendation(force = false) {
            const current = source.value;
            if (current?.recomputeRecommendation === undefined || recomputing.value) return;
            recomputing.value = true;
            try {
                await current.recomputeRecommendation(force);
                await loadRecommendationOverview();
                await refreshFeed(current).catch(() => undefined);
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.recomputed")});
            } catch (error) {
                fail("toast.syncFailed", error);
            } finally {
                recomputing.value = false;
            }
        },
        async deleteInterest(kind, key) {
            const current = source.value;
            if (current?.deleteInterest === undefined) return;
            try {
                await current.deleteInterest(kind, key);
                await loadRecommendationOverview();
                await refreshFeed(current).catch(() => undefined);
                deps.notifications.notify({tone: "info", message: cosmosRef("toast.interestDeleted")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async unmuteInterest(kind, key) {
            const current = source.value;
            if (current?.unmuteInterest === undefined) return;
            try {
                await current.unmuteInterest(kind, key);
                await loadRecommendationOverview();
                await refreshFeed(current).catch(() => undefined);
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.interestRestored")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        refreshWatchdog,
        async resolve(ids) {
            const current = source.value;
            if (current === null || ids.length === 0) return;
            try {
                await current.resolveAlerts(ids);
            } catch (error) {
                fail("toast.resolveFailed", error);
                return;
            }
            tickets.value = tickets.value.map((ticket) => (ids === "all" || ids.includes(ticket.alert.id) ? {...ticket, resolved: true} : ticket));
            await refreshWatchdog();
        },
        async reconnect() {
            const current = source.value;
            if (current === null || recovery.value === "reconnecting") return;
            recovery.value = "reconnecting";
            try {
                const outcome = await current.reconnectQq();
                if (!outcome.ok) {
                    recoveryReason.value = outcome.message;
                    recovery.value = "failed";
                    return;
                }
                await refreshWatchdog();
                const still = watchdog.value?.channels.find((entry) => entry.id === "qq" && entry.status === "degraded");
                recoveryReason.value = still?.detail ?? "";
                recovery.value = still === undefined ? "recovered" : "failed";
            } catch (error) {
                recoveryReason.value = reason(error);
                recovery.value = "failed";
            }
        },
        dismissRecovery() {
            recovery.value = "hidden";
        },
        async reviewVocab(choice) {
            const current = source.value;
            const today = vocab.value;
            const card = today?.cards[vocabIndex.value];
            if (current === null || today === null || card === undefined || vocabBusy.value) return;
            vocabBusy.value = true;
            try {
                const result = await current.reviewVocab(card, choice);
                const masteredNow = result.mastered && card.level < 5 ? 1 : 0;
                vocab.value = {
                    ...today,
                    masteredCount: today.masteredCount + masteredNow,
                    cards: today.cards.map((entry) => (entry.term === card.term ? {...entry, level: result.level, isNew: false} : entry)),
                };
                vocabSaved.value = card.term;
            } catch (error) {
                fail("toast.syncFailed", error);
            } finally {
                vocabBusy.value = false;
            }
        },
        nextWord() {
            const total = vocab.value?.cards.length ?? 0;
            if (total === 0) return;
            vocabIndex.value = (vocabIndex.value + 1) % total;
            vocabFlipped.value = false;
            vocabSaved.value = "";
        },
        async excerpt(quote, title, sourceName) {
            try {
                await appendExcerpt(deps.memory, {quote, title, source: sourceName}, deps.clock.now());
                const activeCard = reading.value?.card;
                if (activeCard?.kind === "deep_article") {
                    this.reportReadingEvent({itemId: activeCard.itemId, eventType: "excerpt"});
                }
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.excerpted")});
            } catch (error) {
                fail("toast.excerptFailed", error);
            }
        },
        async pushToQq(card, ruleId) {
            const current = source.value;
            const key = feedCardKey(card);
            if (current === null || pushing.value.has(key)) return;
            pushChoice.value = null;
            pushing.value = new Set([...pushing.value, key]);
            try {
                const outcome = await current.push(card, ruleId);
                if (outcome.kind === "answered") {
                    reportPush(card, outcome);
                } else if (outcome.kind === "choose") {
                    // 弹层已经关掉或换了一条：不替别的内容弹目标菜单
                    if (reading.value !== null && feedCardKey(reading.value.card) === key) pushChoice.value = {key, targets: outcome.targets};
                } else {
                    await copyShareText(card, "toast.pushCopied");
                }
            } catch (error) {
                fail("toast.pushFailed", error);
            } finally {
                const rest = new Set(pushing.value);
                rest.delete(key);
                pushing.value = rest;
            }
        },
        cancelPushChoice() {
            pushChoice.value = null;
        },
        toggleAppearance() {
            const nextMode = appearance.value === "light" ? "dark" : "light";
            void this.updatePreferences({appearanceMode: nextMode});
        },
        setAppearance(next) {
            void this.updatePreferences({appearanceMode: next});
        },
        async updatePreferences(patch) {
            const next = normalizeCosmosPreferences({...preferences.value, ...patch});
            preferences.value = next;
            applyPrefs(next);
            if (deps.preferences?.save !== undefined) {
                try {
                    await deps.preferences.save(next);
                } catch (error) {
                    fail("toast.syncFailed", error);
                }
            }
        },
        async resetPreferences() {
            await this.updatePreferences(DEFAULT_COSMOS_UI_PREFERENCES);
        },
        applyExternalPreferences(next) {
            const normalized = normalizeCosmosPreferences(next);
            preferences.value = normalized;
            applyPrefs(normalized);
        },
        async saveNetworkConfig(input) {
            const current = source.value;
            if (current === null || current.saveNetworkConfig === undefined) return false;
            try {
                networkConfig.value = await current.saveNetworkConfig(input);
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async testNetwork(input) {
            const current = source.value;
            if (current === null || current.testNetwork === undefined || networkTesting.value) return null;
            networkTesting.value = true;
            try {
                const res = await current.testNetwork(input);
                networkTest.value = res;
                return res;
            } catch (error) {
                fail("toast.syncFailed", error);
                return null;
            } finally {
                networkTesting.value = false;
            }
        },
        async pruneMediaCache(maxAgeDays = 30) {
            const current = source.value;
            if (current === null || current.pruneMediaCache === undefined || pruneBusy.value) return null;
            pruneBusy.value = true;
            try {
                const res = await current.pruneMediaCache(maxAgeDays);
                lastPruneResult.value = res;
                await loadMaintenance();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return res;
            } catch (error) {
                fail("toast.syncFailed", error);
                return null;
            } finally {
                pruneBusy.value = false;
            }
        },
        memoryBackupUrl(format) {
            return source.value?.exportMemoryBackupUrl?.(format) ?? null;
        },
        async openSettings(section = "channels", platform) {
            panel.value = null;
            viewMode.value = "settings";
            settingsSection.value = section;
            if (platform !== undefined) settingsPlatform.value = platform;
            await Promise.all([loadChannels(), loadSettingsExtras()]);
        },
        closeSettings() {
            viewMode.value = "home";
        },
        setSettingsSection(section) {
            settingsSection.value = section;
        },
        setSettingsPlatform(platform) {
            settingsPlatform.value = platform;
        },
        async openPanel(next) {
            if (next === "channels") {
                await this.openSettings("channels", "bilibili");
                return;
            }
            panel.value = next;
        },
        closePanel() {
            panel.value = null;
        },
        async probeRssUrl(url) {
            const current = source.value;
            if (current === null || current.probeRssUrl === undefined) throw new Error("RSS 探测接口未安装");
            return current.probeRssUrl({url});
        },
        async addRssSource(input) {
            const current = source.value;
            if (current === null || current.addRssSource === undefined) return false;
            try {
                await current.addRssSource(input);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async updateRssSource(id, patch) {
            const current = source.value;
            if (current === null || current.updateRssSource === undefined) return;
            try {
                await current.updateRssSource(id, patch);
                await loadChannels();
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async removeRssSource(id) {
            const current = source.value;
            if (current === null || current.removeRssSource === undefined) return;
            try {
                await current.removeRssSource(id);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify({tone: "info", message: cosmosRef("toast.saved")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async probeRssSource(id) {
            const current = source.value;
            if (current === null) return;
            probes.value = {...probes.value, [id]: {phase: "probing"}};
            try {
                const outcome = await current.probeRss(id);
                probes.value = {...probes.value, [id]: {phase: "done", outcome}};
            } catch (error) {
                probes.value = {...probes.value, [id]: {phase: "done", outcome: {ok: false, latencyMs: 0, message: reason(error)}}};
            }
        },
        async collectRssSource(id) {
            const current = source.value;
            if (current === null || current.collectRssSource === undefined) return;
            try {
                const res = await current.collectRssSource(id);
                await refreshFeed(current);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify(res.status === "failed"
                    ? {tone: "warning", message: cosmosRef("toast.syncFailed", {reason: res.reason ?? res.status})}
                    : {tone: "success", message: cosmosRef("toast.synced")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async saveQqConnection(input) {
            const current = source.value;
            if (current === null || current.saveQqConnection === undefined) return;
            try {
                const updated = await current.saveQqConnection(input);
                if (channels.value !== null) channels.value = {...channels.value, qqConnection: updated};
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async probeQqChannel() {
            const current = source.value;
            if (current === null) return;
            probes.value = {...probes.value, qq: {phase: "probing"}};
            try {
                const outcome = await current.probeQq();
                probes.value = {...probes.value, qq: {phase: "done", outcome}};
            } catch (error) {
                probes.value = {...probes.value, qq: {phase: "done", outcome: {ok: false, latencyMs: 0, message: reason(error)}}};
            }
            await refreshWatchdog();
        },
        async addQqGroup(input) {
            const current = source.value;
            if (current === null || current.addQqGroup === undefined) return false;
            try {
                await current.addQqGroup(input);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async updateQqGroup(id, patch) {
            const current = source.value;
            if (current === null || current.updateQqGroup === undefined) return;
            try {
                await current.updateQqGroup(id, patch);
                await loadChannels();
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async removeQqGroup(id) {
            const current = source.value;
            if (current === null || current.removeQqGroup === undefined) return;
            try {
                await current.removeQqGroup(id);
                await loadChannels();
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async pollQqGroup(id) {
            const current = source.value;
            if (current === null || current.pollQqGroup === undefined) return;
            try {
                await current.pollQqGroup(id);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.synced")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async saveModelConnection(input) {
            const current = source.value;
            if (current === null || current.saveModelConnection === undefined) return false;
            try {
                modelConnection.value = await current.saveModelConnection(input);
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async clearModelKey() {
            const current = source.value;
            if (current === null || current.clearModelKey === undefined) return;
            try {
                modelConnection.value = await current.clearModelKey();
                deps.notifications.notify({tone: "info", message: cosmosRef("toast.saved")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async addWatchdogRule(input) {
            const current = source.value;
            if (current === null || current.addWatchdogRule === undefined) return false;
            try {
                await current.addWatchdogRule(input);
                watchdogRules.value = await current.listWatchdogRules?.() ?? watchdogRules.value;
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async updateWatchdogRule(id, patch) {
            const current = source.value;
            if (current === null || current.updateWatchdogRule === undefined) return;
            try {
                await current.updateWatchdogRule(id, patch);
                watchdogRules.value = await current.listWatchdogRules?.() ?? watchdogRules.value;
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async removeWatchdogRule(id) {
            const current = source.value;
            if (current === null || current.removeWatchdogRule === undefined) return;
            try {
                await current.removeWatchdogRule(id);
                watchdogRules.value = await current.listWatchdogRules?.() ?? watchdogRules.value;
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async saveEmailConfig(input) {
            const current = source.value;
            if (current === null || current.saveEmailConfig === undefined) return false;
            try {
                emailConfig.value = await current.saveEmailConfig(input);
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
                return true;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async probeEmail() {
            const current = source.value;
            if (current === null || current.probeEmail === undefined) return null;
            try {
                const res = await current.probeEmail();
                emailProbe.value = res;
                return res;
            } catch (error) {
                fail("toast.syncFailed", error);
                return null;
            }
        },
        async sendTestEmail() {
            const current = source.value;
            if (current === null || current.sendTestEmail === undefined) return false;
            try {
                const res = await current.sendTestEmail();
                deps.notifications.notify(res.ok
                    ? {tone: "success", message: cosmosRef("toast.saved")}
                    : {tone: "warning", message: cosmosRef("toast.syncFailed", {reason: res.code ?? "failed"})});
                return res.ok;
            } catch (error) {
                fail("toast.syncFailed", error);
                return false;
            }
        },
        async probeChannels() {
            const current = source.value;
            const snapshot = channels.value;
            if (current === null || snapshot === null) return;
            const targets: Array<{key: string; run: () => Promise<ProbeOutcome>}> = [
                ...(snapshot.qqConnection === null ? [] : [{key: "qq", run: () => current.probeQq()}]),
                ...(snapshot.rss ?? []).map((entry) => ({key: entry.id, run: () => current.probeRss(entry.id)})),
                ...(snapshot.bilibili !== null && snapshot.bilibili.loggedIn && current.bilibiliProbe !== undefined
                    ? [{key: "bilibili", run: () => current.bilibiliProbe!()}]
                    : []),
                ...(snapshot.x !== null && snapshot.x.configured && current.xProbe !== undefined
                    ? [{key: "x", run: () => current.xProbe!()}]
                    : []),
            ];
            probes.value = Object.fromEntries(targets.map((target) => [target.key, {phase: "probing"} as const]));
            await Promise.all(targets.map(async (target) => {
                let outcome: ProbeOutcome;
                try {
                    outcome = await target.run();
                } catch (error) {
                    outcome = {ok: false, latencyMs: 0, message: reason(error)};
                }
                probes.value = {...probes.value, [target.key]: {phase: "done", outcome}};
            }));
            await refreshWatchdog();
        },
        async bilibiliQrCode() {
            const current = source.value;
            if (current === null || current.bilibiliQrCode === undefined) throw new Error("B 站渠道未安装");
            return current.bilibiliQrCode();
        },
        async bilibiliPollQr(qrcodeKey) {
            const current = source.value;
            if (current === null || current.bilibiliPollQr === undefined) throw new Error("B 站渠道未安装");
            const res = await current.bilibiliPollQr(qrcodeKey);
            if (res.status === "confirmed") {
                await loadChannels();
                await refreshWatchdog();
            }
            return res;
        },
        async bilibiliUpdateConfig(patch) {
            const current = source.value;
            if (current === null || current.bilibiliUpdateConfig === undefined) return;
            try {
                const updated = await current.bilibiliUpdateConfig(patch);
                if (channels.value !== null) channels.value = {...channels.value, bilibili: updated};
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async bilibiliProbe() {
            const current = source.value;
            if (current === null || current.bilibiliProbe === undefined) return;
            probes.value = {...probes.value, bilibili: {phase: "probing"}};
            try {
                const outcome = await current.bilibiliProbe();
                probes.value = {...probes.value, bilibili: {phase: "done", outcome}};
                await loadChannels();
            } catch (error) {
                probes.value = {...probes.value, bilibili: {phase: "done", outcome: {ok: false, latencyMs: 0, message: reason(error)}}};
            }
            await refreshWatchdog();
        },
        async bilibiliCollect() {
            const current = source.value;
            if (current === null || current.bilibiliCollect === undefined) return;
            try {
                const res = await current.bilibiliCollect();
                await refreshFeed(current);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify(res.status === "succeeded"
                    ? {tone: "success", message: cosmosRef("toast.synced")}
                    : {tone: "warning", message: cosmosRef("toast.syncFailed", {reason: res.reason ?? res.status})});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async bilibiliLogout() {
            const current = source.value;
            if (current === null || current.bilibiliLogout === undefined) return;
            try {
                await current.bilibiliLogout();
                await loadChannels();
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async xSetCredentials(input) {
            const current = source.value;
            if (current === null || current.xSetCredentials === undefined) return;
            try {
                const updated = await current.xSetCredentials(input);
                if (channels.value !== null) channels.value = {...channels.value, x: updated};
                await refreshWatchdog();
                deps.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async xUpdateConfig(patch) {
            const current = source.value;
            if (current === null || current.xUpdateConfig === undefined) return;
            try {
                const updated = await current.xUpdateConfig(patch);
                if (channels.value !== null) channels.value = {...channels.value, x: updated};
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async xProbe() {
            const current = source.value;
            if (current === null || current.xProbe === undefined) return;
            probes.value = {...probes.value, x: {phase: "probing"}};
            try {
                const outcome = await current.xProbe();
                probes.value = {...probes.value, x: {phase: "done", outcome}};
                await loadChannels();
            } catch (error) {
                probes.value = {...probes.value, x: {phase: "done", outcome: {ok: false, latencyMs: 0, message: reason(error)}}};
            }
            await refreshWatchdog();
        },
        async xCollect() {
            const current = source.value;
            if (current === null || current.xCollect === undefined) return;
            try {
                const res = await current.xCollect();
                await refreshFeed(current);
                await loadChannels();
                await refreshWatchdog();
                deps.notifications.notify(res.status === "succeeded"
                    ? {tone: "success", message: cosmosRef("toast.synced")}
                    : {tone: "warning", message: cosmosRef("toast.syncFailed", {reason: res.reason ?? res.status})});
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async xClearCredentials() {
            const current = source.value;
            if (current === null || current.xClearCredentials === undefined) return;
            try {
                await current.xClearCredentials();
                await loadChannels();
                await refreshWatchdog();
            } catch (error) {
                fail("toast.syncFailed", error);
            }
        },
        async sync() {
            const current = source.value;
            if (current === null || syncing.value) return;
            syncing.value = true;
            try {
                const pulled = await current.sync();
                await refreshFeed(current);
                await refreshWatchdog();
                if (channels.value !== null) await loadChannels();
                if (maintenance.value !== null) await loadMaintenance();
                deps.notifications.notify(pulled.failed === 0
                    ? {tone: "success", message: cosmosRef("toast.synced")}
                    : {tone: "warning", message: cosmosRef("toast.syncPartial", {failed: pulled.failed, total: pulled.total})});
            } catch (error) {
                fail("toast.syncFailed", error);
            } finally {
                syncing.value = false;
            }
        },
        dispose() {
            disposed = true;
            unwatch();
            unsubscribeConnection();
            unsubscribeSystemDark();
            for (const cancel of undoTimers) cancel();
            undoTimers.clear();
        },
    };
}
