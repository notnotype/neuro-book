<script setup lang="ts">
/**
 * 阅读设置面板内容（Aa）：桌面由 `Popover` 承载，手机由底部 `Drawer` 承载，宿主决定外壳。
 * 项目：阅读方式、字号（A−、A＋ 加四档刻度）、行距、段距、正文列宽（仅桌面）、字体、主题（带真实主题色预览块）、
 * 章扉版式、段评开关、恢复默认，另有桌面专属的快捷键小节。
 * 每项修改都发出完整的新偏好对象；持久化由宿主做（核心的 `createReaderPrefs`）。
 */
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {Button, Kbd, SegmentedControl, Separator, Switch, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {
    FOLIO_STYLE_VALUES,
    FONT_FAMILY_VALUES,
    FONT_SIZE_VALUES,
    LINE_HEIGHT_VALUES,
    MEASURE_VALUES,
    PARA_SPACING_VALUES,
    isDefaultReaderPrefs,
    stepFontSize,
} from "../prefs";
import type {FolioStyle, ReaderFontFamily, ReaderMeasure, ReaderParaSpacing, ReaderPrefs, ReaderThemeMode, ReadingMode} from "../prefs";
import {useReaderText} from "./text";
import type {ReaderTextKey} from "./text";

const props = withDefaults(
    defineProps<{
        /** 当前阅读偏好快照。 */
        readonly prefs: ReaderPrefs;
        /** 为 false 时不给“双页”档，选了双页的偏好显示成“单页”。 */
        readonly canSpread: boolean;
        /** 手机：隐藏仅桌面适用的“快捷键”与“正文列宽”。 */
        readonly isMobile?: boolean;
        /** 宿主强制隐藏“正文列宽”（例如窄屏的桌面窗口）。 */
        readonly hideMeasure?: boolean;
    }>(),
    {
        isMobile: false,
        hideMeasure: false,
    },
);

const emit = defineEmits<{
    /** 任一偏好项变化时发出完整的新对象。 */
    (event: "update:prefs", next: ReaderPrefs): void;
    /** 点“恢复默认”；宿主决定恢复哪些项。 */
    (event: "reset"): void;
}>();

const {t} = useReaderText();

/** 阅读方式的标签键。 */
const MODE_LABELS: Readonly<Record<ReadingMode, ReaderTextKey>> = {
    scroll: "settings.mode.scroll",
    "paged-single": "settings.mode.single",
    "paged-spread": "settings.mode.spread",
};

/** 段距与列宽的标签键；取值来自核心的 `*_VALUES`，文字只在目录里。 */
const PARA_SPACING_LABELS: Readonly<Record<ReaderParaSpacing, ReaderTextKey>> = {
    0.6: "settings.paraSpacing.compact",
    0.92: "settings.paraSpacing.standard",
    1.35: "settings.paraSpacing.loose",
};
const MEASURE_LABELS: Readonly<Record<ReaderMeasure, ReaderTextKey>> = {
    640: "settings.measure.narrow",
    700: "settings.measure.medium",
    760: "settings.measure.wide",
};
const FONT_FAMILY_LABELS: Readonly<Record<ReaderFontFamily, ReaderTextKey>> = {
    serif: "settings.fontFamily.serif",
    kai: "settings.fontFamily.kai",
    sans: "settings.fontFamily.sans",
};
const FOLIO_LABELS: Readonly<Record<FolioStyle, ReaderTextKey>> = {
    centered: "settings.folio.centered",
    left: "settings.folio.left",
};

/** 主题按钮的顺序：浅、深、跟随（与核心的 `THEME_MODE_VALUES` 同一组取值，只是画面上跟随放最后）。 */
const THEME_ORDER: readonly ReaderThemeMode[] = ["light", "dark", "follow"];

const modeOptions = computed<SegmentedControlOption[]>(() => {
    const modes: readonly ReadingMode[] = props.canSpread ? ["scroll", "paged-single", "paged-spread"] : ["scroll", "paged-single"];
    return modes.map((mode) => ({value: mode, label: t(MODE_LABELS[mode]), testId: `reader-setting-mode-${mode}`}));
});

const effectiveModeValue = computed<ReadingMode>(() => (!props.canSpread && props.prefs.mode === "paged-spread" ? "paged-single" : props.prefs.mode));

const fontSizeOptions = FONT_SIZE_VALUES.map((size): SegmentedControlOption => ({value: size, label: String(size), testId: `reader-setting-font-${size}`}));
const lineHeightOptions = LINE_HEIGHT_VALUES.map((value): SegmentedControlOption => ({value, label: value.toFixed(2), testId: `reader-setting-line-height-${value}`}));
const paraSpacingOptions = computed<SegmentedControlOption[]>(() => PARA_SPACING_VALUES.map((value) => ({value, label: t(PARA_SPACING_LABELS[value]), testId: `reader-setting-para-spacing-${value}`})));
const measureOptions = computed<SegmentedControlOption[]>(() => MEASURE_VALUES.map((value) => ({value, label: t(MEASURE_LABELS[value]), testId: `reader-setting-measure-${value}`})));
const fontFamilyOptions = computed<SegmentedControlOption[]>(() => FONT_FAMILY_VALUES.map((value) => ({value, label: t(FONT_FAMILY_LABELS[value]), testId: `reader-setting-font-family-${value}`})));
const folioOptions = computed<SegmentedControlOption[]>(() => FOLIO_STYLE_VALUES.map((value) => ({value, label: t(FOLIO_LABELS[value]), testId: `reader-setting-folio-${value}`})));

const shortcuts = computed(() => [
    {action: t("settings.shortcuts.pagingAction"), keys: t("settings.shortcuts.pagingKeys")},
    {action: t("settings.shortcuts.screenAction"), keys: t("settings.shortcuts.screenKeys")},
    {action: t("settings.shortcuts.chapterAction"), keys: t("settings.shortcuts.chapterKeys")},
    {action: t("settings.shortcuts.closeAction"), keys: t("settings.shortcuts.closeKeys")},
]);

/**
 * 主题预览色块取 nbook 主题包里浅、深两套的纸面色：预览要画的是“选了它会变成什么样”，不是当前站点的颜色。
 * 所以本部件依赖 nbook 主题包；宿主换了自己的主题包时，这里的预览色就不再对应宿主的浅深外观，要一起改。
 */
const swatchCssVars = computed<Record<string, string>>(() => {
    const lightVars = nbookTheme.colorways?.["nbook-light"];
    const darkVars = nbookTheme.colorways?.["nbook-dark"];
    return {
        "--nbr-swatch-light": lightVars?.["--page-surface"] ?? "var(--page-surface)",
        "--nbr-swatch-dark": darkVars?.["--page-surface"] ?? "var(--text-main)",
    };
});

const isMinFont = computed(() => props.prefs.fontSize <= FONT_SIZE_VALUES[0]);
const isMaxFont = computed(() => props.prefs.fontSize >= FONT_SIZE_VALUES[FONT_SIZE_VALUES.length - 1]!);
const isDefault = computed(() => isDefaultReaderPrefs(props.prefs));

/** 分段控件的值是宽类型；只有落在核心取值表里的才当成新偏好，其余忽略。 */
function pick<T extends string | number>(allowed: readonly T[], value: SegmentedControlValue): T | undefined {
    return allowed.find((candidate) => candidate === value);
}

function update(patch: Partial<ReaderPrefs>): void {
    emit("update:prefs", {...props.prefs, ...patch});
}

function updateMode(value: SegmentedControlValue): void {
    const mode = pick(["scroll", "paged-single", "paged-spread"] as const, value);
    if (mode !== undefined) update({mode});
}

function updateFontSize(value: SegmentedControlValue): void {
    const fontSize = pick(FONT_SIZE_VALUES, value);
    if (fontSize !== undefined) update({fontSize});
}

function adjustFontSize(delta: -1 | 1): void {
    const next = stepFontSize(props.prefs.fontSize, delta);
    if (next !== props.prefs.fontSize) update({fontSize: next});
}

function updateLineHeight(value: SegmentedControlValue): void {
    const lineHeight = pick(LINE_HEIGHT_VALUES, value);
    if (lineHeight !== undefined) update({lineHeight});
}

function updateParaSpacing(value: SegmentedControlValue): void {
    const paraSpacing = pick(PARA_SPACING_VALUES, value);
    if (paraSpacing !== undefined) update({paraSpacing});
}

function updateMeasure(value: SegmentedControlValue): void {
    const measure = pick(MEASURE_VALUES, value);
    if (measure !== undefined) update({measure});
}

function updateFontFamily(value: SegmentedControlValue): void {
    const fontFamily = pick(FONT_FAMILY_VALUES, value);
    if (fontFamily !== undefined) update({fontFamily});
}

function updateFolio(value: SegmentedControlValue): void {
    const folio = pick(FOLIO_STYLE_VALUES, value);
    if (folio !== undefined) update({folio});
}
</script>

<template>
    <div class="nbr-settings" :style="swatchCssVars" data-reader-settings-panel>
        <div class="nbr-settings__group">
            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.mode.label") }}</span>
                <SegmentedControl
                    :model-value="effectiveModeValue"
                    :options="modeOptions"
                    size="sm"
                    full-width
                    :aria-label="t('settings.mode.label')"
                    data-reader-setting="mode"
                    @update:model-value="updateMode"
                />
            </div>
        </div>

        <Separator />

        <div class="nbr-settings__group">
            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.fontSize.label") }}</span>
                <div class="nbr-settings__font-row">
                    <Tooltip :text="t('settings.fontSize.atMin')" :disabled="!isMinFont">
                        <span class="nbr-btn-wrap">
                            <Button
                                variant="subtle"
                                size="sm"
                                :disabled="isMinFont"
                                :aria-label="t('settings.fontSize.decrease')"
                                data-reader-setting="font-dec"
                                @click="adjustFontSize(-1)"
                            >
                                A−
                            </Button>
                        </span>
                    </Tooltip>
                    <SegmentedControl
                        :model-value="prefs.fontSize"
                        :options="fontSizeOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        :aria-label="t('settings.fontSize.aria')"
                        data-reader-setting="font-size"
                        @update:model-value="updateFontSize"
                    />
                    <Tooltip :text="t('settings.fontSize.atMax')" :disabled="!isMaxFont">
                        <span class="nbr-btn-wrap">
                            <Button
                                variant="subtle"
                                size="sm"
                                :disabled="isMaxFont"
                                :aria-label="t('settings.fontSize.increase')"
                                data-reader-setting="font-inc"
                                @click="adjustFontSize(1)"
                            >
                                A＋
                            </Button>
                        </span>
                    </Tooltip>
                </div>
            </div>

            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.lineHeight.label") }}</span>
                <div class="nbr-settings__numeric">
                    <SegmentedControl
                        :model-value="prefs.lineHeight"
                        :options="lineHeightOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        :aria-label="t('settings.lineHeight.aria')"
                        data-reader-setting="line-height"
                        @update:model-value="updateLineHeight"
                    />
                </div>
            </div>

            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.paraSpacing.label") }}</span>
                <SegmentedControl
                    :model-value="prefs.paraSpacing"
                    :options="paraSpacingOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    :aria-label="t('settings.paraSpacing.aria')"
                    data-reader-setting="para-spacing"
                    @update:model-value="updateParaSpacing"
                />
            </div>

            <div v-if="!hideMeasure && !isMobile" class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.measure.label") }}</span>
                <div class="nbr-settings__numeric">
                    <SegmentedControl
                        :model-value="prefs.measure"
                        :options="measureOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        :aria-label="t('settings.measure.label')"
                        data-reader-setting="measure"
                        @update:model-value="updateMeasure"
                    />
                </div>
            </div>

            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.fontFamily.label") }}</span>
                <SegmentedControl
                    :model-value="prefs.fontFamily"
                    :options="fontFamilyOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    :aria-label="t('settings.fontFamily.aria')"
                    data-reader-setting="font-family"
                    @update:model-value="updateFontFamily"
                />
            </div>
        </div>

        <Separator />

        <div class="nbr-settings__group">
            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.theme.label") }}</span>
                <!-- nb-ui SegmentedControl 的选项没有前置色块的口子，所以用等宽的 Button 组画带真实主题色的预览。 -->
                <div class="nbr-theme-grid" role="radiogroup" :aria-label="t('settings.theme.aria')" data-reader-setting="theme">
                    <Button
                        v-for="mode in THEME_ORDER"
                        :key="mode"
                        :variant="prefs.theme === mode ? 'secondary' : 'subtle'"
                        size="sm"
                        block
                        role="radio"
                        :aria-checked="prefs.theme === mode"
                        :data-reader-theme-option="mode"
                        @click="update({theme: mode})"
                    >
                        <span class="nbr-theme-choice">
                            <span class="nbr-theme-swatch" :class="`nbr-theme-swatch--${mode}`" aria-hidden="true" />
                            <span>{{ t(`theme.${mode}`) }}</span>
                            <span class="i-lucide-check nbr-theme-check" :class="{'is-visible': prefs.theme === mode}" aria-hidden="true" />
                        </span>
                    </Button>
                </div>
            </div>

            <div class="nbr-settings__row">
                <span class="nbr-settings__label">{{ t("settings.folio.label") }}</span>
                <SegmentedControl
                    :model-value="prefs.folio"
                    :options="folioOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    :aria-label="t('settings.folio.label')"
                    data-reader-setting="folio"
                    @update:model-value="updateFolio"
                />
            </div>

            <Switch
                class="nbr-settings__switch"
                :model-value="prefs.showParagraphComments"
                :label="t('settings.paragraphComments')"
                label-position="start"
                size="md"
                data-reader-setting="show-paragraph-comments"
                @update:model-value="update({showParagraphComments: $event})"
            />
        </div>

        <template v-if="!isMobile">
            <Separator />
            <section class="nbr-shortcuts" :aria-label="t('settings.shortcuts.title')" data-reader-shortcuts>
                <p class="nbr-shortcuts__title">{{ t("settings.shortcuts.title") }}</p>
                <div class="nbr-shortcuts__list">
                    <div v-for="item in shortcuts" :key="item.action" class="nbr-shortcuts__row">
                        <span class="nbr-shortcuts__action">{{ item.action }}</span>
                        <Kbd family="ui" size="sm">{{ item.keys }}</Kbd>
                    </div>
                </div>
            </section>
        </template>

        <div class="nbr-settings__foot">
            <Tooltip :text="t('settings.resetDisabled')" :disabled="!isDefault">
                <span class="nbr-btn-wrap">
                    <Button
                        variant="ghost"
                        size="sm"
                        :disabled="isDefault"
                        data-reader-setting="reset"
                        @click="emit('reset')"
                    >
                        {{ t("settings.reset") }}
                    </Button>
                </span>
            </Tooltip>
        </div>
    </div>
</template>

<style scoped>
.nbr-settings {
    user-select: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
}

.nbr-settings__group {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nbr-settings__row {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-5);
}

.nbr-settings__switch {
    width: 100%;
    justify-content: space-between;
}

.nbr-settings__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-secondary);
}

.nbr-settings__numeric {
    font-variant-numeric: tabular-nums;
}

.nbr-settings__font-row {
    font-variant-numeric: tabular-nums;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
}

.nbr-theme-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
}

.nbr-theme-choice {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
}

.nbr-theme-swatch {
    width: 12px;
    height: 12px;
    flex: none;
    border-radius: var(--radius-pill);
    border: var(--border-w) solid var(--border-strong);
    box-sizing: border-box;
}

.nbr-theme-swatch--light {
    background-color: var(--nbr-swatch-light);
}

.nbr-theme-swatch--dark {
    background-color: var(--nbr-swatch-dark);
}

.nbr-theme-swatch--follow {
    background-image: linear-gradient(135deg, var(--nbr-swatch-light) 50%, var(--nbr-swatch-dark) 50%);
}

.nbr-theme-check {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--accent-text);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-theme-check.is-visible {
    opacity: 1;
}

.nbr-shortcuts {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nbr-shortcuts__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-muted);
}

.nbr-shortcuts__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nbr-shortcuts__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nbr-shortcuts__action {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-secondary);
}

.nbr-settings__foot {
    display: flex;
    justify-content: flex-end;
}

.nbr-btn-wrap {
    display: inline-flex;
}
</style>
