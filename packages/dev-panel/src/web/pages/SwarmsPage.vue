<script setup lang="ts">
import {Button, Input, ViewSwitch, type ViewSwitchOption} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {RouterLink, useRouter} from "vue-router";
import {relativeTime} from "../host/format.js";
import {describeSwarmPosture, formatSwarmPhase} from "../host/nav.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {swarmHref, workHref} from "../host/routes.js";
import type {SwarmSummary, SwarmsListData} from "../host/types.js";
import LoadState from "../parts/LoadState.vue";

/**
 * 蜂群中枢全景页（/swarms）：消费轻量只读 GET /api/swarms，支持状态/关键字筛选与一键进入总控台。契约见同名 .md。
 */
type HubFilter = "all" | "running" | "pending" | "standby";

const router = useRouter();
const swarmsRes = useResource<SwarmsListData>(() => "/api/swarms", ["records", "activity"]);
const filter = ref<HubFilter>("all");
const keyword = ref("");

const allSwarms = computed<SwarmSummary[]>(() => swarmsRes.data.value?.swarms ?? []);

const isRunningSwarm = (sw: SwarmSummary) =>
    sw.lifecyclePhase === "running" || sw.lifecyclePhase === "draining";
const isPendingSwarm = (sw: SwarmSummary) =>
    sw.needsOwnerCount > 0 || sw.awaitingFinalMerge;
const isStandbySwarm = (sw: SwarmSummary) =>
    sw.lifecyclePhase === "standby" || sw.lifecyclePhase === "paused";

const runningCount = computed(() => allSwarms.value.filter(isRunningSwarm).length);
const pendingSwarmCount = computed(() => allSwarms.value.filter(isPendingSwarm).length);
const totalNeedsOwner = computed(() =>
    allSwarms.value.reduce((sum, sw) => sum + sw.needsOwnerCount, 0),
);
const standbyCount = computed(() => allSwarms.value.filter(isStandbySwarm).length);

const filterOptions = computed<ViewSwitchOption[]>(() => [
    {value: "all", label: "全部", iconClass: "i-lucide-layout-grid", count: allSwarms.value.length},
    {value: "pending", label: "待拍板", iconClass: "i-lucide-circle-alert", count: pendingSwarmCount.value},
    {value: "running", label: "运行中", iconClass: "i-lucide-play", count: runningCount.value},
    {value: "standby", label: "待命", iconClass: "i-lucide-clock", count: standbyCount.value},
]);

const filteredSwarms = computed(() => {
    const q = keyword.value.trim().toLowerCase();
    return allSwarms.value.filter((sw) => {
        if (filter.value === "running" && !isRunningSwarm(sw)) return false;
        if (filter.value === "pending" && !isPendingSwarm(sw)) return false;
        if (filter.value === "standby" && !isStandbySwarm(sw)) return false;
        if (!q) return true;
        return (
            sw.workId.toLowerCase().includes(q)
            || sw.workNumber.toLowerCase().includes(q)
            || sw.title.toLowerCase().includes(q)
        );
    });
});

function clearFilters(): void {
    filter.value = "all";
    keyword.value = "";
}

function phaseChipClass(sw: SwarmSummary): string {
    const tone = formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).tone;
    if (tone === "running") return "nbdev-chip-running";
    if (tone === "warning") return "nbdev-chip-warning";
    if (tone === "info") return "nbdev-chip-info";
    return "nbdev-chip-neutral";
}

function budgetUsed(sw: SwarmSummary): number {
    return Math.max(0, sw.budgetTotal - sw.budgetAvailable);
}

function budgetPercent(sw: SwarmSummary): number {
    if (sw.budgetTotal <= 0) return 0;
    return Math.min(100, Math.round((sw.budgetAvailable / sw.budgetTotal) * 100));
}

function deliveryPercent(sw: SwarmSummary): number {
    if (sw.totalNodes <= 0) return 0;
    const progressed = Math.max(sw.mergedNodes, sw.deliveredNodes);
    return Math.min(100, Math.round((progressed / sw.totalNodes) * 100));
}
</script>

<template>
    <div class="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-5 md:px-7 md:py-6">
        <header class="flex flex-wrap items-end justify-between gap-3.5">
            <div class="min-w-0">
                <h1 class="m-0 font-[family-name:var(--font-display)] text-[24px] font-semibold leading-[1.25] tracking-[-0.01em] text-[var(--text-main)]">
                    蜂群中枢
                </h1>
                <p class="mt-1 text-[13px] tabular-nums text-[var(--text-secondary)]">
                    <template v-if="allSwarms.length > 0">
                        共 {{ allSwarms.length }} 个已登记蜂群 · {{ runningCount }} 个运行中 · {{ totalNeedsOwner }} 项待你拍板
                    </template>
                    <template v-else>
                        巡检全部并行蜂群的运行阶段、节点交稿与待拍板事项
                    </template>
                </p>
            </div>

            <div v-if="allSwarms.length > 0" class="flex flex-wrap items-center gap-2.5">
                <ViewSwitch
                    :model-value="filter"
                    size="sm"
                    aria-label="筛选蜂群状态"
                    :options="filterOptions"
                    @update:model-value="(val) => (filter = val as HubFilter)"
                />
                <div class="w-48 sm:w-56">
                    <Input
                        v-model="keyword"
                        size="sm"
                        clearable
                        icon-class="i-lucide-search"
                        placeholder="筛选编号或标题…"
                        aria-label="按编号或标题筛选蜂群"
                    />
                </div>
            </div>
        </header>

        <LoadState
            v-bind="loadStateOf(swarmsRes)"
            label="正在读取蜂群编排摘要"
            @navigate="(href) => void router.push(href)"
            @retry="swarmsRes.reload()"
        />

        <template v-if="swarmsRes.data.value">
            <!-- 仓库内 0 个蜂群 -->
            <section
                v-if="allSwarms.length === 0"
                class="nbdev-paper-card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center"
            >
                <p class="m-0 text-[14px] font-medium text-[var(--text-main)]">当前仓库还没有登记蜂群编排</p>
                <Button :as="RouterLink" to="/" variant="secondary" size="sm" icon-class="i-lucide-inbox">
                    返回首页与工作树
                </Button>
            </section>

            <!-- 筛选结果为空 -->
            <section
                v-else-if="filteredSwarms.length === 0"
                class="nbdev-paper-card flex flex-col items-center justify-center gap-3 px-6 py-10 text-center"
            >
                <p class="m-0 text-[13.5px] text-[var(--text-secondary)]">没有符合当前筛选条件的蜂群</p>
                <Button variant="secondary" size="sm" @click="clearFilters">清除筛选</Button>
            </section>

            <!-- 蜂群卡片列表 -->
            <div v-else class="flex flex-col gap-4">
                <article
                    v-for="(sw, idx) in filteredSwarms"
                    :key="sw.workId"
                    class="nbdev-paper-card p-4 md:px-5 md:py-4.5"
                    :data-swarm-card="sw.workId"
                >
                    <div class="nbdev-hub-card-grid">
                        <div class="flex min-w-0 flex-col gap-3">
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="font-mono text-[12.5px] font-semibold tabular-nums text-[var(--accent-main)]">
                                    {{ sw.workNumber }}
                                </span>
                                <span class="nbdev-status-chip" :class="phaseChipClass(sw)">
                                    <span class="nbdev-status-dot" aria-hidden="true" />
                                    {{ formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).label }}
                                </span>
                                <span v-if="sw.needsOwnerCount > 0" class="nbdev-status-chip nbdev-chip-warning">
                                    <span class="nbdev-status-dot" aria-hidden="true" />
                                    {{ sw.needsOwnerCount }} 项待拍板
                                </span>
                                <span v-if="sw.auditCrCount > 0" class="nbdev-status-chip nbdev-chip-info">
                                    {{ sw.auditCrCount }} 原语待查重
                                </span>
                                <span class="text-[11.5px] text-[var(--text-muted)]">
                                    {{ sw.source === "live-ledger" ? "实时账本" : "待命配置" }}
                                </span>
                            </div>

                            <div class="min-w-0">
                                <h2 class="m-0 font-[family-name:var(--font-display)] text-[18px] font-semibold leading-[1.35] text-[var(--text-main)]">
                                    {{ sw.title }}
                                </h2>
                                <p class="mt-1 text-[13px] text-[var(--text-secondary)]">
                                    {{ describeSwarmPosture(sw) }}
                                </p>
                            </div>

                            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] tabular-nums text-[var(--text-muted)]">
                                <span>活跃 {{ sw.activeAgents }} 席 · 策略上限 {{ sw.hardCap }}</span>
                                <span>总装 {{ sw.mergedNodes }}/{{ sw.trainTotal }}</span>
                                <span v-if="sw.updatedAt">更新于 {{ relativeTime(sw.updatedAt) }}</span>
                            </div>

                            <div class="flex flex-wrap items-center gap-2 pt-0.5">
                                <Button
                                    :as="RouterLink"
                                    :to="swarmHref(sw.workId)"
                                    :variant="idx === 0 ? 'primary' : 'secondary'"
                                    size="sm"
                                    icon-class="i-lucide-network"
                                >
                                    进入蜂群总控台
                                </Button>
                                <Button
                                    :as="RouterLink"
                                    :to="workHref(sw.workId)"
                                    variant="secondary"
                                    size="sm"
                                    icon-class="i-lucide-folder-git-2"
                                >
                                    打开 Work
                                </Button>
                            </div>
                        </div>

                        <!-- 右侧纸面态势读数面板 -->
                        <div class="nbdev-paper-card nbdev-paper-card--tinted flex flex-col gap-3.5 p-3.5">
                            <div>
                                <div class="mb-1.5 flex items-center justify-between text-[12px] tabular-nums">
                                    <span class="text-[var(--text-secondary)]">节点交稿与总装</span>
                                    <span class="font-medium text-[var(--text-main)]">
                                        已交稿 {{ sw.deliveredNodes }}/{{ sw.totalNodes }} 节点 · 总装 {{ sw.mergedNodes }}/{{ sw.trainTotal }}
                                    </span>
                                </div>
                                <div class="nbdev-budget-track">
                                    <div
                                        class="nbdev-budget-fill"
                                        :style="{
                                            width: `${deliveryPercent(sw)}%`,
                                            background: isRunningSwarm(sw) ? 'var(--status-success)' : 'var(--accent-main)',
                                        }"
                                    />
                                </div>
                            </div>

                            <div>
                                <div class="mb-1.5 flex items-center justify-between text-[12px] tabular-nums">
                                    <span class="text-[var(--text-secondary)]">调用预算余量</span>
                                    <span class="font-medium text-[var(--text-main)]">
                                        剩余 {{ sw.budgetAvailable }} / {{ sw.budgetTotal }}（已用 {{ budgetUsed(sw) }}）
                                    </span>
                                </div>
                                <div class="nbdev-budget-track">
                                    <div
                                        class="nbdev-budget-fill"
                                        :style="{width: `${budgetPercent(sw)}%`}"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </article>
            </div>
        </template>
    </div>
</template>
