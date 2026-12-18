<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref} from "vue";

import type {WatchdogStatusView} from "cosmos/plugins/workbench-shell/shared/dto";
import type {CosmosAppearance} from "cosmos/shared/palette";

import {CHANNELS} from "../state/workbench";
import type {Channel, Ticket} from "../state/workbench";
import {useCosmosText} from "../text";
import WatchdogCapsule from "./WatchdogCapsule.vue";

const props = defineProps<{
    channel: Channel;
    searchQuery: string;
    counts: Readonly<Record<Channel, number>>;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    appearance: CosmosAppearance;
    scrolled: boolean;
    syncing: boolean;
    offline: boolean;
    companionOpen: boolean;
    researchOpen: boolean;
    now: number;
}>();

const emit = defineEmits<{
    select: [channel: Channel];
    search: [query: string];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    watchdogOpened: [];
    companion: [];
    research: [];
    openSettings: [];
    toggleAppearance: [];
}>();

const text = useCosmosText();
const searchInput = ref<HTMLInputElement | null>(null);

function onSearchInput(event: Event): void {
    emit("search", (event.target as HTMLInputElement).value);
}

function clearSearch(): void {
    emit("search", "");
    searchInput.value?.focus();
}

function onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
        if (props.searchQuery !== "") emit("search", "");
        searchInput.value?.blur();
    }
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target !== null && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    event.preventDefault();
    searchInput.value?.focus();
}

onMounted(() => window.addEventListener("keydown", onGlobalKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onGlobalKeydown));
</script>

<template>
    <!-- 居中悬浮灵动药丸控制岛：浮在主画廊内部呼吸留白里，不占满宽、不触碰主浮岛四角 -->
    <header class="cosmos-pill-dock" data-cosmos-masthead>
        <div class="cosmos-floating-pill" :data-scrolled="props.scrolled" data-cosmos-floating-pill>
            <div class="cosmos-pill-segments" role="tablist" :aria-label="text.t('masthead.tabs')" data-cosmos-tabs>
                <button
                    v-for="entry in CHANNELS"
                    :key="entry"
                    type="button"
                    role="tab"
                    class="cosmos-seg-btn"
                    :aria-selected="props.channel === entry"
                    :data-active="props.channel === entry"
                    :data-cosmos-tab="entry"
                    @click="emit('select', entry)"
                >{{ text.t(`tab.${entry}`) }}</button>
            </div>

            <span class="cosmos-pill-sep" aria-hidden="true" />

            <label class="cosmos-search-pill" :data-has-value="props.searchQuery.trim() !== ''" data-cosmos-search>
                <span class="i-lucide-search size-3.5 shrink-0" style="color: var(--text-muted);" aria-hidden="true" />
                <input
                    ref="searchInput"
                    type="search"
                    :value="props.searchQuery"
                    :placeholder="text.t('masthead.searchPlaceholder')"
                    :aria-label="text.t('masthead.search')"
                    data-cosmos-search-input
                    @input="onSearchInput"
                    @keydown="onSearchKeydown"
                >
                <button
                    v-if="props.searchQuery !== ''"
                    type="button"
                    class="grid size-4 shrink-0 place-items-center rounded-full hover:bg-[var(--bg-hover)]"
                    :title="text.t('masthead.clearSearch')"
                    :aria-label="text.t('masthead.clearSearch')"
                    data-cosmos-search-clear
                    @click="clearSearch"
                >
                    <span class="i-lucide-x size-3" />
                </button>
                <kbd
                    v-else
                    class="shrink-0 rounded-[5px] border border-[var(--cosmos-line)] px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] leading-none"
                    style="background: var(--bg-main); color: var(--text-muted);"
                    aria-hidden="true"
                >/</kbd>
            </label>

            <span class="cosmos-pill-sep" aria-hidden="true" />

            <span v-if="props.offline" role="status" class="cosmos-pill cosmos-pill-clay">{{ text.t("masthead.offline") }}</span>
            <span v-if="props.syncing" role="status" class="cosmos-pill cosmos-pill-pine" data-cosmos-syncing>
                <span class="i-lucide-loader-circle size-3 animate-spin motion-reduce:animate-none" />
                <span>{{ text.t("masthead.syncing") }}</span>
            </span>

            <WatchdogCapsule
                :status="props.status"
                :tickets="props.tickets"
                :now="props.now"
                @resolve="(ids) => emit('resolve', ids)"
                @refresh="emit('refreshWatchdog')"
                @opened="emit('watchdogOpened')"
            />

            <button
                type="button"
                class="cosmos-pill-chip"
                :data-active="props.companionOpen"
                :aria-pressed="props.companionOpen"
                :title="text.t('companion.subtitle')"
                data-cosmos-companion-toggle
                @click="emit('companion')"
            >
                <span class="i-lucide-panel-right size-3.5 shrink-0" />
                <span class="max-[1020px]:hidden">{{ text.t("masthead.companion") }}</span>
            </button>

            <button
                type="button"
                class="cosmos-pill-chip"
                :data-active="props.researchOpen"
                :aria-pressed="props.researchOpen"
                :title="text.t('masthead.research')"
                data-cosmos-research-toggle
                @click="emit('research')"
            >
                <span class="i-lucide-bot size-3.5 shrink-0" />
                <span class="max-[1080px]:hidden">{{ text.t("masthead.research") }}</span>
            </button>

            <button
                type="button"
                class="cosmos-pill-chip cosmos-pill-chip-settings"
                :title="text.t('masthead.settingsTitle')"
                :aria-label="text.t('masthead.settings')"
                data-cosmos-masthead-settings
                @click="emit('openSettings')"
            >
                <span class="i-lucide-settings size-3.5 shrink-0" />
                <span>{{ text.t("masthead.settings") }}</span>
            </button>

            <button
                type="button"
                class="cosmos-pill-icon-btn"
                :title="text.t(props.appearance === 'light' ? 'masthead.toDark' : 'masthead.toLight')"
                :aria-label="text.t(props.appearance === 'light' ? 'masthead.toDark' : 'masthead.toLight')"
                data-cosmos-theme-toggle
                @click="emit('toggleAppearance')"
            >
                <span class="size-4" :class="props.appearance === 'light' ? 'i-lucide-moon' : 'i-lucide-sun'" />
            </button>
        </div>
    </header>
</template>
