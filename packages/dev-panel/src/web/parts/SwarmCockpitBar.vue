<script setup lang="ts">
import {
    Button,
    IconButton,
    ViewSwitch,
    type ViewSwitchOption,
    type ViewSwitchValue,
} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {
    formatQuotaShortLabel,
    formatShortTime,
    type SwarmApiStateData,
    type SwarmMainViewMode,
} from "../host/swarm.js";

/**
 * 蜂群总控台单行控制簇（挂载于唯一 44px 岛头内）与「运行脉搏与配额水位」锚定毛玻璃浮层。
 * 契约见并列同名 SwarmCockpitBar.md（纯零件，耦合度 0）。
 */
const props = withDefaults(defineProps<{
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    visualNodesCount: number;
    readyCrCount: number;
    auditCrCount: number;
    standbyCount: number;
    allStandbyExpanded: boolean;
    waitingGateCount: number;
    gateSpotlight: boolean;
    openPopover: "pulse" | "cr" | null;
    appearance: "light" | "dark";
    hasShellHeader?: boolean;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    manualRefreshing: boolean;
    lastSyncedAt: string | null;
    part: "bar" | "popover";
}>(), {
    hasShellHeader: true,
});

const emit = defineEmits<{
    "update:activeView": [value: SwarmMainViewMode];
    "toggle-all-standby": [];
    "toggle-gate-spotlight": [];
    "toggle-popover": [name: "pulse" | "cr"];
    "toggle-appearance": [];
    refresh: [];
}>();

const snap = computed(() => props.data.snapshot);
const budget = computed(() => snap.value.cockpit.budget);
const agents = computed(() => snap.value.cockpit.agents);
const telemetry = computed(() => snap.value.cockpit.hostTelemetry);
const freshQuotas = computed(() => snap.value.cockpit.quotas.filter((quota) => !quota.stale));
const permits = computed(() => snap.value.cockpit.permits);
const isPaused = computed(() => snap.value.lifecyclePhase === "paused");

const pulseDotClass = computed(() => {
    if (props.connectionHealth === "error") return "dot-paused";
    if (props.connectionHealth === "stale") return "dot-review";
    if (isPaused.value) return "dot-paused";
    if (snap.value.lifecyclePhase === "standby" && agents.value.active === 0) return "dot-standby";
    return "dot-merged";
});

const crBadge = computed(() => {
    if (props.readyCrCount > 0) {
        return {dot: "dot-review", pill: "pill-review", text: `${props.readyCrCount} 项待拍板`, shortText: `${props.readyCrCount} 项`};
    }
    if (props.auditCrCount > 0) {
        return {dot: "dot-standby", pill: "pill-standby", text: `${props.auditCrCount} 项待核对`, shortText: `${props.auditCrCount} 项`};
    }
    return {dot: "dot-merged", pill: "pill-merged", text: "已清", shortText: "已清"};
});

const hasAnyCr = computed(() =>
    props.readyCrCount > 0 || props.auditCrCount > 0 || snap.value.changeRequests.length > 0,
);

const syncTitle = computed(() => {
    const t = formatShortTime(props.lastSyncedAt ?? snap.value.updatedAt);
    const src = props.data.source === "live-ledger" ? "实时账本" : "待命配置";
    if (props.connectionHealth === "error") return `断线（${src} · ${t}），点击立即重取`;
    return `${src} · 上次同步 ${t}，点击立即刷新`;
});

const viewSwitchOptions = computed<ViewSwitchOption[]>(() => [
    {value: "graph", label: "活态图谱", iconClass: "i-lucide-git-fork", testId: "swarm-view-graph"},
    {value: "gallery", label: "视觉展板", iconClass: "i-lucide-layout-grid", count: props.visualNodesCount, testId: "swarm-view-gallery"},
    {value: "org", label: "四级架构", iconClass: "i-lucide-network", testId: "swarm-view-org"},
    {value: "list", label: "清单", iconClass: "i-lucide-list", testId: "swarm-view-list"},
]);

function onSelectView(val: ViewSwitchValue): void {
    if (val === "graph" || val === "gallery" || val === "org" || val === "list") {
        emit("update:activeView", val);
    }
}

function formatLimitingGateLabel(gate: string): string {
    switch (gate) {
    case "none":
    case "hard_cap":
        return "双闸畅通";
    case "ram":
    case "gate_a":
        return "内存水位限速";
    case "load":
        return "系统负载限速";
    case "swap":
        return "交换分区保护";
    case "token":
    case "quota":
        return "模型配额保护";
    default:
        return "双闸平稳";
    }
}

function formatRoutingModeLabel(mode: string): string {
    if (mode === "normal") return "常态均衡路由";
    if (mode.includes("drain")) return "周期余量优先消耗";
    return mode;
}

const pulseStatusBanner = computed(() => {
    if (props.connectionHealth === "error" || props.connectionHealth === "stale") {
        return {dot: "dot-paused", toneCls: "text-[var(--status-danger)]", label: "读取失败，显示的是上次的内容"};
    }
    if (isPaused.value) {
        return {dot: "dot-paused", toneCls: "text-[var(--status-warning)]", label: "调度已暂停"};
    }
    if (props.data.source !== "live-ledger") {
        return {dot: "dot-standby", toneCls: "text-[var(--text-secondary)]", label: "没有调度在跑"};
    }
    const gateNote = formatLimitingGateLabel(telemetry.value.limitingGate);
    if (snap.value.lifecyclePhase === "standby" && agents.value.active === 0) {
        return {dot: "dot-standby", toneCls: "text-[var(--text-secondary)]", label: `待命就绪 · ${gateNote}`};
    }
    return {dot: "dot-merged", toneCls: "text-[var(--status-success)]", label: `自动扩缩正常 · ${gateNote}`};
});

const activeModeInfo = computed(() => props.data.policy.modes[props.data.policy.activeMode] ?? null);

function quotaBarPct(used: number | null): number {
    if (used === null || Number.isNaN(used)) return 0;
    return Math.max(0, Math.min(100, used));
}

function quotaStatusNote(status: string, note: string | null | undefined, shortLabel: string): string {
    if (note) {
        const trimmed = note.trim();
        if (trimmed.toLowerCase().startsWith(shortLabel.toLowerCase())) {
            const rest = trimmed.slice(shortLabel.length).replace(/^[\s·:-]+/u, "").trim();
            if (rest) return rest;
        }
        return trimmed;
    }
    switch (status) {
    case "drain_priority": return "优先消耗期";
    case "sleep_protect": return "低余量休眠保护";
    case "sprint_window": return "重置前冲刺窗";
    case "exhausted": return "额度已耗尽";
    case "healthy": return "余量平稳";
    default: return "待采样";
    }
}
</script>

<template>
    <!-- 单行控制簇（挂载进唯一 44px 岛头或窄屏水平滑动条） -->
    <div v-if="part === 'bar'" class="cockpit-inline-controls" data-testid="swarm-topbar">
        <ViewSwitch
            :model-value="activeView"
            size="sm"
            aria-label="总控台主视图切换"
            class="cockpit-view-switch shrink-0"
            :options="viewSwitchOptions"
            @update:model-value="onSelectView"
        />

        <!-- 活态图谱专属：一键展开/收起全部未开工待命计划 -->
        <button
            v-if="activeView === 'graph' && standbyCount > 0"
            type="button"
            class="header-chip header-chip--accent tabular"
            :aria-pressed="allStandbyExpanded"
            :title="allStandbyExpanded ? `收起全部 ${standbyCount} 项待命计划节点` : `展开全部 ${standbyCount} 项未开工待命计划拓扑`"
            data-testid="swarm-toggle-all-standby"
            @click="emit('toggle-all-standby')"
        >
            <span class="i-lucide-layers size-3.5 shrink-0" aria-hidden="true" />
            <span>{{ allStandbyExpanded ? `收起 ${standbyCount}` : `+${standbyCount}` }}<span class="cq-hide-1040"> 待命</span></span>
        </button>

        <!-- 等你拍板快捷聚光定位胶囊 -->
        <button
            v-if="waitingGateCount > 0"
            type="button"
            class="header-chip header-chip--amber tabular"
            :aria-pressed="gateSpotlight"
            :title="`在画布上高亮并巡检 ${waitingGateCount} 个待拍板事项`"
            data-testid="swarm-gate-spotlight-chip"
            @click="emit('toggle-gate-spotlight')"
        >
            <span class="i-lucide-stamp size-3.5 shrink-0" aria-hidden="true" />
            <span><span class="cq-hide-1040">等你</span>拍板 ({{ waitingGateCount }})</span>
        </button>

        <span class="header-vsep cq-hide-1040" aria-hidden="true" />

        <!-- 运行状态与剩余调用次数触发胶囊（R3：1280/1024 下显示清晰短标签「额度 242/256」而非裸数字） -->
        <Button
            variant="ghost"
            size="sm"
            class="h-7 shrink-0 gap-1.5 rounded-[var(--radius-pill)] border-[var(--nbdev-island-border)] bg-[var(--bg-panel)] px-2.5 text-[length:12px] text-[color:var(--text-main)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] aria-expanded:border-[var(--border-strong)] tabular-nums"
            :aria-expanded="openPopover === 'pulse'"
            aria-controls="swarm-popover-pulse"
            title="查看运行状态、剩余调用次数与模型配额水位"
            data-testid="swarm-pulse-trigger"
            @click.stop="emit('toggle-popover', 'pulse')"
        >
            <span class="status-dot" :class="pulseDotClass" aria-hidden="true" />
            <span class="cq-hide-1320">剩余调用次数</span>
            <span class="cq-show-1320">额度</span>
            <span>{{ budget.availableCalls }}/{{ budget.totalCalls }}</span>
            <span class="i-lucide-chevron-down size-3 text-[var(--text-muted)]" aria-hidden="true" />
        </Button>

        <!-- 组件与范围变更申请入口（R3：1280/1024 下显示清晰短标签「变更 4 项」） -->
        <Button
            v-if="hasAnyCr"
            variant="ghost"
            size="sm"
            class="h-7 shrink-0 gap-1.5 rounded-[var(--radius-control)] border-[var(--nbdev-island-border)] bg-[var(--bg-panel)] px-2 text-[length:12px] text-[color:var(--text-main)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] aria-expanded:border-[var(--border-strong)] tabular-nums"
            :aria-expanded="openPopover === 'cr'"
            aria-controls="swarm-popover-cr"
            title="查看组件与范围变更申请"
            data-testid="swarm-cr-trigger"
            @click.stop="emit('toggle-popover', 'cr')"
        >
            <span class="status-dot" :class="crBadge.dot" aria-hidden="true" />
            <span class="cq-hide-1320">变更申请</span>
            <span class="cq-show-1320">变更</span>
            <span class="state-pill cq-hide-1320" :class="crBadge.pill">{{ crBadge.text }}</span>
            <span class="state-pill cq-show-inline-1320" :class="crBadge.pill">{{ crBadge.shortText }}</span>
        </Button>

        <IconButton
            size="sm"
            icon-class="i-lucide-refresh-cw"
            :class="manualRefreshing ? '[&_span]:animate-spin motion-reduce:[&_span]:animate-none' : ''"
            aria-label="立即同步蜂群状态"
            :title="syncTitle"
            data-testid="swarm-poll-status"
            @click="emit('refresh')"
        />

        <!-- 脱离 App.vue 外壳独立挂载时的明暗切换兜底 -->
        <IconButton
            v-if="!hasShellHeader"
            size="sm"
            :icon-class="appearance === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
            aria-label="切换宣纸昼色与纸墨夜色"
            data-testid="swarm-theme-toggle"
            @click="emit('toggle-appearance')"
        />
    </div>

    <!-- 舞台内右锚定轻浮层：运行状态与额度 -->
    <section
        v-else
        id="swarm-popover-pulse"
        class="top-anchored-popover glass-popover w-[min(476px,calc(100%-24px))] p-4"
        :data-open="openPopover === 'pulse'"
        :inert="openPopover !== 'pulse' || undefined"
        aria-label="运行状态与额度详情"
        data-testid="swarm-popover-pulse"
        @click.stop
    >
        <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-3">
            <h2 class="font-serif-title m-0 text-[15.5px] font-semibold text-[var(--text-main)]">运行状态与额度</h2>
            <span class="inline-flex items-center gap-1.5 text-[12px]" :class="pulseStatusBanner.toneCls">
                <span class="status-dot" :class="pulseStatusBanner.dot" aria-hidden="true" />
                <span>{{ pulseStatusBanner.label }}</span>
            </span>
        </div>

        <div class="border-b border-[var(--divider)] py-3">
            <div class="mb-2 flex items-center justify-between text-[12px]">
                <span class="font-medium text-[var(--text-secondary)]">双闸滞回与宿主机</span>
                <span class="tabular text-[var(--text-muted)]">
                    并发席位 {{ agents.active }} / {{ agents.effectiveCap }}（硬上限 {{ agents.hardCap }}）
                </span>
            </div>
            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                        构建与浏览器隔离 · {{ formatRoutingModeLabel(data.policy.activeMode) }}
                    </div>
                </div>
            </div>
        </div>

        <div class="border-b border-[var(--divider)] py-3">
            <div class="mb-2 flex items-center justify-between text-[12px]">
                <span class="font-medium text-[var(--text-secondary)]">剩余调用次数（共 {{ budget.totalCalls }} 次）</span>
                <span class="tabular font-medium text-[var(--text-main)]">
                    {{ budget.availableCalls }} / {{ budget.totalCalls }}
                    <span v-if="budget.historicalImport" class="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                        （含历史借记 {{ budget.historicalImport.spentCalls }}）
                    </span>
                </span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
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

        <div class="pt-3">
            <div class="mb-2 flex items-center justify-between text-[12px]">
                <span class="font-medium text-[var(--text-secondary)]">模型通道配额水位</span>
                <span class="text-[11px] text-[var(--text-muted)]">5h 已用 / 7d 已用</span>
            </div>
            <div v-if="freshQuotas.length === 0" class="py-2 text-[12px] text-[var(--text-secondary)]">
                暂无实时模型配额采样
            </div>
            <div v-else class="space-y-2">
                <div v-for="(q, idx) in freshQuotas" :key="q.bucket">
                    <div class="mb-1 flex items-center justify-between gap-2 text-[12px]">
                        <span class="min-w-0 truncate font-medium text-[var(--text-main)]" :title="q.activeModeNote ?? q.bucket">
                            {{ formatQuotaShortLabel(q.bucket, q.provider) }}
                            <span class="ml-1 text-[11px] font-normal text-[var(--text-muted)]">
                                {{ quotaStatusNote(q.status, q.activeModeNote, formatQuotaShortLabel(q.bucket, q.provider)) }}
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
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

.cockpit-inline-controls {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.header-vsep {
    width: 1px;
    height: 14px;
    background-color: var(--divider);
    flex-shrink: 0;
}

.header-chip {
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
.header-chip--accent {
    background-color: color-mix(in srgb, var(--accent-main) 10%, transparent);
    color: var(--accent-text, var(--accent-main));
}
.header-chip--accent:hover {
    background-color: var(--accent-bg);
}
.header-chip--accent[aria-pressed="true"] {
    background-color: var(--accent-bg);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 32%, transparent);
}
.header-chip--amber {
    background-color: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}
.header-chip--amber:hover {
    background-color: color-mix(in srgb, var(--status-warning) 18%, transparent);
}
.header-chip--amber[aria-pressed="true"] {
    background-color: color-mix(in srgb, var(--status-warning) 20%, var(--bg-input));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--status-warning) 44%, transparent);
}

.cq-show-1320,
.cq-show-inline-1320 {
    display: none !important;
}
@container nbdev-main (max-width: 1320px) {
    .cockpit-inline-controls {
        gap: 4px;
    }
    .cq-hide-1320 {
        display: none !important;
    }
    .cq-show-1320 {
        display: inline !important;
    }
    .cq-show-inline-1320 {
        display: inline-flex !important;
    }
}
@container nbdev-main (max-width: 1120px) {
    .cockpit-view-switch :deep([role="radio"] > span:first-child) {
        display: none;
    }
}
@container nbdev-main (max-width: 1040px) {
    .cq-hide-1040 {
        display: none !important;
    }
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    display: inline-block;
}
.dot-review { background-color: var(--status-warning); box-shadow: 0 0 0 2.5px var(--status-warning-bg); }
.dot-merged { background-color: var(--status-success); }
.dot-paused { background-color: var(--status-danger); }
.dot-standby { background-color: var(--text-muted); opacity: 0.65; }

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
.pill-review { background-color: var(--status-warning-bg); color: var(--status-warning); }
.pill-merged { background-color: var(--status-success-bg); color: var(--status-success); }
.pill-standby { background-color: color-mix(in srgb, var(--text-main) 7%, transparent); color: var(--text-muted); }

.glass-popover {
    background-color: var(--overlay-surface, color-mix(in srgb, var(--bg-panel) 86%, transparent));
    backdrop-filter: var(--overlay-blur, blur(8px));
    -webkit-backdrop-filter: var(--overlay-blur, blur(8px));
    border-radius: var(--radius-dialog);
    box-shadow: var(--glass-rim, none), var(--elevation-popover);
}

.top-anchored-popover {
    position: absolute;
    top: 8px;
    right: 14px;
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
