<script setup lang="ts">
import {computed, ref, watch} from "vue";
import {
    cleanTeamShortCode,
    COMMAND_INTENT_LABELS,
    COMMAND_STATUS_LABELS,
    formatShortTime,
    resolveNodeVisualTone,
    type SwarmApiStateData,
    type SwarmVisualTone,
} from "../host/swarm.js";

/**
 * R2 贴底居中的唯一纸墨毛玻璃悬浮指挥条（S09 部件）。
 * 契约见同名 .md（受控零件 state:local，耦合度 0）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    targetId: string;
    openPopover: "pulse" | "cr" | "receipts" | "cmdTarget" | null;
    canWrite: boolean;
    disabledReason?: string | null;
    submitting: boolean;
    busyIntent?: string | null;
    draftResetTick: number;
    lastReceipt: {ok: boolean; text: string} | null;
}>();

const emit = defineEmits<{
    "toggle-popover": [name: "receipts" | "cmdTarget"];
    "pick-target": [targetId: string, manualPin: boolean];
    "send-feedback": [payload: {targetNodeId: string | null; message: string}];
    "toggle-global-pause": [];
    "node-pause": [nodeId: string];
    "node-resume": [nodeId: string];
}>();

const draft = ref("");
const showEvents = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);

// M2：仅在宿主确认后端返回 202 后才清空草稿，失败时完整保留
watch(() => props.draftResetTick, () => {
    draft.value = "";
});

const snap = computed(() => props.data.snapshot);
const commands = computed(() => snap.value.ownerCommands);
const events = computed(() => snap.value.recentEvents);

const targetNode = computed(() =>
    props.targetId === "global"
        ? null
        : snap.value.nodes.find((n) => n.nodeId === props.targetId) ?? null,
);

function dotOfTone(tone: SwarmVisualTone): string {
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

function nodeDotClass(node: SwarmApiStateData["snapshot"]["nodes"][number]): string {
    const hasReal = (node.visualEvidence?.latestCaptures ?? []).some(
        (c) => (props.data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
    );
    return dotOfTone(resolveNodeVisualTone(node, snap.value.handoffSlices, hasReal));
}

const targetDotClass = computed(() => {
    if (targetNode.value) return nodeDotClass(targetNode.value);
    return snap.value.lifecyclePhase === "paused" ? "dot-paused" : "dot-running";
});

const targetDisplayLabel = computed(() =>
    targetNode.value ? targetNode.value.nodeId : "全局总调度",
);

const inputPlaceholder = computed(() => {
    if (!props.canWrite) {
        return props.disabledReason ?? "当前为只读或连接异常态，暂不可发送指令";
    }
    return targetNode.value
        ? `给 ${targetNode.value.nodeId} 留指令（Enter 发送 · ⌘K）`
        : "给全局总调度留指令（Enter 发送 · ⌘K）";
});

const isTargetPaused = computed(() =>
    targetNode.value
        ? targetNode.value.executionStatus === "paused"
        : snap.value.lifecyclePhase === "paused",
);

const isTargetMerged = computed(() =>
    Boolean(targetNode.value && (targetNode.value.integrationStatus === "merged" || targetNode.value.executionStatus === "completed")),
);

const pauseButtonDisabled = computed(() =>
    !props.canWrite || props.submitting || Boolean(props.busyIntent) || isTargetMerged.value,
);

const pauseButtonTitle = computed(() => {
    if (!props.canWrite) return props.disabledReason ?? "当前不可操作";
    if (isTargetMerged.value) return "该节点已合入或已完成，无需暂停";
    return targetNode.value ? "暂停或恢复该代理" : "暂停或恢复全局席位调度";
});

const pauseButtonText = computed(() => {
    if (targetNode.value) {
        return isTargetPaused.value ? "恢复代理" : "暂停代理";
    }
    return isTargetPaused.value ? "恢复调度" : "暂停调度";
});

function submitFeedback(): void {
    const text = draft.value.trim();
    if (!text || !props.canWrite || props.submitting) return;
    emit("send-feedback", {
        targetNodeId: targetNode.value ? targetNode.value.nodeId : null,
        message: text,
    });
}

function onInputKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        submitFeedback();
    }
}

function onPauseClick(): void {
    if (pauseButtonDisabled.value) return;
    if (targetNode.value) {
        if (isTargetPaused.value) emit("node-resume", targetNode.value.nodeId);
        else emit("node-pause", targetNode.value.nodeId);
    } else {
        emit("toggle-global-pause");
    }
}

function focusInput(): void {
    inputRef.value?.focus({preventScroll: true});
}

function blurInput(): void {
    inputRef.value?.blur();
}

function isInputFocused(): boolean {
    return typeof document !== "undefined" && document.activeElement === inputRef.value;
}

defineExpose({focusInput, blurInput, isInputFocused});
</script>

<template>
    <aside class="command-dock" aria-label="蜂群指挥条" data-testid="swarm-command-inbox">
        <!-- 向上展开 A：最近指令记录与回执 -->
        <div
            id="swarm-popover-receipts"
            class="upward-popover glass-popover left-0 right-0 p-3.5"
            :data-open="openPopover === 'receipts'"
            aria-label="最近指令记录与回执"
            data-testid="swarm-popover-receipts"
            @click.stop
        >
            <div class="mb-2 flex items-center justify-between gap-2">
                <span class="text-[12.5px] font-semibold text-[var(--text-main)]">最近指令与收件回执</span>
                <div class="flex items-center gap-2.5">
                    <button
                        v-if="events.length > 0"
                        type="button"
                        class="nbdev-hit cursor-pointer border-0 bg-transparent p-0 text-[11.5px] text-[var(--accent-text)] hover:underline"
                        :aria-expanded="showEvents"
                        @click="showEvents = !showEvents"
                    >
                        {{ showEvents ? "收起审计流水" : `审计流水 (${events.length})` }}
                    </button>
                    <span class="tabular text-[11.5px] text-[var(--text-muted)]">{{ commands.length }} 条记录</span>
                </div>
            </div>

            <div v-if="commands.length === 0" class="py-4 text-center text-[12px] text-[var(--text-secondary)]">
                暂无已提交的主人指令记录
            </div>

            <div v-else class="nb-scroll relative max-h-[210px] space-y-1.5 overflow-y-auto px-0.5 py-0.5" data-testid="swarm-command-list">
                <div
                    v-for="cmd in commands"
                    :key="cmd.commandId"
                    class="rounded-[var(--radius-button-md)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-3 py-2 text-[12px]"
                    :data-testid="`swarm-cmd-${cmd.commandId}`"
                >
                    <div class="flex items-center justify-between gap-2 text-[11px]">
                        <span class="font-medium text-[var(--text-main)]">
                            {{ COMMAND_INTENT_LABELS[cmd.intent] ?? cmd.intent }} · 发往 {{ cmd.targetNodeId ?? "全局总调度" }}
                        </span>
                        <span
                            class="tabular"
                            :class="COMMAND_STATUS_LABELS[cmd.status].tone === 'danger' ? 'text-[var(--status-danger)]' : COMMAND_STATUS_LABELS[cmd.status].tone === 'warning' ? 'text-[var(--status-warning)]' : 'text-[var(--status-success)]'"
                            :title="`指令编号：${cmd.commandId}`"
                        >
                            {{ COMMAND_STATUS_LABELS[cmd.status].label }} · {{ formatShortTime(cmd.receivedAt) }}
                        </span>
                    </div>
                    <div class="mt-0.5 text-[var(--text-secondary)]">{{ cmd.message }}</div>
                    <div v-if="cmd.reason" class="mt-0.5 text-[11px] text-[var(--text-muted)]">{{ cmd.reason }}</div>
                </div>
            </div>

            <div v-if="showEvents && events.length > 0" class="mt-2.5 border-t border-[var(--divider)] pt-2">
                <ul class="nb-scroll relative m-0 flex max-h-36 list-none flex-col gap-1 overflow-y-auto p-0 font-mono text-[11px]">
                    <li v-for="ev in events" :key="ev.eventId" class="flex items-baseline gap-2 text-[var(--text-secondary)]">
                        <span class="tabular shrink-0 text-[var(--text-muted)]">#{{ ev.eventId }} {{ formatShortTime(ev.at) }}</span>
                        <span class="shrink-0 text-[var(--text-muted)]">[{{ ev.category }}]</span>
                        <span class="min-w-0 flex-1 text-[var(--text-main)]">{{ ev.message }}</span>
                    </li>
                </ul>
            </div>
        </div>

        <!-- 向上展开 B：发送对象切换菜单 -->
        <div
            id="swarm-popover-cmd-target"
            class="upward-popover upward-popover-left glass-popover left-0 w-[304px] p-1.5"
            :data-open="openPopover === 'cmdTarget'"
            role="menu"
            aria-label="切换指令发送对象"
            data-testid="swarm-popover-cmd-target"
            @click.stop
        >
            <div class="nb-scroll relative max-h-[280px] space-y-0.5 overflow-y-auto">
                <button
                    type="button"
                    role="menuitem"
                    class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] border-0 px-2.5 py-1.5 text-left text-[12.5px]"
                    :class="targetId === 'global' ? 'bg-[var(--accent-bg)] font-medium text-[var(--text-main)]' : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'"
                    @click="emit('pick-target', 'global', false)"
                >
                    <span class="flex items-center gap-2">
                        <span class="status-dot dot-running" aria-hidden="true" />
                        <span>全局总调度</span>
                    </span>
                    <span class="text-[11px] text-[var(--text-muted)]">广播或排程调整</span>
                </button>

                <button
                    v-for="n in snap.nodes"
                    :key="n.nodeId"
                    type="button"
                    role="menuitem"
                    class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] border-0 px-2.5 py-1.5 text-left text-[12.5px]"
                    :class="targetId === n.nodeId ? 'bg-[var(--accent-bg)] font-medium text-[var(--text-main)]' : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'"
                    @click="emit('pick-target', n.nodeId, true)"
                >
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="status-dot" :class="nodeDotClass(n)" aria-hidden="true" />
                        <span class="truncate">{{ n.nodeId }} · {{ n.title }}</span>
                    </span>
                    <span class="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">{{ cleanTeamShortCode(n.parentTeamId) }}</span>
                </button>
            </div>
        </div>

        <!-- 贴底唯一毛玻璃指挥条本体 -->
        <div class="command-bar">
            <div class="flex shrink-0 items-center gap-1">
                <button
                    type="button"
                    class="nb-btn nb-btn-paper nb-btn-sm max-w-[186px] px-2.5"
                    :aria-expanded="openPopover === 'cmdTarget'"
                    aria-controls="swarm-popover-cmd-target"
                    title="切换指令接收对象"
                    data-testid="swarm-cmd-target-btn"
                    @click.stop="emit('toggle-popover', 'cmdTarget')"
                >
                    <span class="status-dot" :class="targetDotClass" aria-hidden="true" />
                    <span class="truncate">{{ targetDisplayLabel }}</span>
                    <span class="i-lucide-chevron-up size-3 text-[var(--text-muted)]" aria-hidden="true" />
                </button>

                <button
                    v-if="targetNode"
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-sm px-2"
                    title="一键切回全局总调度"
                    data-testid="swarm-cmd-reset-global"
                    @click="emit('pick-target', 'global', false)"
                >
                    <span>切回全局</span>
                </button>
            </div>

            <div class="flex min-w-0 flex-1 items-center">
                <input
                    ref="inputRef"
                    v-model="draft"
                    type="text"
                    autocomplete="off"
                    :disabled="!canWrite"
                    :placeholder="inputPlaceholder"
                    aria-label="输入蜂群指令"
                    class="w-full bg-transparent px-2 py-1 text-[13px] text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    data-testid="swarm-feedback-input"
                    @keydown="onInputKeydown"
                />
                <span
                    class="tabular inline-receipt shrink-0 px-1.5 text-[11.5px] font-medium"
                    :class="lastReceipt ? (lastReceipt.ok ? 'text-[var(--status-success)] opacity-100' : 'text-[var(--status-danger)] opacity-100') : 'opacity-0'"
                    role="status"
                    data-testid="swarm-inbox-receipt"
                >
                    {{ lastReceipt ? lastReceipt.text : "" }}
                </span>
            </div>

            <div class="flex shrink-0 items-center gap-1">
                <button
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-sm"
                    :disabled="pauseButtonDisabled"
                    :title="pauseButtonTitle"
                    data-testid="swarm-global-pause-btn"
                    @click="onPauseClick"
                >
                    <span :class="isTargetPaused ? 'i-lucide-play' : 'i-lucide-pause'" class="size-3" aria-hidden="true" />
                    <span class="hide-below-720">{{ pauseButtonText }}</span>
                </button>

                <button
                    type="button"
                    class="nb-btn nb-btn-quiet nb-btn-sm tabular"
                    :aria-expanded="openPopover === 'receipts'"
                    aria-controls="swarm-popover-receipts"
                    title="展开最近指令记录与回执"
                    data-testid="swarm-receipts-btn"
                    @click.stop="emit('toggle-popover', 'receipts')"
                >
                    <span class="i-lucide-inbox size-3.5" aria-hidden="true" />
                    <span>回执</span>
                    <span class="inline-flex min-w-3.5 justify-center text-[11.5px] text-[var(--text-muted)]">
                        {{ commands.length }}
                    </span>
                </button>

                <button
                    type="button"
                    class="nb-btn nb-btn-paper nb-btn-sm px-2.5"
                    :disabled="!canWrite || !draft.trim() || submitting"
                    :title="!canWrite ? (disabledReason ?? '当前不可发送') : '发送指令（Enter）'"
                    aria-label="发送指令"
                    data-testid="swarm-feedback-submit"
                    @click="submitFeedback"
                >
                    <span class="i-lucide-corner-down-left size-3" aria-hidden="true" />
                    <span>{{ submitting ? "发送中…" : "发送" }}</span>
                </button>
            </div>
        </div>
    </aside>
</template>

<style scoped>
.tabular {
    font-variant-numeric: tabular-nums;
}
.nb-scroll {
    position: relative;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 24%, transparent) transparent;
}

.command-dock {
    position: fixed;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    z-index: 46;
    width: min(820px, calc(100vw - 28px));
}

.command-bar {
    height: 46px;
    padding: 0 7px;
    border-radius: var(--radius-dialog);
    background-color: var(--glass-bg, color-mix(in srgb, var(--bg-panel) 84%, transparent));
    backdrop-filter: var(--overlay-blur, blur(8px));
    -webkit-backdrop-filter: var(--overlay-blur, blur(8px));
    box-shadow:
        0 0 0 1px var(--glass-border, color-mix(in srgb, var(--text-main) 10%, transparent)),
        var(--glass-rim, none),
        var(--shadow-float);
    display: flex;
    align-items: center;
    gap: 7px;
}

.glass-popover {
    background-color: var(--overlay-surface, color-mix(in srgb, var(--bg-panel) 86%, transparent));
    backdrop-filter: var(--overlay-blur, blur(8px));
    -webkit-backdrop-filter: var(--overlay-blur, blur(8px));
    border-radius: var(--radius-dialog);
    box-shadow: var(--glass-rim, none), var(--elevation-popover);
}

.upward-popover {
    position: absolute;
    bottom: calc(100% + 9px);
    transform-origin: bottom center;
    opacity: 1;
    transform: translateY(0) scale(1);
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}
.upward-popover-left {
    transform-origin: bottom left;
}
.upward-popover[data-open="false"] {
    opacity: 0;
    transform: translateY(6px) scale(0.97);
    pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
    .upward-popover,
    .upward-popover[data-open="false"] {
        transform: none;
    }
}

.inline-receipt {
    max-width: 210px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nb-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    border-radius: var(--radius-button-sm);
    border: 1px solid transparent;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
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
.dot-running { background-color: var(--status-info); box-shadow: 0 0 0 2px var(--status-info-bg); }
.dot-review { background-color: var(--status-warning); box-shadow: 0 0 0 2px var(--status-warning-bg); }
.dot-decision { background-color: var(--status-warning); }
.dot-merged { background-color: var(--status-success); }
.dot-paused { background-color: var(--status-danger); }
.dot-standby { background-color: var(--text-muted); opacity: 0.65; }
.dot-external { background-color: transparent; border: 1.5px solid var(--status-info); }

@media (max-width: 720px) {
    .hide-below-720 {
        display: none !important;
    }
}
</style>
