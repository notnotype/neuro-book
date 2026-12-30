<script setup lang="ts">
/**
 * 会话与 Bot 的方形徽章（同名 .md）：所有名单共用的一枚身份，状态画成它外面的一圈。圈画在徽章外的留白里，出现与消失都不改变占位。
 */
import {computed} from "vue";

import type {AgentSessionListItem} from "../types";

const props = withDefaults(defineProps<{
    icon?: string;
    /** 头像地址；给了就不画图标。 */
    avatar?: string | null;
    /** 没有头像时写的首字；不给就画图标。 */
    initial?: string | null;
    status?: AgentSessionListItem["status"];
    /** 圈的读屏名：旁边没有写出状态的字时才给，免得念两遍。 */
    statusLabel?: string | null;
    /** 28、24、20、16 像素。 */
    size?: "md" | "sm" | "xs" | "2xs";
}>(), {icon: "i-lucide-bot", avatar: null, initial: null, status: "idle", statusLabel: null, size: "md"});

const emit = defineEmits<{"avatar-error": [event: Event]}>();

const PX = {md: 28, sm: 24, xs: 20, "2xs": 16} as const;
/** 圈的画布比徽章每边多 3px，线画在画布里面。 */
const box = computed(() => PX[props.size] + 6);
const radius = computed(() => PX[props.size] * 0.286 + 2);
</script>

<template>
    <span class="acv-badge" :data-badge-size="props.size" :data-badge-status="props.status">
        <img v-if="props.avatar !== null" :src="props.avatar" alt="" class="acv-badge__image" @error="emit('avatar-error', $event)">
        <span v-else-if="props.initial !== null" class="acv-badge__initial" aria-hidden="true">{{ props.initial }}</span>
        <span v-else :class="[props.icon, 'acv-badge__icon']" aria-hidden="true" />
        <Transition name="acv-badge-ring">
            <svg v-if="props.status !== 'idle'" class="acv-badge__ring" :viewBox="`0 0 ${box} ${box}`" :role="props.statusLabel === null ? undefined : 'img'" :aria-label="props.statusLabel ?? undefined" :aria-hidden="props.statusLabel === null ? 'true' : undefined">
                <rect class="acv-badge__bed" x="1" y="1" :width="box - 2" :height="box - 2" :rx="radius" />
                <rect class="acv-badge__arc" x="1" y="1" :width="box - 2" :height="box - 2" :rx="radius" pathLength="100" />
            </svg>
        </Transition>
    </span>
</template>

<style scoped>
.acv-badge {
    --acv-badge-size: 28px;
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: var(--acv-badge-size);
    height: var(--acv-badge-size);
    border-radius: calc(var(--acv-badge-size) * 0.286);
    background: color-mix(in srgb, var(--status-warning) 5%, color-mix(in srgb, var(--text-main) 6%, var(--bg-panel)));
    color: var(--text-secondary);
}

.acv-badge[data-badge-size="sm"] {
    --acv-badge-size: 24px;
}

.acv-badge[data-badge-size="xs"] {
    --acv-badge-size: 20px;
}

.acv-badge[data-badge-size="2xs"] {
    --acv-badge-size: 16px;
}

/* 描边盖在头像上面，头像与图标才是同一枚徽章。 */
.acv-badge::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 9%, transparent);
    content: "";
    pointer-events: none;
}

.acv-badge__image {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
}

.acv-badge__initial {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 1;
}

.acv-badge__icon {
    width: calc(var(--acv-badge-size) * 0.55);
    height: calc(var(--acv-badge-size) * 0.55);
}

.acv-badge__ring {
    position: absolute;
    inset: -3px;
    width: calc(100% + 6px);
    height: calc(100% + 6px);
    overflow: visible;
    color: var(--status-info);
    fill: none;
    pointer-events: none;
}

.acv-badge__ring rect {
    stroke-linecap: round;
    stroke-width: 1.6;
}

.acv-badge__bed {
    stroke: color-mix(in srgb, currentColor 20%, transparent);
}

.acv-badge__arc {
    stroke: currentColor;
    stroke-dasharray: 28 72;
}

[data-badge-status="running"] .acv-badge__arc {
    animation: acv-badge-run calc(var(--motion-base) * 14) linear infinite;
}

[data-badge-status="waiting"] .acv-badge__ring {
    color: color-mix(in srgb, var(--status-warning) 55%, transparent);
}

[data-badge-status="waiting"] .acv-badge__arc {
    stroke-dasharray: none;
}

[data-badge-status="interrupted"] .acv-badge__ring {
    color: color-mix(in srgb, var(--text-muted) 62%, transparent);
}

[data-badge-status="interrupted"] .acv-badge__arc {
    stroke-dasharray: 5 7.5;
    stroke-width: 1.3;
}

[data-badge-status="error"] .acv-badge__ring {
    color: color-mix(in srgb, var(--status-danger) 80%, transparent);
}

[data-badge-status="error"] .acv-badge__arc {
    stroke-dasharray: 19 6;
}

[data-badge-status="interrupted"] .acv-badge__bed,
[data-badge-status="error"] .acv-badge__bed {
    display: none;
}

.acv-badge-ring-enter-active,
.acv-badge-ring-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.acv-badge-ring-enter-from,
.acv-badge-ring-leave-to {
    opacity: 0;
}

@keyframes acv-badge-run {
    to {
        stroke-dashoffset: -100;
    }
}

@media (prefers-reduced-motion: reduce) {
    [data-badge-status="running"] .acv-badge__arc {
        animation: none;
    }
}
</style>
