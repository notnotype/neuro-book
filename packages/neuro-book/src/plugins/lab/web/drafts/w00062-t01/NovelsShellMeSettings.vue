<script setup lang="ts">
/**
 * 用户中心 `/me/settings` 小说站设置分节（w00062-t01 r3）。
 * 分为“阅读偏好”与“作者公开主页”两组：
 * - 阅读偏好右侧并排固定高度实时预览（字号、行距、版心宽度比例、阅读主题、翻页线索即时响应，高度固定零位移）。
 * - 未修改或校验不通过时禁用“保存”，停用原因通过外层 Tooltip 与 `aria-describedby` 提供。
 * - 保存后在 `NovelsShellSectionCard` 常驻 `role="status"` 状态槽内淡入“已保存”，不弹窗、不推动表单包围盒。
 */
import {
    Badge,
    Button,
    Field,
    Input,
    SegmentedControl,
    Select,
    Separator,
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
    compact: "74%",
    standard: "87%",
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
    // 自身提交 save 回写的 props 与当前 baseline 一致，保留刚显示的“已保存”状态提示。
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
const previewPaperStyle = computed(() => ({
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
    <NovelsShellSectionCard
        id="settings"
        title="小说站设置"
        :status-text="statusText"
        :status-tone="statusTone"
    >
        <form
            :id="formId"
            class="ns-settings-form"
            novalidate
            data-shell-settings-form
            @submit.prevent="handleSave"
        >
            <!-- 组 1：阅读偏好 + 固定高度实时预览 -->
            <section class="ns-settings-group" aria-labelledby="ns-settings-reading-title">
                <div class="ns-settings-group__head select-none">
                    <h3 id="ns-settings-reading-title" class="ns-settings-group__title">阅读偏好</h3>
                    <Tooltip text="当前已是默认阅读偏好" :disabled="!isReadingDefault">
                        <span class="ns-inline-wrap">
                            <Button
                                variant="ghost"
                                size="sm"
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
                        <div class="ns-slider-field">
                            <div class="ns-field-head select-none">
                                <span class="ns-field-head__label">字号</span>
                                <span class="ns-field-head__value tabular-nums" data-shell-reading-value="font-size">
                                    {{ draft.fontSize }}px
                                </span>
                            </div>
                            <div class="ns-slider-track-wrap">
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
                        </div>

                        <div class="ns-slider-field">
                            <div class="ns-field-head select-none">
                                <span class="ns-field-head__label">行距</span>
                                <span class="ns-field-head__value tabular-nums" data-shell-reading-value="line-height">
                                    {{ draft.lineHeight.toFixed(2) }}
                                </span>
                            </div>
                            <div class="ns-slider-track-wrap">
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
                        </div>

                        <div class="ns-labeled-group">
                            <div class="ns-field-head select-none">
                                <span class="ns-field-head__label">正文宽度</span>
                                <span class="ns-field-head__value tabular-nums" data-shell-reading-value="width">
                                    {{ activeWidthPx }}px
                                </span>
                            </div>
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

                        <Field label="阅读主题">
                            <Select
                                :model-value="draft.theme"
                                :options="themeOptions"
                                size="md"
                                data-shell-setting="theme"
                                @update:model-value="onThemeChange"
                            />
                        </Field>

                        <Field label="翻页方式" group>
                            <SegmentedControl
                                :model-value="draft.pageMode"
                                :options="pageModeOptions"
                                variant="raised"
                                size="sm"
                                full-width
                                data-shell-setting="page-mode"
                                @update:model-value="onPageModeChange"
                            />
                        </Field>
                    </div>

                    <!-- 固定高度实时预览：参数变化时不改变外框尺寸 -->
                    <aside
                        class="ns-preview select-none"
                        aria-label="阅读效果实时预览"
                        data-shell-settings-preview
                        :data-preview-theme="draft.theme"
                        :data-preview-width="draft.widthPreset"
                        :data-preview-page-mode="draft.pageMode"
                    >
                        <div class="ns-preview__bar">
                            <span class="ns-preview__title">实时预览</span>
                            <div class="ns-preview__readout tabular-nums">
                                <span class="ns-preview__chip">{{ draft.fontSize }}px</span>
                                <span class="ns-preview__chip">{{ draft.lineHeight.toFixed(2) }}</span>
                                <span class="ns-preview__chip ns-preview__chip--wide">{{ activeWidthPx }}px</span>
                            </div>
                        </div>

                        <div class="ns-preview__ruler" aria-hidden="true">
                            <span class="ns-preview__ruler-bar" :style="previewPaperStyle" />
                        </div>

                        <div class="ns-preview__stage" :class="`ns-preview__stage--${draft.theme}`">
                            <div
                                class="ns-preview__paper"
                                :style="previewPaperStyle"
                                data-shell-settings-preview-paper
                            >
                                <span class="ns-preview__chapter">第一章 十三声铜钟</span>
                                <p
                                    class="ns-preview__text"
                                    :style="previewTextStyle"
                                    data-shell-settings-preview-text
                                >
                                    {{ SAMPLE_PREVIEW_PARAGRAPH }}
                                </p>
                            </div>

                            <span
                                class="ns-preview__scroll-rail"
                                :class="{'is-visible': draft.pageMode === 'scroll'}"
                                aria-hidden="true"
                            >
                                <span class="ns-preview__scroll-thumb" />
                            </span>

                            <span
                                class="ns-preview__page-num tabular-nums"
                                :class="{'is-visible': draft.pageMode === 'paged'}"
                                aria-hidden="true"
                            >
                                1 / 12
                            </span>
                        </div>
                    </aside>
                </div>
            </section>

            <Separator class="ns-settings-sep" />

            <!-- 组 2：作者公开主页 -->
            <section class="ns-settings-group" aria-labelledby="ns-settings-author-title">
                <div class="ns-settings-group__head select-none">
                    <div class="ns-settings-group__title-wrap">
                        <h3 id="ns-settings-author-title" class="ns-settings-group__title">作者公开主页</h3>
                        <Badge :tone="draft.authorPublic ? 'success' : 'neutral'" variant="soft" size="sm">
                            {{ draft.authorPublic ? "已公开" : "未公开" }}
                        </Badge>
                    </div>
                </div>

                <div class="ns-author-fields">
                    <div class="ns-switch-row">
                        <label class="ns-switch-row__label select-none" :for="authorSwitchId">公开作者主页</label>
                        <Switch
                            :id="authorSwitchId"
                            v-model="draft.authorPublic"
                            data-shell-setting="author-public"
                            @update:model-value="markEdited"
                        />
                    </div>

                    <div class="ns-counted-field">
                        <div class="ns-field-head select-none">
                            <label class="ns-field-head__label" :for="penNameInputId">
                                笔名
                                <span v-if="draft.authorPublic" class="ns-field-req" aria-hidden="true">*</span>
                            </label>
                            <span class="ns-field-head__count tabular-nums" :class="{'is-error': penNameInvalid}">
                                {{ penNameLength }} / {{ PEN_NAME_MAX }}
                            </span>
                        </div>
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
                    </div>

                    <div class="ns-counted-field">
                        <div class="ns-field-head select-none">
                            <label class="ns-field-head__label" :for="authorBioInputId">简介</label>
                            <span class="ns-field-head__count tabular-nums">
                                {{ authorBioLength }} / {{ AUTHOR_BIO_MAX }}
                            </span>
                        </div>
                        <Textarea
                            :id="authorBioInputId"
                            v-model="draft.authorBio"
                            :rows="2"
                            :maxlength="AUTHOR_BIO_MAX"
                            placeholder="介绍常写题材或更新节奏"
                            class="ns-textarea-fixed"
                            data-shell-setting="author-bio"
                            @update:model-value="markEdited"
                        />
                    </div>

                    <div class="ns-url-row">
                        <span class="ns-url-row__label select-none">主页地址</span>
                        <span class="ns-url-row__value select-text">{{ authorUrl }}</span>
                        <Tooltip text="保存并公开后可访问" :disabled="savedAuthorPublic">
                            <span class="ns-inline-wrap">
                                <Button
                                    variant="ghost"
                                    size="sm"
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
</template>

<style scoped>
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
    gap: var(--space-4);
}

.ns-settings-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--control-h-sm);
}

.ns-settings-group__title-wrap {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.ns-settings-group__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.ns-settings-sep {
    margin-block: var(--space-6);
}

/* ---- 阅读偏好 + 实时预览双栏 ---- */

.ns-reading-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 284px;
    gap: var(--space-6);
    align-items: start;
}

.ns-reading-controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.ns-slider-field,
.ns-labeled-group,
.ns-counted-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
}

.ns-slider-track-wrap {
    display: flex;
    align-items: center;
    min-height: 20px;
    padding-inline: var(--space-1);
}

.ns-field-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
}

.ns-field-head__label {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
}

.ns-field-req {
    margin-left: var(--space-1);
    color: var(--status-danger);
}

/* 固定宽度的动态读数，拖动滑块或切换档位时不牵动整行。 */
.ns-field-head__value {
    flex: none;
    width: 48px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-align: right;
}

.ns-field-head__count {
    flex: none;
    width: 60px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: var(--leading-ui);
    text-align: right;
}

.ns-field-head__count.is-error {
    color: var(--status-danger);
}

/* ---- 实时预览盒（固定高度，防止字号/行距调节推动页面） ---- */

.ns-preview {
    display: flex;
    flex-direction: column;
    height: 313px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    overflow: hidden;
}

.ns-preview__bar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: 30px;
    padding: 0 var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.ns-preview__title {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}

.ns-preview__readout {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
}

.ns-preview__chip {
    display: inline-block;
    width: 28px;
    text-align: right;
}

.ns-preview__chip--wide {
    width: 34px;
}

.ns-preview__ruler {
    display: flex;
    flex: none;
    justify-content: center;
    padding: var(--space-2) var(--space-4) 0;
}

.ns-preview__ruler-bar {
    height: 2px;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, var(--accent-main) 45%, transparent);
    transition: width var(--motion-move) var(--ease-layout);
}

.ns-preview__stage {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    margin: var(--space-2);
    padding: var(--space-3) var(--space-2) var(--space-5);
    border: var(--border-w) solid var(--divider);
    border-radius: max(2px, calc(var(--radius-control) - var(--space-1)));
    overflow: hidden;
    transition:
        background-color var(--motion-base) var(--ease-layout),
        color var(--motion-base) var(--ease-layout);
}

.ns-preview__stage--follow {
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.ns-preview__stage--paper {
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.ns-preview__stage--warm {
    background-color: color-mix(in srgb, var(--bg-panel) 88%, var(--status-warning));
    color: var(--text-main);
}

.ns-preview__stage--night {
    background-color: var(--text-main);
    color: var(--text-inverse);
}

/* 暗色站点下：paper 反为浅纸，night 保持深色，warm 保持暖暗纸。 */
:global(:root[data-nb-appearance="dark"]) .ns-preview__stage--paper {
    background-color: var(--text-main);
    color: var(--text-inverse);
}

:global(:root[data-nb-appearance="dark"]) .ns-preview__stage--night {
    background-color: var(--bg-main);
    color: var(--text-main);
}

:global(:root[data-nb-appearance="dark"]) .ns-preview__stage--warm {
    background-color: color-mix(in srgb, var(--bg-panel) 86%, var(--status-warning));
    color: var(--text-main);
}

.ns-preview__paper {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    height: 100%;
    margin-inline: auto;
    padding-inline: var(--space-2);
    border-inline: var(--border-w) dashed color-mix(in srgb, currentColor 14%, transparent);
    overflow: hidden;
    mask-image: linear-gradient(to bottom, currentColor 76%, transparent 100%);
    transition: width var(--motion-move) var(--ease-layout);
}

.ns-preview__chapter {
    flex: none;
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    opacity: 0.62;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-preview__text {
    margin: 0;
    font-family: var(--font-display);
    text-align: justify;
    overflow-wrap: break-word;
    transition:
        font-size var(--motion-fast) var(--ease-layout),
        line-height var(--motion-fast) var(--ease-layout);
}

.ns-preview__scroll-rail {
    position: absolute;
    top: var(--space-4);
    right: var(--space-2);
    bottom: var(--space-4);
    width: 3px;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, currentColor 12%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-preview__scroll-rail.is-visible {
    opacity: 1;
}

.ns-preview__scroll-thumb {
    display: block;
    width: 100%;
    height: 36%;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, currentColor 38%, transparent);
}

.ns-preview__page-num {
    position: absolute;
    right: var(--space-4);
    bottom: var(--space-2);
    font-size: var(--text-2xs);
    line-height: 1;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-preview__page-num.is-visible {
    opacity: 0.62;
}

/* ---- 作者公开主页组 ---- */

.ns-author-fields {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.ns-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--control-h-md);
    padding: 0 var(--space-5);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
}

.ns-switch-row__label {
    flex: 1 1 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--control-h-md);
    cursor: pointer;
}

.ns-textarea-fixed {
    resize: none;
}

.ns-url-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--control-h-md);
    padding-top: var(--space-1);
}

.ns-url-row__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.ns-url-row__value {
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

@container (max-width: 540px) {
    .ns-reading-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-preview {
        height: 196px;
    }

    .ns-url-row {
        grid-template-columns: minmax(0, 1fr) auto;
    }

    .ns-url-row__label {
        grid-column: 1 / -1;
    }
}

@media (prefers-reduced-transparency: reduce) {
    .ns-preview__paper {
        mask-image: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ns-preview__ruler-bar,
    .ns-preview__paper,
    .ns-preview__text {
        transition-duration: 0ms;
    }
}
</style>
