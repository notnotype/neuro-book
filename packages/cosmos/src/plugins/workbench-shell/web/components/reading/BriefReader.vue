<script setup lang="ts">
import {IconButton} from "@notnotype/nb-ui/components";

import type {BriefView} from "cosmos/plugins/workbench-shell/shared/dto";
import type {CosmosThemeId} from "cosmos/shared/palette";

import {useCosmosText} from "../../text";
import SafeHtmlBriefFrame from "../SafeHtmlBriefFrame.vue";

const props = defineProps<{
    view: BriefView;
    appearance: "light" | "dark";
    themeId?: CosmosThemeId;
}>();

const emit = defineEmits<{
    excerpt: [quote: string, source: string];
    escape: [];
}>();

const text = useCosmosText();
</script>

<template>
    <article class="flex flex-col gap-6">
        <header class="flex flex-col gap-3">
            <h2 class="cosmos-serif text-[29px] leading-[1.35]">{{ props.view.headline }}</h2>
            <p class="text-[15px] leading-[1.8]" style="color: var(--text-secondary);">{{ props.view.summary }}</p>
            <span class="cosmos-pill cosmos-pill-pine self-start"><span class="i-lucide-shield-check size-3" />{{ text.t("sheet.sanitized") }}</span>
        </header>

        <section data-toc-section="brief">
            <SafeHtmlBriefFrame :headline="props.view.headline" :html="props.view.html" :appearance="props.appearance" :theme-id="props.themeId" @escape="emit('escape')" />
        </section>

        <section class="flex flex-col gap-3" data-toc-section="evidence">
            <h3 class="cosmos-serif text-[19px]">{{ text.t("sheet.evidence") }} · {{ props.view.evidence.length }}</h3>
            <ol class="flex flex-col gap-2">
                <li v-for="(item, index) in props.view.evidence" :key="item.itemId" class="flex items-start gap-3 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);" data-cosmos-evidence>
                    <span class="grid size-5 shrink-0 place-items-center rounded-full text-[length:var(--text-2xs)] font-semibold tabular-nums" style="background: var(--accent-bg); color: var(--accent-text);">{{ index + 1 }}</span>
                    <div class="min-w-0 flex-1">
                        <p class="text-[13.5px] leading-[1.7]">{{ item.quote }}</p>
                        <p class="mt-0.5 text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ item.sourceName }}</p>
                    </div>
                    <IconButton size="xs" icon-class="i-lucide-bookmark-plus" :title="text.t('sheet.excerpt')" data-cosmos-evidence-excerpt @click="emit('excerpt', item.quote, item.sourceName)" />
                </li>
            </ol>
        </section>
    </article>
</template>
