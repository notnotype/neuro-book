<script setup lang="ts">
import {computed} from "vue";

import {Tooltip} from "@notnotype/nb-ui/components";

import {CHANNELS} from "../state/workbench";
import type {Channel} from "../state/workbench";
import {useCosmosText} from "../text";

const props = defineProps<{
    expanded: boolean;
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
}>();

const emit = defineEmits<{
    toggle: [];
    select: [channel: Channel];
    channels: [];
    onboarding: [];
}>();

const text = useCosmosText();

const ICONS: Readonly<Record<Channel, string>> = {
    all: "i-lucide-newspaper",
    deep_article: "i-lucide-book-open",
    interactive_brief: "i-lucide-chart-column",
    qq_topic: "i-lucide-messages-square",
    vocab_app: "i-lucide-graduation-cap",
};

const activeIndex = computed(() => CHANNELS.indexOf(props.channel));
const footer = computed(() => [
    {id: "onboarding", icon: "i-lucide-wand-sparkles", label: text.t("nav.onboarding"), run: () => emit("onboarding")},
    {id: "channels", icon: "i-lucide-radio-tower", label: text.t("nav.channels"), run: () => emit("channels")},
]);
</script>

<template>
    <nav class="isolate flex h-full w-full flex-col gap-3 px-2 py-3" style="background: var(--bg-sidebar);" :aria-label="text.t('nav.label')" data-cosmos-rail>
        <button
            type="button"
            class="flex h-10 shrink-0 items-center gap-2.5 rounded-[var(--radius-panel)] px-2"
            :class="props.expanded ? 'justify-start' : 'justify-center'"
            :title="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
            :aria-label="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
            :aria-expanded="props.expanded"
            data-cosmos-rail-toggle
            @click="emit('toggle')"
        >
            <span class="cosmos-serif grid size-7 shrink-0 place-items-center rounded-[var(--radius-control)] text-base" style="background: var(--accent-main); color: var(--text-inverse);">C</span>
            <span v-if="props.expanded" class="cosmos-serif truncate text-base">Cosmos</span>
        </button>

        <ul class="relative flex flex-col gap-1">
            <li
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 top-0 h-10 rounded-[var(--radius-pill)] transition-transform duration-[var(--motion-move)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                :style="{transform: `translateY(${activeIndex * 44}px)`, background: 'var(--accent-bg)'}"
                data-cosmos-nav-indicator
            />
            <li v-for="entry in CHANNELS" :key="entry" class="relative">
                <Tooltip :text="text.t(`channel.${entry}`)" side="right" :disabled="props.expanded">
                    <button
                        type="button"
                        class="flex h-10 w-full items-center gap-2.5 rounded-[var(--radius-pill)] text-sm transition-colors duration-[var(--motion-fast)]"
                        :class="props.expanded ? 'justify-start px-3' : 'justify-center'"
                        :style="{color: props.channel === entry ? 'var(--accent-text)' : 'var(--text-secondary)', fontWeight: props.channel === entry ? 600 : 400}"
                        :aria-current="props.channel === entry ? 'page' : undefined"
                        :aria-label="text.t(`channel.${entry}`)"
                        :data-cosmos-nav="entry"
                        @click="emit('select', entry)"
                    >
                        <span class="size-4 shrink-0" :class="ICONS[entry]" />
                        <span v-if="props.expanded" class="min-w-0 flex-1 truncate text-left">{{ text.t(`channel.${entry}`) }}</span>
                        <span v-if="props.expanded" class="text-[length:var(--text-2xs)] tabular-nums" style="color: var(--text-muted);">{{ props.counts[entry] }}</span>
                    </button>
                </Tooltip>
            </li>
        </ul>

        <ul class="mt-auto flex flex-col gap-1">
            <li v-for="item in footer" :key="item.id">
                <Tooltip :text="item.label" side="right" :disabled="props.expanded">
                    <button
                        type="button"
                        class="flex h-10 w-full items-center gap-2.5 rounded-[var(--radius-pill)] text-sm transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-hover)]"
                        :class="props.expanded ? 'justify-start px-3' : 'justify-center'"
                        style="color: var(--text-secondary);"
                        :aria-label="item.label"
                        :data-cosmos-rail-action="item.id"
                        @click="item.run()"
                    >
                        <span class="size-4 shrink-0" :class="item.icon" />
                        <span v-if="props.expanded" class="truncate">{{ item.label }}</span>
                    </button>
                </Tooltip>
            </li>
        </ul>
    </nav>
</template>
