<script setup lang="ts">
import {Input, Select, Separator, Skeleton, Textarea} from "@notnotype/nb-ui/components";
import type {ChapterKind} from "@notnotype/nb-site-novels-contract/constants";
import {CHAPTER_KINDS, NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import {computed} from "vue";

import {useNovelsText} from "../../text";

const props = defineProps<{
    kind: ChapterKind;
    title: string;
    authorNote: string;
    /** 目录收起的专注态：稿面从 720 平滑加宽到 760。 */
    focus: boolean;
    compact: boolean;
    /** 作品已下架：标题、类型与作者的话只读。 */
    readonly: boolean;
    /** 章节草稿正在加载或正在切章：输入暂不可用。 */
    loading: boolean;
}>();

const emit = defineEmits<{
    (event: "update:kind", value: ChapterKind): void;
    (event: "update:title", value: string): void;
    (event: "update:authorNote", value: string): void;
}>();

const t = useNovelsText();
const kindOptions = computed(() => CHAPTER_KINDS.map((k) => ({value: k, label: t(`chapterKind.${k}` as const)})));
const locked = computed(() => props.readonly || props.loading);

function onKind(value: string | number | null | undefined): void {
    if (typeof value === "string" && (CHAPTER_KINDS as readonly string[]).includes(value)) emit("update:kind", value as ChapterKind);
}
</script>

<template>
    <article
        class="spp"
        :class="{'spp--focus': focus, 'spp--compact': compact}"
        :aria-busy="loading"
        data-studio-paper
    >
        <div class="spp__content">
            <div class="spp__title-row">
                <div class="spp__kind">
                    <Select
                        :model-value="kind"
                        :options="kindOptions"
                        size="sm"
                        :disabled="locked"
                        :aria-label="t('studio.paper.kind')"
                        data-studio-chapter-kind
                        @update:model-value="onKind"
                    />
                </div>
                <div class="spp__title">
                    <Input
                        :model-value="title"
                        variant="inline"
                        :maxlength="80"
                        :disabled="locked"
                        :placeholder="t('studio.paper.titlePlaceholder')"
                        :aria-label="t('studio.paper.titleLabel')"
                        data-studio-chapter-title
                        data-editor-title
                        @update:model-value="emit('update:title', $event)"
                    />
                </div>
            </div>

            <Separator />

            <slot name="editor" />

            <section class="spp__note" :aria-label="t('studio.paper.authorNote')">
                <div class="spp__note-head">
                    <span class="spp__note-label">{{ t("studio.paper.authorNote") }}</span>
                    <span class="spp__note-count" data-studio-author-note-count>
                        {{ authorNote.length }} / {{ NOVELS_LIMITS.chapterAuthorNoteMax }}
                    </span>
                </div>
                <Textarea
                    :model-value="authorNote"
                    autosize
                    :min-rows="2"
                    :max-rows="6"
                    :maxlength="NOVELS_LIMITS.chapterAuthorNoteMax"
                    :disabled="locked"
                    size="sm"
                    :placeholder="t('studio.paper.authorNotePlaceholder')"
                    :aria-label="t('studio.paper.authorNote')"
                    data-studio-author-note
                    @update:model-value="emit('update:authorNote', $event)"
                />
            </section>
        </div>

        <Transition name="spp-veil">
            <div v-if="loading" class="spp__veil" role="status" aria-live="polite" data-studio-skeleton>
                <span class="spp__sr-only">{{ t("studio.paper.loading") }}</span>
                <Skeleton width="92%" height="18px" />
                <Skeleton width="100%" height="18px" />
                <Skeleton width="76%" height="18px" />
            </div>
        </Transition>
    </article>
</template>

<style scoped>
.spp {
    position: relative;
    width: min(720px, 100%);
    margin-inline: auto;
    background-color: var(--page-surface, var(--bg-panel));
    border: var(--border-w) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: var(--radius-panel);
    box-shadow: var(--page-lift, var(--shell-card-shadow));
    padding: 40px 56px 48px;
    transition: width var(--motion-layout) var(--ease-layout);
}

.spp--focus {
    width: min(760px, 100%);
}

.spp--compact {
    border-radius: var(--radius-control);
    padding: 18px 16px 28px;
}

.spp__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.spp[aria-busy="true"] .spp__content {
    opacity: 0.55;
}

.spp__title-row {
    display: flex;
    align-items: center;
    gap: var(--space-5);
}

.spp--compact .spp__title-row {
    gap: var(--space-3);
}

.spp__kind {
    width: 84px;
    flex-shrink: 0;
}

.spp__title {
    flex: 1;
    min-width: 0;
    padding-inline: var(--space-4);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.35;
    color: var(--page-ink, var(--text-main));
}

.spp--compact .spp__title {
    padding-inline: var(--space-2);
}

.spp__note {
    margin-top: var(--space-4);
    padding-top: var(--space-6);
    border-top: var(--border-w) dashed var(--page-rule, var(--divider));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.spp__note-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
}

.spp__note-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.spp__note-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 换章加载时盖在正文上的骨架：只画几行占位，不移动版面。 */
.spp__veil {
    position: absolute;
    inset: 120px 56px auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    pointer-events: none;
}

.spp--compact .spp__veil {
    inset-inline: 16px;
}

.spp__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.spp-veil-enter-active,
.spp-veil-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.spp-veil-enter-from,
.spp-veil-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .spp,
    .spp__content,
    .spp-veil-enter-active,
    .spp-veil-leave-active {
        transition-duration: 0.01ms;
    }
}
</style>
