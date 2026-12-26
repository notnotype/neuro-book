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
            <div v-if="draft.dayOne !== null" class="cal-row">
                <Select v-if="draft.eras.length > 0" :model-value="draft.dayOne.era === '' ? NONE : draft.dayOne.era" :options="eraOptions" size="sm" width="112px" :disabled="disabled" :aria-label="text('storyTime.edit.era')" @update:model-value="(value) => (draft.dayOne!.era = value === NONE ? '' : value)" />
                <span class="cal-num"><NumberInput v-model="draft.dayOne.year" size="sm" :disabled="disabled" :aria-label="text('storyTime.edit.year')" data-cal-day-one-year /></span><span>{{ text("storyTime.edit.year") }}</span>
                <Select v-model="draft.dayOne.month" :options="monthOptions" size="sm" width="112px" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                <span class="cal-num"><NumberInput v-model="draft.dayOne.day" size="sm" min="1" :disabled="disabled" :aria-label="text('storyTime.edit.day')" data-cal-day-one-day /></span><span>{{ text("storyTime.edit.day") }}</span>
            </div>
            <p v-if="why('/dayOne') !== null" class="cal-problem" role="status">{{ why("/dayOne") }}</p>
        </section>

        <section data-cal-section="eras">
            <header>
                <h3>{{ text("storyTime.edit.eras") }}</h3>
                <Button size="xs" variant="ghost" :disabled="disabled" data-cal-add-era @click="addEra(draft)">{{ text("storyTime.edit.addEra") }}</Button>
            </header>
            <template v-for="(era, index) in draft.eras" :key="era.id">
                <div class="cal-row">
                    <span class="cal-word"><Input v-model="era.name" size="sm" :disabled="disabled" :invalid="why(`/eras/${index}/name`) !== null" :aria-label="text('storyTime.edit.eraName')" /></span>
                    <span>{{ text("storyTime.edit.eraFrom") }}</span>
                    <span class="cal-num is-wide"><NumberInput v-model="era.start" size="sm" :disabled="disabled" :aria-label="text('storyTime.edit.eraStart', {name: era.name})" /></span>
                    <span>{{ text("storyTime.edit.eraTo") }}</span>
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
                <div class="cal-row">
                    <span>{{ text("storyTime.edit.leapEvery") }}</span>
                    <span class="cal-num"><NumberInput v-model="rule.every" size="sm" min="1" :disabled="disabled" :aria-label="text('storyTime.edit.leapEveryLabel')" /></span>
                    <span>{{ text("storyTime.edit.leapOffset") }}</span>
                    <span class="cal-num"><NumberInput v-model="rule.offset" size="sm" min="0" :disabled="disabled" :aria-label="text('storyTime.edit.leapOffset')" /></span>
                    <IconButton size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.removeLeap')" :aria-label="text('storyTime.edit.removeLeap')" @click="draft.leap.splice(index, 1)" />
                </div>
                <div v-for="(month, at) in rule.months" :key="at" class="cal-row is-inner">
                    <Select v-model="month.id" :options="monthOptions" size="sm" width="112px" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                    <span>{{ text("storyTime.edit.leapBecomes") }}</span>
                    <span class="cal-num"><NumberInput v-model="month.days" size="sm" min="1" :disabled="disabled" :aria-label="text('storyTime.edit.leapBecomes')" /></span>
                    <span>{{ text("storyTime.edit.days") }}</span>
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
            <div class="cal-row">
                <span>{{ text("storyTime.edit.finest") }}</span>
                <Select v-model="draft.unit" :options="unitOptions" size="sm" width="112px" :disabled="disabled" :aria-label="text('storyTime.edit.finest')" data-cal-unit />
            </div>
            <template v-if="draft.unit !== 'day'">
                <div class="cal-row">
                    <span>{{ text("storyTime.edit.dayHas") }}</span>
                    <span class="cal-num"><NumberInput v-model="draft.hours" size="sm" min="1" :disabled="disabled" :invalid="why('/hoursPerDay') !== null" :aria-label="text('storyTime.edit.dayHours')" data-cal-hours /></span>
                    <span>{{ text("storyTime.edit.dayHours") }}</span>
                    <template v-if="draft.unit === 'minute'">
                        <span class="cal-num"><NumberInput v-model="draft.minutes" size="sm" min="1" :disabled="disabled" :invalid="why('/minutesPerHour') !== null" :aria-label="text('storyTime.edit.hourMinutes')" /></span>
                        <span>{{ text("storyTime.edit.hourMinutes") }}</span>
                    </template>
                </div>
                <p v-if="why('/hoursPerDay') !== null || why('/minutesPerHour') !== null" class="cal-problem" role="status">{{ why("/hoursPerDay") ?? why("/minutesPerHour") }}</p>
                <template v-for="(period, index) in draft.periods" :key="period.id">
                    <div class="cal-row">
                        <span class="cal-word"><Input v-model="period.name" size="sm" :disabled="disabled" :invalid="why(`/periods/${index}/name`) !== null" :aria-label="text('storyTime.edit.periodName')" /></span>
                        <span class="cal-num"><NumberInput v-model="period.from" size="sm" min="0" :disabled="disabled" :aria-label="text('storyTime.edit.periodFrom', {name: period.name})" /></span>
                        <span>{{ text("storyTime.edit.to") }}</span>
                        <span class="cal-num"><NumberInput v-model="period.to" size="sm" min="0" :disabled="disabled" :aria-label="text('storyTime.edit.periodTo', {name: period.name})" /></span>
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
            <template v-for="(item, index) in draft.words" :key="index">
                <div class="cal-row" :data-cal-word="item.word">
                    <span v-if="item.builtin" class="cal-word is-fixed">{{ item.word }}</span>
                    <span v-else class="cal-word"><Input v-model="item.word" size="sm" :disabled="disabled" :aria-label="text('storyTime.edit.word')" /></span>
                    <span class="cal-num"><NumberInput v-model="item.min" size="sm" min="0" :disabled="disabled" :aria-label="text('storyTime.edit.wordMin', {word: item.word})" /></span>
                    <span>{{ text("storyTime.edit.to") }}</span>
                    <span class="cal-num"><NumberInput v-model="item.max" size="sm" min="0" :placeholder="text('storyTime.edit.open')" :disabled="disabled" :aria-label="text('storyTime.edit.wordMax', {word: item.word})" /></span>
                    <Select v-model="item.unit" :options="gapUnits" size="sm" width="112px" :disabled="disabled" :aria-label="text('storyTime.edit.wordUnit', {word: item.word})" />
                    <IconButton v-if="!item.builtin" size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.remove', {name: item.word})" :aria-label="text('storyTime.edit.remove', {name: item.word})" @click="draft.words.splice(index, 1)" />
                </div>
                <p v-if="why(`/words/${item.word}`) !== null" class="cal-problem" role="status">{{ why(`/words/${item.word}`) }}</p>
            </template>
            <div class="cal-row is-approx">
                <span>{{ text("storyTime.edit.approx") }}</span>
                <template v-for="level in APPROX" :key="level">
                    <span class="cal-num"><NumberInput v-model="draft.approx[level]" size="sm" min="0" :disabled="disabled" :invalid="why(`/approx/${level}`) !== null" :aria-label="text('storyTime.edit.approxLabel', {unit: text(`storyTime.edit.gap.${level}`)})" /></span>
                    <span>{{ text(`storyTime.edit.gap.${level}`) }}</span>
                </template>
            </div>
            <p v-if="why('/approx') !== null" class="cal-problem" role="status">{{ why("/approx") }}</p>
        </section>
    </div>
</template>

<style scoped>
.cal-rules {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 24px;
}

.cal-rules section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
}

.cal-rules header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 24px;
}

.cal-rules h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-ui);
}

.cal-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.cal-row.is-inner {
    padding-inline-start: 16px;
}

.cal-num {
    width: 92px;
}

.cal-num.is-wide {
    width: 112px;
}

.cal-word {
    width: 88px;
}

.cal-word.is-fixed {
    color: var(--text-main);
}

.cal-row.is-approx {
    margin-block-start: 6px;
}

.cal-problem {
    margin: 0 0 4px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}
</style>
