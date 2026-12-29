<script setup lang="ts">
/** 状态栏条目的悬停内容（同名 .md）：在跑的后台工作，每件两行，至多 20 件；没有在跑的时是条目的一句说明。 */
import {useText} from "@notnotype/nb-ui/text-port";

import {tasksText} from "../../shared/text";
import {statusSummary} from "../store";
import type {TasksStore} from "../store";

defineOptions({name: "TasksHover"});

defineProps<{
    store: TasksStore;
}>();

const port = useText();
</script>

<template>
    <span v-if="store.background.value.count === 0" data-tasks-hover>{{ port.t(statusSummary(store)) }}</span>
    <span v-else class="tasks-hover" data-tasks-hover>
        <span v-for="(item, index) in store.background.value.items" :key="index" class="tasks-hover__row">
            <span class="tasks-hover__title">{{ port.t(item.title) }}</span>
            <span class="tasks-hover__progress">
                <span v-if="item.progress !== null" class="tasks-hover__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(item.progress)"><i class="tasks-hover__bar-fill" :style="{transform: `translateX(${Math.round(item.progress) - 100}%)`}"></i></span>
                <span v-else class="tasks-hover__bar" role="progressbar" :aria-valuetext="port.t(tasksText('list.running'))"><i class="tasks-hover__bar-fill nb-ui-indeterminate-runner"></i></span>
                <span class="tasks-hover__percent" aria-hidden="true">{{ item.progress === null ? "" : `${Math.round(item.progress)}%` }}</span>
            </span>
            <span v-if="item.message !== null" class="tasks-hover__message">{{ port.t(item.message) }}</span>
        </span>
        <span v-if="store.background.value.count > store.background.value.items.length" class="tasks-hover__more" data-tasks-hover-more>{{ port.t(tasksText("status.more", {count: store.background.value.count - store.background.value.items.length})) }}</span>
    </span>
</template>

<style scoped>
.tasks-hover {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 84px;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
    width: 16rem;
}

.tasks-hover__row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    row-gap: 2px;
}

.tasks-hover__title {
    font-weight: var(--weight-medium);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tasks-hover__progress {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.tasks-hover__message {
    grid-column: 1 / -1;
    overflow: hidden;
    opacity: 0.72;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tasks-hover__bar {
    flex: 1 1 0;
    overflow: hidden;
    min-width: 0;
    height: 3.5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, currentColor 18%, transparent);
}

.tasks-hover__bar-fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--status-info);
}

.tasks-hover__bar-fill:not(.nb-ui-indeterminate-runner) {
    transition: transform var(--motion-move) var(--ease-layout);
}

.tasks-hover__percent {
    flex: none;
    width: 2.8em;
    font-variant-numeric: tabular-nums;
    text-align: end;
}

.tasks-hover__more {
    grid-column: 1 / -1;
    color: var(--text-muted);
}
</style>
