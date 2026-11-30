<script setup lang="ts">
/**
 * w00053 t04 第 2 轮静态稿：作答对话框的内容（同名 .md）。结构同第 1 轮，视觉重做：
 * 题号单独一列、题干与控件对齐同一条竖线；单选、多选画成整块可点的选项框（短选项排两列）；
 * 评分是五个等宽按键；发送一步先是浅底的对照板，再是单独一块的“附上应用版本与环境”（勾上后在它下面展开），
 * 最后是限高、压低存在感的原文。
 * 选项框与评分键直接套在 nb-ui 的 RadioGroup、CheckboxGroup 上改外观：实现时作为这两个组件的一种外观加进 nb-ui，
 * 不在业务里另写一套假控件。
 */
import {Checkbox, CheckboxGroup, CodeBlock, RadioGroup, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {ANSWERS, ENVIRONMENT, SURVEY, previewBody, type SampleQuestion, type SampleSurvey} from "./samples";

const props = withDefaults(defineProps<{
    /** 要画的问卷；缺省是样本问卷。官方站出题页的实时预览传正在编辑的那一份。 */
    survey?: SampleSurvey;
    step?: "answer" | "preview";
    filled?: boolean;
    invalid?: boolean;
    withEnvironment?: boolean;
}>(), {survey: () => SURVEY, step: "answer", filled: false, invalid: false, withEnvironment: false});

const environment = ref(props.withEnvironment);
watch(() => props.withEnvironment, (value) => {
    environment.value = value;
});

const single = ref<Record<string, string | undefined>>({});
const multi = ref<Record<string, string[]>>({});
const rating = ref<Record<string, string | undefined>>({});
const text = ref<Record<string, string>>({});

function reset(): void {
    single.value = {};
    multi.value = {};
    rating.value = {};
    text.value = {};
    if (!props.filled) return;
    for (const question of props.survey.questions) {
        const answer = ANSWERS[question.id];
        if (answer === undefined) continue;
        if (question.kind === "single") single.value[question.id] = String(answer);
        if (question.kind === "multi") multi.value[question.id] = [...answer as string[]];
        if (question.kind === "rating") rating.value[question.id] = String(answer);
        if (question.kind === "text") text.value[question.id] = String(answer);
    }
}
reset();
watch(() => props.filled, reset);
// 漏答的场景预先答好第 1 题：只把真正没答的题标出来。
watch(() => props.invalid, (invalid) => {
    if (invalid && !props.filled) single.value.genre = "long";
}, {immediate: true});

function answered(question: SampleQuestion): boolean {
    if (question.kind === "single") return single.value[question.id] !== undefined;
    if (question.kind === "multi") return (multi.value[question.id] ?? []).length > 0;
    if (question.kind === "rating") return rating.value[question.id] !== undefined;
    return (text.value[question.id] ?? "").trim() !== "";
}
const answeredCount = computed(() => props.survey.questions.filter(answered).length);
const missing = computed(() => props.invalid ? props.survey.questions.filter((question) => question.required && !answered(question)).map((question) => question.id) : []);
defineExpose({missing, answeredCount});

/** 现在的作答，形状同请求体的 `answers`：没答的题不出现。 */
const live = computed(() => {
    const answers: Record<string, string | string[] | number> = {};
    for (const question of props.survey.questions) {
        if (!answered(question)) continue;
        if (question.kind === "single") answers[question.id] = single.value[question.id]!;
        if (question.kind === "multi") answers[question.id] = multi.value[question.id]!;
        if (question.kind === "rating") answers[question.id] = Number(rating.value[question.id]);
        if (question.kind === "text") answers[question.id] = text.value[question.id]!;
    }
    return answers;
});

/** 对照板里给人读的答案：选项写标签，评分写“4 / 5”，没答写“没答”。 */
function readable(question: SampleQuestion): string {
    const answer = live.value[question.id];
    if (answer === undefined) return "没答";
    if (question.kind === "single") return question.options.find((option) => option.id === answer)?.label ?? String(answer);
    if (question.kind === "multi") return (answer as string[]).map((id) => question.options.find((option) => option.id === id)?.label ?? id).join("、");
    if (question.kind === "rating") return `${answer} / 5`;
    return String(answer);
}

/** 选项都短（不超过 8 个字）且至少 4 个时排两列，免得右边空一大片。 */
function twoColumns(options: {label: string}[]): boolean {
    return options.length >= 4 && options.every((option) => option.label.length <= 8);
}

/** 多选题干右端：没选时写上限，选了以后写“已选 n / 上限”。 */
function multiMeta(question: Extract<SampleQuestion, {kind: "multi"}>): string {
    const count = (multi.value[question.id] ?? []).length;
    return count === 0 ? `最多选 ${question.maxChoices} 项` : `已选 ${count} / ${question.maxChoices}`;
}

const RATING = ["1", "2", "3", "4", "5"].map((value) => ({value, label: value}));
const ENV_ROWS = [
    ["应用版本", ENVIRONMENT.appVersion],
    ["发行渠道", "正式版"],
    ["运行形态", "桌面版"],
    ["系统", "Windows"],
    ["界面语言", "简体中文"],
];

/** 原文逐行；勾上环境时，环境那几行按“新增”标出，看得出勾选多发了什么。 */
const lines = computed(() => {
    const all = previewBody(environment.value, live.value).split("\n");
    const start = all.findIndex((line) => line.startsWith("  \"environment\""));
    return all.map((line, index) => ({
        text: line,
        tone: start >= 0 && index >= start && index < all.length - 1 ? "added" as const : undefined,
    }));
});
</script>

<template>
    <div class="survey-r2" data-survey-r2-body>
        <Transition name="survey-r2-step" mode="out-in">
            <div v-if="step === 'answer'" key="answer" class="survey-r2__answer">
                <p class="survey-r2__intro">{{ survey.intro }}</p>
                <ol class="survey-r2__questions">
                    <li
                        v-for="(question, index) in survey.questions"
                        :key="question.id"
                        class="survey-r2__question"
                        :class="{'is-missing': missing.includes(question.id)}"
                        :data-survey-question="question.id"
                    >
                        <span class="survey-r2__index">{{ index + 1 }}</span>
                        <div class="survey-r2__prompt">
                            <span class="survey-r2__prompt-text">{{ question.prompt }}</span>
                            <span v-if="question.kind === 'multi'" class="survey-r2__meta">{{ multiMeta(question) }}</span>
                            <span v-else-if="!question.required" class="survey-r2__meta">选答</span>
                        </div>
                        <div class="survey-r2__control">
                            <RadioGroup
                                v-if="question.kind === 'single'"
                                v-model="single[question.id]"
                                size="sm"
                                class="survey-r2__choices"
                                :class="{'is-grid': twoColumns(question.options)}"
                                :options="question.options.map((o) => ({value: o.id, label: o.label}))"
                            />
                            <CheckboxGroup
                                v-else-if="question.kind === 'multi'"
                                v-model="multi[question.id]"
                                class="survey-r2__choices"
                                :class="{'is-grid': twoColumns(question.options)}"
                                :options="question.options.map((o) => ({value: o.id, label: o.label, disabled: (multi[question.id] ?? []).length >= question.maxChoices && !(multi[question.id] ?? []).includes(o.id)}))"
                            />
                            <div v-else-if="question.kind === 'rating'" class="survey-r2__rating">
                                <RadioGroup
                                    v-model="rating[question.id]"
                                    orientation="horizontal"
                                    size="sm"
                                    class="survey-r2__choices is-rating"
                                    :options="RATING"
                                />
                                <div class="survey-r2__rating-ends"><span>{{ question.lowLabel }}</span><span>{{ question.highLabel }}</span></div>
                            </div>
                            <template v-else>
                                <Textarea v-model="text[question.id]" :rows="3" autosize :max-rows="7" :maxlength="question.maxLength" />
                                <div class="survey-r2__text-foot">
                                    <span>不要写姓名、联系方式等能认出身份的信息</span>
                                    <span class="survey-r2__count">{{ (text[question.id] ?? "").length }} / {{ question.maxLength }}</span>
                                </div>
                            </template>
                        </div>
                    </li>
                </ol>
            </div>

            <div v-else key="preview" class="survey-r2__preview">
                <section class="survey-r2__block" aria-labelledby="survey-r2-summary">
                    <h3 id="survey-r2-summary" class="survey-r2__label">题目与你的答案</h3>
                    <dl class="survey-r2__summary">
                        <div v-for="(question, index) in survey.questions" :key="question.id" class="survey-r2__row">
                            <dt><span class="survey-r2__index">{{ index + 1 }}</span>{{ question.prompt }}</dt>
                            <dd :class="{'is-empty': live[question.id] === undefined}">{{ readable(question) }}</dd>
                        </div>
                    </dl>
                </section>

                <!-- 勾选框单独一块：勾上以后环境在它下面展开，勾选框自己不被顶走。 -->
                <section class="survey-r2__env" :class="{'is-on': environment}">
                    <Checkbox v-model="environment" class="survey-r2__env-toggle">附上应用版本与环境</Checkbox>
                    <div class="survey-r2__env-reveal">
                        <dl class="survey-r2__env-grid">
                            <div v-for="[name, value] in ENV_ROWS" :key="name">
                                <dt>{{ name }}</dt>
                                <dd>{{ value }}</dd>
                            </div>
                        </dl>
                    </div>
                </section>

                <!-- 发到外面是按下“提交”之前要知道的后果（设计语言“约束与后果”一类），常驻在原文上方。 -->
                <p class="survey-r2__where">
                    发给 NeuroBook 官方站，服务器在美国洛杉矶，问卷结束 180 天后删除。<a href="#" class="survey-r2__link" @click.prevent>隐私政策<span class="i-lucide-arrow-up-right" aria-hidden="true" /></a>
                </p>

                <section class="survey-r2__block survey-r2__raw" aria-labelledby="survey-r2-raw">
                    <h3 id="survey-r2-raw" class="survey-r2__label">将要发送的原文</h3>
                    <CodeBlock :lines="lines" label="POST /feedback/v1/responses" />
                </section>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.survey-r2 {
    color: var(--text-main);
}

.survey-r2__answer,
.survey-r2__preview {
    display: flex;
    flex-direction: column;
}

/* 换步：外框不动，内容横向挪一小段并淡变；减少动态效果时只剩淡变。 */
.survey-r2-step-enter-active,
.survey-r2-step-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.survey-r2-step-enter-from {
    opacity: 0;
    transform: translateX(12px);
}

.survey-r2-step-leave-to {
    opacity: 0;
    transform: translateX(-12px);
}

@media (prefers-reduced-motion: reduce) {
    .survey-r2-step-enter-from,
    .survey-r2-step-leave-to {
        transform: none;
    }
}

.survey-r2__intro {
    max-width: 34em;
    margin: 0 0 var(--space-6);
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-secondary);
}

/* 题与题之间 28，题内最大 10：组内最大的 2 倍不超过组间。 */
.survey-r2__questions {
    display: flex;
    flex-direction: column;
    gap: 28px;
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 题号单独一列，题干与控件对齐同一条竖线。 */
.survey-r2__question {
    display: grid;
    grid-template-columns: 1.5em minmax(0, 1fr);
    column-gap: var(--space-2);
    row-gap: 10px;
}

.survey-r2__index {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.survey-r2__prompt {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-sm);
    line-height: 1.5;
}

.survey-r2__prompt-text {
    font-weight: var(--weight-medium);
    transition: color var(--motion-fast);
}

/* 漏答只标题号与题干，选项不描红。 */
.survey-r2__question.is-missing .survey-r2__prompt-text,
.survey-r2__question.is-missing .survey-r2__index {
    color: var(--status-danger);
}

.survey-r2__meta {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-r2__control {
    grid-column: 2;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

/* 选项框：整块可点。选中是强调色描边加一层很淡的强调色底（强调色只表“选中”）。 */
.survey-r2__choices {
    gap: 6px !important;
}

.survey-r2__choices.is-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: var(--space-2) !important;
}

.survey-r2__choices:deep(> label),
.survey-r2__choices:deep(> div) {
    box-sizing: border-box;
    align-items: center;
    min-height: 38px;
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-menu);
    background: var(--bg-panel);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.survey-r2__choices:deep(> div > *) {
    flex: 1;
}

.survey-r2__choices:deep(> label:hover),
.survey-r2__choices:deep(> div:hover) {
    background: var(--bg-hover);
}

.survey-r2__choices:deep(> label:has([data-state="checked"])),
.survey-r2__choices:deep(> div:has([data-state="checked"])) {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
}

/* 评分：五个等宽按键铺满一行；圆钮藏起来（仍可聚焦），按键自己画焦点与选中。 */
.survey-r2__rating {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.survey-r2__choices.is-rating {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    column-gap: var(--space-2) !important;
}

.survey-r2__choices.is-rating:deep(> label) {
    justify-content: center;
    min-height: 40px;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
}

.survey-r2__choices.is-rating:deep(> label button[role="radio"]) {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
}

.survey-r2__choices.is-rating:deep(> label > div) {
    flex: none;
}

.survey-r2__choices.is-rating:deep(> label:has(:focus-visible)) {
    box-shadow: var(--focus-ring);
}

.survey-r2__choices.is-rating:deep(> label:has([data-state="checked"]) span) {
    color: var(--accent-main);
    font-weight: var(--weight-strong);
}

.survey-r2__rating-ends {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-r2__text-foot {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-r2__count {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}

/* 发送一步：块与块之间 16，块内标签到内容 6。 */
.survey-r2__preview {
    gap: var(--space-4);
}

.survey-r2__block {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.survey-r2__label {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.survey-r2__summary {
    margin: 0;
    padding: 0 var(--space-4);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
}

.survey-r2__row {
    display: grid;
    grid-template-columns: minmax(0, 44fr) minmax(0, 56fr);
    gap: var(--space-4);
    padding: 10px 0;
    font-size: var(--text-sm);
    line-height: 1.5;
}

.survey-r2__row + .survey-r2__row {
    border-top: var(--border-w) solid var(--divider);
}

.survey-r2__row dt {
    display: flex;
    gap: var(--space-2);
    color: var(--text-secondary);
}

.survey-r2__row dt .survey-r2__index {
    min-width: 1em;
}

.survey-r2__row dd {
    margin: 0;
    font-weight: var(--weight-medium);
}

.survey-r2__row dd.is-empty {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.survey-r2__env {
    padding: 10px var(--space-4);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
}

/* 勾上以后在勾选框下面展开：高度从 0 长到内容高，勾选框原地不动。 */
.survey-r2__env-reveal {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition: grid-template-rows var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}

.survey-r2__env.is-on .survey-r2__env-reveal {
    grid-template-rows: 1fr;
    opacity: 1;
}

.survey-r2__env-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-1) var(--space-6);
    min-height: 0;
    margin: 0;
    padding-left: calc(16px + var(--space-2));
    overflow: hidden;
    font-size: var(--text-xs);
}

.survey-r2__env.is-on .survey-r2__env-grid {
    padding-top: var(--space-2);
}

.survey-r2__env-grid > div {
    display: flex;
    gap: var(--space-3);
}

.survey-r2__env-grid dt {
    min-width: 4.5em;
    color: var(--text-muted);
}

.survey-r2__env-grid dd {
    margin: 0;
}

.survey-r2__where {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
}

.survey-r2__link {
    display: inline-flex;
    align-items: center;
    margin-left: var(--space-1);
    border-radius: 2px;
    color: var(--accent-main);
    text-decoration: underline;
    text-underline-offset: 3px;
}

.survey-r2__link span {
    width: 12px;
    height: 12px;
}

/* 原文：压低存在感（小一号、限高），但默认就在：勾选环境时要亲眼看见它跟着变。 */
.survey-r2__raw :deep(.nb-code-block) {
    font-size: var(--text-2xs);
}

.survey-r2__raw :deep(.nb-code-block__scroll) {
    max-height: 168px;
}
</style>
