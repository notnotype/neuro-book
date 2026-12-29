<script setup lang="ts">
/** 历法编辑的右栏（同名 .md）：第 1 天、纪年、闰年、一天怎么分、模糊的词各算多久。 */
import {computed} from "vue";

import {Button, IconButton, Input, NumberInput, Select} from "@notnotype/nb-ui/components";
import type {GapUnit} from "@notnotype/nb-time";

import {addEra, addLeap, addPeriod} from "../../calendar-draft";
import type {CalendarDraft} from "../../calendar-draft";
import {useCanonText} from "../../text";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    why: (prefix: string) => string | null;
    uses: (list: "month" | "era" | "period", id: string) => number;
    disabled: boolean;
}>();
const text = useCanonText();
const NONE = "none";

const eraOptions = computed(() => [...props.draft.eras.map((era) => ({value: era.id, label: era.name})), {value: NONE, label: text("storyTime.edit.noEra")}]);
const monthOptions = computed(() => props.draft.months.map((month) => ({value: month.id, label: month.name})));
const unitOptions = (["minute", "hour", "day"] as const).map((value) => ({value, label: text(`storyTime.edit.unit.${value}`)}));
const UNITS: readonly GapUnit[] = ["minute", "hour", "day", "month", "year"];
const gapUnits = computed(() => UNITS.slice(props.draft.unit === "minute" ? 0 : props.draft.unit === "hour" ? 1 : 2).map((value) => ({value, label: text(`storyTime.edit.gap.${value}`)})));
const APPROX = computed(() => (props.draft.unit === "day" ? (["year", "month", "day"] as const) : (["year", "month", "day", "hour"] as const)));
const setDayOne = (): void => {
    // 有纪年就从最后一纪的元年起，作者多半在写那一纪
    props.draft.dayOne = {era: props.draft.eras.at(-1)?.id ?? "", year: "1", month: props.draft.months[0]?.id ?? "", day: "1"};
};
const removeText = (list: "era" | "period", id: string, name: string): string => {
    const count = props.uses(list, id);
    return count === 0 ? text("storyTime.edit.remove", {name}) : text("storyTime.edit.removeUsed", {name, count});
};
const addWord = (): void => {
    props.draft.words.push({word: "", min: "1", max: "", unit: "day", builtin: false});
};
</script>

<template>
    <div class="cal-rules">
        <section data-cal-section="day-one">
            <header>
                <h3>{{ text("storyTime.edit.dayOne") }}</h3>
                <Button v-if="draft.dayOne === null" size="xs" variant="ghost" :disabled="disabled" data-cal-set-day-one @click="setDayOne">{{ text("storyTime.edit.set") }}</Button>
                <IconButton v-else size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.clearDayOne')" :aria-label="text('storyTime.edit.clearDayOne')" @click="draft.dayOne = null" />
            </header>
            <div v-if="draft.dayOne !== null" class="cal-day-one" :class="{'cal-day-one--plain': draft.eras.length === 0}">
                <template v-if="draft.eras.length > 0">
                    <Select :model-value="draft.dayOne.era === '' ? NONE : draft.dayOne.era" :options="eraOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.era')" @update:model-value="(value) => (draft.dayOne!.era = value === NONE ? '' : value)" />
                    <div class="cal-field-unit">
                        <NumberInput v-model="draft.dayOne.year" size="sm" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.year')" data-cal-day-one-year />
                        <span class="cal-unit-text">{{ text("storyTime.edit.year") }}</span>
                    </div>
                    <Select v-model="draft.dayOne.month" :options="monthOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                    <div class="cal-field-unit">
                        <NumberInput v-model="draft.dayOne.day" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.day')" data-cal-day-one-day />
                        <span class="cal-unit-text">{{ text("storyTime.edit.day") }}</span>
                    </div>
                </template>
                <template v-else>
                    <div class="cal-field-unit">
                        <NumberInput v-model="draft.dayOne.year" size="sm" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.year')" data-cal-day-one-year />
                        <span class="cal-unit-text">{{ text("storyTime.edit.year") }}</span>
                    </div>
                    <Select v-model="draft.dayOne.month" :options="monthOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                    <div class="cal-field-unit">
                        <NumberInput v-model="draft.dayOne.day" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.day')" data-cal-day-one-day />
                        <span class="cal-unit-text">{{ text("storyTime.edit.day") }}</span>
                    </div>
                </template>
            </div>
            <p v-if="why('/dayOne') !== null" class="cal-problem" role="status">{{ why("/dayOne") }}</p>
        </section>

        <section data-cal-section="eras">
            <header>
                <h3>{{ text("storyTime.edit.eras") }}</h3>
                <Button size="xs" variant="ghost" :disabled="disabled" data-cal-add-era @click="addEra(draft)">{{ text("storyTime.edit.addEra") }}</Button>
            </header>
            <template v-for="(era, index) in draft.eras" :key="era.id">
                <div class="cal-era-row">
                    <Input v-model="era.name" size="sm" class="min-w-0" :disabled="disabled" :invalid="why(`/eras/${index}/name`) !== null" :aria-label="text('storyTime.edit.eraName')" />
                    <span class="cal-muted">{{ text("storyTime.edit.eraFrom") }}</span>
                    <NumberInput v-model="era.start" size="sm" class="cal-num-wide" :disabled="disabled" :aria-label="text('storyTime.edit.eraStart', {name: era.name})" />
                    <span class="cal-muted">{{ text("storyTime.edit.eraTo") }}</span>
                    <IconButton size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="removeText('era', era.id, era.name)" :aria-label="removeText('era', era.id, era.name)" @click="draft.eras.splice(index, 1)" />
                </div>
                <p v-if="why(`/eras/${index}`) !== null" class="cal-problem" role="status">{{ why(`/eras/${index}`) }}</p>
            </template>
        </section>

        <section data-cal-section="leap">
            <header>
                <h3>{{ text("storyTime.edit.leap") }}</h3>
                <Button size="xs" variant="ghost" :disabled="disabled || draft.months.length === 0" data-cal-add-leap @click="addLeap(draft)">{{ text("storyTime.edit.addLeap") }}</Button>
            </header>
            <template v-for="(rule, index) in draft.leap" :key="index">
                <div class="cal-leap-row">
                    <span class="cal-muted">{{ text("storyTime.edit.leapEvery") }}</span>
                    <NumberInput v-model="rule.every" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapEveryLabel')" />
                    <span class="cal-muted">{{ text("storyTime.edit.leapOffset") }}</span>
                    <NumberInput v-model="rule.offset" size="sm" min="0" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapOffset')" />
                    <span />
                    <IconButton size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.removeLeap')" :aria-label="text('storyTime.edit.removeLeap')" @click="draft.leap.splice(index, 1)" />
                </div>
                <div v-for="(month, at) in rule.months" :key="at" class="cal-leap-month">
                    <Select v-model="month.id" :options="monthOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                    <span class="cal-muted">{{ text("storyTime.edit.leapBecomes") }}</span>
                    <NumberInput v-model="month.days" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapBecomes')" />
                    <span class="cal-muted">{{ text("storyTime.edit.days") }}</span>
                </div>
                <p v-if="why(`/leap/${index}`) !== null" class="cal-problem" role="status">{{ why(`/leap/${index}`) }}</p>
            </template>
            <p v-if="why('/leap') !== null && draft.leap.every((_rule, index) => why(`/leap/${index}`) === null)" class="cal-problem" role="status">{{ why("/leap") }}</p>
        </section>

        <section data-cal-section="day">
            <header>
                <h3>{{ text("storyTime.edit.oneDay") }}</h3>
                <Button v-if="draft.unit !== 'day'" size="xs" variant="ghost" :disabled="disabled" data-cal-add-period @click="addPeriod(draft)">{{ text("storyTime.edit.addPeriod") }}</Button>
            </header>
            <div class="cal-inline-field">
                <span class="cal-muted">{{ text("storyTime.edit.finest") }}</span>
                <Select v-model="draft.unit" :options="unitOptions" size="sm" width="120px" :disabled="disabled" :aria-label="text('storyTime.edit.finest')" data-cal-unit />
            </div>
            <template v-if="draft.unit !== 'day'">
                <div class="cal-inline-field cal-inline-field--wrap">
                    <span class="cal-muted">{{ text("storyTime.edit.dayHas") }}</span>
                    <NumberInput v-model="draft.hours" size="sm" min="1" class="cal-num" :disabled="disabled" :invalid="why('/hoursPerDay') !== null" :aria-label="text('storyTime.edit.dayHours')" data-cal-hours />
                    <span class="cal-muted">{{ text("storyTime.edit.dayHours") }}</span>
                    <template v-if="draft.unit === 'minute'">
                        <NumberInput v-model="draft.minutes" size="sm" min="1" class="cal-num" :disabled="disabled" :invalid="why('/minutesPerHour') !== null" :aria-label="text('storyTime.edit.hourMinutes')" />
                        <span class="cal-muted">{{ text("storyTime.edit.hourMinutes") }}</span>
                    </template>
                </div>
                <p v-if="why('/hoursPerDay') !== null || why('/minutesPerHour') !== null" class="cal-problem" role="status">{{ why("/hoursPerDay") ?? why("/minutesPerHour") }}</p>
                <template v-for="(period, index) in draft.periods" :key="period.id">
                    <div class="cal-period-row">
                        <Input v-model="period.name" size="sm" class="min-w-0" :disabled="disabled" :invalid="why(`/periods/${index}/name`) !== null" :aria-label="text('storyTime.edit.periodName')" />
                        <NumberInput v-model="period.from" size="sm" min="0" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.periodFrom', {name: period.name})" />
                        <span class="cal-to">{{ text("storyTime.edit.to") }}</span>
                        <NumberInput v-model="period.to" size="sm" min="0" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.periodTo', {name: period.name})" />
                        <IconButton size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="removeText('period', period.id, period.name)" :aria-label="removeText('period', period.id, period.name)" @click="draft.periods.splice(index, 1)" />
                    </div>
                    <p v-if="why(`/periods/${index}`) !== null" class="cal-problem" role="status">{{ why(`/periods/${index}`) }}</p>
                </template>
            </template>
        </section>

        <section data-cal-section="words">
            <header>
                <h3>{{ text("storyTime.edit.words") }}</h3>
                <Button size="xs" variant="ghost" :disabled="disabled" data-cal-add-word @click="addWord">{{ text("storyTime.edit.addWord") }}</Button>
            </header>
            <div class="cal-word-list">
                <template v-for="(item, index) in draft.words" :key="index">
                    <div class="cal-word-row" :data-cal-word="item.word">
                        <span v-if="item.builtin" class="cal-word-label" :title="item.word">{{ item.word }}</span>
                        <Input v-else v-model="item.word" size="sm" class="cal-word-input" :disabled="disabled" :aria-label="text('storyTime.edit.word')" />
                        <NumberInput v-model="item.min" size="sm" min="0" class="cal-word-min" :disabled="disabled" :aria-label="text('storyTime.edit.wordMin', {word: item.word})" />
                        <span class="cal-word-to">{{ text("storyTime.edit.to") }}</span>
                        <NumberInput v-model="item.max" size="sm" min="0" class="cal-word-max" :placeholder="text('storyTime.edit.open')" :disabled="disabled" :aria-label="text('storyTime.edit.wordMax', {word: item.word})" />
                        <Select v-model="item.unit" :options="gapUnits" size="sm" width="100%" class="cal-word-unit" :disabled="disabled" :aria-label="text('storyTime.edit.wordUnit', {word: item.word})" />
                        <IconButton v-if="!item.builtin" size="xs" class="cal-word-remove" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.remove', {name: item.word})" :aria-label="text('storyTime.edit.remove', {name: item.word})" @click="draft.words.splice(index, 1)" />
                        <span v-else class="cal-word-slot" aria-hidden="true" />
                    </div>
                    <p v-if="why(`/words/${item.word}`) !== null" class="cal-problem" role="status">{{ why(`/words/${item.word}`) }}</p>
                </template>
            </div>
            <div class="cal-approx">
                <span class="cal-approx__label">{{ text("storyTime.edit.approx") }}</span>
                <div class="cal-approx__grid">
                    <div v-for="level in APPROX" :key="level" class="cal-approx__item">
                        <NumberInput v-model="draft.approx[level]" size="sm" min="0" class="cal-num" :disabled="disabled" :invalid="why(`/approx/${level}`) !== null" :aria-label="text('storyTime.edit.approxLabel', {unit: text(`storyTime.edit.gap.${level}`)})" />
                        <span class="cal-unit-text">{{ text(`storyTime.edit.gap.${level}`) }}</span>
                    </div>
                </div>
            </div>
            <p v-if="why('/approx') !== null" class="cal-problem" role="status">{{ why("/approx") }}</p>
        </section>
    </div>
</template>

<style scoped>
.cal-rules {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 18px;
}

.cal-rules section {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 10px;
}

.cal-rules section + section {
    padding-block-start: 16px;
    border-block-start: var(--border-w) solid var(--divider);
}

.cal-rules header {
    display: flex;
    min-width: 0;
    min-height: 28px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.cal-rules h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-ui);
}

.cal-muted {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.cal-unit-text {
    flex-shrink: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.cal-to {
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: center;
}

.cal-num {
    width: 84px;
}

.cal-num-wide {
    width: 100px;
}

/* 第 1 天：纪年 + 年 与 月 + 日 严格双列齐平，彻底消除孤行折行。 */
.cal-day-one {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 12px;
}

.cal-day-one--plain {
    grid-template-columns: auto minmax(0, 1fr) auto;
}

.cal-field-unit {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

/* 纪年：名称弹性铺开，起始年与移除键严格右对齐。 */
.cal-era-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 100px auto 24px;
    align-items: center;
    gap: 8px;
}

/* 闰年：规则行与缩进月行各自对齐。 */
.cal-leap-row {
    display: grid;
    grid-template-columns: auto 84px auto 84px minmax(0, 1fr) 24px;
    align-items: center;
    gap: 8px;
}

.cal-leap-month {
    display: grid;
    grid-template-columns: 120px auto 84px auto;
    align-items: center;
    gap: 8px;
    padding-inline-start: 16px;
}

/* 一天：最细粒度与小时/分钟、时段各自对齐。 */
.cal-inline-field {
    display: flex;
    align-items: center;
    gap: 8px;
}

.cal-inline-field--wrap {
    flex-wrap: wrap;
}

.cal-period-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 84px 16px 84px 24px;
    align-items: center;
    gap: 8px;
}

/* 模糊的词：6 列固定网格（词名 / 最小 / 到 / 最大 / 单位 / 移除占位），所有行垂直严格齐平。 */
.cal-word-list {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 8px;
}

.cal-word-row {
    display: grid;
    grid-template-columns: minmax(64px, 1fr) 84px 16px 84px 86px 24px;
    align-items: center;
    gap: 6px;
}

.cal-word-label {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cal-word-input {
    min-width: 0;
}

.cal-word-to {
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: center;
}

.cal-word-slot {
    width: 24px;
    height: 24px;
}

/* “约”放宽：独立一行小标题 + 等宽自适应格子，不与词表混排。 */
.cal-approx {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-block-start: 6px;
    padding-block-start: 12px;
    border-block-start: var(--border-w) dashed var(--divider);
}

.cal-approx__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.cal-approx__grid {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
}

.cal-approx__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.cal-problem {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}

/* 窄容器（手机宽）：模糊的词切为规整两行，列仍对齐、绝不横向溢出。 */
@container calendar (max-width: 480px) {
    .cal-word-row {
        grid-template-columns: minmax(0, 1fr) 86px 24px;
        gap: 6px;
        padding-block-end: 8px;
        border-block-end: var(--border-w) solid var(--divider);
    }

    .cal-word-label,
    .cal-word-input {
        grid-column: 1;
        grid-row: 1;
    }

    .cal-word-unit {
        grid-column: 2;
        grid-row: 1;
    }

    .cal-word-remove,
    .cal-word-slot {
        grid-column: 3;
        grid-row: 1;
    }

    .cal-word-min {
        grid-column: 1;
        grid-row: 2;
        width: 100%;
    }

    .cal-word-to {
        display: none;
    }

    .cal-word-max {
        grid-column: 2 / 4;
        grid-row: 2;
        width: 100%;
    }

    .cal-era-row {
        grid-template-columns: minmax(0, 1fr) auto 84px auto 24px;
        gap: 6px;
    }

    .cal-leap-row {
        grid-template-columns: auto 76px auto 76px minmax(0, 1fr) 24px;
        gap: 6px;
    }
}
</style>
