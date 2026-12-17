<script setup lang="ts">
import {computed} from "vue";

import {IconButton, SegmentedControl} from "@notnotype/nb-ui/components";

import type {WatchdogStatusView} from "cosmos/plugins/workbench-shell/shared/dto";
import type {CosmosAppearance} from "cosmos/shared/palette";

import {CHANNELS} from "../state/workbench";
import type {Channel, Ticket} from "../state/workbench";
import {useCosmosText} from "../text";
import WatchdogCapsule from "./WatchdogCapsule.vue";

const props = defineProps<{
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    appearance: CosmosAppearance;
    scrolled: boolean;
    syncing: boolean;
    offline: boolean;
    now: number;
}>();

const emit = defineEmits<{
    select: [channel: Channel];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    watchdogOpened: [];
    research: [];
    channels: [];
    toggleAppearance: [];
}>();

const text = useCosmosText();

const today = computed(() => new Intl.DateTimeFormat(text.locale, {year: "numeric", month: "long", day: "numeric", weekday: "long"}).format(props.now));
const options = computed(() => CHANNELS.map((value) => ({value, label: text.t(`tab.${value}`)})));
</script>

<template>
    <header
        class="relative z-10 shrink-0 transition-shadow duration-[var(--motion-base)]"
        :style="{background: 'var(--bg-main)', boxShadow: props.scrolled ? 'var(--shadow-panel)' : 'none'}"
        data-cosmos-masthead
    >
        <div class="absolute inset-x-0 top-0 h-0.5" aria-hidden="true">
            <div v-if="props.syncing" class="cosmos-sync" data-cosmos-syncing />
        </div>
        <div class="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-8 py-3 max-[1240px]:px-5">
            <div class="flex min-w-0 items-baseline gap-3">
                <h1 class="cosmos-serif text-[22px] leading-tight whitespace-nowrap">{{ text.t(`channel.${props.channel}`) }}</h1>
                <span class="text-xs whitespace-nowrap max-[1240px]:hidden" style="color: var(--text-muted);">{{ today }}</span>
            </div>
            <SegmentedControl
                :model-value="props.channel"
                :options="options"
                size="sm"
                variant="raised"
                :aria-label="text.t('masthead.tabs')"
                data-cosmos-tabs
                @update:model-value="(value) => emit('select', value as Channel)"
            />
            <div class="ml-auto flex items-center gap-2">
                <span v-if="props.offline" role="status" class="cosmos-pill cosmos-pill-clay">{{ text.t("masthead.offline") }}</span>
                <WatchdogCapsule :status="props.status" :tickets="props.tickets" :now="props.now" @resolve="(ids) => emit('resolve', ids)" @refresh="emit('refreshWatchdog')" @opened="emit('watchdogOpened')" />
                <IconButton size="md" icon-class="i-lucide-bot" :title="text.t('masthead.research')" data-cosmos-research-toggle @click="emit('research')" />
                <IconButton size="md" icon-class="i-lucide-radio-tower" :title="text.t('masthead.channels')" data-cosmos-channels-toggle @click="emit('channels')" />
                <IconButton
                    size="md"
                    :icon-class="props.appearance === 'light' ? 'i-lucide-moon' : 'i-lucide-sun'"
                    :title="text.t(props.appearance === 'light' ? 'masthead.toDark' : 'masthead.toLight')"
                    data-cosmos-theme-toggle
                    @click="emit('toggleAppearance')"
                />
            </div>
        </div>
    </header>
</template>
