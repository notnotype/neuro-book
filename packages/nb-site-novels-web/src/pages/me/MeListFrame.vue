<script setup lang="ts">
/**
 * 书架、阅读历史、我的评论三节共用的外框：卡外的页标题行（计数、状态槽、节自己的操作）、一张列表卡，
 * 卡里按阶段画骨架、失败重试、空态或行，行多时卡底给“加载更多”。行的版式由各节自己写在默认插槽里。
 *
 * 状态槽（`statusText`）常驻在标题行中间，没有文字时不占高；它在 `PageHeader` 的 `meta` 里右对齐，
 * 所以出现文字时右端的计数与操作不动。
 */
import {PageHeader, SectionCard} from "@notnotype/nb-site-shell/shell";
import {Button, EmptyState, Skeleton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useNovelsText} from "../../text";
import type {PagedPhase} from "./use-paged-list";

const props = withDefaults(
    defineProps<{
        /** 节名，落在定位点 `data-me-section` 上。 */
        section: string;
        title: string;
        phase: PagedPhase;
        /** 首次载入失败的原因文字。 */
        failureText?: string;
        /** 载入失败时卡里的标题。 */
        failureTitle: string;
        /** 标题行右端的计数文字，没有时不画。 */
        countText?: string;
        statusText?: string;
        statusTone?: "neutral" | "danger";
        isEmpty: boolean;
        hasMore: boolean;
        loadingMore: boolean;
        /** “加载更多”失败的原因文字。 */
        moreFailureText?: string;
    }>(),
    {failureText: "", countText: "", statusText: "", statusTone: "neutral", moreFailureText: ""},
);

const emit = defineEmits<{
    (event: "retry"): void;
    (event: "more"): void;
}>();

const t = useNovelsText();
const titleId = computed(() => `me-${props.section}-title`);
const showRows = computed(() => props.phase === "ready" && !props.isEmpty);
const listPadding = computed(() => (props.phase === "loading" || showRows.value ? "list" : "default"));
</script>

<template>
    <div class="me-frame" :data-me-section="props.section" :aria-busy="props.phase === 'loading' ? 'true' : undefined">
        <PageHeader :title="props.title" :title-id="titleId">
            <template #meta>
                <span
                    class="me-frame__status"
                    :class="{'me-frame__status--danger': props.statusTone === 'danger'}"
                    role="status"
                    aria-live="polite"
                    data-me-status
                >{{ props.statusText }}</span>
            </template>
            <template #actions>
                <span v-if="props.countText !== ''" class="me-frame__count tabular-nums" data-me-count>{{ props.countText }}</span>
                <slot name="actions" />
            </template>
        </PageHeader>

        <SectionCard :aria-labelledby="titleId" :padding="listPadding">
            <div v-if="props.phase === 'loading'" class="me-frame__skeleton" data-me-loading>
                <div v-for="row in 3" :key="row" class="me-frame__skeleton-row">
                    <Skeleton shape="block" width="48px" height="72px" />
                    <div class="me-frame__skeleton-text">
                        <Skeleton width="45%" />
                        <Skeleton width="30%" />
                    </div>
                </div>
            </div>
            <EmptyState
                v-else-if="props.phase === 'failed'"
                icon-class="i-lucide-circle-alert"
                :title="props.failureTitle"
                :description="props.failureText"
                data-me-failed
            >
                <template #action>
                    <Button variant="secondary" data-me-retry @click="emit('retry')">{{ t("common.retry") }}</Button>
                </template>
            </EmptyState>
            <slot v-else-if="props.isEmpty" name="empty" />
            <div v-else class="me-frame__rows" data-me-rows>
                <slot />
            </div>
            <template v-if="showRows && (props.hasMore || props.moreFailureText !== '')" #actions>
                <Button variant="secondary" :loading="props.loadingMore" data-me-more @click="emit('more')">{{ t("common.loadMore") }}</Button>
                <span v-if="props.moreFailureText !== ''" class="me-frame__more-failure" role="alert" data-me-more-failed>
                    {{ props.moreFailureText }}
                </span>
            </template>
        </SectionCard>
    </div>
</template>

<style scoped>
.me-frame {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.me-frame__status {
    display: block;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
}

.me-frame__status--danger {
    color: var(--status-danger);
}

.me-frame__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

/* 行列表量自己的宽度：窄一档的行版式按这里的宽度折叠，而不是按窗口宽度（卡的内边距与左栏都会占宽）。 */
.me-frame__rows {
    container-type: inline-size;
    container-name: me-list;
    display: flex;
    flex-direction: column;
}

.me-frame__skeleton {
    display: flex;
    flex-direction: column;
}

.me-frame__skeleton-row {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    align-items: center;
    gap: 20px;
    height: 100px;
}

.me-frame__skeleton-row + .me-frame__skeleton-row {
    border-top: var(--border-w) solid var(--divider);
}

.me-frame__skeleton-text {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.me-frame__more-failure {
    color: var(--status-danger);
    font-size: var(--text-xs);
}
</style>
