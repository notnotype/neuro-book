<script setup lang="ts">
/**
 * 出题页右栏的预览（同名 .md；计划 3.4“右栏预览”）：应用里作答对话框的样子，照应用插件的 `SurveyDialog`、`SurveyQuestion`、
 * `SurveyPreview` 另画一份。排列与提示用合同包的 `choiceColumns`、`multiHint`，两端的规则只有一份。
 */

import {choiceColumns, FEEDBACK_PATHS, multiHint, RATING} from "@notnotype/nb-site-feedback-contract/constants";
import type {Question, SurveyContent} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, Checkbox, CheckboxGroup, ChoiceGroup, CodeBlock, RadioGroup, Textarea} from "@notnotype/nb-ui/components";
import type {CodeBlockLine} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useAdminText} from "../text";

const props = defineProps<{
    survey: SurveyContent & {readonly id: string};
    step: "answer" | "send";
}>();

const t = useAdminText();

const RATING_OPTIONS = Array.from({length: RATING.max - RATING.min + 1}, (_, offset) => ({value: RATING.min + offset, label: String(RATING.min + offset)}));

function options(question: Question): {value: string; label: string}[] {
    return question.kind === "single" || question.kind === "multi" ? question.options.map((option) => ({value: option.id, label: option.label})) : [];
}

function columns(question: Question): 1 | 2 {
    return question.kind === "single" || question.kind === "multi" ? choiceColumns(question.options) : 1;
}

/**
 * 题干右端的提示：多选写上限（预览里什么都没选），别的选答题写“选答”。出题的人清空了“最多选几项”时（草稿里是 `NaN`）按没写处理，
 * 同别的题一样只看选答。
 */
function meta(question: Question): string {
    if (question.kind === "multi") {
        const hint = multiHint(question, 0);
        if (Number.isFinite(hint.max)) return t("admin.surveys.preview.dialog.multiLimit", {max: hint.max});
    }
    return question.required ? "" : t("admin.surveys.preview.dialog.optional");
}

/** 文字题右下的“0 / 上限”：清空了“最多几个字”时不画这一段。 */
function countText(question: Question): string {
    return question.kind === "text" && Number.isFinite(question.maxLength) ? t("admin.surveys.preview.dialog.count", {count: 0, max: question.maxLength}) : "";
}

const total = computed(() => props.survey.questions.length);

/** 将要发送的原文：没作答时只有问卷 id 与空的答案（应用组原文的写法是 `JSON.stringify`，这里排成缩进的多行）。 */
const rawLines = computed<CodeBlockLine[]>(() => JSON.stringify({surveyId: props.survey.id, answers: {}}, null, 2).split("\n").map((text) => ({text})));
</script>

<template>
    <div class="survey-preview" inert aria-hidden="true">
        <div class="survey-preview__head">
            <b class="survey-preview__title">{{ survey.title || t("admin.surveys.untitled") }}</b>
            <span class="survey-preview__step">{{ t("admin.surveys.preview.dialog.step", {step: step === "answer" ? 1 : 2, total: 2}) }}</span>
        </div>
        <div class="survey-preview__body">
            <Transition name="survey-preview-step" mode="out-in">
                <div v-if="step === 'answer'" key="answer">
                    <p v-if="survey.intro !== ''" class="survey-preview__intro">{{ survey.intro }}</p>
                    <ol class="survey-preview__questions">
                        <li v-for="(question, index) in survey.questions" :key="question.id" class="survey-preview__question">
                            <span class="survey-preview__index">{{ index + 1 }}</span>
                            <div class="survey-preview__prompt">
                                <span class="survey-preview__prompt-text">{{ question.prompt }}</span>
                                <span v-if="meta(question) !== ''" class="survey-preview__meta">{{ meta(question) }}</span>
                            </div>
                            <div class="survey-preview__control">
                                <RadioGroup v-if="question.kind === 'single'" variant="tile" size="sm" :columns="columns(question)" :options="options(question)" />
                                <CheckboxGroup v-else-if="question.kind === 'multi'" :model-value="[]" variant="tile" :columns="columns(question)" :options="options(question)" />
                                <template v-else-if="question.kind === 'rating'">
                                    <ChoiceGroup :model-value="null" size="md" full-width item-class="font-mono tabular-nums" :options="RATING_OPTIONS" />
                                    <div v-if="question.lowLabel !== '' || question.highLabel !== ''" class="survey-preview__ends">
                                        <span>{{ question.lowLabel }}</span>
                                        <span>{{ question.highLabel }}</span>
                                    </div>
                                </template>
                                <template v-else>
                                    <Textarea model-value="" :rows="3" />
                                    <div class="survey-preview__text-foot">
                                        <span>{{ t("admin.surveys.preview.dialog.identity") }}</span>
                                        <span v-if="countText(question) !== ''" class="survey-preview__count">{{ countText(question) }}</span>
                                    </div>
                                </template>
                            </div>
                        </li>
                    </ol>
                </div>
                <div v-else key="send" class="survey-preview__send">
                    <section class="survey-preview__block">
                        <h3 class="survey-preview__label">{{ t("admin.surveys.preview.dialog.summary") }}</h3>
                        <dl v-if="total > 0" class="survey-preview__summary">
                            <div v-for="(question, index) in survey.questions" :key="question.id" class="survey-preview__row">
                                <dt><span class="survey-preview__row-index">{{ index + 1 }}</span><span class="survey-preview__row-prompt">{{ question.prompt }}</span></dt>
                                <dd>{{ t("admin.surveys.preview.dialog.unanswered") }}</dd>
                            </div>
                        </dl>
                    </section>
                    <section class="survey-preview__env">
                        <Checkbox :model-value="false" :label="t('admin.surveys.preview.dialog.environment')" />
                    </section>
                    <p class="survey-preview__where">{{ t("admin.surveys.preview.dialog.where") }}</p>
                    <section class="survey-preview__block survey-preview__raw">
                        <h3 class="survey-preview__label">{{ t("admin.surveys.preview.dialog.raw") }}</h3>
                        <CodeBlock :lines="rawLines" :label="`POST ${FEEDBACK_PATHS.responses}`" />
                    </section>
                </div>
            </Transition>
        </div>
        <div class="survey-preview__foot">
            <span class="survey-preview__progress">{{ step === "answer" ? t("admin.surveys.preview.dialog.progress", {answered: 0, total}) : "" }}</span>
            <Button variant="secondary" size="sm">{{ step === "answer" ? t("admin.surveys.preview.dialog.close") : t("admin.surveys.preview.dialog.back") }}</Button>
            <Button variant="primary" size="sm">{{ step === "answer" ? t("admin.surveys.preview.dialog.next") : t("admin.surveys.preview.dialog.submit") }}</Button>
        </div>
    </div>
</template>

<style scoped>
/* 外框照应用里的作答对话框：圆角、细边、浮层阴影；身自己滚动（第 3 轮定稿右栏）。 */
.survey-preview {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    max-height: 760px;
    flex: 1;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-dialog, 12px);
    background: var(--dialog-surface, var(--bg-panel));
    box-shadow: var(--shadow-popover);
    color: var(--text-main);
}

.survey-preview__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 18px 20px 12px;
}

.survey-preview__title {
    min-width: 0;
    overflow-wrap: anywhere;
}

.survey-preview__step {
    flex: none;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-preview__body {
    flex: 1;
    min-height: 0;
    padding: 0 20px 16px;
    overflow-y: auto;
}

.survey-preview__intro {
    max-width: 34em;
    margin: 0 0 var(--space-6);
    font-size: var(--text-sm);
    line-height: 1.5;
    white-space: pre-wrap;
    color: var(--text-secondary);
}

/* 题与题之间 28，题内最大 10（第 2 轮定稿）。 */
.survey-preview__questions {
    display: flex;
    flex-direction: column;
    gap: 28px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.survey-preview__question {
    display: grid;
    grid-template-columns: 1.5em minmax(0, 1fr);
    column-gap: var(--space-2);
    row-gap: 10px;
}

.survey-preview__index {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    color: var(--text-muted);
}

.survey-preview__prompt {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-sm);
    line-height: 1.5;
}

.survey-preview__prompt-text {
    font-weight: var(--weight-medium);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.survey-preview__meta {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-preview__control {
    grid-column: 2;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.survey-preview__ends,
.survey-preview__text-foot {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-preview__count {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}

/* 发送一步：块与块之间 16，块内标签到内容 6（第 2 轮定稿）。 */
.survey-preview__send {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.survey-preview__block {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.survey-preview__label {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.survey-preview__summary {
    margin: 0;
    padding: 0 var(--space-4);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
}

.survey-preview__row {
    display: grid;
    grid-template-columns: minmax(0, 44fr) minmax(0, 56fr);
    gap: var(--space-4);
    padding: 10px 0;
    font-size: var(--text-sm);
    line-height: 1.5;
}

.survey-preview__row + .survey-preview__row {
    border-top: var(--border-w) solid var(--divider);
}

.survey-preview__row dt {
    display: flex;
    gap: var(--space-2);
    color: var(--text-secondary);
}

.survey-preview__row-index {
    flex-shrink: 0;
    min-width: 1em;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-preview__row-prompt {
    min-width: 0;
    overflow-wrap: anywhere;
}

.survey-preview__row dd {
    margin: 0;
    color: var(--text-muted);
}

.survey-preview__env {
    padding: 10px var(--space-4);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
}

.survey-preview__where {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
}

.survey-preview__raw :deep(.nb-code-block) {
    font-size: var(--text-2xs);
}

.survey-preview__raw :deep(.nb-code-block__scroll) {
    max-height: 168px;
}

.survey-preview__foot {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 12px 20px;
    border-top: var(--border-w) solid var(--divider);
}

.survey-preview__progress {
    flex: 1;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-preview-step-enter-active,
.survey-preview-step-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.survey-preview-step-enter-from,
.survey-preview-step-leave-to {
    opacity: 0;
}
</style>
