<script setup lang="ts">
import type {FolioStyle} from "../host/storage";

defineProps<{
    readonly styleMode: FolioStyle;
    readonly chapterNumber: number;
    readonly title: string;
    readonly wordCount: number;
    readonly publishedAt: string | null;
}>();
</script>

<template>
    <header class="chapter-folio" :class="`chapter-folio--${styleMode}`" :data-folio-style="styleMode">
        <div v-if="styleMode === 'centered'" class="chapter-folio__num-lg tabular-nums">
            {{ String(chapterNumber).padStart(2, "0") }}
        </div>
        <div v-else class="chapter-folio__num-sm tabular-nums">
            CH. {{ String(chapterNumber).padStart(2, "0") }}
        </div>
        <h1 class="chapter-folio__title">{{ title }}</h1>
        <div class="chapter-folio__meta tabular-nums">
            <span>{{ wordCount }} 字</span>
            <template v-if="publishedAt">
                <span>·</span>
                <time>{{ publishedAt.slice(0, 10) }}</time>
            </template>
        </div>
    </header>
</template>

<style scoped>
.chapter-folio {
    padding-bottom: 20px;
    margin-bottom: 24px;
    border-bottom: var(--border-w) solid var(--border-color);
}

.chapter-folio--centered {
    text-align: center;
}

.chapter-folio--left {
    text-align: left;
}

.chapter-folio__num-lg {
    font-family: var(--font-serif, Georgia, serif);
    font-size: 40px;
    line-height: 1.05;
    font-weight: 500;
    color: var(--text-muted);
    margin-bottom: 8px;
}

.chapter-folio__num-sm {
    font-family: var(--font-serif, Georgia, serif);
    font-size: var(--text-xs);
    letter-spacing: 0.14em;
    color: var(--text-muted);
    margin-bottom: 6px;
}

.chapter-folio__title {
    margin: 0 0 8px;
    font-family: var(--font-serif, Georgia, serif);
    font-size: 24px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--text-main);
}

.chapter-folio__meta {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
