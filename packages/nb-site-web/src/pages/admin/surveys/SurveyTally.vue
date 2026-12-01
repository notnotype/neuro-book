<script setup lang="ts">
/**
 * 结果页里一道题的汇总卡（同名 .md；第 3 轮定稿）。分母是这道题的作答份数（汇总的 `answered`）。
 */

import {RATING} from "@notnotype/nb-site-feedback-contract/constants";
import type {Question} from "@notnotype/nb-site-feedback-contract/constants";
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {locale} from "../../../locale";
import {useAdminText} from "../text";

const props = withDefaults(defineProps<{
    question: Question;
    index: number;
    result?: {readonly answered: number; readonly counts: Readonly<Record<string, number>>};
    responsesAvailable: boolean;
}>(), {result: undefined});

const emit = defineEmits<{
    (event: "view-responses"): void;
}>();

const t = useAdminText();
const numbers = computed(() => new Intl.NumberFormat(locale.value));
const percents = computed(() => new Intl.NumberFormat(locale.value, {style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1}));

const answered = computed(() => props.result?.answered ?? 0);

interface Row {
    readonly key: string;
    readonly label: string;
    readonly count: number;
    readonly end?: string;
}

/** 分布的行：选择题按选项的先后；评分从 5 到 1，两端带说明词。 */
const rows = computed<Row[]>(() => {
    const question = props.question;
    const counts = props.result?.counts ?? {};
    const countOf = (key: string): number => (Object.hasOwn(counts, key) ? (counts[key] ?? 0) : 0);
    if (question.kind === "single" || question.kind === "multi") return question.options.map((option) => ({key: option.id, label: option.label, count: countOf(option.id)}));
    if (question.kind === "rating") {
        return Array.from({length: RATING.max - RATING.min + 1}, (_, offset) => RATING.max - offset).map((score) => ({
            key: String(score),
            label: String(score),
            count: countOf(String(score)),
            ...(score === RATING.max && question.highLabel !== "" ? {end: question.highLabel} : {}),
            ...(score === RATING.min && question.lowLabel !== "" ? {end: question.lowLabel} : {}),
        }));
    }
    return [];
});

/** 评分的均分，一位小数；没人答时没有。 */
const average = computed(() => {
    if (props.question.kind !== "rating" || answered.value === 0) return undefined;
    const sum = rows.value.reduce((total, row) => total + Number(row.key) * row.count, 0);
    return new Intl.NumberFormat(locale.value, {minimumFractionDigits: 1, maximumFractionDigits: 1}).format(sum / answered.value);
});

const share = (count: number): number => (answered.value === 0 ? 0 : count / answered.value);

/** 一行的全文（悬停提示）：标签那一列放不下时截断加省略号，全文在这里，前面相同的两个选项也分得开。 */
const fullLabel = (row: Row): string => (row.end === undefined ? row.label : `${row.label} ${row.end}`);
</script>

<template>
    <section class="tally" :data-kind="question.kind" :data-survey-tally="question.id">
        <header class="tally__head">
            <span class="tally__index">{{ index + 1 }}</span>
            <h2>{{ question.prompt }}</h2>
            <span class="tally__kind">{{ t(`admin.surveys.results.kinds.${question.kind}`) }}{{ question.required ? "" : t("admin.surveys.results.optional") }}</span>
            <span class="tally__meta">
                <template v-if="average !== undefined">{{ t("admin.surveys.results.average", {value: average}) }}</template>{{ t("admin.surveys.results.answered", {count: numbers.format(answered)}) }}
            </span>
        </header>
        <div v-if="question.kind === 'text'" class="tally__text">
            <span>{{ t("admin.surveys.results.textNote") }}</span>
            <Button v-if="responsesAvailable" variant="ghost" size="sm" @click="emit('view-responses')">{{ t("admin.surveys.results.viewResponses") }}</Button>
        </div>
        <dl v-else class="tally__bars">
            <div v-for="row in rows" :key="row.key" class="tally__bar">
                <dt :title="fullLabel(row)"><span>{{ row.label }}</span><i v-if="row.end !== undefined">{{ row.end }}</i></dt>
                <dd class="tally__track"><span :style="{width: `${share(row.count) * 100}%`}" /></dd>
                <dd class="tally__count">{{ numbers.format(row.count) }}</dd>
                <dd class="tally__pct">{{ percents.format(share(row.count)) }}</dd>
            </div>
        </dl>
    </section>
</template>

<style scoped>
.tally {
    padding: 16px 20px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.tally__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-bottom: 12px;
}

.tally__index {
    width: 1.5em;
    flex: none;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.tally__head h2 {
    min-width: 0;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    overflow-wrap: anywhere;
}

.tally__kind {
    flex: none;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.tally__meta {
    flex: none;
    margin-left: auto;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

/* 分布条：标签、轨道、次数、占比四列；轨道满格是答了这道题的份数（第 3 轮定稿）。 */
.tally__bars {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding-left: calc(1.5em + var(--space-2));
}

.tally__bar {
    display: grid;
    grid-template-columns: minmax(0, 200px) minmax(0, 1fr) 56px 56px;
    align-items: center;
    gap: 12px;
}

.tally__bar dt {
    display: flex;
    gap: var(--space-2);
    min-width: 0;
}

/* 省略号只画在块容器自己的行内文字上：放在两个子项上，各自截断（dt 是 flex 容器，写在它身上不生效）。 */
.tally__bar dt > span,
.tally__bar dt i {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tally[data-kind="rating"] .tally__bar dt > span {
    flex: none;
    width: 1em;
    font-variant-numeric: tabular-nums;
}

.tally__bar dt i {
    font-style: normal;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.tally__bar dd {
    margin: 0;
}

.tally__track {
    height: 8px;
    border-radius: 4px;
    background: var(--bg-subtle);
    overflow: hidden;
}

.tally__track span {
    display: block;
    height: 100%;
    border-radius: 4px;
    background: var(--accent-main);
    transition: width var(--motion-move) var(--ease-layout);
}

.tally__count,
.tally__pct {
    text-align: right;
    font-variant-numeric: tabular-nums;
}

.tally__pct {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.tally__text {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-left: calc(1.5em + var(--space-2));
    font-size: var(--text-xs);
    color: var(--text-muted);
}
</style>
