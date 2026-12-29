<script setup lang="ts">
/**
 * Bot 聊天里的批活折叠条（见同名 `.md`）：同一轮连续派出的子代理调用合成一条，原地更新进度并承接完成后折叠的回执，点开进委托单详情。
 */
import {computed, inject, ref} from "vue";
import {useText} from "@notnotype/nb-ui/text-port";
import {formatDisplayAddress, humanizeToolAction, type AgentConversationContext, type AgentLocale, type AgentViewAction, type MessageView, type ToolCallView} from "@notnotype/nb-agent-ui";

import {extractReceiptSummaryLine, parseReceiptSections} from "../receipt-parse";
import {cardModel, duration, type CardModel, type CardState} from "../subagent-card";
import {subagentStoreKey, toolActionKey} from "../subagent-store";
import {useAgentPageText} from "../text";

defineOptions({name: "SubagentBatchCard"});

const props = defineProps<{calls: readonly ToolCallView[]; ctx: AgentConversationContext; services?: unknown; locale?: string}>();
const emit = defineEmits<{action: [action: AgentViewAction]}>();

const t = useAgentPageText();
const store = inject(subagentStoreKey, null);
const actionOf = inject(toolActionKey, null);
const port = useText();
const open = ref(false);

interface BatchRow {
    readonly key: string;
    readonly model: CardModel;
    readonly receiptLine: string | null;
}

/** 从已折叠的后台任务回执里按 jobId 提取给人看的摘要行（跳过护栏与纯状态行、优先报错说明），并入批活行（conversation.md 输出 83）。 */
function receiptLinesByJob(messages: readonly MessageView[]): ReadonlyMap<string, string> {
    const lines = new Map<string, string>();
    for (const message of messages) {
        if (message.kind !== "system" || message.source !== "custom" || message.hiddenInTurns !== true) continue;
        for (const section of parseReceiptSections(message.text)) {
            const line = extractReceiptSummaryLine(section.body);
            if (section.jobId !== "" && line !== null) lines.set(section.jobId, line);
        }
    }
    return lines;
}

const receiptLines = computed(() => receiptLinesByJob(props.ctx.messages));

const rows = computed<readonly BatchRow[]>(() => {
    const tree = store?.data.value.tree ?? new Map();
    const idle = props.ctx.run.status === "idle";
    const byChild = new Map<string, BatchRow>();
    const ordered: BatchRow[] = [];
    for (const call of props.calls) {
        const model = cardModel(call, tree, props.ctx.messages, idle);
        const details = (call.result?.details ?? {}) as {readonly jobId?: string};
        const receiptLine = typeof details.jobId === "string" ? (receiptLines.value.get(details.jobId) ?? null) : null;
        const row: BatchRow = {key: model.childId ?? call.id, model, receiptLine};
        if (model.childId !== null) {
            const index = ordered.findIndex((entry) => entry.key === model.childId);
            if (index >= 0) ordered[index] = row;
            else ordered.push(row);
            byChild.set(model.childId, row);
        } else {
            ordered.push(row);
        }
    }
    return ordered;
});

const isRunning = (state: CardState): boolean => state === "running" || state === "preparing" || state === "question";
/** 只算真在等用户处理的事项；子代理问父 Agent（`question`）归在做，不计进“等你”（与 `dispatch.ts` 同口径）。 */
const isWaiting = (state: CardState): boolean => state === "waiting";
const isFailed = (state: CardState): boolean => state === "failed" || state === "dispatch-failed" || state === "denied" || state === "invalid";
const isDone = (state: CardState): boolean => state === "done";

const counts = computed(() => {
    let waiting = 0;
    let running = 0;
    let failed = 0;
    let stopped = 0;
    let interrupted = 0;
    let unknown = 0;
    let done = 0;
    for (const row of rows.value) {
        const {state} = row.model;
        if (isWaiting(state)) waiting += 1;
        else if (isRunning(state)) running += 1;
        else if (isFailed(state)) failed += 1;
        else if (state === "aborted") stopped += 1;
        else if (state === "interrupted") interrupted += 1;
        else if (state === "unknown") unknown += 1;
        else if (isDone(state)) done += 1;
    }
    return {waiting, running, failed, stopped, interrupted, unknown, done};
});

const batchTone = computed<"running" | "waiting" | "failed" | "muted" | "done">(() => {
    if (counts.value.running > 0) return "running";
    if (counts.value.waiting > 0) return "waiting";
    if (counts.value.failed > 0) return "failed";
    if (counts.value.stopped > 0 || counts.value.interrupted > 0 || counts.value.unknown > 0) return "muted";
    return "done";
});

const heading = computed(() => {
    const first = rows.value[0];
    if (rows.value.length === 1 && first !== undefined && first.model.name !== "") {
        return t("conversation.subagent.batchSingle", {name: first.model.name});
    }
    return t("conversation.subagent.batchTitle", {count: rows.value.length});
});

const summary = computed(() => {
    const parts: string[] = [];
    if (counts.value.waiting > 0) parts.push(t("conversation.subagent.batchWaiting", {count: counts.value.waiting}));
    if (counts.value.running > 0) parts.push(t("conversation.subagent.batchRunning", {count: counts.value.running}));
    if (counts.value.failed > 0) parts.push(t("conversation.subagent.batchFailed", {count: counts.value.failed}));
    if (counts.value.stopped > 0) parts.push(t("conversation.subagent.batchStopped", {count: counts.value.stopped}));
    if (counts.value.interrupted > 0) parts.push(t("conversation.subagent.batchInterrupted", {count: counts.value.interrupted}));
    if (counts.value.unknown > 0) parts.push(t("conversation.subagent.batchUnknown", {count: counts.value.unknown}));
    if (counts.value.done > 0 && (parts.length === 0 || counts.value.done < rows.value.length)) {
        parts.push(t("conversation.subagent.batchDone", {count: counts.value.done}));
    }
    return parts.join(" · ");
});

const action = (tool: string, toolId?: string): string => {
    const label = actionOf?.(tool, toolId) ?? null;
    if (label !== null) return port.t(label);
    const loc: AgentLocale = props.locale === "en-US" ? "en-US" : "zh-CN";
    return humanizeToolAction(toolId, tool, loc);
};

function rowDetail(row: BatchRow): string {
    const {model, receiptLine} = row;
    switch (model.state) {
        case "preparing": return t("conversation.subagent.preparing");
        case "dispatch-failed": return t("conversation.subagent.dispatchFailed", {code: model.code ?? ""});
        case "denied": return t("conversation.subagent.denied");
        case "invalid": return t("conversation.subagent.invalid");
        case "running": {
            const step = model.step;
            if (step !== undefined) {
                const target = step.target === undefined ? "" : formatDisplayAddress(step.target);
                return target === "" ? action(step.tool, step.toolId) : `${action(step.tool, step.toolId)} ${target}`;
            }
            return t(model.thinking === true ? "conversation.subagent.thinking" : "conversation.subagent.starting");
        }
        case "waiting": {
            const waiting = model.waitingFor;
            if (waiting?.kind === "approval") return t("conversation.subagent.waitingApproval", {tool: action(waiting.tool, waiting.toolId)});
            if (waiting?.kind === "question") return t("conversation.subagent.waitingAnswer", {text: waiting.text});
            if (waiting?.kind === "mode-switch") return t("conversation.subagent.waitingMode");
            return t("conversation.subagent.waiting");
        }
        case "question": return t("conversation.subagent.question", {text: model.line});
        case "done": return model.line !== "" ? model.line : receiptLine ?? t("conversation.subagent.done");
        case "failed": {
            const detail = model.line !== "" ? model.line : receiptLine;
            return detail === null ? t("conversation.subagent.failedNoLine") : t("conversation.subagent.failed", {line: detail});
        }
        case "aborted": return t("conversation.subagent.aborted");
        case "interrupted": return t("conversation.subagent.interrupted");
        case "unknown": return t("conversation.subagent.unknown");
    }
}

function rowDetailTitle(row: BatchRow): string | undefined {
    if (row.model.state === "running") {
        const rawTarget = row.model.step?.rawTarget;
        const shownTarget = row.model.step?.target;
        if (rawTarget !== undefined && rawTarget !== "" && rawTarget !== shownTarget) return rawTarget;
    }
    return undefined;
}

function rowDotTone(state: CardState): "waiting" | "failed" | "muted" | "done" {
    if (isWaiting(state)) return "waiting";
    if (isFailed(state)) return "failed";
    if (isDone(state)) return "done";
    return "muted";
}

function rowTag(row: BatchRow): {readonly text: string; readonly tone: "wait" | "run" | "fail" | "muted" | "done"} {
    const {state, startedAt} = row.model;
    switch (state) {
        case "waiting": return {text: t("conversation.subagent.waiting"), tone: "wait"};
        case "question": return {text: t("conversation.subagent.questionTag"), tone: "run"};
        case "running":
        case "preparing": {
            const elapsed = startedAt !== undefined ? duration((store?.now.value ?? props.ctx.now) - startedAt) : "";
            return {text: elapsed === "" ? t("conversation.subagent.running") : elapsed, tone: "run"};
        }
        case "failed":
        case "dispatch-failed":
        case "denied":
        case "invalid":
            return {text: t("conversation.subagent.failedNoLine"), tone: "fail"};
        case "aborted": return {text: t("conversation.subagent.aborted"), tone: "muted"};
        case "interrupted": return {text: t("conversation.subagent.interruptedTag"), tone: "muted"};
        case "unknown": return {text: t("conversation.subagent.unknown"), tone: "muted"};
        case "done": return {text: t("conversation.subagent.done"), tone: "done"};
    }
}

function openDetail(row: BatchRow): void {
    if (row.model.childId === null) return;
    emit("action", {type: "work.show", id: row.model.childId});
}
</script>

<template>
    <div class="sb-batch" :data-tone="batchTone" data-subagent-batch>
        <button
            type="button"
            class="sb-batch__trigger nb-ui-focus-ring-inset"
            :aria-expanded="open"
            data-subagent-batch-trigger
            @click="open = !open"
        >
            <span v-if="batchTone === 'running'" class="sb-batch__spin" aria-hidden="true" />
            <span v-else class="sb-batch__dot" :data-tone="batchTone" aria-hidden="true" />
            <span class="sb-batch__title">{{ heading }}</span>
            <span v-if="summary !== ''" class="sb-batch__meta" data-subagent-batch-summary>{{ summary }}</span>
            <span class="i-lucide-chevron-right sb-batch__chev" :class="{'is-open': open}" aria-hidden="true" />
        </button>
        <div class="sb-batch__collapse" :class="{'is-open': open}" :inert="!open">
            <div class="sb-batch__collapse-inner">
                <div class="sb-batch__list" data-subagent-batch-list>
                    <button
                        v-for="row in rows"
                        :key="row.key"
                        type="button"
                        class="sb-batch__item nb-ui-focus-ring-inset"
                        :disabled="row.model.childId === null"
                        :title="row.model.childId === null ? undefined : t('conversation.subagent.batchOpenDetail')"
                        :data-subagent-batch-item="row.key"
                        @click="openDetail(row)"
                    >
                        <span v-if="isRunning(row.model.state)" class="sb-batch__spin" aria-hidden="true" />
                        <span v-else class="sb-batch__dot" :data-tone="rowDotTone(row.model.state)" aria-hidden="true" />
                        <span class="sb-batch__item-main">
                            <span class="sb-batch__item-name">{{ row.model.name }}</span>
                            <span class="sb-batch__item-sep" aria-hidden="true">·</span>
                            <span class="sb-batch__item-line" :title="rowDetailTitle(row)">{{ rowDetail(row) }}</span>
                        </span>
                        <span class="sb-batch__item-tag" :data-tone="rowTag(row).tone">{{ rowTag(row).text }}</span>
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
/* 100% 占满所在正文内容列，与正文、托盘、输入框右缘严格齐平（P1-1）。 */
.sb-batch {
    container-type: inline-size;
    width: 100%;
    max-width: 100%;
    border: var(--border-w) solid color-mix(in srgb, var(--divider) 85%, transparent);
    border-radius: var(--radius-control);
    /* 暖宣纸微暖浅面：亮暗统一消费 --surface-subtle-on-paper（P0-6）。 */
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    overflow: hidden;
}

.sb-batch__trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 36px;
    padding: 6px 12px;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.sb-batch__trigger:hover {
    background: color-mix(in srgb, var(--text-main) 4%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.sb-batch__title {
    flex-shrink: 0;
    max-width: 65%;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sb-batch__meta {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@container (max-width: 340px) {
    .sb-batch__trigger {
        gap: 6px;
        padding: 6px 10px;
    }
}

.sb-batch__chev {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-inline-start: auto;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.sb-batch__chev.is-open {
    transform: rotate(90deg);
}

.sb-batch__dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--text-muted);
}

.sb-batch__dot[data-tone="waiting"] {
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 18%, transparent);
}

.sb-batch__dot[data-tone="failed"] {
    background: var(--status-danger);
}

.sb-batch__dot[data-tone="done"] {
    background: var(--status-success);
}

/* 统一全站 13px 暖琥珀旋转环（P0-7）。 */
.sb-batch__spin {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    border: 1.5px solid color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 26%, transparent);
    border-top-color: var(--status-warning-accent, var(--status-warning));
    border-radius: 50%;
    animation: sb-batch-spin calc(var(--motion-base) * 5) var(--ease-loop) infinite;
}

@keyframes sb-batch-spin {
    to {
        transform: rotate(360deg);
    }
}

.sb-batch__collapse {
    display: grid;
    grid-template-rows: minmax(0, 0fr);
    opacity: 0;
    transition: grid-template-rows var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.sb-batch__collapse.is-open {
    grid-template-rows: minmax(0, 1fr);
    opacity: 1;
}

.sb-batch__collapse-inner {
    overflow: hidden;
}

.sb-batch__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 6px 6px;
    border-top: var(--border-w) solid var(--divider);
}

.sb-batch__item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 30px;
    padding: 4px 8px;
    border: 0;
    border-radius: max(6px, calc(var(--radius-control) - 4px));
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.sb-batch__item:not(:disabled) {
    cursor: pointer;
}

.sb-batch__item:not(:disabled):hover {
    background: color-mix(in srgb, var(--text-main) 4%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.sb-batch__item-main {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex: 1 1 auto;
    min-width: 0;
}

.sb-batch__item-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sb-batch__item-sep {
    flex-shrink: 0;
    color: var(--text-muted);
    opacity: 0.65;
}

.sb-batch__item-line {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sb-batch__item-tag {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.sb-batch__item-tag[data-tone="wait"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.sb-batch__item-tag[data-tone="run"] {
    color: var(--text-muted);
}

.sb-batch__item-tag[data-tone="fail"] {
    color: var(--status-danger);
}

@media (prefers-reduced-motion: reduce) {
    .sb-batch__trigger,
    .sb-batch__chev,
    .sb-batch__collapse,
    .sb-batch__item {
        transition: none;
    }

    .sb-batch__spin {
        animation: none;
    }
}
</style>
