<script setup lang="ts">
/**
 * 章扉：卷名与章序、章名、字数与更新时间、一条短线。滚动模式画完整版，分页首页画紧凑版；
 * 测量版给离屏测量层用：不带语义标题标签，免得离屏的 h1 干扰无障碍树与选择器查询，其余样式与紧凑版一致，测出的高度才准。
 */
import {computed} from "vue";

import type {FolioStyle} from "../../prefs";
import {useReaderText} from "../text";
import type {ReaderChapterMeta} from "../types";

const props = defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly folioStyle: FolioStyle;
    readonly isMobile: boolean;
    readonly variant: "full" | "compact" | "measure";
}>();

const {t, locale} = useReaderText();

const semantic = computed(() => props.variant !== "measure");

/** 一万字以上按语言习惯缩写（中文“1.2万”，英文“12K”）；不够一万的写整数，千分位由翻译端口按语言加。 */
const words = computed(() => {
    const count = props.chapter.wordCount;
    if (count < 10_000) return t("stage.words", {count});
    let compact: string;
    try {
        compact = new Intl.NumberFormat(locale.value, {notation: "compact", maximumFractionDigits: 1}).format(count);
    } catch {
        // 语言标签不合法时 Intl 会抛，退回不带缩写的整数。
        compact = String(count);
    }
    return t("stage.wordsCompact", {value: compact});
});
</script>

<template>
    <component
        :is="semantic ? 'header' : 'div'"
        class="nbr-folio"
        :class="[`nbr-folio--${folioStyle}`, {'nbr-folio--compact': variant !== 'full', 'nbr-folio--measure': variant === 'measure', 'nbr-folio--mobile': isMobile}]"
        :data-folio-style="semantic ? folioStyle : undefined"
    >
        <component :is="semantic ? 'p' : 'div'" v-if="chapter.volumeTitle" class="nbr-folio__kicker">
            <span>{{ chapter.volumeTitle }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ chapter.ordinal }}</span>
        </component>
        <component :is="semantic ? 'h1' : 'div'" class="nbr-folio__title">{{ chapter.title }}</component>
        <component :is="semantic ? 'p' : 'div'" class="nbr-folio__meta">
            <span class="nbr-folio__num">{{ words }}</span>
            <span aria-hidden="true">·</span>
            <span class="nbr-folio__num">{{ chapter.updatedAt }}</span>
        </component>
        <span class="nbr-folio__rule" aria-hidden="true" />
    </component>
</template>

<style scoped>
.nbr-folio {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    margin-bottom: var(--space-8);
    padding-right: var(--nbr-gutter-w);
}

.nbr-folio--compact {
    gap: var(--space-3);
    margin-bottom: 24px;
}

/* 测量版放在宽度恰为正文列宽的容器里，不再扣气泡轨道，也不留下边距（下边距由测量器另加）。 */
.nbr-folio--measure {
    padding-right: 0;
    margin-bottom: 0;
}

.nbr-folio--mobile:not(.nbr-folio--compact) {
    margin-bottom: 24px;
}

.nbr-folio--centered {
    align-items: center;
    text-align: center;
}

.nbr-folio--left {
    align-items: flex-start;
    text-align: left;
}

.nbr-folio__kicker {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    letter-spacing: 0.08em;
    color: var(--text-muted);
}

.nbr-folio__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    letter-spacing: 0.02em;
    color: var(--page-ink);
}

.nbr-folio--mobile .nbr-folio__title {
    font-size: 24px;
}

.nbr-folio__meta {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-muted);
}

.nbr-folio__num {
    font-variant-numeric: tabular-nums;
}

.nbr-folio__rule {
    width: 40px;
    height: var(--border-w);
    margin-top: var(--space-3);
    background-color: var(--page-rule);
}

.nbr-folio--left .nbr-folio__rule {
    width: 100%;
}
</style>
