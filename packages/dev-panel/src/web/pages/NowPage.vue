<script setup lang="ts">
import {Button, ViewSwitch, type ViewSwitchOption, type ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import {ApiError, getJson} from "../host/api.js";
import {relativeTime, workLabel} from "../host/format.js";
import {useAgentDetails} from "../host/live-agent.js";
import {formatSwarmPhase} from "../host/nav.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {artifactHref, isPlainClick, swarmHref, taskHref, workHref} from "../host/routes.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {shouldAcceptSnapshot, type SwarmApiStateData} from "../host/swarm.js";
import {buildSwarmLiveGraph, type SwarmGraphScope} from "../host/swarm-graph.js";
import {currentTheme} from "../host/theme.js";
import type {LiveAgent, NowData, NowDeliveredItem, NowWaitingItem} from "../host/types.js";
import {useSwarmLiveController} from "../host/use-swarm-live.js";
import LiveAgentList from "../parts/LiveAgentList.vue";
import LoadState from "../parts/LoadState.vue";
import SwarmActiveStrip from "../parts/SwarmActiveStrip.vue";
import SwarmLiveGraph from "../parts/SwarmLiveGraph.vue";
import SwarmLiveInspector from "../parts/SwarmLiveInspector.vue";

/**
 * “此刻”（`/now`）：默认呈现 S01 左→右全仓活态蜂群裂变图谱 + 无遮罩右侧 L2 实况监视窗，
 * 单层 44px 岛头支持 `0ms` 切换至单项目编排全景与 P0 清单视图。严格只读，契约见并列同名 NowPage.md。
 */
const route = useRoute();
const router = useRouter();
const shellHeader = inject(SHELL_HEADER_KEY, null);
const crumbOwner = Symbol("now-page-crumbs");

const now = useResource<NowData>(() => "/api/now", ["now", "records", "activity"]);
const data = computed(() => now.data.value);
const listDetails = useAgentDetails();

const activeMode = ref<string>(route.query.view === "list" ? "list" : "repo");
const retryingOrca = ref(false);
const swarmStatesByWork = shallowRef<Map<string, SwarmApiStateData>>(new Map());
const swarmFetchedAtByWork = shallowRef<Map<string, string>>(new Map());
const swarmErrorsByWork = shallowRef<Map<string, ApiError>>(new Map());
const swarmLoadingByWork = shallowRef<Set<string>>(new Set());

const SWARM_POLL_INTERVAL_MS = 10_000;
let swarmPollTimer: ReturnType<typeof setInterval> | null = null;
let unmounted = false;

const graphRef = ref<InstanceType<typeof SwarmLiveGraph> | null>(null);
const inspectorRef = ref<InstanceType<typeof SwarmLiveInspector> | null>(null);

function activeSwarmWorkIds(): string[] {
    const ids = new Set<string>((data.value?.swarms ?? []).map((s) => s.workId));
    if (activeMode.value.startsWith("work:")) {
        ids.add(activeMode.value.slice(5));
    }
    return [...ids];
}

// M5：随 `/api/now` 刷新及每 10s 持续轮询所需蜂群详情，复用 shouldAcceptSnapshot 防旧覆盖新，不吞掉错误
const swarmFetchControllers = new Map<string, AbortController>();
function refreshSwarmStates(workIds: readonly string[], force = false): void {
    if (unmounted) return;
    for (const wid of workIds) {
        if (!wid) continue;
        const existingCtrl = swarmFetchControllers.get(wid);
        if (existingCtrl) {
            if (!force) continue;
            existingCtrl.abort();
            swarmFetchControllers.delete(wid);
        }
        const ctrl = new AbortController();
        swarmFetchControllers.set(wid, ctrl);

        const nextLoading = new Set(swarmLoadingByWork.value);
        nextLoading.add(wid);
        swarmLoadingByWork.value = nextLoading;

        void (async () => {
            try {
                const res = await getJson<SwarmApiStateData>(`/api/swarm/${encodeURIComponent(wid)}/state`, ctrl.signal);
                if (unmounted || ctrl.signal.aborted) return;
                const prev = swarmStatesByWork.value.get(wid);
                const curSnap = prev
                    ? {
                        runId: prev.snapshot.runId,
                        stateRevision: prev.snapshot.stateRevision,
                        updatedAt: prev.snapshot.updatedAt,
                        source: prev.source,
                    }
                    : null;
                const incSnap = {
                    runId: res.data.snapshot.runId,
                    stateRevision: res.data.snapshot.stateRevision,
                    updatedAt: res.data.snapshot.updatedAt,
                    source: res.data.source,
                };
                if (shouldAcceptSnapshot(curSnap, incSnap)) {
                    const nextStates = new Map(swarmStatesByWork.value);
                    nextStates.set(wid, res.data);
                    swarmStatesByWork.value = nextStates;
                }
                const nextFetched = new Map(swarmFetchedAtByWork.value);
                nextFetched.set(wid, new Date().toISOString());
                swarmFetchedAtByWork.value = nextFetched;
                if (swarmErrorsByWork.value.has(wid)) {
                    const nextErrs = new Map(swarmErrorsByWork.value);
                    nextErrs.delete(wid);
                    swarmErrorsByWork.value = nextErrs;
                }
            } catch (error) {
                if (unmounted || ctrl.signal.aborted) return;
                if (error instanceof DOMException && error.name === "AbortError") return;
                const apiErr = error instanceof ApiError
                    ? error
                    : new ApiError(0, "network", error instanceof Error ? error.message : String(error));
                const nextErrs = new Map(swarmErrorsByWork.value);
                nextErrs.set(wid, apiErr);
                swarmErrorsByWork.value = nextErrs;
            } finally {
                if (swarmFetchControllers.get(wid) === ctrl) {
                    swarmFetchControllers.delete(wid);
                    const doneLoading = new Set(swarmLoadingByWork.value);
                    doneLoading.delete(wid);
                    swarmLoadingByWork.value = doneLoading;
                }
            }
        })();
    }
}

function onVisibilityChange(): void {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
        const ids = activeSwarmWorkIds();
        if (ids.length > 0) refreshSwarmStates(ids);
    }
}

// 登记唯一 44px 岛头面包屑与持续同步定时器
onMounted(() => {
    shellHeader?.registerCrumbs(crumbOwner, [{label: "首页", href: "/"}, {label: "此刻"}]);
    window.addEventListener("keydown", liveCtrl.handleKeydown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    swarmPollTimer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        const ids = activeSwarmWorkIds();
        if (ids.length > 0) refreshSwarmStates(ids);
    }, SWARM_POLL_INTERVAL_MS);
});
onBeforeUnmount(() => {
    unmounted = true;
    shellHeader?.registerCrumbs(crumbOwner, null);
    window.removeEventListener("keydown", liveCtrl.handleKeydown);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (swarmPollTimer) {
        clearInterval(swarmPollTimer);
        swarmPollTimer = null;
    }
    for (const ctrl of swarmFetchControllers.values()) ctrl.abort();
    swarmFetchControllers.clear();
});

// 每次 /api/now 数据刷新时同步重取活跃蜂群详情（M5）
watch(
    () => data.value,
    () => {
        const ids = activeSwarmWorkIds();
        if (ids.length > 0) refreshSwarmStates(ids);
    },
    {immediate: true},
);

const isGraphMode = computed(() => activeMode.value !== "list");

const graphScope = computed<SwarmGraphScope>(() => {
    if (activeMode.value.startsWith("work:")) {
        return {kind: "work", workId: activeMode.value.slice(5)};
    }
    return {kind: "repo"};
});

const scopeKey = computed(() =>
    graphScope.value.kind === "work" ? `work:${graphScope.value.workId}` : "repo",
);

const currentWorkSwarmData = computed<SwarmApiStateData | null>(() =>
    graphScope.value.kind === "work" ? (swarmStatesByWork.value.get(graphScope.value.workId) ?? null) : null,
);
const currentWorkSwarmError = computed<{message: string; status?: number} | null>(() => {
    if (graphScope.value.kind !== "work") return null;
    const err = swarmErrorsByWork.value.get(graphScope.value.workId);
    if (!err) return null;
    const label = workLabel(graphScope.value.workId);
    const msg = err.message.includes(label) ? err.message : `读取 ${label} 编排状态失败：${err.message}`;
    return {message: msg, status: err.status};
});
const currentWorkSwarmLoading = computed<boolean>(() =>
    graphScope.value.kind === "work"
        ? (swarmLoadingByWork.value.has(graphScope.value.workId) || (!currentWorkSwarmData.value && !currentWorkSwarmError.value))
        : false,
);

const liveCtrl = useSwarmLiveController({
    buildLayout: ({expandedSquadIds, expandedBranchSquadIds, selectedId, diffByCheckoutKey}) => {
        const scope = graphScope.value;
        const targetSwarm = scope.kind === "work" ? currentWorkSwarmData.value : null;
        return buildSwarmLiveGraph({
            scope,
            nowData: data.value,
            swarmData: targetSwarm,
            swarmStatesByWork: swarmStatesByWork.value,
            works: shellHeader?.overviewWorks?.value ?? null,
            expandedSquadIds,
            expandedBranchSquadIds,
            selectedId,
            diffByCheckoutKey,
            theme: currentTheme.value,
        });
    },
    pageReady: () => Boolean(data.value),
    isGraphView: () => isGraphMode.value && (graphScope.value.kind === "repo" || Boolean(currentWorkSwarmData.value)),
    onRevealTarget: (id) => graphRef.value?.revealTarget(id),
    onFitAndCenter: () => void nextTick(() => graphRef.value?.fitAndCenter(true)),
    inspectorRef,
});

const graphLayout = liveCtrl.layout;

/** 单项目编排全景下，全仓其他项目此刻正在干活的代理席数（避免首页与项目页在动数字错愕）。 */
const otherProjectActiveCount = computed(() => {
    if (graphScope.value.kind !== "work") return 0;
    const wid = graphScope.value.workId;
    if (!data.value?.sources.orca.available) return 0;
    return data.value.workingNow.filter(
        (ag) => ag.swarmWorkId !== wid && ag.workId !== wid,
    ).length;
});

function onSelectActiveStripAgent(nodeId: string): void {
    liveCtrl.selectTarget(nodeId);
    void nextTick(() => graphRef.value?.centerTarget(nodeId, true));
}

function onNavigateFromActiveStrip(href: string): void {
    if (href === "/now") {
        onSelectMode("repo");
        return;
    }
    navigate(href);
}

const inspectorSwarmData = computed<SwarmApiStateData | null>(() => {
    if (graphScope.value.kind === "work") {
        return swarmStatesByWork.value.get(graphScope.value.workId) ?? null;
    }
    const selId = liveCtrl.selectedId.value;
    if (!selId || selId.startsWith("squad:")) return null;
    const node = graphLayout.value.placedNodes.get(selId)?.node;
    const swId = node?.swarmWorkId ?? node?.workId ?? null;
    return swId ? (swarmStatesByWork.value.get(swId) ?? null) : null;
});

const viewSwitchOptions = computed<ViewSwitchOption[]>(() => {
    const opts: ViewSwitchOption[] = [
        {value: "repo", label: "全仓此刻蜂群", iconClass: "i-lucide-git-branch", testId: "now-view-repo"},
    ];
    for (const sw of (data.value?.swarms ?? []).slice(0, 2)) {
        opts.push({
            value: `work:${sw.workId}`,
            label: `${sw.workNumber} 编排全景`,
            iconClass: "i-lucide-network",
            testId: `now-view-swarm-${sw.workNumber}`,
        });
    }
    opts.push({value: "list", label: "清单视图", iconClass: "i-lucide-list", testId: "now-view-list"});
    return opts;
});

// R2：当蜂群详情刷新失败且当前正在显示图谱（含已有旧快照或全仓视图后台拉取失败）时，诚实给出温和失效提示与重试按钮
const staleSwarmTrouble = computed<{
    workIds: string[];
    text: string;
    detail: string;
    retrying: boolean;
} | null>(() => {
    if (!isGraphMode.value) return null;
    if (graphScope.value.kind === "work") {
        const wid = graphScope.value.workId;
        const cached = swarmStatesByWork.value.get(wid);
        const err = swarmErrorsByWork.value.get(wid);
        if (!cached || !err) return null;
        const ts = swarmFetchedAtByWork.value.get(wid) ?? cached.snapshot.updatedAt;
        return {
            workIds: [wid],
            text: `${workLabel(wid)} 蜂群状态更新失败，当前沿用${relativeTime(ts)}的数据`,
            detail: err.message,
            retrying: swarmLoadingByWork.value.has(wid),
        };
    }
    const failedIds = activeSwarmWorkIds().filter((wid) => swarmErrorsByWork.value.has(wid));
    if (failedIds.length === 0) return null;
    const firstId = failedIds[0]!;
    const firstErr = swarmErrorsByWork.value.get(firstId)!;
    const firstCached = swarmStatesByWork.value.get(firstId);
    const labelStr = failedIds.map((id) => workLabel(id)).join("、");
    if (firstCached) {
        const ts = swarmFetchedAtByWork.value.get(firstId) ?? firstCached.snapshot.updatedAt;
        return {
            workIds: failedIds,
            text: `${labelStr} 蜂群状态更新失败，当前沿用${relativeTime(ts)}的数据`,
            detail: firstErr.message,
            retrying: failedIds.some((id) => swarmLoadingByWork.value.has(id)),
        };
    }
    return {
        workIds: failedIds,
        text: `${labelStr} 蜂群详情读取失败，当前仅显示基础会话与分支`,
        detail: firstErr.message,
        retrying: failedIds.some((id) => swarmLoadingByWork.value.has(id)),
    };
});

function onSelectMode(val: ViewSwitchValue): void {
    if (typeof val !== "string" || val === activeMode.value) return;
    // R1：包裹在 runUserLayoutChange 内同步换算或静默清空选中项，绝不晚于 watch(layout) 误报“该会话已结束”
    liveCtrl.runUserLayoutChange(() => {
        activeMode.value = val;
    });
    if (val.startsWith("work:")) {
        const wid = val.slice(5);
        if (!swarmStatesByWork.value.has(wid) || swarmErrorsByWork.value.has(wid)) {
            refreshSwarmStates([wid], true);
        }
    }
}

// S8：在 `/now` 的 L2 监视窗点击关联申请「查看全部」时，直达该节点所属 Work 的蜂群总控台
function onOpenAllCrs(): void {
    const swId = inspectorSwarmData.value?.workId
        ?? (graphScope.value.kind === "work" ? graphScope.value.workId : null);
    if (swId) {
        navigate(swarmHref(swId));
    }
}

const waitingChipCount = computed(() =>
    isGraphMode.value
        ? graphLayout.value.gateNodeIds.length
        : (data.value?.waitingForOwner.length ?? 0),
);

function onClickHeaderGateChip(): void {
    if (!isGraphMode.value) {
        activeMode.value = "repo";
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

const headerPortalEl = computed(() => shellHeader?.headerPortalTarget?.value ?? null);

/* ---------------- P0 清单视图派生行（100% 完整保留） ---------------- */
type RecordItem = Exclude<NowWaitingItem, {kind: "agent"}>;
type Row = {key: string; title: string; sub: string; href: string | null; icon: string};

function recordRow(item: RecordItem): Row {
    if (item.kind === "board") {
        return {
            key: `board:${item.workId}/${item.taskId}/${item.artifactId}`,
            title: item.title ?? item.artifactId,
            sub: `${item.workId.slice(0, 6)} · ${item.taskId.split("-")[0]} · ${item.questionCount} 题待答`,
            href: artifactHref(item.workId, item.taskId, item.artifactId),
            icon: "i-lucide-layers",
        };
    }
    if (item.kind === "conflict") {
        return {
            key: `conflict:${item.label}`,
            title: `编号撞了：${item.label}`,
            sub: item.ids.join("、"),
            href: null,
            icon: "i-lucide-triangle-alert",
        };
    }
    return {
        key: `swarm:${item.workId}:${item.item.kind}:${item.item.id}`,
        title: item.item.title,
        sub: [item.swarmTitle, item.item.detail].filter(Boolean).join(" · "),
        href: swarmHref(item.workId),
        icon: "i-lucide-network",
    };
}

const waitingRows = computed(() =>
    (data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" ? [] : [recordRow(item)])),
);
const waitingAgents = computed<LiveAgent[]>(() =>
    (data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" ? [item.agent] : [])),
);

function deliveredRow(item: NowDeliveredItem): Row & {at: string; done: boolean | null} {
    if (item.kind === "board") {
        return {
            key: `board:${item.workId}/${item.taskId ?? "-"}/${item.artifactId}`,
            title: item.title ?? item.artifactId,
            sub: `${item.workId.slice(0, 6)}${item.taskId ? ` · ${item.taskId.split("-")[0]}` : ""}${item.waiting > 0 ? ` · ${item.waiting} 题待答` : ""}`,
            href: artifactHref(item.workId, item.taskId, item.artifactId),
            icon: "i-lucide-layers",
            at: item.at,
            done: null,
        };
    }
    const href = item.workId === null ? null : item.taskId === null ? workHref(item.workId) : taskHref(item.workId, item.taskId);
    return {
        key: `branch:${item.branch}`,
        title: item.subject,
        sub: `${item.branch} · ${item.sha.slice(0, 8)}`,
        href,
        icon: "i-lucide-git-branch",
        at: item.at,
        done: item.merged,
    };
}

const deliveredRows = computed(() => (data.value?.recentDelivered ?? []).map(deliveredRow));
const orca = computed(() => data.value?.sources.orca ?? null);
const git = computed(() => data.value?.sources.git ?? null);
const sourceTrouble = computed(() => [
    ...(orca.value && !orca.value.available ? [{name: "Orca", ...orca.value}] : []),
    ...(git.value && !git.value.available ? [{name: "Git", ...git.value}] : []),
]);

function chipClass(tone: string): string {
    return tone === "running"
        ? "nbdev-chip-running"
        : tone === "warning"
            ? "nbdev-chip-warning"
            : tone === "info"
                ? "nbdev-chip-info"
                : "nbdev-chip-neutral";
}

function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    navigate(href);
}
const navigate = (href: string) => void router.push(href);
</script>

<template>
    <div class="now-shell" data-testid="now-page">
        <h1 tabindex="-1" class="sr-only">此刻</h1>

        <!-- 桌面宽屏：将单行 ViewSwitch 与快捷芯片直接传送进主浮岛唯一的 44px 岛头（彻底消灭双层顶栏） -->
        <Teleport v-if="headerPortalEl && data" :to="headerPortalEl">
            <div class="now-header-controls" data-testid="now-header-controls">
                <ViewSwitch
                    :model-value="activeMode"
                    size="sm"
                    aria-label="此刻视图切换"
                    class="now-view-switch shrink-0"
                    :options="viewSwitchOptions"
                    @update:model-value="onSelectMode"
                />

                <button
                    v-if="isGraphMode && graphLayout.totalStandbyCount > 0"
                    type="button"
                    class="now-pill now-pill--accent tabular"
                    :aria-pressed="graphLayout.allStandbyExpanded"
                    data-testid="now-toggle-all-standby"
                    @click="liveCtrl.toggleAllStandby()"
                >
                    <span class="i-lucide-layers size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                        {{
                            graphLayout.allStandbyExpanded
                                ? `收起 ${graphLayout.totalStandbyCount} 待命`
                                : `展开 ${graphLayout.totalStandbyCount} 项待命`
                        }}
                    </span>
                </button>

                <button
                    v-if="waitingChipCount > 0"
                    type="button"
                    class="now-pill now-pill--amber tabular"
                    :aria-pressed="isGraphMode && liveCtrl.gateSpotlight.value"
                    :title="`高亮定位 ${waitingChipCount} 个待主人拍板事项`"
                    data-testid="now-gate-spotlight-chip"
                    @click="onClickHeaderGateChip"
                >
                    <span class="i-lucide-stamp size-3.5 shrink-0" aria-hidden="true" />
                    <span>等你拍板 ({{ waitingChipCount }})</span>
                </button>

                <span class="now-live-summary tabular cq-hide-1280" data-testid="now-live-summary">
                    {{ graphLayout.headerSummary }}
                </span>
            </div>
        </Teleport>

        <!-- 窄屏（< 1024px，含 390×844）或脱离外壳独立挂载（单测）时的单行无滚动条轻工具条 -->
        <div
            v-if="!headerPortalEl && data"
            class="now-fallback-bar relative overflow-x-auto"
            data-testid="now-fallback-bar"
        >
            <ViewSwitch
                :model-value="activeMode"
                size="sm"
                aria-label="此刻视图切换"
                class="shrink-0"
                :options="viewSwitchOptions"
                @update:model-value="onSelectMode"
            />
            <button
                v-if="isGraphMode && graphLayout.totalStandbyCount > 0"
                type="button"
                class="now-pill now-pill--accent tabular"
                :aria-pressed="graphLayout.allStandbyExpanded"
                data-testid="now-toggle-all-standby"
                @click="liveCtrl.toggleAllStandby()"
            >
                <span class="i-lucide-layers size-3.5 shrink-0" aria-hidden="true" />
                <span>{{ graphLayout.allStandbyExpanded ? `收起 ${graphLayout.totalStandbyCount} 待命` : `+${graphLayout.totalStandbyCount} 待命` }}</span>
            </button>
            <button
                v-if="waitingChipCount > 0"
                type="button"
                class="now-pill now-pill--amber tabular"
                :aria-pressed="isGraphMode && liveCtrl.gateSpotlight.value"
                data-testid="now-gate-spotlight-chip"
                @click="onClickHeaderGateChip"
            >
                <span class="i-lucide-stamp size-3.5 shrink-0" aria-hidden="true" />
                <span>等你拍板 ({{ waitingChipCount }})</span>
            </button>
        </div>

        <!-- 初始加载或读取错误态 -->
        <div v-if="!data" class="mx-auto flex h-full w-full max-w-[960px] items-center justify-center p-6">
            <LoadState v-bind="loadStateOf(now)" label="正在读取此刻的代理" @retry="now.reload()" />
        </div>

        <!-- 主舞台（N6 + M5 + R2 + M6：活态图谱用 v-show 保活缩放平移；Work 全景未就绪显示诚实加载/错误重试，旧数据轮询失败显示沿用提示条与重试） -->
        <div v-else class="stage-body" data-testid="now-graph-stage">
            <div v-show="isGraphMode" class="flex min-h-0 min-w-0 flex-1 flex-col">
                <!-- R2：已有旧蜂群快照后续刷新失败（或全仓后台蜂群详情读取失败）时的轻量诚实提示条 -->
                <div
                    v-if="staleSwarmTrouble && (graphScope.kind === 'repo' || Boolean(currentWorkSwarmData))"
                    role="status"
                    class="now-stale-banner"
                    :title="staleSwarmTrouble.detail"
                    data-testid="now-swarm-stale-banner"
                >
                    <span class="i-lucide-alert-circle size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
                    <span class="min-w-0 flex-1 truncate">
                        {{ staleSwarmTrouble.text }}
                    </span>
                    <Button
                        size="xs"
                        variant="secondary"
                        icon-class="i-lucide-refresh-cw"
                        :loading="staleSwarmTrouble.retrying"
                        class="shrink-0 bg-[var(--bg-input)] shadow-[0_0_0_1px_var(--divider)]"
                        data-testid="now-swarm-stale-retry"
                        @click="refreshSwarmStates(staleSwarmTrouble.workIds, true)"
                    >
                        重试
                    </Button>
                </div>

                <!-- M5：切到单项目编排全景而对应蜂群详情仍在首次加载或请求失败时，展示清晰加载/错误态与重试按钮 -->
                <div
                    v-if="graphScope.kind === 'work' && !currentWorkSwarmData"
                    class="mx-auto flex flex-1 items-center justify-center p-6"
                    data-testid="now-work-swarm-loadstate"
                >
                    <LoadState
                        :loading="currentWorkSwarmLoading"
                        :error="currentWorkSwarmError"
                        :has-data="false"
                        :label="`正在读取 ${workLabel(graphScope.workId)} 编排全景`"
                        :subject="`${workLabel(graphScope.workId)} 的蜂群状态`"
                        @retry="refreshSwarmStates([graphScope.workId], true)"
                    />
                </div>

                <!-- 顶部「此刻在动 N 席」实时直达条（0 席且无跨项目在动时自动收隐） -->
                <SwarmActiveStrip
                    v-if="graphScope.kind === 'repo' || Boolean(currentWorkSwarmData)"
                    :agents="graphLayout.activeAgents"
                    :selected-id="liveCtrl.selectedId.value"
                    :orca-online="graphLayout.orcaOnline"
                    :other-active-count="otherProjectActiveCount"
                    @select="onSelectActiveStripAgent"
                    @navigate="onNavigateFromActiveStrip"
                />

                <!-- 主模式 A：S01 左→右活态树状裂变图谱（v-show 切到清单再切回时 100% 保留平移与缩放） -->
                <SwarmLiveGraph
                    v-show="graphScope.kind === 'repo' || Boolean(currentWorkSwarmData)"
                    ref="graphRef"
                    :layout="graphLayout"
                    :scope-key="scopeKey"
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

            <!-- 主模式 B：保留完整的 P0 四段平铺清单视图（供平铺浏览长提交记录时一键切换） -->
            <div v-if="!isGraphMode" class="nbdev-scroll-y flex-1 px-4 py-4 sm:px-6" data-testid="now-list-stage">
                <div class="nbdev-stack-page mx-auto w-full max-w-[90rem]">
                    <LoadState v-bind="loadStateOf(now)" label="正在读取此刻的代理" @retry="now.reload()" />

                    <p
                        v-for="source in sourceTrouble"
                        :key="source.name"
                        role="status"
                        class="nbdev-hint nbdev-hint-warn m-0 flex flex-wrap items-center gap-2"
                        :data-now-source-error="source.name"
                    >
                        <span class="i-lucide-unplug nbdev-warn size-3.5" aria-hidden="true" />
                        <span class="min-w-0 break-words">
                            读不到 {{ source.name }}<template v-if="source.error">：{{ source.error }}</template>。{{ source.fetchedAt ? `下面是${relativeTime(source.fetchedAt)}读到的` : "还没有读到过" }}
                        </span>
                    </p>

                    <section class="nbdev-stack" aria-labelledby="now-waiting" data-now-section="waiting">
                        <h2 id="now-waiting" class="nbdev-heading m-0 flex items-center gap-2">
                            等你拍板
                            <span class="nbdev-num font-normal" :class="data.waitingForOwner.length > 0 ? 'nbdev-warn' : 'nbdev-secondary'">
                                {{ data.waitingForOwner.length }}
                            </span>
                        </h2>
                        <div class="nbdev-paper-card overflow-hidden">
                            <p v-if="data.waitingForOwner.length === 0" class="nbdev-empty m-0 px-4 py-5 text-center">没有等你拍板的事</p>
                            <div v-if="waitingAgents.length > 0" :class="waitingRows.length > 0 ? 'border-b border-[var(--divider)]' : ''">
                                <LiveAgentList
                                    :agents="waitingAgents"
                                    :open-id="listDetails.openId.value"
                                    :tail="listDetails.tail.value"
                                    :diff="listDetails.diff.value"
                                    :error="listDetails.error.value"
                                    @toggle="listDetails.toggle"
                                    @navigate="navigate"
                                />
                            </div>
                            <ul v-if="waitingRows.length > 0" class="m-0 list-none p-0">
                                <li v-for="row in waitingRows" :key="row.key" class="border-b border-[var(--divider)] last:border-b-0">
                                    <component :is="row.href ? 'a' : 'div'" :href="row.href ?? undefined" class="now-row" @click="row.href && follow($event, row.href)">
                                        <span class="size-4 shrink-0 text-[var(--text-muted)]" :class="row.icon" aria-hidden="true" />
                                        <span class="min-w-0 flex-1">
                                            <span class="block truncate font-semibold">{{ row.title }}</span>
                                            <span class="now-sub">{{ row.sub }}</span>
                                        </span>
                                        <span v-if="row.href" class="i-lucide-chevron-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                    </component>
                                </li>
                            </ul>
                        </div>
                    </section>

                    <section class="nbdev-stack" aria-labelledby="now-working" data-now-section="working">
                        <h2 id="now-working" class="nbdev-heading m-0 flex items-center gap-2">
                            正在干活
                            <span v-if="orca?.available" class="nbdev-secondary nbdev-num font-normal">{{ data.workingNow.length }}</span>
                        </h2>
                        <div class="nbdev-paper-card overflow-hidden">
                            <LiveAgentList
                                v-if="data.workingNow.length > 0"
                                :agents="data.workingNow"
                                :open-id="listDetails.openId.value"
                                :tail="listDetails.tail.value"
                                :diff="listDetails.diff.value"
                                :error="listDetails.error.value"
                                @toggle="listDetails.toggle"
                                @navigate="navigate"
                            />
                            <p v-else class="nbdev-empty m-0 px-4 py-5 text-center">
                                {{ orca?.available ? "没有代理在动" : "读不到 Orca，不知道有没有代理在动" }}
                            </p>
                        </div>
                    </section>

                    <section class="nbdev-stack" aria-labelledby="now-delivered" data-now-section="delivered">
                        <h2 id="now-delivered" class="nbdev-heading m-0 flex items-center gap-2">
                            刚交付
                            <span class="nbdev-secondary nbdev-num font-normal">{{ data.deliveredTotal }}</span>
                            <span class="nbdev-secondary text-[length:var(--text-xs)] font-normal">24 小时内</span>
                        </h2>
                        <div class="nbdev-paper-card overflow-hidden">
                            <p v-if="deliveredRows.length === 0" class="nbdev-empty m-0 px-4 py-5 text-center">
                                {{ git?.available ? "24 小时内没有交付" : "读不到 Git，不知道有没有新提交" }}
                            </p>
                            <ul v-else class="m-0 list-none p-0">
                                <li v-for="row in deliveredRows" :key="row.key" class="border-b border-[var(--divider)] last:border-b-0">
                                    <component :is="row.href ? 'a' : 'div'" :href="row.href ?? undefined" class="now-row" @click="row.href && follow($event, row.href)">
                                        <span class="size-4 shrink-0 text-[var(--text-muted)]" :class="row.icon" aria-hidden="true" />
                                        <span class="min-w-0 flex-1">
                                            <span class="block truncate font-semibold">{{ row.title }}</span>
                                            <span class="now-sub">{{ row.sub }}</span>
                                        </span>
                                        <span v-if="row.done !== null" class="nbdev-status-chip shrink-0" :class="row.done ? 'nbdev-chip-running' : 'nbdev-chip-neutral'">
                                            {{ row.done ? "已合入" : "未合入" }}
                                        </span>
                                        <span class="shrink-0 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">{{ relativeTime(row.at) }}</span>
                                    </component>
                                </li>
                            </ul>
                            <p v-if="data.deliveredTotal > deliveredRows.length" class="nbdev-secondary m-0 border-t border-[var(--divider)] px-4 py-2 text-[length:var(--text-xs)]">
                                只列最新 {{ deliveredRows.length }} 条
                            </p>
                        </div>
                    </section>

                    <section v-if="data.swarms.length > 0" class="nbdev-stack" aria-labelledby="now-swarms" data-now-section="swarms">
                        <h2 id="now-swarms" class="nbdev-heading m-0 flex items-center gap-2">
                            编排项目
                            <span class="nbdev-secondary nbdev-num font-normal">{{ data.swarms.length }}</span>
                        </h2>
                        <div class="nbdev-paper-card overflow-hidden">
                            <ul class="m-0 list-none p-0">
                                <li v-for="sw in data.swarms" :key="sw.workId" class="border-b border-[var(--divider)] last:border-b-0">
                                    <a :href="swarmHref(sw.workId)" class="now-row" :data-now-swarm="sw.workId" @click="follow($event, swarmHref(sw.workId))">
                                        <span class="i-lucide-network size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                        <span class="min-w-0 flex-1">
                                            <span class="block truncate font-semibold">{{ sw.workNumber }} · {{ sw.title }}</span>
                                            <span class="now-sub">
                                                {{ orca?.available ? `在动 ${sw.liveAgentCount}` : "读不到 Orca" }} · 已交稿 {{ sw.deliveredNodes }}/{{ sw.totalNodes }} · 已合入 {{ sw.mergedNodes }}/{{ sw.trainTotal }} · {{ sw.source === "live-ledger" ? "账本" : "配置" }}更新于{{ relativeTime(sw.updatedAt) }}
                                            </span>
                                        </span>
                                        <span class="nbdev-status-chip shrink-0" :class="chipClass(formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).tone)">
                                            {{ formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).label }}
                                        </span>
                                    </a>
                                </li>
                            </ul>
                        </div>
                    </section>
                </div>
            </div>

            <SwarmLiveInspector
                ref="inspectorRef"
                :layout="graphLayout"
                :selected-id="liveCtrl.selectedId.value"
                :ended-notice="liveCtrl.endedTargetNotice.value"
                :wide="liveCtrl.inspectorWide.value"
                :swarm-data="inspectorSwarmData"
                :tail-data="liveCtrl.tailData.value"
                :tail-loading="liveCtrl.tailLoading.value"
                :tail-error="liveCtrl.tailError.value"
                :diff-data="liveCtrl.currentDiffData.value"
                :diff-fetched-at="liveCtrl.currentDiffFetchedAt.value"
                :diff-loading="liveCtrl.diffLoading.value"
                :diff-error="liveCtrl.diffError.value"
                :copied-text="liveCtrl.copiedText.value"
                @close="liveCtrl.closeInspector(true)"
                @select="(id) => liveCtrl.selectTarget(id, {reveal: true})"
                @step-patrol="(d) => liveCtrl.stepPatrol(d)"
                @update:wide="(w) => (liveCtrl.inspectorWide.value = w)"
                @refresh-tail="liveCtrl.refreshTail()"
                @refresh-diff="liveCtrl.refreshDiff()"
                @copy-text="(t) => void liveCtrl.copyText(t)"
                @navigate="navigate"
                @open-all-crs="onOpenAllCrs"
            />
        </div>
    </div>
</template>

<style scoped>
.tabular {
    font-variant-numeric: tabular-nums;
}

.now-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.now-header-controls {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
}

.now-live-summary {
    font-size: 11.5px;
    color: var(--text-muted);
    white-space: nowrap;
}

@container nbdev-main (max-width: 1280px) {
    .cq-hide-1280 {
        display: none !important;
    }
}
@container nbdev-main (max-width: 1120px) {
    .now-view-switch :deep([role="radio"] > span:first-child) {
        display: none;
    }
}

.now-fallback-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--divider);
    background-color: var(--bg-panel);
    flex-shrink: 0;
    scrollbar-width: none;
}
.now-fallback-bar::-webkit-scrollbar {
    display: none;
}

.now-stale-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    font-size: 12px;
    color: var(--text-main);
    background-color: color-mix(in srgb, var(--status-warning) 9%, var(--bg-panel));
    border-bottom: 1px solid color-mix(in srgb, var(--status-warning) 26%, var(--divider));
    flex-shrink: 0;
}

.now-pill {
    height: 28px;
    padding: 0 9px;
    border-radius: var(--radius-control);
    border: 0;
    font-size: var(--text-xs);
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.now-pill--accent {
    background-color: color-mix(in srgb, var(--accent-main) 10%, transparent);
    color: var(--accent-text, var(--accent-main));
}
.now-pill--accent:hover {
    background-color: var(--accent-bg);
}
.now-pill--accent[aria-pressed="true"] {
    background-color: var(--accent-bg);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 32%, transparent);
}
.now-pill--amber {
    background-color: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}
.now-pill--amber:hover {
    background-color: color-mix(in srgb, var(--status-warning) 18%, transparent);
}
.now-pill--amber[aria-pressed="true"] {
    background-color: color-mix(in srgb, var(--status-warning) 20%, var(--bg-input));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--status-warning) 44%, transparent);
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

.now-row {
    display: flex;
    min-width: 0;
    min-height: 44px;
    align-items: center;
    gap: 10px;
    padding: 8px 16px;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-decoration: none;
}
a.now-row:hover {
    background-color: var(--bg-hover);
}
a.now-row:focus-visible {
    outline: 2px solid var(--accent-main);
    outline-offset: -2px;
}
.now-sub {
    display: block;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
