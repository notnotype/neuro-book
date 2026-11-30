<script setup lang="ts">
/**
 * 作答对话框的发送一步（同名 .md；docs/specs/feedback/surveys.md 输出 8）：对照板、环境勾选块、去向、原文。原文由对话框组好传进来
 * （`../answers.ts` 的 `rawBodyOf`），这里只排版显示：显示的与提交时交出的是同一份。
 */
import {FEEDBACK_PATHS, RATING} from "@notnotype/nb-site-feedback-contract/constants";
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";
import {Checkbox, CodeBlock} from "@notnotype/nb-ui/components";
import type {CodeBlockLine} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import {answerOf} from "../answers";
import type {Draft} from "../answers";
import type {StoredSurvey} from "../../shared/contracts";
import {useFeedbackText} from "../text";

type Question = StoredSurvey["questions"][number];

const props = withDefaults(defineProps<{
    survey: StoredSurvey;
    draft: Draft;
    environment: Environment;
    /** 对话框组好的原文（紧凑写法）。 */
    rawBody: string;
    /** 停用勾选框（提交中）。 */
    disabled?: boolean;
}>(), {disabled: false});

/** 受控：附上应用版本与环境。 */
const withEnvironment = defineModel<boolean>("withEnvironment", {required: true});

const text = useFeedbackText();
const summaryId = useId();
const rawId = useId();

/** 对照板里给人读的答案；没答为 null（写淡色的“没答”）。 */
function readable(question: Question): string | null {
    const answer = answerOf(question, props.draft[question.id]);
    if (answer === undefined) return null;
    if (question.kind === "single" || question.kind === "multi") {
        const ids = typeof answer === "object" ? answer : [String(answer)];
        return ids.map((id) => question.options.find((option) => option.id === id)?.label ?? id).join(text("dialog.separator"));
    }
    if (question.kind === "rating") return text("dialog.rating", {value: Number(answer), max: RATING.max});
    return String(answer);
}

/** 环境的几项按 protocol 答卷表的先后；值写成给人读的说法，原文里是取值本身。 */
const environmentRows = computed(() => {
    const environment = props.environment;
    return [
        {name: "appVersion", label: text("environment.appVersion"), value: environment.appVersion},
        {name: "channel", label: text("environment.channel"), value: text(`environment.channels.${environment.channel}`)},
        {name: "form", label: text("environment.form"), value: text(`environment.forms.${environment.form}`)},
        {name: "os", label: text("environment.os"), value: text(`environment.oses.${environment.os}`)},
        {name: "locale", label: text("environment.locale"), value: text(`environment.locales.${environment.locale}`)},
    ];
});

/**
 * 原文排成缩进的多行；附上环境时环境那几行标为新增。原文是 `JSON.stringify` 组出来的，总能解析；`environment` 是最后一个键，
 * 从它那一行到倒数第二行（最后一行是外层的 `}`）。
 */
const rawLines = computed<CodeBlockLine[]>(() => {
    const lines = JSON.stringify(JSON.parse(props.rawBody), null, 2).split("\n");
    const start = lines.findIndex((line) => line.startsWith("  \"environment\""));
    return lines.map((line, index) => (start >= 0 && index >= start && index < lines.length - 1 ? {text: line, tone: "added"} : {text: line}));
});
</script>

<template>
    <div class="survey-preview">
        <section class="survey-preview__block" :aria-labelledby="summaryId">
            <h3 :id="summaryId" class="survey-preview__label">{{ text("dialog.summary") }}</h3>
            <dl class="survey-preview__summary" data-feedback-summary>
                <div v-for="(question, index) in survey.questions" :key="question.id" class="survey-preview__row" :data-feedback-summary-row="question.id">
                    <dt><span class="survey-preview__index">{{ index + 1 }}</span><span class="survey-preview__prompt">{{ question.prompt }}</span></dt>
                    <dd :class="{'is-empty': readable(question) === null}">{{ readable(question) ?? text("dialog.unanswered") }}</dd>
                </div>
            </dl>
        </section>

        <!-- 勾选框单独一块：勾上以后环境在它下面展开，勾选框自己不被顶走。 -->
        <section class="survey-preview__env" :class="{'is-on': withEnvironment}" data-feedback-env :data-open="withEnvironment ? '' : undefined">
            <Checkbox
                :model-value="withEnvironment"
                :label="text('dialog.environment')"
                :disabled="disabled"
                data-feedback-env-toggle
                @update:model-value="(next: boolean) => (withEnvironment = next)"
            />
            <div class="survey-preview__env-reveal" :inert="!withEnvironment">
                <dl class="survey-preview__env-grid">
                    <div v-for="row in environmentRows" :key="row.name" :data-feedback-summary-row="withEnvironment ? row.name : undefined">
                        <dt>{{ row.label }}</dt>
                        <dd>{{ row.value }}</dd>
                    </div>
                </dl>
            </div>
        </section>

        <!-- 发到外面是按下“提交”之前要知道的后果，常驻在原文上方。 -->
        <p class="survey-preview__where">{{ text("dialog.where") }}</p>

        <section class="survey-preview__block survey-preview__raw" :aria-labelledby="rawId">
            <h3 :id="rawId" class="survey-preview__label">{{ text("dialog.raw") }}</h3>
            <CodeBlock :lines="rawLines" :label="`POST ${FEEDBACK_PATHS.responses}`" data-feedback-raw />
        </section>
    </div>
</template>

<style scoped>
/* 块与块之间 16，块内标签到内容 6（第 2 轮定稿）。 */
.survey-preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    color: var(--text-main);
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

.survey-preview__index {
    flex-shrink: 0;
    min-width: 1em;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-preview__prompt {
    min-width: 0;
    overflow-wrap: anywhere;
}

.survey-preview__row dd {
    margin: 0;
    font-weight: var(--weight-medium);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.survey-preview__row dd.is-empty {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.survey-preview__env {
    padding: 10px var(--space-4);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
}

/* 勾上以后在勾选框下面展开：高度从 0 长到内容高，勾选框原地不动。高度用 `--motion-move`：减弱动效时主题把它置 0，高度直接换、
   只剩淡变（同对话框外框的退化）。 */
.survey-preview__env-reveal {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition: grid-template-rows var(--motion-move) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}

.survey-preview__env.is-on .survey-preview__env-reveal {
    grid-template-rows: 1fr;
    opacity: 1;
}

/* 放得下两列时两列；窄窗口与英文的长名放不下时一项一行，名与值都不被挤断。 */
.survey-preview__env-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16em, 1fr));
    gap: var(--space-1) var(--space-6);
    min-height: 0;
    margin: 0;
    padding-left: calc(18px + var(--space-2));
    overflow: hidden;
    font-size: var(--text-xs);
}

.survey-preview__env.is-on .survey-preview__env-grid {
    padding-top: var(--space-2);
}

.survey-preview__env-grid > div {
    display: flex;
    gap: var(--space-3);
    min-width: 0;
}

.survey-preview__env-grid dt {
    flex-shrink: 0;
    min-width: 4.5em;
    color: var(--text-muted);
}

.survey-preview__env-grid dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
}

.survey-preview__where {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
}

/* 原文：压低存在感（小一号、限高），但默认就在：勾选环境时要亲眼看见它跟着变。 */
.survey-preview__raw :deep(.nb-code-block) {
    font-size: var(--text-2xs);
}

.survey-preview__raw :deep(.nb-code-block__scroll) {
    max-height: 168px;
}
</style>
