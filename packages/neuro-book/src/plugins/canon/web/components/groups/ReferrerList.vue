<script setup lang="ts">
/**
 * 查出来的那几块的展示层（同名 .md，docs/specs/canon/author-ui.md 输出 60）：指向这个条目的条目一行一个，只读。只收属性、发事件；
 * 读取在绑定层（`ReferrersView.vue`）。
 */
import {Button} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    items: readonly {readonly id: string; readonly name: string; readonly detail?: string}[];
    state: "loading" | "ready" | "failed";
    reason?: string;
    more?: boolean;
    loadingMore?: boolean;
}>(), {reason: "", more: false, loadingMore: false});

const emit = defineEmits<{
    (event: "open-entry", id: string): void;
    (event: "more"): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
</script>

<template>
    <div class="referrer-list" :data-referrers-state="props.state">
        <Transition name="referrer-list-swap" mode="out-in">
            <!-- 读到之前一行占位，与一行同高：读到以后原地换成内容，后面的内容不跳。 -->
            <div v-if="props.state === 'loading'" key="loading" class="referrer-list__placeholder" data-referrers-loading aria-hidden="true"><span /></div>
            <div v-else-if="props.state === 'failed'" key="failed" class="referrer-list__failed" role="alert">
                <span class="min-w-0 truncate" :title="props.reason">{{ props.reason }}</span>
                <Button size="sm" variant="ghost" data-referrers-retry @click="emit('retry')">{{ text("referrers.retry") }}</Button>
            </div>
            <p v-else-if="props.items.length === 0" key="empty" class="referrer-list__empty" data-referrers-empty>{{ text("referrers.empty") }}</p>
            <div v-else key="rows">
                <TransitionGroup tag="ul" name="referrer-list-row" class="referrer-list__rows">
                    <li v-for="item in props.items" :key="item.id" class="referrer-list__row" :data-referrer="item.id">
                        <button type="button" class="referrer-list__name nb-ui-focus-ring" :title="item.name" :data-open-entry="item.id" @click="emit('open-entry', item.id)">{{ item.name }}</button>
                        <span v-if="item.detail !== undefined" class="referrer-list__detail" :title="item.detail" data-referrer-detail>{{ item.detail }}</span>
                    </li>
                </TransitionGroup>
                <Button v-if="props.more" class="mt-1" size="sm" variant="ghost" :disabled="props.loadingMore" data-referrers-more @click="emit('more')">{{ text("referrers.more") }}</Button>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.referrer-list {
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
}
.referrer-list__rows {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
}
/* 一行一项、行高固定，行间一条发丝线（同 ModuleList）。 */
.referrer-list__row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: 2.25rem;
    border-bottom: 1px solid var(--divider);
}
.referrer-list__row:last-child {
    border-bottom: none;
}
.referrer-list__name {
    flex-shrink: 0;
    max-width: 50%;
    padding: 0.125rem 0.25rem;
    margin-left: -0.25rem;
    border-radius: var(--radius-control);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--accent-text);
    transition: background var(--motion-fast) var(--ease-layout);
}
.referrer-list__name:hover {
    background: var(--bg-hover);
}
.referrer-list__detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}
.referrer-list__empty,
.referrer-list__placeholder,
.referrer-list__failed {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.25rem;
    margin: 0;
    color: var(--text-muted);
}
.referrer-list__failed {
    color: var(--status-danger);
}
.referrer-list__placeholder > span {
    width: 8rem;
    height: 0.75rem;
    border-radius: var(--radius-pill);
    background: var(--bg-hover);
}
.referrer-list-swap-enter-active,
.referrer-list-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.referrer-list-swap-enter-from,
.referrer-list-swap-leave-to {
    opacity: 0;
}
.referrer-list-row-enter-active,
.referrer-list-row-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.referrer-list-row-enter-from,
.referrer-list-row-leave-to {
    opacity: 0;
    transform: scale(0.97);
}
.referrer-list-row-leave-active {
    position: absolute;
    width: 100%;
}
.referrer-list-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
@media (prefers-reduced-motion: reduce) {
    .referrer-list-swap-enter-active,
    .referrer-list-swap-leave-active,
    .referrer-list-row-enter-active,
    .referrer-list-row-leave-active,
    .referrer-list-row-move {
        transition: none;
    }
}
</style>
