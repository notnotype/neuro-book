<script setup lang="ts">
import {
    Button,
    IconButton,
    ViewSwitch,
    type ViewSwitchOption,
    type ViewSwitchValue,
} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {isPlainClick} from "../host/routes.js";
import {buildNodeEvidenceItems, SWARM_BTN_PAPER_SM, type SwarmApiStateData} from "../host/swarm.js";
import type {SwarmGraphLayout, SwarmGraphNode} from "../host/swarm-graph.js";
import type {AgentTailData, DiffStatData} from "../host/types.js";
import type {EndedTargetNotice} from "../host/use-swarm-live.js";
import SwarmVisualCompare from "./SwarmVisualCompare.vue";

/**
 * S01 无遮罩右侧 L2 实况监视窗（460px 标准 ⇄ 760px 扩宽，受控零件 state:local，耦合度 0）。
 * 行为与状态转移合同见并列同名 SwarmLiveInspector.md。
 */
const props = withDefaults(defineProps<{
    layout: SwarmGraphLayout;
    selectedId: string | null;
    endedNotice?: EndedTargetNotice | null;
    wide?: boolean;
    swarmData?: SwarmApiStateData | null;
    tailData?: AgentTailData | null;
    tailLoading?: boolean;
    tailError?: string | null;
    diffData?: DiffStatData | null;
    diffFetchedAt?: string | null;
    diffLoading?: boolean;
    diffError?: string | null;
    copiedText?: string | null;
}>(), {
    endedNotice: null,
    wide: false,
    swarmData: null,
    tailData: null,
    tailLoading: false,
    tailError: null,
    diffData: null,
    diffFetchedAt: null,
    diffLoading: false,
    diffError: null,
    copiedText: null,
});

const emit = defineEmits<{
    close: [];
    select: [targetId: string];
    "step-patrol": [delta: -1 | 1];
    "update:wide": [value: boolean];
    "refresh-tail": [];
    "refresh-diff": [];
    "copy-text": [text: string];
    navigate: [href: string];
    "open-all-crs": [];
}>();

type L2Tab = "tail" | "diff" | "visual";

const activeTab = ref<L2Tab>("tail");
const visualCompareRef = ref<InstanceType<typeof SwarmVisualCompare> | null>(null);

const isOpen = computed(() => Boolean((props.selectedId && (selectedSquad.value || selectedNode.value)) || props.endedNotice));

const selectedSquad = computed(() => {
    const id = props.selectedId;
    if (!id || !id.startsWith("squad:")) return null;
    const sqId = id.slice(6);
    return props.layout.placedSquads.find((s) => s.id === sqId) ?? null;
});

const selectedNode = computed<SwarmGraphNode | null>(() => {
    const id = props.selectedId;
    if (!id || id.startsWith("squad:")) return null;
    return props.layout.placedNodes.get(id)?.node ?? null;
});

const patrolPosition = computed(() => {
    const id = props.selectedId;
    if (!id || id.startsWith("squad:")) return null;
    const order = props.layout.patrolOrderIds;
    const idx = order.indexOf(id);
    if (idx < 0) return `1/${Math.max(1, order.length)}`;
    return `${idx + 1}/${order.length}`;
});

const matchedSwarmNode = computed(() => {
    const sw = props.swarmData;
    const n = selectedNode.value;
    if (!sw || !n) return null;
    const targetNodeId = n.swarmNodeId ?? n.id;
    return sw.snapshot.nodes.find((sn) => sn.nodeId === targetNodeId) ?? null;
});

const visualEvidenceSummary = computed(() => {
    const sw = props.swarmData;
    const sn = matchedSwarmNode.value;
    if (!sw || !sn) return {hasVisual: false, realCount: 0, totalCount: 0};
    const ev = buildNodeEvidenceItems(sn, sw);
    const designCount = ev.references.filter((r) => r.isImage || r.openableInIframe).length + ev.designCaptures.length;
    const total = ev.realCaptures.length + designCount + ev.baseCaptures.length;
    return {
        hasVisual: total > 0,
        realCount: ev.realCaptures.length,
        totalCount: total,
    };
});

const hasVisualForCurrent = computed(() => visualEvidenceSummary.value.hasVisual);

// 切换监控节点时：若新节点含真实 2× 截图，自动切入「2× 对比」方便一键审片；若新节点无图而原停留在 visual，则回到「最近动作」
watch(() => props.selectedId, (nextId, prevId) => {
    if (!nextId || nextId === prevId || nextId.startsWith("squad:")) return;
    if (visualEvidenceSummary.value.realCount > 0) {
        activeTab.value = "visual";
    } else if (activeTab.value === "visual" && !visualEvidenceSummary.value.hasVisual) {
        activeTab.value = "tail";
    }
}, {immediate: true});

const tabOptions = computed<ViewSwitchOption[]>(() => {
    const n = selectedNode.value;
    const tailCount = n?.sessionId && props.tailData?.available
        ? props.tailData.entries.length
        : (n?.staticSteps.length ?? 0);
    const diffCount = props.diffData && !props.diffData.error && !props.diffData.timedOut
        ? props.diffData.fileCount
        : (n?.diffCounts?.files ?? undefined);

    const opts: ViewSwitchOption[] = [
        {
            value: "tail",
            label: "最近动作",
            iconClass: "i-lucide-terminal",
            count: tailCount > 0 ? tailCount : undefined,
            testId: "swarm-l2-tab-tail",
        },
        {
            value: "diff",
            label: "改动与文件",
            iconClass: "i-lucide-file-diff",
            count: diffCount,
            testId: "swarm-l2-tab-diff",
        },
    ];
    if (visualEvidenceSummary.value.hasVisual) {
        opts.push({
            value: "visual",
            label: "2× 对比",
            iconClass: "i-lucide-images",
            count: visualEvidenceSummary.value.realCount > 0 ? visualEvidenceSummary.value.realCount : undefined,
            testId: "swarm-l2-tab-visual",
        });
    }
    return opts;
});

function onSelectTab(val: ViewSwitchValue): void {
    if (val === "tail" || val === "diff" || val === "visual") {
        activeTab.value = val;
    }
}

const squadMembers = computed<SwarmGraphNode[]>(() => {
    const ps = selectedSquad.value;
    if (!ps) return [];
    return ps.memberIds
        .map((id) => props.layout.placedNodes.get(id)?.node)
        .filter((n): n is SwarmGraphNode => Boolean(n));
});

const squadDiffAggregate = computed(() => {
    let sampled = 0;
    let files = 0;
    let added = 0;
    let removed = 0;
    for (const m of squadMembers.value) {
        if (m.diffCounts) {
            sampled += 1;
            files += m.diffCounts.files;
            added += m.diffCounts.added;
            removed += m.diffCounts.removed;
        }
    }
    return sampled > 0 ? {sampled, files, added, removed} : null;
});

// S6：动作列表倒序展示（最新一条排在最上方），保留原始序号
const reversedTailEntries = computed(() => {
    const entries = props.tailData?.entries ?? [];
    const total = entries.length;
    return entries.map((entry, idx) => ({entry, seq: idx + 1, total})).reverse();
});

const TOOL_STATE_LABELS: Readonly<Record<string, string>> = {
    completed: "已完成",
    done: "已完成",
    succeeded: "已完成",
    success: "已完成",
    ok: "已完成",
    running: "运行中",
    in_progress: "运行中",
    working: "运行中",
    executing: "运行中",
    active: "运行中",
    pending: "等待中",
    queued: "等待中",
    waiting: "等待中",
    blocked: "等待中",
    failed: "失败",
    error: "失败",
    cancelled: "已取消",
    canceled: "已取消",
    aborted: "已取消",
    stopped: "已停止",
    idle: "空闲",
    timeout: "超时",
    timed_out: "超时",
};

function formatToolStateLabel(raw: string): string {
    const normalized = raw.trim().toLowerCase().replace(/[\s-]+/gu, "_");
    return TOOL_STATE_LABELS[normalized] ?? raw;
}

function shortClock(iso: string | null | undefined): string {
    if (!iso) return "实时";
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return "实时";
    const d = new Date(ms);
    const pad = (v: number) => String(v).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function onFollowLink(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}

function flipOrOpenVisual(): boolean {
    if (!hasVisualForCurrent.value) return false;
    if (activeTab.value !== "visual") {
        activeTab.value = "visual";
        return true;
    }
    visualCompareRef.value?.flipInstant();
    return true;
}

function stepEvidence(delta: -1 | 1): boolean {
    if (!hasVisualForCurrent.value || activeTab.value !== "visual") return false;
    return visualCompareRef.value?.stepEvidence(delta) ?? false;
}

defineExpose({
    flipOrOpenVisual,
    stepEvidence,
    hasVisualForCurrent,
});
</script>

<template>
    <aside
        class="l2-inspector-slot"
        :data-open="isOpen ? 'true' : 'false'"
        :data-wide="wide ? 'true' : 'false'"
        :inert="!isOpen || undefined"
        aria-label="节点与专家团实况监视窗"
        data-testid="swarm-live-inspector"
    >
        <div class="l2-inspector">
            <!-- 常驻无焦点劫持的复制状态读屏播报区 -->
            <span class="sr-only" role="status" aria-live="polite">
                {{ copiedText ? `已复制 ${copiedText}` : "" }}
            </span>

            <!-- ==================== 模式 A：专家团概览 ==================== -->
            <template v-if="selectedSquad">
                <header class="l2-head">
                    <div class="l2-head-top">
                        <div class="min-w-0 flex-1">
                            <div class="mb-1 flex flex-wrap items-center gap-1.5">
                                <span class="work-tag">{{ selectedSquad.squad.workTag }}</span>
                                <span class="text-[11.5px] text-[var(--text-muted)]">专家团编排单元</span>
                            </div>
                            <h2 class="l2-title font-serif-title">{{ selectedSquad.squad.name }}</h2>
                        </div>

                        <div class="flex shrink-0 items-center gap-1">
                            <span class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                团级
                            </span>
                            <Button
                                variant="ghost"
                                size="xs"
                                :icon-class="wide ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
                                :title="wide ? '恢复 460px 标准宽度' : '扩宽至 760px'"
                                data-testid="swarm-l2-wide-btn"
                                @click="emit('update:wide', !wide)"
                            >
                                {{ wide ? "收窄" : "扩宽" }}
                            </Button>
                            <IconButton
                                size="xs"
                                icon-class="i-lucide-x"
                                aria-label="关闭实况监视窗"
                                title="关闭（Esc）"
                                data-testid="swarm-l2-close"
                                @click="emit('close')"
                            />
                        </div>
                    </div>

                    <div class="l2-meta-row tabular">
                        <span>{{ selectedSquad.squad.summaryText }}</span>
                    </div>
                </header>

                <div class="l2-body nbdev-scroll-y">
                    <div class="mb-3 rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] p-3 text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                        <div class="mb-1 font-semibold text-[var(--text-main)]">专家团职责与边界</div>
                        <div>{{ selectedSquad.squad.purpose }}</div>
                        <div
                            v-if="squadDiffAggregate"
                            class="tabular mt-2 border-t border-[var(--divider)] pt-2 text-[11.5px] text-[var(--text-muted)]"
                        >
                            已采样 {{ squadDiffAggregate.sampled }} 个工作树相对 master：{{ squadDiffAggregate.files }} 文件
                            <span class="diff-plus">+{{ squadDiffAggregate.added }}</span>
                            <span class="diff-minus">-{{ squadDiffAggregate.removed }}</span>
                        </div>
                    </div>

                    <div class="mb-2 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        组内可见节点（{{ squadMembers.length }}，点击直切节点实况）
                    </div>

                    <div v-if="squadMembers.length === 0" class="rounded-[var(--radius-button-md)] border border-dashed border-[var(--divider)] px-3 py-6 text-center text-[12px] text-[var(--text-secondary)]">
                        {{
                            selectedSquad.squad.standbyCount > 0
                                ? `本团 ${selectedSquad.squad.standbyCount} 项计划节点当前已收起，点击画布团头「+${selectedSquad.squad.standbyCount} 待命」即可展开查看。`
                                : selectedSquad.squad.foldedCompletedCount > 0
                                    ? `本团 ${selectedSquad.squad.foldedCompletedCount} 项已完工节点当前已收起，点击画布团头「展开 ${selectedSquad.squad.foldedCompletedCount} 已完工」即可展开查看。`
                                    : "本专家团当前暂无活跃会话或待验收节点。"
                        }}
                    </div>

                    <div v-else class="flex flex-col gap-1.5">
                        <button
                            v-for="member in squadMembers"
                            :key="member.id"
                            type="button"
                            class="squad-member-row"
                            @click="emit('select', member.id)"
                        >
                            <div class="min-w-0 flex-1">
                                <div class="flex items-center gap-1.5">
                                    <span
                                        v-if="member.kind === 'gate'"
                                        class="status-diamond"
                                        aria-hidden="true"
                                    />
                                    <span
                                        v-else
                                        class="status-dot"
                                        :class="`status-dot--${member.tone}`"
                                        aria-hidden="true"
                                    />
                                    <span class="truncate text-[12.5px] font-semibold text-[var(--text-main)]">
                                        {{ member.title }}
                                    </span>
                                    <span v-if="member.shortBadge" class="work-tag">{{ member.shortBadge }}</span>
                                </div>
                                <div class="mt-0.5 truncate text-[11.5px] text-[var(--text-secondary)]">
                                    {{ member.actionText }}
                                </div>
                            </div>
                            <span class="tabular shrink-0 text-[11px] text-[var(--text-muted)]">
                                {{ member.footRightText }}
                            </span>
                        </button>
                    </div>
                </div>
            </template>

            <!-- ==================== 模式 B：单节点三维实况监视 ==================== -->
            <template v-else-if="selectedNode">
                <header class="l2-head">
                    <div class="l2-head-top">
                        <div class="min-w-0 flex-1">
                            <div class="mb-1 flex flex-wrap items-center gap-1.5">
                                <span class="work-tag">{{ selectedNode.workTag }}</span>
                                <span class="truncate text-[11.5px] text-[var(--text-muted)]">{{ selectedNode.squadLabel }}</span>
                                <span v-if="selectedNode.runnerLabel" class="runner-pill" data-testid="swarm-l2-runner">
                                    {{ selectedNode.runnerLabel }}
                                </span>
                                <span v-if="selectedNode.tone === 'running'" class="live-pill">实时在跑</span>
                            </div>
                            <h2 class="l2-title font-serif-title" data-testid="swarm-l2-title">{{ selectedNode.title }}</h2>
                        </div>

                        <div class="flex shrink-0 items-center gap-1">
                            <div class="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-panel)] px-1 py-0.5">
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-arrow-up"
                                    aria-label="上一个节点"
                                    title="上一个节点（↑）"
                                    data-testid="swarm-l2-prev"
                                    @click="emit('step-patrol', -1)"
                                />
                                <span class="tabular min-w-[34px] text-center text-[11px] font-medium text-[var(--text-secondary)]" data-testid="swarm-l2-patrol-index">
                                    {{ patrolPosition }}
                                </span>
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-arrow-down"
                                    aria-label="下一个节点"
                                    title="下一个节点（↓）"
                                    data-testid="swarm-l2-next"
                                    @click="emit('step-patrol', 1)"
                                />
                            </div>

                            <Button
                                variant="ghost"
                                size="xs"
                                :icon-class="wide ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
                                :title="wide ? '恢复 460px 标准宽度' : '扩宽至 760px 大画幅审片'"
                                data-testid="swarm-l2-wide-btn"
                                @click="emit('update:wide', !wide)"
                            >
                                {{ wide ? "收窄" : "扩宽" }}
                            </Button>

                            <IconButton
                                size="xs"
                                icon-class="i-lucide-x"
                                aria-label="关闭实况监视窗"
                                title="关闭（Esc）"
                                data-testid="swarm-l2-close"
                                @click="emit('close')"
                            />
                        </div>
                    </div>

                    <!-- 当前动作状态与直达跳链行 -->
                    <div class="l2-meta-row">
                        <span class="inline-flex min-w-0 items-center gap-1.5">
                            <span v-if="selectedNode.kind === 'gate'" class="status-diamond" aria-hidden="true" />
                            <span v-else class="status-dot" :class="`status-dot--${selectedNode.tone}`" aria-hidden="true" />
                            <span class="truncate font-medium text-[var(--text-main)]">{{ selectedNode.actionText }}</span>
                        </span>
                        <span class="tabular shrink-0 text-[var(--text-muted)]">· {{ selectedNode.footRightText }}</span>
                    </div>

                    <div
                        v-if="selectedNode.branch || selectedNode.worktreeName || selectedNode.links.length > 0"
                        class="mt-2 flex flex-wrap items-center gap-1.5"
                    >
                        <button
                            v-if="selectedNode.branch"
                            type="button"
                            class="meta-action-chip font-mono"
                            :title="`复制分支名：${selectedNode.branch}`"
                            data-testid="swarm-l2-copy-branch"
                            @click="emit('copy-text', selectedNode.branch)"
                        >
                            <span class="i-lucide-git-branch size-3 shrink-0" aria-hidden="true" />
                            <span class="max-w-[180px] truncate">{{ selectedNode.branch }}</span>
                            <span class="text-[10.5px] text-[var(--accent-main)]">
                                {{ copiedText === selectedNode.branch ? "已复制" : "复制" }}
                            </span>
                        </button>
                        <button
                            v-else-if="selectedNode.worktreeName"
                            type="button"
                            class="meta-action-chip font-mono"
                            :title="`复制工作树：${selectedNode.worktreeName}`"
                            data-testid="swarm-l2-copy-worktree"
                            @click="emit('copy-text', selectedNode.worktreeName)"
                        >
                            <span class="i-lucide-folder-git-2 size-3 shrink-0" aria-hidden="true" />
                            <span class="max-w-[160px] truncate">{{ selectedNode.worktreeName }}</span>
                            <span class="text-[10.5px] text-[var(--accent-main)]">
                                {{ copiedText === selectedNode.worktreeName ? "已复制" : "复制" }}
                            </span>
                        </button>

                        <a
                            v-for="link in selectedNode.links"
                            :key="link.href + link.label"
                            :href="link.href"
                            class="meta-action-chip meta-action-chip--link no-underline"
                            @click="onFollowLink($event, link.href)"
                        >
                            <span>{{ link.label }}</span>
                            <span class="i-lucide-arrow-up-right size-3 shrink-0" aria-hidden="true" />
                        </a>
                    </div>
                </header>

                <!-- 无底槽三维切换条 -->
                <div class="l2-tabs-bar">
                    <ViewSwitch
                        :model-value="activeTab"
                        size="xs"
                        aria-label="实况监视维度"
                        :options="tabOptions"
                        @update:model-value="onSelectTab"
                    />

                    <Button
                        v-if="activeTab === 'tail' && selectedNode.sessionId"
                        variant="ghost"
                        size="xs"
                        icon-class="i-lucide-refresh-cw"
                        :loading="tailLoading"
                        title="立即重读 Orca 最近动作"
                        data-testid="swarm-l2-refresh-tail"
                        @click="emit('refresh-tail')"
                    >
                        刷新
                    </Button>
                    <Button
                        v-else-if="activeTab === 'diff' && selectedNode.checkoutKey"
                        variant="ghost"
                        size="xs"
                        icon-class="i-lucide-refresh-cw"
                        :loading="diffLoading"
                        title="立即重算相对 master 的文件改动"
                        data-testid="swarm-l2-refresh-diff"
                        @click="emit('refresh-diff')"
                    >
                        刷新
                    </Button>
                </div>

                <!-- 单层纵向滚动区（带 position: relative） -->
                <div class="l2-body nbdev-scroll-y" data-testid="swarm-l2-body">
                    <!-- 维度 1：最近动作（倒序最新在上，读取时间独立置于区头） -->
                    <template v-if="activeTab === 'tail'">
                        <div
                            v-if="!layout.orcaOnline && selectedNode.sessionId"
                            class="mb-2.5 rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--status-warning)_12%,transparent)] px-3 py-2 text-[11.5px] text-[color-mix(in_srgb,var(--status-warning)_88%,var(--text-main))]"
                            role="status"
                        >
                            连不上 Orca，以下保留断连前快照；恢复后可点右上「刷新」读取最新动作。
                        </div>

                        <template v-if="selectedNode.sessionId">
                            <div
                                v-if="tailLoading && !tailData"
                                class="py-6 text-center text-[12px] text-[var(--text-secondary)]"
                                role="status"
                                aria-busy="true"
                            >
                                正在读取最近动作…
                            </div>

                            <div
                                v-else-if="tailError || (tailData && !tailData.available)"
                                class="rounded-[var(--radius-button-md)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3 text-[12px]"
                                role="alert"
                            >
                                <div class="text-[var(--text-main)]">
                                    未能读取会话最近动作：{{ tailError ?? tailData?.error ?? "Orca 暂不可用" }}
                                </div>
                                <div class="mt-2">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        :class="SWARM_BTN_PAPER_SM"
                                        @click="emit('refresh-tail')"
                                    >
                                        重试读取
                                    </Button>
                                </div>
                            </div>

                            <div v-else-if="tailData && reversedTailEntries.length > 0" class="space-y-2">
                                <div class="tabular flex items-center justify-between px-0.5 text-[11px] text-[var(--text-muted)]">
                                    <span>最新动作在上 · 共 {{ reversedTailEntries.length }} 条</span>
                                    <span v-if="tailData.fetchedAt" data-testid="swarm-l2-tail-fetched-at">
                                        读取于 {{ shortClock(tailData.fetchedAt) }}
                                    </span>
                                </div>

                                <ul
                                    class="tail-list select-text"
                                    data-testid="swarm-l2-tail-list"
                                >
                                    <li
                                        v-for="(row, dispIdx) in reversedTailEntries"
                                        :key="row.seq"
                                        class="tail-item"
                                    >
                                        <span class="tail-time font-mono tabular">
                                            #{{ row.seq }}
                                        </span>
                                        <span
                                            class="tail-kind"
                                            :class="dispIdx === 0 && layout.orcaOnline ? 'tail-kind--live' : ''"
                                        >
                                            {{ row.entry.kind === "tool" ? "工具" : "输出" }}
                                        </span>
                                        <span class="tail-text">
                                            <template v-if="row.entry.kind === 'tool'">
                                                <code class="font-mono text-[11.5px]">{{ row.entry.name }}</code>
                                                <span v-if="row.entry.state" class="ml-1.5 text-[11px] text-[var(--text-muted)]">
                                                    （{{ formatToolStateLabel(row.entry.state) }}）
                                                </span>
                                            </template>
                                            <template v-else>{{ row.entry.text }}</template>
                                        </span>
                                    </li>
                                </ul>
                            </div>

                            <div v-else class="space-y-2">
                                <p class="m-0 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
                                    该会话暂无更多动作或工具记录。
                                </p>
                                <ul class="tail-list select-text">
                                    <li v-for="(step, sIdx) in selectedNode.staticSteps" :key="sIdx" class="tail-item">
                                        <span class="tail-time font-mono tabular">{{ step.time }}</span>
                                        <span class="tail-kind" :class="step.warn ? 'tail-kind--warn' : step.live ? 'tail-kind--live' : ''">{{ step.kind }}</span>
                                        <span class="tail-text">{{ step.text }}</span>
                                    </li>
                                </ul>
                            </div>
                        </template>

                        <!-- 非 Orca 会话节点（Chief、评审板、已交稿切片、终站） -->
                        <ul v-else class="tail-list select-text" data-testid="swarm-l2-static-steps">
                            <li v-for="(step, sIdx) in selectedNode.staticSteps" :key="sIdx" class="tail-item">
                                <span class="tail-time font-mono tabular">{{ step.time }}</span>
                                <span
                                    class="tail-kind"
                                    :class="step.warn ? 'tail-kind--warn' : step.live ? 'tail-kind--live' : ''"
                                >
                                    {{ step.kind }}
                                </span>
                                <span class="tail-text">{{ step.text }}</span>
                            </li>
                        </ul>
                    </template>

                    <!-- 维度 2：改动文件与相对 master Diff 统计 -->
                    <template v-else-if="activeTab === 'diff'">
                        <div
                            v-if="!selectedNode.checkoutKey"
                            class="py-8 text-center text-[12.5px] text-[var(--text-secondary)]"
                        >
                            该节点尚未检出独立工作树，当前相对 <code class="font-mono">master</code> 无代码改动统计。
                        </div>

                        <div
                            v-else-if="diffLoading && !diffData"
                            class="py-6 text-center text-[12px] text-[var(--text-secondary)]"
                            role="status"
                            aria-busy="true"
                        >
                            正在统计工作树 <code class="font-mono">{{ selectedNode.checkoutKey }}</code> 相对 master 的改动…
                        </div>

                        <div
                            v-else-if="diffError || diffData?.error || diffData?.timedOut"
                            class="rounded-[var(--radius-button-md)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3 text-[12px]"
                            role="alert"
                        >
                            <div class="text-[var(--text-main)]">
                                改动统计未能完成：{{ diffError ?? diffData?.error ?? "git 统计超过 3 秒限时" }}
                            </div>
                            <div class="mt-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    :class="SWARM_BTN_PAPER_SM"
                                    @click="emit('refresh-diff')"
                                >
                                    重试统计
                                </Button>
                            </div>
                        </div>

                        <div v-else-if="diffData" class="space-y-2.5" data-testid="swarm-l2-diff-panel">
                            <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] px-3 py-2.5 text-[12px]">
                                <div class="tabular flex flex-wrap items-center justify-between gap-2">
                                    <span class="text-[var(--text-secondary)]">
                                        相对 <code class="font-mono text-[var(--text-main)]">master</code> 变更
                                        <strong class="text-[var(--text-main)]">{{ diffData.fileCount }}</strong> 个文件
                                    </span>
                                    <span class="font-mono font-medium">
                                        <span class="diff-plus">+{{ diffData.added }}</span>
                                        <span class="ml-1.5 diff-minus">-{{ diffData.removed }}</span>
                                    </span>
                                </div>
                                <div
                                    v-if="diffData.tracked !== null || diffData.untracked !== null"
                                    class="tabular mt-1 text-[11.5px] text-[var(--text-muted)]"
                                >
                                    工作区未提交：已跟踪 {{ diffData.tracked ?? 0 }} · 未跟踪 {{ diffData.untracked ?? 0 }}
                                    <span class="ml-1.5 font-mono">（{{ diffData.key }}）</span>
                                </div>
                                <div class="tabular mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] pt-1.5 text-[11px] text-[var(--text-muted)]">
                                    <span>仅列改动文件与增删行数</span>
                                    <span v-if="diffFetchedAt" data-testid="swarm-l2-diff-fetched-at">
                                        统计于 {{ shortClock(diffFetchedAt) }}
                                    </span>
                                </div>
                            </div>

                            <div
                                v-if="diffData.files.length === 0"
                                class="py-6 text-center text-[12px] text-[var(--text-secondary)]"
                            >
                                当前分支相对 <code class="font-mono">master</code> 无已跟踪代码差异。
                            </div>

                            <ul v-else class="m-0 flex list-none flex-col gap-1.5 p-0 select-text">
                                <li
                                    v-for="file in diffData.files"
                                    :key="file.path"
                                    class="diff-file-row"
                                >
                                    <span class="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[var(--text-main)]" :title="file.path">
                                        {{ file.path }}
                                    </span>
                                    <span class="tabular shrink-0 font-mono text-[11px]">
                                        <template v-if="file.added !== null || file.removed !== null">
                                            <span class="diff-plus">+{{ file.added ?? 0 }}</span>
                                            <span class="ml-1 diff-minus">-{{ file.removed ?? 0 }}</span>
                                        </template>
                                        <span v-else class="text-[var(--text-muted)]">二进制</span>
                                    </span>
                                </li>
                            </ul>

                            <p v-if="diffData.truncated" class="m-0 text-[11px] text-[var(--text-muted)]">
                                仅列出前 {{ diffData.files.length }} 个变更文件（共 {{ diffData.fileCount }} 个）。
                            </p>
                        </div>
                    </template>

                    <!-- 维度 3：2× 视觉原地切图对比舞台（直接复用经 Gate 3 验证的 SwarmVisualCompare 本体） -->
                    <template v-else-if="activeTab === 'visual' && swarmData && matchedSwarmNode">
                        <SwarmVisualCompare
                            ref="visualCompareRef"
                            embedded
                            :data="swarmData"
                            :open="isOpen && activeTab === 'visual'"
                            :node-id="matchedSwarmNode.nodeId"
                            @select-node="(nid) => emit('select', nid)"
                            @open-all-crs="emit('open-all-crs')"
                        />
                    </template>
                </div>
            </template>

            <!-- ==================== 模式 C：M2 原选中卡片已不在画布上的温和提示 ==================== -->
            <template v-else-if="endedNotice">
                <header class="l2-head">
                    <div class="l2-head-top">
                        <div class="min-w-0 flex-1">
                            <div class="mb-1 flex flex-wrap items-center gap-1.5">
                                <span class="work-tag">{{ endedNotice.workTag }}</span>
                                <span class="text-[11.5px] text-[var(--text-muted)]">卡片已不在画布上</span>
                            </div>
                            <h2 class="l2-title font-serif-title" data-testid="swarm-l2-title">{{ endedNotice.title }}</h2>
                        </div>
                        <IconButton
                            size="xs"
                            icon-class="i-lucide-x"
                            aria-label="关闭实况监视窗"
                            title="关闭（Esc）"
                            data-testid="swarm-l2-close"
                            @click="emit('close')"
                        />
                    </div>
                </header>
                <div class="l2-body nbdev-scroll-y" data-testid="swarm-l2-ended-notice">
                    <div class="rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] p-3.5 text-[12.5px] leading-[1.6] text-[var(--text-secondary)]" role="status">
                        <div class="font-semibold text-[var(--text-main)]">{{ endedNotice.detail }}</div>
                        <div class="mt-1.5 text-[12px] text-[var(--text-muted)]">
                            你可直接点击左侧画布上其它在跑节点继续查看，或按 <code class="font-mono">Esc</code> 收起本窗。
                        </div>
                    </div>
                </div>
            </template>
        </div>
    </aside>
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

/* 无遮罩布局内平滑推挤槽位（绝不盖黑幕锁死左侧图谱画布） */
.l2-inspector-slot {
    --l2-border-strong: color-mix(in srgb, var(--text-main) 17%, transparent);
    --l2-elevated-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 8%, transparent),
        0 10px 28px -6px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 7%, transparent);

    flex: 0 0 0px;
    width: 0px;
    margin: 8px 0 8px 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 15;
    transition:
        flex-basis var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout),
        margin-right var(--motion-move) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .l2-inspector-slot {
    --l2-border-strong: color-mix(in srgb, var(--text-main) 18%, transparent);
    --l2-elevated-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 11%, transparent),
        0 14px 34px -6px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        0 3px 8px -2px color-mix(in srgb, var(--shadow-color) 36%, transparent);
}

.l2-inspector-slot[data-open="true"] {
    flex: 0 0 min(460px, calc(100% - 16px));
    width: min(460px, calc(100% - 16px));
    margin-right: 8px;
    pointer-events: auto;
}

.l2-inspector-slot[data-open="true"][data-wide="true"] {
    flex: 0 0 min(760px, calc(100% - 16px));
    width: min(760px, calc(100% - 16px));
}

.l2-inspector {
    width: 100%;
    height: 100%;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
    border: 1px solid var(--l2-border-strong);
    box-shadow: var(--l2-elevated-shadow);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    opacity: 0;
    transform: translateX(12px);
    transition:
        opacity var(--motion-move) var(--ease-layout),
        transform var(--motion-move) var(--ease-layout);
}

.l2-inspector-slot[data-open="true"] .l2-inspector {
    opacity: 1;
    transform: translateX(0);
}

.l2-head {
    padding: 11px 14px 10px;
    border-bottom: 1px solid var(--divider);
    flex-shrink: 0;
    background-color: color-mix(in srgb, var(--bg-panel) 95%, var(--bg-sidebar));
}

.l2-head-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
}

.l2-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-main);
    line-height: 1.35;
}

.l2-meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    margin-top: 6px;
    font-size: 11.5px;
    color: var(--text-secondary);
}

.work-tag {
    padding: 1px 6px;
    border-radius: calc(var(--radius-control) - 2px);
    font-size: 11px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    background-color: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    white-space: nowrap;
}

.runner-pill {
    padding: 1px 6px;
    border-radius: calc(var(--radius-control) - 2px);
    font-size: 10.5px;
    font-weight: 500;
    background-color: color-mix(in srgb, var(--status-success) 12%, transparent);
    color: color-mix(in srgb, var(--status-success) 88%, var(--text-main));
    white-space: nowrap;
}

.live-pill {
    padding: 1px 6px;
    border-radius: calc(var(--radius-control) - 2px);
    font-size: 10.5px;
    font-weight: 500;
    background-color: color-mix(in srgb, var(--status-success) 9%, transparent);
    color: var(--status-success);
    white-space: nowrap;
}

.meta-action-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    border: 1px solid var(--divider);
    background-color: var(--bg-panel);
    color: var(--text-secondary);
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.meta-action-chip:hover {
    background-color: var(--bg-hover);
    border-color: var(--l2-border-strong);
    color: var(--text-main);
}
.meta-action-chip--link {
    color: var(--accent-text, var(--accent-main));
}

.l2-tabs-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 14px;
    border-bottom: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-subtle) 45%, var(--bg-panel));
    flex-shrink: 0;
}

.l2-body {
    flex: 1 1 0%;
    min-height: 0;
    padding: 12px 14px 16px;
    overscroll-behavior: contain;
}

/* 专家团成员列表行 */
.squad-member-row {
    width: 100%;
    padding: 8px 10px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-subtle) 40%, var(--bg-panel));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    text-align: left;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.squad-member-row:hover {
    background-color: var(--bg-hover);
    border-color: var(--l2-border-strong);
}

/* 实时动作尾巴列表 */
.tail-list {
    list-style: none;
    margin: 0;
    padding: 0;
}
.tail-item {
    display: grid;
    grid-template-columns: 58px 52px minmax(0, 1fr);
    align-items: baseline;
    gap: 8px;
    padding: 7px 2px;
    border-bottom: 1px solid color-mix(in srgb, var(--divider) 75%, transparent);
    font-size: 12px;
}
.tail-item:last-child {
    border-bottom: 0;
}
.tail-time {
    color: var(--text-muted);
    font-size: 11px;
}
.tail-kind {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: calc(var(--radius-control) - 2px);
    text-align: center;
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    white-space: nowrap;
}
.tail-kind--live {
    background-color: var(--accent-bg);
    color: var(--accent-main);
    font-weight: 500;
}
.tail-kind--warn {
    background-color: color-mix(in srgb, var(--status-warning) 14%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
    font-weight: 500;
}
.tail-text {
    color: var(--text-main);
    line-height: 1.45;
    overflow-wrap: anywhere;
}

/* 改动文件列表行 */
.diff-file-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border-radius: var(--radius-control);
    border: 1px solid var(--divider);
    background-color: var(--bg-panel);
}
.diff-plus {
    color: var(--status-success);
}
.diff-minus {
    color: var(--status-danger);
}

/* 状态圆点与菱形 */
.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background-color: var(--text-muted);
    display: inline-block;
    flex-shrink: 0;
}
.status-dot--running { background-color: var(--status-success); }
.status-dot--quiet { background-color: var(--status-warning); }
.status-dot--delivered { background-color: var(--status-info); }
.status-dot--merged { background-color: var(--status-success); }
.status-dot--standby,
.status-dot--snapshot {
    background-color: transparent;
    border: 1.5px solid var(--text-muted);
}
.status-diamond {
    width: 7px;
    height: 7px;
    background-color: var(--status-warning);
    transform: rotate(45deg);
    border-radius: 1.5px;
    display: inline-block;
    flex-shrink: 0;
}

/* 窄屏（< 820px，含 390×844 手机端）：监视窗改为下半屏停靠展开，保持上半屏图谱无遮罩可点且零横向溢出 */
@media (max-width: 820px) {
    .l2-inspector-slot {
        margin: 0 8px 0 8px;
        width: calc(100% - 16px);
        height: 0px;
        transition:
            flex-basis var(--motion-move) var(--ease-layout),
            height var(--motion-move) var(--ease-layout),
            margin-bottom var(--motion-move) var(--ease-layout);
    }
    .l2-inspector-slot[data-open="true"],
    .l2-inspector-slot[data-open="true"][data-wide="true"] {
        flex: 0 0 54%;
        width: calc(100% - 16px);
        height: 54%;
        margin: 0 8px 8px 8px;
    }
    .l2-inspector {
        transform: translateY(12px);
    }
    .l2-inspector-slot[data-open="true"] .l2-inspector {
        transform: translateY(0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .l2-inspector-slot,
    .l2-inspector,
    .l2-inspector-slot[data-open="true"] .l2-inspector {
        transform: none;
    }
}
</style>
