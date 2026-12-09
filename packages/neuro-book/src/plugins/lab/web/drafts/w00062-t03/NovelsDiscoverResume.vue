<script setup lang="ts">
/**
 * 首页首屏“继续阅读”纸笺。
 * - 只展示最近读过的一部作品；有 2 部以上记录时，其余折叠在同条 `DropdownMenu` 中，不额外增加行高。
 * - 水合骨架、在读内容、下一条接棒与最后一条移除后的撤销回执共用固定外框高度 `--nd-resume-h`，
 *   避免任何状态变化推动下方“最近更新”列表。
 */
import {Button, DropdownMenu, IconButton, Separator, Skeleton, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsDiscoverCover from "./NovelsDiscoverCover.vue";
import {formatRelativeTime, REFERENCE_NOW_MS, type ReadingRecord} from "./model";

const props = withDefaults(
    defineProps<{
        readonly primaryRecord: ReadingRecord | null;
        readonly otherRecords: readonly ReadingRecord[];
        readonly lastRemoved: ReadingRecord | null;
        readonly hydrating?: boolean;
        readonly nowMs?: number;
    }>(),
    {
        hydrating: false,
        nowMs: REFERENCE_NOW_MS,
    },
);

const emit = defineEmits<{
    (event: "open-record", record: ReadingRecord): void;
    (event: "remove-record", workId: string): void;
    (event: "undo-remove"): void;
}>();

const otherMenuItems = computed<DropdownMenuItemData[]>(() =>
    props.otherRecords.map((record) => ({
        id: record.workId,
        label: record.workTitle,
        iconClass: "i-lucide-book-open",
        title: `读到 ${record.chapterLabel}`,
    })),
);

const otherRecordMap = computed(() => {
    const map = new Map<string, ReadingRecord>();
    for (const record of props.otherRecords) map.set(record.workId, record);
    return map;
});

const relativeUpdatedText = computed(() =>
    props.primaryRecord ? formatRelativeTime(props.primaryRecord.position.updatedAt, props.nowMs) : "",
);

const transitionKey = computed(() => {
    if (props.hydrating) return "hydrating";
    if (props.primaryRecord !== null) return `record:${props.primaryRecord.workId}:${props.primaryRecord.position.chapterId}`;
    return `undo:${props.lastRemoved?.workId ?? "empty"}`;
});

function handleSelectOther(workId: string): void {
    const target = otherRecordMap.value.get(workId);
    if (target) emit("open-record", target);
}

function formatOtherHint(workId: string): string {
    const target = otherRecordMap.value.get(workId);
    if (!target) return "";
    return formatRelativeTime(target.position.updatedAt, props.nowMs);
}
</script>

<template>
    <section
        class="nd-resume"
        aria-label="继续阅读"
        data-discover-resume
        :data-resume-state="props.hydrating ? 'hydrating' : props.primaryRecord ? 'active' : 'undo'"
    >
        <Transition name="nd-resume-swap" mode="out-in">
            <div
                v-if="props.hydrating"
                :key="transitionKey"
                class="nd-resume__body nd-resume__body--skeleton"
                role="status"
                aria-live="polite"
                aria-busy="true"
                data-resume-skeleton
            >
                <span class="sr-only">正在读取最近阅读记录</span>
                <div class="nd-resume__main">
                    <div class="nd-resume__cover-skeleton">
                        <Skeleton shape="block" width="100%" height="100%" />
                    </div>
                    <div class="nd-resume__info">
                        <Skeleton shape="text" width="148px" height="22px" />
                        <Skeleton shape="text" width="216px" height="16px" />
                    </div>
                </div>
                <div class="nd-resume__actions">
                    <Skeleton shape="block" width="108px" height="34px" class="nd-resume__btn-skeleton" />
                </div>
            </div>

            <div
                v-else-if="props.primaryRecord !== null"
                :key="transitionKey"
                class="nd-resume__body"
                data-resume-card
                :data-resume-work-id="props.primaryRecord.workId"
            >
                <div class="nd-resume__main">
                    <NovelsDiscoverCover
                        :title="props.primaryRecord.workTitle"
                        :author-name="props.primaryRecord.authorName"
                        :cover-url="props.primaryRecord.coverUrl"
                        :theme-color="props.primaryRecord.themeColor"
                        size="sm"
                    />
                    <div class="nd-resume__info">
                        <div class="nd-resume__title-row">
                            <h2 class="nd-resume__title">{{ props.primaryRecord.workTitle }}</h2>
                        </div>
                        <div class="nd-resume__meta">
                            <span class="nd-resume__chapter">读到 {{ props.primaryRecord.chapterLabel }}</span>
                            <span class="nd-resume__time tabular-nums">{{ relativeUpdatedText }}</span>
                        </div>
                    </div>
                    <Tooltip text="移除记录" side="bottom">
                        <IconButton
                            class="nd-resume__remove-mobile"
                            icon-class="i-lucide-x"
                            size="sm"
                            variant="default"
                            aria-label="移除继续阅读记录"
                            data-discover-action="resume-remove-mobile"
                            @click="emit('remove-record', props.primaryRecord.workId)"
                        />
                    </Tooltip>
                </div>

                <div class="nd-resume__actions">
                    <Button
                        v-if="props.lastRemoved !== null"
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-undo-2"
                        class="nd-resume__undo-inline"
                        data-discover-action="resume-undo"
                        @click="emit('undo-remove')"
                    >
                        撤销移除
                    </Button>

                    <DropdownMenu
                        v-if="props.otherRecords.length > 0"
                        :items="otherMenuItems"
                        align="end"
                        side="bottom"
                        menu-class="nd-resume-menu"
                        @select="handleSelectOther"
                    >
                        <Button
                            variant="ghost"
                            size="md"
                            class="nd-resume__others-btn"
                            data-discover-action="resume-others"
                        >
                            <span>其余 {{ props.otherRecords.length }} 部</span>
                            <span class="i-lucide-chevron-down nd-resume__chevron" aria-hidden="true" />
                        </Button>
                        <template #item-right="{item}">
                            <span class="nd-resume-menu__time tabular-nums">{{ formatOtherHint(item.id) }}</span>
                        </template>
                    </DropdownMenu>

                    <Button
                        variant="primary"
                        size="md"
                        icon-class="i-lucide-book-open"
                        class="nd-resume__cta"
                        data-discover-action="resume-open"
                        @click="emit('open-record', props.primaryRecord)"
                    >
                        继续阅读
                    </Button>

                    <div class="nd-resume__remove-wrap">
                        <Separator orientation="vertical" class="nd-resume__sep" />
                        <Tooltip text="移除记录" side="bottom">
                            <IconButton
                                icon-class="i-lucide-x"
                                size="sm"
                                variant="default"
                                aria-label="移除继续阅读记录"
                                data-discover-action="resume-remove"
                                @click="emit('remove-record', props.primaryRecord.workId)"
                            />
                        </Tooltip>
                    </div>
                </div>
            </div>

            <div
                v-else
                :key="transitionKey"
                class="nd-resume__undo-bar"
                role="status"
                aria-live="polite"
                data-resume-undo
            >
                <span class="nd-resume__undo-text">
                    已移除《{{ props.lastRemoved?.workTitle ?? "" }}》的阅读记录
                </span>
                <Button
                    variant="secondary"
                    size="sm"
                    icon-class="i-lucide-undo-2"
                    data-discover-action="resume-undo"
                    @click="emit('undo-remove')"
                >
                    撤销
                </Button>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
.nd-resume {
    --nd-resume-h: 100px;
    box-sizing: border-box;
    height: var(--nd-resume-h);
    margin-bottom: var(--space-8);
    padding: 13px 18px 13px 16px;
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background-color: var(--page-surface);
    box-shadow: var(--shell-card-shadow);
}

.nd-resume__body {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
    height: 100%;
    min-width: 0;
}

.nd-resume__main {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-6);
    min-width: 0;
}

.nd-resume__cover-skeleton {
    flex: none;
    width: 48px;
    height: 72px;
    overflow: hidden;
    border-radius: calc(var(--radius-control) - var(--space-1));
}

.nd-resume__info {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
    min-width: 0;
}

.nd-resume__title-row {
    display: flex;
    align-items: center;
    min-width: 0;
}

.nd-resume__title {
    margin: 0;
    overflow: hidden;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 26px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-resume__meta {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    min-width: 0;
}

.nd-resume__chapter {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-resume__time {
    flex: none;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    white-space: nowrap;
}

.nd-resume__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
}

.nd-resume__others-btn {
    gap: var(--space-2);
}

.nd-resume__chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.nd-resume__remove-wrap {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-left: var(--space-2);
}

.nd-resume__sep {
    height: 18px;
}

.nd-resume__remove-mobile {
    display: none;
}

.nd-resume__btn-skeleton {
    border-radius: var(--radius-button-md);
}

.nd-resume__undo-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 100%;
    padding-inline: var(--space-2);
}

.nd-resume__undo-text {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-resume-menu__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.nd-resume-swap-enter-active {
    transition:
        opacity var(--motion-move) var(--ease-layout),
        transform var(--motion-move) var(--ease-layout);
}

.nd-resume-swap-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-dialog-leave),
        transform var(--motion-fast) var(--ease-dialog-leave);
}

.nd-resume-swap-enter-from {
    opacity: 0;
    transform: translateY(4px);
}

.nd-resume-swap-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .nd-resume-swap-enter-from,
    .nd-resume-swap-leave-to {
        transform: none;
    }
}

@container ns-shell (max-width: 720px) {
    .nd-resume {
        --nd-resume-h: 136px;
        margin-bottom: var(--space-7);
        padding: 11px 12px;
    }

    .nd-resume__body {
        flex-direction: column;
        align-items: stretch;
        justify-content: space-between;
        gap: var(--space-5);
    }

    .nd-resume__main {
        align-items: flex-start;
        gap: var(--space-5);
    }

    .nd-resume__cover-skeleton {
        width: 44px;
        height: 66px;
    }

    .nd-resume__info {
        gap: var(--space-2);
        padding-top: var(--space-1);
    }

    .nd-resume__title {
        font-size: var(--text-lg);
        line-height: 22px;
    }

    .nd-resume__meta {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-1);
    }

    .nd-resume__chapter {
        width: 100%;
        font-size: var(--text-xs);
        line-height: 18px;
    }

    .nd-resume__time {
        line-height: 16px;
    }

    .nd-resume__remove-mobile {
        display: inline-flex;
        flex: none;
        margin-top: calc(var(--space-1) * -1);
        margin-right: calc(var(--space-2) * -1);
    }

    .nd-resume__remove-wrap,
    .nd-resume__undo-inline {
        display: none;
    }

    .nd-resume__actions {
        width: 100%;
        gap: var(--space-4);
    }

    .nd-resume__cta {
        flex: 1 1 0;
    }

    .nd-resume__others-btn {
        flex: none;
    }

    .nd-resume__btn-skeleton {
        width: 100%;
    }
}
</style>
