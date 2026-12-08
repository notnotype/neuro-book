<script setup lang="ts">
import type {ChapterKind} from "@notnotype/nb-site-novels-contract/constants";
import {computed} from "vue";

import type {FolioStyle} from "../host/storage";
import {useNovelsText} from "../text";

const props = withDefaults(
    defineProps<{
        readonly title: string;
        readonly chapterNumber?: string | null;
        readonly volumeTitle: string | null;
        readonly kind: ChapterKind;
        readonly wordCount: number;
        readonly publishedAt: string | null;
        readonly versionNo?: number;
        readonly styleMode: FolioStyle;
        readonly compact?: boolean;
    }>(),
    {chapterNumber: null, versionNo: 1, compact: false},
);

const t = useNovelsText();

const displayNumber = computed(() => {
    if (props.chapterNumber && props.chapterNumber.trim() !== "") return props.chapterNumber.trim();
    const match = props.title.match(/^第([一二三四五六七八九十百千万零〇\d]+)[章回节]/);
    if (match) return match[1];
    return null;
});

const kickerLabel = computed(() => {
    const parts: string[] = [];
    if (props.volumeTitle) parts.push(props.volumeTitle);
    if (props.kind !== "chapter") parts.push(t(`chapterKind.${props.kind}` as const));
    else if (displayNumber.value) parts.push(`第 ${displayNumber.value} 章`);
    return parts.join(" · ");
});

const publishedDate = computed(() => (props.publishedAt ? props.publishedAt.slice(0, 10) : null));
</script>

<template>
    <header
        class="chapter-folio"
        :class="[`chapter-folio--${styleMode}`, {'chapter-folio--compact': compact}]"
        :data-folio-style="styleMode"
    >
        <!-- 居中典籍章扉：细线夹大号 Fraunces 章号 -->
        <div v-if="styleMode === 'centered'" class="chapter-folio__num-band" aria-hidden="true">
            <span class="chapter-folio__band-line" />
            <span v-if="displayNumber" class="chapter-folio__num-big">{{ displayNumber }}</span>
            <span v-else class="chapter-folio__num-kicker">{{ kickerLabel || t(`chapterKind.${kind}` as const) }}</span>
            <span class="chapter-folio__band-line" />
        </div>
        <!-- 左齐轻书扉：淡墨 kicker -->
        <div v-else-if="kickerLabel" class="chapter-folio__kicker">
            {{ kickerLabel }}
        </div>

        <h1 class="chapter-folio__title" :class="{'chapter-folio__title--compact': compact}">
            {{ title }}
        </h1>

        <!-- 居中菱星书饰 vs 左齐双墨线 -->
        <div v-if="styleMode === 'centered'" class="chapter-folio__orn" aria-hidden="true">
            <span class="chapter-folio__orn-line" />
            <span class="chapter-folio__diamond" />
            <span class="chapter-folio__orn-line" />
        </div>
        <div v-else class="chapter-folio__double-rule" aria-hidden="true">
            <span class="chapter-folio__rule-a" />
            <span class="chapter-folio__rule-b" />
        </div>

        <div class="chapter-folio__meta tabular-nums">
            <span>{{ wordCount.toLocaleString("zh-CN") }} 字</span>
            <span v-if="publishedDate">{{ publishedDate }}</span>
            <span v-if="!compact && versionNo">第 {{ versionNo }} 版</span>
        </div>
    </header>
</template>

<style scoped>
.chapter-folio {
    margin-bottom: 34px;
}

.chapter-folio--compact {
    margin-bottom: 20px;
}

.chapter-folio--left {
    text-align: left;
}

.chapter-folio--centered {
    text-align: center;
    padding-top: 4px;
}

.chapter-folio__kicker {
    font-family: var(--font-display);
    font-variation-settings: "opsz" 72, "SOFT" 60;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.16em;
    color: var(--page-ink, var(--text-main));
    opacity: 0.42;
    margin-bottom: 8px;
    font-variant-numeric: tabular-nums;
}

.chapter-folio__num-band {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin-bottom: 8px;
}

.chapter-folio__band-line {
    width: 36px;
    height: 1px;
    background: var(--page-rule, var(--divider));
}

.chapter-folio__num-big {
    font-family: var(--font-display);
    font-variation-settings: "opsz" 96, "SOFT" 70;
    font-size: 38px;
    font-weight: 400;
    line-height: 1;
    color: var(--page-ink, var(--text-main));
    opacity: 0.24;
    font-variant-numeric: tabular-nums;
}

.chapter-folio__num-kicker {
    font-family: var(--font-display);
    font-size: 13px;
    letter-spacing: 0.14em;
    color: var(--page-ink, var(--text-main));
    opacity: 0.48;
}

.chapter-folio__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 600;
    line-height: 1.36;
    letter-spacing: 0.02em;
    color: var(--page-ink, var(--text-main));
}

.chapter-folio__title--compact {
    font-size: 23px;
}

.chapter-folio__double-rule {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 16px 0 12px;
}

.chapter-folio__rule-a {
    width: 52px;
    height: 1px;
    background: color-mix(in srgb, var(--page-ink, var(--text-main)) 28%, transparent);
}

.chapter-folio__rule-b {
    width: 24px;
    height: 1px;
    background: var(--page-rule, var(--divider));
}

.chapter-folio__orn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin: 16px 0 12px;
}

.chapter-folio__orn-line {
    width: 48px;
    height: 1px;
    background: var(--page-rule, var(--divider));
}

.chapter-folio__diamond {
    width: 5px;
    height: 5px;
    transform: rotate(45deg);
    background: color-mix(in srgb, var(--page-ink, var(--text-main)) 30%, transparent);
}

.chapter-folio__meta {
    display: flex;
    align-items: center;
    gap: 16px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.chapter-folio--centered .chapter-folio__meta {
    justify-content: center;
}

@media (max-width: 640px) {
    .chapter-folio__title {
        font-size: 22px;
    }

    .chapter-folio__num-big {
        font-size: 30px;
    }
}
</style>
