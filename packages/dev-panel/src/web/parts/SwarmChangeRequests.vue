<script setup lang="ts">
import {computed} from "vue";
import type {SwarmChangeRequest} from "../../swarm/types.js";
import {
    cleanTeamShortCode,
    findPendingChangeDecision,
    formatShortTime,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    teamForNode,
    type SwarmApiStateData,
} from "../host/swarm.js";

/** 蜂群页右上角的“原语申购与变更”浮层：只列出每条变更走到哪一步，不提供批准、暂缓、拒绝。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    open: boolean;
}>();

const emit = defineEmits<{
    "inspect-node": [nodeId: string];
}>();

const detailById = computed(() => new Map<string, SwarmChangeRequest>(
    props.data.changeRequestDetails.map((d) => [d.requestId, d]),
));

const items = computed(() => props.data.snapshot.changeRequests);

function isReadyToApprove(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): boolean {
    if (isTerminalChangeStatus(cr.status)) return false;
    return getChangeApprovalGate(cr, detailById.value.get(cr.requestId)).canApprove;
}

const readyGroup = computed(() => items.value.filter((cr) => isReadyToApprove(cr)));
const waitOrDoneGroup = computed(() => items.value.filter((cr) => !isReadyToApprove(cr)));

const STATUS_PILL_MAP: Record<string, {label: string; cls: string}> = {
    submitted: {label: "待独立审计验重", cls: "pill-standby"},
    validating: {label: "已试算待批", cls: "pill-review"},
    pending_owner: {label: "待你拍板", cls: "pill-review"},
    approved: {label: "已批准入库", cls: "pill-merged"},
    approved_promoted: {label: "已批准转化", cls: "pill-merged"},
    applied: {label: "已应用入线", cls: "pill-merged"},
    deferred_to_backlog: {label: "已暂缓", cls: "pill-standby"},
    rejected: {label: "已退回", cls: "pill-paused"},
};

function statusTagOf(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): {label: string; cls: string} {
    if (isReadyToApprove(cr)) {
        return {label: "待你拍板", cls: "pill-review"};
    }
    return STATUS_PILL_MAP[cr.status] ?? {label: cr.status, cls: "pill-standby"};
}

function sourceNodeOf(requestId: string, fallbackBy: string): {nodeId: string | null; label: string} {
    const detail = detailById.value.get(requestId);
    if (detail?.kind === "agent_primitive_request" && detail.primitiveRequestDetail.requestingNodeId) {
        const nodeId = detail.primitiveRequestDetail.requestingNodeId;
        const team = teamForNode(nodeId, props.data.topology.organization.l1DomainTeams, props.data.topology.nodes);
        return {
            nodeId,
            label: team ? `${cleanTeamShortCode(team.teamId)} · ${nodeId}` : nodeId,
        };
    }
    const matchedNode = props.data.snapshot.nodes.find((n) => n.nodeId === fallbackBy);
    if (matchedNode) {
        return {nodeId: matchedNode.nodeId, label: matchedNode.nodeId};
    }
    return {nodeId: null, label: fallbackBy};
}

function impactSummary(requestId: string): string {
    const detail = detailById.value.get(requestId);
    if (!detail) return "提交至公共底座验重，不阻塞业务战队并行推进。";
    if (detail.kind === "agent_primitive_request") {
        return `目标包 ${detail.primitiveRequestDetail.targetPackage} · 局部兜底：${detail.primitiveRequestDetail.localFallbackStrategy}`;
    }
    if (detail.kind === "agent_scope_rfc") {
        return `${detail.scopeRfcDetail.ownerDecisionCard.problem}（推荐：${detail.scopeRfcDetail.ownerDecisionCard.recommendedOption}）`;
    }
    return detail.description;
}

/** 只写账本里真实有的：已收下的决定，或还差哪一步才能拍板。 */
function rowStatusNote(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): {tone: string; text: string} {
    const pending = findPendingChangeDecision(cr.requestId, props.data.snapshot.ownerCommands, {});
    if (pending) return {tone: "text-[var(--status-success)]", text: pending};
    if (isTerminalChangeStatus(cr.status)) return {tone: "text-[var(--text-muted)]", text: "已完成决策"};
    const gate = getChangeApprovalGate(cr, detailById.value.get(cr.requestId));
    return {tone: "text-[var(--text-muted)]", text: gate.canApprove ? "" : gate.reason ?? ""};
}
</script>

<template>
    <section
        id="swarm-popover-cr"
        class="top-anchored-popover glass-popover w-[min(490px,calc(100%-24px))] p-4"
        :data-open="open"
        :inert="!open || undefined"
        aria-label="原语申购与变更"
        data-testid="swarm-change-requests"
        @click.stop
    >
        <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-3">
            <h2 class="font-serif-title m-0 text-[15.5px] font-semibold text-[var(--text-main)]">原语申购与变更</h2>
            <span class="tabular text-[12px] text-[var(--text-muted)]">
                {{ readyGroup.length }} 项待你拍板 · {{ waitOrDoneGroup.length }} 项待验重/已决
            </span>
        </div>

        <div v-if="items.length === 0" class="py-8 text-center text-[12.5px] text-[var(--text-secondary)]">
            当前暂无原语申购或范围变更提案
        </div>

        <div v-else class="nb-scroll relative max-h-[64vh] space-y-3 overflow-y-auto px-0.5 py-2.5">
            <!-- 分组 1：待你拍板 -->
            <div v-if="readyGroup.length > 0" class="space-y-2">
                <div class="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                    待你拍板（{{ readyGroup.length }}）
                </div>
                <article
                    v-for="cr in readyGroup"
                    :key="cr.requestId"
                    class="rounded-[var(--radius-button-lg)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-3"
                    :data-testid="`swarm-cr-${cr.requestId}`"
                >
                    <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <div class="tabular flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <span class="font-mono">{{ cr.requestId }}</span>
                                <span aria-hidden="true">·</span>
                                <button
                                    v-if="sourceNodeOf(cr.requestId, cr.submittedBy).nodeId"
                                    type="button"
                                    class="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-main)] hover:underline"
                                    @click="emit('inspect-node', sourceNodeOf(cr.requestId, cr.submittedBy).nodeId!)"
                                >
                                    {{ sourceNodeOf(cr.requestId, cr.submittedBy).label }}
                                </button>
                                <span v-else>{{ cr.submittedBy }}</span>
                                <span aria-hidden="true">·</span>
                                <span>rev {{ cr.baseTopologyRevision }} · {{ formatShortTime(cr.submittedAt) }}</span>
                            </div>
                            <div class="mt-0.5 text-[13px] font-semibold text-[var(--text-main)]">{{ cr.title }}</div>
                        </div>
                        <span class="state-pill shrink-0" :class="statusTagOf(cr).cls">{{ statusTagOf(cr).label }}</span>
                    </div>

                    <p class="m-0 mt-1 text-[12px] text-[var(--text-secondary)]">{{ impactSummary(cr.requestId) }}</p>

                    <p v-if="rowStatusNote(cr).text" class="tabular m-0 mt-2 text-[11.5px]" :class="rowStatusNote(cr).tone" :data-testid="`swarm-cr-note-${cr.requestId}`">
                        {{ rowStatusNote(cr).text }}
                    </p>
                </article>
            </div>

            <!-- 分组 2：待独立审计验重 / 已处理 -->
            <div v-if="waitOrDoneGroup.length > 0" class="space-y-2">
                <div class="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                    待独立审计验重 / 已处理（{{ waitOrDoneGroup.length }}）
                </div>
                <article
                    v-for="cr in waitOrDoneGroup"
                    :key="cr.requestId"
                    class="rounded-[var(--radius-button-lg)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-3"
                    :data-testid="`swarm-cr-${cr.requestId}`"
                >
                    <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <div class="tabular flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <span class="font-mono">{{ cr.requestId }}</span>
                                <span aria-hidden="true">·</span>
                                <button
                                    v-if="sourceNodeOf(cr.requestId, cr.submittedBy).nodeId"
                                    type="button"
                                    class="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-main)] hover:underline"
                                    @click="emit('inspect-node', sourceNodeOf(cr.requestId, cr.submittedBy).nodeId!)"
                                >
                                    {{ sourceNodeOf(cr.requestId, cr.submittedBy).label }}
                                </button>
                                <span v-else>{{ cr.submittedBy }}</span>
                                <span aria-hidden="true">·</span>
                                <span>rev {{ cr.baseTopologyRevision }}</span>
                            </div>
                            <div class="mt-0.5 text-[13px] font-semibold text-[var(--text-main)]">{{ cr.title }}</div>
                        </div>
                        <span class="state-pill shrink-0" :class="statusTagOf(cr).cls">{{ statusTagOf(cr).label }}</span>
                    </div>

                    <p class="m-0 mt-1 text-[12px] text-[var(--text-secondary)]">{{ impactSummary(cr.requestId) }}</p>

                    <p v-if="rowStatusNote(cr).text" class="tabular m-0 mt-2 text-[11.5px]" :class="rowStatusNote(cr).tone" :data-testid="`swarm-cr-note-${cr.requestId}`">
                        {{ rowStatusNote(cr).text }}
                    </p>
                </article>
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
.nb-scroll {
    position: relative;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 24%, transparent) transparent;
}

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
.pill-paused { background-color: var(--status-danger-bg); color: var(--status-danger); }
.pill-standby { background-color: color-mix(in srgb, var(--text-main) 7%, transparent); color: var(--text-muted); }
</style>
