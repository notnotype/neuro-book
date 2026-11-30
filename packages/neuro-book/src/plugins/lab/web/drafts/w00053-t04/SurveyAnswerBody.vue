<script setup lang="ts">
/**
 * w00053 t04 第 2 版静态稿：作答的内容区（同名 .md），对话框与标签页两种外壳共用。
 * 作答一步：说明与带编号的题目；漏答时只标题干，原因在外壳的状态行。
 * 发送一步：先是“题目 → 你的答案”的对照，再是一字不改的请求体；勾“附上应用版本与环境”时两处同时多出环境。
 * 作答状态由本组件自己持有：外壳换步骤时本组件不卸载，答案留着。
 */
import {Button, Checkbox, CheckboxGroup, CodeBlock, RadioGroup, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {ANSWERS, ENVIRONMENT, SURVEY, previewBody, type SampleQuestion} from "./samples";

const props = withDefaults(defineProps<{
    step?: "answer" | "preview";
    filled?: boolean;
    invalid?: boolean;
    withEnvironment?: boolean;
}>(), {step: "answer", filled: false, invalid: false, withEnvironment: false});

const environment = ref(props.withEnvironment);
watch(() => props.withEnvironment, (value) => {
    environment.value = value;
});

const single = ref<Record<string, string | undefined>>({});
const multi = ref<Record<string, string[]>>({});
const rating = ref<Record<string, string>>({});
const text = ref<Record<string, string>>({});

function reset(): void {
    single.value = {};
    multi.value = {};
    rating.value = {};
    text.value = {};
    if (!props.filled) return;
    for (const question of SURVEY.questions) {
        const answer = ANSWERS[question.id];
        if (answer === undefined) continue;
        if (question.kind === "single") single.value[question.id] = String(answer);
        if (question.kind === "multi") multi.value[question.id] = answer as string[];
        if (question.kind === "rating") rating.value[question.id] = String(answer);
        if (question.kind === "text") text.value[question.id] = String(answer);
    }
}
reset();
watch(() => props.filled, reset);

function answered(question: SampleQuestion): boolean {
    if (question.kind === "single") return single.value[question.id] !== undefined;
    if (question.kind === "multi") return (multi.value[question.id] ?? []).length > 0;
    if (question.kind === "rating") return rating.value[question.id] !== undefined;
    return (text.value[question.id] ?? "").trim() !== "";
}
const missing = computed(() => props.invalid ? SURVEY.questions.filter((question) => question.required && !answered(question)).map((question) => question.id) : []);
defineExpose({missing});

/** 现在的作答，形状同请求体的 `answers`：没答的题不出现。 */
const live = computed(() => {
    const answers: Record<string, string | string[] | number> = {};
    for (const question of SURVEY.questions) {
        if (!answered(question)) continue;
        if (question.kind === "single") answers[question.id] = single.value[question.id]!;
        if (question.kind === "multi") answers[question.id] = multi.value[question.id]!;
        if (question.kind === "rating") answers[question.id] = Number(rating.value[question.id]);
        if (question.kind === "text") answers[question.id] = text.value[question.id]!;
    }
    return answers;
});

/** 对照表里给人读的答案：选项写标签，评分写“4 分”，没答写“没答”。 */
function readable(question: SampleQuestion): string {
    const answer = live.value[question.id];
    if (answer === undefined) return "没答";
    if (question.kind === "single") return question.options.find((option) => option.id === answer)?.label ?? String(answer);
    if (question.kind === "multi") return (answer as string[]).map((id) => question.options.find((option) => option.id === id)?.label ?? id).join("、");
    if (question.kind === "rating") return `${answer} 分`;
    return String(answer);
}

const RATING = ["1", "2", "3", "4", "5"].map((value) => ({value, label: value}));
const ENV_ROWS = [
    ["应用版本", ENVIRONMENT.appVersion],
    ["发行渠道", "正式版"],
    ["运行形态", "桌面版"],
    ["系统", "Windows"],
    ["界面语言", "简体中文"],
];
const lines = computed(() => previewBody(environment.value, live.value).split("\n").map((line) => ({text: line})));
</script>

<template>
    <div class="survey-body-draft" data-survey-answer-body>
        <template v-if="step === 'answer'">
            <p class="survey-body-draft__intro">{{ SURVEY.intro }}</p>
            <ol class="survey-body-draft__questions">
                <li v-for="(question, index) in SURVEY.questions" :key="question.id" class="survey-body-draft__question" :class="{'is-missing': missing.includes(question.id)}">
                    <div class="survey-body-draft__prompt">
                        <span class="survey-body-draft__index">{{ index + 1 }}</span>
                        <span>{{ question.prompt }}</span>
                        <span v-if="!question.required" class="survey-body-draft__optional">选答</span>
                    </div>
                    <RadioGroup v-if="question.kind === 'single'" v-model="single[question.id]" :options="question.options.map((o) => ({value: o.id, label: o.label}))" />
                    <template v-else-if="question.kind === 'multi'">
                        <CheckboxGroup v-model="multi[question.id]" :options="question.options.map((o) => ({value: o.id, label: o.label, disabled: (multi[question.id] ?? []).length >= question.maxChoices && !(multi[question.id] ?? []).includes(o.id)}))" />
                        <span class="survey-body-draft__hint">最多选 {{ question.maxChoices }} 项</span>
                    </template>
                    <div v-else-if="question.kind === 'rating'" class="survey-body-draft__rating">
                        <SegmentedControl :model-value="rating[question.id] ?? null" :options="RATING" :aria-label="question.prompt" full-width @update:model-value="rating[question.id] = String($event)" />
                        <div class="survey-body-draft__rating-ends"><span>{{ question.lowLabel }}</span><span>{{ question.highLabel }}</span></div>
                    </div>
                    <template v-else>
                        <Textarea v-model="text[question.id]" :rows="3" autosize :max-rows="8" :maxlength="question.maxLength" />
                        <div class="survey-body-draft__hint survey-body-draft__text-foot">
                            <span>不要写姓名、联系方式等能认出身份的信息</span>
                            <span class="survey-body-draft__count">{{ (text[question.id] ?? "").length }} / {{ question.maxLength }}</span>
                        </div>
                    </template>
                </li>
            </ol>
        </template>

        <template v-else>
            <dl class="survey-body-draft__summary">
                <template v-for="(question, index) in SURVEY.questions" :key="question.id">
                    <dt><span class="survey-body-draft__index">{{ index + 1 }}</span>{{ question.prompt }}</dt>
                    <dd :class="{'is-empty': live[question.id] === undefined}">{{ readable(question) }}</dd>
                </template>
                <template v-if="environment">
                    <template v-for="[name, value] in ENV_ROWS" :key="name">
                        <dt class="is-env">{{ name }}</dt>
                        <dd>{{ value }}</dd>
                    </template>
                </template>
            </dl>
            <Checkbox v-model="environment">附上应用版本与环境</Checkbox>
            <!-- 发到外面是按下“提交”之前要知道的后果，所以常驻写在这一步（设计语言“约束与后果”一类）。 -->
            <p class="survey-body-draft__where">
                <span>发给 NeuroBook 官方站，服务器在美国洛杉矶，问卷结束 180 天后删除。</span>
                <Button variant="ghost" size="sm">隐私政策</Button>
            </p>
            <div class="survey-body-draft__raw">
                <span class="survey-body-draft__raw-title">实际发送的内容</span>
                <CodeBlock :lines="lines" label="POST /feedback/v1/responses" />
            </div>
        </template>
    </div>
</template>

<style scoped>
.survey-body-draft {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    color: var(--text-main);
}

.survey-body-draft__intro {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-secondary);
}

/* 题与题之间 32，题内（题干到选项、选项之间）不超过 12：组内近、组间远。 */
.survey-body-draft__questions {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
}

.survey-body-draft__question {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.survey-body-draft__prompt {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    transition: color var(--motion-fast);
}

/* 漏答只标题干：编号与题干换成危险色，选项不描红。 */
.survey-body-draft__question.is-missing .survey-body-draft__prompt {
    color: var(--status-danger);
}

.survey-body-draft__index {
    min-width: 1.2em;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-body-draft__question.is-missing .survey-body-draft__index {
    color: inherit;
}

.survey-body-draft__optional {
    font-size: var(--text-xs);
    font-weight: normal;
    color: var(--text-muted);
}

.survey-body-draft__hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-body-draft__text-foot {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
}

.survey-body-draft__count {
    font-variant-numeric: tabular-nums;
}

.survey-body-draft__rating {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    width: 100%;
    max-width: 400px;
}

.survey-body-draft__rating-ends {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-body-draft__summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-3) var(--space-6);
    margin: 0;
    font-size: var(--text-sm);
}

.survey-body-draft__summary dt {
    display: flex;
    gap: var(--space-2);
    color: var(--text-secondary);
}

.survey-body-draft__summary dt.is-env {
    padding-left: calc(1.2em + var(--space-2));
}

.survey-body-draft__summary dd {
    margin: 0;
}

.survey-body-draft__summary dd.is-empty {
    color: var(--text-muted);
}

.survey-body-draft__where {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.survey-body-draft__raw {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.survey-body-draft__raw-title {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
</style>
