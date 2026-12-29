<script setup lang="ts">
/**
 * 作答对话框里的一道题（同名 .md；docs/specs/feedback/surveys.md 输出 7）。漏答什么时候标出由对话框决定（`missing`）；文字超出
 * 上限、含不能发送的字符边打边判，规则取合同包（`../answers.ts` 的 `problemOf`）。
 */
import {choiceColumns, codePointLength, multiHint, RATING} from "@notnotype/nb-site-feedback-contract/constants";
import type {Answer} from "@notnotype/nb-site-feedback-contract/constants";
import {CheckboxGroup, ChoiceGroup, RadioGroup, Textarea} from "@notnotype/nb-ui/components";
import type {ChoiceGroupValue} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import {problemOf} from "../answers";
import type {StoredSurvey} from "../../shared/contracts";
import {useFeedbackText} from "../text";

type Question = StoredSurvey["questions"][number];

const props = withDefaults(defineProps<{
    question: Question;
    /** 题号，从 1 起。 */
    index: number;
    /** 标出漏答（对话框在“下一步”被拦下之后、这题还没答时给 true）。 */
    missing: boolean;
    /** 停用全部控件（提交中）。 */
    disabled?: boolean;
}>(), {disabled: false});

/** 这一题的答案；没答为 null（受控：Lab 的场景输入是 JSON，写不出 undefined）。 */
const value = defineModel<Answer | null>("value", {required: true});

const text = useFeedbackText();
const promptId = useId();
const endsId = useId();
const identityId = useId();
const countId = useId();
const problemId = useId();

/** 题干右端的提示：多选写上限或“已选 n / 上限”，别的选答题写“选答”。 */
const meta = computed(() => {
    const question = props.question;
    if (question.kind === "multi") {
        const hint = multiHint(question, chosen.value.length);
        return hint.kind === "limit" ? text("dialog.multiLimit", {max: hint.max}) : text("dialog.multiChosen", {chosen: hint.chosen, max: hint.max});
    }
    return question.required ? "" : text("dialog.optional");
});

const options = computed(() => (props.question.kind === "single" || props.question.kind === "multi" ? props.question.options : []));
const columns = computed(() => choiceColumns(options.value));

const single = computed(() => (typeof value.value === "string" ? value.value : undefined));
const chosen = computed<readonly string[]>(() => (Array.isArray(value.value) ? value.value : []));
/** 多选选满上限后，没选的那些停用。 */
const multiOptions = computed(() => {
    const max = props.question.kind === "multi" ? props.question.maxChoices : 0;
    const full = chosen.value.length >= max;
    return options.value.map((option) => ({value: option.id, label: option.label, disabled: full && !chosen.value.includes(option.id)}));
});
/** 多选的答案按题里选项的先后排，不按点选的先后：同样的选择得出同样的原文。 */
function choose(next: string[]): void {
    value.value = options.value.filter((option) => next.includes(option.id)).map((option) => option.id);
}

const RATING_OPTIONS = Array.from({length: RATING.max - RATING.min + 1}, (_, offset) => ({value: RATING.min + offset, label: String(RATING.min + offset)}));
const rating = computed<ChoiceGroupValue>(() => (typeof value.value === "number" ? value.value : null));
function rate(next: ChoiceGroupValue): void {
    if (typeof next === "number") value.value = next;
}
/** 评分两端的说明词；两端都是空串时没有这一行。 */
const ends = computed(() => (props.question.kind === "rating" && (props.question.lowLabel !== "" || props.question.highLabel !== "") ? {low: props.question.lowLabel, high: props.question.highLabel} : null));

const written = computed(() => (typeof value.value === "string" ? value.value : ""));
const count = computed(() => codePointLength(written.value));
/** 文字题此刻的问题（超出、不能发送的字符）；漏答不在这里画。 */
const textProblem = computed(() => {
    const problem = props.question.kind === "text" ? problemOf(props.question, value.value ?? undefined) : null;
    return problem === null || problem.kind === "required" ? null : problem;
});
const problemText = computed(() => {
    const problem = textProblem.value;
    if (problem === null) return "";
    return problem.kind === "too-long" ? text("dialog.over", {count: problem.over}) : text("dialog.badChars");
});
// 原因与“不要写姓名……”在同一格里换着显示（见模板），说明也跟着换：藏起来的那句不念。
const textDescribedby = computed(() => [textProblem.value === null ? identityId : problemId, countId].join(" "));

/**
 * 必答告诉读屏：单选、评分、文字题经控件的 `required`；复选组的根是 `role="group"`，不能带 `aria-required`，在组的名字里接一段
 * 视觉隐藏的“必答”。
 */
const requiredId = useId();
const multiLabelledby = computed(() => (props.question.required ? `${promptId} ${requiredId}` : promptId));
</script>

<template>
    <li class="survey-question" :class="{'is-missing': missing}" :data-feedback-question="question.id" :data-missing="missing ? '' : undefined">
        <span class="survey-question__index" aria-hidden="true">{{ index }}</span>
        <div class="survey-question__prompt">
            <span :id="promptId" class="survey-question__prompt-text">{{ question.prompt }}</span>
            <span v-if="question.kind === 'multi' && question.required" :id="requiredId" class="sr-only">{{ text("dialog.required") }}</span>
            <!-- 题干右端：平时是提示（选答、多选的上限），漏答时原地换成带图标的“必答”，漏答不只靠颜色。读屏从组上的 aria-invalid 与
                 必答得知，这里不再念一遍。 -->
            <Transition name="survey-question-fade" mode="out-in">
                <span v-if="missing" key="missing" class="survey-question__missing" aria-hidden="true">
                    <span class="i-lucide-circle-alert survey-question__missing-icon" />{{ text("dialog.required") }}
                </span>
                <span v-else-if="meta !== ''" key="meta" class="survey-question__meta">{{ meta }}</span>
            </Transition>
        </div>
        <div class="survey-question__control">
            <RadioGroup
                v-if="question.kind === 'single'"
                :model-value="single"
                variant="tile"
                size="sm"
                :columns="columns"
                :options="options.map((option) => ({value: option.id, label: option.label}))"
                :required="question.required"
                :invalid="missing"
                :disabled="disabled"
                :aria-labelledby="promptId"
                @update:model-value="(next: string) => (value = next)"
            />
            <CheckboxGroup
                v-else-if="question.kind === 'multi'"
                :model-value="[...chosen]"
                variant="tile"
                :columns="columns"
                :options="multiOptions"
                :invalid="missing"
                :disabled="disabled"
                :aria-labelledby="multiLabelledby"
                @update:model-value="choose"
            />
            <template v-else-if="question.kind === 'rating'">
                <ChoiceGroup
                    :model-value="rating"
                    size="md"
                    full-width
                    item-class="font-mono tabular-nums"
                    :options="RATING_OPTIONS"
                    :required="question.required"
                    :invalid="missing"
                    :disabled="disabled"
                    :describedby="ends === null ? undefined : endsId"
                    :aria-labelledby="promptId"
                    @update:model-value="rate"
                />
                <div v-if="ends !== null" :id="endsId" class="survey-question__ends">
                    <span>{{ ends.low }}</span>
                    <span>{{ ends.high }}</span>
                </div>
            </template>
            <template v-else>
                <Textarea
                    :model-value="written"
                    :rows="3"
                    autosize
                    :max-rows="7"
                    :required="question.required"
                    :invalid="missing || textProblem !== null"
                    :disabled="disabled"
                    :aria-labelledby="promptId"
                    :aria-describedby="textDescribedby"
                    @update:model-value="(next: string) => (value = next)"
                />
                <!-- 超出与不能发送的原因放进“不要写姓名……”那一格、原地换着显示，不另起一行推动下面的题
                     （ui-development-spec 第 3 节第 4 条）。那一句一直占着位置，格子高度不随原因出现消失而变。 -->
                <div class="survey-question__text-foot">
                    <span class="survey-question__note">
                        <span :id="identityId" class="survey-question__identity" :class="{'is-hidden': textProblem !== null}">{{ text("dialog.identity") }}</span>
                        <Transition name="survey-question-fade">
                            <span v-if="textProblem !== null" :id="problemId" class="survey-question__problem" data-feedback-text-problem>{{ problemText }}</span>
                        </Transition>
                    </span>
                    <span
                        :id="countId"
                        class="survey-question__count"
                        :class="{'is-over': textProblem !== null}"
                        data-feedback-count
                        :data-over="textProblem === null ? undefined : ''"
                    >{{ text("dialog.count", {count, max: question.maxLength}) }}</span>
                </div>
            </template>
        </div>
    </li>
</template>

<style scoped>
/* 题号单独一列，题干与控件对齐同一条竖线（第 2 轮定稿）。 */
.survey-question {
    display: grid;
    grid-template-columns: 1.5em minmax(0, 1fr);
    column-gap: var(--space-2);
    row-gap: 10px;
}

.survey-question__index {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.survey-question__prompt {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-sm);
    line-height: 1.5;
}

.survey-question__prompt-text {
    font-weight: var(--weight-medium);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    transition: color var(--motion-fast);
}

/* 漏答只标题号与题干，选项不描红（组上的 aria-invalid 由控件自己画）。 */
.survey-question.is-missing .survey-question__prompt-text,
.survey-question.is-missing .survey-question__index {
    color: var(--status-danger);
}

.survey-question__meta {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-question__missing {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.survey-question__missing-icon {
    width: 12px;
    height: 12px;
}

.survey-question__control {
    grid-column: 2;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.survey-question__ends {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    margin-top: 2px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-question__text-foot {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-question__count {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast);
}

.survey-question__count.is-over {
    color: var(--status-danger);
}

/* 两句叠在同一格：格子按较高的那句撑开，换着显示时下面的题不动。 */
.survey-question__note {
    display: grid;
    min-width: 0;
}

.survey-question__note > * {
    grid-area: 1 / 1;
}

.survey-question__identity {
    transition: opacity var(--motion-fast), visibility var(--motion-fast);
}

.survey-question__identity.is-hidden {
    visibility: hidden;
    opacity: 0;
}

.survey-question__problem {
    color: var(--status-danger);
}

.survey-question-fade-enter-active,
.survey-question-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-question-fade-enter-from,
.survey-question-fade-leave-to {
    opacity: 0;
}
</style>
