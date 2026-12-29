<script setup lang="ts">
import {computed} from "vue";
import {isPlainClick, workHref} from "../host/routes.js";
import {
    buildPlainPostureText,
    formatQuotaShortLabel,
    formatShortTime,
    resolveNodeVisualTone,
    type SwarmApiStateData,
    type SwarmMainViewMode,
    type SwarmVisualTone,
} from "../host/swarm.js";

/**
 * R2 蜂群总控台单条器械顶栏、单行直白态势/因果解读眉栏与顶栏右锚定「运行脉搏」毛玻璃轻浮层。
 * 契约见同名 .md（纯零件，耦合度 0）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    focusNodeId: string | null;
    visualNodesCount: number;
    readyCrCount: number;
    auditCrCount: number;
    openPopover: "pulse" | "cr" | "receipts" | "cmdTarget" | null;
    appearance: "light" | "dark";
    canExpandNav?: boolean;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    syncing: boolean;
    lastSyncedAt: string | null;
    pollError: string | null;
    canWrite: boolean;
    writeDisabledReason: string | null;
}>();

const emit = defineEmits<{
    "update:activeView": [value: SwarmMainViewMode];
    "toggle-popover": [name: "pulse" | "cr"];
    "toggle-appearance": [];
    "expand-nav": [];
    navigate: [href: string];
    refresh: [];
    "open-inject": [];
}>();

const snap = computed(() => props.data.snapshot);
const budget = computed(() => snap.value.cockpit.budget);
const agents = computed(() => snap.value.cockpit.agents);
const telemetry = computed(() => snap.value.cockpit.hostTelemetry);
const permits = computed(() => snap.value.cockpit.permits);
const quotas = computed(() => snap.value.cockpit.quotas);

const isPaused = computed(() => snap.value.lifecyclePhase === "paused");

const pulseDotClass = computed(() => {
    if (props.connectionHealth === "error") return "dot-paused";
    if (props.connectionHealth === "stale") return "dot-review";
    if (isPaused.value) return "dot-paused";
    if (snap.value.lifecyclePhase === "standby" && agents.value.active === 0) return "dot-standby";
    return "dot-merged";
});

const primaryQuotaSummary = computed(() => {
    const first = quotas.value[0];
    if (!first || first.fiveHourUsedPct === null) {
        return `可用 ${telemetry.value.availableMemoryGiB}G`;
    }
    return `${formatQuotaShortLabel(first.bucket, first.provider)} ${first.fiveHourUsedPct}%`;
});

const trainCounts = computed(() => {
    const merged = snap.value.integrationBranch.mergedNodeIds.length;
    const queued = snap.value.integrationBranch.mergeQueue.length;
    const productTotal = snap.value.nodes.filter((n) => n.deliverableKind === "product").length;
    const denom = merged + queued > 0 ? merged + queued : Math.max(1, productTotal);
    return {merged, queued, denom};
});

const crBadge = computed(() => {
    if (props.readyCrCount > 0) {
        return {dot: "dot-review", pill: "pill-review", text: `${props.readyCrCount} 待批`};
    }
    if (props.auditCrCount > 0) {
        return {dot: "dot-standby", pill: "pill-standby", text: `${props.auditCrCount} 查重`};
    }
    return {dot: "dot-merged", pill: "pill-merged", text: snap.value.changeRequests.length > 0 ? "已清" : "0 待审"};
});

const postureText = computed(() =>
    buildPlainPostureText({
        data: props.data,
        focusNodeId: props.focusNodeId,
        connectionHealth: props.connectionHealth,
        pollError: props.pollError,
        writeDisabledReason: props.writeDisabledReason,
    }),
);

function dotClassOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running": return "dot-running";
    case "review": return "dot-review";
    case "decision": return "dot-decision";
    case "merged": return "dot-merged";
    case "paused": return "dot-paused";
    case "external": return "dot-external";
    default: return "dot-standby";
    }
}

const postureDotClass = computed(() => {
    if (props.pollError || props.connectionHealth === "error") return "dot-paused";
    if (props.connectionHealth === "stale") return "dot-review";
    if (props.focusNodeId) {
        const node = snap.value.nodes.find((n) => n.nodeId === props.focusNodeId);
        if (node) {
            const hasReal = (node.visualEvidence?.latestCaptures ?? []).some(
                (c) => (props.data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
            );
            return dotClassOfTone(resolveNodeVisualTone(node, snap.value.handoffSlices, hasReal));
        }
    }
    if (isPaused.value) return "dot-paused";
    if (snap.value.lifecyclePhase === "standby" && agents.value.active === 0) return "dot-standby";
    return "dot-running";
});

const syncTimeText = computed(() => {
    const t = formatShortTime(props.lastSyncedAt ?? snap.value.updatedAt);
    if (props.connectionHealth === "error") return `断线 · ${t}`;
    if (props.connectionHealth === "stale") return `陈旧 · ${t}`;
    if (props.connectionHealth === "paused_hidden") return `后台暂停 · ${t}`;
    return `同步 ${t}`;
});

const pulseStatusBanner = computed(() => {
    if (props.connectionHealth === "error" || props.connectionHealth === "stale") {
        return {dot: "dot-paused", toneCls: "text-[var(--status-danger)]", label: "轮询异常 · 已锁写保护"};
    }
    if (isPaused.value) {
        return {dot: "dot-paused", toneCls: "text-[var(--status-warning)]", label: "全局调度已手动暂停"};
    }
    if (snap.value.lifecyclePhase === "standby" && agents.value.active === 0) {
        return {dot: "dot-standby", toneCls: "text-[var(--text-secondary)]", label: `待命就绪 · 限制闸 ${telemetry.value.limitingGate}`};
    }
    return {dot: "dot-merged", toneCls: "text-[var(--status-success)]", label: `双闸放行 · 限制闸 ${telemetry.value.limitingGate}`};
});

const activeModeInfo = computed(() => props.data.policy.modes[props.data.policy.activeMode] ?? null);

function quotaBarPct(used: number | null): number {
    if (used === null || Number.isNaN(used)) return 0;
    return Math.max(0, Math.min(100, used));
}

function quotaStatusNote(status: string, note?: string | null): string {
    if (note) return note;
    switch (status) {
    case "drain_priority": return "优先消耗期";
    case "sleep_protect": return "低余量休眠保护";
    case "sprint_window": return "重置前冲刺窗";
    case "exhausted": return "额度已耗尽";
    case "healthy": return "余量平稳";
    default: return "待采样";
    }
}

function followWork(event: MouseEvent): void {
    const href = workHref(props.data.workId);
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <div class="shrink-0">
        <!-- 1. 单条器械顶栏（52px，--bg-sidebar，全屏仅 1 颗实心主按钮） -->
        <header class="topbar" data-testid="swarm-topbar">
            <div class="topbar-left">
                <button
                    v-if="canExpandNav"
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-icon-sm"
                    aria-label="打开面板导航"
                    title="打开面板导航"
                    @click="emit('expand-nav')"
                >
                    <span class="i-lucide-panel-left-open size-3.5" aria-hidden="true" />
                </button>

                <a
                    :href="workHref(data.workId)"
                    class="nb-btn nb-btn-quiet nb-btn-sm shrink-0 no-underline"
                    :title="`返回 ${data.workId}`"
                    @click="followWork"
                >
                    <span class="i-lucide-arrow-left size-3.5" aria-hidden="true" />
                    <span class="hide-below-1120 font-mono">{{ data.workId.split("-")[0] }}</span>
                </a>

                <h1 class="page-title truncate" :title="data.topology.title || snap.title">
                    {{ data.topology.title || snap.title }}
                </h1>

                <!-- 无灰底槽主视角切换（并行泳道 / 视觉展板 / 四级架构，相邻项 0.00px 跳变） -->
                <nav class="unboxed-switch shrink-0" role="tablist" aria-label="总控台主视图切换">
                    <button
                        type="button"
                        role="tab"
                        class="unboxed-switch-btn"
                        :aria-selected="activeView === 'swimlane'"
                        data-testid="swarm-view-swimlane"
                        @click="emit('update:activeView', 'swimlane')"
                    >
                        <span class="i-lucide-sliders-horizontal size-3.5" aria-hidden="true" />
                        <span class="zero-shift-text" data-text="并行泳道"><span>并行泳道</span></span>
                    </button>
                    <button
                        type="button"
                        role="tab"
                        class="unboxed-switch-btn"
                        :aria-selected="activeView === 'gallery'"
                        data-testid="swarm-view-gallery"
                        @click="emit('update:activeView', 'gallery')"
                    >
                        <span class="i-lucide-layout-grid size-3.5" aria-hidden="true" />
                        <span class="zero-shift-text" data-text="视觉展板"><span>视觉展板</span></span>
                        <span class="tabular inline-flex min-w-4 justify-center text-[11.5px] text-[var(--text-muted)]">
                            {{ visualNodesCount }}
                        </span>
                    </button>
                    <button
                        type="button"
                        role="tab"
                        class="unboxed-switch-btn"
                        :aria-selected="activeView === 'org'"
                        data-testid="swarm-view-org"
                        @click="emit('update:activeView', 'org')"
                    >
                        <span class="i-lucide-network size-3.5" aria-hidden="true" />
                        <span class="zero-shift-text" data-text="四级架构"><span>四级架构</span></span>
                    </button>
                </nav>
            </div>

            <div class="topbar-right">
                <!-- 顶栏单行运行脉搏微胶囊 -->
                <button
                    type="button"
                    class="nb-btn nb-btn-paper pulse-pill-btn tabular"
                    :aria-expanded="openPopover === 'pulse'"
                    aria-controls="swarm-popover-pulse"
                    data-testid="swarm-pulse-trigger"
                    @click.stop="emit('toggle-popover', 'pulse')"
                >
                    <span class="status-dot" :class="pulseDotClass" aria-hidden="true" />
                    <span>席位 {{ agents.active }}/{{ agents.effectiveCap }}</span>
                    <span class="h-3 w-px bg-[var(--divider)]" aria-hidden="true" />
                    <span>预算 {{ budget.availableCalls }}/{{ budget.totalCalls }}</span>
                    <span class="hide-below-1260 inline-block h-3 w-px bg-[var(--divider)]" aria-hidden="true" />
                    <span class="hide-below-1260">{{ primaryQuotaSummary }}</span>
                    <span class="h-3 w-px bg-[var(--divider)]" aria-hidden="true" />
                    <span :class="trainCounts.merged > 0 ? 'text-[var(--status-success)]' : 'text-[var(--text-secondary)]'">
                        总装 {{ trainCounts.merged }}/{{ trainCounts.denom }}
                    </span>
                    <span class="i-lucide-chevron-down size-3 text-[var(--text-muted)]" aria-hidden="true" />
                </button>

                <!-- S06 原语申购与变更审批入口 -->
                <button
                    type="button"
                    class="nb-btn nb-btn-paper cr-pill-trigger tabular"
                    :aria-expanded="openPopover === 'cr'"
                    aria-controls="swarm-popover-cr"
                    data-testid="swarm-cr-trigger"
                    @click.stop="emit('toggle-popover', 'cr')"
                >
                    <span class="status-dot" :class="crBadge.dot" aria-hidden="true" />
                    <span>原语申购</span>
                    <span class="state-pill min-w-[44px]" :class="crBadge.pill">{{ crBadge.text }}</span>
                </button>

                <!-- 昼夜纸墨切换钮 -->
                <button
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-icon"
                    aria-label="切换宣纸昼色与纸墨夜色"
                    title="切换宣纸昼色 / 纸墨夜色"
                    data-testid="swarm-theme-toggle"
                    @click="emit('toggle-appearance')"
                >
                    <span :class="appearance === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-4" aria-hidden="true" />
                </button>

                <!-- 全屏唯一实心主色按钮 -->
                <button
                    type="button"
                    class="nb-btn nb-btn-primary"
                    :disabled="!canWrite"
                    :title="!canWrite ? (writeDisabledReason ?? '当前只读或连接异常') : undefined"
                    data-testid="swarm-open-inject-btn"
                    @click="emit('open-inject')"
                >
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    <span>新增需求</span>
                </button>
            </div>
        </header>

        <!-- 2. 顶栏下方单行直白态势与因果解读眉栏（36px，--bg-main，0px 跳变） -->
        <div class="posture-bar" data-testid="swarm-posture-bar">
            <div class="posture-summary" role="status">
                <span class="status-dot" :class="postureDotClass" aria-hidden="true" />
                <span class="posture-text" :class="pollError ? 'text-[var(--status-danger)]' : ''" :title="postureText">
                    {{ postureText }}
                </span>
            </div>

            <div class="posture-controls">
                <span
                    class="state-pill"
                    :class="data.source === 'live-ledger' ? 'pill-merged' : 'pill-standby'"
                    data-testid="swarm-source-badge"
                >
                    {{ data.source === "live-ledger" ? "隔离账本" : "待命配置" }}
                </span>

                <button
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-sm tabular"
                    title="立即同步最新蜂群快照（后台每 5 秒静默轮询，零卡片重排）"
                    data-testid="swarm-poll-status"
                    @click="emit('refresh')"
                >
                    <span class="i-lucide-refresh-cw size-3" :class="syncing ? 'animate-spin' : ''" aria-hidden="true" />
                    <span>{{ syncTimeText }}</span>
                </button>
            </div>
        </div>

        <!-- 3. 顶栏锚定轻浮层 A：运行脉搏完整遥测 -->
        <section
            id="swarm-popover-pulse"
            class="top-anchored-popover glass-popover w-[min(484px,calc(100vw-28px))] p-4"
            :data-open="openPopover === 'pulse'"
            aria-label="运行脉搏与资源遥测详情"
            data-testid="swarm-popover-pulse"
            @click.stop
        >
            <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-3">
                <h2 class="font-serif-title m-0 text-[15.5px] font-semibold text-[var(--text-main)]">运行脉搏与配额水位</h2>
                <span class="inline-flex items-center gap-1.5 text-[12px]" :class="pulseStatusBanner.toneCls">
                    <span class="status-dot" :class="pulseStatusBanner.dot" aria-hidden="true" />
                    <span>{{ pulseStatusBanner.label }}</span>
                </span>
            </div>

            <!-- 双闸滞回与宿主机健康 -->
            <div class="border-b border-[var(--divider)] py-3">
                <div class="mb-2 flex items-center justify-between text-[12px]">
                    <span class="font-medium text-[var(--text-secondary)]">双闸滞回与宿主机</span>
                    <span class="tabular text-[var(--text-muted)]">
                        并发席位 {{ agents.active }} / {{ agents.effectiveCap }}（硬上限 {{ agents.hardCap }}）
                    </span>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                    <div class="rounded-[calc(var(--radius-button-md)+1px)] bg-[var(--bg-subtle)] px-3 py-2">
                        <div class="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                            <span>Gate A · 宿主机内存</span>
                            <span :class="telemetry.availableMemoryGiB >= 2.5 ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'">
                                {{ telemetry.availableMemoryGiB >= 2.5 ? "放行" : "收紧" }}
                            </span>
                        </div>
                        <div class="tabular mt-0.5 text-[12.5px] font-medium text-[var(--text-main)]">
                            {{ telemetry.cpuCores }} 核 · 可用 {{ telemetry.availableMemoryGiB }} / {{ telemetry.totalMemoryGiB }} GiB
                        </div>
                        <div class="tabular mt-0.5 text-[11px] text-[var(--text-muted)]">
                            负载 {{ telemetry.load1m.toFixed(1) }} · Swap {{ telemetry.swapUsedGiB }}/{{ telemetry.swapTotalGiB }}G（{{ telemetry.swapGrowthMiBPerMin }}M/m）
                        </div>
                    </div>
                    <div class="rounded-[calc(var(--radius-button-md)+1px)] bg-[var(--bg-subtle)] px-3 py-2">
                        <div class="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                            <span>Gate B · 重计算租约</span>
                            <span class="text-[var(--status-success)]">
                                {{ permits.buildTypecheck.inUse + permits.browserPreview.inUse === 0 ? "空闲" : "占用中" }}
                            </span>
                        </div>
                        <div class="tabular mt-0.5 text-[12.5px] font-medium text-[var(--text-main)]">
                            build {{ permits.buildTypecheck.inUse }}/{{ permits.buildTypecheck.limit }} · browser {{ permits.browserPreview.inUse }}/{{ permits.browserPreview.limit }}
                        </div>
                        <div class="mt-0.5 truncate text-[11px] text-[var(--text-muted)]" :title="activeModeInfo?.description ?? data.policy.activeMode">
                            路由策略：{{ data.policy.activeMode }}
                        </div>
                    </div>
                </div>
            </div>

            <!-- 预算三池 + 独立审计专用池 -->
            <div class="border-b border-[var(--divider)] py-3">
                <div class="mb-2 flex items-center justify-between text-[12px]">
                    <span class="font-medium text-[var(--text-secondary)]">{{ budget.totalCalls }} 槽预算余量</span>
                    <span class="tabular font-medium text-[var(--text-main)]">
                        {{ budget.availableCalls }} / {{ budget.totalCalls }}
                        <span v-if="budget.historicalImport" class="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                            （含历史借记 {{ budget.historicalImport.spentCalls }}）
                        </span>
                    </span>
                </div>
                <div class="grid grid-cols-4 gap-2 text-center">
                    <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] px-2 py-1.5">
                        <div class="text-[11px] text-[var(--text-muted)]">主线池</div>
                        <div class="tabular mt-0.5 text-[12px] font-semibold text-[var(--text-main)]">
                            {{ budget.pools.mainline.available }}/{{ budget.pools.mainline.allocated }}
                        </div>
                    </div>
                    <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] px-2 py-1.5">
                        <div class="text-[11px] text-[var(--text-muted)]">返工池</div>
                        <div class="tabular mt-0.5 text-[12px] font-semibold text-[var(--text-main)]">
                            {{ budget.pools.rework.available }}/{{ budget.pools.rework.allocated }}
                        </div>
                    </div>
                    <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] px-2 py-1.5">
                        <div class="text-[11px] text-[var(--text-muted)]">预留池</div>
                        <div class="tabular mt-0.5 text-[12px] font-semibold text-[var(--text-main)]">
                            {{ budget.pools.dynamicReserve.available }}/{{ budget.pools.dynamicReserve.allocated }}
                        </div>
                    </div>
                    <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] px-2 py-1.5">
                        <div class="text-[11px] text-[var(--text-muted)]">独立审计</div>
                        <div class="tabular mt-0.5 text-[12px] font-semibold text-[var(--text-main)]">
                            {{ budget.auditBudget.available }}/{{ budget.auditBudget.allocated }}
                        </div>
                    </div>
                </div>
            </div>

            <!-- 模型配额水位 -->
            <div class="pt-3">
                <div class="mb-2 flex items-center justify-between text-[12px]">
                    <span class="font-medium text-[var(--text-secondary)]">模型通道配额水位（{{ quotas.length }} 桶）</span>
                    <span class="text-[11px] text-[var(--text-muted)]">5h 已用 / 7d 已用</span>
                </div>
                <div v-if="quotas.length === 0" class="py-2 text-[12px] text-[var(--text-secondary)]">
                    暂无实时模型配额采样
                </div>
                <div v-else class="space-y-2">
                    <div v-for="(q, idx) in quotas" :key="q.bucket">
                        <div class="mb-1 flex items-center justify-between gap-2 text-[12px]">
                            <span class="min-w-0 truncate font-medium text-[var(--text-main)]" :title="q.activeModeNote ?? q.bucket">
                                {{ formatQuotaShortLabel(q.bucket, q.provider) }}
                                <span class="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                                    {{ quotaStatusNote(q.status, q.activeModeNote) }}
                                </span>
                            </span>
                            <span class="tabular shrink-0 text-[var(--text-secondary)]">
                                {{ q.fiveHourUsedPct !== null ? `${q.fiveHourUsedPct}%` : "—" }} / {{ q.sevenDayUsedPct !== null ? `${q.sevenDayUsedPct}%` : "—" }}
                            </span>
                        </div>
                        <div class="h-1.5 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]">
                            <div
                                class="h-full rounded-[var(--radius-pill)]"
                                :class="q.status === 'exhausted' || q.status === 'sleep_protect' ? 'bg-[var(--status-danger)]' : q.status === 'drain_priority' || idx === 0 ? 'bg-[var(--accent-main)]' : 'bg-[var(--text-muted)]'"
                                :style="{width: `${quotaBarPct(q.fiveHourUsedPct)}%`}"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </section>
    </div>
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

.topbar {
    height: 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 20px;
    background-color: var(--bg-sidebar);
    border-bottom: 1px solid var(--divider);
    position: relative;
    z-index: 36;
}
@media (max-width: 1120px) {
    .topbar {
        padding: 0 14px;
    }
    .hide-below-1120 {
        display: none;
    }
}
@media (max-width: 1260px) {
    .hide-below-1260 {
        display: none !important;
    }
}

.topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.page-title {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-main);
    white-space: nowrap;
    margin: 0;
    max-width: 340px;
    letter-spacing: -0.005em;
}
@media (max-width: 1360px) {
    .page-title {
        max-width: 220px;
    }
}
@media (max-width: 980px) {
    .page-title {
        max-width: 150px;
    }
}

.topbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.unboxed-switch {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.unboxed-switch-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-button-md);
    border: 1px solid transparent;
    background-color: transparent;
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.unboxed-switch-btn:hover:not([aria-selected="true"]) {
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}
.unboxed-switch-btn[aria-selected="true"] {
    background-color: var(--bg-panel);
    color: var(--text-main);
    border-color: var(--border-color);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.zero-shift-text {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}
.zero-shift-text > span {
    grid-area: 1 / 1;
}
.zero-shift-text::after {
    content: attr(data-text);
    grid-area: 1 / 1;
    font-weight: 600;
    visibility: hidden;
    pointer-events: none;
    user-select: none;
    height: 0;
    overflow: hidden;
}

.nb-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border-radius: var(--radius-button-md);
    border: 1px solid transparent;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.nb-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.nb-btn-sm {
    height: 27px;
    padding: 0 9px;
    font-size: 12px;
    border-radius: var(--radius-button-sm);
}
.nb-btn-icon {
    width: 32px;
    height: 32px;
    padding: 0;
}
.nb-btn-icon-sm {
    width: 27px;
    height: 27px;
    padding: 0;
    border-radius: var(--radius-button-sm);
}

.pulse-pill-btn {
    border-radius: var(--radius-pill);
    padding: 0 12px;
}
.cr-pill-trigger {
    padding: 0 10px;
}

.nb-btn-primary {
    background-color: var(--accent-main);
    color: var(--text-inverse);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--accent-main) 26%, transparent);
}
.nb-btn-primary:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--accent-main) 90%, var(--text-main));
    box-shadow: 0 2px 7px color-mix(in srgb, var(--accent-main) 34%, transparent);
}

.nb-btn-paper {
    background-color: var(--bg-panel);
    color: var(--text-main);
    border-color: var(--border-color);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}
.nb-btn-paper:hover:not(:disabled) {
    background-color: var(--bg-hover);
    border-color: var(--border-strong);
}
.nb-btn-paper[aria-expanded="true"] {
    border-color: var(--border-strong);
    background-color: var(--bg-panel);
}

.nb-btn-quiet {
    background-color: transparent;
    color: var(--text-secondary);
}
.nb-btn-quiet:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    display: inline-block;
}
.dot-running {
    background-color: var(--status-info);
    box-shadow: 0 0 0 2.5px var(--status-info-bg);
}
.dot-review {
    background-color: var(--status-warning);
    box-shadow: 0 0 0 2.5px var(--status-warning-bg);
}
.dot-decision {
    background-color: var(--status-warning);
}
.dot-merged {
    background-color: var(--status-success);
}
.dot-paused {
    background-color: var(--status-danger);
}
.dot-standby {
    background-color: var(--text-muted);
    opacity: 0.65;
}
.dot-external {
    background-color: transparent;
    border: 1.5px solid var(--status-info);
}

.state-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 19px;
    padding: 0 6.5px;
    border-radius: var(--radius-pill);
    font-size: 11px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.pill-running { background-color: var(--status-info-bg); color: var(--status-info); }
.pill-review { background-color: var(--status-warning-bg); color: var(--status-warning); }
.pill-merged { background-color: var(--status-success-bg); color: var(--status-success); }
.pill-paused { background-color: var(--status-danger-bg); color: var(--status-danger); }
.pill-standby { background-color: color-mix(in srgb, var(--text-main) 7%, transparent); color: var(--text-muted); }

.posture-bar {
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 20px;
    background-color: var(--bg-main);
    border-bottom: 1px solid color-mix(in srgb, var(--divider) 65%, transparent);
    position: relative;
    z-index: 35;
}
@media (max-width: 1120px) {
    .posture-bar {
        padding: 0 14px;
    }
}

.posture-summary {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
    font-size: 12.5px;
    color: var(--text-secondary);
}

.posture-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.posture-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.glass-popover {
    background-color: var(--overlay-surface, color-mix(in srgb, var(--bg-panel) 86%, transparent));
    backdrop-filter: var(--overlay-blur, blur(8px));
    -webkit-backdrop-filter: var(--overlay-blur, blur(8px));
    border-radius: var(--radius-dialog);
    box-shadow: var(--glass-rim, none), var(--elevation-popover);
}

.top-anchored-popover {
    position: fixed;
    top: 58px;
    right: 20px;
    z-index: 48;
    transform-origin: top right;
    opacity: 1;
    transform: scale(1);
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}
.top-anchored-popover[data-open="false"] {
    opacity: 0;
    transform: scale(0.96);
    pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
    .top-anchored-popover,
    .top-anchored-popover[data-open="false"] {
        transform: none;
    }
}
</style>
