<script setup lang="ts">
/**
 * 一行最右端的状态灯（同名 .md）：同一格里只亮一样，按“等你处理、在跑、没成、有没看过的”取最要紧的。没有事时格子空着，行上别的都不挪。
 */
import {computed} from "vue";

import type {AgentSessionListItem} from "../types";
import {useAgentText} from "./text";

const props = withDefaults(defineProps<{
    status?: AgentSessionListItem["status"];
    unread?: boolean;
    unreadLabel?: string;
    /** 未读几条：不写在行上，写在 `data-row-count` 上，读屏名由 `unreadLabel` 说。 */
    count?: number;
}>(), {status: "idle", unread: false, unreadLabel: undefined, count: 0});

const {t} = useAgentText();
const tone = computed(() => (props.status !== "idle" ? props.status : props.unread ? "unread" : null));
</script>

<template>
    <span class="acv-lamp">
        <Transition name="acv-lamp-fade" mode="out-in">
            <span v-if="tone !== null && tone !== 'unread'" :key="tone" class="acv-lamp__light" :data-lamp="tone" role="img" :aria-label="t(`panel.state.${props.status as 'running'}`)" data-row-state />
            <span v-else-if="tone === 'unread'" key="unread" class="acv-lamp__light" data-lamp="unread" />
        </Transition>
        <span v-if="props.unread" class="sr-only" data-row-unread :data-row-count="props.count > 0 ? props.count : undefined">{{ props.unreadLabel ?? t("panel.unread") }}</span>
    </span>
</template>

<style scoped>
.acv-lamp {
    display: inline-flex;
    flex: 0 0 16px;
    align-items: center;
    justify-content: center;
    height: 16px;
}

.acv-lamp__light {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
}

.acv-lamp__light[data-lamp="running"] {
    box-sizing: border-box;
    width: 11px;
    height: 11px;
    border: 1.5px solid color-mix(in srgb, var(--status-info) 24%, transparent);
    border-top-color: var(--status-info);
    background: none;
    animation: acv-lamp-spin calc(var(--motion-base) * 5) var(--ease-loop) infinite;
}

/* 琥珀往亮处提：警示色直接淡化在纸面上会发粉发棕。 */
.acv-lamp__light[data-lamp="waiting"] {
    --acv-lamp-ember: oklch(from var(--status-warning-accent, var(--status-warning)) max(l, 0.7) c max(h, 62));
    width: 7px;
    height: 7px;
    background: var(--acv-lamp-ember);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--acv-lamp-ember) 18%, transparent), 0 0 10px 2px color-mix(in srgb, var(--acv-lamp-ember) 28%, transparent);
}

.acv-lamp__light[data-lamp="error"],
.acv-lamp__light[data-lamp="interrupted"] {
    box-sizing: border-box;
    width: 8px;
    height: 8px;
    border: 1.5px solid var(--status-danger);
    background: none;
}

.acv-lamp__light[data-lamp="interrupted"] {
    border-color: var(--text-muted);
}

.acv-lamp-fade-enter-active,
.acv-lamp-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-lamp-fade-enter-from,
.acv-lamp-fade-leave-to {
    opacity: 0;
}

@keyframes acv-lamp-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .acv-lamp__light[data-lamp="running"] {
        animation: none;
    }
}
</style>
