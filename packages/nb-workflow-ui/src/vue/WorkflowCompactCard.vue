<script setup lang="ts">
/**
 * 紧凑运行卡（同名 .md）：2 行纸墨书签笺，适合 320–360px 窄对话栏，零圆点堆叠、标题零不必要截断。
 * 第 1 行：状态圆点 + 完整标题 + 右侧等宽耗时；第 2 行：简明步骤进度/待裁摘要 + 右侧柔声直达文字钮（去裁定 ↗ / 查看 ↗）。
 */
import {computed} from "vue";

import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatDuration} from "../format";
import {useWorkflowText} from "./text";
import type {WorkflowRunTone} from "./types";

const props = withDefaults(defineProps<{
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    /** 图还没读到或附加说明时第二行显示的文本；不给就空着。 */
    note?: string;
    /** 宿主显式给定的第二行进度摘要；未给时由 graph 与 statusText 自动推导。 */
    summaryText?: string;
    /** 能不能打开运行图；宿主没有地方放图时关掉。 */
    openable?: boolean;
    /** 该运行当前是否已在主画布打开激活。 */
    active?: boolean;
}>(), {statusText: undefined, graph: null, durationMs: null, note: "", summaryText: undefined, openable: true, active: false});
const emit = defineEmits<{
    /** 打开或聚焦完整的运行图。 */
    (event: "open", nodeId: string | null): void;
}>();

const {t} = useWorkflowText();

const steps = computed(() => props.graph?.nodes.filter((node) => node.kind !== "terminal") ?? []);

const stepPrefix = computed((): string | null => {
    if (props.summaryText !== undefined) return null;
    const list = steps.value;
    if (list.length === 0) return null;
    if (props.tone === "completed") return t("card.allDone", {count: list.length});
    const done = list.filter((node) => node.status === "completed").length;
    const current = Math.min(list.length, Math.max(1, done + 1));
    return t("card.stepAt", {current, total: list.length});
});

const statusClause = computed((): string => {
    if (props.summaryText !== undefined) return props.summaryText;
    const base = props.statusText ?? t(`run.${props.tone}`);
    const list = steps.value;
    if (list.length === 0) {
        if (props.note !== "" && base !== "" && props.note !== base) return `${base} · ${props.note}`;
        return props.note !== "" ? props.note : base;
    }
    if (props.tone === "completed") {
        return props.note !== "" ? props.note : (props.statusText ?? "");
    }
    if (props.tone === "running") {
        const runningNode = list.find((node) => node.status === "running" && node.kind !== "human_gate");
        return runningNode !== undefined ? `${base} · ${runningNode.label}` : base;
    }
    return props.note !== "" ? `${base} · ${props.note}` : base;
});

const actionLabel = computed(() => t(props.tone === "waiting" ? "card.decide" : "card.view"));

function onCardClick(): void {
    if (props.openable) emit("open", null);
}
</script>

<template>
    <div
        class="compact-card"
        :class="{'compact-card--openable': openable, 'compact-card--active': active}"
        :data-tone="tone"
        :data-active="active ? '' : undefined"
        data-workflow-card
        @click="onCardClick"
    >
        <div class="compact-card__row1">
            <span class="compact-card__head">
                <span class="compact-card__dot" :class="{'compact-card__dot--live': tone === 'waiting' || tone === 'running'}" aria-hidden="true"></span>
                <span class="compact-card__title" :title="title">{{ title }}</span>
            </span>
            <span v-if="durationMs !== null" class="compact-card__time">{{ formatDuration(durationMs) }}</span>
        </div>
        <div class="compact-card__row2">
            <span class="compact-card__summary" role="status">
                <template v-if="stepPrefix !== null">
                    <span>{{ stepPrefix }}</span>
                    <template v-if="statusClause !== ''">
                        <span class="compact-card__sep" aria-hidden="true"> · </span>
                        <span class="compact-card__clause">{{ statusClause }}</span>
                    </template>
                </template>
                <span v-else class="compact-card__clause">{{ statusClause }}</span>
            </span>
            <button
                v-if="openable"
                type="button"
                class="compact-card__open nb-ui-focus-ring-offset"
                :class="{'compact-card__open--warn': tone === 'waiting'}"
                data-workflow-open
                @click.stop="emit('open', null)"
            >
                <span>{{ actionLabel }}</span>
                <span class="i-lucide-arrow-up-right compact-card__arrow" aria-hidden="true"></span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.compact-card {
    --tone: var(--status-info);
    display: flex;
    flex-direction: column;
    gap: 5px;
    box-sizing: border-box;
    width: 100%;
    max-width: 420px;
    padding: 10px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-button-lg);
    background: var(--paper-surface);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    color: var(--text-main);
    font-size: var(--text-sm);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.compact-card--openable {
    cursor: pointer;
}

.compact-card--openable:hover {
    border-color: var(--border-strong);
    box-shadow: 0 3px 10px color-mix(in srgb, var(--shadow-color) 9%, transparent);
    transform: translateY(-0.5px);
}

.compact-card[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.compact-card[data-tone="completed"] {
    --tone: var(--status-success);
}

.compact-card[data-tone="failed"] {
    --tone: var(--status-danger);
}

.compact-card[data-tone="stopped"] {
    --tone: var(--text-muted);
}

.compact-card--active {
    border-color: color-mix(in srgb, var(--accent-main) 42%, var(--border-color));
    box-shadow: 0 2px 8px color-mix(in srgb, var(--accent-main) 10%, transparent);
}

.compact-card--active[data-tone="waiting"] {
    border-color: color-mix(in srgb, var(--status-warning) 36%, var(--border-color));
    background: color-mix(in srgb, var(--status-warning) 5%, var(--paper-surface));
    box-shadow: 0 2px 8px color-mix(in srgb, var(--status-warning) 10%, transparent);
}

.compact-card__row1 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
    min-height: 20px;
}

.compact-card__head {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 7px;
    min-width: 0;
}

.compact-card__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--tone);
    transition: background-color var(--motion-base) var(--ease-layout);
}

.compact-card[data-tone="waiting"] .compact-card__dot {
    box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--status-warning) 15%, transparent);
}

@keyframes compact-card-pulse {
    0%, 100% {
        opacity: 1;
    }
    50% {
        opacity: 0.42;
    }
}

.compact-card__dot--live {
    animation: compact-card-pulse calc(var(--motion-enter) * 6) var(--ease-loop) infinite;
}

.compact-card__title {
    overflow: hidden;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.compact-card__time {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.compact-card__row2 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
    min-height: 20px;
    padding-inline-start: 14px;
}

.compact-card__summary {
    flex: 1 1 auto;
    overflow: hidden;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.compact-card__sep {
    color: var(--text-muted);
}

.compact-card[data-tone="waiting"] .compact-card__clause {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.compact-card[data-tone="running"] .compact-card__clause {
    color: var(--status-info);
    font-weight: var(--weight-medium);
}

.compact-card[data-tone="completed"] .compact-card__clause {
    color: var(--status-success);
    font-weight: var(--weight-medium);
}

.compact-card[data-tone="failed"] .compact-card__clause {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.compact-card__open {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    height: 21px;
    margin-inline-end: -4px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.compact-card__open:hover {
    background: var(--accent-bg);
}

.compact-card__open--warn {
    color: var(--status-warning);
}

.compact-card__open--warn:hover {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
}

.compact-card__arrow {
    width: 12px;
    height: 12px;
}

@media (prefers-reduced-motion: reduce) {
    .compact-card--openable:hover {
        transform: none;
    }

    .compact-card__dot--live {
        animation: none;
    }
}
</style>
