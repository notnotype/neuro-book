<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {Button, Input, Switch} from "@notnotype/nb-ui/components";

import type {BilibiliQrCodeView, BilibiliQrPollView} from "cosmos/plugins/collectors-bilibili/shared/contracts";

import {SETTINGS_PLATFORMS} from "../../state/workbench";
import type {ProbeState, SettingsPlatform, Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
    now: number;
}>();

const text = useCosmosText();

const snapshot = computed(() => props.workbench.channels.value);
const platform = computed(() => props.workbench.settingsPlatform.value);
const probes = computed(() => props.workbench.probes.value);

function probeText(state: ProbeState | undefined): string {
    if (state === undefined) return "";
    if (state.phase === "probing") return text.t("channels.probing");
    return state.outcome.ok ? text.t("channels.ok", {n: state.outcome.latencyMs}) : text.t("channels.bad", {reason: state.outcome.message});
}

function probeClass(state: ProbeState | undefined): string {
    if (state === undefined || state.phase === "probing") return "cosmos-pill-clay";
    return state.outcome.ok ? "cosmos-pill-pine" : "cosmos-pill-clay";
}

function lastRun(at: number | null): string {
    return at === null ? text.t("channels.never") : text.t("channels.lastRun", {time: text.ago(at, props.now)});
}

// =========================================================================
// 1. 顶部 4 平台切换大胶囊状态汇总
// =========================================================================
const platformMeta = computed(() => {
    const snap = snapshot.value;
    const bili = snap?.bilibili ?? null;
    const x = snap?.x ?? null;
    const qqConn = snap?.qqConnection ?? null;
    const qqGroups = snap?.qqGroups ?? [];
    const rss = snap?.rss ?? [];
    const enabledRss = rss.filter((entry) => entry.enabled).length;
    const xActiveStreams = (x?.forYouEnabled ? 1 : 0) + (x?.followingEnabled ? 1 : 0);

    return {
        bilibili: {
            badge: "B",
            name: text.t("settings.platform.bilibili"),
            status: bili === null
                ? text.t("channels.absent")
                : bili.loggedIn
                    ? text.t("settings.platform.biliOnline", {user: bili.nickname ?? bili.maskedUid ?? "Bilibili"})
                    : text.t("settings.platform.biliPending"),
            tone: bili?.loggedIn ? "pine" : "clay",
        },
        x: {
            badge: "X",
            name: text.t("settings.platform.x"),
            status: x === null
                ? text.t("channels.absent")
                : x.paused
                    ? text.t("settings.platform.xPaused")
                    : x.configured
                        ? text.t("settings.platform.xOnline", {n: xActiveStreams})
                        : text.t("settings.platform.xUnset"),
            tone: x !== null && x.configured && !x.paused ? "pine" : x?.paused ? "clay" : "muted",
        },
        qq: {
            badge: "Q",
            name: text.t("settings.platform.qq"),
            status: qqConn === null
                ? text.t("channels.absent")
                : qqConn.hasToken
                    ? text.t("settings.platform.qqOnline", {n: qqGroups.length})
                    : text.t("settings.platform.qqUnset", {n: qqGroups.length}),
            tone: qqConn?.hasToken ? "pine" : "muted",
        },
        rss: {
            badge: "rss",
            name: text.t("settings.platform.rss", {n: rss.length}),
            status: snap?.rss === null
                ? text.t("channels.absent")
                : text.t("settings.platform.rssCount", {enabled: enabledRss}),
            tone: enabledRss > 0 ? "pine" : "muted",
        },
    } as const;
});

function selectPlatform(next: SettingsPlatform): void {
    props.workbench.setSettingsPlatform(next);
}

// =========================================================================
// 2. B 站（WBI）页内大二维码自动生成与轮询
// =========================================================================
const bili = computed(() => snapshot.value?.bilibili ?? null);
const biliQr = ref<BilibiliQrCodeView | null>(null);
const biliQrStatus = ref<BilibiliQrPollView["status"] | null>(null);
const biliQrMessage = ref("");
const biliGeneratingQr = ref(false);
const biliCollecting = ref(false);
let biliPollTimer: ReturnType<typeof setInterval> | null = null;
let biliAutoTried = false;

function stopBiliPolling(): void {
    if (biliPollTimer !== null) {
        clearInterval(biliPollTimer);
        biliPollTimer = null;
    }
}

onBeforeUnmount(() => stopBiliPolling());

const biliQrDataUrl = computed(() =>
    biliQr.value === null ? null : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(biliQr.value.svg)}`,
);

const biliEnabledCount = computed(() => {
    const current = bili.value;
    if (current === null) return 0;
    return (current.rcmdEnabled ? 1 : 0) + (current.dynamicEnabled ? 1 : 0) + (current.fetchAiSummary ? 1 : 0);
});

async function pollBiliOnce(qrcodeKey: string): Promise<void> {
    try {
        const res = await props.workbench.bilibiliPollQr(qrcodeKey);
        if (biliQr.value?.qrcodeKey !== qrcodeKey) return;
        biliQrStatus.value = res.status;
        biliQrMessage.value = res.message;
        if (res.status === "confirmed") {
            stopBiliPolling();
            biliQr.value = null;
        } else if (res.status === "expired") {
            stopBiliPolling();
        }
    } catch (error) {
        biliQrStatus.value = "error";
        biliQrMessage.value = error instanceof Error ? error.message : String(error);
    }
}

async function generateBiliQr(): Promise<void> {
    if (biliGeneratingQr.value) return;
    stopBiliPolling();
    biliGeneratingQr.value = true;
    biliQrMessage.value = "";
    try {
        const generated = await props.workbench.bilibiliQrCode();
        biliQr.value = generated;
        biliQrStatus.value = "waiting";
        biliPollTimer = setInterval(() => {
            void pollBiliOnce(generated.qrcodeKey);
        }, 2_000);
        void pollBiliOnce(generated.qrcodeKey);
    } catch (error) {
        biliQrStatus.value = "error";
        biliQrMessage.value = error instanceof Error ? error.message : String(error);
    } finally {
        biliGeneratingQr.value = false;
    }
}

// 一进设置中心 B 站未登录态，自动生成一次离线扫码二维码，做到“打开即可扫”。
watch(
    [platform, () => bili.value?.loggedIn, () => bili.value !== null],
    ([currentPlat, loggedIn, available]) => {
        if (currentPlat !== "bilibili") {
            stopBiliPolling();
            return;
        }
        if (!available || loggedIn === true) {
            stopBiliPolling();
            biliQr.value = null;
            return;
        }
        if (!biliAutoTried && biliQr.value === null && !biliGeneratingQr.value) {
            biliAutoTried = true;
            void generateBiliQr();
        }
    },
    {immediate: true},
);

async function onBiliCollect(): Promise<void> {
    biliCollecting.value = true;
    try {
        await props.workbench.bilibiliCollect();
    } finally {
        biliCollecting.value = false;
    }
}

function onBiliLogout(): void {
    stopBiliPolling();
    biliQr.value = null;
    biliQrStatus.value = null;
    biliQrMessage.value = "";
    biliAutoTried = false;
    void props.workbench.bilibiliLogout();
}

// =========================================================================
// 3. X (Twitter) 加密凭据与双流配置
// =========================================================================
const xStatus = computed(() => snapshot.value?.x ?? null);
const xAuthToken = ref("");
const xCt0 = ref("");
const xProxyUrl = ref("");
const xSaving = ref(false);
const xCollecting = ref(false);

const canSaveX = computed(() => xAuthToken.value.trim().length >= 4 && xCt0.value.trim().length >= 4 && !xSaving.value);

async function onSaveX(): Promise<void> {
    if (!canSaveX.value) return;
    const payload = {
        authToken: xAuthToken.value.trim(),
        ct0: xCt0.value.trim(),
        ...(xProxyUrl.value.trim() !== "" ? {proxyUrl: xProxyUrl.value.trim()} : {}),
    };
    // 提交前即清本地明文输入，避免残留在 DOM 或组件内存里。
    xAuthToken.value = "";
    xCt0.value = "";
    xProxyUrl.value = "";
    xSaving.value = true;
    try {
        await props.workbench.xSetCredentials(payload);
    } finally {
        xSaving.value = false;
    }
}

async function onCollectX(): Promise<void> {
    xCollecting.value = true;
    try {
        await props.workbench.xCollect();
    } finally {
        xCollecting.value = false;
    }
}

// =========================================================================
// 4. QQ (LLBot) 本机回环与脱敏群管理
// =========================================================================
const qqConn = computed(() => snapshot.value?.qqConnection ?? null);
const qqGroups = computed(() => snapshot.value?.qqGroups ?? null);
const qqBaseUrl = ref("");
const qqToken = ref("");
const qqSaving = ref(false);
const qqNewAlias = ref("");
const qqNewGroupId = ref("");
const qqAddingGroup = ref(false);

watch(
    () => qqConn.value?.baseUrl,
    (next) => {
        if (next && qqBaseUrl.value === "") qqBaseUrl.value = next;
    },
    {immediate: true},
);

async function onSaveQqConn(): Promise<void> {
    if (qqSaving.value) return;
    const baseUrl = qqBaseUrl.value.trim();
    const token = qqToken.value.trim();
    qqToken.value = "";
    qqSaving.value = true;
    try {
        await props.workbench.saveQqConnection({
            ...(baseUrl !== "" ? {baseUrl} : {}),
            ...(token !== "" ? {token} : {}),
        });
    } finally {
        qqSaving.value = false;
    }
}

async function onClearQqToken(): Promise<void> {
    if (qqSaving.value) return;
    qqToken.value = "";
    qqSaving.value = true;
    try {
        await props.workbench.saveQqConnection({clearToken: true});
    } finally {
        qqSaving.value = false;
    }
}

const canAddQqGroup = computed(() => qqNewAlias.value.trim() !== "" && /^[0-9]{5,20}$/u.test(qqNewGroupId.value.trim()) && !qqAddingGroup.value);

async function onAddQqGroup(): Promise<void> {
    if (!canAddQqGroup.value) return;
    const alias = qqNewAlias.value.trim();
    const groupId = qqNewGroupId.value.trim();
    qqNewGroupId.value = "";
    qqAddingGroup.value = true;
    try {
        const ok = await props.workbench.addQqGroup({alias, groupId});
        if (ok) qqNewAlias.value = "";
    } finally {
        qqAddingGroup.value = false;
    }
}

// =========================================================================
// 5. RSS / RSSHub 宽幅试采订阅与双列源管理
// =========================================================================
const rssSources = computed(() => snapshot.value?.rss ?? null);
const rssUrl = ref("");
const rssName = ref("");
const rssSubmitting = ref(false);
const rssComposerStatus = ref<{readonly ok: boolean; readonly message: string} | null>(null);
const rssCollectingId = ref<string | null>(null);

const RSS_PRESETS = [
    {label: "少数派", name: "少数派", url: "https://sspai.com/feed"},
    {label: "阮一峰周刊", name: "阮一峰的网络日志", url: "https://www.ruanyifeng.com/blog/atom.xml"},
    {label: "Simon Willison", name: "Simon Willison's Weblog", url: "https://simonwillison.net/atom/everything/"},
] as const;

function fillRssPreset(preset: (typeof RSS_PRESETS)[number]): void {
    rssUrl.value = preset.url;
    rssName.value = preset.name;
    rssComposerStatus.value = null;
}

function fallbackFeedName(rawUrl: string): string {
    try {
        const parsed = new URL(rawUrl);
        return parsed.hostname.replace(/^www\./u, "");
    } catch {
        return rawUrl.slice(0, 48);
    }
}

async function onAddRss(): Promise<void> {
    const url = rssUrl.value.trim();
    if (url === "" || rssSubmitting.value) return;
    rssSubmitting.value = true;
    rssComposerStatus.value = null;
    try {
        let resolvedName = rssName.value.trim();
        try {
            const probed = await props.workbench.probeRssUrl(url);
            if (probed.ok) {
                if (resolvedName === "" && probed.feedTitle) resolvedName = probed.feedTitle;
                rssComposerStatus.value = {
                    ok: true,
                    message: text.t("settings.rss.probeOk", {
                        title: probed.feedTitle ?? fallbackFeedName(url),
                        n: probed.itemCount,
                        ms: probed.latencyMs,
                    }),
                };
            } else {
                rssComposerStatus.value = {
                    ok: false,
                    message: text.t("settings.rss.probeFailed", {reason: probed.message}),
                };
            }
        } catch {
            // 试采接口不可用或网络暂不可达时仍允许按用户输入写入订阅清单。
        }

        const ok = await props.workbench.addRssSource({
            name: resolvedName !== "" ? resolvedName : fallbackFeedName(url),
            url,
            enabled: true,
        });
        if (ok) {
            rssUrl.value = "";
            rssName.value = "";
        }
    } finally {
        rssSubmitting.value = false;
    }
}

async function onCollectRss(id: string): Promise<void> {
    rssCollectingId.value = id;
    try {
        await props.workbench.collectRssSource(id);
    } finally {
        rssCollectingId.value = null;
    }
}
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="channels">
        <!-- 加载失败提示 -->
        <div
            v-if="props.workbench.channelsFailure.value !== ''"
            role="alert"
            class="cosmos-settings-well flex flex-wrap items-center justify-between gap-3"
            style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);"
            data-cosmos-channels-failed
        >
            <span class="text-xs font-medium">{{ text.t("channels.failed", {reason: props.workbench.channelsFailure.value}) }}</span>
            <Button size="xs" variant="subtle" @click="void props.workbench.loadChannels()">{{ text.t("state.retry") }}</Button>
        </div>

        <!-- 顶部 4 平台切换大胶囊（带实时在线状态指示点） -->
        <div class="cosmos-platform-switcher" role="tablist" :aria-label="text.t('settings.platform.tabsLabel')">
            <button
                v-for="entry in SETTINGS_PLATFORMS"
                :key="entry"
                type="button"
                role="tab"
                class="cosmos-platform-pill"
                :aria-selected="platform === entry"
                :data-active="platform === entry"
                :data-cosmos-settings-platform="entry"
                @click="selectPlatform(entry)"
            >
                <span
                    class="grid size-9 shrink-0 place-items-center rounded-[11px] border text-sm font-bold transition-colors duration-[var(--motion-fast)]"
                    :style="{
                        background: platform === entry
                            ? (platformMeta[entry].tone === 'clay' ? 'var(--cosmos-clay-bg)' : 'var(--accent-bg)')
                            : 'var(--bg-panel)',
                        borderColor: platform === entry
                            ? (platformMeta[entry].tone === 'clay' ? 'var(--cosmos-clay)' : 'var(--border-accent)')
                            : 'var(--cosmos-line)',
                        color: platform === entry
                            ? (platformMeta[entry].tone === 'clay' ? 'var(--cosmos-clay)' : 'var(--accent-text)')
                            : 'var(--text-main)',
                    }"
                    aria-hidden="true"
                >
                    <span v-if="entry === 'rss'" class="i-lucide-rss size-4" />
                    <span v-else>{{ platformMeta[entry].badge }}</span>
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate text-[length:var(--cosmos-body-sm)] font-semibold leading-tight" style="color: var(--text-main);">{{ platformMeta[entry].name }}</span>
                    <span class="mt-0.5 inline-flex items-center gap-1.5 truncate text-[length:var(--text-xs)]" :style="{color: platform === entry ? 'var(--text-secondary)' : 'var(--text-muted)'}">
                        <span
                            class="size-[7px] shrink-0 rounded-full"
                            :style="{
                                background: platformMeta[entry].tone === 'pine'
                                    ? 'var(--accent-main)'
                                    : platformMeta[entry].tone === 'clay'
                                        ? 'var(--cosmos-clay)'
                                        : 'var(--text-muted)',
                            }"
                            aria-hidden="true"
                        />
                        <span class="truncate">{{ platformMeta[entry].status }}</span>
                    </span>
                </span>
            </button>
        </div>

        <!-- ===============================================================
             舞台 1：B 站 (WBI) —— 默认首屏直达，打开设置即见大二维码
             =============================================================== -->
        <div v-if="platform === 'bilibili'" class="grid grid-cols-1 gap-5 lg:grid-cols-[1.04fr_1fr]" data-cosmos-settings-stage="bilibili">
            <template v-if="bili !== null">
                <article class="cosmos-settings-card" data-cosmos-bili-qr-card>
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.bili.qrTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.bili.qrSubtitle") }}</p>
                        </div>
                        <span class="cosmos-pill font-medium" :class="bili.loggedIn ? 'cosmos-pill-pine' : 'cosmos-pill-clay'">
                            {{ bili.loggedIn ? text.t("settings.bili.badgeOnline") : text.t("settings.bili.badgePending") }}
                        </span>
                    </div>

                    <!-- 未登录态：大号居中二维码舞台 -->
                    <div v-if="!bili.loggedIn" class="cosmos-settings-well flex flex-1 flex-col items-center justify-center gap-3.5 py-6 text-center">
                        <div
                            class="grid size-[196px] place-items-center rounded-[18px] border border-[var(--cosmos-line)] p-3.5 shadow-[var(--shadow-panel)]"
                            style="background: var(--cosmos-qr-bg);"
                        >
                            <img
                                v-if="biliQrDataUrl !== null"
                                :src="biliQrDataUrl"
                                :alt="text.t('channels.bilibiliQrAlt')"
                                class="size-full object-contain"
                                data-cosmos-bilibili-qr
                            >
                            <span v-else-if="biliGeneratingQr" class="i-lucide-loader-circle size-7 animate-spin motion-reduce:animate-none" style="color: var(--accent-main);" />
                            <span v-else class="i-lucide-qr-code size-12" style="color: var(--text-muted);" />
                        </div>

                        <p class="text-[14.5px] font-semibold" style="color: var(--text-main);">{{ text.t("settings.bili.scanHeading") }}</p>
                        <p class="max-w-[330px] text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.bili.scanDesc") }}</p>

                        <p
                            v-if="biliQrMessage !== ''"
                            role="status"
                            class="max-w-[340px] rounded-[var(--radius-pill)] px-3 py-1 text-xs"
                            :style="{
                                background: biliQrStatus === 'error' || biliQrStatus === 'expired' ? 'var(--cosmos-clay-bg)' : 'var(--bg-panel)',
                                color: biliQrStatus === 'error' || biliQrStatus === 'expired' ? 'var(--cosmos-clay)' : 'var(--text-secondary)',
                            }"
                            data-cosmos-bilibili-qr-status
                        >{{ biliQrMessage }}</p>

                        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
                            <Button
                                size="sm"
                                variant="primary"
                                icon-class="i-lucide-qr-code"
                                :loading="biliGeneratingQr"
                                data-cosmos-bilibili-scan
                                @click="void generateBiliQr()"
                            >
                                {{ biliQrDataUrl !== null ? text.t("settings.bili.regenQr") : text.t("settings.bili.generateNow") }}
                            </Button>
                        </div>
                    </div>

                    <!-- 已登录态：脱敏账号卡片与退出 -->
                    <div v-else class="flex flex-1 flex-col justify-between gap-4 rounded-[16px] p-5" style="background: var(--accent-bg);" data-cosmos-bilibili-account>
                        <div class="flex items-center gap-3.5">
                            <div
                                class="cosmos-serif grid size-[52px] shrink-0 place-items-center rounded-[16px] text-xl"
                                style="background: var(--accent-main); color: var(--text-inverse);"
                                aria-hidden="true"
                            >{{ (bili.nickname ?? "B").slice(0, 1) }}</div>
                            <div class="min-w-0">
                                <p class="truncate text-base font-semibold" style="color: var(--text-main);">{{ bili.nickname ?? "Bilibili" }}</p>
                                <p class="mt-0.5 font-[family-name:var(--font-mono)] text-xs" style="color: var(--accent-text);">
                                    {{ text.t("settings.bili.accountUid", {uid: bili.maskedUid ?? "uid_***"}) }}
                                </p>
                            </div>
                        </div>

                        <div class="grid grid-cols-2 gap-2.5">
                            <div class="rounded-[12px] p-3" style="background: var(--bg-panel);">
                                <p class="font-[family-name:var(--font-mono)] text-sm font-semibold tabular-nums" style="color: var(--text-main);">{{ bili.streams.length }}</p>
                                <p class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.bili.streamsTitle") }}</p>
                            </div>
                            <div class="rounded-[12px] p-3" style="background: var(--bg-panel);">
                                <p class="font-[family-name:var(--font-mono)] text-sm font-semibold tabular-nums" style="color: var(--text-main);">{{ text.t("settings.bili.intervalMin", {n: bili.intervalMinutes}) }}</p>
                                <p class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.bili.intervalLabel") }}</p>
                            </div>
                        </div>

                        <div class="flex items-center justify-end pt-1">
                            <Button size="sm" variant="subtle" data-cosmos-bilibili-logout @click="onBiliLogout">
                                {{ text.t("channels.bilibiliLogout") }}
                            </Button>
                        </div>
                    </div>
                </article>

                <!-- B 站右卡：双流开关、采集间隔与实时探活 -->
                <article class="cosmos-settings-card">
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.bili.streamsTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.bili.streamsSubtitle") }}</p>
                        </div>
                        <span class="cosmos-pill tabular-nums">{{ text.t("settings.bili.enabledCount", {n: biliEnabledCount}) }}</span>
                    </div>

                    <div class="flex flex-col gap-2">
                        <div class="cosmos-settings-well flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ text.t("channels.bilibiliRcmd") }}</p>
                                <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.bili.rcmdDesc") }}</p>
                            </div>
                            <Switch
                                :model-value="bili.rcmdEnabled"
                                :aria-label="text.t('channels.bilibiliRcmd')"
                                data-cosmos-bilibili-rcmd
                                @update:model-value="(val: boolean) => void props.workbench.bilibiliUpdateConfig({rcmdEnabled: val})"
                            />
                        </div>

                        <div class="cosmos-settings-well flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ text.t("channels.bilibiliDynamic") }}</p>
                                <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.bili.dynamicDesc") }}</p>
                            </div>
                            <Switch
                                :model-value="bili.dynamicEnabled"
                                :aria-label="text.t('channels.bilibiliDynamic')"
                                data-cosmos-bilibili-dynamic
                                @update:model-value="(val: boolean) => void props.workbench.bilibiliUpdateConfig({dynamicEnabled: val})"
                            />
                        </div>

                        <div class="cosmos-settings-well flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ text.t("channels.bilibiliAiSummary") }}</p>
                                <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.bili.aiDesc") }}</p>
                            </div>
                            <Switch
                                :model-value="bili.fetchAiSummary"
                                :aria-label="text.t('channels.bilibiliAiSummary')"
                                data-cosmos-bilibili-ai
                                @update:model-value="(val: boolean) => void props.workbench.bilibiliUpdateConfig({fetchAiSummary: val})"
                            />
                        </div>
                    </div>

                    <div class="flex flex-col gap-2">
                        <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.bili.intervalLabel") }}</span>
                        <div class="cosmos-seg-tray" role="radiogroup" :aria-label="text.t('settings.bili.intervalLabel')">
                            <button
                                v-for="mins in [15, 30, 60]"
                                :key="mins"
                                type="button"
                                class="cosmos-seg-option tabular-nums"
                                :data-active="bili.intervalMinutes === mins"
                                @click="void props.workbench.bilibiliUpdateConfig({intervalMinutes: mins})"
                            >{{ text.t("settings.bili.intervalMin", {n: mins}) }}</button>
                        </div>
                    </div>

                    <div class="cosmos-settings-well flex flex-col gap-1.5">
                        <div class="flex items-center justify-between gap-2 text-xs font-medium" style="color: var(--text-main);">
                            <span>{{ text.t("settings.bili.receiptTitle") }}</span>
                            <span
                                v-if="probes.bilibili"
                                class="cosmos-pill"
                                :class="probes.bilibili.phase === 'done' && probes.bilibili.outcome.ok ? 'cosmos-pill-pine' : 'cosmos-pill-clay'"
                                data-cosmos-probe="bilibili"
                            >{{ probeText(probes.bilibili) }}</span>
                        </div>
                        <p v-for="stream in bili.streams" :key="stream.id" class="truncate font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-secondary);">
                            {{ stream.name }} · {{ lastRun(stream.lastRunAt) }} · {{ text.t("channels.items", {n: stream.itemCount}) }}<template v-if="stream.lastError"> · {{ stream.lastError }}</template>
                        </p>
                        <p v-if="bili.streams.length === 0" class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">{{ text.t("channels.never") }}</p>
                    </div>

                    <div class="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
                        <Button size="sm" variant="subtle" icon-class="i-lucide-activity" data-cosmos-bilibili-probe @click="void props.workbench.bilibiliProbe()">
                            {{ text.t("settings.bili.probeBtn") }}
                        </Button>
                        <Button size="sm" variant="primary" icon-class="i-lucide-refresh-cw" :disabled="!bili.loggedIn" :loading="biliCollecting" data-cosmos-bilibili-collect @click="void onBiliCollect()">
                            {{ text.t("settings.bili.collectBtn") }}
                        </Button>
                    </div>
                </article>
            </template>
            <div v-else class="cosmos-settings-card lg:col-span-2">
                <p class="text-sm" style="color: var(--text-muted);">{{ text.t("channels.absent") }}</p>
            </div>
        </div>

        <!-- ===============================================================
             舞台 2：X (Twitter) —— 加密凭据 + 防风控熔断护栏 + 双流
             =============================================================== -->
        <div v-else-if="platform === 'x'" class="grid grid-cols-1 gap-5 lg:grid-cols-[1.04fr_1fr]" data-cosmos-settings-stage="x">
            <template v-if="xStatus !== null">
                <article class="cosmos-settings-card" data-cosmos-channel-x>
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.x.credsTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.x.credsSubtitle") }}</p>
                        </div>
                        <span class="cosmos-pill font-medium" :class="xStatus.configured ? 'cosmos-pill-pine' : ''">
                            {{ xStatus.configured ? text.t("settings.x.badgeReady") : text.t("settings.x.badgeUnset") }}
                        </span>
                    </div>

                    <p
                        v-if="xStatus.paused && xStatus.pausedReason"
                        role="alert"
                        class="cosmos-settings-well text-xs leading-relaxed"
                        style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);"
                        data-cosmos-x-paused
                    >{{ text.t("channels.xPaused", {reason: xStatus.pausedReason}) }}</p>

                    <div class="flex flex-col gap-3">
                        <label class="flex flex-col gap-1.5">
                            <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.x.authTokenLabel") }}</span>
                            <Input
                                v-model="xAuthToken"
                                type="password"
                                autocomplete="off"
                                :placeholder="text.t('settings.x.authTokenPlaceholder')"
                                data-cosmos-x-auth-token
                            />
                        </label>
                        <label class="flex flex-col gap-1.5">
                            <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.x.ct0Label") }}</span>
                            <Input
                                v-model="xCt0"
                                type="password"
                                autocomplete="off"
                                :placeholder="text.t('settings.x.ct0Placeholder')"
                                data-cosmos-x-ct0
                            />
                        </label>
                        <label class="flex flex-col gap-1.5">
                            <span class="flex items-center justify-between text-xs font-medium" style="color: var(--text-secondary);">
                                <span>{{ text.t("settings.x.proxyLabel") }}</span>
                                <span v-if="xStatus.proxyHost" class="font-[family-name:var(--font-mono)] text-[11px]" style="color: var(--text-muted);">{{ xStatus.proxyHost }}</span>
                            </span>
                            <Input
                                v-model="xProxyUrl"
                                type="text"
                                autocomplete="off"
                                :placeholder="text.t('settings.x.proxyPlaceholder')"
                                data-cosmos-x-proxy
                            />
                        </label>
                    </div>

                    <div class="cosmos-settings-well flex items-start gap-2.5">
                        <span class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px]" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);" aria-hidden="true">
                            <span class="i-lucide-shield-alert size-4" />
                        </span>
                        <div>
                            <p class="text-xs font-semibold" style="color: var(--text-main);">{{ text.t("settings.x.guardTitle") }}</p>
                            <p class="mt-0.5 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.x.guardDesc") }}</p>
                        </div>
                    </div>

                    <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button v-if="xStatus.configured" size="sm" variant="subtle" data-cosmos-x-clear @click="void props.workbench.xClearCredentials()">
                            {{ text.t("channels.xClearCreds") }}
                        </Button>
                        <Button size="sm" variant="primary" class="ml-auto" :disabled="!canSaveX" :loading="xSaving" data-cosmos-x-save @click="void onSaveX()">
                            {{ text.t("channels.xSaveCreds") }}
                        </Button>
                    </div>
                </article>

                <article class="cosmos-settings-card">
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.x.streamsTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.x.streamsSubtitle") }}</p>
                        </div>
                        <span v-if="xStatus.screenName" class="cosmos-pill cosmos-pill-pine font-[family-name:var(--font-mono)]">{{ xStatus.screenName }}</span>
                    </div>

                    <div class="flex flex-col gap-2">
                        <div class="cosmos-settings-well flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ text.t("channels.xForYou") }}</p>
                                <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.x.forYouDesc") }}</p>
                            </div>
                            <Switch
                                :model-value="xStatus.forYouEnabled"
                                :aria-label="text.t('channels.xForYou')"
                                data-cosmos-x-for-you
                                @update:model-value="(val: boolean) => void props.workbench.xUpdateConfig({forYouEnabled: val})"
                            />
                        </div>

                        <div class="cosmos-settings-well flex items-center justify-between gap-3">
                            <div class="min-w-0">
                                <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ text.t("channels.xFollowing") }}</p>
                                <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.x.followingDesc") }}</p>
                            </div>
                            <Switch
                                :model-value="xStatus.followingEnabled"
                                :aria-label="text.t('channels.xFollowing')"
                                data-cosmos-x-following
                                @update:model-value="(val: boolean) => void props.workbench.xUpdateConfig({followingEnabled: val})"
                            />
                        </div>
                    </div>

                    <div class="flex flex-col gap-2">
                        <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.x.intervalLabel") }}</span>
                        <div class="cosmos-seg-tray" role="radiogroup" :aria-label="text.t('settings.x.intervalLabel')">
                            <button
                                v-for="mins in [30, 60, 120]"
                                :key="mins"
                                type="button"
                                class="cosmos-seg-option tabular-nums"
                                :data-active="xStatus.intervalMinutes === mins"
                                @click="void props.workbench.xUpdateConfig({intervalMinutes: mins})"
                            >{{ text.t("settings.bili.intervalMin", {n: mins}) }}</button>
                        </div>
                    </div>

                    <div class="cosmos-settings-well flex flex-col gap-1.5">
                        <div class="flex items-center justify-between gap-2 text-xs font-medium" style="color: var(--text-main);">
                            <span>{{ text.t("settings.bili.receiptTitle") }}</span>
                            <span
                                v-if="probes.x"
                                class="cosmos-pill"
                                :class="probes.x.phase === 'done' && probes.x.outcome.ok ? 'cosmos-pill-pine' : 'cosmos-pill-clay'"
                                data-cosmos-probe="x"
                            >{{ probeText(probes.x) }}</span>
                        </div>
                        <p v-for="stream in xStatus.streams" :key="stream.id" class="truncate font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-secondary);">
                            {{ stream.name }} · {{ lastRun(stream.lastRunAt) }} · {{ text.t("channels.items", {n: stream.itemCount}) }}
                        </p>
                        <p v-if="xStatus.streams.length === 0" class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">{{ text.t("channels.never") }}</p>
                    </div>

                    <div class="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
                        <Button size="sm" variant="subtle" icon-class="i-lucide-activity" :disabled="!xStatus.configured" data-cosmos-x-probe @click="void props.workbench.xProbe()">
                            {{ text.t("settings.x.probeBtn") }}
                        </Button>
                        <Button size="sm" variant="primary" icon-class="i-lucide-refresh-cw" :disabled="!xStatus.configured || xStatus.paused" :loading="xCollecting" data-cosmos-x-collect @click="void onCollectX()">
                            {{ text.t("settings.x.collectBtn") }}
                        </Button>
                    </div>
                </article>
            </template>
            <div v-else class="cosmos-settings-card lg:col-span-2">
                <p class="text-sm" style="color: var(--text-muted);">{{ text.t("channels.absent") }}</p>
            </div>
        </div>

        <!-- ===============================================================
             舞台 3：QQ (LLBot) —— 本机回环连接与脱敏监听群列表
             =============================================================== -->
        <div v-else-if="platform === 'qq'" class="grid grid-cols-1 gap-5 lg:grid-cols-[1.02fr_1fr]" data-cosmos-settings-stage="qq">
            <template v-if="qqConn !== null">
                <article class="cosmos-settings-card">
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.qq.connTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.qq.connSubtitle") }}</p>
                        </div>
                        <span class="cosmos-pill font-medium" :class="qqConn.hasToken ? 'cosmos-pill-pine' : ''">
                            {{ qqConn.hasToken ? text.t("settings.qq.badgeToken") : text.t("settings.qq.badgeNoToken") }}
                        </span>
                    </div>

                    <div class="flex flex-col gap-3">
                        <label class="flex flex-col gap-1.5">
                            <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.qq.urlLabel") }}</span>
                            <Input v-model="qqBaseUrl" autocomplete="off" :placeholder="text.t('settings.qq.urlPlaceholder')" data-cosmos-qq-url />
                        </label>
                        <label class="flex flex-col gap-1.5">
                            <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.qq.tokenLabel") }}</span>
                            <Input v-model="qqToken" type="password" autocomplete="off" :placeholder="text.t('settings.qq.tokenPlaceholder')" data-cosmos-qq-token />
                        </label>
                    </div>

                    <div class="cosmos-settings-well flex items-start gap-2.5">
                        <span class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px]" style="background: var(--accent-bg); color: var(--accent-text);" aria-hidden="true">
                            <span class="i-lucide-lock size-4" />
                        </span>
                        <div>
                            <p class="text-xs font-semibold" style="color: var(--text-main);">{{ text.t("settings.qq.guardTitle") }}</p>
                            <p class="mt-0.5 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.qq.guardDesc") }}</p>
                        </div>
                    </div>

                    <div v-if="probes.qq" role="status" class="cosmos-settings-well flex items-center justify-between gap-2 text-xs">
                        <span style="color: var(--text-secondary);">{{ probeText(probes.qq) }}</span>
                    </div>

                    <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                        <Button v-if="qqConn.hasToken" size="sm" variant="subtle" :disabled="qqSaving" @click="void onClearQqToken()">
                            {{ text.t("settings.qq.clearToken") }}
                        </Button>
                        <div class="ml-auto flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="subtle" :loading="qqSaving" data-cosmos-qq-save @click="void onSaveQqConn()">
                                {{ text.t("settings.qq.saveConn") }}
                            </Button>
                            <Button size="sm" variant="primary" icon-class="i-lucide-activity" data-cosmos-qq-probe @click="void props.workbench.probeQqChannel()">
                                {{ text.t("settings.qq.probeConn") }}
                            </Button>
                        </div>
                    </div>
                </article>

                <article class="cosmos-settings-card">
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.qq.groupsTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.qq.groupsSubtitle") }}</p>
                        </div>
                        <span class="cosmos-pill tabular-nums">{{ text.t("settings.qq.groupCount", {n: qqGroups?.length ?? 0}) }}</span>
                    </div>

                    <div v-if="qqGroups && qqGroups.length > 0" class="flex flex-col gap-2">
                        <div
                            v-for="group in qqGroups"
                            :key="group.id"
                            class="cosmos-settings-well flex items-center justify-between gap-3"
                            :data-cosmos-qq-group="group.id"
                        >
                            <div class="min-w-0 flex-1">
                                <p class="truncate text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ group.alias }}</p>
                                <p class="mt-0.5 truncate font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                    {{ group.maskedId }} · {{ text.t("channels.count", {n: group.messageCount}) }} · {{ lastRun(group.lastPolledAt) }}
                                </p>
                            </div>
                            <div class="flex shrink-0 items-center gap-2">
                                <Switch
                                    :model-value="group.enabled"
                                    :aria-label="group.alias"
                                    @update:model-value="(val: boolean) => void props.workbench.updateQqGroup(group.id, {enabled: val})"
                                />
                                <Button size="xs" variant="subtle" @click="void props.workbench.pollQqGroup(group.id)">{{ text.t("settings.qq.pollGroup") }}</Button>
                                <Button size="xs" variant="ghost" @click="void props.workbench.removeQqGroup(group.id)">{{ text.t("settings.qq.removeGroup") }}</Button>
                            </div>
                        </div>
                    </div>
                    <p v-else class="cosmos-settings-well text-xs" style="color: var(--text-muted);">{{ text.t("settings.qq.emptyGroups") }}</p>

                    <form class="mt-auto flex flex-col gap-2 pt-2" @submit.prevent="void onAddQqGroup()">
                        <div class="grid grid-cols-1 gap-2 sm:grid-cols-[1.1fr_1fr_auto]">
                            <Input v-model="qqNewAlias" autocomplete="off" :placeholder="text.t('settings.qq.aliasPlaceholder')" data-cosmos-qq-group-alias />
                            <Input v-model="qqNewGroupId" autocomplete="off" :placeholder="text.t('settings.qq.groupIdPlaceholder')" data-cosmos-qq-group-id />
                            <Button type="submit" size="sm" variant="primary" :disabled="!canAddQqGroup" :loading="qqAddingGroup" data-cosmos-qq-group-add>
                                {{ text.t("settings.qq.addGroup") }}
                            </Button>
                        </div>
                    </form>
                </article>
            </template>
            <div v-else class="cosmos-settings-card lg:col-span-2">
                <p class="text-sm" style="color: var(--text-muted);">{{ text.t("channels.absent") }}</p>
            </div>
        </div>

        <!-- ===============================================================
             舞台 4：RSS / RSSHub —— 宽幅试采订阅条 + 双列已订阅源卡片网格
             =============================================================== -->
        <div v-else class="flex flex-col gap-5" data-cosmos-settings-stage="rss">
            <template v-if="rssSources !== null">
                <article class="cosmos-settings-card">
                    <div class="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.rss.composerTitle") }}</h2>
                            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.rss.composerSubtitle") }}</p>
                        </div>
                        <div class="flex items-center gap-2">
                            <span class="cosmos-pill cosmos-pill-pine tabular-nums" data-cosmos-rss-total>{{ text.t("settings.rss.totalBadge", {n: rssSources.length}) }}</span>
                            <Button size="xs" variant="subtle" icon-class="i-lucide-refresh-cw" :loading="props.workbench.syncing.value" data-cosmos-rss-sync-all @click="void props.workbench.sync()">
                                {{ text.t("settings.syncAll") }}
                            </Button>
                        </div>
                    </div>

                    <form class="grid grid-cols-1 gap-2.5 md:grid-cols-[1.6fr_1fr_auto]" @submit.prevent="void onAddRss()">
                        <Input
                            v-model="rssUrl"
                            type="text"
                            autocomplete="off"
                            :placeholder="text.t('settings.rss.urlPlaceholder')"
                            data-cosmos-rss-url-input
                        />
                        <Input
                            v-model="rssName"
                            autocomplete="off"
                            :placeholder="text.t('settings.rss.namePlaceholder')"
                            data-cosmos-rss-name-input
                        />
                        <Button
                            type="submit"
                            variant="primary"
                            icon-class="i-lucide-plus"
                            :disabled="rssUrl.trim() === ''"
                            :loading="rssSubmitting"
                            data-cosmos-rss-add-btn
                        >{{ text.t("settings.rss.probeAndAdd") }}</Button>
                    </form>

                    <div class="flex flex-wrap items-center gap-2 text-xs" style="color: var(--text-muted);">
                        <span>{{ text.t("settings.rss.quickFill") }}</span>
                        <button
                            v-for="preset in RSS_PRESETS"
                            :key="preset.url"
                            type="button"
                            class="rounded-[var(--radius-pill)] px-2.5 py-1 text-[length:var(--text-xs)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent-text)]"
                            style="background: var(--bg-subtle); color: var(--text-secondary);"
                            @click="fillRssPreset(preset)"
                        >{{ preset.label }}</button>
                    </div>

                    <p
                        v-if="rssComposerStatus !== null"
                        role="status"
                        class="cosmos-settings-well text-xs"
                        :style="{
                            background: rssComposerStatus.ok ? 'var(--accent-bg)' : 'var(--cosmos-clay-bg)',
                            color: rssComposerStatus.ok ? 'var(--accent-text)' : 'var(--cosmos-clay)',
                        }"
                        data-cosmos-rss-probe-status
                    >{{ rssComposerStatus.message }}</p>
                </article>

                <div v-if="rssSources.length > 0" class="grid grid-cols-1 gap-3.5 md:grid-cols-2" data-cosmos-rss-grid>
                    <article
                        v-for="feed in rssSources"
                        :key="feed.id"
                        class="cosmos-settings-card !gap-3 !p-4 transition-opacity duration-[var(--motion-fast)]"
                        :class="feed.enabled ? '' : 'opacity-65'"
                        :data-cosmos-rss-card="feed.id"
                    >
                        <div class="flex items-start justify-between gap-2.5">
                            <div class="min-w-0 flex-1">
                                <h3 class="truncate text-[14.5px] font-semibold" style="color: var(--text-main);">{{ feed.name }}</h3>
                                <p class="mt-0.5 truncate font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">{{ feed.url }}</p>
                            </div>
                            <Switch
                                :model-value="feed.enabled"
                                :aria-label="feed.name"
                                :data-cosmos-rss-toggle="feed.id"
                                @update:model-value="(val: boolean) => void props.workbench.updateRssSource(feed.id, {enabled: val})"
                            />
                        </div>

                        <div class="flex flex-wrap items-center gap-1.5 text-[length:var(--text-xs)]">
                            <span class="cosmos-pill" :class="feed.enabled ? 'cosmos-pill-pine' : ''">{{ feed.enabled ? text.t("settings.rss.enabled") : text.t("settings.rss.paused") }}</span>
                            <span class="cosmos-pill tabular-nums">{{ text.t("settings.rss.interval", {n: feed.intervalMinutes ?? 30}) }}</span>
                            <span class="cosmos-pill">{{ lastRun(feed.lastRunAt) }}</span>
                            <span
                                v-if="probes[feed.id]"
                                class="cosmos-pill"
                                :class="probeClass(probes[feed.id])"
                            >{{ probeText(probes[feed.id]) }}</span>
                        </div>

                        <p v-if="feed.lastError" class="truncate text-xs" style="color: var(--cosmos-clay);">{{ feed.lastError }}</p>

                        <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div class="flex items-center gap-1.5">
                                <Button size="xs" variant="subtle" @click="void props.workbench.probeRssSource(feed.id)">{{ text.t("settings.rss.probe") }}</Button>
                                <Button size="xs" variant="subtle" :loading="rssCollectingId === feed.id" @click="void onCollectRss(feed.id)">{{ text.t("settings.rss.collect") }}</Button>
                            </div>
                            <Button size="xs" variant="ghost" :data-cosmos-rss-delete="feed.id" @click="void props.workbench.removeRssSource(feed.id)">
                                {{ text.t("settings.rss.remove") }}
                            </Button>
                        </div>
                    </article>
                </div>
                <div v-else class="cosmos-settings-card">
                    <p class="text-sm" style="color: var(--text-muted);">{{ text.t("settings.rss.empty") }}</p>
                </div>
            </template>
            <div v-else class="cosmos-settings-card">
                <p class="text-sm" style="color: var(--text-muted);">{{ text.t("channels.absent") }}</p>
            </div>
        </div>
    </section>
</template>
