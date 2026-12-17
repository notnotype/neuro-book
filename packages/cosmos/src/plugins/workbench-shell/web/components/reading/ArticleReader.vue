<script setup lang="ts">
import {computed, ref} from "vue";

import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {Button} from "@notnotype/nb-ui/components";

import type {DeepReadView} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";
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
</script>

<template>
    <article class="flex flex-col gap-6">
        <header class="flex flex-col gap-3">
            <h2 class="cosmos-serif text-[31px] leading-[1.35]">{{ props.view.title }}</h2>
            <div class="flex flex-wrap items-center gap-2 text-xs" style="color: var(--text-muted);">
                <span class="cosmos-pill">{{ props.view.provenance.sourceName }}</span>
                <span v-if="props.view.provenance.publishedAt !== null">{{ text.t("sheet.published", {time: text.ago(props.view.provenance.publishedAt, props.now)}) }}</span>
                <Button v-if="webUrl !== null" as="a" size="xs" variant="ghost" icon-class="i-lucide-external-link" :href="webUrl" target="_blank" rel="noopener noreferrer" data-cosmos-source-link>{{ text.t("sheet.original") }}</Button>
            </div>
        </header>

        <section class="rounded-[var(--cosmos-radius-card)] p-5" style="background: var(--bg-subtle);" data-cosmos-guide :data-open="guideOpen" data-toc-section="guide">
            <button type="button" class="flex w-full items-center gap-2 text-left text-xs font-semibold" style="color: var(--accent-text);" :aria-expanded="guideOpen" data-cosmos-guide-toggle @click="guideOpen = !guideOpen">
                <span class="i-lucide-sparkles size-3.5" />
                <span>{{ text.t("sheet.guide") }}</span>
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

        <section v-for="section in props.sections" :key="section.id" class="flex flex-col gap-3" :data-toc-section="section.id">
            <h3 v-if="section.heading !== null" class="cosmos-serif text-[21px]">{{ section.heading }}</h3>
            <div v-if="props.plain" class="cosmos-prose flex flex-col gap-3">
                <p v-for="(block, index) in section.blocks" :key="index" class="whitespace-pre-wrap break-words">{{ block }}</p>
            </div>
            <MarkdownDisplay v-else-if="section.blocks.length > 0" :text="section.blocks.join('\n\n')" :locale="text.locale" class="cosmos-prose" />
        </section>
    </article>
</template>
