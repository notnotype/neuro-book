<script setup lang="ts">
import {Button, Textarea, ViewSwitch, type ViewSwitchOption, type ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {
    COMMAND_INTENT_LABELS,
    COMMAND_STATUS_LABELS,
    formatShortTime,
    type SwarmApiStateData,
} from "../host/swarm.js";

/** 主人随时插嘴与命令收件箱。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    selectedNodeId: string | null;
    canWrite: boolean;
    disabledReason?: string | null;
    submitting: boolean;
    busyIntent?: string | null;
    draftResetTick: number;
    lastReceipt: {ok: boolean; text: string} | null;
}>();

const emit = defineEmits<{
    "send-feedback": [payload: {targetNodeId: string | null; message: string}];
    "node-pause": [nodeId: string];
    "node-resume": [nodeId: string];
}>();

const scope = ref<"node" | "global">("node");
const draft = ref("");
const showEvents = ref(false);

// M2：仅在宿主确认后端返回 202 成功后才清空草稿，失败时完整保留草稿
watch(() => props.draftResetTick, () => {
    draft.value = "";
});

// S5：固定标签文案「当前节点」，切换节点时开关条宽度零跳变
const scopeOptions = computed<ViewSwitchOption[]>(() => [
    {
        value: "node",
        label: "当前节点",
        iconClass: "i-lucide-crosshair",
        disabled: !props.selectedNodeId,
    },
    {
        value: "global",
        label: "全局 L0",
        iconClass: "i-lucide-globe",
    },
]);

function onScopeChange(value: ViewSwitchValue): void {
    if (value === "node" || value === "global") scope.value = value;
}

const effectiveTarget = computed(() => (scope.value === "node" && props.selectedNodeId ? props.selectedNodeId : null));
const selectedNode = computed(() => (props.selectedNodeId ? props.data.snapshot.nodes.find((n) => n.nodeId === props.selectedNodeId) ?? null : null));
const commands = computed(() => props.data.snapshot.ownerCommands);
const events = computed(() => props.data.snapshot.recentEvents);

const nodeActionLoading = computed(() =>
    Boolean(selectedNode.value && (
        props.busyIntent === `node-pause:${selectedNode.value.nodeId}`
        || props.busyIntent === `node-resume:${selectedNode.value.nodeId}`
    )),
);

const nodeActionDisabledReason = computed(() => {
    if (!props.canWrite) return props.disabledReason ?? "连接异常或只读态，暂不可操作";
    if (props.submitting || props.busyIntent) return "已有指令正在提交";
    return null;
});

function submitFeedback(): void {
    const text = draft.value.trim();
    if (!text || !props.canWrite || props.submitting) return;
    emit("send-feedback", {targetNodeId: effectiveTarget.value, message: text});
}

function onKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        submitFeedback();
    }
}
</script>

<template>
    <section class="nbdev-surface flex min-w-0 flex-col" aria-label="主人随时插嘴与命令收件箱" data-testid="swarm-command-inbox">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] px-4 py-3">
            <div class="flex flex-wrap items-center gap-2">
                <h2 class="nbdev-card-title m-0">主人随时插嘴 &amp; 命令收件箱</h2>
                <span class="inbox-pill inbox-pill-neutral nbdev-num">{{ commands.length }} 条</span>
            </div>
            <ViewSwitch
                :model-value="effectiveTarget ? 'node' : 'global'"
                :options="scopeOptions"
                size="sm"
                aria-label="选择留言目标"
                @update:model-value="onScopeChange"
            />
        </header>

        <!-- 插嘴表单 -->
        <div class="flex flex-col gap-2.5 border-b border-[var(--divider)] p-4">
            <Textarea
                v-model="draft"
                :rows="2"
                :disabled="!canWrite"
                :placeholder="effectiveTarget ? `给 ${effectiveTarget} 留一句话（如首审重点、样式微调要求；Ctrl/⌘ + Enter 发送）` : '给 L0 总主管留一句话（调度优先级、资源配额策略等；Ctrl/⌘ + Enter 发送）'"
                aria-label="输入主人指令"
                data-testid="swarm-feedback-input"
                @keydown="onKeydown"
            />
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="primary"
                        :disabled="!canWrite || !draft.trim() || submitting"
                        :loading="submitting"
                        :title="!canWrite ? (disabledReason ?? '当前不可提交') : undefined"
                        data-testid="swarm-feedback-submit"
                        @click="submitFeedback"
                    >
                        <span class="i-lucide-send size-3.5" aria-hidden="true" />
                        发送指令
                    </Button>
                    <Button
                        v-if="selectedNode"
                        size="sm"
                        variant="secondary"
                        :disabled="!canWrite || submitting || Boolean(busyIntent)"
                        :loading="nodeActionLoading"
                        :title="nodeActionDisabledReason ?? undefined"
                        data-testid="swarm-inbox-node-pause-btn"
                        @click="selectedNode.executionStatus === 'paused' ? emit('node-resume', selectedNode.nodeId) : emit('node-pause', selectedNode.nodeId)"
                    >
                        {{ selectedNode.executionStatus === "paused" ? `恢复 ${selectedNode.nodeId}` : `暂停 ${selectedNode.nodeId}` }}
                    </Button>
                </div>
                <p
                    class="m-0 min-h-5 text-xs nbdev-num"
                    :class="lastReceipt ? (lastReceipt.ok ? 'nbdev-ok' : 'nbdev-danger') : !canWrite ? 'nbdev-warn' : 'text-[var(--text-muted)]'"
                    role="status"
                    data-testid="swarm-inbox-receipt"
                >
                    <template v-if="lastReceipt">{{ lastReceipt.text }}</template>
                    <template v-else-if="!canWrite">{{ disabledReason ?? "只读或连接异常，暂不可写入" }}</template>
                </p>
            </div>
        </div>

        <!-- 最近命令回执列表 -->
        <div class="flex flex-col gap-2 p-4">
            <div class="flex items-center justify-between gap-2">
                <h3 class="m-0 text-xs font-semibold text-[var(--text-main)]">最近命令回执</h3>
                <button
                    v-if="events.length > 0"
                    type="button"
                    class="nbdev-hit text-xs nbdev-accent hover:underline"
                    :aria-expanded="showEvents"
                    @click="showEvents = !showEvents"
                >
                    {{ showEvents ? "收起审计流水" : `查看审计流水（${events.length}）` }}
                </button>
            </div>

            <p v-if="commands.length === 0" class="m-0 py-3 text-xs text-[var(--text-secondary)]">
                暂无已提交的主人命令。
            </p>

            <ul v-else class="m-0 flex list-none flex-col divide-y divide-[var(--divider)] p-0" data-testid="swarm-command-list">
                <li
                    v-for="cmd in commands"
                    :key="cmd.commandId"
                    class="flex flex-col gap-1 py-2.5 text-xs sm:flex-row sm:items-start sm:justify-between"
                    :data-testid="`swarm-cmd-${cmd.commandId}`"
                >
                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="inbox-pill" :class="`inbox-pill-${COMMAND_STATUS_LABELS[cmd.status].tone}`">
                                {{ COMMAND_STATUS_LABELS[cmd.status].label }}
                            </span>
                            <span class="font-medium text-[var(--text-main)]">{{ COMMAND_INTENT_LABELS[cmd.intent] ?? cmd.intent }}</span>
                            <span class="inbox-pill inbox-pill-neutral font-mono">{{ cmd.targetNodeId ?? "全局 L0" }}</span>
                            <span v-if="cmd.targetEntityId" class="font-mono text-[var(--text-2xs)] text-[var(--text-muted)]">{{ cmd.targetEntityId }}</span>
                        </div>
                        <p class="m-0 text-[var(--text-main)]">{{ cmd.message }}</p>
                        <p v-if="cmd.reason" class="m-0 text-[var(--text-2xs)] text-[var(--text-secondary)]">说明：{{ cmd.reason }}</p>
                    </div>
                    <div class="flex shrink-0 flex-col items-start gap-0.5 font-mono text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num sm:items-end">
                        <span :title="`指令编号：${cmd.commandId}`">{{ formatShortTime(cmd.receivedAt) }}</span>
                    </div>
                </li>
            </ul>

            <!-- 可选展开：账本审计事件流水 -->
            <div v-if="showEvents && events.length > 0" class="mt-2 border-t border-[var(--divider)] pt-3">
                <ul class="relative m-0 flex max-h-48 list-none flex-col gap-1 overflow-y-auto p-0 text-[var(--text-2xs)] font-mono">
                    <li v-for="ev in events" :key="ev.eventId" class="flex items-baseline gap-2 text-[var(--text-secondary)]">
                        <span class="shrink-0 text-[var(--text-muted)] nbdev-num">#{{ ev.eventId }} {{ formatShortTime(ev.at) }}</span>
                        <span class="shrink-0 text-[var(--text-muted)]">[{{ ev.category }}]</span>
                        <span class="min-w-0 flex-1 text-[var(--text-main)]">{{ ev.message }}</span>
                    </li>
                </ul>
            </div>
        </div>
    </section>
</template>

<style scoped>
.inbox-pill {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-tag);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.0625rem 0.375rem;
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
}
.inbox-pill-neutral { background: var(--bg-subtle); color: var(--text-secondary); }
.inbox-pill-info { border-color: var(--status-info-border, var(--divider)); background: var(--status-info-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-info) 82%, var(--text-main)); }
.inbox-pill-success { border-color: var(--status-success-border, var(--divider)); background: var(--status-success-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-success) 82%, var(--text-main)); }
.inbox-pill-warning { border-color: var(--status-warning-border, var(--divider)); background: var(--status-warning-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-warning) 82%, var(--text-main)); }
.inbox-pill-danger { border-color: var(--status-danger-border, var(--divider)); background: var(--status-danger-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-danger) 82%, var(--text-main)); }
</style>
