<script setup lang="ts">
/**
 * 可复用阅读设置面板内容（Aa）：桌面由 `Popover` 承载，手机由底部 `Drawer` 承载。
 * 严格包含第 2 轮二级设置项：阅读方式、字号（A−/A＋ 加四档刻度）、行距、段距、
 * 正文列宽（仅桌面）、字体（宋体/黑体）、主题（浅/深/跟随配真实主题色预览块）、
 * 章扉版式、段评显示开关、恢复默认，以及桌面专属快捷键小节（无等宽字体）。
 */
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {Badge, Button, SegmentedControl, Separator, Switch, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {
    FOLIO_OPTIONS,
    FONT_FAMILY_OPTIONS,
    FONT_SIZE_VALUES,
    isDefaultReaderPrefs,
    LINE_HEIGHT_OPTIONS,
    MEASURE_OPTIONS,
    PARA_SPACING_OPTIONS,
    stepFontSize,
    type FolioStyle,
    type ReaderFontFamily,
    type ReaderFontSize,
    type ReaderLineHeight,
    type ReaderMeasure,
    type ReaderParaSpacing,
    type ReaderPrefs,
    type ReaderThemeMode,
    type ReadingMode,
} from "./reader-core";

const props = withDefaults(
    defineProps<{
        readonly prefs: ReaderPrefs;
        readonly canSpread: boolean;
        readonly isMobile?: boolean;
        readonly hideMeasure?: boolean;
    }>(),
    {
        isMobile: false,
        hideMeasure: false,
    },
);

const emit = defineEmits<{
    (event: "update:prefs", next: ReaderPrefs): void;
    (event: "reset"): void;
}>();

const modeOptions = computed<SegmentedControlOption[]>(() =>
    props.canSpread
        ? [
              {value: "scroll", label: "滚动", testId: "r2-setting-mode-scroll"},
              {value: "paged-single", label: "单页", testId: "r2-setting-mode-paged-single"},
              {value: "paged-spread", label: "双页", testId: "r2-setting-mode-paged-spread"},
          ]
        : [
              {value: "scroll", label: "滚动", testId: "r2-setting-mode-scroll"},
              {value: "paged-single", label: "单页", testId: "r2-setting-mode-paged-single"},
          ],
);

const effectiveModeValue = computed<ReadingMode>(() =>
    !props.canSpread && props.prefs.mode === "paged-spread" ? "paged-single" : props.prefs.mode,
);

const fontSizeOptions: SegmentedControlOption[] = FONT_SIZE_VALUES.map((size) => ({
    value: size,
    label: String(size),
    testId: `r2-setting-font-${size}`,
}));

const lineHeightOptions: SegmentedControlOption[] = LINE_HEIGHT_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `r2-setting-lh-${item.value}`,
}));

const paraSpacingOptions: SegmentedControlOption[] = PARA_SPACING_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `r2-setting-ps-${item.value}`,
}));

const measureOptions: SegmentedControlOption[] = MEASURE_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `r2-setting-measure-${item.value}`,
}));

const fontFamilyOptions: SegmentedControlOption[] = FONT_FAMILY_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `r2-setting-ff-${item.value}`,
}));

const folioOptions: SegmentedControlOption[] = FOLIO_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `r2-setting-folio-${item.value}`,
}));

const themeChoices: ReadonlyArray<{readonly value: ReaderThemeMode; readonly label: string}> = [
    {value: "light", label: "浅色"},
    {value: "dark", label: "深色"},
    {value: "follow", label: "跟随"},
];

const desktopShortcuts: ReadonlyArray<{readonly action: string; readonly keys: string}> = [
    {action: "前后翻页 / 滚动", keys: "← / → / 空格"},
    {action: "整屏翻动", keys: "PgUp / PgDn"},
    {action: "切换上下章", keys: "Alt + ← / →"},
    {action: "关闭浮层与抽屉", keys: "Esc"},
];

/** 从 nbook 主题包读取浅/深纸面变量供预览色块消费，不在组件内写任何字面颜色。 */
const swatchCssVars = computed<Record<string, string>>(() => {
    const lightVars = nbookTheme.colorways?.["nbook-light"];
    const darkVars = nbookTheme.colorways?.["nbook-dark"];
    return {
        "--nr2-swatch-light": lightVars?.["--page-surface"] ?? "var(--page-surface)",
        "--nr2-swatch-dark": darkVars?.["--page-surface"] ?? "var(--text-main)",
    };
});

const isMinFont = computed(() => props.prefs.fontSize <= FONT_SIZE_VALUES[0]!);
const isMaxFont = computed(() => props.prefs.fontSize >= FONT_SIZE_VALUES[FONT_SIZE_VALUES.length - 1]!);
const isDefault = computed(() => isDefaultReaderPrefs(props.prefs));

function updateMode(val: SegmentedControlValue): void {
    if (val === "scroll" || val === "paged-single" || val === "paged-spread") {
        emit("update:prefs", {...props.prefs, mode: val});
    }
}

function updateFontSize(val: SegmentedControlValue): void {
    if (val === 16 || val === 17 || val === 19 || val === 21) {
        emit("update:prefs", {...props.prefs, fontSize: val satisfies ReaderFontSize});
    }
}

function adjustFontSize(delta: -1 | 1): void {
    const next = stepFontSize(props.prefs.fontSize, delta);
    if (next !== props.prefs.fontSize) {
        emit("update:prefs", {...props.prefs, fontSize: next});
    }
}

function updateLineHeight(val: SegmentedControlValue): void {
    if (val === 1.65 || val === 1.85 || val === 2.05 || val === 2.2) {
        emit("update:prefs", {...props.prefs, lineHeight: val satisfies ReaderLineHeight});
    }
}

function updateParaSpacing(val: SegmentedControlValue): void {
    if (val === 0.6 || val === 0.92 || val === 1.35) {
        emit("update:prefs", {...props.prefs, paraSpacing: val satisfies ReaderParaSpacing});
    }
}

function updateMeasure(val: SegmentedControlValue): void {
    if (val === 640 || val === 700 || val === 760) {
        emit("update:prefs", {...props.prefs, measure: val satisfies ReaderMeasure});
    }
}

function updateFontFamily(val: SegmentedControlValue): void {
    if (val === "serif" || val === "sans") {
        emit("update:prefs", {...props.prefs, fontFamily: val satisfies ReaderFontFamily});
    }
}

function updateTheme(val: ReaderThemeMode): void {
    emit("update:prefs", {...props.prefs, theme: val});
}

function updateFolio(val: SegmentedControlValue): void {
    if (val === "centered" || val === "left") {
        emit("update:prefs", {...props.prefs, folio: val satisfies FolioStyle});
    }
}

function updateShowParagraphComments(next: boolean): void {
    emit("update:prefs", {...props.prefs, showParagraphComments: next});
}
</script>

<template>
    <div class="nr2-settings select-none" :style="swatchCssVars" data-reader-settings-panel>
        <div class="nr2-settings__group">
            <div class="nr2-settings__row">
                <span class="nr2-settings__label">阅读方式</span>
                <SegmentedControl
                    :model-value="effectiveModeValue"
                    :options="modeOptions"
                    size="sm"
                    full-width
                    aria-label="阅读方式"
                    data-reader-setting="mode"
                    @update:model-value="updateMode"
                />
            </div>
        </div>

        <Separator />

        <div class="nr2-settings__group">
            <div class="nr2-settings__row">
                <span class="nr2-settings__label">字号</span>
                <div class="nr2-settings__font-row tabular-nums">
                    <Tooltip text="已是最小字号" :disabled="!isMinFont">
                        <span class="nr2-btn-wrap">
                            <Button
                                variant="subtle"
                                size="sm"
                                :disabled="isMinFont"
                                aria-label="减小字号"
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
                        aria-label="正文字号"
                        data-reader-setting="font-size"
                        @update:model-value="updateFontSize"
                    />
                    <Tooltip text="已是最大字号" :disabled="!isMaxFont">
                        <span class="nr2-btn-wrap">
                            <Button
                                variant="subtle"
                                size="sm"
                                :disabled="isMaxFont"
                                aria-label="增大字号"
                                data-reader-setting="font-inc"
                                @click="adjustFontSize(1)"
                            >
                                A＋
                            </Button>
                        </span>
                    </Tooltip>
                </div>
            </div>

            <div class="nr2-settings__row">
                <span class="nr2-settings__label">行距</span>
                <div class="tabular-nums">
                    <SegmentedControl
                        :model-value="prefs.lineHeight"
                        :options="lineHeightOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        aria-label="正文行距"
                        data-reader-setting="line-height"
                        @update:model-value="updateLineHeight"
                    />
                </div>
            </div>

            <div class="nr2-settings__row">
                <span class="nr2-settings__label">段距</span>
                <SegmentedControl
                    :model-value="prefs.paraSpacing"
                    :options="paraSpacingOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="段落间距"
                    data-reader-setting="para-spacing"
                    @update:model-value="updateParaSpacing"
                />
            </div>

            <div v-if="!hideMeasure && !isMobile" class="nr2-settings__row">
                <span class="nr2-settings__label">正文列宽</span>
                <div class="tabular-nums">
                    <SegmentedControl
                        :model-value="prefs.measure"
                        :options="measureOptions"
                        variant="raised"
                        size="sm"
                        full-width
                        aria-label="正文列宽"
                        data-reader-setting="measure"
                        @update:model-value="updateMeasure"
                    />
                </div>
            </div>

            <div class="nr2-settings__row">
                <span class="nr2-settings__label">字体</span>
                <SegmentedControl
                    :model-value="prefs.fontFamily"
                    :options="fontFamilyOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="正文字体"
                    data-reader-setting="font-family"
                    @update:model-value="updateFontFamily"
                />
            </div>
        </div>

        <Separator />

        <div class="nr2-settings__group">
            <div class="nr2-settings__row">
                <span class="nr2-settings__label">主题</span>
                <!-- nb-ui SegmentedControl 暂不支持选项前置色块插槽，此处以等宽 Button 组承载真实主题色预览。 -->
                <div class="nr2-theme-grid" role="radiogroup" aria-label="阅读主题" data-reader-setting="theme">
                    <Button
                        v-for="item in themeChoices"
                        :key="item.value"
                        :variant="prefs.theme === item.value ? 'secondary' : 'subtle'"
                        size="sm"
                        block
                        role="radio"
                        :aria-checked="prefs.theme === item.value"
                        :data-reader-theme-option="item.value"
                        @click="updateTheme(item.value)"
                    >
                        <span class="nr2-theme-choice">
                            <span class="nr2-theme-swatch" :class="`nr2-theme-swatch--${item.value}`" aria-hidden="true" />
                            <span>{{ item.label }}</span>
                            <span
                                class="i-lucide-check nr2-theme-check"
                                :class="{'is-visible': prefs.theme === item.value}"
                                aria-hidden="true"
                            />
                        </span>
                    </Button>
                </div>
            </div>

            <div class="nr2-settings__row">
                <span class="nr2-settings__label">章扉版式</span>
                <SegmentedControl
                    :model-value="prefs.folio"
                    :options="folioOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="章扉版式"
                    data-reader-setting="folio"
                    @update:model-value="updateFolio"
                />
            </div>

            <label class="nr2-settings__switch-row">
                <span class="nr2-settings__label">显示段评</span>
                <Switch
                    :model-value="prefs.showParagraphComments"
                    size="md"
                    data-reader-setting="show-paragraph-comments"
                    @update:model-value="updateShowParagraphComments"
                />
            </label>
        </div>

        <template v-if="!isMobile">
            <Separator />
            <section class="nr2-shortcuts" aria-label="快捷键" data-reader-shortcuts>
                <p class="nr2-shortcuts__title">快捷键</p>
                <div class="nr2-shortcuts__list">
                    <div v-for="item in desktopShortcuts" :key="item.action" class="nr2-shortcuts__row">
                        <span class="nr2-shortcuts__action">{{ item.action }}</span>
                        <Badge variant="outline" size="sm" tone="neutral">{{ item.keys }}</Badge>
                    </div>
                </div>
            </section>
        </template>

        <div class="nr2-settings__foot">
            <Tooltip text="当前已是默认阅读设置" :disabled="!isDefault">
                <span class="nr2-btn-wrap">
                    <Button
                        variant="ghost"
                        size="sm"
                        :disabled="isDefault"
                        data-reader-setting="reset"
                        @click="emit('reset')"
                    >
                        恢复默认
                    </Button>
                </span>
            </Tooltip>
        </div>
    </div>
</template>

<style scoped>
.nr2-settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
}

.nr2-settings__group {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nr2-settings__row {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-5);
}

.nr2-settings__switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    cursor: pointer;
}

.nr2-settings__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-secondary);
}

.nr2-settings__font-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
}

.nr2-theme-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
}

.nr2-theme-choice {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
}

.nr2-theme-swatch {
    width: 12px;
    height: 12px;
    flex: none;
    border-radius: var(--radius-pill);
    border: var(--border-w) solid var(--border-strong);
    box-sizing: border-box;
}

.nr2-theme-swatch--light {
    background-color: var(--nr2-swatch-light);
}

.nr2-theme-swatch--dark {
    background-color: var(--nr2-swatch-dark);
}

.nr2-theme-swatch--follow {
    background-image: linear-gradient(135deg, var(--nr2-swatch-light) 50%, var(--nr2-swatch-dark) 50%);
}

.nr2-theme-check {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--accent-text);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-theme-check.is-visible {
    opacity: 1;
}

.nr2-shortcuts {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nr2-shortcuts__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-muted);
}

.nr2-shortcuts__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nr2-shortcuts__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nr2-shortcuts__action {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-secondary);
}

.nr2-settings__foot {
    display: flex;
    justify-content: flex-end;
}

.nr2-btn-wrap {
    display: inline-flex;
}
</style>
