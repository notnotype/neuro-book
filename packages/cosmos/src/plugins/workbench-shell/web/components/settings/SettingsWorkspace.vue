<script setup lang="ts">
import {computed} from "vue";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";
import SettingsChannelsSection from "./SettingsChannelsSection.vue";
import SettingsModelsSection from "./SettingsModelsSection.vue";
import SettingsProfileSection from "./SettingsProfileSection.vue";
import SettingsWatchdogSection from "./SettingsWatchdogSection.vue";

const props = defineProps<{
    workbench: Workbench;
    now: number;
}>();

const emit = defineEmits<{
    openVocab: [event: Event];
    openOnboarding: [];
}>();

const text = useCosmosText();
const section = computed(() => props.workbench.settingsSection.value);

const heading = computed(() => {
    switch (section.value) {
        case "channels":
            return {title: text.t("settings.section.channels"), desc: text.t("settings.section.channelsDesc")};
        case "models":
            return {title: text.t("settings.section.models"), desc: text.t("settings.section.modelsDesc")};
        case "watchdog":
            return {title: text.t("settings.section.watchdog"), desc: text.t("settings.section.watchdogDesc")};
        case "profile":
            return {title: text.t("settings.section.profile"), desc: text.t("settings.section.profileDesc")};
    }
});
</script>

<template>
    <div class="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-9 pt-7 pb-14 select-text max-[1240px]:px-6 max-[1240px]:pt-6" data-cosmos-settings-workspace>
        <header class="flex flex-wrap items-end justify-between gap-4">
            <div>
                <h1 class="cosmos-serif text-[27px] leading-tight max-[1240px]:text-2xl" style="color: var(--text-main);" data-cosmos-settings-title>
                    {{ heading.title }}
                </h1>
                <p class="mt-1.5 max-w-[640px] text-[13.5px] leading-relaxed" style="color: var(--text-secondary);">
                    {{ heading.desc }}
                </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
                <span class="cosmos-pill h-8 px-3 text-xs font-medium">
                    <span class="size-[7px] rounded-full" style="background: var(--accent-main);" aria-hidden="true" />
                    <span>{{ text.t("settings.syncState") }}</span>
                </span>
            </div>
        </header>

        <SettingsChannelsSection v-if="section === 'channels'" :workbench="props.workbench" :now="props.now" />
        <SettingsModelsSection v-else-if="section === 'models'" :workbench="props.workbench" />
        <SettingsWatchdogSection v-else-if="section === 'watchdog'" :workbench="props.workbench" :now="props.now" />
        <SettingsProfileSection
            v-else
            :workbench="props.workbench"
            @open-vocab="(event) => emit('openVocab', event)"
            @open-onboarding="emit('openOnboarding')"
        />
    </div>
</template>
