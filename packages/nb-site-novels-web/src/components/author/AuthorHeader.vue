<script setup lang="ts">
import {Button, Skeleton} from "@notnotype/nb-ui/components";
import type {AuthorPageResponse} from "@notnotype/nb-site-novels-contract/constants";
import {computed} from "vue";

import {useNovelsText} from "../../text";
import {formatWords} from "../discover/words";

const props = withDefaults(
    defineProps<{
        /** 作者公开主页的数据；`skeleton` 为假时必给。 */
        readonly author?: AuthorPageResponse;
        /** 作者本人在看：右上角显示“编辑主页”。 */
        readonly canEdit?: boolean;
        /** 骨架：与真实页头同一套网格轨道，所以两者等高。 */
        readonly skeleton?: boolean;
    }>(),
    {author: undefined, canEdit: false, skeleton: false},
);

const emit = defineEmits<{
    (event: "edit"): void;
}>();

const t = useNovelsText();

const hasBio = computed(() => (props.author?.bio ?? "") !== "");
const updatedText = computed(() => (props.author?.lastUpdatedAt ?? "").slice(0, 10) || t("author.statNoUpdate"));
</script>

<template>
    <header v-if="skeleton || author === undefined" class="ah" aria-hidden="true" data-author-header-skeleton>
        <div class="ah__grid">
            <div class="ah__name ah__sk-name">
                <Skeleton shape="text" width="136px" height="30px" />
            </div>
            <div class="ah__action" />
            <div class="ah__bio ah__sk-bio">
                <Skeleton shape="text" width="100%" height="14px" />
                <Skeleton shape="text" width="74%" height="14px" />
            </div>
            <div class="ah__meta">
                <div v-for="width in [38, 66, 76]" :key="width" class="ah__meta-row">
                    <Skeleton shape="text" width="48px" height="12px" />
                    <Skeleton shape="text" :width="`${width}px`" height="14px" />
                </div>
            </div>
        </div>
    </header>

    <header v-else class="ah" data-author-header>
        <div class="ah__grid">
            <h1 class="ah__name ah__pen-name" data-author-name>{{ author.name }}</h1>

            <div class="ah__bio">
                <p v-if="hasBio" class="ah__bio-text" data-author-bio>{{ author.bio }}</p>
            </div>

            <dl class="ah__meta" :aria-label="t('author.statsLabel')" data-author-meta>
                <div class="ah__meta-row">
                    <dt class="ah__meta-label">{{ t("author.statWorks") }}</dt>
                    <dd class="ah__meta-value" data-author-stat="works">{{ t("author.statWorksValue", {count: author.workCount}) }}</dd>
                </div>
                <div class="ah__meta-row">
                    <dt class="ah__meta-label">{{ t("author.statWords") }}</dt>
                    <dd class="ah__meta-value" data-author-stat="words">{{ formatWords(t, author.wordCount) }}</dd>
                </div>
                <div class="ah__meta-row">
                    <dt class="ah__meta-label">{{ t("author.statUpdated") }}</dt>
                    <dd class="ah__meta-value" data-author-stat="updated">{{ updatedText }}</dd>
                </div>
            </dl>

            <!-- 槽位常驻：访客态只是不可见且 inert（不可点、不进 Tab 序、读屏不读），所以身份变化不推动下面的内容。 -->
            <div class="ah__action" :class="{'is-visible': canEdit}" :aria-hidden="!canEdit" :inert="!canEdit || undefined" data-author-owner-slot>
                <Button variant="secondary" size="sm" icon-class="i-lucide-pen-line" data-author-edit @click="emit('edit')">{{ t("author.editProfile") }}</Button>
            </div>
        </div>
    </header>
</template>

<style scoped>
/*
 * 出版扉首式页头：不设头像与横幅，大字笔名是全页唯一的重心。宽屏四区双栏（左笔名与简介，右编辑槽与三行著录），
 * 右列把页头撑到至少 126，所以 0 到 3 行简介的页头一样高，著录不上下挪；窄屏收成单列。
 */
.ah {
    box-sizing: border-box;
    min-width: 0;
}

.ah__grid {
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

.ah__name {
    grid-area: name;
    min-width: 0;
}

/* 全页唯一越过字号刻度的地方：宋体大字笔名立住重心。 */
.ah__pen-name {
    margin: 0;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: var(--weight-medium);
    line-height: 40px;
    overflow-wrap: anywhere;
}

.ah__sk-name {
    display: flex;
    align-items: center;
    height: 40px;
}

.ah__action {
    grid-area: action;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 40px;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    /* visibility 在淡出结束后才切走、淡入开始时立即切回，过渡可以随时折返。 */
    transition-property: opacity, visibility;
    transition-duration: var(--motion-fast), var(--motion-fast);
    transition-timing-function: var(--ease-layout), step-end;
}

.ah__action.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-timing-function: var(--ease-layout), step-start;
}

.ah__bio {
    grid-area: bio;
    max-width: 34em;
    min-width: 0;
}

.ah__bio-text {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 24px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.ah__sk-bio {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    height: 48px;
}

.ah__meta {
    grid-area: meta;
    display: grid;
    row-gap: var(--space-2);
    margin: 0;
    min-width: 0;
}

.ah__meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 22px;
    min-width: 0;
}

.ah__meta-label {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    white-space: nowrap;
}

.ah__meta-value {
    margin: 0;
    color: var(--page-ink);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 20px;
    white-space: nowrap;
}

@media (max-width: 720px) {
    .ah__grid {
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

    .ah__pen-name {
        font-size: 26px;
        line-height: 34px;
    }

    .ah__sk-name,
    .ah__action {
        height: 34px;
    }

    .ah__bio {
        max-width: none;
    }

    /* 没有简介时简介轨是空的（没有上边距），笔名与著录之间不留白洞。 */
    .ah__bio-text {
        margin-top: var(--space-5);
        line-height: 22px;
    }

    .ah__sk-bio {
        gap: var(--space-4);
        height: 44px;
        margin-top: var(--space-5);
    }

    .ah__meta {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        column-gap: var(--space-4);
        row-gap: 0;
        margin-top: var(--space-6);
    }

    .ah__meta-row {
        flex-direction: column;
        align-items: flex-start;
        justify-content: flex-start;
        gap: 0;
        height: 38px;
    }
}
</style>
