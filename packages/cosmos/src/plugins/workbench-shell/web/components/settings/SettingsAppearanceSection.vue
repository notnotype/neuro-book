<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {Button, Input} from "@notnotype/nb-ui/components";

import {COSMOS_DARK_THEMES, COSMOS_LIGHT_THEMES, COSMOS_THEMES} from "cosmos/shared/palette";
import type {CosmosDarkTheme, CosmosLightTheme} from "cosmos/shared/palette";
import {
    COSMOS_APPEARANCE_MODES,
    COSMOS_FEED_DENSITIES,
    COSMOS_FONT_PRESETS,
    COSMOS_MOTION_PREFERENCES,
    COSMOS_READING_LINE_HEIGHTS,
    COSMOS_READING_WIDTHS,
    COSMOS_UI_FONT_SIZES,
    READING_FONT_SIZE_MAX,
    READING_FONT_SIZE_MIN,
    READING_LINE_HEIGHT_VALUES,
    READING_WIDTH_VALUES,
    resolveFontStacks,
} from "cosmos/shared/preferences";
import type {
    CosmosAppearanceMode,
    CosmosFeedDensity,
    CosmosFontPreset,
    CosmosMotionPreference,
    CosmosReadingLineHeight,
    CosmosReadingWidth,
    CosmosUiFontSize,
} from "cosmos/shared/preferences";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
}>();

const text = useCosmosText();
const prefs = computed(() => props.workbench.preferences.value);
const customFontDraft = ref(prefs.value.customFont);

watch(
    () => prefs.value.customFont,
    (value) => {
        if (value !== customFontDraft.value) customFontDraft.value = value;
    },
);

const previewStacks = computed(() => resolveFontStacks(prefs.value.fontPreset, customFontDraft.value));

function setAppearanceMode(mode: CosmosAppearanceMode): void {
    void props.workbench.updatePreferences({appearanceMode: mode});
}

function selectLightTheme(theme: CosmosLightTheme): void {
    const patch = prefs.value.appearanceMode === "dark"
        ? {lightTheme: theme, appearanceMode: "light" as const}
        : {lightTheme: theme};
    void props.workbench.updatePreferences(patch);
}

function selectDarkTheme(theme: CosmosDarkTheme): void {
    const patch = prefs.value.appearanceMode === "light"
        ? {darkTheme: theme, appearanceMode: "dark" as const}
        : {darkTheme: theme};
    void props.workbench.updatePreferences(patch);
}

function setUiFontSize(size: CosmosUiFontSize): void {
    void props.workbench.updatePreferences({uiFontSize: size});
}

function setFontPreset(preset: CosmosFontPreset): void {
    void props.workbench.updatePreferences({fontPreset: preset});
}

function commitCustomFont(): void {
    void props.workbench.updatePreferences({customFont: customFontDraft.value.trim()});
}

function clearCustomFont(): void {
    customFontDraft.value = "";
    void props.workbench.updatePreferences({customFont: ""});
}

function stepReadingSize(delta: number): void {
    const next = Math.min(READING_FONT_SIZE_MAX, Math.max(READING_FONT_SIZE_MIN, prefs.value.readingFontSize + delta));
    void props.workbench.updatePreferences({readingFontSize: next});
}

function onReadingSlider(event: Event): void {
    const target = event.target as HTMLInputElement;
    const val = Number(target.value);
    if (Number.isFinite(val)) {
        void props.workbench.updatePreferences({readingFontSize: val});
    }
}

function setReadingLineHeight(value: CosmosReadingLineHeight): void {
    void props.workbench.updatePreferences({readingLineHeight: value});
}

function setReadingWidth(value: CosmosReadingWidth): void {
    void props.workbench.updatePreferences({readingWidth: value});
}

function setFeedDensity(value: CosmosFeedDensity): void {
    void props.workbench.updatePreferences({feedDensity: value});
}

function setMotionPreference(value: CosmosMotionPreference): void {
    void props.workbench.updatePreferences({motionPreference: value});
}
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="appearance">
        <!-- 1. 明暗策略、五套昼夜纸墨配色与动效偏好 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.themesTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.appearance.themesSubtitle") }}
                    </p>
                </div>

                <div class="cosmos-seg-tray" role="group" :aria-label="text.t('settings.appearance.modeLabel')">
                    <button
                        v-for="mode in COSMOS_APPEARANCE_MODES"
                        :key="mode"
                        type="button"
                        class="cosmos-seg-option inline-flex items-center gap-1.5"
                        :data-active="prefs.appearanceMode === mode"
                        :data-cosmos-appearance-mode="mode"
                        @click="setAppearanceMode(mode)"
                    >
                        <span
                            class="size-3.5"
                            :class="mode === 'system' ? 'i-lucide-monitor' : mode === 'light' ? 'i-lucide-sun' : 'i-lucide-moon'"
                            aria-hidden="true"
                        />
                        <span>{{ text.t(`settings.appearance.mode.${mode}`) }}</span>
                    </button>
                </div>
            </div>

            <!-- 昼间 3 套主题 -->
            <div class="flex flex-col gap-2">
                <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                    {{ text.t("settings.appearance.lightGroup") }}
                </span>
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <button
                        v-for="id in COSMOS_LIGHT_THEMES"
                        :key="id"
                        type="button"
                        class="flex flex-col gap-2.5 rounded-[15px] border p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: prefs.lightTheme === id ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                            borderColor: props.workbench.themeId.value === id ? 'var(--accent-main)' : prefs.lightTheme === id ? 'var(--border-strong)' : 'var(--cosmos-line)',
                            boxShadow: props.workbench.themeId.value === id ? 'var(--shadow-panel)' : 'none',
                        }"
                        :aria-pressed="props.workbench.themeId.value === id"
                        :data-cosmos-theme-card="id"
                        @click="selectLightTheme(id)"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex items-center gap-1.5" aria-hidden="true">
                                <span
                                    v-for="(swatch, idx) in COSMOS_THEMES[id].swatches"
                                    :key="idx"
                                    class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]"
                                    :style="{background: swatch}"
                                />
                            </div>
                            <span v-if="props.workbench.themeId.value === id" class="cosmos-pill cosmos-pill-pine !py-0.5 text-[11px]">
                                {{ text.t("settings.appearance.activeBadge") }}
                            </span>
                        </div>
                        <div>
                            <p class="text-[length:var(--cosmos-body-sm)] font-semibold" style="color: var(--text-main);">
                                {{ text.t(`settings.appearance.theme.${id}.title`) }}
                            </p>
                            <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                {{ text.t(`settings.appearance.theme.${id}.desc`) }}
                            </p>
                        </div>
                    </button>
                </div>
            </div>

            <!-- 夜间 2 套主题 -->
            <div class="flex flex-col gap-2">
                <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                    {{ text.t("settings.appearance.darkGroup") }}
                </span>
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                        v-for="id in COSMOS_DARK_THEMES"
                        :key="id"
                        type="button"
                        class="flex flex-col gap-2.5 rounded-[15px] border p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: prefs.darkTheme === id ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                            borderColor: props.workbench.themeId.value === id ? 'var(--accent-main)' : prefs.darkTheme === id ? 'var(--border-strong)' : 'var(--cosmos-line)',
                            boxShadow: props.workbench.themeId.value === id ? 'var(--shadow-panel)' : 'none',
                        }"
                        :aria-pressed="props.workbench.themeId.value === id"
                        :data-cosmos-theme-card="id"
                        @click="selectDarkTheme(id)"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex items-center gap-1.5" aria-hidden="true">
                                <span
                                    v-for="(swatch, idx) in COSMOS_THEMES[id].swatches"
                                    :key="idx"
                                    class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]"
                                    :style="{background: swatch}"
                                />
                            </div>
                            <span v-if="props.workbench.themeId.value === id" class="cosmos-pill cosmos-pill-pine !py-0.5 text-[11px]">
                                {{ text.t("settings.appearance.activeBadge") }}
                            </span>
                        </div>
                        <div>
                            <p class="text-[length:var(--cosmos-body-sm)] font-semibold" style="color: var(--text-main);">
                                {{ text.t(`settings.appearance.theme.${id}.title`) }}
                            </p>
                            <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                {{ text.t(`settings.appearance.theme.${id}.desc`) }}
                            </p>
                        </div>
                    </button>
                </div>
            </div>

            <!-- 动效偏好 -->
            <div class="cosmos-settings-well flex flex-wrap items-center justify-between gap-3">
                <div class="min-w-0">
                    <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.motionTitle") }}
                    </p>
                    <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                        {{ text.t("settings.appearance.motionDesc") }}
                    </p>
                </div>
                <div class="cosmos-seg-tray" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.appearance.motionTitle')">
                    <button
                        v-for="motion in COSMOS_MOTION_PREFERENCES"
                        :key="motion"
                        type="button"
                        class="cosmos-seg-option"
                        :data-active="prefs.motionPreference === motion"
                        :data-cosmos-motion-option="motion"
                        @click="setMotionPreference(motion)"
                    >
                        {{ text.t(`settings.appearance.motion.${motion}`) }}
                    </button>
                </div>
            </div>
        </article>

        <!-- 2. 全局字号档位、字体族预设与本机自定义字体 + 即时预览条 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.typographyTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.appearance.typographySubtitle") }}
                    </p>
                </div>

                <Button size="xs" variant="subtle" data-cosmos-prefs-reset @click="void props.workbench.resetPreferences()">
                    {{ text.t("settings.appearance.resetBtn") }}
                </Button>
            </div>

            <!-- 全局界面字号档位 -->
            <div class="cosmos-settings-well flex flex-wrap items-center justify-between gap-3">
                <div class="min-w-0">
                    <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.uiSizeTitle") }}
                    </p>
                    <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                        {{ text.t("settings.appearance.uiSizeDesc") }}
                    </p>
                </div>
                <div class="cosmos-seg-tray" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.appearance.uiSizeTitle')">
                    <button
                        v-for="size in COSMOS_UI_FONT_SIZES"
                        :key="size"
                        type="button"
                        class="cosmos-seg-option"
                        :data-active="prefs.uiFontSize === size"
                        :data-cosmos-ui-size="size"
                        @click="setUiFontSize(size)"
                    >
                        {{ text.t(`settings.appearance.uiSize.${size}`) }}
                    </button>
                </div>
            </div>

            <!-- 4 组中英混排字体预设 -->
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <button
                    v-for="preset in COSMOS_FONT_PRESETS"
                    :key="preset"
                    type="button"
                    class="flex flex-col gap-1.5 rounded-[14px] border p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]"
                    :style="{
                        background: prefs.fontPreset === preset ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                        borderColor: prefs.fontPreset === preset ? 'var(--accent-main)' : 'var(--cosmos-line)',
                        boxShadow: prefs.fontPreset === preset ? 'var(--shadow-panel)' : 'none',
                    }"
                    :aria-pressed="prefs.fontPreset === preset"
                    :data-cosmos-font-preset="preset"
                    @click="setFontPreset(preset)"
                >
                    <span
                        class="text-[19px] font-bold leading-snug"
                        :style="{fontFamily: resolveFontStacks(preset, '').display, color: 'var(--text-main)'}"
                    >
                        纸墨 Cosmos
                    </span>
                    <span class="text-[length:var(--cosmos-body-sm)] font-semibold" style="color: var(--text-main);">
                        {{ text.t(`settings.appearance.fontPreset.${preset}.title`) }}
                    </span>
                    <span class="text-[length:var(--text-xs)] leading-snug" style="color: var(--text-muted);">
                        {{ text.t(`settings.appearance.fontPreset.${preset}.desc`) }}
                    </span>
                </button>
            </div>

            <!-- 自定义本机字体覆盖 -->
            <form class="flex flex-wrap items-end gap-2.5" @submit.prevent="commitCustomFont">
                <label class="flex min-w-[240px] flex-1 flex-col gap-1.5">
                    <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                        {{ text.t("settings.appearance.customFontLabel") }}
                    </span>
                    <Input
                        v-model="customFontDraft"
                        autocomplete="off"
                        :placeholder="text.t('settings.appearance.customFontPlaceholder')"
                        data-cosmos-custom-font-input
                        @blur="commitCustomFont"
                    />
                </label>
                <Button size="sm" variant="primary" type="submit" data-cosmos-custom-font-apply>
                    {{ text.t("settings.appearance.customFontApply") }}
                </Button>
                <Button v-if="customFontDraft !== '' || prefs.customFont !== ''" size="sm" variant="subtle" type="button" @click="clearCustomFont">
                    {{ text.t("settings.appearance.customFontClear") }}
                </Button>
            </form>

            <!-- 即时排版预览条 -->
            <div
                class="cosmos-settings-well flex flex-col gap-2 !p-5"
                :style="{fontFamily: previewStacks.ui}"
                data-cosmos-typography-preview
            >
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="cosmos-pill cosmos-pill-pine">{{ text.t("settings.appearance.previewTag") }}</span>
                    <span class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)] tabular-nums" style="color: var(--text-muted);">
                        UI {{ prefs.uiFontSize }} · {{ prefs.readingFontSize }}px / {{ READING_LINE_HEIGHT_VALUES[prefs.readingLineHeight] }} · {{ READING_WIDTH_VALUES[prefs.readingWidth] }}
                    </span>
                </div>
                <p
                    class="text-[20px] font-bold leading-snug"
                    :style="{fontFamily: previewStacks.display, color: 'var(--text-main)'}"
                >
                    {{ text.t("settings.appearance.previewHeading") }}
                </p>
                <p
                    class="leading-relaxed"
                    :style="{
                        fontSize: `${prefs.readingFontSize}px`,
                        lineHeight: READING_LINE_HEIGHT_VALUES[prefs.readingLineHeight],
                        color: 'var(--text-secondary)',
                    }"
                >
                    {{ text.t("settings.appearance.previewBody") }}
                </p>
            </div>
        </article>

        <!-- 3. 精读与画廊排版参数 -->
        <article class="cosmos-settings-card">
            <div>
                <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                    {{ text.t("settings.appearance.readingTitle") }}
                </h2>
                <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                    {{ text.t("settings.appearance.readingSubtitle") }}
                </p>
            </div>

            <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <!-- 精读正文字号 15px–22px -->
                <div class="cosmos-settings-well flex flex-col gap-2.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                            {{ text.t("settings.appearance.readingSizeLabel") }}
                        </span>
                        <span class="cosmos-pill cosmos-pill-pine tabular-nums" data-cosmos-reading-size-value>
                            {{ prefs.readingFontSize }} px
                        </span>
                    </div>
                    <div class="flex items-center gap-2.5">
                        <Button
                            size="xs"
                            variant="subtle"
                            :disabled="prefs.readingFontSize <= READING_FONT_SIZE_MIN"
                            data-cosmos-reading-size-dec
                            @click="stepReadingSize(-1)"
                        >A-</Button>
                        <input
                            type="range"
                            class="min-w-0 flex-1 accent-[var(--accent-main)]"
                            :min="READING_FONT_SIZE_MIN"
                            :max="READING_FONT_SIZE_MAX"
                            step="1"
                            :value="prefs.readingFontSize"
                            :aria-label="text.t('settings.appearance.readingSizeLabel')"
                            data-cosmos-reading-size-slider
                            @input="onReadingSlider"
                        >
                        <Button
                            size="xs"
                            variant="subtle"
                            :disabled="prefs.readingFontSize >= READING_FONT_SIZE_MAX"
                            data-cosmos-reading-size-inc
                            @click="stepReadingSize(1)"
                        >A+</Button>
                    </div>
                </div>

                <!-- 精读行高 -->
                <div class="cosmos-settings-well flex flex-col justify-between gap-2.5">
                    <span class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.lineHeightLabel") }}
                    </span>
                    <div class="cosmos-seg-tray self-start" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.appearance.lineHeightLabel')">
                        <button
                            v-for="lh in COSMOS_READING_LINE_HEIGHTS"
                            :key="lh"
                            type="button"
                            class="cosmos-seg-option"
                            :data-active="prefs.readingLineHeight === lh"
                            :data-cosmos-line-height="lh"
                            @click="setReadingLineHeight(lh)"
                        >
                            {{ text.t(`settings.appearance.lineHeight.${lh}`) }}
                        </button>
                    </div>
                </div>

                <!-- 精读正文版宽 -->
                <div class="cosmos-settings-well flex flex-col justify-between gap-2.5">
                    <span class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.widthLabel") }}
                    </span>
                    <div class="cosmos-seg-tray self-start" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.appearance.widthLabel')">
                        <button
                            v-for="width in COSMOS_READING_WIDTHS"
                            :key="width"
                            type="button"
                            class="cosmos-seg-option"
                            :data-active="prefs.readingWidth === width"
                            :data-cosmos-reading-width="width"
                            @click="setReadingWidth(width)"
                        >
                            {{ text.t(`settings.appearance.width.${width}`) }}
                        </button>
                    </div>
                </div>

                <!-- 信息流卡片密度 -->
                <div class="cosmos-settings-well flex flex-col justify-between gap-2.5">
                    <span class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.appearance.densityLabel") }}
                    </span>
                    <div class="cosmos-seg-tray self-start" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.appearance.densityLabel')">
                        <button
                            v-for="density in COSMOS_FEED_DENSITIES"
                            :key="density"
                            type="button"
                            class="cosmos-seg-option"
                            :data-active="prefs.feedDensity === density"
                            :data-cosmos-feed-density="density"
                            @click="setFeedDensity(density)"
                        >
                            {{ text.t(`settings.appearance.density.${density}`) }}
                        </button>
                    </div>
                </div>
            </div>
        </article>
    </section>
</template>
