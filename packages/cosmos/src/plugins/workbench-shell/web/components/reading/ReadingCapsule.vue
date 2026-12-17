<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";

import {useCosmosText} from "../../text";

const props = defineProps<{
    progress: number;
    canRate: boolean;
    canShare: boolean;
    researchOpen: boolean;
}>();

const emit = defineEmits<{
    more: [];
    less: [];
    push: [];
    excerpt: [];
    research: [];
}>();

const text = useCosmosText();
</script>

<template>
    <div class="cosmos-glass flex flex-wrap items-center justify-center gap-1 rounded-[var(--radius-pill)] p-1.5" data-cosmos-capsule>
        <span class="hidden px-2 text-xs tabular-nums max-[960px]:inline" style="color: var(--text-muted);">{{ text.t("sheet.progress", {n: props.progress}) }}</span>
        <Button size="sm" variant="ghost" icon-class="i-lucide-bot" :aria-pressed="props.researchOpen" data-cosmos-capsule-research @click="emit('research')">{{ text.t("sheet.ask") }}</Button>
        <template v-if="props.canRate">
            <Button size="sm" variant="ghost" icon-class="i-lucide-thumbs-up" data-cosmos-capsule-more @click="emit('more')">{{ text.t("card.more") }}</Button>
            <Button size="sm" variant="ghost" icon-class="i-lucide-thumbs-down" data-cosmos-capsule-less @click="emit('less')">{{ text.t("card.less") }}</Button>
        </template>
        <template v-if="props.canShare">
            <Button size="sm" variant="ghost" icon-class="i-lucide-send" data-cosmos-capsule-push @click="emit('push')">{{ text.t("sheet.push") }}</Button>
            <Button size="sm" variant="primary" icon-class="i-lucide-bookmark-plus" data-cosmos-capsule-excerpt @mousedown.prevent @click="emit('excerpt')">{{ text.t("sheet.excerpt") }}</Button>
        </template>
    </div>
</template>
