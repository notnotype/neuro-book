<script setup lang="ts">
import {Button, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {formatShortTime, LIFECYCLE_LABELS, type SwarmApiStateData} from "../host/swarm.js";
import {isPlainClick, workHref} from "../host/routes.js";

/** 全局驾驶舱顶栏与核心指标条。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    syncing: boolean;
    lastSyncedAt: string | null;
    pollError: string | null;
    busyIntent: string | null;
}>();

const emit = defineEmits<{
    navigate: [href: string];
    refresh: [];
    "toggle-pause": [];
    "open-inject": [];
}>();

const snap = computed(() => props.data.snapshot);
const lifecycle = computed(() => LIFECYCLE_LABELS[snap.value.lifecyclePhase]);
const isPaused = computed(() => snap.value.lifecyclePhase === "paused");

// M1：连接健康态与在途标志分离；重连在途期间绝不解锁危险写按钮
const controlsDisabled = computed(
    () => !props.data.isolatedWritable || props.connectionHealth === "error" || props.connectionHealth === "stale",
);
const disabledReason = computed(() => {
    if (props.connectionHealth === "error" || props.connectionHealth === "stale") {
        return "轮询连接异常，已锁定控制操作";
    }
    if (!props.data.isolatedWritable) {
        return "未配置隔离工作区，当前只读待命";
    }
    return null;
});

// S1：预算进度条按真实已耗/预留占总预算比例展示（与 aria-valuenow 一致，剩余显示浅底）
const budget = computed(() => snap.value.cockpit.budget);
const poolUsedRatio = (used: number): number => {
    if (budget.value.totalCalls <= 0) return 0;
    return Math.max(0, Math.min(100, (used / budget.value.totalCalls) * 100));
};
const mainlineUsedCalls = computed(() =>
    Math.max(0, budget.value.pools.mainline.allocated - budget.value.pools.mainline.available),
);
const reworkUsedCalls = computed(() =>
    Math.max(0, budget.value.pools.rework.allocated - budget.value.pools.rework.available),
);
const reserveUsedCalls = computed(() =>
    Math.max(0, budget.value.pools.dynamicReserve.allocated - budget.value.pools.dynamicReserve.available),
);
const mainlineUsedPct = computed(() => poolUsedRatio(mainlineUsedCalls.value));
const reworkUsedPct = computed(() => poolUsedRatio(reworkUsedCalls.value));
const reserveUsedPct = computed(() => poolUsedRatio(reserveUsedCalls.value));

// S2：首屏可见的 Merge Train 紧凑摘要
const mergeSummary = computed(() => {
    const branch = snap.value.integrationBranch;
    const staleCount = branch.mergeQueue.filter((t) => t.ticketState === "stale").length;
    return {
        merged: branch.mergedNodeIds.length,
        queued: branch.mergeQueue.length,
        staleCount,
    };
});

const pollLamp = computed(() => {
    const time = formatShortTime(props.lastSyncedAt);
    switch (props.connectionHealth) {
    case "live":
        return {dot: "swarm-dot-ok", text: props.syncing ? `同步中 · ${time}` : `5s 轮询正常 · ${time}`};
    case "paused_hidden":
        return {dot: "swarm-dot-muted", text: `后台已暂停轮询 · ${time}`};
    case "stale":
        return {dot: "swarm-dot-warn", text: props.syncing ? `重连中 · 最后成功 ${time}` : `数据陈旧 · 最后成功 ${time}`};
    case "error":
        return {dot: "swarm-dot-danger", text: props.syncing ? `重连中 · 最后成功 ${time}` : `轮询断开 · 最后成功 ${time}`};
    }
});

const activeModeInfo = computed(() => props.data.policy.modes[props.data.policy.activeMode] ?? null);

function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}

function tonePillClass(tone: "neutral" | "info" | "warning" | "success" | "danger"): string {
    return `swarm-pill swarm-pill-${tone}`;
}

function quotaBarPct(used: number | null): number {
    if (used === null || Number.isNaN(used)) return 0;
    return Math.max(0, Math.min(100, used));
}
</script>

<template>
    <header class="flex min-w-0 flex-col gap-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex min-w-0 flex-col gap-1.5">
                <div class="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <a :href="workHref(data.workId)" class="inline-flex items-center gap-1 hover:text-[var(--text-main)] hover:underline" @click="follow($event, workHref(data.workId))">
                        <span class="i-lucide-arrow-left size-3.5" aria-hidden="true" />
                        <span>{{ data.workId }}</span>
                    </a>
                    <span aria-hidden="true">/</span>
                    <span class="font-mono text-[var(--text-secondary)]">{{ snap.integrationBranch.name }}</span>
                    <span v-if="snap.integrationBranch.headSha" class="font-mono text-[var(--text-muted)]">@ {{ snap.integrationBranch.headSha.slice(0, 10) }}</span>
                    <span class="swarm-pill swarm-pill-neutral">rev {{ snap.topologyRevision }} · state #{{ snap.stateRevision }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2.5">
                    <h1 class="swarm-title m-0">{{ data.topology.title }}</h1>
                    <span :class="tonePillClass(lifecycle.tone)" data-testid="swarm-lifecycle-badge">{{ lifecycle.label }}</span>
                    <span
                        :class="data.source === 'live-ledger' ? 'swarm-pill swarm-pill-success' : 'swarm-pill swarm-pill-neutral'"
                        data-testid="swarm-source-badge"
                    >
                        <span :class="data.source === 'live-ledger' ? 'i-lucide-database' : 'i-lucide-file-json'" class="size-3" aria-hidden="true" />
                        {{ data.source === "live-ledger" ? "隔离账本" : "只读待命配置" }}
                    </span>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--panel-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] nbdev-num" role="status" data-testid="swarm-poll-status">
                    <span class="swarm-dot" :class="pollLamp.dot" aria-hidden="true" />
                    <span>{{ pollLamp.text }}</span>
                </div>
                <Tooltip text="立即同步最新快照">
                    <IconButton
                        icon-class="i-lucide-refresh-cw"
                        aria-label="立即同步最新快照"
                        :class="syncing ? 'animate-spin' : ''"
                        @click="emit('refresh')"
                    />
                </Tooltip>
                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="controlsDisabled"
                    :loading="busyIntent === 'pause' || busyIntent === 'resume'"
                    :title="disabledReason ?? undefined"
                    data-testid="swarm-global-pause-btn"
                    @click="emit('toggle-pause')"
                >
                    <span :class="isPaused ? 'i-lucide-play' : 'i-lucide-pause'" class="size-3.5" aria-hidden="true" />
                    {{ isPaused ? "恢复调度" : "暂停调度" }}
                </Button>
                <Button
                    size="sm"
                    variant="primary"
                    :disabled="controlsDisabled"
                    :title="disabledReason ?? undefined"
                    data-testid="swarm-open-inject-btn"
                    @click="emit('open-inject')"
                >
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    新增需求
                </Button>
            </div>
        </div>

        <!-- 固定高度状态占位行：断线或只读时交代原因，同时在首屏露出 Merge Train 摘要 -->
        <div
            class="flex min-h-7 flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 py-1 text-xs transition-[background-color,border-color,color] duration-[var(--motion-fast)] ease-[var(--ease-layout)]"
            :class="pollError ? 'border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] nbdev-danger' : disabledReason ? 'border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] nbdev-warn' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'"
            role="status"
        >
            <span v-if="pollError" class="min-w-0 flex-1 truncate">轮询异常（已保留最后画面并锁定控制）：{{ pollError }}</span>
            <span v-else-if="disabledReason" class="min-w-0 flex-1 truncate">{{ disabledReason }}</span>
            <span v-else class="min-w-0 flex-1 truncate">
                模型策略：<strong class="font-medium text-[var(--text-main)]">{{ data.policy.activeMode }}</strong>
                <template v-if="activeModeInfo"> · {{ activeModeInfo.description }}</template>
            </span>
            <div class="flex shrink-0 flex-wrap items-center gap-2 nbdev-num">
                <span
                    class="swarm-pill"
                    :class="mergeSummary.staleCount > 0 ? 'swarm-pill-warning' : 'swarm-pill-neutral'"
                    data-testid="swarm-cockpit-merge-summary"
                >
                    <span class="i-lucide-git-merge size-3" aria-hidden="true" />
                    Merge Train · 已合入 {{ mergeSummary.merged }} · 排队 {{ mergeSummary.queued }}
                    <template v-if="mergeSummary.staleCount > 0">（{{ mergeSummary.staleCount }} 失效）</template>
                </span>
                <span class="font-mono text-[var(--text-muted)]" :title="`Run ID：${snap.runId}`">core v{{ snap.integrationBranch.coreVersion }}</span>
            </div>
        </div>

        <!-- 四列核心驾驶舱指标带（S1：显式响应式发丝边线，四列竖线完整不冲突） -->
        <section class="nbdev-surface grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4" aria-label="核心态势指标" data-testid="swarm-cockpit-metrics">
            <!-- 1. 并行席位 -->
            <div class="flex min-w-0 flex-col gap-2 p-3.5">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-[var(--text-secondary)]">并行席位（Gate A）</span>
                    <span class="swarm-pill swarm-pill-neutral font-mono">{{ snap.cockpit.hostTelemetry.limitingGate }}</span>
                </div>
                <div class="flex items-baseline gap-1.5 nbdev-num">
                    <span class="text-xl font-semibold text-[var(--text-main)]">{{ snap.cockpit.agents.active }}</span>
                    <span class="text-xs text-[var(--text-muted)]">/ 有效上限 {{ snap.cockpit.agents.effectiveCap }} / 硬顶 {{ snap.cockpit.agents.hardCap }}</span>
                </div>
                <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] nbdev-num">
                    <span>可新派 {{ snap.cockpit.agents.availableForNewDispatch }}</span>
                    <span>外部观测 {{ snap.cockpit.agents.externalObserved }}</span>
                    <span>待命 {{ snap.cockpit.agents.standby }}</span>
                    <span v-if="snap.cockpit.agents.needsOwner > 0" class="nbdev-warn">待决 {{ snap.cockpit.agents.needsOwner }}</span>
                </div>
            </div>

            <!-- 2. 256 预算三池（S1：实色代表已耗/预留，浅底代表剩余） -->
            <div class="flex min-w-0 flex-col gap-2 border-t border-[var(--divider)] p-3.5 md:border-l md:border-t-0 lg:border-l">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-[var(--text-secondary)]">{{ budget.totalCalls }} 预算三池</span>
                    <span class="text-xs text-[var(--text-main)] nbdev-num">剩余 <strong>{{ budget.availableCalls }}</strong> / {{ budget.totalCalls }}</span>
                </div>
                <div
                    class="flex h-2 w-full overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]"
                    role="progressbar"
                    :aria-valuenow="budget.spentCalls + budget.reservedCalls"
                    aria-valuemin="0"
                    :aria-valuemax="budget.totalCalls"
                    aria-label="预算消耗进度"
                    data-testid="swarm-budget-bar"
                >
                    <span
                        v-if="mainlineUsedPct > 0"
                        class="swarm-pool-mainline h-full"
                        :style="{width: `${mainlineUsedPct}%`}"
                        :title="`主线池已占 ${mainlineUsedCalls} / ${budget.pools.mainline.allocated}`"
                    />
                    <span
                        v-if="reworkUsedPct > 0"
                        class="swarm-pool-rework h-full"
                        :style="{width: `${reworkUsedPct}%`}"
                        :title="`返工池已占 ${reworkUsedCalls} / ${budget.pools.rework.allocated}`"
                    />
                    <span
                        v-if="reserveUsedPct > 0"
                        class="swarm-pool-reserve h-full"
                        :style="{width: `${reserveUsedPct}%`}"
                        :title="`预留池已占 ${reserveUsedCalls} / ${budget.pools.dynamicReserve.allocated}`"
                    />
                </div>
                <div class="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)] nbdev-num">
                    <span>主线 {{ budget.pools.mainline.available }}/{{ budget.pools.mainline.allocated }}</span>
                    <span>返工 {{ budget.pools.rework.available }}/{{ budget.pools.rework.allocated }}</span>
                    <span>预留 {{ budget.pools.dynamicReserve.available }}/{{ budget.pools.dynamicReserve.allocated }}</span>
                </div>
                <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">
                    <span v-if="budget.historicalImport">历史借记 {{ budget.historicalImport.spentCalls }}</span>
                    <span>独立审计 {{ budget.auditBudget.available }}/{{ budget.auditBudget.allocated }}</span>
                    <span>已耗 {{ budget.spentCalls }}</span>
                </div>
            </div>

            <!-- 3. 宿主机实时遥测 + Gate B 租约 -->
            <div class="flex min-w-0 flex-col gap-2 border-t border-[var(--divider)] p-3.5 lg:border-l lg:border-t-0">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-[var(--text-secondary)]">宿主机 &amp; Gate B 租约</span>
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">{{ snap.cockpit.hostTelemetry.cpuCores }} 核</span>
                </div>
                <div class="grid grid-cols-2 gap-x-3 gap-y-1 text-xs nbdev-num">
                    <span class="text-[var(--text-secondary)]">可用内存 <strong class="text-[var(--text-main)]">{{ snap.cockpit.hostTelemetry.availableMemoryGiB }}</strong>/{{ snap.cockpit.hostTelemetry.totalMemoryGiB }}G</span>
                    <span class="text-[var(--text-secondary)]">负载 <strong class="text-[var(--text-main)]">{{ snap.cockpit.hostTelemetry.load1m.toFixed(1) }}</strong> / {{ snap.cockpit.hostTelemetry.load5m.toFixed(1) }}</span>
                    <span class="text-[var(--text-secondary)]">Swap <strong class="text-[var(--text-main)]">{{ snap.cockpit.hostTelemetry.swapUsedGiB }}</strong>/{{ snap.cockpit.hostTelemetry.swapTotalGiB }}G</span>
                    <span class="text-[var(--text-secondary)]">增速 <strong class="text-[var(--text-main)]" data-testid="swarm-swap-rate">{{ snap.cockpit.hostTelemetry.swapGrowthMiBPerMin }}</strong>M/m</span>
                </div>
                <div class="flex flex-wrap gap-2 text-xs nbdev-num">
                    <span class="swarm-pill swarm-pill-neutral">build {{ snap.cockpit.permits.buildTypecheck.inUse }}/{{ snap.cockpit.permits.buildTypecheck.limit }}</span>
                    <span class="swarm-pill swarm-pill-neutral">browser {{ snap.cockpit.permits.browserPreview.inUse }}/{{ snap.cockpit.permits.browserPreview.limit }}</span>
                </div>
            </div>

            <!-- 4. 渠道 5h/7d 额度水位 -->
            <div class="flex min-w-0 flex-col gap-1.5 border-t border-[var(--divider)] p-3.5 md:border-l lg:border-l lg:border-t-0">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-[var(--text-secondary)]">渠道额度水位（5h / 7d）</span>
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">{{ snap.cockpit.quotas.length }} 桶</span>
                </div>
                <div v-if="snap.cockpit.quotas.length === 0" class="text-xs text-[var(--text-secondary)]">暂无实时配额采样</div>
                <ul v-else class="m-0 flex list-none flex-col gap-1 p-0">
                    <li v-for="q in snap.cockpit.quotas" :key="q.bucket" class="flex items-center gap-2 text-xs nbdev-num">
                        <span class="min-w-0 flex-1 truncate text-[var(--text-secondary)]" :title="q.activeModeNote ?? `${q.bucket}（${q.status}）`">{{ q.bucket.replace(/^antigravity:/u, "agy:") }}</span>
                        <span class="h-1.5 w-12 shrink-0 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" aria-hidden="true">
                            <span
                                class="block h-full"
                                :class="q.status === 'exhausted' || q.status === 'sleep_protect' ? 'bg-[var(--status-danger)]' : q.status === 'sprint_window' ? 'bg-[var(--status-warning)]' : q.status === 'drain_priority' ? 'bg-[var(--accent-main)]' : 'bg-[var(--status-success)]'"
                                :style="{width: `${quotaBarPct(q.fiveHourUsedPct)}%`}"
                            />
                        </span>
                        <span class="w-16 shrink-0 text-right font-mono text-[var(--text-2xs)] text-[var(--text-main)]">
                            {{ q.fiveHourUsedPct !== null ? `${q.fiveHourUsedPct}%` : "—" }}/{{ q.sevenDayUsedPct !== null ? `${q.sevenDayUsedPct}%` : "—" }}
                        </span>
                    </li>
                </ul>
            </div>
        </section>
    </header>
</template>

<style scoped>
.swarm-title {
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-main);
}
.swarm-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: var(--radius-tag);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.125rem 0.45rem;
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.4;
    white-space: nowrap;
}
.swarm-pill-neutral {
    background: var(--bg-subtle);
    color: var(--text-secondary);
}
.swarm-pill-info {
    border-color: var(--status-info-border, var(--divider));
    background: var(--status-info-bg, var(--bg-subtle));
    color: color-mix(in srgb, var(--status-info) 82%, var(--text-main));
}
.swarm-pill-success {
    border-color: var(--status-success-border, var(--divider));
    background: var(--status-success-bg, var(--bg-subtle));
    color: color-mix(in srgb, var(--status-success) 82%, var(--text-main));
}
.swarm-pill-warning {
    border-color: var(--status-warning-border, var(--divider));
    background: var(--status-warning-bg, var(--bg-subtle));
    color: color-mix(in srgb, var(--status-warning) 82%, var(--text-main));
}
.swarm-pill-danger {
    border-color: var(--status-danger-border, var(--divider));
    background: var(--status-danger-bg, var(--bg-subtle));
    color: color-mix(in srgb, var(--status-danger) 82%, var(--text-main));
}
.swarm-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex-shrink: 0;
    border-radius: 9999px;
}
.swarm-dot-ok { background: var(--status-success); }
.swarm-dot-info { background: var(--status-info); }
.swarm-dot-warn { background: var(--status-warning); }
.swarm-dot-danger { background: var(--status-danger); }
.swarm-dot-muted { background: var(--text-muted); }
.swarm-pool-mainline { background: var(--accent-main); }
.swarm-pool-rework { background: var(--status-warning); }
.swarm-pool-reserve { background: var(--status-info); }
</style>
