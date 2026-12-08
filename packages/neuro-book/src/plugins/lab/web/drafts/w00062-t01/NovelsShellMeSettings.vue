<script setup lang="ts">
/**
 * 用户中心 `/me/settings` 小说站设置分节（w00062-t01 r4）。
 * - 页标题“小说站设置”落在卡片外侧内容列顶部（24px 宋体 500），与左导航第一项顶端齐平；
 * - 整页置于单张纸面上（上限 720px），分为“阅读偏好”与“作者公开主页”两组，组名用条目标题档（16px 宋体 500）；
 * - 全页统一采用“左侧 72px 定宽标签 + 24px 间距 + 右侧控件”单一种排布，控件列与资料页值列同轴；
 * - 开关行不套灰框；实时预览去掉外层灰框，做成一小块微浮的“稿面”，与阅读偏好第一行顶端对齐，窄屏折到控件下方；
 * - “保存”（本纸面唯一实底主按钮）与“还原”放在最后一个字段之后、同一控件列、上方一条 `--divider` 分隔线；
 *   未改动或校验未通过时保存禁用；保存反馈留在常驻固定状态槽，零位移。
 */
import {
    Button,
    Input,
    SegmentedControl,
    Select,
    Slider,
    Switch,
    Textarea,
    Tooltip,
} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SelectOption} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, reactive, ref, useId, watch} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import {
    DEFAULT_READING_PREFS,
    READING_WIDTH_PX,
    SAMPLE_PREVIEW_PARAGRAPH,
    type SampleAuthorProfile,
    type SamplePageMode,
    type SampleReaderTheme,
    type SampleReadingPrefs,
    type SampleWidthPreset,
} from "./samples";

const props = withDefaults(
    defineProps<{
        readingPrefs: SampleReadingPrefs;
        authorProfile: SampleAuthorProfile;
        /** 从资料页点击“开通公开主页”进入时递增，预打开草稿开关。 */
        autoEnableAuthorToken?: number;
        /** true 时呈现初始空白作者资料。 */
        empty?: boolean;
    }>(),
    {
        autoEnableAuthorToken: 0,
        empty: false,
    },
);

const emit = defineEmits<{
    (event: "save", payload: {readingPrefs: SampleReadingPrefs; authorProfile: SampleAuthorProfile}): void;
    (event: "open-author", handle: string): void;
    (event: "consumed-auto-enable"): void;
}>();

const PEN_NAME_MAX = 24;
const AUTHOR_BIO_MAX = 160;

const widthPresetOptions: SegmentedControlOption[] = [
    {value: "compact", label: "窄"},
    {value: "standard", label: "适中"},
    {value: "wide", label: "宽"},
];

const themeOptions: SelectOption[] = [
    {value: "follow", label: "跟随站点"},
    {value: "paper", label: "素纸浅色"},
    {value: "warm", label: "暖纸护眼"},
    {value: "night", label: "夜间深色"},
];

const pageModeOptions: SegmentedControlOption[] = [
    {value: "scroll", label: "上下滚动"},
    {value: "paged", label: "左右翻页"},
];

const WIDTH_RATIO_MAP: Record<SampleWidthPreset, string> = {
    compact: "72%",
    standard: "86%",
    wide: "100%",
};

interface SettingsDraft {
    fontSize: number;
    lineHeight: number;
    widthPreset: SampleWidthPreset;
    theme: SampleReaderTheme;
    pageMode: SamplePageMode;
    authorPublic: boolean;
    penName: string;
    authorBio: string;
}

function buildBaseline(): SettingsDraft {
    if (props.empty) {
        return {
            fontSize: props.readingPrefs.fontSize,
            lineHeight: props.readingPrefs.lineHeight,
            widthPreset: props.readingPrefs.widthPreset,
            theme: props.readingPrefs.theme,
            pageMode: props.readingPrefs.pageMode,
            authorPublic: false,
            penName: "",
            authorBio: "",
        };
    }
    return {
        fontSize: props.readingPrefs.fontSize,
        lineHeight: props.readingPrefs.lineHeight,
        widthPreset: props.readingPrefs.widthPreset,
        theme: props.readingPrefs.theme,
        pageMode: props.readingPrefs.pageMode,
        authorPublic: props.authorProfile.enabled && props.authorProfile.isPublic,
        penName: props.authorProfile.penName,
        authorBio: props.authorProfile.bio,
    };
}

const baseline = reactive<SettingsDraft>(buildBaseline());
const draft = reactive<SettingsDraft>({...baseline});

const statusText = ref("");
const statusTone = ref<"neutral" | "success" | "danger">("success");
let statusTimer: ReturnType<typeof setTimeout> | undefined;

function clearStatusTimer(): void {
    if (statusTimer !== undefined) {
        clearTimeout(statusTimer);
        statusTimer = undefined;
    }
}

function sameDraft(a: SettingsDraft, b: SettingsDraft): boolean {
    return (
        a.fontSize === b.fontSize &&
        Math.abs(a.lineHeight - b.lineHeight) < 0.001 &&
        a.widthPreset === b.widthPreset &&
        a.theme === b.theme &&
        a.pageMode === b.pageMode &&
        a.authorPublic === b.authorPublic &&
        a.penName === b.penName &&
        a.authorBio === b.authorBio
    );
}

function syncFromProps(): void {
    const next = buildBaseline();
    if (sameDraft(next, baseline)) return;
    Object.assign(baseline, next);
    Object.assign(draft, next);
    statusText.value = "";
    clearStatusTimer();
}

watch(
    () => [props.readingPrefs, props.authorProfile, props.empty] as const,
    () => {
        syncFromProps();
    },
);

watch(
    () => props.autoEnableAuthorToken,
    (token) => {
        if (token > 0) {
            draft.authorPublic = true;
            statusText.value = "";
            clearStatusTimer();
            emit("consumed-auto-enable");
        }
    },
    {immediate: true},
);

const idPrefix = useId();
const formId = `${idPrefix}-form`;
const saveReasonId = `${idPrefix}-save-reason`;
const themeSelectId = `${idPrefix}-theme`;
const authorSwitchId = `${idPrefix}-author-public`;
const penNameInputId = `${idPrefix}-pen-name`;
const authorBioInputId = `${idPrefix}-author-bio`;

const penNameLength = computed(() => [...draft.penName].length);
const authorBioLength = computed(() => [...draft.authorBio].length);
const penNameInvalid = computed(() => draft.authorPublic && draft.penName.trim() === "");

const isReadingDefault = computed(
    () =>
        draft.fontSize === DEFAULT_READING_PREFS.fontSize &&
        Math.abs(draft.lineHeight - DEFAULT_READING_PREFS.lineHeight) < 0.001 &&
        draft.widthPreset === DEFAULT_READING_PREFS.widthPreset &&
        draft.theme === DEFAULT_READING_PREFS.theme &&
        draft.pageMode === DEFAULT_READING_PREFS.pageMode,
);

const isDirty = computed(
    () =>
        draft.fontSize !== baseline.fontSize ||
        Math.abs(draft.lineHeight - baseline.lineHeight) >= 0.001 ||
        draft.widthPreset !== baseline.widthPreset ||
        draft.theme !== baseline.theme ||
        draft.pageMode !== baseline.pageMode ||
        draft.authorPublic !== baseline.authorPublic ||
        draft.penName !== baseline.penName ||
        draft.authorBio !== baseline.authorBio,
);

const canSave = computed(() => isDirty.value && !penNameInvalid.value);

const saveDisabledReason = computed(() => {
    if (penNameInvalid.value) return "公开主页前请先填写笔名";
    if (!isDirty.value) return "暂无未保存的更改";
    return "";
});

const savedAuthorPublic = computed(() => !props.empty && props.authorProfile.enabled && props.authorProfile.isPublic);
const authorUrl = computed(() => `novels.neurobook.net/authors/${props.authorProfile.handle}`);

const activeWidthPx = computed(() => READING_WIDTH_PX[draft.widthPreset]);
const previewMeasureStyle = computed(() => ({
    width: WIDTH_RATIO_MAP[draft.widthPreset],
}));
const previewTextStyle = computed(() => ({
    fontSize: `${draft.fontSize}px`,
    lineHeight: draft.lineHeight.toFixed(2),
}));

function markEdited(): void {
    if (statusText.value !== "") {
        statusText.value = "";
        clearStatusTimer();
    }
}

function onFontSizeChange(value: number | number[]): void {
    const raw = Array.isArray(value) ? (value[0] ?? draft.fontSize) : value;
    draft.fontSize = Math.min(22, Math.max(14, Math.round(raw)));
    markEdited();
}

function onLineHeightChange(value: number | number[]): void {
    const raw = Array.isArray(value) ? (value[0] ?? draft.lineHeight) : value;
    draft.lineHeight = Math.min(2.2, Math.max(1.5, Math.round(raw * 20) / 20));
    markEdited();
}

function onWidthChange(value: string | number | boolean | null): void {
    if (value === "compact" || value === "standard" || value === "wide") {
        draft.widthPreset = value;
        markEdited();
    }
}

function onThemeChange(value: string): void {
    if (value === "follow" || value === "paper" || value === "warm" || value === "night") {
        draft.theme = value;
        markEdited();
    }
}

function onPageModeChange(value: string | number | boolean | null): void {
    if (value === "scroll" || value === "paged") {
        draft.pageMode = value;
        markEdited();
    }
}

function resetReadingDefaults(): void {
    draft.fontSize = DEFAULT_READING_PREFS.fontSize;
    draft.lineHeight = DEFAULT_READING_PREFS.lineHeight;
    draft.widthPreset = DEFAULT_READING_PREFS.widthPreset;
    draft.theme = DEFAULT_READING_PREFS.theme;
    draft.pageMode = DEFAULT_READING_PREFS.pageMode;
    markEdited();
}

function revertChanges(): void {
    Object.assign(draft, baseline);
    statusText.value = "";
    clearStatusTimer();
}

function handleSave(): void {
    if (!canSave.value) return;
    const nextPrefs: SampleReadingPrefs = {
        fontSize: draft.fontSize,
        lineHeight: draft.lineHeight,
        widthPreset: draft.widthPreset,
        theme: draft.theme,
        pageMode: draft.pageMode,
    };
    const trimmedPen = draft.penName.trim();
    const nextAuthor: SampleAuthorProfile = {
        ...props.authorProfile,
        enabled: props.authorProfile.enabled || draft.authorPublic || trimmedPen !== "",
        isPublic: draft.authorPublic,
        penName: trimmedPen,
        bio: draft.authorBio.trim(),
    };
    Object.assign(baseline, {
        ...draft,
        penName: nextAuthor.penName,
        authorBio: nextAuthor.bio,
    });
    draft.penName = nextAuthor.penName;
    draft.authorBio = nextAuthor.bio;
    emit("save", {readingPrefs: nextPrefs, authorProfile: nextAuthor});
    statusTone.value = "success";
    statusText.value = "已保存";
    clearStatusTimer();
    statusTimer = setTimeout(() => {
        statusText.value = "";
        statusTimer = undefined;
    }, 3600);
}

onBeforeUnmount(() => {
    clearStatusTimer();
});
</script>

<template>
    <div class="ns-settings-page">
        <header class="ns-settings-page__head select-none">
            <h1 id="shell-me-settings-heading" class="ns-settings-page__title">小说站设置</h1>
        </header>

        <NovelsShellSectionCard
            id="settings"
            aria-labelledby="shell-me-settings-heading"
            :status-text="statusText"
            :status-tone="statusTone"
            actions-inset="96px"
        >
            <form
                :id="formId"
                class="ns-settings-form"
                novalidate
                data-shell-settings-form
                @submit.prevent="handleSave"
            >
                <!-- 组 1：阅读偏好 + 稿面实时预览 -->
                <section class="ns-settings-group" aria-labelledby="ns-settings-reading-title">
                    <div class="ns-settings-group__head select-none">
                        <h2 id="ns-settings-reading-title" class="ns-settings-group__title">阅读偏好</h2>
                        <Tooltip text="当前已是默认阅读偏好" :disabled="!isReadingDefault">
                            <span class="ns-inline-wrap">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    class="ns-settings-group__reset"
                                    :disabled="isReadingDefault"
                                    data-shell-action="reset-reading-prefs"
                                    @click="resetReadingDefaults"
                                >
                                    恢复默认
                                </Button>
                            </span>
                        </Tooltip>
                    </div>

                    <div class="ns-reading-grid">
                        <div class="ns-reading-controls">
                            <div class="ns-form-row">
                                <span class="ns-form-row__label select-none">字号</span>
                                <div class="ns-slider-inline">
                                    <div class="ns-slider-inline__track">
                                        <Slider
                                            :model-value="draft.fontSize"
                                            :min="14"
                                            :max="22"
                                            :step="1"
                                            size="sm"
                                            aria-label="正文字号"
                                            data-shell-setting="font-size"
                                            @update:model-value="onFontSizeChange"
                                        />
                                    </div>
                                    <span class="ns-slider-inline__value tabular-nums select-none" data-shell-reading-value="font-size">
                                        {{ draft.fontSize }}px
                                    </span>
                                </div>
                            </div>

                            <div class="ns-form-row">
                                <span class="ns-form-row__label select-none">行距</span>
                                <div class="ns-slider-inline">
                                    <div class="ns-slider-inline__track">
                                        <Slider
                                            :model-value="draft.lineHeight"
                                            :min="1.5"
                                            :max="2.2"
                                            :step="0.05"
                                            size="sm"
                                            aria-label="正文行距"
                                            data-shell-setting="line-height"
                                            @update:model-value="onLineHeightChange"
                                        />
                                    </div>
                                    <span class="ns-slider-inline__value tabular-nums select-none" data-shell-reading-value="line-height">
                                        {{ draft.lineHeight.toFixed(2) }}
                                    </span>
                                </div>
                            </div>

                            <div class="ns-form-row">
                                <span class="ns-form-row__label select-none">正文宽度</span>
                                <div class="ns-form-row__control">
                                    <SegmentedControl
                                        :model-value="draft.widthPreset"
                                        :options="widthPresetOptions"
                                        variant="raised"
                                        size="sm"
                                        full-width
                                        aria-label="正文宽度"
                                        data-shell-setting="width"
                                        @update:model-value="onWidthChange"
                                    />
                                </div>
                            </div>

                            <div class="ns-form-row">
                                <label class="ns-form-row__label select-none" :for="themeSelectId">阅读主题</label>
                                <div class="ns-form-row__control">
                                    <Select
                                        :id="themeSelectId"
                                        :model-value="draft.theme"
                                        :options="themeOptions"
                                        size="md"
                                        data-shell-setting="theme"
                                        @update:model-value="onThemeChange"
                                    />
                                </div>
                            </div>

                            <div class="ns-form-row">
                                <span class="ns-form-row__label select-none">翻页方式</span>
                                <div class="ns-form-row__control">
                                    <SegmentedControl
                                        :model-value="draft.pageMode"
                                        :options="pageModeOptions"
                                        variant="raised"
                                        size="sm"
                                        full-width
                                        aria-label="翻页方式"
                                        data-shell-setting="page-mode"
                                        @update:model-value="onPageModeChange"
                                    />
                                </div>
                            </div>
                        </div>

                        <!-- 稿面实时预览：不套灰框，直接呈现一块微浮稿纸，与第一行控件顶端对齐 -->
                        <aside
                            class="ns-manuscript-wrap select-none"
                            aria-label="阅读效果实时预览"
                            data-shell-settings-preview
                            :data-preview-theme="draft.theme"
                            :data-preview-width="draft.widthPreset"
                            :data-preview-page-mode="draft.pageMode"
                        >
                            <div class="ns-manuscript" :class="`ns-manuscript--${draft.theme}`">
                                <div
                                    class="ns-manuscript__measure"
                                    :style="previewMeasureStyle"
                                    data-shell-settings-preview-paper
                                >
                                    <span class="ns-manuscript__chapter">第一章 十三声铜钟</span>
                                    <span class="ns-manuscript__rule" aria-hidden="true" />
                                    <p
                                        class="ns-manuscript__text"
                                        :style="previewTextStyle"
                                        data-shell-settings-preview-text
                                    >
                                        {{ SAMPLE_PREVIEW_PARAGRAPH }}
                                    </p>
                                </div>

                                <span
                                    class="ns-manuscript__scroll-rail"
                                    :class="{'is-visible': draft.pageMode === 'scroll'}"
                                    aria-hidden="true"
                                >
                                    <span class="ns-manuscript__scroll-thumb" />
                                </span>

                                <span
                                    class="ns-manuscript__folio tabular-nums"
                                    :class="{'is-visible': draft.pageMode === 'paged'}"
                                    aria-hidden="true"
                                >
                                    1 / 12
                                </span>
                            </div>
                            <span class="ns-manuscript__caption tabular-nums" data-shell-reading-value="width">
                                稿面预览 · 版心 {{ activeWidthPx }}px
                            </span>
                        </aside>
                    </div>
                </section>

                <!-- 组 2：作者公开主页 -->
                <section class="ns-settings-group ns-settings-group--divided" aria-labelledby="ns-settings-author-title">
                    <div class="ns-settings-group__head select-none">
                        <h2 id="ns-settings-author-title" class="ns-settings-group__title">作者公开主页</h2>
                    </div>

                    <div class="ns-author-fields">
                        <div class="ns-form-row">
                            <label class="ns-form-row__label select-none" :for="authorSwitchId">公开主页</label>
                            <div class="ns-switch-inline">
                                <Switch
                                    :id="authorSwitchId"
                                    v-model="draft.authorPublic"
                                    data-shell-setting="author-public"
                                    @update:model-value="markEdited"
                                />
                                <span class="ns-switch-inline__state select-none">
                                    {{ draft.authorPublic ? "已公开" : "仅自己可见" }}
                                </span>
                            </div>
                        </div>

                        <div class="ns-form-row ns-form-row--top">
                            <label class="ns-form-row__label ns-form-row__label--top select-none" :for="penNameInputId">
                                笔名<span v-if="draft.authorPublic" class="ns-field-req" aria-hidden="true">*</span>
                            </label>
                            <div class="ns-counted-stack">
                                <Input
                                    :id="penNameInputId"
                                    v-model="draft.penName"
                                    :maxlength="PEN_NAME_MAX"
                                    :required="draft.authorPublic"
                                    :invalid="penNameInvalid"
                                    placeholder="在作品与作者页显示的名字"
                                    data-shell-setting="pen-name"
                                    @update:model-value="markEdited"
                                />
                                <span class="ns-field-count ns-field-count--below tabular-nums select-none" :class="{'is-error': penNameInvalid}">
                                    {{ penNameLength }} / {{ PEN_NAME_MAX }}
                                </span>
                            </div>
                        </div>

                        <div class="ns-form-row ns-form-row--top">
                            <label class="ns-form-row__label ns-form-row__label--top select-none" :for="authorBioInputId">简介</label>
                            <div class="ns-counted-stack">
                                <Textarea
                                    :id="authorBioInputId"
                                    v-model="draft.authorBio"
                                    :rows="3"
                                    :maxlength="AUTHOR_BIO_MAX"
                                    placeholder="介绍常写题材或更新节奏"
                                    class="ns-textarea-fixed"
                                    data-shell-setting="author-bio"
                                    @update:model-value="markEdited"
                                />
                                <span class="ns-field-count ns-field-count--below tabular-nums select-none">
                                    {{ authorBioLength }} / {{ AUTHOR_BIO_MAX }}
                                </span>
                            </div>
                        </div>

                        <div class="ns-form-row">
                            <span class="ns-form-row__label select-none">主页地址</span>
                            <div class="ns-url-inline">
                                <span class="ns-url-inline__value select-text">{{ authorUrl }}</span>
                                <Tooltip text="保存并公开后可访问" :disabled="savedAuthorPublic">
                                    <span class="ns-inline-wrap">
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            class="ns-url-inline__btn"
                                            :disabled="!savedAuthorPublic"
                                            data-shell-action="settings-open-author"
                                            @click="emit('open-author', props.authorProfile.handle)"
                                        >
                                            查看主页
                                        </Button>
                                    </span>
                                </Tooltip>
                            </div>
                        </div>
                    </div>
                </section>
            </form>

            <template #actions>
                <Tooltip :text="saveDisabledReason" :disabled="canSave">
                    <span class="ns-inline-wrap">
                        <Button
                            variant="primary"
                            size="md"
                            type="submit"
                            :form="formId"
                            :disabled="!canSave"
                            :aria-describedby="canSave ? undefined : saveReasonId"
                            data-shell-action="save-settings"
                        >
                            保存
                        </Button>
                    </span>
                </Tooltip>
                <span :id="saveReasonId" class="sr-only">{{ saveDisabledReason }}</span>
                <Tooltip text="暂无可还原的更改" :disabled="isDirty">
                    <span class="ns-inline-wrap">
                        <Button
                            variant="ghost"
                            size="md"
                            :disabled="!isDirty"
                            data-shell-action="reset-settings"
                            @click="revertChanges"
                        >
                            还原
                        </Button>
                    </span>
                </Tooltip>
            </template>
        </NovelsShellSectionCard>
    </div>
</template>

<style scoped>
.ns-settings-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.ns-settings-page__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-md);
}

.ns-settings-page__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-inline-wrap {
    display: inline-flex;
}

.ns-settings-form {
    display: flex;
    flex-direction: column;
}

.ns-settings-group {
    display: flex;
    flex-direction: column;
    gap: 18px;
}

.ns-settings-group--divided {
    margin-top: 28px;
    padding-top: 24px;
    border-top: var(--border-w) solid var(--divider);
}

.ns-settings-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-sm);
}

.ns-settings-group__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-settings-group__reset {
    margin-right: -10px;
}

/* ---- 统一行格：左 72px 定宽标签 + 24px 间距 + 右侧控件（与资料页值列同轴） ---- */

.ns-form-row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: center;
    gap: 24px;
    min-height: var(--control-h-md);
}

.ns-form-row--top {
    align-items: start;
}

.ns-form-row__label {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    white-space: nowrap;
}

.ns-form-row__label--top {
    padding-top: 7px;
}

.ns-form-row__control {
    min-width: 0;
}

.ns-field-req {
    margin-left: 2px;
    color: var(--status-danger);
}

/* ---- 阅读偏好 + 稿面实时预览双栏 ---- */

.ns-reading-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 264px;
    gap: 32px;
    align-items: start;
}

.ns-reading-controls {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
}

.ns-slider-inline {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 40px;
    align-items: center;
    gap: 12px;
    min-height: var(--control-h-md);
}

.ns-slider-inline__track {
    display: flex;
    align-items: center;
    min-width: 0;
}

.ns-slider-inline__value {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

/* ---- 稿面实时预览：单层微浮稿纸，零灰框套框，固定高度零位移 ---- */

.ns-manuscript-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ns-manuscript {
    position: relative;
    box-sizing: border-box;
    height: 226px;
    padding: 20px 18px 24px;
    border-radius: var(--radius-control);
    box-shadow:
        0 0 0 1px var(--page-rule),
        0 6px 18px -8px color-mix(in srgb, var(--shadow-color) 16%, transparent);
    overflow: hidden;
    transition:
        background-color var(--motion-base) var(--ease-layout),
        color var(--motion-base) var(--ease-layout);
}

.ns-manuscript--follow,
.ns-manuscript--paper {
    background-color: var(--page-surface);
    color: var(--page-ink);
}

.ns-manuscript--warm {
    background-color: color-mix(in srgb, var(--page-surface) 88%, var(--status-warning));
    color: var(--page-ink);
}

.ns-manuscript--night {
    background-color: var(--text-main);
    color: var(--text-inverse);
}

:global(:root[data-nb-appearance="dark"]) .ns-manuscript--paper {
    background-color: var(--text-main);
    color: var(--text-inverse);
}

:global(:root[data-nb-appearance="dark"]) .ns-manuscript--night {
    background-color: var(--bg-main);
    color: var(--text-main);
}

:global(:root[data-nb-appearance="dark"]) .ns-manuscript--warm {
    background-color: color-mix(in srgb, var(--page-surface) 86%, var(--status-warning));
    color: var(--text-main);
}

.ns-manuscript__measure {
    display: flex;
    flex-direction: column;
    height: 100%;
    margin-inline: auto;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, currentColor 74%, transparent 100%);
    transition: width var(--motion-move) var(--ease-layout);
}

.ns-manuscript__chapter {
    flex: none;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    opacity: 0.62;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-manuscript__rule {
    flex: none;
    width: 100%;
    height: var(--border-w);
    margin: 6px 0 10px;
    background-color: color-mix(in srgb, currentColor 14%, transparent);
}

.ns-manuscript__text {
    margin: 0;
    font-family: var(--font-display);
    font-weight: var(--weight-normal);
    text-align: justify;
    overflow-wrap: break-word;
    transition:
        font-size var(--motion-fast) var(--ease-layout),
        line-height var(--motion-fast) var(--ease-layout);
}

.ns-manuscript__scroll-rail {
    position: absolute;
    top: 16px;
    right: 6px;
    bottom: 16px;
    width: 2px;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, currentColor 12%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-manuscript__scroll-rail.is-visible {
    opacity: 1;
}

.ns-manuscript__scroll-thumb {
    display: block;
    width: 100%;
    height: 36%;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, currentColor 36%, transparent);
}

.ns-manuscript__folio {
    position: absolute;
    right: 16px;
    bottom: 8px;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 1;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-manuscript__folio.is-visible {
    opacity: 0.58;
}

.ns-manuscript__caption {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
}

/* ---- 作者公开主页组（无灰底开关条、无等宽字体） ---- */

.ns-author-fields {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.ns-switch-inline {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: var(--control-h-md);
}

.ns-switch-inline__state {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.ns-counted-stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.ns-field-count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

.ns-field-count--below {
    align-self: flex-end;
}

.ns-field-count.is-error {
    color: var(--status-danger);
}

.ns-textarea-fixed {
    resize: none;
}

.ns-url-inline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
    min-height: var(--control-h-md);
}

.ns-url-inline__value {
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-url-inline__btn {
    margin-right: -10px;
}

@container (max-width: 560px) {
    .ns-reading-grid {
        grid-template-columns: minmax(0, 1fr);
        gap: 20px;
    }

    .ns-form-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        min-height: 0;
    }

    .ns-form-row__label--top {
        padding-top: 0;
    }

    .ns-manuscript {
        height: 184px;
    }

    .ns-manuscript__caption {
        text-align: left;
    }

    .ns-url-inline__btn {
        margin-right: -8px;
    }
}

@media (prefers-reduced-transparency: reduce) {
    .ns-manuscript__measure {
        mask-image: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ns-manuscript__measure,
    .ns-manuscript__text {
        transition-duration: 0ms;
    }
}
</style>
