<script setup lang="ts">
/**
 * 插件页第 2 轮原型主视图（w00038 t03 切片 7 + t04 切片 5，同名 .md）。
 *
 * 参照 `ProvidersPage` 与 `ProfileSettingsPage` 的两栏 fill 版式：
 * - 左栏：`市场` 置顶（同“全部模型”），下方 `需处理 / 第三方 / 内置` 分组列表，底部固定更新与安装入口；
 * - 右栏：所选插件详情或市场视图，底部常驻生效提示与“立即重启”（上边线在右栏内收住，不与竖线相交）；
 * - 宽 ≤ 600px 时左栏收成顶部 `Select` 下拉加“安装”，并保留“检查更新 / 全部更新”；
 * - 统一确认框直接复用第 1 轮 `PluginsConfirmDialog.vue`。
 */
import {Button, ModalDialog, Notification, Select} from "@notnotype/nb-ui/components";
import type {SelectOption, Tone} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";

import {
    addMarket,
    checkUpdates,
    classifyPluginStatuses,
    computeAttentionSummary,
    install,
    isPluginAttention,
    isPluginUpdatable,
    isRemoteSourceInput,
    isUninstalling,
    refreshMarket,
    removeMarket,
    search,
    setOfficialEnabled,
    setPinned,
    setPluginEnabled,
    shouldConfirmUpdate,
    simulateBanRefresh,
    sortThirdPartyPlugins,
    stage,
    stageUpdate,
    uninstallPlugin,
} from "./model";
import type {ActionFailure, BanNotice, DraftWorldState, InstallPreview, MarketSearchResult, PluginEntry} from "./model";
import PluginsConfirmDialog from "./PluginsConfirmDialog.vue";
import PluginsTwoPaneDetail from "./PluginsTwoPaneDetail.vue";
import PluginsTwoPaneInstallDialog from "./PluginsTwoPaneInstallDialog.vue";
import PluginsTwoPaneMarket from "./PluginsTwoPaneMarket.vue";
import PluginsTwoPaneRail from "./PluginsTwoPaneRail.vue";
import {createR2InitialWorld} from "./samples";

defineOptions({name: "PluginsTwoPaneSettingsView"});

const props = withDefaults(defineProps<{
    initialSelection?: string;
    preset?: "default" | "clean";
    initialInstallOpen?: boolean;
    initialSourceInput?: string;
    initialSearchQuery?: string;
    networkDelayMs?: number;
    stageDelayMs?: number;
}>(), {
    initialSelection: "inkworks.scene-cards",
    preset: "default",
    initialInstallOpen: false,
    initialSourceInput: "",
    initialSearchQuery: "",
    networkDelayMs: 520,
    stageDelayMs: 1200,
});

const emit = defineEmits<{
    (event: "select", target: string): void;
    (event: "action", name: string, detail: Record<string, unknown>): void;
}>();

const world = ref<DraftWorldState>(createR2InitialWorld(props.preset));
const selected = ref<string>(props.initialSelection);
const searchQuery = ref(props.initialSearchQuery);
const marketScope = ref("all");

// 安装输入对话框状态
const installOpen = ref(props.initialInstallOpen);
const sourceInput = ref(props.initialSourceInput);
const staging = ref(false);
const installError = ref<ActionFailure | null>(null);
const installNote = ref("");
/** 安装框关闭动画完成后再打开统一确认框（浮层交接不靠固定毫秒数）。 */
const queuedConfirmPreview = ref<InstallPreview | null>(null);

// 详情页行内错误与底部状态播报
const detailError = ref<ActionFailure | null>(null);
const liveNote = ref("");

// 异步进行中标记
const checking = ref(false);
const updatingPluginId = ref<string | null>(null);
const updatingAll = ref(false);
const stagingMarketPluginId = ref<string | null>(null);
const refreshingMarkets = ref<string[]>([]);
const restartingBusy = ref(false);

// “全部更新”暂停 / 续跑队列
const pendingUpdateQueue = ref<string[]>([]);
const updateAllAutoCount = ref(0);
const updateAllPaused = ref(false);
const resumeQueueAfterConfirm = ref(false);

// 统一安装 / 升级 / 降级 / 换来源确认框（复用 r1）
const confirmOpen = ref(false);
const confirmPreview = ref<InstallPreview | null>(null);
const confirmBusy = ref(false);
const confirmError = ref("");
const confirmPauseNote = ref("");

// 卸载确认框（打开时定住目标，不跟着当前选中项卸载）
const uninstallOpen = ref(false);
const uninstallTarget = ref<PluginEntry | null>(null);
const uninstallBusy = ref(false);

// 封禁模拟通知浮层
const banNotice = ref<BanNotice | null>(null);
const restartStatusRef = ref<HTMLElement | null>(null);
const installDialogRef = ref<InstanceType<typeof PluginsTwoPaneInstallDialog> | null>(null);

// 定时器管理：支持取消获取与卸载清理
const pendingTimers = new Set<number>();
let cancelStagingFn: (() => void) | null = null;

function waitCancellable(ms: number): {readonly promise: Promise<boolean>; readonly cancel: () => void} {
    let timerId: number | null = null;
    let settled = false;
    let resolveFn: (completed: boolean) => void = () => undefined;
    const promise = new Promise<boolean>((resolve) => {
        resolveFn = resolve;
        timerId = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            if (timerId !== null) pendingTimers.delete(timerId);
            resolve(true);
        }, Math.max(0, ms));
        pendingTimers.add(timerId);
    });
    const cancel = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
            window.clearTimeout(timerId);
            pendingTimers.delete(timerId);
        }
        resolveFn(false);
    };
    return {promise, cancel};
}

function clearAllTimers(): void {
    cancelStagingFn?.();
    cancelStagingFn = null;
    for (const id of pendingTimers) window.clearTimeout(id);
    pendingTimers.clear();
}

onBeforeUnmount(clearAllTimers);

const sortedThirdParty = computed(() => sortThirdPartyPlugins(world.value.plugins));
const attentionPlugins = computed(() => sortedThirdParty.value.filter(isPluginAttention));
const otherThirdParty = computed(() => sortedThirdParty.value.filter((item) => !isPluginAttention(item)));
const builtinPlugins = computed(() =>
    [...world.value.plugins]
        .filter((item) => item.source === "builtin")
        .sort((left, right) => left.id.localeCompare(right.id)),
);

const attention = computed(() => computeAttentionSummary(world.value.plugins));
const totalCatalogCount = computed(() => search(world.value, "", "all").length);
const marketResults = computed(() => search(world.value, searchQuery.value, marketScope.value));

const pendingPluginCount = computed(() => world.value.plugins.filter((item) => item.pending.length > 0).length);
const hasPending = computed(() => pendingPluginCount.value > 0);
const restarting = computed(() => world.value.restarting);
const globalBusy = computed(
    () =>
        restarting.value ||
        restartingBusy.value ||
        staging.value ||
        checking.value ||
        updatingAll.value ||
        updatingPluginId.value !== null ||
        confirmBusy.value ||
        uninstallBusy.value,
);

const currentPlugin = computed<PluginEntry | null>(() => {
    if (selected.value === "market") return null;
    return world.value.plugins.find((item) => item.id === selected.value) ?? null;
});

// 若初始或当前选中项不存在，回到第一个第三方插件或市场。
watch(
    [() => world.value.plugins, selected],
    ([plugins, current]) => {
        if (current === "market") return;
        if (plugins.some((item) => item.id === current)) return;
        const first = sortedThirdParty.value[0]?.id ?? builtinPlugins.value[0]?.id ?? "market";
        selected.value = first;
    },
    {immediate: true},
);

watch(selected, (next) => {
    detailError.value = null;
    emit("select", next);
});

const RAIL_TONE_TO_SELECT: Readonly<Record<string, Tone>> = {
    danger: "danger",
    warning: "warning",
    accent: "accent",
};

const pickerOptions = computed<SelectOption[]>(() => {
    const toOption = (item: PluginEntry): SelectOption => {
        const summary = classifyPluginStatuses(item, world.value.markets);
        const dotTone = summary.rail ? RAIL_TONE_TO_SELECT[summary.rail.tone] : undefined;
        return {
            value: item.id,
            label: item.displayName ?? item.id,
            description: summary.pickerDescription,
            ...(dotTone ? {tone: dotTone} : {iconClass: item.icon || (item.source === "builtin" ? "i-lucide-box" : "i-lucide-puzzle")}),
        };
    };
    return [
        {
            value: "market",
            label: "市场",
            description: `${totalCatalogCount.value} 个可用`,
            iconClass: "i-lucide-store",
        },
        ...attentionPlugins.value.map(toOption),
        ...otherThirdParty.value.map(toOption),
        ...builtinPlugins.value.map(toOption),
    ];
});

const restartText = computed(() => {
    if (restarting.value || restartingBusy.value) return "正在重启 NeuroBook…";
    if (hasPending.value) return `有 ${pendingPluginCount.value} 个插件的改动待重启生效`;
    return "所有变化在下一次启动后生效";
});

function selectTarget(target: string): void {
    selected.value = target;
}

// ---- 安装入口与统一获取 ----
function openInstallDialog(): void {
    if (globalBusy.value) return;
    installError.value = null;
    installNote.value = "";
    installOpen.value = true;
}

function handleSourceChange(value: string): void {
    sourceInput.value = value;
    if (installError.value !== null) installError.value = null;
    if (installNote.value !== "") installNote.value = "";
}

async function submitInstallSource(): Promise<void> {
    if (staging.value || restarting.value) return;
    const raw = sourceInput.value.trim();
    if (raw === "") return;

    installError.value = null;
    installNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";
    updateAllPaused.value = false;
    pendingUpdateQueue.value = [];

    if (isRemoteSourceInput(raw)) {
        staging.value = true;
        const job = waitCancellable(props.stageDelayMs);
        cancelStagingFn = job.cancel;
        emit("action", "stage:start", {source: raw});
        const completed = await job.promise;
        cancelStagingFn = null;
        staging.value = false;
        if (!completed) {
            installNote.value = `已取消获取 ${raw}`;
            emit("action", "stage:cancel", {source: raw});
            return;
        }
    }

    const res = stage(world.value, raw);
    if (!res.ok) {
        installError.value = res.error;
        emit("action", "stage:failed", {source: raw, code: res.error.code});
        return;
    }

    queuedConfirmPreview.value = res.value;
    installOpen.value = false;
    emit("action", "stage:ready", {id: res.value.id, version: res.value.version, relation: res.value.relation});
}

function cancelStaging(): void {
    cancelStagingFn?.();
}

function pickLocalPackage(): void {
    if (staging.value || restarting.value) return;
    const samplePath = "/home/writer/downloads/outline-tree-0.4.0.nbook.zip";
    sourceInput.value = samplePath;
    void submitInstallSource();
}

function handleInstallDialogClosed(): void {
    if (queuedConfirmPreview.value === null) return;
    confirmPreview.value = queuedConfirmPreview.value;
    queuedConfirmPreview.value = null;
    confirmPauseNote.value = "";
    confirmError.value = "";
    confirmOpen.value = true;
}

// ---- 统一确认框提交与关闭 ----
async function confirmInstall(): Promise<void> {
    if (!confirmPreview.value || confirmBusy.value) return;
    const preview = confirmPreview.value;
    confirmBusy.value = true;
    confirmError.value = "";
    const job = waitCancellable(Math.min(340, props.networkDelayMs));
    const completed = await job.promise;
    confirmBusy.value = false;
    if (!completed) return;

    const {state} = install(world.value, preview);
    world.value = state;
    sourceInput.value = "";
    installError.value = null;
    installNote.value = "";
    detailError.value = null;

    if (updateAllPaused.value) {
        updateAllAutoCount.value += 1;
        resumeQueueAfterConfirm.value = true;
    } else {
        selected.value = preview.id;
        liveNote.value = preview.relation === "same-content"
            ? `已更新 ${preview.displayName ?? preview.id} 的来源记录`
            : "";
    }

    confirmOpen.value = false;
    emit("action", "install:commit", {id: preview.id, version: preview.version, relation: preview.relation});
}

function handleConfirmClosed(): void {
    confirmPauseNote.value = "";
    confirmError.value = "";

    if (resumeQueueAfterConfirm.value) {
        resumeQueueAfterConfirm.value = false;
        const rest = [...pendingUpdateQueue.value];
        const done = updateAllAutoCount.value;
        pendingUpdateQueue.value = [];
        updateAllPaused.value = false;
        if (rest.length > 0) {
            void runUpdateQueue(rest, done);
        } else {
            updateAllAutoCount.value = 0;
            liveNote.value = `已完成全部更新（共 ${done} 个）`;
            emit("action", "update-all:done", {installed: done});
        }
        return;
    }

    if (updateAllPaused.value) {
        const skipped = pendingUpdateQueue.value.length;
        pendingUpdateQueue.value = [];
        updateAllPaused.value = false;
        updateAllAutoCount.value = 0;
        liveNote.value = skipped > 0
            ? `已停止全部更新，其余 ${skipped} 个保持原版本`
            : "已停止全部更新";
        emit("action", "update-all:stopped", {skipped});
    }
}

// ---- 检查更新 / 单个更新 / 全部更新（遇确认停下，确认后继续，取消则停止） ----
async function handleCheckUpdates(): Promise<void> {
    if (globalBusy.value) return;
    detailError.value = null;
    liveNote.value = "";
    checking.value = true;
    emit("action", "check-updates:start", {});
    const job = waitCancellable(props.networkDelayMs);
    const completed = await job.promise;
    checking.value = false;
    if (!completed) return;

    const {state, foundCount} = checkUpdates(world.value, "刚刚");
    world.value = state;
    liveNote.value = foundCount > 0 ? `检查完成，${foundCount} 个可更新` : "检查完成，均已是最新兼容版本";
    emit("action", "check-updates:done", {foundCount});
}

async function handleSingleUpdate(plugin: PluginEntry): Promise<void> {
    if (globalBusy.value) return;
    detailError.value = null;
    liveNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";
    updateAllPaused.value = false;
    pendingUpdateQueue.value = [];
    updatingPluginId.value = plugin.id;
    emit("action", "update:start", {id: plugin.id});

    const job = waitCancellable(Math.min(480, props.networkDelayMs));
    const completed = await job.promise;
    updatingPluginId.value = null;
    if (!completed) return;

    const staged = stageUpdate(world.value, plugin.id);
    if (!staged.ok) {
        detailError.value = staged.error;
        return;
    }
    if (shouldConfirmUpdate(staged.value)) {
        confirmPreview.value = staged.value;
        confirmOpen.value = true;
        emit("action", "update:confirm-required", {id: plugin.id, version: staged.value.version});
        return;
    }
    world.value = install(world.value, staged.value).state;
    liveNote.value = `${plugin.displayName ?? plugin.id} 已待升级到 ${staged.value.version}`;
    emit("action", "update:silent-installed", {id: plugin.id, version: staged.value.version});
}

async function runUpdateQueue(queue: readonly string[], startInstalled: number): Promise<void> {
    let installedCount = startInstalled;
    updatingAll.value = true;

    for (let index = 0; index < queue.length; index += 1) {
        const id = queue[index]!;
        const target = world.value.plugins.find((item) => item.id === id);
        if (!target || !isPluginUpdatable(target)) continue;

        updatingPluginId.value = id;
        const job = waitCancellable(Math.min(460, props.networkDelayMs));
        const completed = await job.promise;
        if (!completed) {
            updatingPluginId.value = null;
            updatingAll.value = false;
            return;
        }

        const staged = stageUpdate(world.value, id);
        if (!staged.ok) {
            updatingPluginId.value = null;
            updatingAll.value = false;
            selected.value = id;
            detailError.value = staged.error;
            pendingUpdateQueue.value = [];
            updateAllPaused.value = false;
            updateAllAutoCount.value = 0;
            return;
        }

        if (shouldConfirmUpdate(staged.value)) {
            const rest = queue.slice(index + 1);
            updatingPluginId.value = null;
            updatingAll.value = false;
            pendingUpdateQueue.value = [...rest];
            updateAllAutoCount.value = installedCount;
            updateAllPaused.value = true;
            selected.value = id;
            confirmPreview.value = staged.value;
            if (installedCount > 0 && rest.length > 0) {
                confirmPauseNote.value = `已自动更新 ${installedCount} 个；升级后继续更新其余 ${rest.length} 个`;
            } else if (installedCount > 0) {
                confirmPauseNote.value = `已自动更新 ${installedCount} 个；此插件需确认后升级`;
            } else if (rest.length > 0) {
                confirmPauseNote.value = `升级后继续更新其余 ${rest.length} 个；取消则停止`;
            } else {
                confirmPauseNote.value = "此插件存在变更提醒，确认后升级";
            }
            confirmOpen.value = true;
            emit("action", "update-all:paused", {id, autoInstalled: installedCount, remaining: rest.length});
            return;
        }

        world.value = install(world.value, staged.value).state;
        installedCount += 1;
        emit("action", "update-all:item-installed", {id, version: staged.value.version});
    }

    updatingPluginId.value = null;
    updatingAll.value = false;
    pendingUpdateQueue.value = [];
    updateAllPaused.value = false;
    updateAllAutoCount.value = 0;
    liveNote.value = installedCount > 0 ? `已完成全部更新（共 ${installedCount} 个）` : "";
    emit("action", "update-all:done", {installed: installedCount});
}

function handleUpdateAll(): void {
    if (globalBusy.value) return;
    const queue = sortedThirdParty.value.filter(isPluginUpdatable).map((item) => item.id);
    if (queue.length === 0) return;

    detailError.value = null;
    liveNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";
    emit("action", "update-all:start", {queue});
    void runUpdateQueue(queue, 0);
}

// ---- 插件单项操作 ----
function handleToggle(plugin: PluginEntry, enabled: boolean): void {
    if (globalBusy.value || plugin.banned.length > 0 || isUninstalling(plugin)) return;
    detailError.value = null;
    liveNote.value = "";
    world.value = setPluginEnabled(world.value, plugin.id, enabled);
    emit("action", enabled ? "enable" : "disable", {id: plugin.id});
}

function handlePin(plugin: PluginEntry, pinned: boolean): void {
    if (globalBusy.value || plugin.origin?.kind === "local" || plugin.banned.length > 0 || isUninstalling(plugin)) return;
    detailError.value = null;
    world.value = setPinned(world.value, plugin.id, pinned);
    liveNote.value = pinned
        ? `已将 ${plugin.displayName ?? plugin.id} 固定在 ${plugin.version}`
        : `已取消固定 ${plugin.displayName ?? plugin.id}`;
    emit("action", pinned ? "pin" : "unpin", {id: plugin.id});
}

function openUninstallDialog(plugin: PluginEntry): void {
    if (globalBusy.value || isUninstalling(plugin)) return;
    uninstallTarget.value = plugin;
    uninstallOpen.value = true;
}

async function confirmUninstall(): Promise<void> {
    if (!uninstallTarget.value || uninstallBusy.value) return;
    const target = uninstallTarget.value;
    uninstallBusy.value = true;
    const job = waitCancellable(Math.min(300, props.networkDelayMs));
    const completed = await job.promise;
    uninstallBusy.value = false;
    if (!completed) return;

    world.value = uninstallPlugin(world.value, target.id);
    uninstallOpen.value = false;
    liveNote.value = `${target.displayName ?? target.id} 将在重启后卸载`;
    emit("action", "uninstall", {id: target.id});
}

// ---- 立即重启 ----
async function handleRestartNow(): Promise<void> {
    if (globalBusy.value || !hasPending.value) return;
    restartingBusy.value = true;
    emit("action", "restart:request", {});
    const job = waitCancellable(Math.min(420, props.networkDelayMs));
    const completed = await job.promise;
    restartingBusy.value = false;
    if (!completed) return;

    world.value = {...world.value, restarting: true};
    banNotice.value = null;
    liveNote.value = "";
    await nextTick();
    restartStatusRef.value?.focus();
    emit("action", "restart:accepted", {});
}

// ---- 市场操作 ----
async function handleRefreshMarket(key: string): Promise<void> {
    if (refreshingMarkets.value.includes(key) || restarting.value) return;
    refreshingMarkets.value = [...refreshingMarkets.value, key];
    emit("action", "market:refresh-start", {key});
    const job = waitCancellable(props.networkDelayMs);
    const completed = await job.promise;
    refreshingMarkets.value = refreshingMarkets.value.filter((item) => item !== key);
    if (!completed) return;

    world.value = refreshMarket(world.value, key, "刚刚");
    emit("action", "market:refresh-done", {key});
}

function handleToggleOfficial(enabled: boolean): void {
    if (globalBusy.value) return;
    world.value = setOfficialEnabled(world.value, enabled);
    emit("action", "market:toggle-official", {enabled});
}

function handleRemoveMarket(key: string): void {
    if (globalBusy.value) return;
    world.value = removeMarket(world.value, key);
    emit("action", "market:remove", {key});
}

async function handleAddMarket(rawUrl: string): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}> {
    emit("action", "market:add-start", {url: rawUrl});
    const job = waitCancellable(props.networkDelayMs);
    const completed = await job.promise;
    if (!completed) return {ok: false, reason: "已取消"};

    const res = addMarket(world.value, rawUrl, "刚刚");
    if (!res.ok) {
        emit("action", "market:add-failed", {url: rawUrl, code: res.error.code});
        return {ok: false, reason: res.error.reason};
    }
    world.value = res.value.state;
    emit("action", "market:add-done", {key: res.value.market.key, url: res.value.market.url});
    return {ok: true};
}

async function handleMarketInstall(item: MarketSearchResult): Promise<void> {
    if (globalBusy.value) return;
    const token = `${item.market}:${item.id}`;
    stagingMarketPluginId.value = token;
    confirmPauseNote.value = "";
    confirmError.value = "";
    updateAllPaused.value = false;
    pendingUpdateQueue.value = [];
    emit("action", "market:stage-start", {token});

    const job = waitCancellable(Math.min(480, props.networkDelayMs));
    const completed = await job.promise;
    stagingMarketPluginId.value = null;
    if (!completed) return;

    const res = stage(world.value, token);
    if (!res.ok) {
        liveNote.value = res.error.reason;
        return;
    }
    confirmPreview.value = res.value;
    confirmOpen.value = true;
    emit("action", "market:stage-ready", {id: res.value.id, version: res.value.version});
}

// ---- 供 Lab 夹具驱动的模拟方法（产品本体无模拟按钮） ----
function triggerBan(): boolean {
    const {state, notice} = simulateBanRefresh(world.value);
    if (!notice) return false;
    world.value = state;
    banNotice.value = notice;
    emit("action", "ban:simulated", {id: notice.pluginId, market: notice.marketName});
    return true;
}

function openInstallWith(value: string): void {
    if (staging.value || restarting.value) return;
    sourceInput.value = value;
    installError.value = null;
    installNote.value = "";
    installOpen.value = true;
    void nextTick(() => installDialogRef.value?.focusInput());
}

function resetWorld(): void {
    clearAllTimers();
    world.value = createR2InitialWorld(props.preset);
    selected.value = props.initialSelection;
    searchQuery.value = props.initialSearchQuery;
    marketScope.value = "all";
    installOpen.value = props.initialInstallOpen;
    sourceInput.value = props.initialSourceInput;
    staging.value = false;
    installError.value = null;
    installNote.value = "";
    queuedConfirmPreview.value = null;
    detailError.value = null;
    liveNote.value = "";
    checking.value = false;
    updatingPluginId.value = null;
    updatingAll.value = false;
    stagingMarketPluginId.value = null;
    refreshingMarkets.value = [];
    restartingBusy.value = false;
    pendingUpdateQueue.value = [];
    updateAllAutoCount.value = 0;
    updateAllPaused.value = false;
    resumeQueueAfterConfirm.value = false;
    confirmOpen.value = false;
    confirmPreview.value = null;
    confirmBusy.value = false;
    confirmError.value = "";
    confirmPauseNote.value = "";
    uninstallOpen.value = false;
    uninstallTarget.value = null;
    uninstallBusy.value = false;
    banNotice.value = null;
    emit("action", "world:reset", {});
}

defineExpose({triggerBan, openInstallWith, resetWorld});
</script>

<template>
    <div class="plugins-page" data-plugins-two-pane>
        <Transition name="plugins-toast">
            <div v-if="banNotice !== null" class="plugins-page__toast" data-plugin-ban-toast>
                <div class="plugins-page__toast-card">
                    <Notification
                        tone="warning"
                        dismissible
                        :message="`${banNotice.pluginName} 已被${banNotice.marketName}封禁：${banNotice.reason}。下次启动起不再加载。`"
                        action-label="查看插件"
                        @action="() => { if (banNotice) selected = banNotice.pluginId; banNotice = null; }"
                        @dismiss="banNotice = null"
                    />
                </div>
            </div>
        </Transition>

        <div class="plugins-page__split">
            <PluginsTwoPaneRail
                class="plugins-page__rail"
                :attention-plugins="attentionPlugins"
                :other-third-party="otherThirdParty"
                :builtin-plugins="builtinPlugins"
                :markets="world.markets"
                :market-count="totalCatalogCount"
                :current="selected"
                :updatable-count="attention.updatable"
                :last-checked-at="world.lastCheckedAt"
                :checking="checking"
                :updating-all="updatingAll"
                :updating-plugin-id="updatingPluginId"
                :global-busy="globalBusy"
                @select="selectTarget"
                @install="openInstallDialog"
                @check-updates="handleCheckUpdates"
                @update-all="handleUpdateAll"
            />

            <div class="plugins-page__main">
                <div class="plugins-page__picker" data-plugins-narrow-picker>
                    <div class="plugins-page__picker-row">
                        <Select
                            class="plugins-page__picker-select"
                            :model-value="selected"
                            :options="pickerOptions"
                            size="sm"
                            aria-label="选择插件或市场"
                            data-plugin-picker
                            @update:model-value="selectTarget"
                        />
                        <Button
                            size="sm"
                            variant="ghost"
                            icon-class="i-lucide-plus"
                            :disabled="globalBusy"
                            data-plugin-open-install-narrow
                            @click="openInstallDialog"
                        >
                            安装
                        </Button>
                    </div>
                    <div class="plugins-page__picker-actions">
                        <span class="plugins-page__picker-meta">上次检查：{{ world.lastCheckedAt }}</span>
                        <div class="plugins-page__picker-btns">
                            <Button
                                v-if="attention.updatable > 0"
                                size="sm"
                                variant="secondary"
                                :loading="updatingAll"
                                :disabled="globalBusy && !updatingAll"
                                data-plugin-update-all-narrow
                                @click="handleUpdateAll"
                            >
                                {{ updatingAll ? "正在更新…" : `全部更新 ${attention.updatable}` }}
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                icon-class="i-lucide-refresh-cw"
                                :loading="checking"
                                :disabled="globalBusy && !checking"
                                data-plugin-check-updates-narrow
                                @click="handleCheckUpdates"
                            >
                                {{ checking ? "检查中…" : "检查更新" }}
                            </Button>
                        </div>
                    </div>
                </div>

                <div class="plugins-page__scroll nb-ui-scrollbar-thin">
                    <Transition name="nb-ui-switch" mode="out-in">
                        <PluginsTwoPaneMarket
                            v-if="selected === 'market'"
                            key="market"
                            :markets="world.markets"
                            :results="marketResults"
                            :total-catalog-count="totalCatalogCount"
                            :search-query="searchQuery"
                            :market-scope="marketScope"
                            :refreshing-keys="refreshingMarkets"
                            :staging-market-plugin-id="stagingMarketPluginId"
                            :global-busy="globalBusy"
                            :on-add-market="handleAddMarket"
                            @update:search-query="(val) => (searchQuery = val)"
                            @update:market-scope="(val) => (marketScope = val)"
                            @refresh-market="handleRefreshMarket"
                            @toggle-official="handleToggleOfficial"
                            @remove-market="handleRemoveMarket"
                            @install-plugin="handleMarketInstall"
                        />
                        <PluginsTwoPaneDetail
                            v-else-if="currentPlugin !== null"
                            :key="currentPlugin.id"
                            :plugin="currentPlugin"
                            :markets="world.markets"
                            :updating-this="updatingPluginId === currentPlugin.id"
                            :checking="checking"
                            :global-busy="globalBusy"
                            :detail-error="detailError"
                            @toggle="(enabled) => handleToggle(currentPlugin!, enabled)"
                            @pin="(pinned) => handlePin(currentPlugin!, pinned)"
                            @uninstall="openUninstallDialog(currentPlugin!)"
                            @update="handleSingleUpdate(currentPlugin!)"
                            @check-updates="handleCheckUpdates"
                        />
                    </Transition>
                </div>

                <footer
                    class="plugins-page__footer"
                    :class="{'plugins-page__footer--pending': hasPending}"
                    data-plugins-restart
                >
                    <span
                        class="plugins-page__footer-icon"
                        :class="hasPending ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
                        aria-hidden="true"
                    />
                    <span
                        ref="restartStatusRef"
                        class="plugins-page__footer-text"
                        role="status"
                        tabindex="-1"
                    >
                        <span>{{ restartText }}</span>
                        <span v-if="liveNote" class="plugins-page__footer-note" data-plugins-live-note>
                            · {{ liveNote }}
                        </span>
                    </span>
                    <Button
                        v-if="hasPending"
                        size="sm"
                        variant="secondary"
                        class="plugins-page__restart-btn"
                        :loading="restartingBusy || restarting"
                        :disabled="restarting || (globalBusy && !restartingBusy)"
                        data-plugins-restart-btn
                        @click="handleRestartNow"
                    >
                        {{ restarting || restartingBusy ? "正在重启…" : "立即重启" }}
                    </Button>
                </footer>
            </div>
        </div>

        <PluginsTwoPaneInstallDialog
            ref="installDialogRef"
            :open="installOpen"
            :source="sourceInput"
            :staging="staging"
            :error="installError"
            :note="installNote"
            @update:open="(val) => (installOpen = val)"
            @update:source="handleSourceChange"
            @submit="submitInstallSource"
            @cancel-stage="cancelStaging"
            @pick-local="pickLocalPackage"
            @closed="handleInstallDialogClosed"
        />

        <PluginsConfirmDialog
            :open="confirmOpen"
            :preview="confirmPreview"
            :markets="world.markets"
            :busy="confirmBusy"
            :error="confirmError"
            :pause-note="confirmPauseNote"
            @update:open="(val) => (confirmOpen = val)"
            @confirm="confirmInstall"
            @closed="handleConfirmClosed"
        />

        <!-- 模态：卸载插件会在重启后删除安装目录且重启前不可撤回，需在框内等待提交结果。 -->
        <ModalDialog :dirty="false"
            :open="uninstallOpen"
            size="sm"
            title="卸载插件"
            :busy="uninstallBusy"
            :close-on-overlay="false"
            data-plugin-uninstall-dialog
            @update:open="(val) => { if (!uninstallBusy) uninstallOpen = val; }"
            @closed="uninstallTarget = null"
        >
            <p v-if="uninstallTarget !== null" class="plugins-page__uninstall-body">
                卸载 {{ uninstallTarget.displayName ?? uninstallTarget.id }}（<code>{{ uninstallTarget.id }}</code>）？重启后删除插件的安装目录，配置与私有数据保留。确认后到重启之前不能撤回。
            </p>
            <template #footer="{cancel}">
                <Button class="flex-1" variant="secondary" :disabled="uninstallBusy" @click="cancel">取消</Button>
                <Button
                    class="flex-1"
                    variant="danger"
                    :loading="uninstallBusy"
                    data-plugin-uninstall-confirm
                    @click="confirmUninstall"
                >
                    {{ uninstallBusy ? "正在卸载…" : "卸载" }}
                </Button>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.plugins-page {
    position: relative;
    height: 100%;
    min-height: 0;
    container-type: inline-size;
    color: var(--text-main);
}

.plugins-page__toast {
    position: sticky;
    top: 0;
    z-index: 20;
    height: 0;
    overflow: visible;
    pointer-events: none;
    display: flex;
    justify-content: flex-end;
}

.plugins-page__toast-card {
    width: min(380px, calc(100% - var(--space-4)));
    padding-top: var(--space-1);
    pointer-events: auto;
}

.plugins-toast-enter-active {
    transition: opacity var(--motion-enter) var(--ease-layout), transform var(--motion-enter) var(--ease-layout);
}

.plugins-toast-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave), transform var(--motion-fast) var(--ease-dialog-leave);
}

.plugins-toast-enter-from,
.plugins-toast-leave-to {
    opacity: 0;
    transform: translateY(-8px);
}

.plugins-page__split {
    display: flex;
    height: 100%;
    min-height: 0;
    gap: var(--space-5);
}

.plugins-page__main {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

/* 两侧留内边距防止贴边控件的焦点环被滚动容器裁切（同 ProvidersPage / ProfileSettingsPage）。 */
.plugins-page__scroll {
    min-width: 0;
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: var(--space-2) var(--space-2) var(--space-5);
}

/* 底部生效提示栏：上边线只在右栏内部绘制，不延伸穿过左栏竖线。 */
.plugins-page__footer {
    display: flex;
    min-height: calc(var(--control-h-sm) + var(--space-3));
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-2) 0;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
    user-select: none;
    transition: color var(--motion-fast) var(--ease-layout);
}

.plugins-page__footer--pending {
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.plugins-page__footer-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    transition: color var(--motion-fast) var(--ease-layout);
}

.plugins-page__footer-text {
    min-width: 0;
    flex: 1 1 0;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.plugins-page__footer-text:focus {
    outline: none;
}

.plugins-page__footer-note {
    color: var(--text-secondary);
}

.plugins-page__restart-btn {
    flex-shrink: 0;
}

.plugins-page__picker {
    display: none;
}

.plugins-page__uninstall-body {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugins-page__uninstall-body code {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-main);
}

/* 页面不到 600px：左栏收成顶部下拉加“安装”（断点与 ProvidersPage / ProfileSettingsPage 一致）。 */
@container (max-width: 600px) {
    .plugins-page__rail {
        display: none;
    }

    .plugins-page__picker {
        display: flex;
        flex-shrink: 0;
        flex-direction: column;
        gap: var(--space-2);
        padding: 0 var(--space-2) var(--space-3);
        border-bottom: var(--border-w) solid var(--divider);
        margin-bottom: var(--space-2);
    }

    .plugins-page__picker-row {
        display: flex;
        min-width: 0;
        align-items: center;
        gap: var(--space-2);
    }

    .plugins-page__picker-select {
        min-width: 0;
        flex: 1 1 0;
    }

    .plugins-page__picker-actions {
        display: flex;
        min-width: 0;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }

    .plugins-page__picker-meta {
        font-size: var(--text-xs);
        color: var(--text-muted);
        user-select: none;
    }

    .plugins-page__picker-btns {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1);
    }

    .plugins-page__footer {
        flex-wrap: wrap;
    }

    .plugins-page__footer-text {
        white-space: normal;
    }
}
</style>
