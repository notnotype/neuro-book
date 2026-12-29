<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {SwarmChangeRequest} from "../../swarm/types.js";
import {
    formatShortTime,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    type SwarmApiStateData,
} from "../host/swarm.js";

export type ChangeDecisionReceipt = {
    status: "ok" | "conflict" | "error";
    httpStatus: number;
    message: string;
};

/** 变更提案与原语申购审批区。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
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
}>();

const detailById = computed(() => new Map<string, SwarmChangeRequest>(
    props.data.changeRequestDetails.map((d) => [d.requestId, d]),
));

const items = computed(() => props.data.snapshot.changeRequests);

/** M2：检测命令收件箱里是否已有该提案尚未消费完毕的审批指令，防止刷新后重复连发。 */
const pendingDecisionByRequest = computed(() => {
    const map = new Map<string, string>();
    for (const cmd of props.data.snapshot.ownerCommands) {
        if (!cmd.targetEntityId) continue;
        if (cmd.status !== "accepted" && cmd.status !== "routed") continue;
        if (cmd.intent === "approve_change" || cmd.intent === "reject_change" || cmd.intent === "defer_change") {
            map.set(cmd.targetEntityId, cmd.intent === "approve_change" ? "批准" : cmd.intent === "reject_change" ? "拒绝" : "暂缓");
        }
    }
    return map;
});

const KIND_META: Record<string, {label: string; cls: string; feeNote: string}> = {
    agent_primitive_request: {label: "原语申购", cls: "cr-pill-info", feeNote: "主线池 · 合并去重后 0 费"},
    agent_scope_rfc: {label: "范围 RFC", cls: "cr-pill-warning", feeNote: "RFC 恒为 0 费 · 批准后转化"},
    owner_feature: {label: "业务新需求", cls: "cr-pill-accent", feeNote: "动态预留池"},
    owner_core: {label: "核心插单 Tier 0", cls: "cr-pill-danger", feeNote: "动态预留池 · 紧急广播"},
};

const STATUS_LABEL: Record<string, string> = {
    submitted: "已提交待验",
    validating: "已试算待批",
    pending_owner: "待主人定夺",
    approved: "已批准",
    approved_promoted: "已批准待转化",
    applied: "已应用",
    deferred_to_backlog: "已暂缓",
    rejected: "已拒绝",
};

function impactSummary(requestId: string): string {
    const detail = detailById.value.get(requestId);
    if (!detail) return "提交至 Tier 0 公共底座验重，非阻断当前业务战队推进";
    if (detail.kind === "agent_primitive_request") {
        return `目标包 ${detail.primitiveRequestDetail.targetPackage} · 局部兜底：${detail.primitiveRequestDetail.localFallbackStrategy}`;
    }
    if (detail.kind === "agent_scope_rfc") {
        return `建议范围：${detail.scopeRfcDetail.ownerDecisionCard.proposedScope} · 风险：${detail.scopeRfcDetail.ownerDecisionCard.riskSummary}`;
    }
    return detail.description;
}

function estimatedCallsLabel(requestId: string, kind: string): string {
    if (kind === "agent_scope_rfc") return "0 席（RFC 禁止扣费）";
    const detail = detailById.value.get(requestId);
    if (detail?.validationReport) return `${detail.validationReport.estimatedCalls} 席`;
    if (detail?.kind === "agent_primitive_request") return "由审计验重后核定";
    return "待试算";
}

function rowBusy(requestId: string): boolean {
    return Boolean(props.busyRequestId && props.busyRequestId.startsWith(`${requestId}:`));
}

function hasPendingDecision(requestId: string): string | null {
    const receipt = props.receipts[requestId];
    if (receipt?.status === "ok") return "已收件待处理";
    const queuedLabel = pendingDecisionByRequest.value.get(requestId);
    if (queuedLabel) return `已收件（${queuedLabel}），等待 L0 处理`;
    return null;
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
        const tone = receipt.status === "ok" ? "nbdev-ok" : receipt.status === "conflict" ? "nbdev-warn" : "nbdev-danger";
        return {tone, text: receipt.message};
    }
    const pending = hasPendingDecision(cr.requestId);
    if (pending) {
        return {tone: "nbdev-ok", text: pending};
    }
    const gate = getChangeApprovalGate(cr, detailById.value.get(cr.requestId));
    if (!gate.canApprove && gate.reason && !isTerminalChangeStatus(cr.status)) {
        return {tone: "text-[var(--text-secondary)]", text: gate.reason};
    }
    if (!props.canDecide && props.disabledReason) {
        return {tone: "nbdev-warn", text: props.disabledReason};
    }
    return {tone: "text-[var(--text-muted)]", text: ""};
}
</script>

<template>
    <section class="nbdev-surface flex min-w-0 flex-col" aria-label="变更提案与原语申购审批区" data-testid="swarm-change-requests">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] px-4 py-3">
            <div class="flex flex-wrap items-center gap-2">
                <h2 class="nbdev-card-title m-0">变更提案 &amp; 原语申购审批</h2>
                <span class="cr-pill cr-pill-neutral nbdev-num">{{ items.length }} 条</span>
            </div>
            <span v-if="!canDecide && disabledReason" class="text-xs nbdev-warn">{{ disabledReason }}</span>
        </header>

        <div v-if="items.length === 0" class="px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
            暂无待审变更或原语申购
        </div>

        <ul v-else class="m-0 flex list-none flex-col divide-y divide-[var(--divider)] p-0">
            <li
                v-for="cr in items"
                :key="cr.requestId"
                class="flex flex-col gap-2.5 px-4 py-3.5 lg:flex-row lg:items-start lg:justify-between"
                :data-testid="`swarm-cr-${cr.requestId}`"
            >
                <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-mono text-xs font-semibold text-[var(--text-main)]">{{ cr.requestId }}</span>
                        <span class="cr-pill" :class="KIND_META[cr.kind]?.cls ?? 'cr-pill-neutral'">{{ KIND_META[cr.kind]?.label ?? cr.kind }}</span>
                        <span class="cr-pill cr-pill-neutral">{{ STATUS_LABEL[cr.status] ?? cr.status }}</span>
                        <span class="text-[var(--text-2xs)] text-[var(--text-muted)]">{{ KIND_META[cr.kind]?.feeNote }}</span>
                    </div>
                    <p class="m-0 text-sm font-medium text-[var(--text-main)]">{{ cr.title }}</p>
                    <p class="m-0 text-xs text-[var(--text-secondary)]">{{ impactSummary(cr.requestId) }}</p>

                    <div v-if="cr.ownerDecisionCard" class="rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                        <strong class="font-medium text-[var(--text-main)]">决策摘要：</strong>{{ cr.ownerDecisionCard.problem }}（推荐：{{ cr.ownerDecisionCard.recommendedOption }}）
                    </div>

                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">
                        <span>来源 {{ cr.submittedBy }}</span>
                        <span>预计 {{ estimatedCallsLabel(cr.requestId, cr.kind) }}</span>
                        <span :title="`绑定拓扑版本 rev ${cr.baseTopologyRevision} · 摘要 ${cr.payloadDigest}`">rev {{ cr.baseTopologyRevision }}</span>
                        <span>{{ formatShortTime(cr.submittedAt) }}</span>
                    </div>
                </div>

                <!-- M4：列表行使用 secondary/subtle 避免同屏堆叠多颗实心主色按钮；未就绪提案禁用批准并说明原因 -->
                <div class="flex shrink-0 flex-col items-start gap-1.5 lg:items-end">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <Button
                            size="sm"
                            variant="secondary"
                            :disabled="approveGate(cr).disabled"
                            :title="approveGate(cr).reason ?? undefined"
                            :loading="busyRequestId === `${cr.requestId}:approve`"
                            :data-testid="`swarm-cr-approve-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'approve', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            批准
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            :disabled="secondaryGate(cr).disabled"
                            :title="secondaryGate(cr).reason ?? undefined"
                            :loading="busyRequestId === `${cr.requestId}:defer`"
                            :data-testid="`swarm-cr-defer-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'defer', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            暂缓
                        </Button>
                        <Button
                            size="sm"
                            variant="subtle"
                            :disabled="secondaryGate(cr).disabled"
                            :title="secondaryGate(cr).reason ?? undefined"
                            :loading="busyRequestId === `${cr.requestId}:reject`"
                            :data-testid="`swarm-cr-reject-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'reject', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            拒绝
                        </Button>
                    </div>
                    <!-- S5：预挂载 role="status" 区域，状态变化实时播报且不抖动布局 -->
                    <p
                        class="m-0 min-h-4 text-xs nbdev-num"
                        :class="rowStatusNote(cr).tone"
                        role="status"
                        :data-testid="`swarm-cr-receipt-${cr.requestId}`"
                    >
                        {{ rowStatusNote(cr).text }}
                    </p>
                </div>
            </li>
        </ul>
    </section>
</template>

<style scoped>
.cr-pill {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-tag);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.0625rem 0.4rem;
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
}
.cr-pill-neutral { background: var(--bg-subtle); color: var(--text-secondary); }
.cr-pill-info { border-color: var(--status-info-border, var(--divider)); background: var(--status-info-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-info) 82%, var(--text-main)); }
.cr-pill-warning { border-color: var(--status-warning-border, var(--divider)); background: var(--status-warning-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-warning) 82%, var(--text-main)); }
.cr-pill-danger { border-color: var(--status-danger-border, var(--divider)); background: var(--status-danger-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-danger) 82%, var(--text-main)); }
.cr-pill-accent { border-color: color-mix(in srgb, var(--accent-main) 38%, var(--divider)); background: var(--accent-bg); color: var(--accent-text, var(--accent-main)); }
</style>
