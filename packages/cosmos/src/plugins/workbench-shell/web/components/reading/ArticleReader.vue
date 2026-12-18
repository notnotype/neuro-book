<script setup lang="ts">
import {computed, ref} from "vue";

import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {Button} from "@notnotype/nb-ui/components";

import type {DeepReadView} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";
import {formatCompactCount, formatVideoDuration, safeLocalMediaUrl} from "../feed/platform-meta";
import type {ArticleSection} from "./article-sections";

const props = defineProps<{
    view: DeepReadView;
    sections: ReadonlyArray<ArticleSection>;
    plain: boolean;
    now: number;
}>();

const text = useCosmosText();
const guideOpen = ref(true);
// 来源地址来自订阅内容：只给网页链接，别的协议不渲染成链接。
const webUrl = computed(() => (/^https?:\/\//u.test(props.view.provenance.webUrl ?? "") ? props.view.provenance.webUrl : null));

const mediaItems = computed(() =>
    (props.view.media ?? [])
        .map((entry) => {
            const safe = safeLocalMediaUrl(entry.url);
            return safe === null ? null : {id: entry.id, url: safe, alt: entry.alt ?? ""};
        })
        .filter((entry): entry is {id: string; url: string; alt: string} => entry !== null),
);

const biliMeta = computed(() => (props.view.platformMeta?.platform === "bilibili" ? props.view.platformMeta : null));
const xMeta = computed(() => (props.view.platformMeta?.platform === "x" ? props.view.platformMeta : null));
const quotedUrl = computed(() => {
    const raw = xMeta.value?.quotedTweet?.webUrl ?? "";
    return /^https?:\/\//u.test(raw) ? raw : null;
});
const guideTitle = computed(() =>
    biliMeta.value?.aiSummary ? text.t("sheet.aiGuide") : text.t("sheet.guide"),
);
</script>

<template>
    <article class="flex flex-col gap-6">
        <header class="flex flex-col gap-3">
            <h2 class="cosmos-serif text-[31px] leading-[1.35]">{{ props.view.title }}</h2>
            <div class="flex flex-wrap items-center gap-2 text-xs" style="color: var(--text-muted);">
                <span class="cosmos-pill">{{ props.view.provenance.sourceName }}</span>
                <span v-if="props.view.provenance.authorName" class="cosmos-pill">{{ props.view.provenance.authorName }}</span>
                <span v-if="props.view.provenance.authorHandle" class="font-[family-name:var(--font-mono)]">{{ props.view.provenance.authorHandle }}</span>
                <span v-if="props.view.provenance.publishedAt !== null">{{ text.t("sheet.published", {time: text.ago(props.view.provenance.publishedAt, props.now)}) }}</span>
                <Button v-if="webUrl !== null" as="a" size="xs" variant="ghost" icon-class="i-lucide-external-link" :href="webUrl" target="_blank" rel="noopener noreferrer" data-cosmos-source-link>{{ text.t("sheet.original") }}</Button>
            </div>

            <div v-if="biliMeta !== null" class="flex flex-wrap items-center gap-2 text-xs tabular-nums" style="color: var(--text-secondary);" data-cosmos-bili-meta>
                <span v-if="biliMeta.bvid" class="cosmos-pill font-[family-name:var(--font-mono)]">{{ text.t("sheet.bvid", {id: biliMeta.bvid}) }}</span>
                <span v-if="formatVideoDuration(biliMeta.durationSeconds) !== ''" class="cosmos-pill">{{ text.t("sheet.duration", {time: formatVideoDuration(biliMeta.durationSeconds)}) }}</span>
                <span v-if="biliMeta.views !== null && biliMeta.views !== undefined" class="cosmos-pill">{{ text.t("card.views", {n: formatCompactCount(biliMeta.views, text.locale)}) }}</span>
                <span v-if="biliMeta.likes !== null && biliMeta.likes !== undefined" class="cosmos-pill">{{ text.t("card.likes", {n: formatCompactCount(biliMeta.likes, text.locale)}) }}</span>
            </div>

            <div v-else-if="xMeta !== null" class="flex flex-wrap items-center gap-2 text-xs tabular-nums" style="color: var(--text-secondary);" data-cosmos-x-meta>
                <span class="cosmos-pill">{{ text.t("card.likes", {n: formatCompactCount(xMeta.likes, text.locale)}) }}</span>
                <span class="cosmos-pill">{{ text.t("card.retweets", {n: formatCompactCount(xMeta.retweets, text.locale)}) }}</span>
                <span class="cosmos-pill">{{ text.t("card.replies", {n: formatCompactCount(xMeta.replies, text.locale)}) }}</span>
                <span v-if="xMeta.views !== null && xMeta.views !== undefined" class="cosmos-pill">{{ text.t("card.views", {n: formatCompactCount(xMeta.views, text.locale)}) }}</span>
            </div>
        </header>

        <figure v-if="mediaItems.length === 1" class="overflow-hidden rounded-[var(--cosmos-radius-card)]" data-cosmos-reader-media>
            <img :src="mediaItems[0]!.url" :alt="mediaItems[0]!.alt" class="max-h-[420px] w-full object-cover">
        </figure>
        <div v-else-if="mediaItems.length > 1" class="grid grid-cols-2 gap-2.5" data-cosmos-reader-media>
            <img
                v-for="item in mediaItems"
                :key="item.id"
                :src="item.url"
                :alt="item.alt"
                class="max-h-72 w-full rounded-[var(--radius-panel)] object-cover"
            >
        </div>

        <section class="rounded-[var(--cosmos-radius-card)] p-5" style="background: var(--bg-subtle);" data-cosmos-guide :data-open="guideOpen" data-toc-section="guide">
            <button type="button" class="flex w-full items-center gap-2 text-left text-xs font-semibold" style="color: var(--accent-text);" :aria-expanded="guideOpen" data-cosmos-guide-toggle @click="guideOpen = !guideOpen">
                <span class="i-lucide-sparkles size-3.5" />
                <span>{{ guideTitle }}</span>
                <span class="i-lucide-chevron-down ml-auto size-4 transition-transform duration-[var(--motion-move)] motion-reduce:transition-none" :class="guideOpen ? 'rotate-180' : ''" />
                <span class="sr-only">{{ text.t(guideOpen ? "sheet.hideGuide" : "sheet.showGuide") }}</span>
            </button>
            <div class="cosmos-collapse" :data-open="guideOpen">
                <div :inert="!guideOpen">
                    <p class="pt-3 text-[15px] leading-[1.8]" style="color: var(--text-main);">{{ props.view.guide.summary }}</p>
                    <ul v-if="props.view.guide.keyPoints.length > 0" class="mt-3 flex flex-col gap-1.5">
                        <li v-for="point in props.view.guide.keyPoints" :key="point" class="flex gap-2 text-[13.5px]" style="color: var(--text-secondary);">
                            <span class="i-lucide-check mt-1 size-3.5 shrink-0" style="color: var(--accent-text);" />
                            <span>{{ point }}</span>
                        </li>
                    </ul>
                </div>
            </div>
        </section>

        <section v-if="xMeta?.quotedTweet" class="flex flex-col gap-2 rounded-[var(--cosmos-radius-card)] p-4" style="background: var(--bg-subtle);" data-cosmos-reader-quoted>
            <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="cosmos-pill">{{ text.t("sheet.quotedPost") }}</span>
                <span class="font-semibold" style="color: var(--text-main);">{{ xMeta.quotedTweet.authorName }}</span>
                <span class="font-[family-name:var(--font-mono)]" style="color: var(--text-muted);">{{ xMeta.quotedTweet.authorHandle }}</span>
                <Button v-if="quotedUrl !== null" as="a" size="xs" variant="ghost" icon-class="i-lucide-external-link" class="ml-auto" :href="quotedUrl" target="_blank" rel="noopener noreferrer">{{ text.t("sheet.original") }}</Button>
            </div>
            <p class="whitespace-pre-wrap break-words text-sm leading-relaxed" style="color: var(--text-secondary);">{{ xMeta.quotedTweet.text }}</p>
        </section>

        <section v-for="section in props.sections" :key="section.id" class="flex flex-col gap-3" :data-toc-section="section.id">
            <h3 v-if="section.heading !== null" class="cosmos-serif text-[21px]">{{ section.heading }}</h3>
            <div v-if="props.plain" class="cosmos-prose flex flex-col gap-3">
                <p v-for="(block, index) in section.blocks" :key="index" class="whitespace-pre-wrap break-words">{{ block }}</p>
            </div>
            <MarkdownDisplay v-else-if="section.blocks.length > 0" :text="section.blocks.join('\n\n')" :locale="text.locale" class="cosmos-prose" />
        </section>
    </article>
</template>
