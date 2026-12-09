<script setup lang="ts">
/**
 * 阅读设置内容面板（桌面由 Popover 承接，移动端由底部 Drawer 承接）。
 * 全部选项均由 nb-ui SegmentedControl 渲染；窄于对开阈值（1160px）时不显示“双页”选项。
 */
import {Button, SegmentedControl, Separator, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {
    DEFAULT_READER_PREFS,
    FONT_SIZE_VALUES,
    LINE_HEIGHT_OPTIONS,
    MEASURE_OPTIONS,
    type FolioStyle,
    type ReaderFontSize,
    type ReaderLineHeight,
    type ReaderMeasure,
    type ReaderPrefs,
    type ReaderThemeMode,
    type ReadingMode,
} from "./model";

const props = defineProps<{
    readonly prefs: ReaderPrefs;
    readonly canSpread: boolean;
    readonly hideMeasure?: boolean;
}>();

const emit = defineEmits<{
    (event: "update:prefs", next: ReaderPrefs): void;
    (event: "reset"): void;
}>();

const modeOptions = computed<SegmentedControlOption[]>(() =>
    props.canSpread
        ? [
              {value: "scroll", label: "滚动", testId: "setting-mode-scroll"},
              {value: "paged-single", label: "单页", testId: "setting-mode-paged-single"},
              {value: "paged-spread", label: "双页", testId: "setting-mode-paged-spread"},
          ]
        : [
              {value: "scroll", label: "滚动", testId: "setting-mode-scroll"},
              {value: "paged-single", label: "单页", testId: "setting-mode-paged-single"},
          ],
);

const effectiveModeValue = computed<ReadingMode>(() =>
    !props.canSpread && props.prefs.mode === "paged-spread" ? "paged-single" : props.prefs.mode,
);

const fontSizeOptions: SegmentedControlOption[] = FONT_SIZE_VALUES.map((size) => ({
    value: size,
    label: String(size),
    testId: `setting-font-${size}`,
}));

const lineHeightOptions: SegmentedControlOption[] = LINE_HEIGHT_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `setting-lh-${item.value}`,
}));

const measureOptions: SegmentedControlOption[] = MEASURE_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
    testId: `setting-measure-${item.value}`,
}));

const themeOptions: SegmentedControlOption[] = [
    {value: "follow", label: "跟随", testId: "setting-theme-follow"},
    {value: "light", label: "浅色", testId: "setting-theme-light"},
    {value: "dark", label: "深色", testId: "setting-theme-dark"},
];

const folioOptions: SegmentedControlOption[] = [
    {value: "centered", label: "居中典籍", testId: "setting-folio-centered"},
    {value: "left", label: "左齐轻扉", testId: "setting-folio-left"},
];

const isDefault = computed(
    () =>
        props.prefs.fontSize === DEFAULT_READER_PREFS.fontSize &&
        props.prefs.lineHeight === DEFAULT_READER_PREFS.lineHeight &&
        props.prefs.measure === DEFAULT_READER_PREFS.measure &&
        props.prefs.theme === DEFAULT_READER_PREFS.theme &&
        props.prefs.folio === DEFAULT_READER_PREFS.folio &&
        props.prefs.mode === DEFAULT_READER_PREFS.mode,
);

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

function updateLineHeight(val: SegmentedControlValue): void {
    if (val === 1.65 || val === 1.85 || val === 2.05 || val === 2.2) {
        emit("update:prefs", {...props.prefs, lineHeight: val satisfies ReaderLineHeight});
    }
}

function updateMeasure(val: SegmentedControlValue): void {
    if (val === 640 || val === 700 || val === 760) {
        emit("update:prefs", {...props.prefs, measure: val satisfies ReaderMeasure});
    }
}

function updateTheme(val: SegmentedControlValue): void {
    if (val === "follow" || val === "light" || val === "dark") {
        emit("update:prefs", {...props.prefs, theme: val satisfies ReaderThemeMode});
    }
}

function updateFolio(val: SegmentedControlValue): void {
    if (val === "centered" || val === "left") {
        emit("update:prefs", {...props.prefs, folio: val satisfies FolioStyle});
    }
}
</script>

<template>
    <div class="nr-settings select-none" data-reader-settings-panel>
        <div class="nr-settings__row">
            <span class="nr-settings__label">阅读方式</span>
            <div class="nr-settings__control">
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

        <div class="nr-settings__row">
            <span class="nr-settings__label">字号</span>
            <div class="nr-settings__control tabular-nums">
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
            </div>
        </div>

        <div class="nr-settings__row">
            <span class="nr-settings__label">行距</span>
            <div class="nr-settings__control tabular-nums">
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

        <div v-if="!hideMeasure" class="nr-settings__row">
            <span class="nr-settings__label">正文列宽</span>
            <div class="nr-settings__control tabular-nums">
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

        <Separator />

        <div class="nr-settings__row">
            <span class="nr-settings__label">主题</span>
            <div class="nr-settings__control">
                <SegmentedControl
                    :model-value="prefs.theme"
                    :options="themeOptions"
                    variant="raised"
                    size="sm"
                    full-width
                    aria-label="阅读主题"
                    data-reader-setting="theme"
                    @update:model-value="updateTheme"
                />
            </div>
        </div>

        <div class="nr-settings__row">
            <span class="nr-settings__label">章扉版式</span>
            <div class="nr-settings__control">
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
        </div>

        <div class="nr-settings__foot">
            <Tooltip text="当前已是默认阅读设置" :disabled="!isDefault">
                <span class="nr-settings__reset-wrap">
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
.nr-settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
    min-width: 288px;
}

.nr-settings__row {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-5);
}

.nr-settings__label {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-secondary);
}

.nr-settings__control {
    min-width: 0;
}

.nr-settings__foot {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-1);
}

.nr-settings__reset-wrap {
    display: inline-flex;
}

@container ns-shell (max-width: 720px) {
    .nr-settings {
        min-width: 0;
    }
}
</style>
