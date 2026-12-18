<script setup lang="ts">
import {computed} from "vue";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";
import SettingsAppearanceSection from "./SettingsAppearanceSection.vue";
import SettingsChannelsSection from "./SettingsChannelsSection.vue";
import SettingsMaintenanceSection from "./SettingsMaintenanceSection.vue";
import SettingsModelsSection from "./SettingsModelsSection.vue";
import SettingsNetworkSection from "./SettingsNetworkSection.vue";
import SettingsProfileSection from "./SettingsProfileSection.vue";
import SettingsRecommendationSection from "./SettingsRecommendationSection.vue";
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
        case "network":
            return {title: text.t("settings.section.network"), desc: text.t("settings.section.networkDesc")};
        case "models":
            return {title: text.t("settings.section.models"), desc: text.t("settings.section.modelsDesc")};
        case "watchdog":
            return {title: text.t("settings.section.watchdog"), desc: text.t("settings.section.watchdogDesc")};
        case "appearance":
            return {title: text.t("settings.section.appearance"), desc: text.t("settings.section.appearanceDesc")};
        case "profile":
            return {title: text.t("settings.section.profile"), desc: text.t("settings.section.profileDesc")};
        case "recommendation":
            return {title: text.t("settings.section.recommendation"), desc: text.t("settings.section.recommendationDesc")};
        case "maintenance":
            return {title: text.t("settings.section.maintenance"), desc: text.t("settings.section.maintenanceDesc")};
    }
});
</script>

<template>
    <div class="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-9 pt-7 pb-14 select-text max-[1240px]:px-6 max-[1240px]:pt-6" data-cosmos-settings-workspace>
        <header class="flex flex-wrap items-end justify-between gap-4">
            <div>
                <h1 class="cosmos-serif text-[28px] leading-tight max-[1240px]:text-2xl" style="color: var(--text-main);" data-cosmos-settings-title>
                    {{ heading.title }}
                </h1>
                <p class="mt-1.5 max-w-[660px] text-[length:var(--cosmos-body-sm)] leading-relaxed" style="color: var(--text-secondary);">
                    {{ heading.desc }}
                </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
                <span class="cosmos-pill h-8 px-3 text-[length:var(--text-xs)] font-medium">
                    <span class="size-[7px] rounded-full" style="background: var(--accent-main);" aria-hidden="true" />
                    <span>{{ text.t("settings.syncState") }}</span>
                </span>
            </div>
        </header>

        <SettingsChannelsSection v-if="section === 'channels'" :workbench="props.workbench" :now="props.now" />
        <SettingsNetworkSection v-else-if="section === 'network'" :workbench="props.workbench" />
        <SettingsModelsSection v-else-if="section === 'models'" :workbench="props.workbench" />
        <SettingsWatchdogSection v-else-if="section === 'watchdog'" :workbench="props.workbench" :now="props.now" />
        <SettingsAppearanceSection v-else-if="section === 'appearance'" :workbench="props.workbench" />
        <SettingsProfileSection
            v-else-if="section === 'profile'"
            :workbench="props.workbench"
            @open-vocab="(event) => emit('openVocab', event)"
            @open-onboarding="emit('openOnboarding')"
        />
        <SettingsRecommendationSection v-else-if="section === 'recommendation'" :workbench="props.workbench" :now="props.now" />
        <SettingsMaintenanceSection v-else :workbench="props.workbench" :now="props.now" />
    </div>
</template>
