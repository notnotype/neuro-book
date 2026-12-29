<script setup lang="ts">
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect} from "vue";
import {useRouter} from "vue-router";
import {ApiError, getJson} from "../host/api.js";
import {writeAppearance} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {isEditableTarget} from "../host/shortcuts.js";
import {
    getChangeApprovalGate,
    isTerminalChangeStatus,
    pickDefaultNodeId,
    shouldAcceptSnapshot,
    type SwarmApiStateData,
    type SwarmMainViewMode,
} from "../host/swarm.js";
import {applyAppearance, currentTheme} from "../host/theme.js";
import {useAgentDetails} from "../host/live-agent.js";
import {useResource} from "../host/panel-data.js";
import type {LiveAgent, NowData} from "../host/types.js";
import LiveAgentList from "../parts/LiveAgentList.vue";
import LoadState from "../parts/LoadState.vue";
import SwarmChangeRequests from "../parts/SwarmChangeRequests.vue";
import SwarmCockpitBar from "../parts/SwarmCockpitBar.vue";
import SwarmTopologyView from "../parts/SwarmTopologyView.vue";
import SwarmVisualCompare from "../parts/SwarmVisualCompare.vue";

/**
 * 蜂群页（`/swarm/:workId`），只读：
 * - 顶部一段“实时”来自 `GET /api/now`，是 Orca 里真实在跑的会话；下面的画布来自蜂群自己的配置或账本，标着它自己的时间；
 * - 画布每 5 秒顺序轮询 `GET /api/swarm/:workId/state`，标签页隐藏时暂停，按 `runId + source + stateRevision` 拒收乱序与退步的回包；
 * - 面板没有接手执行的调度进程，所以这一页不放任何写按钮；写接口 `POST /api/swarm/:workId/command` 仍在，供命令行与测试用。
 */
const props = defineProps<{workId: string}>();
const router = useRouter();
const shellHeader = inject(SHELL_HEADER_KEY, null);

const POLL_INTERVAL_MS = 5_000;

const data = ref<SwarmApiStateData | null>(null);
const loading = ref(true);
const loadError = ref<ApiError | null>(null);
const connectionHealth = ref<"live" | "paused_hidden" | "stale" | "error">("live");
const syncing = ref(false);
const manualRefreshing = ref(false);
const pollError = ref<string | null>(null);
const lastSyncedAt = ref<string | null>(null);

const activeView = ref<SwarmMainViewMode>("swimlane");
const hoveredNodeId = ref<string | null>(null);
const selectedNodeId = ref<string | null>(null);
const drawerOpen = ref(false);
const openPopover = ref<"pulse" | "cr" | null>(null);

const visualCompareRef = ref<InstanceType<typeof SwarmVisualCompare> | null>(null);

let drawerReturnFocusEl: HTMLElement | null = null;
let popoverReturnFocusEl: HTMLElement | null = null;

// ---- 实时：Orca 里归到这个 Work 的会话 ----
const now = useResource<NowData>(() => "/api/now", ["now", "records"]);
const belongsHere = (agent: LiveAgent) => agent.swarmWorkId === props.workId || agent.workId === props.workId;
const liveAgents = computed<LiveAgent[]>(() => [
    ...(now.data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" && belongsHere(item.agent) ? [item.agent] : [])),
    ...(now.data.value?.workingNow ?? []).filter(belongsHere),
]);
const orca = computed(() => now.data.value?.sources.orca ?? null);
const liveOpen = ref(true);
const liveSummary = computed(() => {
    if (!now.data.value) return now.error.value ? "读不到实时会话" : "正在读取";
    // 读不到 Orca 时手上是上次的快照：只说读不到，不写“没有代理在动”。
    if (!orca.value?.available) return "读不到 Orca";
    const working = liveAgents.value.filter((agent) => agent.state === "working");
    const waiting = liveAgents.value.length - working.length;
    const inSwarm = working.filter((agent) => agent.swarmWorkId === props.workId).length;
    if (liveAgents.value.length === 0) return "没有代理在动";
    return [`在动 ${working.length}`, ...(working.length > inSwarm ? [`蜂群外 ${working.length - inSwarm}`] : []), ...(waiting > 0 ? [`等你 ${waiting}`] : [])].join(" · ");
});
const details = useAgentDetails();

// ---- 顶栏动态汇总计数 ----
const visualNodesCount = computed(() => {
    if (!data.value) return 0;
    const cats = data.value.evidenceUrls.captureCategories;
    return data.value.snapshot.nodes.filter((n) =>
        (n.visualEvidence?.latestCaptures ?? []).some((c) => (cats[c.captureId] ?? "real") === "real"),
    ).length;
});

const crCounts = computed(() => {
    if (!data.value) return {ready: 0, audit: 0};
    const detailMap = new Map(data.value.changeRequestDetails.map((d) => [d.requestId, d]));
    let ready = 0;
    let audit = 0;
    for (const cr of data.value.snapshot.changeRequests) {
        if (isTerminalChangeStatus(cr.status)) continue;
        if (getChangeApprovalGate(cr, detailMap.get(cr.requestId)).canApprove) ready += 1;
        else audit += 1;
    }
    return {ready, audit};
});

const focusNodeId = computed(() =>
    hoveredNodeId.value ?? (drawerOpen.value ? selectedNodeId.value : null),
);

const needsOwnerCount = computed(() => {
    const snap = data.value?.snapshot;
    if (!snap) return 0;
    if (snap.lifecyclePhase === "completed" || snap.lifecyclePhase === "aborted") return 0;
    return snap.cockpit.agents.needsOwner
        + crCounts.value.ready
        + (snap.lifecyclePhase === "awaiting_owner_merge" ? 1 : 0);
});

function toggleAppearanceMode(): void {
    if (shellHeader) {
        shellHeader.toggleAppearance();
        return;
    }
    const next = currentTheme.value === "dark" ? "light" : "dark";
    writeAppearance(next);
    applyAppearance(next);
}

// 将当前蜂群状态注册进主浮岛 44px 一体化岛头（零双层顶栏）
watchEffect(() => {
    if (!shellHeader) return;
    if (!data.value) {
        shellHeader.registerSwarmBridge(null);
        return;
    }
    shellHeader.registerSwarmBridge({
        workId: props.workId,
        title: data.value.topology.title || data.value.snapshot.title,
        lifecyclePhase: data.value.snapshot.lifecyclePhase,
        needsOwnerCount: needsOwnerCount.value,
    });
});

function togglePopover(name: "pulse" | "cr"): void {
    if (openPopover.value === name) {
        openPopover.value = null;
    } else {
        popoverReturnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openPopover.value = name;
    }
}

function closePopover(restoreFocus = false): void {
    if (!openPopover.value) return;
    openPopover.value = null;
    if (restoreFocus && popoverReturnFocusEl) {
        popoverReturnFocusEl.focus({preventScroll: true});
    }
    popoverReturnFocusEl = null;
}

function openInspector(nodeId: string): void {
    const wasOpen = drawerOpen.value;
    if (!wasOpen) {
        drawerReturnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    selectedNodeId.value = nodeId;
    drawerOpen.value = true;
    openPopover.value = null;
    // R2-4：仅在抽屉从关闭变为打开时移焦至抽屉根，键盘在“上一席/下一席”连按 Enter 时不夺走焦点
    if (!wasOpen) {
        void nextTick(() => {
            visualCompareRef.value?.focusDrawer();
        });
    }
}

function closeInspector(restoreFocus = false): void {
    if (!drawerOpen.value) return;
    drawerOpen.value = false;
    if (restoreFocus && drawerReturnFocusEl) {
        drawerReturnFocusEl.focus({preventScroll: true});
    }
    drawerReturnFocusEl = null;
}

// ---- 5 秒顺序轮询 + 可见性暂停 + 乱序拒收 + forceFresh ----
let unmounted = false;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightController: AbortController | null = null;
let inFlightPromise: Promise<void> | null = null;
let rerunAfterFlight = false;

function clearPollTimer(): void {
    if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
}

function scheduleNextPoll(): void {
    clearPollTimer();
    if (unmounted) return;
    if (document.visibilityState === "hidden") {
        connectionHealth.value = "paused_hidden";
        return;
    }
    pollTimer = setTimeout(() => {
        void pollOnce();
    }, POLL_INTERVAL_MS);
}

async function pollOnce(options: {forceFresh?: boolean} = {}): Promise<void> {
    if (unmounted) return;
    if (inFlightPromise) {
        if (options.forceFresh) rerunAfterFlight = true;
        return inFlightPromise;
    }
    clearPollTimer();
    syncing.value = true;
    const requestWorkId = props.workId;
    const controller = new AbortController();
    inFlightController = controller;

    const task = (async () => {
        try {
            const res = await getJson<SwarmApiStateData>(
                `/api/swarm/${encodeURIComponent(requestWorkId)}/state`,
                controller.signal,
            );
            if (unmounted || requestWorkId !== props.workId) return;
            const currentSnap = data.value
                ? {
                    runId: data.value.snapshot.runId,
                    stateRevision: data.value.snapshot.stateRevision,
                    updatedAt: data.value.snapshot.updatedAt,
                    source: data.value.source,
                }
                : null;
            const incomingSnap = {
                runId: res.data.snapshot.runId,
                stateRevision: res.data.snapshot.stateRevision,
                updatedAt: res.data.snapshot.updatedAt,
                source: res.data.source,
            };
            if (shouldAcceptSnapshot(currentSnap, incomingSnap)) {
                data.value = res.data;
                if (!selectedNodeId.value || !res.data.snapshot.nodes.some((n) => n.nodeId === selectedNodeId.value)) {
                    selectedNodeId.value = pickDefaultNodeId(res.data);
                }
            }
            loading.value = false;
            loadError.value = null;
            pollError.value = null;
            lastSyncedAt.value = new Date().toISOString();
            connectionHealth.value = document.visibilityState === "hidden" ? "paused_hidden" : "live";
        } catch (error) {
            if (unmounted || requestWorkId !== props.workId) return;
            if (error instanceof DOMException && error.name === "AbortError") return;
            const apiErr = error instanceof ApiError
                ? error
                : new ApiError(0, "network", error instanceof Error ? error.message : String(error));
            loading.value = false;
            if (!data.value) {
                loadError.value = apiErr;
            }
            pollError.value = apiErr.message;
            connectionHealth.value = apiErr.status === 0 ? "error" : "stale";
        } finally {
            if (inFlightController === controller) inFlightController = null;
            inFlightPromise = null;
            syncing.value = false;
            if (rerunAfterFlight && !unmounted && requestWorkId === props.workId) {
                rerunAfterFlight = false;
                void pollOnce();
            } else {
                scheduleNextPoll();
            }
        }
    })();

    inFlightPromise = task;
    return task;
}

function onVisibilityChange(): void {
    if (document.visibilityState === "hidden") {
        clearPollTimer();
        if (connectionHealth.value === "live") {
            connectionHealth.value = "paused_hidden";
        }
    } else {
        void pollOnce({forceFresh: true});
    }
}

// ---- M3 & M5：全局键盘快捷导航守卫（绝不劫持 Alt+←，区分键盘 :focus-visible 按钮与方向键复合控件） ----
const SPACE_INTERACTIVE_SELECTOR = "button, a, summary, [role='button'], [role='radio'], [role='tab'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch']";
const ARROW_GROUP_SELECTOR = "[role='radiogroup'], [role='tablist'], [role='menu'], [role='listbox']";

async function handleManualRefresh(): Promise<void> {
    manualRefreshing.value = true;
    try {
        await pollOnce({forceFresh: true});
    } finally {
        manualRefreshing.value = false;
    }
}

function onDocumentClick(): void {
    if (openPopover.value) {
        closePopover(false);
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;

    // 模态框打开期间，交由 nb-ui 原语处理焦点环与 Escape
    if (document.querySelector("[role='dialog'], [role='alertdialog']")) {
        return;
    }

    // 任何带 Alt / Ctrl / Meta / Shift 的按键一律原样放行给浏览器（绝不劫持 Alt+← 返回键！）
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }

    if (event.key === "Escape") {
        if (openPopover.value) {
            event.preventDefault();
            closePopover(true);
            return;
        }
        if (drawerOpen.value) {
            event.preventDefault();
            closeInspector(true);
            return;
        }
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && isEditableTarget(target)) {
        return;
    }

    if (drawerOpen.value) {
        if (event.key === " ") {
            // M3：仅当键盘用户通过 Tab 使按钮/控件处于 :focus-visible 时放行原生 Space；鼠标点过留下的焦点一律响应 0ms 瞬切
            const focusedCtrl = target?.closest(SPACE_INTERACTIVE_SELECTOR);
            if (focusedCtrl && focusedCtrl.matches(":focus-visible")) {
                return;
            }
            event.preventDefault();
            visualCompareRef.value?.flipInstant();
            return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
            // M3：方向键仅对输入控件与 radiogroup / tablist / menu / listbox 复合选择控件放行
            if (target?.closest(ARROW_GROUP_SELECTOR)) {
                return;
            }
            event.preventDefault();
            if (event.key === "ArrowUp") {
                visualCompareRef.value?.stepNode(-1);
            } else if (event.key === "ArrowDown") {
                visualCompareRef.value?.stepNode(1);
            } else if (event.key === "ArrowLeft") {
                if (!visualCompareRef.value?.stepEvidence(-1)) {
                    visualCompareRef.value?.stepNode(-1);
                }
            } else if (event.key === "ArrowRight") {
                if (!visualCompareRef.value?.stepEvidence(1)) {
                    visualCompareRef.value?.stepNode(1);
                }
            }
        }
    }
}

onMounted(() => {
    void pollOnce();
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("click", onDocumentClick);
    window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
    unmounted = true;
    shellHeader?.registerSwarmBridge(null);
    clearPollTimer();
    inFlightController?.abort();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    document.removeEventListener("click", onDocumentClick);
    window.removeEventListener("keydown", onKeydown);
});

watch(() => props.workId, () => {
    clearPollTimer();
    rerunAfterFlight = false;
    inFlightController?.abort();
    inFlightController = null;
    inFlightPromise = null;
    data.value = null;
    hoveredNodeId.value = null;
    selectedNodeId.value = null;
    drawerOpen.value = false;
    openPopover.value = null;
    loading.value = true;
    loadError.value = null;
    pollError.value = null;
    connectionHealth.value = "live";
    void pollOnce();
});

const navigate = (href: string) => void router.push(href);
</script>

<template>
    <div class="swarm-shell" data-testid="swarm-command-center">
        <div v-if="!data" class="mx-auto flex h-full w-full max-w-[960px] items-center justify-center p-6">
            <LoadState
                :loading="loading"
                :error="loadError"
                :has-data="false"
                label="正在读取蜂群总控状态"
                :subject="`${props.workId} 的蜂群编排`"
                up-href="/"
                up-label="回到首页"
                @navigate="navigate"
                @retry="void pollOnce({forceFresh: true})"
            />
        </div>

        <template v-else>
            <h1 tabindex="-1" class="sr-only">{{ data.topology.title || data.snapshot.title }}</h1>

            <!-- 1. S01 紧凑视角切换与运行脉搏细带（顶栏身份与主按钮已合入主浮岛 44px 岛头） -->
            <SwarmCockpitBar
                v-model:active-view="activeView"
                :data="data"
                :focus-node-id="focusNodeId"
                :visual-nodes-count="visualNodesCount"
                :ready-cr-count="crCounts.ready"
                :audit-cr-count="crCounts.audit"
                :open-popover="openPopover"
                :appearance="currentTheme"
                :has-shell-header="Boolean(shellHeader)"
                :connection-health="connectionHealth"
                :manual-refreshing="manualRefreshing"
                :last-synced-at="lastSyncedAt"
                :poll-error="pollError"
                @toggle-popover="togglePopover"
                @toggle-appearance="toggleAppearanceMode"
                @refresh="void handleManualRefresh()"
            />

            <section class="shrink-0 border-b border-[var(--divider)] bg-[var(--bg-panel)]" aria-labelledby="swarm-live-title" data-swarm-live="true">
                <h2 id="swarm-live-title" class="m-0">
                    <button type="button" class="swarm-live-toggle nb-ui-focus-ring" :aria-expanded="liveOpen" aria-controls="swarm-live-list" @click="liveOpen = !liveOpen">
                        <span class="size-2 shrink-0 rounded-full" :class="orca?.available && liveAgents.length > 0 ? 'bg-[var(--status-success)]' : 'bg-[var(--text-muted)]'" aria-hidden="true" />
                        <span class="font-semibold">实时</span>
                        <span class="min-w-0 flex-1 truncate text-left font-normal tabular-nums text-[var(--text-secondary)]">{{ liveSummary }}</span>
                        <span class="i-lucide-chevron-down size-4 shrink-0 text-[var(--text-muted)] transition-transform [transition-duration:var(--motion-fast)]" :class="liveOpen ? '' : '-rotate-90'" aria-hidden="true" />
                    </button>
                </h2>
                <div v-show="liveOpen && liveAgents.length > 0" id="swarm-live-list" class="nbdev-scroll-y swarm-live-list">
                    <LiveAgentList :agents="liveAgents" :open-id="details.openId.value" :tail="details.tail.value" :diff="details.diff.value" :error="details.error.value" @toggle="details.toggle" @navigate="navigate" />
                </div>
            </section>

            <!-- R2-5：主舞台相对容器（抽屉、遮罩、原语浮层全部承载在控制条下方，零顶栏/眉栏遮挡） -->
            <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="swarm-stage-body">
                <!-- 2. 原语申购与变更审批双分组浮层 -->
                <SwarmChangeRequests
                    :data="data"
                    :open="openPopover === 'cr'"
                    @inspect-node="openInspector"
                />

                <!-- 3. 主画布区域（并行泳道 + 走廊贝塞尔连线 + 1:1 总装站台 / 视觉展板 / 四级架构） -->
                <SwarmTopologyView
                    :data="data"
                    :active-view="activeView"
                    :selected-node-id="selectedNodeId"
                    :drawer-open="drawerOpen"
                    :hovered-node-id="hoveredNodeId"
                    @hover-node="(id) => (hoveredNodeId = id)"
                    @inspect-node="openInspector"
                    @switch-view="(v) => (activeView = v)"
                />

                <!-- 4. 右侧滑出宽幅实景检视抽屉（690px ⇄ 1060px 扩宽审片 + ↑/↓ 连翻 + 16:10 0ms 瞬切舞台 + L2 标签） -->
                <SwarmVisualCompare
                    ref="visualCompareRef"
                    :data="data"
                    :open="drawerOpen"
                    :node-id="selectedNodeId"
                    @close="closeInspector(true)"
                    @select-node="openInspector"
                    @open-all-crs="openPopover = 'cr'"
                />
            </div>
        </template>
    </div>
</template>

<style scoped>
.swarm-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    background-color: var(--bg-panel);
    color: var(--text-main);
}
.swarm-live-toggle {
    display: flex;
    width: 100%;
    min-height: 36px;
    align-items: center;
    gap: 8px;
    padding: 0 16px;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-size: 12.5px;
    cursor: pointer;
}
.swarm-live-toggle:hover {
    background: var(--bg-hover);
}
/* 实时列表最多占三成高：下面的画布始终看得见。 */
.swarm-live-list {
    max-height: 30vh;
    border-top: 1px solid var(--divider);
}
</style>
