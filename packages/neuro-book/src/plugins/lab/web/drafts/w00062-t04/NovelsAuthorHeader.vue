<script setup lang="ts">
/**
 * 作者公开主页的出版扉首式页头。
 * - 不设头像、背景横幅、外框白盒或关注/粉丝数据，全页仅在此处以大字宋体笔名建立重心。
 * - 宽屏使用显式四区双栏网格（左笔名/简介，右编辑槽/三行出版著录）；右列自然撑住 126px 最小高度，
 *   因此 0 至 3 行简介的页头高度与右列著录纵坐标保持恒等（无空白断层、零位移）。
 * - “编辑主页”槽位始终保留原几何占位，访客态通过 opacity/visibility 淡出并挂 inert 与 aria-hidden，
 *   在桌面与 390px 窄屏下切换身份均不推动周围文字或下方作品列表。
 */
import {Button, Skeleton} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {formatWordCount, formatWorkDate, type AuthorPage} from "./model";

const props = withDefaults(
    defineProps<{
        readonly author?: AuthorPage;
        readonly canEdit?: boolean;
        readonly skeleton?: boolean;
        readonly animateEnter?: boolean;
    }>(),
    {
        author: undefined,
        canEdit: false,
        skeleton: false,
        animateEnter: false,
    },
);

const emit = defineEmits<{
    (event: "edit"): void;
}>();

const hasBio = computed(() => (props.author?.bio ?? "") !== "");
const updatedDateText = computed(() => (props.author ? formatWorkDate(props.author.lastUpdatedAt) : ""));
</script>

<template>
    <header
        v-if="props.skeleton || !props.author"
        class="na-header na-header--skeleton"
        aria-hidden="true"
        data-author-header-skeleton
    >
        <div class="na-header__grid">
            <div class="na-header__name-slot na-header__sk-name">
                <Skeleton shape="text" width="136px" height="30px" />
            </div>
            <div class="na-header__action-slot" />
            <div class="na-header__bio-slot na-header__sk-bio">
                <Skeleton shape="text" width="100%" height="14px" />
                <Skeleton shape="text" width="74%" height="14px" />
            </div>
            <div class="na-header__meta">
                <div class="na-header__meta-row">
                    <span class="na-header__meta-label">
                        <Skeleton shape="text" width="48px" height="12px" />
                    </span>
                    <span class="na-header__meta-value">
                        <Skeleton shape="text" width="38px" height="14px" />
                    </span>
                </div>
                <div class="na-header__meta-row">
                    <span class="na-header__meta-label">
                        <Skeleton shape="text" width="36px" height="12px" />
                    </span>
                    <span class="na-header__meta-value">
                        <Skeleton shape="text" width="66px" height="14px" />
                    </span>
                </div>
                <div class="na-header__meta-row">
                    <span class="na-header__meta-label">
                        <Skeleton shape="text" width="48px" height="12px" />
                    </span>
                    <span class="na-header__meta-value">
                        <Skeleton shape="text" width="76px" height="14px" />
                    </span>
                </div>
            </div>
        </div>
    </header>

    <header
        v-else
        class="na-header"
        :class="{'na-header--enter': props.animateEnter, 'na-header--no-bio': !hasBio}"
        data-author-header
    >
        <div class="na-header__grid">
            <h1 class="na-header__name-slot na-header__pen-name select-text" data-author-pen-name>
                {{ props.author.penName }}
            </h1>

            <div class="na-header__bio-slot">
                <Transition name="na-bio-fade">
                    <p v-if="hasBio" class="na-header__bio select-text" data-author-bio>
                        {{ props.author.bio }}
                    </p>
                </Transition>
            </div>

            <dl class="na-header__meta select-none" aria-label="作者作品统计" data-author-meta>
                <div class="na-header__meta-row">
                    <dt class="na-header__meta-label">公开作品</dt>
                    <dd class="na-header__meta-value tabular-nums" data-author-stat="works">
                        {{ props.author.workCount }} 部
                    </dd>
                </div>
                <div class="na-header__meta-row">
                    <dt class="na-header__meta-label">总字数</dt>
                    <dd class="na-header__meta-value tabular-nums" data-author-stat="words">
                        {{ formatWordCount(props.author.wordCount) }}
                    </dd>
                </div>
                <div class="na-header__meta-row">
                    <dt class="na-header__meta-label">最近更新</dt>
                    <dd class="na-header__meta-value tabular-nums" data-author-stat="updated">
                        <time :datetime="props.author.lastUpdatedAt">{{ updatedDateText }}</time>
                    </dd>
                </div>
            </dl>

            <!-- nb-ui Button 暂不支持直接渲染为 <a> 链接（见 w00063 t20 已知缺口），此处用按钮配合 emit 跳转 /me/settings。 -->
            <div
                class="na-header__action-slot"
                :class="{'is-visible': props.canEdit}"
                :aria-hidden="!props.canEdit"
                :inert="!props.canEdit || undefined"
                data-author-owner-slot
            >
                <Button
                    variant="secondary"
                    size="sm"
                    icon-class="i-lucide-pen-line"
                    data-author-action="edit-profile"
                    @click="emit('edit')"
                >
                    编辑主页
                </Button>
            </div>
        </div>
    </header>
</template>

<style scoped>
.na-header {
    box-sizing: border-box;
    min-width: 0;
}

.na-header--enter {
    animation: na-header-enter var(--motion-move) var(--ease-layout) both;
}

@keyframes na-header-enter {
    from {
        opacity: 0;
        transform: translateY(6px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes na-header-enter-reduced {
    from {
        opacity: 0;
        transform: none;
    }

    to {
        opacity: 1;
        transform: none;
    }
}

.na-header__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 220px;
    grid-template-rows: auto 1fr;
    grid-template-areas:
        "name action"
        "bio meta";
    column-gap: 48px;
    row-gap: var(--space-5);
    align-items: start;
    min-height: 126px;
    min-width: 0;
}

.na-header__name-slot {
    grid-area: name;
    min-width: 0;
}

/* 全页唯一突破常规字号刻度的例外：以宋体大字笔名立住出版扉首重心，字距归零、单色无修饰。 */
.na-header__pen-name {
    margin: 0;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: var(--weight-medium);
    line-height: 40px;
    letter-spacing: 0;
    overflow-wrap: anywhere;
}

.na-header__sk-name {
    display: flex;
    align-items: center;
    height: 40px;
}

.na-header__action-slot {
    grid-area: action;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 40px;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition-property: opacity, visibility;
    transition-duration: var(--motion-fast), var(--motion-fast);
    transition-timing-function: var(--ease-layout), step-end;
}

.na-header__action-slot.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-timing-function: var(--ease-layout), step-start;
}

.na-header__bio-slot {
    grid-area: bio;
    max-width: 34em;
    min-width: 0;
}

.na-header__bio {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 24px;
    letter-spacing: 0;
    overflow-wrap: anywhere;
}

.na-header__sk-bio {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    height: 48px;
}

.na-header__meta {
    grid-area: meta;
    display: grid;
    row-gap: var(--space-2);
    margin: 0;
    min-width: 0;
}

.na-header__meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 22px;
    min-width: 0;
}

.na-header__meta-label {
    display: inline-flex;
    align-items: center;
    margin: 0;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    white-space: nowrap;
}

.na-header__meta-value {
    display: inline-flex;
    align-items: center;
    margin: 0;
    color: var(--page-ink);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    white-space: nowrap;
}

.na-bio-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.na-bio-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.na-bio-fade-enter-from,
.na-bio-fade-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .na-header--enter {
        animation-name: na-header-enter-reduced;
        animation-duration: var(--motion-base);
    }
}

@container ns-shell (max-width: 720px) {
    .na-header__grid {
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto auto auto;
        grid-template-areas:
            "name action"
            "bio bio"
            "meta meta";
        column-gap: var(--space-4);
        row-gap: 0;
        min-height: 0;
    }

    .na-header__pen-name {
        font-size: 26px;
        line-height: 34px;
    }

    .na-header__sk-name {
        height: 34px;
    }

    .na-header__action-slot {
        height: 34px;
    }

    .na-header__bio-slot {
        max-width: none;
    }

    /* 窄屏单列下无简介时收起间距与简介轨，避免在笔名与著录之间留出突兀白洞。 */
    .na-header__bio {
        margin-top: var(--space-5);
        line-height: 22px;
    }

    .na-header__sk-bio {
        gap: var(--space-4);
        height: 44px;
        margin-top: var(--space-5);
    }

    .na-header__meta {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        column-gap: var(--space-4);
        row-gap: 0;
        margin-top: var(--space-6);
    }

    .na-header__meta-row {
        flex-direction: column;
        align-items: flex-start;
        justify-content: flex-start;
        gap: 0;
        height: 38px;
    }

    .na-header__meta-label {
        height: 18px;
    }

    .na-header__meta-value {
        height: 20px;
    }
}
</style>
