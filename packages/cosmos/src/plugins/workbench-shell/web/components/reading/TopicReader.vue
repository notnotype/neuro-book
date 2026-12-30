<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {FilterBar, IconButton} from "@notnotype/nb-ui/components";
import type {FilterBarOption, FilterBarValue} from "@notnotype/nb-ui/components";

import type {TopicView} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";

const props = defineProps<{
    view: TopicView;
    now: number;
}>();

const emit = defineEmits<{
    excerpt: [quote: string, source: string];
}>();

const text = useCosmosText();
const ALL = "";
const group = ref(ALL);

watch(() => props.view.groups, (groups) => {
    if (group.value !== ALL && !groups.includes(group.value)) group.value = ALL;
});

const groupCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const entry of props.view.provenance) {
        counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1);
    }
    return counts;
});

const options = computed<readonly FilterBarOption[]>(() => [
    {value: ALL, label: text.t("sheet.allGroups"), iconClass: "i-lucide-layers", count: props.view.provenance.length},
    ...props.view.groups.map((name): FilterBarOption => ({
        value: name,
        label: name,
        iconClass: "i-lucide-messages-square",
        count: groupCounts.value.get(name) ?? 0,
    })),
]);
const messages = computed(() => (group.value === ALL ? props.view.provenance : props.view.provenance.filter((entry) => entry.group === group.value)));

function selectGroup(value: FilterBarValue): void {
    group.value = typeof value === "string" ? value : ALL;
}
</script>

<template>
    <article class="flex flex-col gap-6">
        <header class="flex flex-col gap-3">
            <h2 class="cosmos-serif text-[29px] leading-[1.35]">{{ props.view.title }}</h2>
            <div class="flex flex-wrap gap-1.5">
                <span class="cosmos-pill cosmos-pill-clay">{{ props.view.term }}</span>
                <span class="cosmos-pill">{{ text.t("card.messages", {n: props.view.messageCount}) }}</span>
                <span class="cosmos-pill">{{ text.t("card.participants", {n: props.view.participantCount}) }}</span>
                <span v-for="name in props.view.groups" :key="name" class="cosmos-pill">{{ name }}</span>
            </div>
        </header>

        <section class="rounded-[var(--cosmos-radius-card)] p-5" style="background: var(--accent-bg);" data-toc-section="consensus">
            <h3 class="mb-2 text-xs font-semibold" style="color: var(--accent-text);">{{ text.t("sheet.consensus") }}</h3>
            <p class="cosmos-reading-text">{{ props.view.summary }}</p>
        </section>

        <section class="flex flex-col gap-3" data-toc-section="chat">
            <div class="flex flex-col gap-2">
                <h3 class="cosmos-serif text-[19px]">{{ text.t("sheet.chat") }}</h3>
                <FilterBar
                    v-if="props.view.groups.length > 1"
                    :model-value="group"
                    size="sm"
                    :options="options"
                    :aria-label="text.t('sheet.filter')"
                    :more-label="text.t('sheet.moreGroups')"
                    data-cosmos-group-filter
                    @update:model-value="selectGroup"
                />
            </div>
            <TransitionGroup name="cosmos-feed" tag="ul" class="flex flex-col gap-2">
                <li v-for="entry in messages" :key="entry.itemId" class="flex items-start gap-3 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);" data-cosmos-message>
                    <div class="min-w-0 flex-1">
                        <p class="text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ entry.group }}<template v-if="entry.at !== null"> · {{ text.ago(entry.at, props.now) }}</template></p>
                        <p class="mt-1 text-[14px] leading-[1.75]">{{ entry.excerpt }}</p>
                    </div>
                    <IconButton size="xs" icon-class="i-lucide-bookmark-plus" :title="text.t('sheet.excerpt')" data-cosmos-message-excerpt @click="emit('excerpt', entry.excerpt, entry.group)" />
                </li>
            </TransitionGroup>
        </section>
    </article>
</template>
