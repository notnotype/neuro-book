<script setup lang="ts">
/** 运行胶囊（同名 .md）：一次运行收成一行，名字、进度链、耗时、停止与展开。运行视图的头一行与宿主浮在别处的都是它。 */
import {computed} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";
import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatDuration} from "../format";
import {useWorkflowText} from "./text";
import {BOLT_PATH} from "./types";
import type {WorkflowRunTone} from "./types";
import WorkflowMiniChain from "./WorkflowMiniChain.vue";

const props = withDefaults(defineProps<{
    title: string;
    tone: WorkflowRunTone;
    /** 状态的说法；不给时写状态的通用名。 */
    statusText?: string;
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    selected?: string | null;
    /** 给了才画“停止”。 */
    stoppable?: boolean;
    stopping?: boolean;
    stopLabel?: string;
    /** 展开按钮的状态；不给就没有展开按钮。 */
    expanded?: boolean | null;
}>(), {statusText: undefined, graph: null, durationMs: null, selected: null, stoppable: false, stopping: false, stopLabel: undefined, expanded: null});
const emit = defineEmits<{
    (event: "select", nodeId: string): void;
    (event: "stop" | "toggle"): void;
}>();

const {t} = useWorkflowText();
const hasChain = computed(() => props.graph !== null && props.graph.nodes.length > 0);
const cached = computed(() => props.graph?.nodes.filter((node) => node.cacheHit === true).length ?? 0);
</script>

<template>
    <div class="run-capsule nb-surface-glass-subtle" :data-tone="tone" data-workflow-capsule>
        <span class="run-capsule__dot" aria-hidden="true"></span>
        <span class="run-capsule__title" :title="title">{{ title }}</span>
        <span class="run-capsule__status" role="status">{{ statusText ?? t(`run.${tone}`) }}</span>
        <span v-if="hasChain" class="run-capsule__rule" aria-hidden="true"></span>
        <WorkflowMiniChain v-if="hasChain" class="run-capsule__chain" :graph="graph!" :selected="selected" @select="(id) => emit('select', id)" />
        <span v-if="cached > 0 || durationMs !== null" class="run-capsule__rule" aria-hidden="true"></span>
        <span v-if="cached > 0" class="run-capsule__meta run-capsule__cached">
            <svg class="run-capsule__bolt" viewBox="0 0 16 16" aria-hidden="true"><path :d="BOLT_PATH" /></svg>{{ t("run.cachedShort", {count: cached}) }}
        </span>
        <span v-if="durationMs !== null" class="run-capsule__meta run-capsule__time">{{ formatDuration(durationMs) }}</span>
        <span v-if="$slots.default || stoppable || expanded !== null" class="run-capsule__actions">
            <slot />
            <Button v-if="stoppable" size="xs" variant="ghost" :loading="stopping" data-workflow-stop @click="emit('stop')">{{ stopLabel ?? t("run.stop") }}</Button>
            <IconButton v-if="expanded !== null" size="xs" :icon-class="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :title="t(expanded ? 'run.collapse' : 'run.expand')" :aria-expanded="expanded" data-workflow-toggle @click="emit('toggle')" />
        </span>
    </div>
</template>

<style scoped>
.run-capsule {
    --tone: var(--accent-main);
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
    max-width: 100%;
    min-height: 34px;
    padding: var(--space-2) var(--space-5);
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.run-capsule:has(.run-capsule__actions) {
    padding-inline-end: var(--space-3);
}

.run-capsule[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.run-capsule[data-tone="completed"] {
    --tone: var(--status-success);
}

.run-capsule[data-tone="failed"] {
    --tone: var(--status-danger);
}

.run-capsule[data-tone="stopped"] {
    --tone: var(--text-muted);
}

.run-capsule__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--tone);
    transition: background-color var(--motion-base) var(--ease-layout);
}

.run-capsule__title {
    overflow: hidden;
    min-width: 3em;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.run-capsule__status {
    flex: none;
    color: var(--text-secondary);
    white-space: nowrap;
}

.run-capsule__rule {
    flex: none;
    width: 1px;
    height: 14px;
    background: var(--border-color);
}

.run-capsule__chain {
    flex: none;
}

.run-capsule__meta {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/* 走着的读秒固定宽度，数字变长时右边的按钮不跟着挪。 */
.run-capsule__time {
    min-width: 3.4em;
    justify-content: flex-end;
}

.run-capsule__bolt {
    width: 12px;
    height: 12px;
    fill: var(--status-success);
}

.run-capsule__actions {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
}

/* 手机宽度放不下全部：缓存命中在画布标题行还有一份，先让它走，耗时与展开按钮留住。 */
@container (max-width: 420px) {
    .run-capsule__cached {
        display: none;
    }
}
</style>
