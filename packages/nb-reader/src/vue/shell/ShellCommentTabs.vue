<script setup lang="ts">
/**
 * 评论面板顶上的范围切换：段评与章评，标签上带各自的条数。
 * 无选中段落且当前在章评层时只画安静的章评头与计数，不露灰显的“段评”占位块；
 * 从正文段评入口进入后以无底槽 `ViewSwitch` 在段评与章评间轻切，保持零跳动与键盘无障碍。
 */
import {ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useReaderText} from "../text";
import type {ReaderCommentsKind} from "./types";

const props = defineProps<{
    readonly kind: ReaderCommentsKind;
    readonly paragraphCount: number;
    readonly chapterCount: number;
    /** 有没有选中的段落；没有时不在章评页露出禁用的段评灰块。 */
    readonly paragraphSelectable: boolean;
}>();

const emit = defineEmits<{
    (event: "update:kind", kind: ReaderCommentsKind): void;
}>();

const {t} = useReaderText();

const showSwitch = computed(() => props.paragraphSelectable || props.kind === "paragraph");

const options = computed<ViewSwitchOption[]>(() => [
    {
        value: "paragraph",
        label: t("shell.commentsTitle.paragraph"),
        iconClass: "i-lucide-message-square-text",
        count: props.paragraphCount,
        disabled: !props.paragraphSelectable,
    },
    {
        value: "chapter",
        label: t("shell.commentsTitle.chapter"),
        iconClass: "i-lucide-message-square",
        count: props.chapterCount,
    },
]);

function select(value: ViewSwitchValue): void {
    if (value === "paragraph" || value === "chapter") emit("update:kind", value);
}
</script>

<template>
    <ViewSwitch
        v-if="showSwitch"
        :model-value="kind"
        :options="options"
        size="sm"
        full-width
        :aria-label="t('shell.commentsScope')"
        data-reader-comments-tabs
        @update:model-value="select"
    />
    <div v-else class="nbr-comment-tabs__single" data-reader-comments-tabs>
        <span class="i-lucide-message-square nbr-comment-tabs__icon" aria-hidden="true" />
        <span class="nbr-comment-tabs__title">{{ t("shell.commentsTitle.chapter") }}</span>
        <span class="nbr-comment-tabs__count">{{ chapterCount }}</span>
    </div>
</template>

<style scoped>
.nbr-comment-tabs__single {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    height: var(--control-h-sm);
    padding-inline: var(--space-2);
    user-select: none;
}

.nbr-comment-tabs__icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-main);
}

.nbr-comment-tabs__title {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 18px;
    color: var(--text-main);
}

.nbr-comment-tabs__count {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    color: var(--text-muted);
}
</style>
