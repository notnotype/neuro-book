<script setup lang="ts">
/**
 * 发现页书目条目（开放式出版社书目版式）。
 * - 无四边实框与常驻白盒投影，底部 1px `--page-rule` 发丝线分隔，悬停原地淡入轻纸晕。
 * - 整卡点击使用覆层语义 `<a>`，底部标签按钮使用 nb-ui `Button size="xs"` 与其平级叠放，杜绝按钮嵌套。
 * - `skeleton` 分支复用完全一致的定高五轨结构，保证骨架与实卡高度差为 0。
 */
import {Button, Skeleton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsDiscoverCover from "./NovelsDiscoverCover.vue";
import {
    AI_DISCLOSURE_LABELS,
    formatWordCount,
    formatWorkDate,
    SERIAL_STATUS_LABELS,
    splitHighlightSegments,
    type AiDisclosure,
    type DiscoverWork,
    type SerialStatus,
} from "./model";

const props = withDefaults(
    defineProps<{
        readonly work?: DiscoverWork;
        readonly skeleton?: boolean;
        readonly highlightQuery?: string;
        readonly activeTag?: string;
        readonly compact?: boolean;
        readonly animateEnter?: boolean;
        readonly enterIndex?: number;
    }>(),
    {
        work: undefined,
        skeleton: false,
        highlightQuery: "",
        activeTag: "",
        compact: false,
        animateEnter: false,
        enterIndex: 0,
    },
);

const emit = defineEmits<{
    (event: "open-work", workId: string): void;
    (event: "select-tag", tag: string): void;
}>();

const maxVisibleTags = computed(() => (props.compact ? 2 : 3));

const visibleTags = computed(() => {
    if (!props.work) return [];
    const tags = props.work.tags;
    const limit = maxVisibleTags.value;
    if (props.activeTag && tags.includes(props.activeTag) && !tags.slice(0, limit).includes(props.activeTag)) {
        return [props.activeTag, ...tags.filter((tag) => tag !== props.activeTag)].slice(0, limit);
    }
    return tags.slice(0, limit);
});

const overflowTagCount = computed(() => {
    if (!props.work) return 0;
    return Math.max(0, props.work.tags.length - visibleTags.value.length);
});

const titleSegments = computed(() => splitHighlightSegments(props.work?.title ?? "", props.highlightQuery));
const authorSegments = computed(() => splitHighlightSegments(props.work?.author.displayName ?? "", props.highlightQuery));
const synopsisSegments = computed(() => splitHighlightSegments(props.work?.synopsis ?? "", props.highlightQuery));

const updatedDateText = computed(() => {
    if (!props.work) return "";
    return formatWorkDate(props.work.lastChapterPublishedAt ?? props.work.updatedAt);
});

const enterStyle = computed(() => {
    if (!props.animateEnter) return undefined;
    return {"--nd-enter-step": String(Math.min(Math.max(0, props.enterIndex), 5))};
});

function shortStatusLabel(status: SerialStatus): string {
    if (status === "hiatus") return "暂停";
    return SERIAL_STATUS_LABELS[status];
}

function aiIconClass(ai: AiDisclosure): string {
    if (ai === "ai_assisted") return "i-lucide-sparkles";
    if (ai === "ai_generated") return "i-lucide-bot";
    return "";
}
</script>

<template>
    <article
        v-if="props.skeleton || !props.work"
        class="nd-card nd-card--skeleton"
        aria-hidden="true"
        data-discover-skeleton-card
    >
        <div class="nd-card__inner">
            <div class="nd-card__cover-skeleton">
                <Skeleton shape="block" width="100%" height="100%" />
            </div>
            <div class="nd-card__body">
                <div class="nd-card__head">
                    <Skeleton shape="text" width="62%" height="18px" />
                    <Skeleton shape="text" width="42px" height="13px" class="nd-card__sk-end" />
                </div>
                <div class="nd-card__byline">
                    <Skeleton shape="text" width="56px" height="12px" />
                    <Skeleton shape="text" width="50px" height="12px" class="nd-card__sk-end" />
                </div>
                <div class="nd-card__synopsis nd-card__synopsis--skeleton">
                    <Skeleton shape="text" width="100%" height="13px" />
                    <Skeleton shape="text" width="76%" height="13px" />
                </div>
                <div class="nd-card__metrics">
                    <Skeleton shape="text" width="54px" height="12px" />
                    <Skeleton shape="text" width="34px" height="12px" />
                    <Skeleton shape="text" width="68px" height="12px" class="nd-card__sk-end" />
                </div>
                <div class="nd-card__tags">
                    <Skeleton shape="block" width="44px" height="22px" class="nd-card__sk-tag" />
                    <Skeleton shape="block" width="44px" height="22px" class="nd-card__sk-tag" />
                </div>
            </div>
        </div>
    </article>

    <article
        v-else
        class="nd-card"
        :class="{'nd-card--enter': props.animateEnter}"
        :style="enterStyle"
        :data-discover-card="props.work.id"
    >
        <a
            :href="`#work-${props.work.id}`"
            class="nd-card__overlay nb-ui-focus-ring"
            :aria-label="`查看作品《${props.work.title}》`"
            :data-discover-work-link="props.work.id"
            @click.prevent="emit('open-work', props.work.id)"
        />

        <div class="nd-card__inner">
            <NovelsDiscoverCover
                :title="props.work.title"
                :author-name="props.work.author.displayName"
                :cover-url="props.work.coverUrl"
                :theme-color="props.work.themeColor"
                size="md"
            />

            <div class="nd-card__body">
                <div class="nd-card__head">
                    <h2 class="nd-card__title" :title="props.work.title">
                        <template v-for="(seg, idx) in titleSegments" :key="idx">
                            <mark v-if="seg.matched" class="nd-mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </h2>
                    <span
                        class="nd-card__status select-none"
                        :class="`nd-card__status--${props.work.serialStatus}`"
                    >
                        <span
                            v-if="props.work.serialStatus !== 'ongoing'"
                            class="nd-card__status-dot"
                            aria-hidden="true"
                        />
                        <span>{{ shortStatusLabel(props.work.serialStatus) }}</span>
                    </span>
                </div>

                <div class="nd-card__byline">
                    <span class="nd-card__author">
                        <template v-for="(seg, idx) in authorSegments" :key="idx">
                            <mark v-if="seg.matched" class="nd-mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </span>
                    <span class="nd-card__ai select-none">
                        <span
                            v-if="aiIconClass(props.work.aiDisclosure)"
                            :class="aiIconClass(props.work.aiDisclosure)"
                            class="nd-card__ai-icon"
                            aria-hidden="true"
                        />
                        <span>{{ AI_DISCLOSURE_LABELS[props.work.aiDisclosure] }}</span>
                    </span>
                </div>

                <p class="nd-card__synopsis select-text">
                    <template v-for="(seg, idx) in synopsisSegments" :key="idx">
                        <mark v-if="seg.matched" class="nd-mark">{{ seg.text }}</mark>
                        <template v-else>{{ seg.text }}</template>
                    </template>
                </p>

                <div class="nd-card__metrics select-none tabular-nums">
                    <span class="nd-card__words">{{ formatWordCount(props.work.wordCount) }}</span>
                    <span class="nd-card__chapters">{{ props.work.publishedChapterCount }} 章</span>
                    <span class="nd-card__updated">{{ updatedDateText }}</span>
                </div>

                <div class="nd-card__tags" role="group" :aria-label="`${props.work.title} 的标签`">
                    <Button
                        v-for="tag in visibleTags"
                        :key="tag"
                        :variant="tag === props.activeTag ? 'accent' : 'subtle'"
                        size="xs"
                        class="nd-card__tag-btn"
                        :aria-pressed="tag === props.activeTag"
                        :data-discover-tag="tag"
                        @click="emit('select-tag', tag)"
                    >
                        {{ tag }}
                    </Button>
                    <span v-if="overflowTagCount > 0" class="nd-card__tag-more select-none tabular-nums">
                        +{{ overflowTagCount }}
                    </span>
                </div>
            </div>
        </div>
    </article>
</template>

<style scoped>
.nd-card {
    position: relative;
    box-sizing: border-box;
    padding: 20px 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

/* 悬停时铺一层极轻纸晕，外扩落在容器留白内，不移动书封左缘、不变高。 */
.nd-card:not(.nd-card--skeleton)::before {
    content: "";
    position: absolute;
    inset: 4px -12px;
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--page-surface) 76%, transparent);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
    pointer-events: none;
}

.nd-card:not(.nd-card--skeleton):hover::before {
    opacity: 1;
}

.nd-card--enter {
    animation-name: nd-card-enter;
    animation-duration: var(--motion-move);
    animation-timing-function: var(--ease-layout);
    animation-fill-mode: both;
    animation-delay: calc(var(--nd-enter-step, 0) * var(--motion-fast) * 0.25);
}

@keyframes nd-card-enter {
    from {
        opacity: 0;
        transform: translateY(8px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.nd-card__overlay {
    position: absolute;
    inset: 4px -12px;
    z-index: 1;
    border-radius: var(--radius-panel);
    text-decoration: none;
}

.nd-card__inner {
    position: relative;
    display: grid;
    grid-template-columns: 100px minmax(0, 1fr);
    gap: 18px;
    align-items: start;
    min-width: 0;
}

.nd-card__cover-skeleton {
    width: 100px;
    height: 150px;
    overflow: hidden;
    border-radius: calc(var(--radius-control) - var(--space-1));
}

.nd-card__body {
    display: flex;
    flex-direction: column;
    height: 150px;
    min-width: 0;
}

.nd-card__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 72px;
    align-items: center;
    gap: var(--space-5);
    height: 24px;
    min-width: 0;
}

.nd-card__title {
    margin: 0;
    overflow: hidden;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-card__status {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    white-space: nowrap;
}

.nd-card__status-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: var(--radius-pill);
    background-color: var(--text-muted);
}

.nd-card__status--completed {
    color: var(--text-secondary);
}

.nd-card__status--completed .nd-card__status-dot {
    background-color: var(--status-success);
}

.nd-card__status--hiatus .nd-card__status-dot {
    background-color: var(--status-warning);
}

.nd-card__byline {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 72px;
    align-items: center;
    gap: var(--space-5);
    height: 20px;
    margin-top: var(--space-2);
    min-width: 0;
}

.nd-card__author {
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-card__ai {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    white-space: nowrap;
}

.nd-card__ai-icon {
    width: 11px;
    height: 11px;
    flex: none;
}

.nd-card__synopsis {
    display: -webkit-box;
    height: 40px;
    margin: var(--space-4) 0 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

.nd-card__synopsis--skeleton {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
}

.nd-card__metrics {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    height: 18px;
    margin-top: 10px;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    white-space: nowrap;
}

.nd-card__words {
    min-width: 64px;
}

.nd-card__chapters {
    min-width: 44px;
}

.nd-card__updated {
    margin-left: auto;
}

.nd-card__tags {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 24px;
    margin-top: auto;
    min-width: 0;
}

.nd-card__tag-btn {
    position: relative;
    z-index: 2;
    flex: 0 0 auto;
}

.nd-card__tag-more {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 24px;
    white-space: nowrap;
}

.nd-card__sk-end {
    justify-self: end;
    margin-left: auto;
}

.nd-card__sk-tag {
    border-radius: var(--radius-button-sm);
}

.nd-mark {
    border-radius: var(--space-1);
    background-color: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--page-ink);
}

@media (prefers-reduced-motion: reduce) {
    .nd-card--enter {
        animation: none;
    }
}

@container ns-shell (max-width: 720px) {
    .nd-card {
        padding: 16px 0;
    }

    .nd-card:not(.nd-card--skeleton)::before,
    .nd-card__overlay {
        inset: 2px -8px;
    }

    .nd-card__inner {
        grid-template-columns: 88px minmax(0, 1fr);
        gap: 14px;
    }

    .nd-card__cover-skeleton {
        width: 88px;
        height: 132px;
    }

    .nd-card__body {
        height: 132px;
    }

    .nd-card__head {
        grid-template-columns: minmax(0, 1fr) 68px;
        gap: var(--space-4);
        height: 22px;
    }

    .nd-card__title {
        line-height: 22px;
    }

    .nd-card__byline {
        grid-template-columns: minmax(0, 1fr) 68px;
        gap: var(--space-4);
        height: 18px;
        margin-top: var(--space-1);
    }

    .nd-card__synopsis {
        height: 36px;
        margin-top: var(--space-3);
        line-height: 18px;
    }

    .nd-card__metrics {
        gap: var(--space-3);
        height: 16px;
        margin-top: var(--space-4);
        line-height: 16px;
    }

    .nd-card__words {
        min-width: 58px;
    }

    .nd-card__chapters {
        min-width: 38px;
    }
}
</style>
