<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {SwarmChangeRequest} from "../../swarm/types.js";
import {formatShortTime, type SwarmApiStateData} from "../host/swarm.js";

export type ChangeDecisionReceipt = {
    status: "ok" | "conflict" | "error";
    httpStatus: number;
    message: string;
};

/** 变更提案与原语申购审批区。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    canDecide: boolean;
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

function isTerminal(status: string): boolean {
    return status === "applied" || status === "rejected" || status === "approved_promoted";
}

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
</script>

<template>
    <section class="nbdev-surface flex min-w-0 flex-col" aria-label="变更提案与原语申购审批区" data-testid="swarm-change-requests">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] px-4 py-3">
            <div class="flex flex-wrap items-center gap-2">
                <h2 class="nbdev-card-title m-0">变更提案 &amp; 原语申购审批</h2>
                <span class="cr-pill cr-pill-neutral nbdev-num">{{ items.length }} 条</span>
            </div>
            <span class="text-xs text-[var(--text-secondary)]">审批自动绑定当前拓扑版本与载荷摘要，过期变更回 409</span>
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
                        <span>rev {{ cr.baseTopologyRevision }}</span>
                        <span :title="cr.payloadDigest">摘要 {{ cr.payloadDigest.slice(0, 18) }}…</span>
                        <span>{{ formatShortTime(cr.submittedAt) }}</span>
                    </div>
                </div>

                <div class="flex shrink-0 flex-col items-start gap-1.5 lg:items-end">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <Button
                            size="sm"
                            variant="primary"
                            :disabled="!canDecide || isTerminal(cr.status)"
                            :loading="busyRequestId === `${cr.requestId}:approve`"
                            :data-testid="`swarm-cr-approve-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'approve', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            批准
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            :disabled="!canDecide || isTerminal(cr.status)"
                            :loading="busyRequestId === `${cr.requestId}:defer`"
                            :data-testid="`swarm-cr-defer-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'defer', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            暂缓
                        </Button>
                        <Button
                            size="sm"
                            variant="subtle"
                            :disabled="!canDecide || isTerminal(cr.status)"
                            :loading="busyRequestId === `${cr.requestId}:reject`"
                            :data-testid="`swarm-cr-reject-${cr.requestId}`"
                            @click="emit('decide', {requestId: cr.requestId, action: 'reject', baseTopologyRevision: cr.baseTopologyRevision, payloadDigest: cr.payloadDigest, title: cr.title})"
                        >
                            拒绝
                        </Button>
                    </div>
                    <p
                        v-if="receipts[cr.requestId]"
                        class="m-0 text-xs nbdev-num"
                        :class="receipts[cr.requestId]!.status === 'ok' ? 'nbdev-ok' : receipts[cr.requestId]!.status === 'conflict' ? 'nbdev-warn' : 'nbdev-danger'"
                        role="status"
                        :data-testid="`swarm-cr-receipt-${cr.requestId}`"
                    >
                        HTTP {{ receipts[cr.requestId]!.httpStatus }} · {{ receipts[cr.requestId]!.message }}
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
