<script setup lang="ts">
import {ViewSwitch, type ViewSwitchOption, type ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import {getJson} from "../host/api.js";
import {relativeTime} from "../host/format.js";
import {useAgentDetails} from "../host/live-agent.js";
import {formatSwarmPhase} from "../host/nav.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {artifactHref, isPlainClick, swarmHref, taskHref, workHref} from "../host/routes.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import type {SwarmApiStateData} from "../host/swarm.js";
import {buildSwarmLiveGraph, type SwarmGraphScope} from "../host/swarm-graph.js";
import {currentTheme} from "../host/theme.js";
import type {LiveAgent, NowData, NowDeliveredItem, NowWaitingItem} from "../host/types.js";
import {useSwarmLiveController} from "../host/use-swarm-live.js";
import LiveAgentList from "../parts/LiveAgentList.vue";
import LoadState from "../parts/LoadState.vue";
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

const graphRef = ref<InstanceType<typeof SwarmLiveGraph> | null>(null);
const inspectorRef = ref<InstanceType<typeof SwarmLiveInspector> | null>(null);

// 登记唯一 44px 岛头面包屑
onMounted(() => {
    shellHeader?.registerCrumbs(crumbOwner, [{label: "首页", href: "/"}, {label: "此刻"}]);
    window.addEventListener("keydown", liveCtrl.handleKeydown);
});
onBeforeUnmount(() => {
    shellHeader?.registerCrumbs(crumbOwner, null);
    window.removeEventListener("keydown", liveCtrl.handleKeydown);
    for (const ctrl of swarmFetchControllers.values()) ctrl.abort();
    swarmFetchControllers.clear();
});

// 后台静默预取已登记蜂群的拓扑与 2× 截图清单（点亮全仓图谱的 2× 缩略图并支持 0ms 切全景）
const swarmFetchControllers = new Map<string, AbortController>();
function prefetchSwarmStates(workIds: readonly string[]): void {
    for (const wid of workIds) {
        if (swarmFetchControllers.has(wid)) continue;
        const ctrl = new AbortController();
        swarmFetchControllers.set(wid, ctrl);
        void (async () => {
            try {
                const res = await getJson<SwarmApiStateData>(`/api/swarm/${encodeURIComponent(wid)}/state`, ctrl.signal);
                if (ctrl.signal.aborted) return;
                const next = new Map(swarmStatesByWork.value);
                next.set(wid, res.data);
                swarmStatesByWork.value = next;
            } catch {
                // 蜂群详情仅作缩略图与全景增强，失败静默退回纯 /api/now 分组
            } finally {
                if (swarmFetchControllers.get(wid) === ctrl) {
                    swarmFetchControllers.delete(wid);
                }
            }
        })();
    }
}

watch(
    () => (data.value?.swarms ?? []).map((s) => s.workId).join(","),
    () => {
        const ids = (data.value?.swarms ?? []).map((s) => s.workId);
        if (ids.length > 0) prefetchSwarmStates(ids);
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

const graphLayout = computed(() => {
    const scope = graphScope.value;
    const targetSwarm = scope.kind === "work" ? (swarmStatesByWork.value.get(scope.workId) ?? null) : null;
    return buildSwarmLiveGraph({
        scope,
        nowData: data.value,
        swarmData: targetSwarm,
        swarmStatesByWork: swarmStatesByWork.value,
        works: shellHeader?.overviewWorks?.value ?? null,
        expandedSquadIds: liveCtrl.expandedSquadIds.value,
        diffByCheckoutKey: liveCtrl.diffByCheckoutKey.value,
        theme: currentTheme.value,
    });
});

const liveCtrl = useSwarmLiveController({
    layout: graphLayout,
    keyboardActive: () => isGraphMode.value && Boolean(data.value),
    onRevealTarget: (id) => graphRef.value?.revealTarget(id),
    onFitAndCenter: () => void nextTick(() => graphRef.value?.fitAndCenter(true)),
    inspectorRef,
});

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

function onSelectMode(val: ViewSwitchValue): void {
    if (typeof val !== "string" || val === activeMode.value) return;
    activeMode.value = val;
    if (val === "list") {
        liveCtrl.selectTarget(null);
        return;
    }
    void nextTick(() => {
        const cur = liveCtrl.selectedId.value;
        if (!cur) return;
        if (cur.startsWith("squad:")) {
            const sqId = cur.slice(6);
            if (!graphLayout.value.placedSquads.some((s) => s.id === sqId)) {
                liveCtrl.selectTarget(null);
            }
        } else if (!graphLayout.value.placedNodes.has(cur)) {
            liveCtrl.selectTarget(null);
        }
    });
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

                <span class="now-live-summary tabular cq-hide-1180" data-testid="now-live-summary">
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

        <!-- 主模式 A：S01 左→右活态树状裂变图谱 + 无遮罩右侧 L2 实况监视窗 -->
        <div v-else-if="isGraphMode" class="stage-body" data-testid="now-graph-stage">
            <SwarmLiveGraph
                ref="graphRef"
                :layout="graphLayout"
                :scope-key="scopeKey"
                :selected-id="liveCtrl.selectedId.value"
                :gate-spotlight="liveCtrl.gateSpotlight.value"
                :retrying-orca="retryingOrca"
                @select="(id) => liveCtrl.selectTarget(id)"
                @toggle-squad-standby="(sqId) => liveCtrl.toggleSquadStandby(sqId)"
                @toggle-gate-spotlight="liveCtrl.toggleGateSpotlight()"
                @retry-orca="void handleRetryOrca()"
            />

            <SwarmLiveInspector
                ref="inspectorRef"
                :layout="graphLayout"
                :selected-id="liveCtrl.selectedId.value"
                :wide="liveCtrl.inspectorWide.value"
                :swarm-data="inspectorSwarmData"
                :tail-data="liveCtrl.tailData.value"
                :tail-loading="liveCtrl.tailLoading.value"
                :tail-error="liveCtrl.tailError.value"
                :diff-data="liveCtrl.currentDiffData.value"
                :diff-loading="liveCtrl.diffLoading.value"
                :diff-error="liveCtrl.diffError.value"
                :copied-text="liveCtrl.copiedText.value"
                @close="liveCtrl.selectTarget(null)"
                @select="(id) => liveCtrl.selectTarget(id, {reveal: true})"
                @step-patrol="(d) => liveCtrl.stepPatrol(d)"
                @update:wide="(w) => (liveCtrl.inspectorWide.value = w)"
                @refresh-tail="liveCtrl.refreshTail()"
                @refresh-diff="liveCtrl.refreshDiff()"
                @copy-text="(t) => void liveCtrl.copyText(t)"
                @navigate="navigate"
            />
        </div>

        <!-- 主模式 B：保留完整的 P0 四段平铺清单视图（供平铺浏览长提交记录时一键切换） -->
        <div v-else class="nbdev-scroll-y flex-1 px-4 py-4 sm:px-6" data-testid="now-list-stage">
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

@container nbdev-main (max-width: 1180px) {
    .cq-hide-1180 {
        display: none !important;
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
