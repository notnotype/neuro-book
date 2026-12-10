<script setup lang="ts">
import {Button, Skeleton} from "@notnotype/nb-ui/components";
import {novelsPagePath, type WorkSummary} from "@notnotype/nb-site-novels-contract/constants";
import {computed} from "vue";

import {authorPath} from "../../author-path";
import {useNovelsText} from "../../text";
import WorkCover from "../WorkCover.vue";
import {highlightSegments} from "./highlight";
import {formatWords} from "./words";

const props = withDefaults(
    defineProps<{
        /** 作品摘要；`skeleton` 为假时必给。 */
        readonly work?: WorkSummary;
        /** 骨架：与真实条目同一套定高轨道，所以两者等高。 */
        readonly skeleton?: boolean;
        /** 搜索词：标题、作者显示名与简介里的命中处标亮。副标题与用户名不在后端的搜索范围里，不标。 */
        readonly highlightQuery?: string;
        /** 当前的标签筛选；它所在的标签按下去是“取消”。 */
        readonly activeTag?: string;
        /** 窄屏：标签只留两个。 */
        readonly compact?: boolean;
        /**
         * 写不写作者署名行；作者主页里每一条的作者都是页头那位，署名只会重复，传假。
         * 署名行不写时，创作标注并进指标行，释放出来的一行交给简介（三行），条目高度不变。
         */
        readonly showAuthor?: boolean;
        /** 追加批次里的序号，有值才播入场；首次出现与整批刷新不播（换页与阶段切换自己有淡入）。 */
        readonly enterIndex?: number | null;
    }>(),
    {work: undefined, skeleton: false, highlightQuery: "", activeTag: "", compact: false, showAuthor: true, enterIndex: null},
);

const emit = defineEmits<{
    (event: "select-tag", tag: string): void;
}>();

const t = useNovelsText();

const visibleTagLimit = computed(() => (props.compact ? 2 : 3));
const visibleTags = computed(() => {
    const tags = props.work?.tags ?? [];
    const limit = visibleTagLimit.value;
    // 正在筛选的标签即使排在后面也要看得见，否则按下去的那一枚找不到。
    if (props.activeTag !== "" && tags.includes(props.activeTag) && !tags.slice(0, limit).includes(props.activeTag)) {
        return [props.activeTag, ...tags.filter((tag) => tag !== props.activeTag)].slice(0, limit);
    }
    return tags.slice(0, limit);
});
const hiddenTagCount = computed(() => Math.max(0, (props.work?.tags.length ?? 0) - visibleTags.value.length));

const titleSegments = computed(() => highlightSegments(props.work?.title ?? "", props.highlightQuery));
const authorSegments = computed(() => highlightSegments(props.work?.author.displayName ?? "", props.highlightQuery));
const synopsisSegments = computed(() => highlightSegments(props.work?.synopsis ?? "", props.highlightQuery));

const wordsText = computed(() => formatWords(t, props.work?.wordCount ?? 0));
const updatedText = computed(() => (props.work === undefined ? "" : (props.work.lastChapterPublishedAt ?? props.work.updatedAt).slice(0, 10)));

const enterStyle = computed(() => (props.enterIndex === null ? undefined : {"--dc-enter-step": String(Math.min(Math.max(0, props.enterIndex), 5))}));

/** 创作标注：人工原创是常态，只有 AI 参与的才配图标。 */
function aiIcon(ai: WorkSummary["aiDisclosure"]): string {
    if (ai === "ai_assisted") return "i-lucide-sparkles";
    if (ai === "ai_generated") return "i-lucide-bot";
    return "";
}
</script>

<template>
    <article v-if="skeleton || work === undefined" class="dc-card dc-card--skeleton" aria-hidden="true" data-discover-skeleton>
        <div class="dc-card__inner">
            <div class="dc-card__cover-skeleton">
                <Skeleton shape="block" width="100%" height="100%" />
            </div>
            <div class="dc-card__body">
                <div class="dc-card__head">
                    <Skeleton shape="text" width="62%" height="18px" />
                </div>
                <div v-if="showAuthor" class="dc-card__byline">
                    <Skeleton shape="text" width="56px" height="12px" />
                </div>
                <div class="dc-card__synopsis dc-card__synopsis--skeleton" :class="{'dc-card__synopsis--tall': !showAuthor}">
                    <Skeleton shape="text" width="100%" height="13px" />
                    <Skeleton shape="text" :width="showAuthor ? '76%' : '92%'" height="13px" />
                    <Skeleton v-if="!showAuthor" shape="text" width="68%" height="13px" />
                </div>
                <div class="dc-card__metrics">
                    <Skeleton shape="text" width="54px" height="12px" />
                    <Skeleton shape="text" width="34px" height="12px" />
                </div>
                <div class="dc-card__tags">
                    <Skeleton shape="block" width="44px" height="22px" />
                    <Skeleton shape="block" width="44px" height="22px" />
                </div>
            </div>
        </div>
    </article>

    <article v-else class="dc-card" :class="{'dc-card--enter': enterIndex !== null}" :style="enterStyle" :data-work-card="work.id">
        <div class="dc-card__inner">
            <WorkCover :title="work.title" :author-name="work.author.displayName" :cover-url="work.coverUrl" :theme-color="work.themeColor" size="card" />

            <div class="dc-card__body">
                <div class="dc-card__head">
                    <!-- 整条可点：链接的伪元素铺满条目，标签按钮叠在它上面（`.dc-card__tag`），所以不会按钮套链接。 -->
                    <h2 class="dc-card__title" :title="work.title" data-discover-field="title">
                        <RouterLink :to="novelsPagePath.work(work.id)" class="dc-card__link">
                            <template v-for="(segment, index) in titleSegments" :key="index">
                                <mark v-if="segment.matched" class="dc-mark">{{ segment.text }}</mark>
                                <template v-else>{{ segment.text }}</template>
                            </template>
                        </RouterLink>
                    </h2>
                    <span class="dc-card__status" :data-serial-status="work.serialStatus">
                        <span v-if="work.serialStatus !== 'ongoing'" class="dc-card__status-dot" aria-hidden="true" />
                        <span>{{ t(`serialStatus.${work.serialStatus}` as const) }}</span>
                    </span>
                </div>

                <div v-if="showAuthor" class="dc-card__byline">
                    <span class="dc-card__author" data-discover-field="author">
                        <!-- 链接叠在整条链接的伪元素（z-index 1）之上，点作者名去主页、不去作品页；它自己截断，焦点环画在里面免得被截。 -->
                        <RouterLink :to="authorPath(work.author.username)" class="dc-card__author-link nb-ui-focus-ring-inset" data-discover-author-link>
                            <template v-for="(segment, index) in authorSegments" :key="index">
                                <mark v-if="segment.matched" class="dc-mark">{{ segment.text }}</mark>
                                <template v-else>{{ segment.text }}</template>
                            </template>
                        </RouterLink>
                    </span>
                    <span class="dc-card__ai">
                        <span v-if="aiIcon(work.aiDisclosure)" :class="[aiIcon(work.aiDisclosure), 'dc-card__ai-icon']" aria-hidden="true" />
                        <span>{{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}</span>
                    </span>
                </div>

                <p class="dc-card__synopsis" :class="{'dc-card__synopsis--tall': !showAuthor}" data-discover-field="synopsis">
                    <template v-for="(segment, index) in synopsisSegments" :key="index">
                        <mark v-if="segment.matched" class="dc-mark">{{ segment.text }}</mark>
                        <template v-else>{{ segment.text }}</template>
                    </template>
                </p>

                <div class="dc-card__metrics">
                    <span class="dc-card__words">{{ wordsText }}</span>
                    <span class="dc-card__chapters">{{ t("common.chaptersUnit", {count: work.publishedChapterCount}) }}</span>
                    <span v-if="!showAuthor" class="dc-card__ai dc-card__ai--inline">
                        <span v-if="aiIcon(work.aiDisclosure)" :class="[aiIcon(work.aiDisclosure), 'dc-card__ai-icon']" aria-hidden="true" />
                        <span>{{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}</span>
                    </span>
                    <span class="dc-card__updated">{{ updatedText }}</span>
                </div>

                <div class="dc-card__tags" role="group" :aria-label="t('library.tagsOf', {title: work.title})">
                    <Button
                        v-for="tag in visibleTags"
                        :key="tag"
                        :variant="tag === activeTag ? 'accent' : 'subtle'"
                        size="xs"
                        class="dc-card__tag"
                        :aria-pressed="tag === activeTag"
                        data-discover-tag
                        @click="emit('select-tag', tag)"
                    >
                        {{ tag }}
                    </Button>
                    <span v-if="hiddenTagCount > 0" class="dc-card__tag-more">+{{ hiddenTagCount }}</span>
                </div>
            </div>
        </div>
    </article>
</template>

<style scoped>
/*
 * 列表条目没有外框，只有底部发丝线；封面与正文的尺寸写死成定高轨道（桌面封面 150，窄屏 132），
 * 骨架与真实条目因此等高，换内容、出标签都不推动下面的条目。
 */
.dc-card {
    position: relative;
    box-sizing: border-box;
    padding: 20px 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

/* 悬停时铺一层很轻的纸面，向外多出的部分落在版心边距里：不挪封面、不变高。 */
.dc-card:not(.dc-card--skeleton)::before {
    content: "";
    position: absolute;
    inset: 4px -12px;
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--page-surface) 76%, transparent);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
    pointer-events: none;
}

.dc-card:not(.dc-card--skeleton):hover::before {
    opacity: 1;
}

.dc-card--enter {
    animation: dc-card-enter var(--motion-move) var(--ease-layout) both;
    animation-delay: calc(var(--dc-enter-step, 0) * var(--motion-fast) * 0.25);
}

@keyframes dc-card-enter {
    from {
        opacity: 0;
        transform: translateY(8px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes dc-card-fade {
    from {
        opacity: 0;
    }

    to {
        opacity: 1;
    }
}

.dc-card__inner {
    display: grid;
    grid-template-columns: 100px minmax(0, 1fr);
    gap: 18px;
    align-items: start;
    min-width: 0;
}

.dc-card__cover-skeleton {
    width: 100px;
    height: 150px;
    overflow: hidden;
    border-radius: var(--radius-control);
}

.dc-card__body {
    display: flex;
    flex-direction: column;
    height: 150px;
    min-width: 0;
}

.dc-card__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-5);
    height: 24px;
    min-width: 0;
}

.dc-card__title {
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

.dc-card__link {
    color: inherit;
    text-decoration: none;
}

.dc-card__link::after {
    content: "";
    position: absolute;
    inset: 4px -12px;
    z-index: 1;
    border-radius: var(--radius-panel);
}

.dc-card__link:focus-visible {
    outline: none;
}

.dc-card__link:focus-visible::after {
    box-shadow: var(--focus-ring);
}

.dc-card__status {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 20px;
    white-space: nowrap;
}

.dc-card__status-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: var(--radius-pill);
    background-color: var(--text-muted);
}

.dc-card__status[data-serial-status="completed"] {
    color: var(--text-secondary);
}

.dc-card__status[data-serial-status="completed"] .dc-card__status-dot {
    background-color: var(--status-success);
}

.dc-card__status[data-serial-status="hiatus"] .dc-card__status-dot {
    background-color: var(--status-warning);
}

.dc-card__byline {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-5);
    height: 20px;
    margin-top: var(--space-2);
    min-width: 0;
}

.dc-card__author {
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 作者名链接：自己截断（父级留给它整格宽）；悬停才有下划线，颜色沿用署名。 */
.dc-card__author-link {
    position: relative;
    z-index: 2;
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    border-radius: var(--radius-inline);
    color: inherit;
    text-decoration: none;
    text-overflow: ellipsis;
    vertical-align: top;
    white-space: nowrap;
}

.dc-card__author-link:hover {
    text-decoration: underline;
}

.dc-card__ai {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 20px;
    white-space: nowrap;
}

.dc-card__ai-icon {
    width: 11px;
    height: 11px;
    flex: none;
}

.dc-card__synopsis {
    display: -webkit-box;
    height: 40px;
    margin: var(--space-4) 0 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 20px;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

/* 不写署名行时，署名行的 20 与它的上边距让给简介，所以第三行简介正好补满，条目总高不变。 */
.dc-card__synopsis--tall {
    height: 60px;
    -webkit-line-clamp: 3;
}

.dc-card__synopsis--skeleton {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
}

.dc-card__metrics {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    height: 18px;
    margin-top: 10px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    white-space: nowrap;
}

.dc-card__words {
    min-width: 64px;
}

.dc-card__chapters {
    min-width: 44px;
}

.dc-card__ai--inline {
    justify-content: flex-start;
    min-width: 58px;
}

.dc-card__updated {
    margin-left: auto;
}

.dc-card__tags {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 24px;
    margin-top: auto;
    min-width: 0;
    /* 窄屏标签长时不撑出版心；留 4px 的裁切余量让按钮的焦点光环露出来。 */
    overflow: clip;
    overflow-clip-margin: 4px;
}

/* 叠在整条链接的伪元素（z-index 1）之上，按标签不会同时打开作品。 */
.dc-card__tag {
    position: relative;
    z-index: 2;
    flex: 0 0 auto;
}

.dc-card__tag-more {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 24px;
    white-space: nowrap;
}

.dc-mark {
    border-radius: var(--radius-inline);
    background-color: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--page-ink);
}

/* 减弱动效：入场只留淡入，不位移。 */
@media (prefers-reduced-motion: reduce) {
    .dc-card--enter {
        animation-name: dc-card-fade;
    }
}

@media (max-width: 720px) {
    .dc-card {
        padding: 16px 0;
    }

    .dc-card:not(.dc-card--skeleton)::before,
    .dc-card__link::after {
        inset: 2px -8px;
    }

    .dc-card__inner {
        grid-template-columns: 88px minmax(0, 1fr);
        gap: 14px;
    }

    .dc-card__cover-skeleton {
        width: 88px;
        height: 132px;
    }

    .dc-card__body {
        height: 132px;
    }

    .dc-card__head {
        gap: var(--space-4);
        height: 22px;
    }

    .dc-card__title {
        line-height: 22px;
    }

    .dc-card__byline {
        gap: var(--space-4);
        height: 18px;
        margin-top: var(--space-1);
    }

    .dc-card__synopsis {
        height: 36px;
        margin-top: var(--space-3);
        line-height: 18px;
    }

    .dc-card__synopsis--tall {
        height: 54px;
    }

    .dc-card__metrics {
        gap: var(--space-3);
        height: 16px;
        margin-top: var(--space-4);
        line-height: 16px;
    }

    .dc-card__words {
        min-width: 58px;
    }

    .dc-card__chapters {
        min-width: 38px;
    }

    .dc-card__ai--inline {
        min-width: 48px;
    }
}
</style>
