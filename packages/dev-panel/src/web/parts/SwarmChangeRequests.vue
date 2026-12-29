<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {SwarmChangeRequest} from "../../swarm/types.js";
import {
    cleanTeamShortCode,
    findPendingChangeDecision,
    formatShortTime,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    SWARM_BTN_APPROVE_SM,
    SWARM_BTN_PAPER_SM,
    teamForNode,
    type ChangeDecisionReceipt,
    type SwarmApiStateData,
} from "../host/swarm.js";

export type {ChangeDecisionReceipt};

/**
 * R2 顶栏右锚定「原语申购与变更审批」双分组毛玻璃轻浮层（S06 部件）。
 * 契约见同名 .md（纯零件，耦合度 0）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    open: boolean;
    canDecide: boolean;
    disabledReason?: string | null;
    busyRequestId: string | null;
    receipts: Readonly<Record<string, ChangeDecisionReceipt>>;
}>();

const emit = defineEmits<{
    decide: [payload: {
        requestId: string;
        action: "approve" | "defer" | "reject";
        baseTopologyRevision: number;
        payloadDigest: string;
        title: string;
    }];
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

function rowBusy(requestId: string): boolean {
    return Boolean(props.busyRequestId && props.busyRequestId.startsWith(`${requestId}:`));
}

function hasPendingDecision(requestId: string): string | null {
    return findPendingChangeDecision(requestId, props.data.snapshot.ownerCommands, props.receipts);
}

function approveGate(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): {disabled: boolean; reason: string | null} {
    if (!props.canDecide) {
        return {disabled: true, reason: props.disabledReason ?? "当前为只读或连接异常态"};
    }
    const pending = hasPendingDecision(cr.requestId);
    if (pending) return {disabled: true, reason: pending};
    if (rowBusy(cr.requestId)) return {disabled: true, reason: "正在提交决策"};
    const gate = getChangeApprovalGate(cr, detailById.value.get(cr.requestId));
    return {disabled: !gate.canApprove, reason: gate.reason};
}

function secondaryGate(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): {disabled: boolean; reason: string | null} {
    if (!props.canDecide) {
        return {disabled: true, reason: props.disabledReason ?? "当前为只读或连接异常态"};
    }
    const pending = hasPendingDecision(cr.requestId);
    if (pending) return {disabled: true, reason: pending};
    if (rowBusy(cr.requestId)) return {disabled: true, reason: "正在提交决策"};
    if (isTerminalChangeStatus(cr.status)) {
        return {disabled: true, reason: "该提案已完成决策"};
    }
    return {disabled: false, reason: null};
}

function rowStatusNote(cr: SwarmApiStateData["snapshot"]["changeRequests"][number]): {tone: string; text: string} {
    const receipt = props.receipts[cr.requestId];
    if (receipt) {
        const tone = receipt.status === "ok"
            ? "text-[var(--status-success)]"
            : receipt.status === "conflict"
                ? "text-[var(--status-warning)]"
                : "text-[var(--status-danger)]";
        return {tone, text: receipt.message};
    }
    const pending = hasPendingDecision(cr.requestId);
    if (pending) {
        return {tone: "text-[var(--status-success)]", text: pending};
    }
    const gate = getChangeApprovalGate(cr, detailById.value.get(cr.requestId));
    if (!gate.canApprove && gate.reason && !isTerminalChangeStatus(cr.status)) {
        return {tone: "text-[var(--text-muted)]", text: gate.reason};
    }
    if (!props.canDecide && props.disabledReason) {
        return {tone: "text-[var(--status-warning)]", text: props.disabledReason};
    }
    return {tone: "text-[var(--text-muted)]", text: ""};
}
</script>

<template>
    <section
        id="swarm-popover-cr"
        class="top-anchored-popover glass-popover w-[min(490px,calc(100%-24px))] p-4"
        :data-open="open"
        :inert="!open || undefined"
        aria-label="原语申购与变更审批"
        data-testid="swarm-change-requests"
        @click.stop
    >
        <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-3">
            <h2 class="font-serif-title m-0 text-[15.5px] font-semibold text-[var(--text-main)]">原语申购与变更审批</h2>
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

                    <div class="mt-2.5 flex flex-col gap-1.5">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <Button
                                variant="ghost"
                                size="sm"
                                icon-class="i-lucide-check"
                                :class="SWARM_BTN_APPROVE_SM"
                                :disabled="approveGate(cr).disabled"
                                :aria-describedby="rowStatusNote(cr).text ? `cr-why-${cr.requestId}` : undefined"
                                :data-testid="`swarm-cr-approve-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'approve', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                {{ busyRequestId === `${cr.requestId}:approve` ? "提交中…" : "批准" }}
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                :class="SWARM_BTN_PAPER_SM"
                                :disabled="secondaryGate(cr).disabled"
                                :data-testid="`swarm-cr-defer-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'defer', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                {{ busyRequestId === `${cr.requestId}:defer` ? "提交中…" : "暂缓" }}
                            </Button>
                            <Button
                                variant="danger-ghost"
                                size="sm"
                                class="h-[calc(var(--control-h-sm)-1px)] rounded-[var(--radius-button-sm)] px-2.5 text-[length:12px]"
                                :disabled="secondaryGate(cr).disabled"
                                :data-testid="`swarm-cr-reject-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'reject', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                {{ busyRequestId === `${cr.requestId}:reject` ? "提交中…" : "拒绝" }}
                            </Button>
                        </div>
                        <p
                            :id="`cr-why-${cr.requestId}`"
                            class="tabular m-0 min-h-4 text-[11.5px]"
                            :class="rowStatusNote(cr).tone"
                            role="status"
                            :data-testid="`swarm-cr-receipt-${cr.requestId}`"
                        >
                            {{ rowStatusNote(cr).text }}
                        </p>
                    </div>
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

                    <div v-if="!isTerminalChangeStatus(cr.status)" class="mt-2.5 flex flex-col gap-1.5">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <Button
                                variant="ghost"
                                size="sm"
                                icon-class="i-lucide-check"
                                :class="SWARM_BTN_PAPER_SM"
                                :disabled="approveGate(cr).disabled"
                                :aria-describedby="`cr-why-${cr.requestId}`"
                                :data-testid="`swarm-cr-approve-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'approve', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                批准
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                :class="SWARM_BTN_PAPER_SM"
                                :disabled="secondaryGate(cr).disabled"
                                :data-testid="`swarm-cr-defer-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'defer', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                {{ busyRequestId === `${cr.requestId}:defer` ? "提交中…" : "暂缓" }}
                            </Button>
                            <Button
                                variant="danger-ghost"
                                size="sm"
                                class="h-[calc(var(--control-h-sm)-1px)] rounded-[var(--radius-button-sm)] px-2.5 text-[length:12px]"
                                :disabled="secondaryGate(cr).disabled"
                                :data-testid="`swarm-cr-reject-${cr.requestId}`"
                                @click="emit('decide', {requestId: cr.requestId, action: 'reject', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                            >
                                {{ busyRequestId === `${cr.requestId}:reject` ? "提交中…" : "拒绝" }}
                            </Button>
                        </div>
                        <p
                            :id="`cr-why-${cr.requestId}`"
                            class="tabular m-0 min-h-4 text-[11.5px]"
                            :class="rowStatusNote(cr).tone"
                            role="status"
                            :data-testid="`swarm-cr-receipt-${cr.requestId}`"
                        >
                            {{ rowStatusNote(cr).text }}
                        </p>
                    </div>
                    <p
                        v-else
                        class="tabular m-0 mt-2 min-h-4 text-[11.5px]"
                        :class="rowStatusNote(cr).tone"
                        role="status"
                        :data-testid="`swarm-cr-receipt-${cr.requestId}`"
                    >
                        {{ rowStatusNote(cr).text || "该提案已完成决策" }}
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
