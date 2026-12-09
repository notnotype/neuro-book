<script setup lang="ts">
/**
 * 插件页原型主视图（w00038 t03 切片 7 + t04 切片 5，第 1 轮，同名 .md）。
 *
 * 沿用 `PluginsPage.vue` 的视觉骨架（不画框的说明行、发丝线分隔的分组与行、Badge、ModalDialog、失败说明区），
 * 并按 nb-ui 开发规范第 3 节第 4–6 条保证行等高、同列对齐与状态变化尽量零位移。
 * 所有业务状态变化交由 `model.ts` 纯函数计算。
 */
import {Badge, Button, ModalDialog, DropdownMenu, IconButton, Input, Notification, Spinner, Switch, Tabs} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, TabsItem} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref} from "vue";

import {
    addMarket,
    checkUpdates,
    computeAttentionSummary,
    formatBanMarketName,
    formatOriginShort,
    formatPendingLabel,
    install,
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
import PluginsMarketTab from "./PluginsMarketTab.vue";
import {createInitialWorld, GITHUB_CONFIRM_SAMPLE, WARNINGS_CONFIRM_SAMPLE} from "./samples";

defineOptions({name: "PluginsDraftSettingsView"});

const props = withDefaults(defineProps<{
    initialTab?: "installed" | "market";
    preset?: "default" | "clean";
    initialConfirm?: "none" | "github" | "warnings";
    initialAddMarketError?: boolean;
    initialSearchQuery?: string;
    initialSourceInput?: string;
    narrowFrame?: boolean;
    networkDelayMs?: number;
    stageDelayMs?: number;
}>(), {
    initialTab: "installed",
    preset: "default",
    initialConfirm: "none",
    initialAddMarketError: false,
    initialSearchQuery: "",
    initialSourceInput: "",
    narrowFrame: false,
    networkDelayMs: 650,
    stageDelayMs: 1200,
});

const emit = defineEmits<{
    (event: "tab-change", tab: "installed" | "market"): void;
    (event: "action", name: string, detail: Record<string, unknown>): void;
}>();

const TAB_ITEMS: TabsItem[] = [
    {value: "installed", label: "已安装", id: "draft-tab-installed", controls: "draft-panel-installed"},
    {value: "market", label: "市场", id: "draft-tab-market", controls: "draft-panel-market"},
];

const world = ref<DraftWorldState>(createInitialWorld(props.preset));
const activeTab = ref<"installed" | "market">(props.initialTab);
const sourceInput = ref(props.initialSourceInput);
const searchQuery = ref(props.initialSearchQuery);
const marketScope = ref("all");

const problem = ref<(ActionFailure & {readonly serial: number}) | null>(null);
let problemSerial = 0;

const staging = ref(false);
const stagingSource = ref("");
const stagingNote = ref("");
const stagingMarketPluginId = ref<string | null>(null);
const checking = ref(false);
const updatingPluginId = ref<string | null>(null);
const updatingAll = ref(false);
const refreshingMarkets = ref<string[]>([]);
const restartingBusy = ref(false);

const confirmOpen = ref(props.initialConfirm !== "none");
const confirmPreview = ref<InstallPreview | null>(
    props.initialConfirm === "github"
        ? GITHUB_CONFIRM_SAMPLE
        : props.initialConfirm === "warnings"
            ? WARNINGS_CONFIRM_SAMPLE
            : null,
);
const confirmBusy = ref(false);
const confirmError = ref("");
const confirmPauseNote = ref("");

const uninstallOpen = ref(false);
const uninstallTarget = ref<PluginEntry | null>(null);
const uninstallBusy = ref(false);

const banNotice = ref<BanNotice | null>(null);
const restartStatusRef = ref<HTMLElement | null>(null);
const sourceInputRef = ref<HTMLElement | {readonly $el?: HTMLElement} | null>(null);
const thirdPartyHeadingRef = ref<HTMLElement | null>(null);

// 跟踪所有未结算定时器，支持取消与卸载清理。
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

const thirdPartyPlugins = computed(() => sortThirdPartyPlugins(world.value.plugins));
const builtinPlugins = computed(() =>
    [...world.value.plugins]
        .filter((item) => item.source === "builtin")
        .sort((left, right) => left.id.localeCompare(right.id)),
);
const hasPending = computed(() => world.value.plugins.some((item) => item.pending.length > 0));
const attention = computed(() => computeAttentionSummary(world.value.plugins));
const marketResults = computed(() => search(world.value, searchQuery.value, marketScope.value));

const restarting = computed(() => world.value.restarting);
const globalBusy = computed(
    () => restarting.value || restartingBusy.value || staging.value || checking.value || updatingAll.value || updatingPluginId.value !== null || confirmBusy.value || uninstallBusy.value,
);

const restartText = computed(() => {
    if (restarting.value || restartingBusy.value) return "正在重启 NeuroBook…";
    if (hasPending.value) return "有待生效的变化，重启 NeuroBook 后生效。";
    return "安装、卸载、升级、启用与禁用在下一次启动后生效。";
});

function setProblem(failure: ActionFailure | null): void {
    if (failure === null) {
        problem.value = null;
        return;
    }
    problemSerial += 1;
    problem.value = {...failure, serial: problemSerial};
}

function focusSourceInput(): void {
    const root = sourceInputRef.value instanceof HTMLElement ? sourceInputRef.value : sourceInputRef.value?.$el;
    const input = root instanceof HTMLInputElement ? root : root?.querySelector("input");
    input?.focus();
}

function handleTabChange(next: string): void {
    if (next !== "installed" && next !== "market") return;
    activeTab.value = next;
    emit("tab-change", next);
}

/** 主路径 1：从统一输入框安装（远程来源可取消获取，失败写进失败说明区，成功弹统一确认框）。 */
async function startInstall(): Promise<void> {
    if (globalBusy.value) return;
    const raw = sourceInput.value.trim();
    if (raw === "") {
        focusSourceInput();
        return;
    }
    setProblem(null);
    stagingNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";

    const remote = isRemoteSourceInput(raw);
    if (remote) {
        staging.value = true;
        stagingSource.value = raw;
        const job = waitCancellable(props.stageDelayMs);
        cancelStagingFn = job.cancel;
        emit("action", "stage:start", {source: raw});
        const completed = await job.promise;
        cancelStagingFn = null;
        staging.value = false;
        stagingSource.value = "";
        if (!completed) {
            stagingNote.value = `已取消获取 ${raw}`;
            emit("action", "stage:cancel", {source: raw});
            await nextTick();
            focusSourceInput();
            return;
        }
    }

    const res = stage(world.value, raw);
    if (!res.ok) {
        setProblem(res.error);
        emit("action", "stage:failed", {source: raw, code: res.error.code});
        return;
    }
    confirmPreview.value = res.value;
    confirmOpen.value = true;
    emit("action", "stage:ready", {id: res.value.id, version: res.value.version, relation: res.value.relation});
}

function cancelStaging(): void {
    cancelStagingFn?.();
}

/** 模拟“选择文件夹 / .nbook.zip”：直接走同一套 stage 与确认框。 */
function simulatePickPackage(): void {
    if (globalBusy.value) return;
    setProblem(null);
    stagingNote.value = "";
    const res = stage(world.value, "/home/writer/downloads/outline-tree-0.4.0.nbook.zip");
    if (!res.ok) {
        setProblem(res.error);
        return;
    }
    confirmPreview.value = res.value;
    confirmPauseNote.value = "";
    confirmError.value = "";
    confirmOpen.value = true;
    emit("action", "pick-package", {id: res.value.id});
}

async function confirmInstall(): Promise<void> {
    if (!confirmPreview.value || confirmBusy.value) return;
    const preview = confirmPreview.value;
    confirmBusy.value = true;
    confirmError.value = "";
    const job = waitCancellable(Math.min(360, props.networkDelayMs));
    const completed = await job.promise;
    confirmBusy.value = false;
    if (!completed) return;

    const {state} = install(world.value, preview);
    world.value = state;
    confirmOpen.value = false;
    confirmPauseNote.value = "";
    if (activeTab.value === "installed") {
        sourceInput.value = "";
    }
    setProblem(null);
    stagingNote.value = preview.relation === "same-content" ? `已更新 ${preview.id} 的来源记录。` : "";
    emit("action", "install:commit", {id: preview.id, version: preview.version, relation: preview.relation});
}

/** 主路径 2：检查更新。 */
async function handleCheckUpdates(): Promise<void> {
    if (globalBusy.value) return;
    setProblem(null);
    stagingNote.value = "";
    checking.value = true;
    emit("action", "check-updates:start", {});
    const job = waitCancellable(props.networkDelayMs);
    const completed = await job.promise;
    checking.value = false;
    if (!completed) return;

    const {state, foundCount} = checkUpdates(world.value, "刚刚");
    world.value = state;
    emit("action", "check-updates:done", {foundCount});
}

/** 主路径 2：单个插件一键更新（无提醒直接装，有提醒弹确认框）。 */
async function handleSingleUpdate(plugin: PluginEntry): Promise<void> {
    if (globalBusy.value) return;
    setProblem(null);
    stagingNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";
    updatingPluginId.value = plugin.id;
    emit("action", "update:start", {id: plugin.id});
    const job = waitCancellable(Math.min(520, props.networkDelayMs));
    const completed = await job.promise;
    updatingPluginId.value = null;
    if (!completed) return;

    const staged = stageUpdate(world.value, plugin.id);
    if (!staged.ok) {
        setProblem(staged.error);
        return;
    }
    if (shouldConfirmUpdate(staged.value)) {
        confirmPreview.value = staged.value;
        confirmOpen.value = true;
        emit("action", "update:confirm-required", {id: plugin.id, version: staged.value.version});
        return;
    }
    world.value = install(world.value, staged.value).state;
    emit("action", "update:silent-installed", {id: plugin.id, version: staged.value.version});
}

/** 主路径 2：“全部更新”逐个进行，遇到需要弹框的那一个立即停下。 */
async function handleUpdateAll(): Promise<void> {
    if (globalBusy.value) return;
    const queue = thirdPartyPlugins.value.filter(isPluginUpdatable).map((item) => item.id);
    if (queue.length === 0) return;

    setProblem(null);
    stagingNote.value = "";
    confirmPauseNote.value = "";
    confirmError.value = "";
    updatingAll.value = true;
    emit("action", "update-all:start", {queue});

    let autoInstalled = 0;
    for (const id of queue) {
        updatingPluginId.value = id;
        const job = waitCancellable(Math.min(520, props.networkDelayMs));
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
            setProblem(staged.error);
            return;
        }
        if (shouldConfirmUpdate(staged.value)) {
            updatingPluginId.value = null;
            updatingAll.value = false;
            confirmPreview.value = staged.value;
            confirmPauseNote.value = autoInstalled > 0 ? `已自动更新 ${autoInstalled} 个，此插件需确认后继续` : "此插件存在变更提醒，已暂停全部更新";
            confirmOpen.value = true;
            emit("action", "update-all:paused", {id, autoInstalled});
            return;
        }
        world.value = install(world.value, staged.value).state;
        autoInstalled += 1;
        emit("action", "update-all:item-installed", {id, version: staged.value.version});
    }

    updatingPluginId.value = null;
    updatingAll.value = false;
    emit("action", "update-all:done", {autoInstalled});
}

function handleToggle(plugin: PluginEntry, value: boolean): void {
    if (globalBusy.value || plugin.banned.length > 0 || isUninstalling(plugin)) return;
    setProblem(null);
    world.value = setPluginEnabled(world.value, plugin.id, value);
    emit("action", value ? "enable" : "disable", {id: plugin.id});
}

function menuItemsFor(plugin: PluginEntry): DropdownMenuItemData[] {
    const isLocal = plugin.origin?.kind === "local";
    const isBanned = plugin.banned.length > 0;
    const pinDisabled = isLocal || isBanned;
    const pinReason = isLocal
        ? "本地来源不参与检查更新"
        : isBanned
            ? "已被市场封禁，无法调整固定状态"
            : undefined;
    return [
        {
            id: plugin.pinned ? "unpin" : "pin",
            label: plugin.pinned ? "取消固定" : "固定在此版本",
            iconClass: plugin.pinned ? "i-lucide-pin-off" : "i-lucide-pin",
            disabled: pinDisabled,
            title: pinReason,
        },
        {id: "sep", label: "", separator: true},
        {
            id: "uninstall",
            label: "卸载",
            iconClass: "i-lucide-trash-2",
            tone: "danger",
        },
    ];
}

function handleMenuSelect(plugin: PluginEntry, actionId: string): void {
    if (globalBusy.value) return;
    if (actionId === "pin" || actionId === "unpin") {
        const nextPinned = actionId === "pin";
        world.value = setPinned(world.value, plugin.id, nextPinned);
        emit("action", nextPinned ? "pin" : "unpin", {id: plugin.id});
        return;
    }
    if (actionId === "uninstall") {
        uninstallTarget.value = plugin;
        uninstallOpen.value = true;
    }
}

async function confirmUninstall(): Promise<void> {
    if (!uninstallTarget.value || uninstallBusy.value) return;
    const targetId = uninstallTarget.value.id;
    uninstallBusy.value = true;
    const job = waitCancellable(Math.min(300, props.networkDelayMs));
    const completed = await job.promise;
    uninstallBusy.value = false;
    if (!completed) return;

    world.value = uninstallPlugin(world.value, targetId);
    uninstallOpen.value = false;
    emit("action", "uninstall", {id: targetId});
    await nextTick();
    thirdPartyHeadingRef.value?.focus();
}

async function handleRestartNow(): Promise<void> {
    if (globalBusy.value || !hasPending.value) return;
    restartingBusy.value = true;
    emit("action", "restart:request", {});
    const job = waitCancellable(Math.min(450, props.networkDelayMs));
    const completed = await job.promise;
    restartingBusy.value = false;
    if (!completed) return;

    world.value = {...world.value, restarting: true};
    banNotice.value = null;
    await nextTick();
    restartStatusRef.value?.focus();
    emit("action", "restart:accepted", {});
}

/** 主路径 4：市场操作。 */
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
    emit("action", "market:stage-start", {token});
    const job = waitCancellable(Math.min(520, props.networkDelayMs));
    const completed = await job.promise;
    stagingMarketPluginId.value = null;
    if (!completed) return;

    const res = stage(world.value, token);
    if (!res.ok) {
        setProblem(res.error);
        activeTab.value = "installed";
        return;
    }
    confirmPreview.value = res.value;
    confirmOpen.value = true;
    emit("action", "market:stage-ready", {id: res.value.id, version: res.value.version});
}

/** 主路径 5：模拟“刷新出封禁”。 */
function triggerBan(): boolean {
    const {state, notice} = simulateBanRefresh(world.value);
    if (!notice) return false;
    world.value = state;
    banNotice.value = notice;
    emit("action", "ban:simulated", {id: notice.pluginId, market: notice.marketName});
    return true;
}

function fillSource(value: string): void {
    activeTab.value = "installed";
    sourceInput.value = value;
    setProblem(null);
    stagingNote.value = "";
    nextTick(focusSourceInput);
}

function openConfirm(kind: "github" | "warnings"): void {
    confirmPreview.value = kind === "github" ? GITHUB_CONFIRM_SAMPLE : WARNINGS_CONFIRM_SAMPLE;
    confirmPauseNote.value = "";
    confirmError.value = "";
    confirmOpen.value = true;
}

function resetWorld(): void {
    clearAllTimers();
    world.value = createInitialWorld(props.preset);
    activeTab.value = props.initialTab;
    sourceInput.value = props.initialSourceInput;
    searchQuery.value = props.initialSearchQuery;
    marketScope.value = "all";
    problem.value = null;
    staging.value = false;
    stagingSource.value = "";
    stagingNote.value = "";
    stagingMarketPluginId.value = null;
    checking.value = false;
    updatingPluginId.value = null;
    updatingAll.value = false;
    refreshingMarkets.value = [];
    restartingBusy.value = false;
    confirmBusy.value = false;
    confirmError.value = "";
    confirmPauseNote.value = "";
    confirmOpen.value = props.initialConfirm !== "none";
    confirmPreview.value = props.initialConfirm === "github"
        ? GITHUB_CONFIRM_SAMPLE
        : props.initialConfirm === "warnings"
            ? WARNINGS_CONFIRM_SAMPLE
            : null;
    uninstallOpen.value = false;
    uninstallTarget.value = null;
    banNotice.value = null;
    emit("action", "world:reset", {});
}

defineExpose({fillSource, triggerBan, resetWorld, openConfirm});

/** 推导第三方插件行在统一状态列展示的主徽标（每行至多 1 枚，保持同列等高）。 */
type RowBadge = {
    readonly text: string;
    readonly tone: "neutral" | "accent" | "warning" | "danger";
    readonly variant: "soft" | "outline";
    readonly attrs: Record<string, string>;
};

function badgeFor(plugin: PluginEntry): RowBadge | null {
    const firstPending = plugin.pending[0];
    if (firstPending) {
        return {
            text: formatPendingLabel(firstPending),
            tone: "warning",
            variant: "soft",
            attrs: {"data-plugin-pending": firstPending.kind},
        };
    }
    if (plugin.banned.length > 0) {
        return {
            text: "已封禁",
            tone: "danger",
            variant: "soft",
            attrs: {"data-plugin-banned-badge": plugin.banned[0]!.market},
        };
    }
    if (plugin.problems.length > 0) {
        return {
            text: `${plugin.problems.length} 个问题`,
            tone: "danger",
            variant: "soft",
            attrs: {"data-plugin-problems": "entries"},
        };
    }
    if (isPluginUpdatable(plugin) && plugin.update?.latest) {
        return {
            text: `可更新到 ${plugin.update.latest}`,
            tone: "accent",
            variant: "soft",
            attrs: {"data-plugin-update": plugin.update.latest},
        };
    }
    if (plugin.pinned) {
        return {
            text: "已固定",
            tone: "neutral",
            variant: "soft",
            attrs: {"data-plugin-pinned": ""},
        };
    }
    if (plugin.update?.error) {
        return {
            text: "检查失败",
            tone: "warning",
            variant: "soft",
            attrs: {"data-plugin-update-error": plugin.update.error.code},
        };
    }
    if (plugin.update?.newestIncompatible) {
        return {
            text: "需新版应用",
            tone: "neutral",
            variant: "outline",
            attrs: {"data-plugin-incompatible": plugin.update.newestIncompatible},
        };
    }
    return null;
}

/** 推导第三方插件第 2 行文字与语气（始终占 1 行，单行截断，悬停看全文）。 */
type RowSubline = {
    readonly primary: string;
    readonly secondary: string | null;
    readonly tone: "muted" | "secondary" | "warning" | "danger";
    readonly title: string;
    readonly idForSwitch?: string;
    readonly errorCode?: string;
};

function sublineFor(plugin: PluginEntry): RowSubline {
    const originText = plugin.origin ? formatOriginShort(plugin.origin, world.value.markets) : "本地";
    if (plugin.banned.length > 0) {
        const summary = plugin.banned
            .map((ban) => `${formatBanMarketName(ban.market, world.value.markets)}封禁：${ban.reason}`)
            .join("；");
        return {
            primary: summary,
            secondary: originText,
            tone: "danger",
            title: `${summary}（来源：${originText}）`,
            idForSwitch: `ban-reason-${plugin.id.replace(/[^a-z0-9-]/giu, "-")}`,
        };
    }
    if (plugin.problems.length > 0) {
        const text = plugin.problems.map((p) => p.summary).join("；");
        return {primary: text, secondary: originText, tone: "danger", title: `${text}（来源：${originText}）`};
    }
    if (!plugin.pinned && plugin.update?.error) {
        const err = plugin.update.error;
        return {
            primary: originText,
            secondary: `检查失败：${err.message}`,
            tone: "warning",
            title: `${originText} · 检查失败（${err.code}）：${err.message}`,
            errorCode: err.code,
        };
    }
    if (!plugin.pinned && plugin.update?.newestIncompatible && !plugin.update.latest) {
        const msg = `${plugin.update.newestIncompatible} 要求更新的 NeuroBook`;
        return {primary: originText, secondary: msg, tone: "secondary", title: `${originText} · ${msg}`};
    }
    return {
        primary: originText,
        secondary: plugin.description,
        tone: "muted",
        title: plugin.description ? `${originText} · ${plugin.description}` : originText,
    };
}
</script>

<template>
    <div class="plugins-shell" :class="{'plugins-shell--narrow': narrowFrame}">
        <!-- 模拟封禁工作台通知（plugin-marketplace 输出 12）：叠加在右上角，height: 0 不推动文档流。 -->
        <Transition name="plugins-toast">
            <div v-if="banNotice !== null" class="plugins-ban-toast">
                <div class="plugins-ban-toast__card">
                    <Notification
                        tone="warning"
                        dismissible
                        :message="`${banNotice.pluginName} 已被 ${banNotice.marketName} 封禁：${banNotice.reason}。下次启动起不再加载。`"
                        :action-label="activeTab === 'market' ? '查看已安装' : '知道了'"
                        @action="() => { if (activeTab === 'market') activeTab = 'installed'; banNotice = null; }"
                        @dismiss="banNotice = null"
                    />
                </div>
            </div>
        </Transition>

        <div class="plugins-draft" data-plugins-page>
            <!-- 顶部常驻说明行：沿用现有 PluginsPage 的无框写法，min-height 锁定等于 sm 按钮高，按钮显隐不推开下方内容。 -->
            <div class="plugins-restart" :class="{'plugins-restart--warning': hasPending}" data-plugins-restart>
                <span
                    class="plugins-restart__icon"
                    :class="hasPending ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
                    aria-hidden="true"
                />
                <span ref="restartStatusRef" class="plugins-restart__text" role="status" tabindex="-1">
                    {{ restartText }}
                </span>
                <Button
                    v-if="hasPending"
                    size="sm"
                    variant="secondary"
                    class="plugins-restart__btn"
                    :loading="restartingBusy"
                    :disabled="restarting || (globalBusy && !restartingBusy)"
                    data-plugins-restart-now
                    @click="handleRestartNow"
                >
                    {{ restarting ? "正在重启" : "立即重启" }}
                </Button>
            </div>

            <Tabs
                :model-value="activeTab"
                :items="TAB_ITEMS"
                aria-label="插件管理分区"
                @update:model-value="handleTabChange"
            />

            <Transition name="nb-ui-switch" mode="out-in">
                <div
                    v-if="activeTab === 'installed'"
                    id="draft-panel-installed"
                    key="installed"
                    class="plugins-panel"
                    role="tabpanel"
                    aria-labelledby="draft-tab-installed"
                >
                    <!-- 更新与待处理汇总行：固定高度，无待处理时仅剩上次检查时刻与“检查更新”，不留空洞。 -->
                    <div class="plugins-summary">
                        <div class="plugins-summary__left" role="status">
                            <template v-if="checking">
                                <span class="plugins-summary__checking">正在检查更新…</span>
                            </template>
                            <template v-else-if="attention.total > 0">
                                <span v-if="attention.updatable > 0" class="plugins-summary__item plugins-summary__item--accent">
                                    {{ attention.updatable }} 个可更新
                                </span>
                                <span v-if="attention.banned > 0" class="plugins-summary__item plugins-summary__item--danger">
                                    {{ attention.banned }} 个已封禁
                                </span>
                                <span v-if="attention.problems > 0" class="plugins-summary__item plugins-summary__item--danger">
                                    {{ attention.problems }} 个有问题
                                </span>
                                <span class="plugins-summary__time" data-plugins-checked-at>
                                    上次检查：{{ world.lastCheckedAt }}
                                </span>
                            </template>
                            <template v-else>
                                <span class="plugins-summary__time" data-plugins-checked-at>
                                    上次检查：{{ world.lastCheckedAt }}
                                </span>
                            </template>
                        </div>

                        <div class="plugins-summary__actions">
                            <Button
                                v-if="attention.updatable >= 2"
                                size="sm"
                                variant="secondary"
                                class="plugins-summary__update-all"
                                :loading="updatingAll"
                                :disabled="globalBusy && !updatingAll"
                                data-plugins-update-all
                                @click="handleUpdateAll"
                            >
                                {{ updatingAll ? "正在更新…" : "全部更新" }}
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                class="plugins-summary__check"
                                icon-class="i-lucide-refresh-cw"
                                :loading="checking"
                                :disabled="globalBusy && !checking"
                                data-plugins-check
                                @click="handleCheckUpdates"
                            >
                                {{ checking ? "正在检查…" : "检查更新" }}
                            </Button>
                        </div>
                    </div>

                    <!-- 统一来源安装输入：单框收文件夹、.nbook.zip、GitHub、git 与市场写法。 -->
                    <form class="plugins-install" @submit.prevent="startInstall">
                        <label class="plugins-install__label" for="draft-plugin-source">从来源安装</label>
                        <div class="plugins-install__row">
                            <Input
                                id="draft-plugin-source"
                                ref="sourceInputRef"
                                v-model="sourceInput"
                                placeholder="acme/nbook-tts、/path/to/plugin 或 git+https://…#v1"
                                spellcheck="false"
                                :disabled="staging || restarting"
                                data-plugin-path
                                @update:model-value="() => { if (problem) setProblem(null); if (stagingNote) stagingNote = ''; }"
                            />
                            <Button
                                variant="primary"
                                type="submit"
                                class="plugins-install__btn"
                                :loading="staging"
                                :disabled="(globalBusy && !staging) || restarting"
                                :data-plugin-staging="staging ? '' : undefined"
                                data-plugin-install
                            >
                                {{ staging ? "正在获取…" : "安装…" }}
                            </Button>
                        </div>

                        <!-- 固定高度副行：空闲显示拖放/选包，获取中原地切换进度与“取消”，零位移。 -->
                        <div class="plugins-install__sub" role="status">
                            <template v-if="staging">
                                <span class="plugins-install__staging-text">
                                    <Spinner size="sm" label="正在获取插件" />
                                    <span class="truncate">正在获取 {{ stagingSource }}…</span>
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    data-plugin-staging-cancel
                                    @click="cancelStaging"
                                >
                                    取消
                                </Button>
                            </template>
                            <template v-else>
                                <span class="plugins-install__hint">
                                    {{ stagingNote || "也可以把插件文件夹或 .nbook.zip 拖到这里。" }}
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    :disabled="globalBusy"
                                    data-plugin-choose-folder
                                    @click="simulatePickPackage"
                                >
                                    选择文件夹…
                                </Button>
                            </template>
                        </div>
                    </form>

                    <!-- 失败说明区：复用法定分组间距作为单行占位带，单行错误淡入不推动下方列表。 -->
                    <div
                        class="plugins-problem"
                        :class="{'plugins-problem--visible': problem !== null}"
                        role="alert"
                        :data-plugin-problem="problem?.code"
                    >
                        <template v-if="problem !== null">
                            <div class="plugins-problem__body">
                                <p :key="problem.serial" class="plugins-problem__reason" :title="problem.code">
                                    {{ problem.reason }}
                                    <span v-if="problem.lines.length === 1" class="plugins-problem__inline-detail">
                                        ：{{ problem.lines[0] }}
                                    </span>
                                </p>
                                <template v-if="problem.lines.length > 1">
                                    <p
                                        v-for="line in problem.lines"
                                        :key="`${problem.serial}:${line}`"
                                        class="plugins-problem__line"
                                    >
                                        {{ line }}
                                    </p>
                                </template>
                            </div>
                            <IconButton
                                size="xs"
                                variant="default"
                                icon-class="i-lucide-x"
                                aria-label="关闭错误提示"
                                @click="setProblem(null)"
                            />
                        </template>
                    </div>

                    <div class="plugins-groups">
                        <section class="plugins-group" data-plugin-group="third-party">
                            <div class="plugins-group__head">
                                <h3 ref="thirdPartyHeadingRef" class="plugins-group__title" tabindex="-1">第三方插件</h3>
                                <span class="plugins-group__count">{{ thirdPartyPlugins.length }}</span>
                            </div>
                            <p v-if="thirdPartyPlugins.length === 0" class="plugins-empty" data-plugins-empty>
                                还没有安装第三方插件。
                            </p>
                            <TransitionGroup v-else tag="ul" name="plugins-row" class="plugins-list">
                                <li
                                    v-for="item in thirdPartyPlugins"
                                    :key="item.id"
                                    class="plugins-row"
                                    :data-plugin-row="item.id"
                                    data-plugin-source="third-party"
                                    :data-plugin-origin="item.origin?.kind"
                                    :data-plugin-banned="item.banned[0]?.market"
                                >
                                    <div class="plugins-row__meta">
                                        <div class="plugins-row__line1">
                                            <span class="plugins-row__id">{{ item.id }}</span>
                                            <span v-if="item.displayName" class="plugins-row__name" data-plugin-display-name>
                                                {{ item.displayName }}
                                            </span>
                                            <span class="plugins-row__version">{{ item.version }}</span>
                                        </div>
                                        <p
                                            :id="sublineFor(item).idForSwitch"
                                            class="plugins-row__line2 select-text"
                                            :class="`plugins-row__line2--${sublineFor(item).tone}`"
                                            :title="sublineFor(item).title"
                                            :data-plugin-update-error="sublineFor(item).errorCode"
                                        >
                                            <span class="plugins-row__sub-primary">{{ sublineFor(item).primary }}</span>
                                            <template v-if="sublineFor(item).secondary">
                                                <span class="plugins-row__dot" aria-hidden="true">·</span>
                                                <span class="plugins-row__sub-secondary">{{ sublineFor(item).secondary }}</span>
                                            </template>
                                        </p>
                                    </div>

                                    <div class="plugins-row__status">
                                        <Badge
                                            v-if="badgeFor(item) !== null"
                                            size="sm"
                                            :variant="badgeFor(item)!.variant"
                                            :tone="badgeFor(item)!.tone"
                                            class="plugins-row__badge"
                                            v-bind="badgeFor(item)!.attrs"
                                        >
                                            {{ badgeFor(item)!.text }}
                                        </Badge>
                                    </div>

                                    <div class="plugins-row__actions">
                                        <template v-if="!isUninstalling(item)">
                                            <div class="plugins-row__slot-update">
                                                <Button
                                                    v-if="isPluginUpdatable(item)"
                                                    size="sm"
                                                    variant="secondary"
                                                    class="plugins-row__update-btn"
                                                    :loading="updatingPluginId === item.id"
                                                    :disabled="globalBusy && updatingPluginId !== item.id"
                                                    :aria-label="`更新 ${item.id} 到 ${item.update?.latest}`"
                                                    data-plugin-update-run
                                                    @click="handleSingleUpdate(item)"
                                                >
                                                    更新
                                                </Button>
                                            </div>
                                            <div
                                                class="plugins-row__slot-switch"
                                                :title="item.banned.length > 0 ? '已被市场封禁，无法启用' : undefined"
                                            >
                                                <Switch
                                                    :model-value="item.enabled"
                                                    :disabled="globalBusy || item.banned.length > 0"
                                                    :aria-label="`启用 ${item.id}`"
                                                    :aria-describedby="sublineFor(item).idForSwitch"
                                                    data-plugin-toggle
                                                    @update:model-value="(val: boolean) => handleToggle(item, val)"
                                                />
                                            </div>
                                            <div class="plugins-row__slot-menu">
                                                <DropdownMenu
                                                    align="end"
                                                    :items="menuItemsFor(item)"
                                                    :disabled="globalBusy"
                                                    @select="(actionId) => handleMenuSelect(item, actionId)"
                                                >
                                                    <IconButton
                                                        size="sm"
                                                        variant="default"
                                                        icon-class="i-lucide-ellipsis"
                                                        :disabled="globalBusy"
                                                        :aria-label="`更多操作：${item.id}`"
                                                        data-plugin-more
                                                    />
                                                </DropdownMenu>
                                            </div>
                                        </template>
                                    </div>
                                </li>
                            </TransitionGroup>
                        </section>

                        <section class="plugins-group" data-plugin-group="builtin">
                            <div class="plugins-group__head">
                                <h3 class="plugins-group__title">内置插件</h3>
                                <span class="plugins-group__count">{{ builtinPlugins.length }}</span>
                            </div>
                            <ul class="plugins-list">
                                <li
                                    v-for="item in builtinPlugins"
                                    :key="item.id"
                                    class="plugins-row"
                                    :data-plugin-row="item.id"
                                    data-plugin-source="builtin"
                                >
                                    <div class="plugins-row__meta">
                                        <div class="plugins-row__line1">
                                            <span class="plugins-row__id">{{ item.id }}</span>
                                            <span v-if="item.displayName" class="plugins-row__name" data-plugin-display-name>
                                                {{ item.displayName }}
                                            </span>
                                            <span class="plugins-row__version">{{ item.version }}</span>
                                        </div>
                                        <p class="plugins-row__line2 plugins-row__line2--muted select-text" :title="item.description ?? undefined">
                                            {{ item.description ?? "" }}
                                        </p>
                                    </div>

                                    <div class="plugins-row__status">
                                        <Badge size="sm" variant="soft" tone="neutral">内置</Badge>
                                    </div>

                                    <div class="plugins-row__actions" aria-hidden="true" />
                                </li>
                            </ul>
                        </section>
                    </div>
                </div>

                <div
                    v-else
                    id="draft-panel-market"
                    key="market"
                    class="plugins-panel"
                    role="tabpanel"
                    aria-labelledby="draft-tab-market"
                >
                    <PluginsMarketTab
                        :markets="world.markets"
                        :results="marketResults"
                        :search-query="searchQuery"
                        :market-scope="marketScope"
                        :refreshing-keys="refreshingMarkets"
                        :staging-market-plugin-id="stagingMarketPluginId"
                        :global-busy="globalBusy"
                        :initial-add-open="initialAddMarketError"
                        :initial-add-url="initialAddMarketError ? 'https://offline-market.example/index.json' : ''"
                        :initial-add-error="initialAddMarketError ? '取不到索引（404 或超时），请检查地址、网络或镜像' : ''"
                        :on-add-market="handleAddMarket"
                        @update:search-query="(val) => { searchQuery = val; }"
                        @update:market-scope="(val) => { marketScope = val; }"
                        @refresh-market="handleRefreshMarket"
                        @toggle-official="handleToggleOfficial"
                        @remove-market="handleRemoveMarket"
                        @install-plugin="handleMarketInstall"
                    />
                </div>
            </Transition>

            <PluginsConfirmDialog
                :open="confirmOpen"
                :preview="confirmPreview"
                :markets="world.markets"
                :busy="confirmBusy"
                :error="confirmError"
                :pause-note="confirmPauseNote"
                @update:open="(val) => { confirmOpen = val; }"
                @confirm="confirmInstall"
            />

            <!-- 模态：确认卸载第三方插件（重启后删除安装目录，确认后到重启前不可撤回）。 -->
            <ModalDialog :dirty="false"
                :open="uninstallOpen"
                size="sm"
                title="卸载插件"
                :busy="uninstallBusy"
                @update:open="(val) => { if (!uninstallBusy) uninstallOpen = val; }"
            >
                <p class="plugins-uninstall-body">
                    卸载 {{ uninstallTarget?.id ?? "" }}？重启后删除插件的安装目录，配置与私有数据保留。确认后到重启之前不能撤回。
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
                        卸载
                    </Button>
                </template>
            </ModalDialog>
        </div>
    </div>
</template>

<style scoped>
.plugins-shell {
    position: relative;
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    padding: var(--space-5) var(--space-6) var(--space-8);
    container-type: inline-size;
    color: var(--text-main);
    user-select: none;
}

.plugins-shell--narrow {
    max-width: 390px;
    padding: var(--space-4);
    border-inline: var(--border-w) solid var(--divider);
}

.plugins-draft {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

/* 顶部重启提示行：锁定与 sm 按钮等高，有/无“立即重启”不推开下方页签。 */
.plugins-restart {
    display: flex;
    gap: var(--space-3);
    align-items: center;
    min-height: var(--control-h-sm);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    transition: color var(--motion-fast) var(--ease-layout);
}

.plugins-restart--warning {
    color: var(--status-warning);
}

.plugins-restart__icon {
    width: var(--text-sm);
    height: var(--text-sm);
    flex-shrink: 0;
}

.plugins-restart__text {
    flex: 1 1 auto;
    min-width: 0;
    outline: none;
}

.plugins-restart__btn {
    flex-shrink: 0;
}

.plugins-panel {
    display: flex;
    flex-direction: column;
}

/* 更新汇总条：高度固定等于 sm 控件，无待处理时仅留时间与“检查更新”，不留空洞。 */
.plugins-summary {
    display: flex;
    gap: var(--space-3);
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-h-sm);
    padding-bottom: var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
    margin-bottom: var(--space-5);
}

.plugins-summary__left {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    align-items: center;
    min-width: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    font-variant-numeric: tabular-nums;
}

.plugins-summary__item {
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.plugins-summary__item--accent {
    color: var(--accent-text);
}

.plugins-summary__item--danger {
    color: var(--status-danger);
}

.plugins-summary__checking {
    color: var(--text-secondary);
}

.plugins-summary__time {
    color: var(--text-muted);
    white-space: nowrap;
}

.plugins-summary__actions {
    display: flex;
    flex: none;
    gap: var(--space-2);
    align-items: center;
}

.plugins-summary__update-all,
.plugins-summary__check {
    min-width: 7.4em;
}

.plugins-install {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
}

.plugins-install__label {
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugins-install__row {
    display: flex;
    gap: var(--space-2);
    align-items: center;
}

.plugins-install__row > :first-child {
    flex: 1 1 auto;
    min-width: 0;
}

/* 锁定宽度覆盖“正在获取…”+转圈，提交与取消时不挤压输入框。 */
.plugins-install__btn {
    flex-shrink: 0;
    min-width: 112px;
}

.plugins-install__sub {
    display: flex;
    gap: var(--space-3);
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-h-sm);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
}

.plugins-install__hint {
    flex: 1 1 auto;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.plugins-install__staging-text {
    display: inline-flex;
    flex: 1 1 auto;
    gap: var(--space-2);
    align-items: center;
    min-width: 0;
    color: var(--text-secondary);
}

/* 复用法定分组间距作为单行失败槽，单行失败淡入不推动下方列表；多行详情顺势增高。 */
.plugins-problem {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    justify-content: space-between;
    min-height: var(--space-7);
    padding: var(--space-2) 0;
    opacity: 0;
    overflow-wrap: anywhere;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.plugins-problem--visible {
    opacity: 1;
}

.plugins-problem__body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.plugins-problem__reason {
    margin: 0;
    user-select: text;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
}

.plugins-problem__inline-detail {
    color: var(--text-secondary);
}

.plugins-problem__line {
    margin: 0;
    user-select: text;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugins-groups {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.plugins-group {
    display: flex;
    flex-direction: column;
}

.plugins-group__head {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.plugins-group__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    outline: none;
    border-radius: 3px;
}

.plugins-group__title:focus-visible {
    box-shadow: var(--focus-ring);
}

.plugins-group__count {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.plugins-empty {
    margin: 0;
    padding: var(--space-4) 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.plugins-list {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 第三方与内置共用 3 列轨道，所有行等高且徽标、按钮、开关、菜单落在同一竖列。 */
.plugins-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 144px 136px;
    gap: var(--space-3);
    align-items: center;
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--divider);
}

.plugins-row__meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.plugins-row__line1 {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    min-width: 0;
    height: calc(var(--text-sm) * var(--leading-ui));
    overflow: hidden;
}

.plugins-row__id {
    flex-shrink: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
    white-space: nowrap;
}

.plugins-row__name {
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.plugins-row__version {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    white-space: nowrap;
}

.plugins-row__line2 {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    margin: 0;
    height: calc(var(--text-xs) * var(--leading-ui));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    white-space: nowrap;
    overflow: hidden;
}

.plugins-row__line2--muted {
    color: var(--text-muted);
}

.plugins-row__line2--secondary {
    color: var(--text-secondary);
}

.plugins-row__line2--warning .plugins-row__sub-primary {
    color: var(--text-muted);
}

.plugins-row__line2--warning .plugins-row__sub-secondary {
    color: var(--status-warning);
}

.plugins-row__line2--danger .plugins-row__sub-primary {
    color: var(--status-danger);
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.plugins-row__line2--danger .plugins-row__sub-secondary {
    color: var(--text-muted);
    flex-shrink: 0;
}

.plugins-row__sub-primary {
    flex-shrink: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
}

.plugins-row__sub-secondary {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.plugins-row__dot {
    flex-shrink: 0;
    color: var(--text-muted);
}

.plugins-row__status {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    min-width: 0;
}

.plugins-row__badge {
    max-width: 100%;
    font-variant-numeric: tabular-nums;
}

.plugins-row__actions {
    display: grid;
    grid-template-columns: 56px 38px 26px;
    gap: var(--space-2);
    align-items: center;
    justify-content: end;
    min-height: var(--control-h-sm);
}

.plugins-row__slot-update,
.plugins-row__slot-switch,
.plugins-row__slot-menu {
    display: flex;
    align-items: center;
    justify-content: center;
}

.plugins-row__update-btn {
    width: 56px;
    padding-inline: 0;
}

.plugins-uninstall-body {
    margin: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

/* 列表行重排过渡：首次挂载不播入场，仅在排序变化或新安装时平滑移动。 */
.plugins-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.plugins-row-enter-active {
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.plugins-row-enter-from {
    opacity: 0;
    transform: translateY(-6px);
}

/* 叠加封禁通知：固定贴右上角，height: 0 不挤动页面文档流。 */
.plugins-ban-toast {
    position: sticky;
    top: var(--space-3);
    z-index: 20;
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    height: 0;
    overflow: visible;
    pointer-events: none;
}

.plugins-ban-toast__card {
    width: min(380px, 100%);
    pointer-events: auto;
    box-shadow: var(--elevation-popover);
    border-radius: var(--radius-panel);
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

/* 窄容器重排（390px 与嵌入窄栏）。 */
@container (max-width: 540px) {
    .plugins-summary {
        flex-wrap: wrap;
        gap: var(--space-2);
    }

    .plugins-summary__actions {
        margin-left: auto;
    }

    .plugins-install__btn {
        min-width: 96px;
    }

    .plugins-row {
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        gap: var(--space-2) var(--space-3);
    }

    .plugins-row__meta {
        grid-column: 1 / -1;
    }

    .plugins-row__id {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .plugins-row__status {
        grid-column: 1;
        grid-row: 2;
    }

    .plugins-row__actions {
        grid-column: 2;
        grid-row: 2;
    }
}

@media (prefers-reduced-motion: reduce) {
    .plugins-row-move,
    .plugins-row-enter-active,
    .plugins-toast-enter-active,
    .plugins-toast-leave-active {
        transition-property: opacity;
    }

    .plugins-row-enter-from,
    .plugins-toast-enter-from,
    .plugins-toast-leave-to {
        transform: none;
    }
}
</style>
