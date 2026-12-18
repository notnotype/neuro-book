<script setup lang="ts">
import {computed} from "vue";

import {Tooltip} from "@notnotype/nb-ui/components";

import type {CosmosAppearance} from "cosmos/shared/palette";
import type {CosmosAppearanceMode} from "cosmos/shared/preferences";

import {CHANNELS, SETTINGS_SECTIONS} from "../state/workbench";
import type {Channel, SettingsSection, WorkbenchViewMode} from "../state/workbench";
import {useCosmosText} from "../text";

export interface NavSettingsSummary {
    readonly readyCount: number;
    readonly totalCount: number;
    readonly channelsSub: string;
    readonly networkSub: string;
    readonly modelsSub: string;
    readonly watchdogSub: string;
    readonly appearanceSub: string;
    readonly recommendationSub: string;
    readonly maintenanceSub: string;
}

const props = withDefaults(defineProps<{
    mode: WorkbenchViewMode;
    expanded: boolean;
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
    channelDegraded?: boolean;
    settingsSection: SettingsSection;
    appearance: CosmosAppearance;
    appearanceMode?: CosmosAppearanceMode;
    settingsSummary: NavSettingsSummary;
}>(), {channelDegraded: false, appearanceMode: "light"});

const emit = defineEmits<{
    toggle: [];
    select: [channel: Channel];
    openSettings: [];
    closeSettings: [];
    selectSettingsSection: [section: SettingsSection];
    setAppearance: [appearance: CosmosAppearance];
    setAppearanceMode: [mode: CosmosAppearanceMode];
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

const SETTINGS_ICONS: Readonly<Record<SettingsSection, string>> = {
    channels: "i-lucide-sliders-horizontal",
    network: "i-lucide-globe",
    models: "i-lucide-key-round",
    watchdog: "i-lucide-bell-ring",
    appearance: "i-lucide-palette",
    profile: "i-lucide-book-user",
    recommendation: "i-lucide-sparkles",
    maintenance: "i-lucide-database",
};

const activeIndex = computed(() => CHANNELS.indexOf(props.channel));
const activeSettingsIndex = computed(() => SETTINGS_SECTIONS.indexOf(props.settingsSection));

function settingsSub(section: SettingsSection): string {
    switch (section) {
        case "channels":
            return props.settingsSummary.channelsSub;
        case "network":
            return props.settingsSummary.networkSub;
        case "models":
            return props.settingsSummary.modelsSub;
        case "watchdog":
            return props.settingsSummary.watchdogSub;
        case "appearance":
            return props.settingsSummary.appearanceSub;
        case "profile":
            return text.t("settings.navSub.profile");
        case "recommendation":
            return props.settingsSummary.recommendationSub;
        case "maintenance":
            return props.settingsSummary.maintenanceSub;
    }
}
</script>

<template>
    <!-- 左侧导航浮岛（20px 全圆角 + overflow-hidden）：在主界面导航与设置子导航之间原地平滑切换 -->
    <nav
        class="cosmos-nav-island isolate flex h-full w-full flex-col select-none"
        :class="props.mode === 'settings' ? 'px-3 py-3.5' : 'px-[9px] py-3'"
        :aria-label="props.mode === 'settings' ? text.t('settings.navLabel') : text.t('nav.label')"
        :data-mode="props.mode"
        :data-expanded="props.mode === 'settings' ? true : props.expanded"
        data-cosmos-rail
    >
        <!-- ===============================================================
             形态 A：设置子导航岛（原地替换左浮岛，零左边框，滑动纸墨胶囊）
             =============================================================== -->
        <template v-if="props.mode === 'settings'">
            <button
                type="button"
                class="flex h-[38px] w-full shrink-0 items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--cosmos-line)] px-3.5 text-[length:var(--cosmos-body-sm)] font-medium transition-[background-color,border-color] duration-[var(--motion-fast)] hover:border-[var(--border-color)] hover:bg-[var(--bg-hover)]"
                style="background: var(--bg-panel); color: var(--text-main); box-shadow: var(--cosmos-shadow-nav-pill);"
                data-cosmos-settings-back
                @click="emit('closeSettings')"
            >
                <span class="i-lucide-arrow-left size-4 shrink-0" style="color: var(--accent-main);" aria-hidden="true" />
                <span class="truncate">{{ text.t("settings.backHome") }}</span>
            </button>

            <div class="mt-4 mb-3 flex shrink-0 items-center justify-between gap-2 px-2">
                <span class="cosmos-serif text-[18px] leading-tight" style="color: var(--text-main);">{{ text.t("settings.navTitle") }}</span>
                <span class="cosmos-pill cosmos-pill-pine text-[11px] font-medium tabular-nums">
                    {{ text.t("settings.healthBadge", {online: props.settingsSummary.readyCount, total: props.settingsSummary.totalCount}) }}
                </span>
            </div>

            <ul class="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" role="tablist" aria-orientation="vertical" :aria-label="text.t('settings.navLabel')">
                <li
                    aria-hidden="true"
                    class="cosmos-settings-nav-indicator"
                    :style="{transform: `translateY(${activeSettingsIndex * 56}px)`}"
                    data-cosmos-settings-nav-indicator
                />
                <li v-for="section in SETTINGS_SECTIONS" :key="section" class="relative z-[1] shrink-0">
                    <button
                        type="button"
                        role="tab"
                        class="flex h-[52px] w-full items-center gap-2.5 rounded-[13px] px-3 text-left transition-colors duration-[var(--motion-fast)]"
                        :class="props.settingsSection === section ? '' : 'hover:bg-[var(--bg-subtle)]'"
                        :style="{color: props.settingsSection === section ? 'var(--text-main)' : 'var(--text-secondary)'}"
                        :aria-selected="props.settingsSection === section"
                        :data-active="props.settingsSection === section"
                        :data-cosmos-settings-nav="section"
                        @click="emit('selectSettingsSection', section)"
                    >
                        <span
                            class="grid size-[30px] shrink-0 place-items-center rounded-[9px] transition-colors duration-[var(--motion-fast)]"
                            :style="{
                                background: props.settingsSection === section ? 'var(--accent-bg)' : 'var(--bg-subtle)',
                                color: props.settingsSection === section ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }"
                            aria-hidden="true"
                        >
                            <span class="size-4" :class="SETTINGS_ICONS[section]" />
                        </span>
                        <span class="flex min-w-0 flex-1 flex-col">
                            <span class="truncate text-[length:var(--cosmos-body-sm)] font-medium leading-tight">{{ text.t(`settings.section.${section}`) }}</span>
                            <span class="mt-0.5 truncate text-[length:var(--text-2xs)] leading-tight" style="color: var(--text-muted);">{{ settingsSub(section) }}</span>
                        </span>
                    </button>
                </li>
            </ul>

            <div class="mt-auto flex shrink-0 flex-col gap-2 pt-3">
                <div class="cosmos-settings-well flex items-center gap-2.5 !px-3 !py-2.5">
                    <span class="grid size-[30px] shrink-0 place-items-center rounded-[9px]" style="background: var(--accent-bg); color: var(--accent-text);" aria-hidden="true">
                        <span class="i-lucide-shield-check size-4" />
                    </span>
                    <div class="min-w-0">
                        <p class="truncate text-xs font-semibold leading-tight" style="color: var(--text-main);">{{ text.t("settings.vaultTitle") }}</p>
                        <p class="mt-0.5 truncate text-[11px] leading-tight" style="color: var(--text-muted);">{{ text.t("settings.vaultSub") }}</p>
                    </div>
                </div>

                <div class="grid grid-cols-3 gap-1 rounded-[12px] p-[3px]" style="background: var(--bg-subtle);" role="group" :aria-label="text.t('settings.appearance.modeLabel')">
                    <button
                        type="button"
                        class="inline-flex h-[30px] items-center justify-center gap-1 rounded-[9px] text-[12px] font-medium transition-[background-color,color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: props.appearanceMode === 'system' ? 'var(--bg-panel)' : 'transparent',
                            color: props.appearanceMode === 'system' ? 'var(--text-main)' : 'var(--text-secondary)',
                            boxShadow: props.appearanceMode === 'system' ? 'var(--cosmos-shadow-nav-pill)' : 'none',
                        }"
                        data-cosmos-settings-theme="system"
                        @click="emit('setAppearanceMode', 'system')"
                    >
                        <span class="i-lucide-monitor size-3.5" aria-hidden="true" />
                        <span>{{ text.t("settings.themeSystem") }}</span>
                    </button>
                    <button
                        type="button"
                        class="inline-flex h-[30px] items-center justify-center gap-1 rounded-[9px] text-[12px] font-medium transition-[background-color,color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: props.appearanceMode === 'light' ? 'var(--bg-panel)' : 'transparent',
                            color: props.appearanceMode === 'light' ? 'var(--text-main)' : 'var(--text-secondary)',
                            boxShadow: props.appearanceMode === 'light' ? 'var(--cosmos-shadow-nav-pill)' : 'none',
                        }"
                        data-cosmos-settings-theme="light"
                        @click="emit('setAppearanceMode', 'light'); emit('setAppearance', 'light')"
                    >
                        <span class="i-lucide-sun size-3.5" aria-hidden="true" />
                        <span>{{ text.t("settings.themeLightShort") }}</span>
                    </button>
                    <button
                        type="button"
                        class="inline-flex h-[30px] items-center justify-center gap-1 rounded-[9px] text-[12px] font-medium transition-[background-color,color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: props.appearanceMode === 'dark' ? 'var(--bg-panel)' : 'transparent',
                            color: props.appearanceMode === 'dark' ? 'var(--text-main)' : 'var(--text-secondary)',
                            boxShadow: props.appearanceMode === 'dark' ? 'var(--cosmos-shadow-nav-pill)' : 'none',
                        }"
                        data-cosmos-settings-theme="dark"
                        @click="emit('setAppearanceMode', 'dark'); emit('setAppearance', 'dark')"
                    >
                        <span class="i-lucide-moon size-3.5" aria-hidden="true" />
                        <span>{{ text.t("settings.themeDarkShort") }}</span>
                    </button>
                </div>
            </div>
        </template>

        <!-- ===============================================================
             形态 B：主界面导航岛（36px 图标轴线 + 左下角高可见度「⚙️ 设置」入口）
             =============================================================== -->
        <template v-else>
            <!-- Row 1：品牌徽标（固定左上轴线） -->
            <div class="flex h-9 shrink-0 items-center gap-2.5">
                <span
                    class="cosmos-serif grid size-9 shrink-0 place-items-center rounded-[12px] text-[17px] shadow-[0_4px_12px_-4px_rgba(31,81,63,0.4)]"
                    style="background: var(--accent-main); color: var(--text-inverse);"
                    aria-hidden="true"
                >C</span>
                <div
                    class="flex min-w-0 flex-col whitespace-nowrap transition-[opacity,transform] duration-[var(--motion-base)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                    :class="props.expanded ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-1 opacity-0'"
                    :aria-hidden="!props.expanded || undefined"
                >
                    <span class="cosmos-serif text-[16px] leading-tight" style="color: var(--text-main);">Cosmos</span>
                    <span class="text-[11px] leading-tight" style="color: var(--text-muted);">{{ text.t("nav.brandSub") }}</span>
                </div>
            </div>

            <!-- Row 2：原地锚定的侧栏展开/收起按钮（收起态 56px 与展开态 228–320px 保持完全相同的左上角坐标） -->
            <div class="mt-2 flex h-9 shrink-0 items-center gap-2.5">
                <Tooltip :text="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')" side="right" :disabled="props.expanded">
                    <button
                        type="button"
                        class="grid size-9 shrink-0 place-items-center rounded-[11px] border border-transparent transition-[background-color,color,border-color] duration-[var(--motion-fast)] hover:border-[var(--cosmos-line)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]"
                        style="color: var(--text-secondary);"
                        :title="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
                        :aria-label="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
                        :aria-expanded="props.expanded"
                        data-cosmos-rail-toggle
                        @click="emit('toggle')"
                    >
                        <span class="size-[17px]" :class="props.expanded ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'" />
                    </button>
                </Tooltip>
                <button
                    type="button"
                    tabindex="-1"
                    class="truncate text-left text-xs whitespace-nowrap transition-[opacity,transform,color] duration-[var(--motion-base)] ease-[var(--ease-layout)] hover:text-[var(--text-main)] motion-reduce:transition-none"
                    :class="props.expanded ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-1 opacity-0'"
                    style="color: var(--text-muted);"
                    :aria-hidden="!props.expanded || undefined"
                    @click="emit('toggle')"
                >{{ text.t("nav.collapse") }}</button>
            </div>

            <!-- 中部频道列表：共享 36px 图标轴线，选中项走松烟绿柔胶囊，零左边框 -->
            <div class="cosmos-scroll mt-4 flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto">
                <div
                    class="flex h-5 shrink-0 items-center px-2.5 text-[11px] font-medium whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                    :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                    style="color: var(--text-muted);"
                    aria-hidden="true"
                >{{ text.t("nav.groupChannels") }}</div>
                <ul class="relative flex flex-col gap-1">
                    <li
                        aria-hidden="true"
                        class="pointer-events-none absolute inset-x-0 top-0 h-9 rounded-[11px] transition-transform duration-[var(--motion-move)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                        :style="{transform: `translateY(${activeIndex * 40}px)`, background: 'var(--accent-bg)'}"
                        data-cosmos-nav-indicator
                    />
                    <li v-for="entry in CHANNELS" :key="entry" class="relative">
                        <Tooltip :text="text.t(`channel.${entry}`)" side="right" :disabled="props.expanded">
                            <button
                                type="button"
                                class="flex h-9 w-full items-center gap-2.5 rounded-[11px] text-[length:var(--cosmos-body-sm)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-subtle)]"
                                :style="{color: props.channel === entry ? 'var(--accent-text)' : 'var(--text-secondary)', fontWeight: props.channel === entry ? 600 : 400}"
                                :aria-current="props.channel === entry ? 'page' : undefined"
                                :aria-label="text.t(`channel.${entry}`)"
                                :data-cosmos-nav="entry"
                                @click="emit('select', entry)"
                            >
                                <span class="grid size-9 shrink-0 place-items-center">
                                    <span class="size-4" :class="ICONS[entry]" />
                                </span>
                                <span
                                    class="min-w-0 flex-1 truncate text-left whitespace-nowrap transition-[opacity,transform] duration-[var(--motion-fast)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                                    :class="props.expanded ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0'"
                                >{{ text.t(`channel.${entry}`) }}</span>
                                <span
                                    class="pr-2.5 text-[11px] tabular-nums transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                                    :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                                    :style="{color: props.channel === entry ? 'var(--accent-text)' : 'var(--text-muted)'}"
                                >{{ props.counts[entry] }}</span>
                            </button>
                        </Tooltip>
                    </li>
                </ul>
            </div>

            <!-- 底部高可见度「⚙️ 设置」入口按钮 + 开箱引导入口 -->
            <ul class="mt-auto flex shrink-0 flex-col gap-1.5 pt-2.5">
                <li>
                    <Tooltip :text="text.t('nav.settingsTooltip')" side="right" :disabled="props.expanded">
                        <button
                            type="button"
                            class="flex h-[46px] w-full items-center gap-2.5 overflow-hidden rounded-[14px] border border-[var(--border-accent)] pr-2.5 text-left transition-[background-color,border-color] duration-[var(--motion-fast)] hover:border-[var(--accent-main)] hover:bg-[var(--accent-bg)]"
                            style="background: var(--bg-panel); color: var(--text-main); box-shadow: var(--cosmos-shadow-nav-pill);"
                            :title="text.t('nav.settingsTooltip')"
                            :aria-label="text.t('nav.settings')"
                            data-cosmos-open-settings
                            data-cosmos-rail-action="channels"
                            @click="emit('openSettings')"
                        >
                            <span class="relative grid size-9 shrink-0 place-items-center" style="color: var(--accent-main);">
                                <span class="i-lucide-settings size-[18px]" />
                                <span
                                    class="absolute top-2 right-1.5 size-[7px] rounded-full"
                                    :style="{background: props.channelDegraded ? 'var(--cosmos-clay)' : 'var(--accent-main)'}"
                                    aria-hidden="true"
                                />
                            </span>
                            <span
                                class="flex min-w-0 flex-col whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                                :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                            >
                                <span class="truncate text-[12.5px] font-semibold leading-tight" style="color: var(--text-main);">{{ text.t("nav.settings") }}</span>
                                <span class="truncate text-[11px] leading-tight" style="color: var(--text-muted);">{{ text.t("nav.settingsSub") }}</span>
                            </span>
                        </button>
                    </Tooltip>
                </li>
                <li>
                    <Tooltip :text="text.t('nav.onboarding')" side="right" :disabled="props.expanded">
                        <button
                            type="button"
                            class="flex h-9 w-full items-center gap-2.5 rounded-[11px] text-[13px] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]"
                            style="color: var(--text-secondary);"
                            :aria-label="text.t('nav.onboarding')"
                            data-cosmos-rail-action="onboarding"
                            @click="emit('onboarding')"
                        >
                            <span class="grid size-9 shrink-0 place-items-center">
                                <span class="i-lucide-wand-sparkles size-4" />
                            </span>
                            <span
                                class="truncate whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                                :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                            >{{ text.t("nav.onboarding") }}</span>
                        </button>
                    </Tooltip>
                </li>
            </ul>
        </template>
    </nav>
</template>
