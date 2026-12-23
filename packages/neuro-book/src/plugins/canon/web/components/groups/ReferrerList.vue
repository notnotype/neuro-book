<script setup lang="ts">
/**
 * 查出来的那几块的展示层（同名 .md，docs/specs/canon/author-ui.md 输出 60）：指向这个条目的条目，一项一张等宽的小卡、并排，只读。
 * 只收属性、发事件；读取在绑定层（`ReferrersView.vue`）。
 */
import {Button} from "@notnotype/nb-ui/components";

import {plateGlyph} from "../../telemetry";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    items: readonly {readonly id: string; readonly name: string; readonly detail?: string}[];
    state: "loading" | "ready" | "failed";
    reason?: string;
    more?: boolean;
    loadingMore?: boolean;
    retrying?: boolean;
}>(), {reason: "", more: false, loadingMore: false, retrying: false});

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
            <!-- 读到之前一张占位，与一张卡同高：读到以后原地换成内容，后面的内容不跳。 -->
            <div v-if="props.state === 'loading'" key="loading" class="referrer-list__line" data-referrers-loading aria-hidden="true"><span class="referrer-list__placeholder" /></div>
            <div v-else-if="props.state === 'failed'" key="failed" class="referrer-list__line referrer-list__failed" role="alert">
                <span class="min-w-0 truncate" :title="props.reason">{{ props.reason }}</span>
                <Button size="sm" variant="ghost" :disabled="props.retrying" data-referrers-retry @click="emit('retry')">{{ text("referrers.retry") }}</Button>
            </div>
            <p v-else-if="props.items.length === 0" key="empty" class="referrer-list__line referrer-list__empty" data-referrers-empty>{{ text("referrers.empty") }}</p>
            <div v-else key="items">
                <TransitionGroup tag="ul" name="referrer-list-item" class="referrer-list__items">
                    <li v-for="item in props.items" :key="item.id" class="referrer-list__item" :data-referrer="item.id">
                        <span class="referrer-list__glyph" aria-hidden="true">{{ plateGlyph(item.name) }}</span>
                        <span class="referrer-list__text">
                            <button type="button" class="referrer-list__name nb-ui-focus-ring" :title="item.name" :data-open-entry="item.id" @click="emit('open-entry', item.id)">{{ item.name }}</button>
                            <span v-if="item.detail !== undefined" class="referrer-list__detail" :title="item.detail" data-referrer-detail>{{ item.detail }}</span>
                        </span>
                    </li>
                </TransitionGroup>
                <div v-if="props.more || props.reason !== ''" class="referrer-list__tail">
                    <Button v-if="props.more" size="sm" variant="ghost" :disabled="props.loadingMore" data-referrers-more @click="emit('more')">{{ text("referrers.more") }}</Button>
                    <!-- 读到过的项留着时又失败：项照画，原因写在下面，不把读到的盖掉。 -->
                    <span v-if="props.reason !== ''" class="referrer-list__failed min-w-0 truncate" role="alert" :title="props.reason">{{ props.reason }}</span>
                    <Button v-if="props.reason !== ''" size="sm" variant="ghost" :disabled="props.retrying" data-referrers-retry @click="emit('retry')">{{ text("referrers.retry") }}</Button>
                </div>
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
/* 一项一张小卡，等宽并排铺满一行、放不下换行；左边是名字的代表字（同藏书票），右边名字在上、身份在下，没有身份的也一样高。 */
.referrer-list__items {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
}
.referrer-list__item {
    display: flex;
    min-width: 0;
    max-width: 28rem;
    min-height: 3.5rem;
    align-items: center;
    gap: 0.75rem;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    padding: 0.5rem 0.75rem;
}
.referrer-list__glyph {
    display: inline-flex;
    width: 2.25rem;
    height: 2.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: 700;
}
.referrer-list__text {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 0.125rem;
}
.referrer-list__name {
    align-self: flex-start;
    max-width: calc(100% + 0.5rem);
    margin-left: -0.25rem;
    padding: 0.125rem 0.25rem;
    border-radius: var(--radius-control);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--accent-text);
    font-weight: var(--weight-strong);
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
    font-size: var(--text-xs);
}
.referrer-list__line,
.referrer-list__tail {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 1.875rem;
    margin: 0;
}
.referrer-list__tail {
    margin-top: 0.375rem;
}
.referrer-list__empty {
    color: var(--text-muted);
}
.referrer-list__failed {
    color: var(--status-danger);
}
.referrer-list__placeholder {
    width: 13rem;
    height: 3.5rem;
    border-radius: var(--radius-control);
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
.referrer-list-item-enter-active,
.referrer-list-item-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.referrer-list-item-enter-from,
.referrer-list-item-leave-to {
    opacity: 0;
    transform: scale(0.97);
}
.referrer-list-item-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
@media (prefers-reduced-motion: reduce) {
    .referrer-list-swap-enter-active,
    .referrer-list-swap-leave-active,
    .referrer-list-item-enter-active,
    .referrer-list-item-leave-active,
    .referrer-list-item-move {
        transition: none;
    }
}
</style>
