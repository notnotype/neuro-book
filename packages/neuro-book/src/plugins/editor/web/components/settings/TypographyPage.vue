<script setup lang="ts">
/** 设置窗口“外观”页的稿纸（同名 .md）：一段示例正文按真实的字体、字号与行距排在纸上，四项设置写在纸底虚掉的地方。 */
import {ChoiceGroup, Input, Slider} from "@notnotype/nb-ui/components";
import {computed, ref, shallowRef, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {MARKDOWN_FONT_SIZE_DEFAULT, MARKDOWN_FONT_SIZE_MAX, MARKDOWN_FONT_SIZE_MIN, MARKDOWN_LINE_HEIGHT_DEFAULT, MARKDOWN_LINE_HEIGHT_MAX, MARKDOWN_LINE_HEIGHT_MIN, markdownSettings} from "../../../shared/settings";
import {useEditorText} from "../../text";
import {PROSE_FONTS, proseFontOf} from "./prose-fonts";

defineOptions({name: "TypographyPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

type Write<T> = (value: T) => Promise<boolean>;

const text = useEditorText();
const {"markdown.fontFamily": fontFamily, "markdown.fontSize": fontSize, "markdown.lineHeight": lineHeight, "markdown.firstLineIndent": firstLineIndent} = markdownSettings;
const indent = computed(() => shownIn(props.settings, firstLineIndent, props.context.layer.value));

const family = computed(() => shownIn(props.settings, fontFamily, props.context.layer.value));
/** 滑块拖着的时候先给纸看，松手才写；写完（或没写成）丢掉。 */
const sizeDraft = shallowRef<number | null>(null);
const heightDraft = shallowRef<number | null>(null);
const size = computed(() => sizeDraft.value ?? shownIn(props.settings, fontSize, props.context.layer.value));
const height = computed(() => heightDraft.value ?? shownIn(props.settings, lineHeight, props.context.layer.value));
const paper = computed(() => ({
    "--paper-font-size": `${String(size.value)}px`,
    "--paper-line-height": String(height.value / 100),
    ...(family.value === "" ? {} : {"--paper-font": family.value}),
}));

const fontOptions = computed(() => PROSE_FONTS.map((font) => ({value: font.id, label: text(`settingsPages.typography.fonts.${font.id}`)})));
const pickFont = (id: unknown, write: Write<string>): void => void write(PROSE_FONTS.find((font) => font.id === id)?.stack ?? "");

/** 自己填的字体：不是上面几种时框里是它的原文。回车或离开才写；清空就回到跟随主题。 */
const custom = ref("");
watch(family, (value) => {
    custom.value = proseFontOf(value) === null ? value : "";
}, {immediate: true});
function commitCustom(write: Write<string>): void {
    const value = custom.value.trim();
    if (value === family.value || (value === "" && proseFontOf(family.value) !== null)) return;
    void write(value);
}

async function commit(draft: typeof sizeDraft, value: number | number[], write: Write<number>): Promise<void> {
    const mine = value as number;
    draft.value = mine;
    await write(mine);
    if (draft.value === mine) draft.value = null;
}
const commitSize = (value: number | number[], write: Write<number>): Promise<void> => commit(sizeDraft, value, write);
const commitHeight = (value: number | number[], write: Write<number>): Promise<void> => commit(heightDraft, value, write);

const SAMPLE = ["p1", "p2", "p3", "p4", "p5"] as const;
</script>

<template>
    <SettingsGroup bare>
        <div class="typography-page" data-typography-page>
            <div class="typography-page__text" :style="paper" aria-hidden="true" data-typography-preview :data-first-line-indent="indent ? '' : undefined">
                <p class="typography-page__title">{{ text("settingsPages.typography.sample.title") }}</p>
                <p v-for="key in SAMPLE" :key="key">{{ text(`settingsPages.typography.sample.${key}`) }}</p>
            </div>
            <div class="typography-page__mist" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            <div class="typography-page__dock">
                <SettingsFieldRow v-slot="row" class="typography-page__font" :context="context" :settings="settings" :setting="fontFamily" variant="cell">
                    <div class="typography-page__stack">
                        <ChoiceGroup
                            :model-value="proseFontOf(row.value)"
                            :options="fontOptions"
                            size="sm"
                            :aria-label="row.label"
                            :describedby="row.describedby"
                            :disabled="row.disabled"
                            data-typography-font
                            @update:model-value="(id) => pickFont(id, row.write)"
                        />
                        <Input
                            :id="row.id"
                            v-model="custom"
                            :placeholder="text('settingsPages.typography.customFont')"
                            :aria-label="text('settingsPages.typography.customFont')"
                            :aria-describedby="row.describedby"
                            :disabled="row.disabled"
                            data-typography-font-custom
                            @focusout="commitCustom(row.write)"
                            @keydown.enter="commitCustom(row.write)"
                        />
                    </div>
                </SettingsFieldRow>
                <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="fontSize" variant="cell">
                    <span class="typography-page__range" data-typography-size>
                        <Slider
                            :model-value="size"
                            :min="MARKDOWN_FONT_SIZE_MIN"
                            :max="MARKDOWN_FONT_SIZE_MAX"
                            :marks="[MARKDOWN_FONT_SIZE_DEFAULT]"
                            :aria-label="row.label"
                            :disabled="row.disabled"
                            @update:model-value="(value) => (sizeDraft = value as number)"
                            @value-commit="(value) => commitSize(value, row.write)"
                        />
                        <output>{{ size }}</output>
                    </span>
                </SettingsFieldRow>
                <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="lineHeight" variant="cell">
                    <span class="typography-page__range" data-typography-line-height>
                        <Slider
                            :model-value="height"
                            :min="MARKDOWN_LINE_HEIGHT_MIN"
                            :max="MARKDOWN_LINE_HEIGHT_MAX"
                            :step="5"
                            :marks="[MARKDOWN_LINE_HEIGHT_DEFAULT]"
                            :aria-label="row.label"
                            :disabled="row.disabled"
                            @update:model-value="(value) => (heightDraft = value as number)"
                            @value-commit="(value) => commitHeight(value, row.write)"
                        />
                        <output>{{ (height / 100).toFixed(2) }}</output>
                    </span>
                </SettingsFieldRow>
                <SettingsFieldRow class="typography-page__indent" :context="context" :settings="settings" :setting="firstLineIndent" variant="cell" data-typography-indent />
            </div>
        </div>
    </SettingsGroup>
</template>

<style scoped>
.typography-page {
    position: relative;
    height: 446px;
    overflow: clip;
    border-radius: inherit;
}

.typography-page__text {
    width: min(34em, 100% - 2 * var(--space-6));
    margin: 30px auto 0;
    color: var(--text-main);
    font-family: var(--paper-font, var(--font-prose, inherit));
    font-size: var(--paper-font-size);
    line-height: var(--paper-line-height);
    letter-spacing: 0.01em;
    user-select: none;
}

/* 段距与稿纸一致（`MarkdownControl.vue` 的 `--markdown-block-gap`），样张才和真机一个样子。 */
.typography-page__text p {
    margin: 0;
}

.typography-page__text p + p {
    margin-top: 0.8em;
}

.typography-page__text[data-first-line-indent] p + p {
    margin-top: 0.5em;
}

.typography-page__text[data-first-line-indent] p {
    text-indent: 2em;
}

.typography-page__text[data-first-line-indent] .typography-page__title,
.typography-page__text .typography-page__title {
    font-weight: var(--weight-strong);
    text-align: center;
    text-indent: 0;
}

/* 底下的字一层比一层糊，控件写在糊掉的地方，不另外加框。 */
.typography-page__mist {
    position: absolute;
    inset: auto 0 0;
    height: 266px;
    pointer-events: none;
}

.typography-page__mist i {
    position: absolute;
    inset: 0;
}

.typography-page__mist i:nth-child(1) {
    backdrop-filter: blur(1px);
    mask: linear-gradient(transparent 4%, currentColor 24%);
}

.typography-page__mist i:nth-child(2) {
    backdrop-filter: blur(3px);
    mask: linear-gradient(transparent 18%, currentColor 40%);
}

.typography-page__mist i:nth-child(3) {
    backdrop-filter: blur(8px);
    mask: linear-gradient(transparent 32%, currentColor 54%);
}

.typography-page__mist i:nth-child(4) {
    background: linear-gradient(transparent 8%, color-mix(in srgb, var(--panel-surface) 58%, transparent) 40%, color-mix(in srgb, var(--panel-surface) 93%, transparent) 60%, var(--panel-surface) 80%);
}

.typography-page__dock {
    position: absolute;
    inset: auto var(--space-7) var(--space-6);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px 48px;
}

.typography-page__font {
    grid-row: span 2;
}

/* 在行距正下方。 */
.typography-page__indent {
    grid-column: 2;
}

/* 标题对着第一行的字体选块，自己填的那一格在它下面，和右边的行距同一行。 */
.typography-page__font :deep(.settings-row__main) {
    align-items: flex-start;
}

.typography-page__font :deep(.settings-row__title) {
    min-height: 40px;
}

.typography-page__stack {
    display: grid;
    grid-auto-rows: minmax(40px, auto);
    align-items: center;
    gap: 12px;
}

.typography-page__range {
    display: flex;
    align-items: center;
    gap: var(--space-5);
}

.typography-page__range > :first-child {
    width: 150px;
}

.typography-page__range output {
    width: 2.4em;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    text-align: right;
}

/* 卡片是尺寸容器：窄了就一项一行，纸跟着长高，示例正文仍露出上面几行。 */
@container (max-width: 600px) {
    .typography-page {
        height: 570px;
    }

    .typography-page__mist {
        height: 390px;
    }

    .typography-page__dock {
        grid-template-columns: minmax(0, 1fr);
    }

    .typography-page__indent {
        grid-column: 1;
    }

    /* 窄屏下标题独立占行，避免修改后出现“还原”把字体选块挤换行。 */
    .typography-page__font :deep(.settings-row__main) {
        flex-wrap: wrap;
        gap: var(--space-2) var(--space-4);
    }

    .typography-page__font :deep(.settings-row__title) {
        min-height: 0;
    }

    .typography-page__font :deep(.settings-row__control),
    .typography-page__font :deep(.settings-row__field) {
        width: 100%;
        justify-content: flex-start;
        margin-left: 0;
    }

    .typography-page__stack {
        width: 100%;
    }
}
</style>
