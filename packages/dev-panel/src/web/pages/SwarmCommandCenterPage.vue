<script setup lang="ts">
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect} from "vue";
import {useRouter} from "vue-router";
import {ApiError, getJson} from "../host/api.js";
import {useAgentDetails} from "../host/live-agent.js";
import {useResource} from "../host/panel-data.js";
import {writeAppearance} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {
    computeSwimlaneBarLayout,
    getChangeApprovalGate,
    groupNodesIntoSwimlanes,
    isTerminalChangeStatus,
    shouldAcceptSnapshot,
    type SwarmApiStateData,
    type SwarmMainViewMode,
} from "../host/swarm.js";
import {buildSwarmLiveGraph} from "../host/swarm-graph.js";
import {applyAppearance, currentTheme} from "../host/theme.js";
import type {LiveAgent, NowData} from "../host/types.js";
import {useSwarmLiveController} from "../host/use-swarm-live.js";
import LiveAgentList from "../parts/LiveAgentList.vue";
import LoadState from "../parts/LoadState.vue";
import SwarmActiveStrip from "../parts/SwarmActiveStrip.vue";
import SwarmChangeRequests from "../parts/SwarmChangeRequests.vue";
import SwarmCockpitBar from "../parts/SwarmCockpitBar.vue";
import SwarmLiveGraph from "../parts/SwarmLiveGraph.vue";
import SwarmLiveInspector from "../parts/SwarmLiveInspector.vue";
import SwarmTopologyView from "../parts/SwarmTopologyView.vue";

/**
 * 蜂群编排全景总控台（`/swarm/:workId`），严格只读：
 * - 默认主视图为 S01 左→右四层活态树状裂变图谱（融合 `GET /api/swarm/:workId/state` 与 `GET /api/now` 编排外真实在跑代理），彻底取代旧 6×4 表格泳道；
 * - 唯一 44px 单层岛头内提供 `0ms` 无灰底槽切换：`活态图谱` | `视觉展板` | `四级架构` | `清单`，配无遮罩右侧 L2 实况监视窗。
 * 契约见并列同名 SwarmCommandCenterPage.md。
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
const lastSyncedAt = ref<string | null>(null);

const activeView = ref<SwarmMainViewMode>("graph");
const openPopover = ref<"pulse" | "cr" | null>(null);
const retryingOrca = ref(false);

const graphRef = ref<InstanceType<typeof SwarmLiveGraph> | null>(null);
const inspectorRef = ref<InstanceType<typeof SwarmLiveInspector> | null>(null);

let popoverReturnFocusEl: HTMLElement | null = null;

// ---- 实时 `/api/now`：融合归属到本 Work 的真实在跑会话（含编排外活跃单兵）与待答评审板 ----
const now = useResource<NowData>(() => "/api/now", ["now", "records", "activity"]);
const belongsHere = (agent: LiveAgent) => agent.swarmWorkId === props.workId || agent.workId === props.workId;
const liveAgents = computed<LiveAgent[]>(() => [
    ...(now.data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" && belongsHere(item.agent) ? [item.agent] : [])),
    ...(now.data.value?.workingNow ?? []).filter(belongsHere),
]);
const orca = computed(() => now.data.value?.sources.orca ?? null);
const listDetails = useAgentDetails();

// ---- 构建本 Work 的四层左→右活态裂变图谱布局 ----
const liveCtrl = useSwarmLiveController({
    buildLayout: ({expandedSquadIds, expandedBranchSquadIds, selectedId, diffByCheckoutKey}) =>
        buildSwarmLiveGraph({
            scope: {kind: "work", workId: props.workId},
            nowData: now.data.value,
            swarmData: data.value,
            works: shellHeader?.overviewWorks?.value ?? null,
            expandedSquadIds,
            expandedBranchSquadIds,
            selectedId,
            diffByCheckoutKey,
            theme: currentTheme.value,
        }),
    pageReady: () => Boolean(data.value),
    isGraphView: () => activeView.value === "graph",
    onRevealTarget: (id) => {
        if (activeView.value === "graph") {
            graphRef.value?.revealTarget(id);
        }
    },
    onFitAndCenter: () => void nextTick(() => graphRef.value?.fitAndCenter(true)),
    inspectorRef,
    onCloseTopPopover: () => {
        if (!openPopover.value) return false;
        closePopover(true);
        return true;
    },
});

const graphLayout = liveCtrl.layout;

/** 单项目视图下全仓其它项目此刻在动的代理席数（用于直达条右端温和提示并直达 `/now`）。 */
const otherProjectActiveCount = computed(() => {
    if (!now.data.value?.sources.orca.available) return 0;
    return now.data.value.workingNow.filter((ag) => !belongsHere(ag)).length;
});

function onSelectActiveStripAgent(nodeId: string): void {
    openPopover.value = null;
    liveCtrl.selectTarget(nodeId);
    void nextTick(() => graphRef.value?.centerTarget(nodeId, true));
}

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

const needsOwnerCount = computed(() => {
    const snap = data.value?.snapshot;
    if (!snap) return 0;
    if (snap.lifecyclePhase === "completed" || snap.lifecyclePhase === "aborted") return 0;
    return Math.max(
        graphLayout.value.gateNodeIds.length,
        snap.cockpit.agents.needsOwner
            + crCounts.value.ready
            + (snap.lifecyclePhase === "awaiting_owner_merge" ? 1 : 0),
    );
});

const headerPortalEl = computed(() => shellHeader?.headerPortalTarget?.value ?? null);

function toggleAppearanceMode(): void {
    if (shellHeader) {
        shellHeader.toggleAppearance();
        return;
    }
    const next = currentTheme.value === "dark" ? "light" : "dark";
    writeAppearance(next);
    applyAppearance(next);
}

// 同步当前蜂群身份与状态至主浮岛唯一 44px 岛头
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

function ensureNodeInspectable(nodeId: string): void {
    // 若所点节点当前处于未展开的待命折叠态（例如在四级架构或清单里点了一个待命计划节点），自动展开其所属战队使 L2 监视窗能命中该节点
    if (!graphLayout.value.placedNodes.has(nodeId) && data.value) {
        const snapNode = data.value.snapshot.nodes.find((n) => n.nodeId === nodeId);
        if (snapNode) {
            const next = new Set(liveCtrl.expandedSquadIds.value);
            next.add(snapNode.parentTeamId);
            liveCtrl.expandedSquadIds.value = next;
        }
    }
    openPopover.value = null;
    void nextTick(() => {
        liveCtrl.selectTarget(nodeId, {reveal: activeView.value === "graph"});
    });
}

function onClickGateSpotlight(): void {
    if (activeView.value !== "graph") {
        activeView.value = "graph";
        void nextTick(() => liveCtrl.toggleGateSpotlight());
        return;
    }
    liveCtrl.toggleGateSpotlight();
}

async function handleRetryOrca(): Promise<void> {
    if (retryingOrca.value) return;
    retryingOrca.value = true;
    try {
        await now.reload();
    } finally {
        retryingOrca.value = false;
    }
}

// ---- 清单视图辅助派生 ----
const teamRowsForList = computed(() => (data.value ? groupNodesIntoSwimlanes(data.value) : []));
function nodeListSummary(nodeId: string): {badge: string; action: string} {
    if (!data.value) return {badge: "待命", action: ""};
    const node = data.value.snapshot.nodes.find((n) => n.nodeId === nodeId);
    if (!node) return {badge: "待命", action: ""};
    const lay = computeSwimlaneBarLayout(node, data.value);
    return {badge: lay.badgeLabel, action: lay.actionText};
}

// ---- 5 秒顺序轮询 + 可见性暂停 + 乱序拒收 ----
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
            }
            loading.value = false;
            loadError.value = null;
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

async function handleManualRefresh(): Promise<void> {
    manualRefreshing.value = true;
    try {
        await Promise.all([pollOnce({forceFresh: true}), now.reload()]);
    } finally {
        manualRefreshing.value = false;
    }
}

function onDocumentClick(): void {
    if (openPopover.value) {
        closePopover(false);
    }
}

onMounted(() => {
    void pollOnce();
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("click", onDocumentClick);
    window.addEventListener("keydown", liveCtrl.handleKeydown);
});

onBeforeUnmount(() => {
    unmounted = true;
    shellHeader?.registerSwarmBridge(null);
    clearPollTimer();
    inFlightController?.abort();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    document.removeEventListener("click", onDocumentClick);
    window.removeEventListener("keydown", liveCtrl.handleKeydown);
});

watch(() => props.workId, () => {
    clearPollTimer();
    rerunAfterFlight = false;
    inFlightController?.abort();
    inFlightController = null;
    inFlightPromise = null;
    data.value = null;
    liveCtrl.closeInspector(false);
    liveCtrl.expandedSquadIds.value = new Set();
    liveCtrl.expandedBranchSquadIds.value = new Set();
    openPopover.value = null;
    loading.value = true;
    loadError.value = null;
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

            <!-- 桌面宽屏：将单行 ViewSwitch、+N 待命、等你拍板、额度与变更申请直接传送入唯一 44px 岛头（彻底消灭多重顶栏） -->
            <Teleport v-if="headerPortalEl" :to="headerPortalEl">
                <SwarmCockpitBar
                    v-model:active-view="activeView"
                    part="bar"
                    :data="data"
                    :visual-nodes-count="visualNodesCount"
                    :ready-cr-count="crCounts.ready"
                    :audit-cr-count="crCounts.audit"
                    :standby-count="graphLayout.totalStandbyCount"
                    :all-standby-expanded="graphLayout.allStandbyExpanded"
                    :waiting-gate-count="graphLayout.gateNodeIds.length"
                    :gate-spotlight="liveCtrl.gateSpotlight.value"
                    :open-popover="openPopover"
                    :appearance="currentTheme"
                    :has-shell-header="true"
                    :connection-health="connectionHealth"
                    :manual-refreshing="manualRefreshing"
                    :last-synced-at="lastSyncedAt"
                    @toggle-all-standby="liveCtrl.toggleAllStandby()"
                    @toggle-gate-spotlight="onClickGateSpotlight"
                    @toggle-popover="togglePopover"
                    @toggle-appearance="toggleAppearanceMode"
                    @refresh="void handleManualRefresh()"
                />
            </Teleport>

            <!-- 窄屏（< 1024px，含 390×844）或脱离外壳单独挂载时的单行无滚动条横滑轻工具条 -->
            <div v-else class="swarm-fallback-bar relative overflow-x-auto">
                <SwarmCockpitBar
                    v-model:active-view="activeView"
                    part="bar"
                    :data="data"
                    :visual-nodes-count="visualNodesCount"
                    :ready-cr-count="crCounts.ready"
                    :audit-cr-count="crCounts.audit"
                    :standby-count="graphLayout.totalStandbyCount"
                    :all-standby-expanded="graphLayout.allStandbyExpanded"
                    :waiting-gate-count="graphLayout.gateNodeIds.length"
                    :gate-spotlight="liveCtrl.gateSpotlight.value"
                    :open-popover="openPopover"
                    :appearance="currentTheme"
                    :has-shell-header="Boolean(shellHeader)"
                    :connection-health="connectionHealth"
                    :manual-refreshing="manualRefreshing"
                    :last-synced-at="lastSyncedAt"
                    @toggle-all-standby="liveCtrl.toggleAllStandby()"
                    @toggle-gate-spotlight="onClickGateSpotlight"
                    @toggle-popover="togglePopover"
                    @toggle-appearance="toggleAppearanceMode"
                    @refresh="void handleManualRefresh()"
                />
            </div>

            <!-- 主舞台：左侧活态图谱 / 视觉展板 / 四级架构 / 清单 + 右侧无遮罩 L2 实况监视窗 -->
            <div class="stage-body" data-testid="swarm-stage-body">
                <!-- 右上锚定轻浮层 A：运行脉搏与配额水位 -->
                <SwarmCockpitBar
                    part="popover"
                    :data="data"
                    :active-view="activeView"
                    :visual-nodes-count="visualNodesCount"
                    :ready-cr-count="crCounts.ready"
                    :audit-cr-count="crCounts.audit"
                    :standby-count="graphLayout.totalStandbyCount"
                    :all-standby-expanded="graphLayout.allStandbyExpanded"
                    :waiting-gate-count="graphLayout.gateNodeIds.length"
                    :gate-spotlight="liveCtrl.gateSpotlight.value"
                    :open-popover="openPopover"
                    :appearance="currentTheme"
                    :connection-health="connectionHealth"
                    :manual-refreshing="manualRefreshing"
                    :last-synced-at="lastSyncedAt"
                    @toggle-popover="togglePopover"
                    @refresh="void handleManualRefresh()"
                />

                <!-- 右上锚定轻浮层 B：组件与范围变更申请（只读） -->
                <SwarmChangeRequests
                    :data="data"
                    :open="openPopover === 'cr'"
                    @inspect-node="ensureNodeInspectable"
                />

                <!-- 视图 1（默认）：顶部「此刻在动 N 席」实时直达条 + S01 左→右四层活态树状裂变图谱（v-show 保活，切到展板/清单再切回保留缩放与平移） -->
                <div v-show="activeView === 'graph'" class="flex min-h-0 min-w-0 flex-1 flex-col">
                    <SwarmActiveStrip
                        :agents="graphLayout.activeAgents"
                        :selected-id="liveCtrl.selectedId.value"
                        :orca-online="graphLayout.orcaOnline"
                        :other-active-count="otherProjectActiveCount"
                        @select="onSelectActiveStripAgent"
                        @navigate="navigate"
                    />
                    <SwarmLiveGraph
                        ref="graphRef"
                        :layout="graphLayout"
                        :scope-key="`work:${props.workId}`"
                        :selected-id="liveCtrl.selectedId.value"
                        :gate-spotlight="liveCtrl.gateSpotlight.value"
                        :retrying-orca="retryingOrca"
                        @select="(id) => liveCtrl.selectTarget(id)"
                        @toggle-squad-standby="(sqId) => liveCtrl.toggleSquadStandby(sqId)"
                        @toggle-squad-branches="(baseId) => liveCtrl.toggleSquadBranches(baseId)"
                        @toggle-gate-spotlight="liveCtrl.toggleGateSpotlight()"
                        @retry-orca="void handleRetryOrca()"
                    />
                </div>

                <!-- 视图 2 & 3：视觉展板（gallery）与四级架构（org） -->
                <SwarmTopologyView
                    v-if="activeView === 'gallery' || activeView === 'org'"
                    :data="data"
                    :active-view="activeView"
                    :selected-node-id="liveCtrl.selectedId.value"
                    :inspector-open="liveCtrl.selectedId.value !== null || liveCtrl.endedTargetNotice.value !== null"
                    @inspect-node="ensureNodeInspectable"
                    @switch-view="activeView = 'graph'"
                />

                <!-- 视图 4：平铺清单（本 Work 实时 Orca 会话 + 各专家团节点台账） -->
                <div v-else-if="activeView === 'list'" class="nbdev-scroll-y flex-1 px-4 py-4 sm:px-6" data-testid="swarm-list-view">
                    <div class="nbdev-stack-page mx-auto w-full max-w-[84rem]">
                        <section class="nbdev-stack" aria-labelledby="swarm-list-live">
                            <h2 id="swarm-list-live" class="nbdev-heading m-0 flex items-center gap-2">
                                实时会话
                                <span v-if="orca?.available" class="nbdev-secondary nbdev-num font-normal">{{ liveAgents.length }}</span>
                            </h2>
                            <div class="nbdev-paper-card overflow-hidden">
                                <LiveAgentList
                                    v-if="liveAgents.length > 0"
                                    :agents="liveAgents"
                                    :open-id="listDetails.openId.value"
                                    :tail="listDetails.tail.value"
                                    :diff="listDetails.diff.value"
                                    :error="listDetails.error.value"
                                    @toggle="listDetails.toggle"
                                    @navigate="navigate"
                                />
                                <p v-else class="nbdev-empty m-0 px-4 py-5 text-center">
                                    {{ orca?.available ? "本 Work 当前没有代理在动" : "连不上 Orca（保留上次快照），无法确认实时在动代理" }}
                                </p>
                            </div>
                        </section>

                        <section class="nbdev-stack" aria-labelledby="swarm-list-nodes">
                            <h2 id="swarm-list-nodes" class="nbdev-heading m-0 flex items-center gap-2">
                                编排专家团与节点台账
                                <span class="nbdev-secondary nbdev-num font-normal">{{ data.snapshot.nodes.length }}</span>
                            </h2>
                            <div class="flex flex-col gap-3">
                                <div
                                    v-for="team in teamRowsForList"
                                    :key="team.teamId"
                                    class="nbdev-paper-card overflow-hidden"
                                >
                                    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] bg-[var(--bg-subtle)] px-4 py-2.5">
                                        <span class="font-semibold text-[var(--text-main)]">{{ team.shortCode }} · {{ team.displayName }}</span>
                                        <span class="tabular text-[12px] text-[var(--text-secondary)]">
                                            {{ team.nodes.length }} 节点 · 调用次数 {{ team.spentCalls }}/{{ team.allocatedCalls }}
                                        </span>
                                    </div>
                                    <ul class="m-0 list-none p-0">
                                        <li
                                            v-for="node in team.nodes"
                                            :key="node.nodeId"
                                            class="border-b border-[var(--divider)] last:border-b-0"
                                        >
                                            <button
                                                type="button"
                                                class="swarm-list-row"
                                                :aria-pressed="liveCtrl.selectedId.value === node.nodeId"
                                                @click="ensureNodeInspectable(node.nodeId)"
                                            >
                                                <span class="min-w-0 flex-1">
                                                    <span class="block truncate font-semibold text-[var(--text-main)]">
                                                        <span class="font-mono text-[12px] text-[var(--text-secondary)]">{{ node.nodeId }}</span>
                                                        · {{ node.title }}
                                                    </span>
                                                    <span class="mt-0.5 block truncate text-[12px] text-[var(--text-secondary)]">
                                                        {{ nodeListSummary(node.nodeId).action }}
                                                    </span>
                                                </span>
                                                <span class="nbdev-status-chip nbdev-chip-neutral shrink-0">
                                                    {{ nodeListSummary(node.nodeId).badge }}
                                                </span>
                                            </button>
                                        </li>
                                    </ul>
                                </div>
                            </div>
                        </section>
                    </div>
                </div>

                <!-- 无遮罩右侧 L2 实况监视窗（460px ⇄ 760px，跨四视图共享） -->
                <SwarmLiveInspector
                    ref="inspectorRef"
                    :layout="graphLayout"
                    :selected-id="liveCtrl.selectedId.value"
                    :ended-notice="liveCtrl.endedTargetNotice.value"
                    :wide="liveCtrl.inspectorWide.value"
                    :swarm-data="data"
                    :tail-data="liveCtrl.tailData.value"
                    :tail-loading="liveCtrl.tailLoading.value"
                    :tail-error="liveCtrl.tailError.value"
                    :diff-data="liveCtrl.currentDiffData.value"
                    :diff-fetched-at="liveCtrl.currentDiffFetchedAt.value"
                    :diff-loading="liveCtrl.diffLoading.value"
                    :diff-error="liveCtrl.diffError.value"
                    :copied-text="liveCtrl.copiedText.value"
                    @close="liveCtrl.closeInspector(true)"
                    @select="(id) => ensureNodeInspectable(id)"
                    @step-patrol="(d) => liveCtrl.stepPatrol(d)"
                    @update:wide="(w) => (liveCtrl.inspectorWide.value = w)"
                    @refresh-tail="liveCtrl.refreshTail()"
                    @refresh-diff="liveCtrl.refreshDiff()"
                    @copy-text="(t) => void liveCtrl.copyText(t)"
                    @navigate="navigate"
                    @open-all-crs="openPopover = 'cr'"
                />
            </div>
        </template>
    </div>
</template>

<style scoped>
.tabular {
    font-variant-numeric: tabular-nums;
}

.swarm-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.swarm-fallback-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--divider);
    background-color: var(--bg-panel);
    flex-shrink: 0;
    scrollbar-width: none;
}
.swarm-fallback-bar::-webkit-scrollbar {
    display: none;
}

.stage-body {
    flex: 1 1 0%;
    min-height: 0;
    display: flex;
    position: relative;
    overflow: hidden;
}
@media (max-width: 820px) {
    .stage-body {
        flex-direction: column;
    }
}

.swarm-list-row {
    display: flex;
    width: 100%;
    min-width: 0;
    min-height: 46px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 16px;
    border: 0;
    background-color: transparent;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.swarm-list-row:hover {
    background-color: var(--bg-hover);
}
.swarm-list-row[aria-pressed="true"] {
    background-color: var(--accent-bg);
}
</style>
