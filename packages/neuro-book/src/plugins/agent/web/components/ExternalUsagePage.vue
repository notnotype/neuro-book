<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";
import {usePageChrome} from "nbook/ui/settings/page-chrome";

import {applyExternalModelSettings, externalRuntimes} from "../../shared/external-chats";
import type {CodexOverview, CodexUsageWindow, ExternalAccountKind, ExternalRuntime} from "../../shared/external-chats";
import {agentSettings} from "../../shared/settings";
import type {CodexStatus} from "../codex-status";
import {resetIn, windowName} from "../codex-usage-text";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {maxUsedPercentOf} from "../external-quota-status";
import {useAgentPageText} from "../text";
import ExternalAgentRail from "./ExternalAgentRail.vue";
import type {ExternalRailProgramItem, ExternalSubTabId} from "./ExternalAgentRail.vue";

export interface StandbyCandidate {
    readonly key: string;
    readonly iconId: string | null;
    readonly name: string;
    readonly originText: string;
    readonly actionLabel: string;
    readonly onPick: () => void;
}

defineOptions({name: "ExternalUsagePage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    codex: CodexStatus;
    antigravity: CodexStatus;
    formatTime: (at: number) => string;
    now?: () => number;
    standbyCandidates?: readonly StandbyCandidate[];
}>(), {
    now: () => Date.now(),
    standbyCandidates: () => [],
});

const text = useAgentPageText();
const port = useText();
const chrome = usePageChrome();

const subView = computed(() => chrome?.subView.value ?? null);
const localTab = ref<ExternalSubTabId>("usage");
const activeTab = computed<ExternalSubTabId>(() => {
    const channel = subView.value;
    if (channel === null) return localTab.value;
    return (channel.active.value as ExternalSubTabId) || "usage";
});
const externalSubView = computed(() => subView.value !== null && activeTab.value !== "usage");

const availableTabs = computed<ReadonlySet<string>>(() => {
    const channel = subView.value;
    if (channel === null) return new Set(["usage", "access", "mcp", "codex", "antigravity"]);
    return new Set(["usage", ...channel.items.value.map((item) => item.id)]);
});

const subViewInner = ref<HTMLElement | null>(null);
let detachSubView: (() => void) | null = null;
watch([subViewInner, subView], ([el, channel]) => {
    detachSubView?.();
    detachSubView = null;
    if (el !== null && channel !== null) {
        detachSubView = channel.attachSubViewTarget(el);
    }
}, {immediate: true});
onBeforeUnmount(() => {
    detachSubView?.();
    detachSubView = null;
});

function selectTab(id: ExternalSubTabId): void {
    localTab.value = id;
    subView.value?.select(id);
}

const currentMoment = ref(props.now());
const statuses = computed<Readonly<Record<ExternalRuntime, CodexStatus>>>(() => ({
    codex: props.codex,
    antigravity: props.antigravity,
}));

function isRuntimeEnabled(runtime: ExternalRuntime): boolean {
    const def = runtime === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled;
    return props.settings.declaration(def) === null ? true : props.settings.get(def);
}

function modelOverridesOf(runtime: ExternalRuntime) {
    const def = runtime === "antigravity" ? agentSettings.settings.antigravityModels : agentSettings.settings.codexModels;
    return props.settings.declaration(def) === null ? {} : props.settings.get(def);
}

const accessEnabled = computed(() => {
    const def = agentSettings.settings.externalCalls;
    return props.settings.declaration(def) === null ? true : props.settings.get(def);
});

let refreshedOnce = false;
async function refreshAll(): Promise<void> {
    currentMoment.value = props.now();
    const targets = externalRuntimes.filter((runtime) => isRuntimeEnabled(runtime));
    await Promise.all(targets.map((runtime) => statuses.value[runtime].load()));
    currentMoment.value = props.now();
}

onMounted(() => {
    if (!externalSubView.value) {
        refreshedOnce = true;
        void refreshAll();
    }
});
watch(externalSubView, (isOther) => {
    if (!isOther && !refreshedOnce) {
        refreshedOnce = true;
        void refreshAll();
    }
});

const anyLoading = computed(() => externalRuntimes.some((runtime) => isRuntimeEnabled(runtime) && statuses.value[runtime].loading.value));

function formatPlan(overview: CodexOverview | null): string {
    const account = overview?.account ?? null;
    if (account === null) return "";
    const rawPlan = account.plan === null || account.plan === "unknown"
        ? null
        : account.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindKey: Record<ExternalAccountKind, Parameters<typeof text>[0]> = {
        "chatgpt": "settingsPages.codex.accountKinds.chatgpt",
        "google": "settingsPages.codex.accountKinds.google",
        "gcp": "settingsPages.codex.accountKinds.gcp",
        "api-key": "settingsPages.codex.accountKinds.api-key",
        "other": "settingsPages.codex.accountKinds.other",
    };
    const kindLabel = text(kindKey[account.kind]);
    if (rawPlan !== null && rawPlan.toLowerCase().includes(kindLabel.toLowerCase())) return rawPlan;
    return [kindLabel, rawPlan].filter((part) => part !== null && part !== "").join(" ");
}

// 240° 环形仪表参数（r=32，周长约 201.06，240° 弧长约 134.04）
const DIAL_RADIUS = 32;
const DIAL_CIRC = 2 * Math.PI * DIAL_RADIUS;
const DIAL_ARC = (DIAL_CIRC * 240) / 360;

function dialDashOffset(percent: number): number {
    const clamped = Math.min(100, Math.max(0, percent));
    return DIAL_ARC * (1 - clamped / 100);
}

function windowToneOf(percent: number): "normal" | "warning" | "danger" {
    if (percent >= 100) return "danger";
    if (percent >= 80) return "warning";
    return "normal";
}

function formatWindow(win: CodexUsageWindow) {
    const pct = Math.round(Math.min(100, Math.max(0, win.usedPercent)));
    return {
        label: port.t(windowName(win.minutes)),
        percent: pct,
        tone: windowToneOf(pct),
        reset: win.resetsAt === null ? "" : port.t(resetIn(win.resetsAt, currentMoment.value)),
    };
}

interface RuntimeCardModel {
    readonly runtime: ExternalRuntime;
    readonly iconId: "openai-codex" | "google-antigravity";
    readonly name: string;
    readonly enabled: boolean;
    readonly plan: string;
    readonly email: string | null;
    readonly badgeTone: "ok" | "warning" | "danger" | "muted";
    readonly badgeText: string;
    readonly bodyKind: "dials" | "groups" | "payg" | "failed" | "loading" | "action";
    readonly bodyNote: string;
    readonly dialWindows: readonly ReturnType<typeof formatWindow>[];
    readonly limitGroups: ReadonlyArray<{
        readonly name: string;
        readonly windows: readonly ReturnType<typeof formatWindow>[];
    }>;
    readonly maxPercent: number | null;
    readonly tightestGroup: string | null;
    readonly tightestReset: string | null;
}

const runtimeCards = computed<readonly RuntimeCardModel[]>(() => externalRuntimes.map((runtime): RuntimeCardModel => {
    const status = statuses.value[runtime];
    const overview = status.overview.value;
    const meta = EXTERNAL_RUNTIME_META[runtime];
    const iconId = runtime === "antigravity" ? "google-antigravity" : "openai-codex";
    const enabled = isRuntimeEnabled(runtime);
    const failure = overview?.failure ?? status.failure.value;
    const plan = formatPlan(overview);
    const email = overview?.account?.email ?? null;

    if (!enabled) {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: false,
            plan,
            email: null,
            badgeTone: "muted",
            badgeText: text("externalUsage.card.disabled"),
            bodyKind: "action",
            bodyNote: text("externalUsage.card.disabledHint"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (overview === null && status.loading.value) {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan: "",
            email: null,
            badgeTone: "muted",
            badgeText: text("externalUsage.card.checking"),
            bodyKind: "loading",
            bodyNote: text("externalChats.usage.loading"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (overview === null || failure !== null) {
        const code = failure?.code;
        const badgeText = code === "not-installed"
            ? text("externalUsage.card.notInstalled")
            : code === "invalid-path"
                ? text("externalUsage.card.invalidPath")
                : code === "not-logged-in"
                    ? text("externalUsage.card.notLoggedIn")
                    : text("externalUsage.card.failedBadge");
        const bodyNote = code === "not-installed"
            ? text("externalUsage.card.notInstalledHint")
            : code === "invalid-path"
                ? text("externalUsage.card.invalidPathHint")
                : text("externalUsage.card.notLoggedInHint");
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email: null,
            badgeTone: code === "not-logged-in" ? "warning" : "danger",
            badgeText,
            bodyKind: "action",
            bodyNote,
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    const usage = overview.usage;
    if (usage.state === "none") {
        const kind = overview.account?.kind;
        const note = kind === "api-key"
            ? text("externalChats.usage.noneApiKey")
            : kind === "gcp"
                ? text("externalChats.usage.noneGcp")
                : text("externalChats.usage.none", {agent: meta.name});
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email,
            badgeTone: "ok",
            badgeText: kind === "api-key" || kind === "gcp" ? text("externalUsage.card.payg") : text("externalUsage.card.canWrite"),
            bodyKind: "payg",
            bodyNote: note,
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    if (usage.state === "failed") {
        return {
            runtime,
            iconId,
            name: meta.name,
            enabled: true,
            plan,
            email,
            badgeTone: "warning",
            badgeText: text("externalUsage.card.failedBadge"),
            bodyKind: "failed",
            bodyNote: text("externalChats.usage.failed"),
            dialWindows: [],
            limitGroups: [],
            maxPercent: null,
            tightestGroup: null,
            tightestReset: null,
        };
    }

    const groups = usage.limits.map((group) => ({
        name: group.name ?? text("externalUsage.card.primaryGroup"),
        rawName: group.name,
        windows: group.windows.map(formatWindow),
    }));
    let highest = 0;
    let tightestGroup: string | null = null;
    let tightestReset: string | null = null;
    for (const grp of groups) {
        for (const win of grp.windows) {
            if (win.percent >= highest) {
                highest = win.percent;
                tightestGroup = grp.rawName;
                tightestReset = win.reset || null;
            }
        }
    }
    const badgeTone = highest >= 100 ? "danger" : highest >= 80 ? "warning" : "ok";
    const badgeText = highest >= 100
        ? text("externalUsage.card.exhausted")
        : highest >= 80
            ? text("externalUsage.card.tight")
            : text("externalUsage.card.canWrite");

    const singleUnnamedPair = groups.length === 1 && groups[0]!.rawName === null && groups[0]!.windows.length <= 2;

    return {
        runtime,
        iconId,
        name: meta.name,
        enabled: true,
        plan,
        email,
        badgeTone,
        badgeText,
        bodyKind: singleUnnamedPair ? "dials" : "groups",
        bodyNote: "",
        dialWindows: singleUnnamedPair ? groups[0]!.windows : [],
        limitGroups: groups.map(({name, windows}) => ({name, windows})),
        maxPercent: highest,
        tightestGroup,
        tightestReset,
    };
}));

const railPrograms = computed<readonly ExternalRailProgramItem[]>(() => externalRuntimes.map((runtime) => {
    const status = statuses.value[runtime];
    const overview = status.overview.value;
    const enabled = isRuntimeEnabled(runtime);
    const meta = EXTERNAL_RUNTIME_META[runtime];
    const iconId = runtime === "antigravity" ? "google-antigravity" : "openai-codex";
    const failure = overview?.failure ?? status.failure.value;
    const maxPct = maxUsedPercentOf(overview);
    const rawCatalog = overview?.catalog ?? status.catalog.value;
    const enabledCount = rawCatalog !== null && failure === null
        ? applyExternalModelSettings(rawCatalog, modelOverridesOf(runtime)).models.length
        : null;

    if (!enabled) {
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: false,
            enabledModelCount: null,
            statusTone: "muted",
            statusText: text("externalUsage.card.disabled"),
            troubled: false,
        };
    }
    if (failure !== null) {
        const isWarn = failure.code === "not-logged-in";
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: true,
            enabledModelCount: null,
            statusTone: isWarn ? "warning" : "danger",
            statusText: text(`externalChats.failure.${failure.code}.title`, {agent: meta.name}),
            troubled: true,
        };
    }
    if (maxPct !== null && maxPct >= 100) {
        return {
            id: runtime,
            iconId,
            name: meta.name,
            enabled: true,
            enabledModelCount: enabledCount,
            statusTone: "danger",
            statusText: text("externalUsage.card.exhausted"),
            troubled: true,
        };
    }
    return {
        id: runtime,
        iconId,
        name: meta.name,
        enabled: true,
        enabledModelCount: enabledCount,
        statusTone: maxPct !== null && maxPct >= 80 ? "warning" : overview !== null ? "ok" : "muted",
        statusText: text("externalUsage.card.canWrite"),
        troubled: false,
    };
}));

const verdict = computed(() => {
    const activeReady = runtimeCards.value.filter((card) => card.enabled && (card.bodyKind === "dials" || card.bodyKind === "groups" || card.bodyKind === "payg"));
    if (activeReady.length === 0) {
        return {tone: "muted" as const, text: text("externalUsage.verdict.noneReady")};
    }
    const exhausted = activeReady.find((card) => (card.maxPercent ?? 0) >= 100);
    if (exhausted !== undefined) {
        return {
            tone: "danger" as const,
            text: exhausted.tightestReset !== null
                ? text("externalUsage.verdict.exhaustedReset", {agent: exhausted.name, reset: exhausted.tightestReset})
                : text("externalUsage.verdict.exhausted", {agent: exhausted.name}),
        };
    }
    const tight = [...activeReady]
        .filter((card) => (card.maxPercent ?? 0) >= 80)
        .sort((a, b) => (b.maxPercent ?? 0) - (a.maxPercent ?? 0))[0];
    if (tight !== undefined && tight.maxPercent !== null) {
        return {
            tone: "warning" as const,
            text: tight.tightestGroup !== null && tight.tightestReset !== null
                ? text("externalUsage.verdict.tightGroup", {
                    agent: tight.name,
                    group: tight.tightestGroup,
                    percent: tight.maxPercent,
                    reset: tight.tightestReset,
                })
                : text("externalUsage.verdict.tight", {agent: tight.name, percent: tight.maxPercent}),
        };
    }
    return {
        tone: "ok" as const,
        text: activeReady.length >= 2
            ? text("externalUsage.verdict.bothReady")
            : text("externalUsage.verdict.oneReady", {agent: activeReady[0]!.name}),
    };
});

const latestUpdatedAt = computed(() => {
    let latest = 0;
    for (const runtime of externalRuntimes) {
        const at = statuses.value[runtime].overview.value?.at ?? 0;
        if (at > latest) latest = at;
    }
    return latest > 0 ? props.formatTime(latest) : null;
});
</script>

<template>
    <div class="external-usage-page" data-external-usage-page>
        <div class="external-usage-page__split">
            <ExternalAgentRail
                :selected="activeTab"
                :available-tabs="availableTabs"
                :usage-tone="verdict.tone"
                :access-enabled="accessEnabled"
                :programs="railPrograms"
                @select="selectTab"
            />

            <div class="external-usage-page__workspace">
                <!-- 其余 4 个平级子视图（读写作品、接入配置、Codex、Antigravity）Teleport 到此处 -->
                <div
                    v-show="externalSubView"
                    class="external-usage-page__subview-host"
                    data-models-subview-host
                >
                    <div ref="subViewInner" class="external-usage-page__subview-inner" />
                </div>

                <!-- 「共用 · 用量」主视图 -->
                <div
                    v-show="!externalSubView"
                    class="external-usage-page__main-pane"
                    data-external-usage-pane
                    data-external-scroll
                >
                    <div class="external-usage-page__inner">
                        <div class="external-usage-page__verdict" role="status" data-external-usage-verdict>
                            <div class="external-usage-page__verdict-main">
                                <span
                                    class="external-usage-page__dot"
                                    :class="`external-usage-page__dot--${verdict.tone}`"
                                    aria-hidden="true"
                                />
                                <span>{{ verdict.text }}</span>
                            </div>
                            <div class="external-usage-page__verdict-right">
                                <span v-if="latestUpdatedAt !== null" class="external-usage-page__updated">
                                    {{ text("externalChats.usage.updatedAt", {time: latestUpdatedAt}) }}
                                </span>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    icon-class="i-lucide-refresh-cw"
                                    :loading="anyLoading"
                                    data-external-usage-refresh
                                    @click="refreshAll"
                                >
                                    {{ text("externalUsage.verdict.refresh") }}
                                </Button>
                            </div>
                        </div>

                        <div class="external-usage-page__cards">
                            <article
                                v-for="card in runtimeCards"
                                :key="card.runtime"
                                class="external-usage-page__card"
                                :data-external-usage-card="card.runtime"
                            >
                                <header class="external-usage-page__card-head">
                                    <ProviderLogo :id="card.iconId" :name="card.name" :size="24" />
                                    <div class="external-usage-page__card-title">
                                        <strong>{{ card.name }}</strong>
                                        <span v-if="card.plan !== ''">{{ card.plan }}</span>
                                    </div>
                                    <span
                                        class="external-usage-page__badge"
                                        :class="`external-usage-page__badge--${card.badgeTone}`"
                                        data-external-card-status
                                    >
                                        <span
                                            class="external-usage-page__dot"
                                            :class="`external-usage-page__dot--${card.badgeTone}`"
                                            aria-hidden="true"
                                        />
                                        <span>{{ card.badgeText }}</span>
                                    </span>
                                </header>

                                <!-- 单组双时间窗扇形仪表盘 -->
                                <div v-if="card.bodyKind === 'dials'" class="external-usage-page__dials">
                                    <div
                                        v-for="(win, idx) in card.dialWindows"
                                        :key="`${win.label}:${idx}`"
                                        class="external-usage-page__dial"
                                        data-external-usage-window
                                    >
                                        <div class="external-usage-page__dial-svg-wrap">
                                            <svg viewBox="0 0 80 80" class="external-usage-page__dial-svg" aria-hidden="true">
                                                <circle
                                                    cx="40"
                                                    cy="40"
                                                    :r="DIAL_RADIUS"
                                                    class="external-usage-page__dial-track"
                                                    :stroke-dasharray="`${DIAL_ARC} ${DIAL_CIRC}`"
                                                    transform="rotate(150 40 40)"
                                                />
                                                <circle
                                                    cx="40"
                                                    cy="40"
                                                    :r="DIAL_RADIUS"
                                                    class="external-usage-page__dial-fill"
                                                    :class="`external-usage-page__dial-fill--${win.tone}`"
                                                    :stroke-dasharray="`${DIAL_ARC} ${DIAL_CIRC}`"
                                                    :stroke-dashoffset="dialDashOffset(win.percent)"
                                                    transform="rotate(150 40 40)"
                                                />
                                            </svg>
                                            <span
                                                class="external-usage-page__dial-val"
                                                :class="`external-usage-page__dial-val--${win.tone}`"
                                            >{{ win.percent }}%</span>
                                        </div>
                                        <span class="external-usage-page__dial-label">{{ win.label }}</span>
                                        <span v-if="win.reset !== ''" class="external-usage-page__dial-reset">{{ win.reset }}</span>
                                    </div>
                                </div>

                                <!-- 多模型组（Antigravity 按组 / Codex 含子限额桶）或多时间窗完整分列 -->
                                <div v-else-if="card.bodyKind === 'groups'" class="external-usage-page__groups">
                                    <div
                                        v-for="group in card.limitGroups"
                                        :key="group.name"
                                        class="external-usage-page__group"
                                        data-external-usage-group
                                    >
                                        <p v-if="card.limitGroups.length > 1 || group.name !== text('externalUsage.card.primaryGroup')" class="external-usage-page__group-name">
                                            {{ group.name }}
                                        </p>
                                        <div
                                            v-for="(win, idx) in group.windows"
                                            :key="`${group.name}:${win.label}:${idx}`"
                                            class="external-usage-page__meter"
                                            data-external-usage-window
                                        >
                                            <div class="external-usage-page__meter-top">
                                                <span class="external-usage-page__meter-label">
                                                    {{ win.label }} · <strong :class="`external-usage-page__pct--${win.tone}`">{{ win.percent }}%</strong>
                                                </span>
                                                <span v-if="win.reset !== ''" class="external-usage-page__meter-reset">{{ win.reset }}</span>
                                            </div>
                                            <div
                                                class="external-usage-page__bar"
                                                role="progressbar"
                                                :aria-label="`${group.name} ${win.label}`"
                                                :aria-valuemin="0"
                                                :aria-valuemax="100"
                                                :aria-valuenow="win.percent"
                                            >
                                                <span
                                                    class="external-usage-page__bar-fill"
                                                    :class="`external-usage-page__bar-fill--${win.tone}`"
                                                    :style="{width: `${win.percent}%`}"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- 加载中 / 按量计费 / 获取失败 / 未装未登已停用 -->
                                <div
                                    v-else
                                    class="external-usage-page__state-box"
                                    :role="card.bodyKind === 'failed' ? 'alert' : 'status'"
                                    :aria-busy="card.bodyKind === 'loading' ? 'true' : undefined"
                                    data-external-card-note
                                >
                                    <span v-if="card.bodyKind === 'loading'" class="i-lucide-loader-circle external-usage-page__spin" aria-hidden="true" />
                                    <span class="external-usage-page__state-text">{{ card.bodyNote }}</span>
                                    <Button
                                        v-if="card.bodyKind === 'action'"
                                        size="xs"
                                        variant="secondary"
                                        :data-external-fix="card.runtime"
                                        @click="selectTab(card.runtime)"
                                    >
                                        {{ text("externalUsage.card.goFix") }}
                                    </Button>
                                    <Button
                                        v-else-if="card.bodyKind === 'failed'"
                                        size="xs"
                                        variant="secondary"
                                        @click="statuses[card.runtime].load()"
                                    >
                                        {{ text("externalChats.retry") }}
                                    </Button>
                                </div>

                                <footer class="external-usage-page__card-foot">
                                    <span class="external-usage-page__acct">{{ card.email ?? text("externalUsage.card.localAuth") }}</span>
                                    <button
                                        type="button"
                                        class="external-usage-page__link-btn nb-ui-focus-ring"
                                        :data-external-go-runtime="card.runtime"
                                        @click="selectTab(card.runtime)"
                                    >
                                        <span>{{ text("externalUsage.card.manageModels") }}</span>
                                        <span class="i-lucide-chevron-right external-usage-page__link-chev" aria-hidden="true" />
                                    </button>
                                </footer>
                            </article>
                        </div>

                        <section v-if="standbyCandidates.length > 0" class="external-usage-page__standby" data-external-standby>
                            <div class="external-usage-page__standby-head">
                                <h3>{{ text("externalUsage.standby.title") }}</h3>
                                <span>{{ text("externalUsage.standby.meta") }}</span>
                            </div>
                            <div class="external-usage-page__standby-card">
                                <div
                                    v-for="cand in standbyCandidates"
                                    :key="cand.key"
                                    class="external-usage-page__standby-row"
                                    data-external-standby-row
                                >
                                    <ProviderLogo :id="cand.iconId" :name="cand.name" :size="20" />
                                    <div class="external-usage-page__standby-main">
                                        <strong>{{ cand.name }}</strong>
                                        <span>{{ cand.originText }}</span>
                                    </div>
                                    <Button size="xs" variant="secondary" @click="cand.onPick">{{ cand.actionLabel }}</Button>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.external-usage-page {
    display: flex;
    height: 100%;
    min-height: 0;
    min-width: 0;
    flex-direction: column;
    container-type: inline-size;
    overflow: hidden;
}

.external-usage-page__split {
    display: flex;
    min-height: 0;
    flex: 1;
    gap: 0;
    overflow: hidden;
}

.external-usage-page__workspace {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    padding-left: var(--space-5);
    overflow: hidden;
}

.external-usage-page__subview-host,
.external-usage-page__main-pane {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 4px 4px 24px;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

.external-usage-page__subview-inner,
.external-usage-page__inner {
    display: flex;
    width: 100%;
    max-width: 760px;
    flex-direction: column;
    gap: 20px;
}

.external-usage-page__subview-inner {
    gap: 24px;
}

.external-usage-page__verdict {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding: 10px 14px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    font-size: var(--text-sm);
    color: var(--text-main);
}

.external-usage-page__verdict-main {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--weight-medium);
}

.external-usage-page__verdict-right {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
}

.external-usage-page__updated {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.external-usage-page__dot {
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}

.external-usage-page__dot--ok {
    background: var(--status-success);
}

.external-usage-page__dot--warning {
    background: var(--status-warning);
}

.external-usage-page__dot--danger {
    background: var(--status-danger);
}

.external-usage-page__dot--muted {
    background: color-mix(in srgb, var(--text-muted) 45%, transparent);
}

.external-usage-page__cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
}

.external-usage-page__card {
    display: flex;
    min-width: 0;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
    padding: 16px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.external-usage-page__card-head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 10px;
}

.external-usage-page__card-title {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 1px;
}

.external-usage-page__card-title strong {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 20px;
    color: var(--text-main);
}

.external-usage-page__card-title span {
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.external-usage-page__badge {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-secondary);
    white-space: nowrap;
}

.external-usage-page__badge--warning {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--status-warning);
}

.external-usage-page__badge--danger {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: var(--status-danger);
}

.external-usage-page__dials {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 4px 0;
}

.external-usage-page__dial {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    text-align: center;
}

.external-usage-page__dial-svg-wrap {
    position: relative;
    display: flex;
    width: 78px;
    height: 72px;
    align-items: center;
    justify-content: center;
}

.external-usage-page__dial-svg {
    width: 78px;
    height: 78px;
    overflow: visible;
}

.external-usage-page__dial-track {
    fill: none;
    stroke: color-mix(in srgb, var(--text-main) 9%, transparent);
    stroke-width: 6;
    stroke-linecap: round;
}

.external-usage-page__dial-fill {
    fill: none;
    stroke: var(--accent-main);
    stroke-width: 6;
    stroke-linecap: round;
    transition: stroke-dashoffset var(--motion-move) var(--ease-layout), stroke var(--motion-fast) var(--ease-layout);
}

.external-usage-page__dial-fill--warning {
    stroke: var(--status-warning);
}

.external-usage-page__dial-fill--danger {
    stroke: var(--status-danger);
}

.external-usage-page__dial-val {
    position: absolute;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    color: var(--text-main);
}

.external-usage-page__dial-val--warning {
    color: var(--status-warning);
}

.external-usage-page__dial-val--danger {
    color: var(--status-danger);
}

.external-usage-page__dial-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.external-usage-page__dial-reset {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.external-usage-page__groups {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 2px 0;
}

.external-usage-page__group {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.external-usage-page__group-name {
    margin: 0;
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    line-height: 16px;
    color: var(--text-secondary);
}

.external-usage-page__meter {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.external-usage-page__meter-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.external-usage-page__meter-label {
    color: var(--text-secondary);
}

.external-usage-page__meter-label strong {
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.external-usage-page__pct--warning {
    color: var(--status-warning) !important;
}

.external-usage-page__pct--danger {
    color: var(--status-danger) !important;
}

.external-usage-page__meter-reset {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.external-usage-page__bar {
    height: 6px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.external-usage-page__bar-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent-main);
    transition: width var(--motion-move) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.external-usage-page__bar-fill--warning {
    background: var(--status-warning);
}

.external-usage-page__bar-fill--danger {
    background: var(--status-danger);
}

.external-usage-page__state-box {
    display: flex;
    min-height: 92px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: 6px 4px;
    text-align: center;
}

.external-usage-page__state-text {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-secondary);
    user-select: text;
}

.external-usage-page__spin {
    width: 16px;
    height: 16px;
    color: var(--text-muted);
    animation: external-usage-spin 1s linear infinite;
}

@keyframes external-usage-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .external-usage-page__spin {
        animation: none;
    }
}

.external-usage-page__card-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
}

.external-usage-page__acct {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    user-select: text;
}

.external-usage-page__link-btn {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    padding: 3px 6px;
    margin-right: -6px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.external-usage-page__link-btn:hover {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}

.external-usage-page__link-chev {
    width: 14px;
    height: 14px;
}

.external-usage-page__standby {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-1);
}

.external-usage-page__standby-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 0 2px;
}

.external-usage-page__standby-head h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.external-usage-page__standby-head span {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.external-usage-page__standby-card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.external-usage-page__standby-row {
    display: flex;
    min-height: 44px;
    align-items: center;
    gap: var(--space-3);
    padding: 6px 10px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.external-usage-page__standby-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.external-usage-page__standby-main {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 1px;
}

.external-usage-page__standby-main strong {
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 19px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
}

.external-usage-page__standby-main span {
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

@container (max-width: 740px) {
    .external-usage-page__split {
        flex-direction: column;
    }

    .external-usage-page__workspace {
        padding-left: 0;
        padding-top: var(--space-3);
    }
}

@container (max-width: 560px) {
    .external-usage-page__cards {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
