<script setup lang="ts">
/**
 * 通用移动端底部固定标签栏（零业务耦合，仅在 <= 720px 且 mobileNav="tabs" 时显示）。
 * 复用 nb-ui `Button`（focusRing="inset" 避免焦点光晕贴边裁切）与 `Separator`。
 */
import {Button, Separator} from "@notnotype/nb-ui/components";

import type {ShellNavItem} from "./samples";

const props = withDefaults(
    defineProps<{
        items: readonly ShellNavItem[];
        activeId: string;
        ariaLabel?: string;
    }>(),
    {
        ariaLabel: "底部导航",
    },
);

const emit = defineEmits<{
    (event: "select", id: string): void;
}>();
</script>

<template>
    <nav class="ns-bottom-tabs select-none" :aria-label="props.ariaLabel" data-shell-bottom-tabs>
        <Separator />
        <div
            class="ns-bottom-tabs__grid"
            :style="{gridTemplateColumns: `repeat(${Math.max(1, props.items.length)}, minmax(0, 1fr))`}"
        >
            <div
                v-for="item in props.items"
                :key="item.id"
                class="ns-bottom-tabs__cell"
                :class="{'is-active': item.id === props.activeId}"
            >
                <span class="ns-bottom-tabs__indicator" aria-hidden="true" />
                <Button
                    :variant="item.id === props.activeId ? 'subtle' : 'ghost'"
                    size="sm"
                    block
                    focus-ring="inset"
                    class="ns-bottom-tabs__btn"
                    :aria-current="item.id === props.activeId ? 'page' : undefined"
                    :data-shell-mobile-tab="item.id"
                    @click="emit('select', item.id)"
                >
                    <span v-if="item.iconClass" :class="item.iconClass" class="ns-bottom-tabs__icon" aria-hidden="true" />
                    <span class="ns-bottom-tabs__label">{{ item.label }}</span>
                </Button>
            </div>
        </div>
    </nav>
</template>

<style scoped>
.ns-bottom-tabs {
    display: none;
    flex: none;
    z-index: 10;
    background-color: var(--toolbar-surface);
}

.ns-bottom-tabs__grid {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
}

.ns-bottom-tabs__cell {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.ns-bottom-tabs__indicator {
    position: absolute;
    top: calc(var(--space-2) * -1);
    left: 22%;
    right: 22%;
    height: 2px;
    border-radius: 0 0 var(--radius-pill) var(--radius-pill);
    background-color: var(--accent-main);
    opacity: 0;
    transform: scaleX(0.4);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.ns-bottom-tabs__cell.is-active .ns-bottom-tabs__indicator {
    opacity: 1;
    transform: scaleX(1);
}

.ns-bottom-tabs__btn {
    flex-direction: column;
    height: 46px;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
}

.ns-bottom-tabs__cell.is-active .ns-bottom-tabs__icon,
.ns-bottom-tabs__cell.is-active .ns-bottom-tabs__label {
    color: var(--accent-text);
}

.ns-bottom-tabs__icon {
    width: 18px;
    height: 18px;
    flex: none;
}

.ns-bottom-tabs__label {
    line-height: 1.2;
    white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
    .ns-bottom-tabs__indicator {
        transform: none;
    }
}

@container (max-width: 720px) {
    .ns-bottom-tabs {
        display: block;
    }
}
</style>
