<script setup lang="ts">
/**
 * 作者公开主页书目条目（复制自 `w00062-t03/NovelsDiscoverCard.vue`）。
 *
 * 真实实现说明：
 * - 落地到 `packages/nb-site-novels-web` 时直接给 `src/components/discover/DiscoverCard.vue`
 *   新增 `showAuthor?: boolean`（默认 `true`）与入场方向控制，不另保留第二套卡片组件。
 * - `showAuthor` 为 `false` 时移除重复的作者名行，避免左空右悬；将创作标注并入指标行的
 *   固定最小宽列中，把释放的一行交给作品简介（固定三行），卡片总高与护封依然严格齐平。
 * - `skeleton` 分支复刻相同的轨道结构，保证骨架与实卡高度差为 0。
 */
import {Button, Skeleton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsDiscoverCover from "../w00062-t03/NovelsDiscoverCover.vue";
import {
    AI_DISCLOSURE_LABELS,
    formatWordCount,
    formatWorkDate,
    SERIAL_STATUS_LABELS,
    splitHighlightSegments,
    type AiDisclosure,
    type DiscoverWork,
    type SerialStatus,
} from "../w00062-t03/model";

const props = withDefaults(
    defineProps<{
        readonly work?: DiscoverWork;
        readonly skeleton?: boolean;
        readonly showAuthor?: boolean;
        readonly highlightQuery?: string;
        readonly activeTag?: string;
        readonly compact?: boolean;
        readonly animateEnter?: boolean;
        readonly enterDirection?: "up" | "left" | "right";
        readonly enterIndex?: number;
    }>(),
    {
        work: undefined,
        skeleton: false,
        showAuthor: true,
        highlightQuery: "",
        activeTag: "",
        compact: false,
        animateEnter: false,
        enterDirection: "up",
        enterIndex: 0,
    },
);

const emit = defineEmits<{
    (event: "open-work", workId: string): void;
    (event: "select-tag", tag: string): void;
}>();

const visibleTags = computed(() => {
    if (!props.work) return [];
    const tags = props.work.tags;
    const limit = props.compact ? 2 : 3;
    if (props.activeTag !== "" && tags.includes(props.activeTag) && !tags.slice(0, limit).includes(props.activeTag)) {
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
    return {"--na-enter-step": String(Math.min(Math.max(0, props.enterIndex), 5))};
});

function shortStatusLabel(status: SerialStatus): string {
    return status === "hiatus" ? "暂停" : SERIAL_STATUS_LABELS[status];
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
        class="na-card na-card--skeleton"
        aria-hidden="true"
        data-author-skeleton-card
    >
        <div class="na-card__inner">
            <div class="na-card__cover-skeleton">
                <Skeleton shape="block" width="100%" height="100%" />
            </div>
            <div class="na-card__body">
                <div class="na-card__head">
                    <Skeleton shape="text" width="62%" height="18px" />
                    <Skeleton shape="text" width="42px" height="13px" class="na-card__sk-end" />
                </div>
                <div v-if="props.showAuthor" class="na-card__byline">
                    <Skeleton shape="text" width="56px" height="12px" />
                    <Skeleton shape="text" width="50px" height="12px" class="na-card__sk-end" />
                </div>
                <div
                    class="na-card__synopsis na-card__synopsis--skeleton"
                    :class="{'na-card__synopsis--expanded': !props.showAuthor}"
                >
                    <Skeleton shape="text" width="100%" height="12px" />
                    <Skeleton shape="text" :width="props.showAuthor ? '76%' : '92%'" height="12px" />
                    <Skeleton v-if="!props.showAuthor" shape="text" width="68%" height="12px" />
                </div>
                <div class="na-card__metrics">
                    <Skeleton shape="text" width="54px" height="12px" />
                    <Skeleton shape="text" width="34px" height="12px" />
                    <Skeleton v-if="!props.showAuthor" shape="text" width="44px" height="12px" />
                    <Skeleton shape="text" width="68px" height="12px" class="na-card__sk-end" />
                </div>
                <div class="na-card__tags">
                    <Skeleton shape="block" width="44px" height="22px" class="na-card__sk-tag" />
                    <Skeleton shape="block" width="44px" height="22px" class="na-card__sk-tag" />
                </div>
            </div>
        </div>
    </article>

    <article
        v-else
        class="na-card"
        :class="props.animateEnter ? ['na-card--enter', `na-card--enter-${props.enterDirection}`] : undefined"
        :style="enterStyle"
        :data-author-work-card="props.work.id"
    >
        <a
            :href="`#work-${props.work.id}`"
            class="na-card__overlay nb-ui-focus-ring"
            :aria-label="`查看作品《${props.work.title}》`"
            :data-author-work-link="props.work.id"
            @click.prevent="emit('open-work', props.work.id)"
        />

        <div class="na-card__inner">
            <NovelsDiscoverCover
                :title="props.work.title"
                :author-name="props.work.author.displayName"
                :cover-url="props.work.coverUrl"
                :theme-color="props.work.themeColor"
                size="md"
            />

            <div class="na-card__body">
                <div class="na-card__head">
                    <h3 class="na-card__title" :title="props.work.title" data-author-card-field="title">
                        <template v-for="(seg, idx) in titleSegments" :key="idx">
                            <mark v-if="seg.matched" class="na-mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </h3>
                    <span
                        class="na-card__status select-none"
                        :class="`na-card__status--${props.work.serialStatus}`"
                    >
                        <span
                            v-if="props.work.serialStatus !== 'ongoing'"
                            class="na-card__status-dot"
                            aria-hidden="true"
                        />
                        <span>{{ shortStatusLabel(props.work.serialStatus) }}</span>
                    </span>
                </div>

                <div v-if="props.showAuthor" class="na-card__byline">
                    <span class="na-card__author" data-author-card-field="author">
                        <template v-for="(seg, idx) in authorSegments" :key="idx">
                            <mark v-if="seg.matched" class="na-mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </span>
                    <span class="na-card__ai select-none">
                        <span
                            v-if="aiIconClass(props.work.aiDisclosure)"
                            :class="aiIconClass(props.work.aiDisclosure)"
                            class="na-card__ai-icon"
                            aria-hidden="true"
                        />
                        <span>{{ AI_DISCLOSURE_LABELS[props.work.aiDisclosure] }}</span>
                    </span>
                </div>

                <p
                    class="na-card__synopsis select-text"
                    :class="{'na-card__synopsis--expanded': !props.showAuthor}"
                >
                    <template v-for="(seg, idx) in synopsisSegments" :key="idx">
                        <mark v-if="seg.matched" class="na-mark">{{ seg.text }}</mark>
                        <template v-else>{{ seg.text }}</template>
                    </template>
                </p>

                <div class="na-card__metrics select-none tabular-nums">
                    <span class="na-card__words">{{ formatWordCount(props.work.wordCount) }}</span>
                    <span class="na-card__chapters">{{ props.work.publishedChapterCount }} 章</span>
                    <span v-if="!props.showAuthor" class="na-card__ai na-card__ai--inline">
                        <span
                            v-if="aiIconClass(props.work.aiDisclosure)"
                            :class="aiIconClass(props.work.aiDisclosure)"
                            class="na-card__ai-icon"
                            aria-hidden="true"
                        />
                        <span>{{ AI_DISCLOSURE_LABELS[props.work.aiDisclosure] }}</span>
                    </span>
                    <span class="na-card__updated">{{ updatedDateText }}</span>
                </div>

                <div class="na-card__tags" role="group" :aria-label="`${props.work.title} 的标签`">
                    <Button
                        v-for="tag in visibleTags"
                        :key="tag"
                        :variant="tag === props.activeTag ? 'accent' : 'subtle'"
                        size="xs"
                        class="na-card__tag-btn"
                        :aria-pressed="tag === props.activeTag"
                        :data-author-card-tag="tag"
                        @click="emit('select-tag', tag)"
                    >
                        {{ tag }}
                    </Button>
                    <span v-if="overflowTagCount > 0" class="na-card__tag-more select-none tabular-nums">
                        +{{ overflowTagCount }}
                    </span>
                </div>
            </div>
        </div>
    </article>
</template>

<style scoped>
.na-card {
    position: relative;
    box-sizing: border-box;
    padding: 20px 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

/* 悬停铺一层极轻纸晕，外扩落在容器留白内，不移动书封左缘、不变高。 */
.na-card:not(.na-card--skeleton)::before {
    content: "";
    position: absolute;
    inset: 4px -12px;
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--page-surface) 76%, transparent);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
    pointer-events: none;
}

.na-card:not(.na-card--skeleton):hover::before {
    opacity: 1;
}

.na-card--enter {
    animation-duration: var(--motion-move);
    animation-timing-function: var(--ease-layout);
    animation-fill-mode: both;
    animation-delay: calc(var(--na-enter-step, 0) * var(--motion-fast) * 0.25);
}

.na-card--enter-up {
    animation-name: na-card-enter-up;
}

.na-card--enter-left {
    animation-name: na-card-enter-left;
}

.na-card--enter-right {
    animation-name: na-card-enter-right;
}

@keyframes na-card-enter-up {
    from {
        opacity: 0;
        transform: translateY(8px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes na-card-enter-left {
    from {
        opacity: 0;
        transform: translateX(6px);
    }

    to {
        opacity: 1;
        transform: translateX(0);
    }
}

@keyframes na-card-enter-right {
    from {
        opacity: 0;
        transform: translateX(-6px);
    }

    to {
        opacity: 1;
        transform: translateX(0);
    }
}

@keyframes na-card-enter-reduced {
    from {
        opacity: 0;
        transform: none;
    }

    to {
        opacity: 1;
        transform: none;
    }
}

.na-card__overlay {
    position: absolute;
    inset: 4px -12px;
    z-index: 1;
    border-radius: var(--radius-panel);
    text-decoration: none;
}

.na-card__inner {
    position: relative;
    display: grid;
    grid-template-columns: 100px minmax(0, 1fr);
    gap: 18px;
    align-items: start;
    min-width: 0;
}

.na-card__cover-skeleton {
    width: 100px;
    height: 150px;
    overflow: hidden;
    border-radius: calc(var(--radius-control) - var(--space-1));
}

.na-card__body {
    display: flex;
    flex-direction: column;
    height: 150px;
    min-width: 0;
}

.na-card__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 72px;
    align-items: center;
    gap: var(--space-5);
    height: 24px;
    min-width: 0;
}

.na-card__title {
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

.na-card__status {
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

.na-card__status-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: var(--radius-pill);
    background-color: var(--text-muted);
}

.na-card__status--completed {
    color: var(--text-secondary);
}

.na-card__status--completed .na-card__status-dot {
    background-color: var(--status-success);
}

.na-card__status--hiatus .na-card__status-dot {
    background-color: var(--status-warning);
}

.na-card__byline {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 72px;
    align-items: center;
    gap: var(--space-5);
    height: 20px;
    margin-top: var(--space-2);
    min-width: 0;
}

.na-card__author {
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.na-card__ai {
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

.na-card__ai--inline {
    justify-content: flex-start;
    min-width: 58px;
    line-height: 18px;
}

.na-card__ai-icon {
    width: 11px;
    height: 11px;
    flex: none;
}

.na-card__synopsis {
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

.na-card__synopsis--expanded {
    height: 60px;
    -webkit-line-clamp: 3;
}

.na-card__synopsis--skeleton {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-4);
}

.na-card__metrics {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    height: 18px;
    margin-top: 10px;
    min-width: 0;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    white-space: nowrap;
}

.na-card__words {
    min-width: 60px;
}

.na-card__chapters {
    min-width: 40px;
}

.na-card__updated {
    margin-left: auto;
}

.na-card__tags {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 24px;
    margin-top: auto;
    min-width: 0;
}

.na-card__tag-btn {
    position: relative;
    z-index: 2;
    flex: 0 0 auto;
}

.na-card__tag-more {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 24px;
    white-space: nowrap;
}

.na-card__sk-end {
    justify-self: end;
    margin-left: auto;
}

.na-card__sk-tag {
    border-radius: var(--radius-button-sm);
}

.na-mark {
    border-radius: var(--space-1);
    background-color: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--page-ink);
}

@media (prefers-reduced-motion: reduce) {
    .na-card--enter {
        animation-name: na-card-enter-reduced;
        animation-duration: var(--motion-base);
    }
}

@container ns-shell (max-width: 720px) {
    .na-card {
        padding: 16px 0;
    }

    .na-card:not(.na-card--skeleton)::before,
    .na-card__overlay {
        inset: 2px -8px;
    }

    .na-card__inner {
        grid-template-columns: 88px minmax(0, 1fr);
        gap: 14px;
    }

    .na-card__cover-skeleton {
        width: 88px;
        height: 132px;
    }

    .na-card__body {
        height: 132px;
    }

    .na-card__head {
        grid-template-columns: minmax(0, 1fr) 68px;
        gap: var(--space-4);
        height: 22px;
    }

    .na-card__title {
        line-height: 22px;
    }

    .na-card__byline {
        grid-template-columns: minmax(0, 1fr) 68px;
        gap: var(--space-4);
        height: 18px;
        margin-top: var(--space-1);
    }

    .na-card__synopsis {
        height: 36px;
        margin-top: var(--space-2);
        line-height: 18px;
    }

    .na-card__synopsis--expanded {
        height: 54px;
    }

    .na-card__synopsis--skeleton {
        gap: var(--space-3);
    }

    .na-card__metrics {
        gap: var(--space-3);
        height: 16px;
        margin-top: var(--space-4);
        line-height: 16px;
    }

    .na-card__words {
        min-width: 54px;
    }

    .na-card__chapters {
        min-width: 34px;
    }

    .na-card__ai--inline {
        min-width: 48px;
        line-height: 16px;
    }
}
</style>
