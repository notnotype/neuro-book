<script setup lang="ts">
/** 历法编辑的右栏（同名 .md）：故事从哪天开始；纪年、闰年、一天与模糊的词收成三张卡，各写一句现状，点开才改。 */
import {computed, nextTick, reactive, ref, watch} from "vue";

import {DEFAULT_FUZZY} from "@notnotype/nb-time";
import type {CompiledCalendar, GapUnit} from "@notnotype/nb-time";
import {Button, Collapsible, IconButton, Input, NumberInput, Select} from "@notnotype/nb-ui/components";

import {addEra, addLeap, addPeriod} from "../../calendar-draft";
import type {CalendarDraft, DraftWord} from "../../calendar-draft";
import {dateOf, longestDays, MAX_CELLS, viewText} from "../../calendar-view";
import type {CalendarView} from "../../calendar-view";
import {useCanonText} from "../../text";
import "./calendar-paper.css";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    /** 最近一份读得成的历法。 */
    compiled: CompiledCalendar | null;
    /** 左边选中的那一天：没定第 1 天时从它开始。 */
    view: CalendarView;
    /** 最近的几个闰年。 */
    leapYears: readonly {readonly year: number; readonly text: string}[];
    /** 第 1 天写着的纪年已经去掉了：它原来的名字，不知道时是空串；没这回事为 null。 */
    goneEra: string | null;
    why: (prefix: string) => string | null;
    uses: (list: "month" | "era" | "period", id: string) => number;
    disabled: boolean;
}>();
const emit = defineEmits<{(event: "update:view", view: CalendarView): void}>();
const text = useCanonText();
const NONE = "none";

const eraOptions = computed(() => [...props.draft.eras.map((era) => ({value: era.id, label: era.name})), {value: NONE, label: text("storyTime.edit.noEra")}]);
const monthName = (id: string): string => {
    const index = props.draft.months.findIndex((month) => month.id === id);
    const name = props.draft.months[index]?.name.trim() ?? "";
    return name === "" ? text("storyTime.edit.newMonth", {n: index + 1}) : name;
};
const monthOptions = computed(() => props.draft.months.map((month) => ({value: month.id, label: monthName(month.id)})));
const dayOptions = computed(() => {
    const now = props.draft.dayOne?.day ?? "1";
    const days = Array.from({length: Math.min(longestDays(props.draft, props.draft.dayOne?.month ?? ""), MAX_CELLS)}, (_, index) => String(index + 1));
    // 那个月改短以后，写着的这一天照样列出来，看得出现在定在哪
    return (days.includes(now) ? days : [...days, now]).map((day) => ({value: day, label: text("storyTime.edit.dayOption", {day})}));
});
const unitOptions = (["minute", "hour", "day"] as const).map((value) => ({value, label: text(`storyTime.edit.unit.${value}`)}));
const UNITS: readonly GapUnit[] = ["minute", "hour", "day", "month", "year"];
const gapUnits = computed(() => UNITS.slice(props.draft.unit === "minute" ? 0 : props.draft.unit === "hour" ? 1 : 2).map((value) => ({value, label: text(`storyTime.edit.gap.${value}`)})));
const APPROX = computed(() => (props.draft.unit === "day" ? (["year", "month", "day"] as const) : (["year", "month", "day", "hour"] as const)));

const hereText = computed(() => (props.compiled === null ? "" : viewText(props.compiled, props.view, monthName(props.view.month))));
const setDayOne = (): void => {
    if (props.compiled === null) return;
    const date = dateOf(props.compiled, props.view);
    props.draft.dayOne = {era: date.era ?? "", year: String(date.year), month: date.month, day: String(date.day)};
};

/* ---------- 三张卡 ---------- */
const open = reactive({eras: false, leap: false, clock: false});
type Fold = keyof typeof open;
const PATHS: Readonly<Record<Fold, readonly string[]>> = {eras: ["/eras"], leap: ["/leap"], clock: ["/hoursPerDay", "/minutesPerHour", "/periods", "/words", "/approx"]};
const wrong = computed(() => Object.fromEntries((Object.keys(PATHS) as Fold[]).map((fold) => [fold, PATHS[fold].some((path) => props.why(path) !== null)])) as Record<Fold, boolean>);
/** 出了错的那张自己打开：问题要写在看得见的那一格旁边。 */
const showWrong = (): void => {
    for (const fold of Object.keys(PATHS) as Fold[]) if (wrong.value[fold]) open[fold] = true;
};
watch(() => Object.values(wrong.value).join(), showWrong, {immediate: true});
defineExpose({showWrong});

const comma = computed(() => text("storyTime.edit.comma"));
const eraSum = computed(() => (props.draft.eras.length === 0 ? text("storyTime.edit.noEras") : props.draft.eras.map((era) => era.name).join(comma.value)));
const leapSum = computed(() => {
    const [rule] = props.draft.leap;
    if (rule === undefined) return text("storyTime.edit.noLeap");
    const first = text("storyTime.edit.leapSum", {every: rule.every, month: monthName(rule.months[0]?.id ?? ""), days: rule.months[0]?.days ?? ""});
    return props.draft.leap.length === 1 ? first : text("storyTime.edit.rulesMore", {first, count: props.draft.leap.length});
});
const clockSum = computed(() => {
    const {unit, hours, minutes, periods, words} = props.draft;
    if (unit === "day") return text("storyTime.edit.clockSumDay", {clock: text("storyTime.edit.clockDay"), words: words.length});
    // 一小时 60 分是常情，不写；改过才写出来
    const clock = unit === "hour" || minutes.trim() === "60" ? text("storyTime.edit.clockHour", {hours}) : text("storyTime.edit.clockMinute", {hours, minutes});
    return text("storyTime.edit.clockSum", {clock, periods: periods.length, words: words.length});
});

const removeText = (list: "era" | "period", id: string, name: string): string => {
    const count = props.uses(list, id);
    return count === 0 ? text("storyTime.edit.remove", {name}) : text("storyTime.edit.removeUsed", {name, count});
};
/** 一条规则里一个月只能写一次：别的格选了的不再列。 */
const leapMonthOptions = (rule: number, own: string) => monthOptions.value.filter((option) => option.value === own || !props.draft.leap[rule]!.months.some((month) => month.id === option.value));
const addLeapMonth = (rule: number): void => {
    const [free] = leapMonthOptions(rule, "");
    if (free !== undefined) props.draft.leap[rule]!.months.push({id: free.value, days: String((Number(props.draft.months.find((month) => month.id === free.value)!.days) || 30) + 1)});
};
/** 新加的一行先有个能存的名字，名字全选着：直接打字就换掉。 */
const root = ref<HTMLElement | null>(null);
const nameLast = async (row: string): Promise<void> => {
    await nextTick();
    const input = [...(root.value?.querySelectorAll<HTMLElement>(row) ?? [])].at(-1)?.querySelector("input");
    input?.focus();
    input?.select();
};
const newEra = (): void => {
    addEra(props.draft, text("storyTime.edit.newEra", {n: props.draft.eras.length + 1}));
    void nameLast(".cal-era-row");
};
const newPeriod = (): void => {
    addPeriod(props.draft, text("storyTime.edit.newPeriod", {n: props.draft.periods.length + 1}));
    void nameLast(".cal-period-row");
};
const addWord = (): void => {
    let n = 1;
    const name = (): string => text("storyTime.edit.newWord", {n});
    while (props.draft.words.some((item) => item.word === name())) n += 1;
    props.draft.words.push({word: name(), min: "1", max: "", unit: "day", builtin: false});
    void nameLast(".cal-word-row");
};
const builtinOf = (word: string) => {
    const gap = DEFAULT_FUZZY.words[word];
    return gap === undefined ? null : {min: String(gap.min ?? 0), max: gap.max === undefined ? "" : String(gap.max), unit: gap.unit};
};
const changedWord = (item: DraftWord): boolean => {
    const gap = builtinOf(item.word);
    return gap !== null && (gap.min !== item.min.trim() || gap.max !== item.max.trim() || gap.unit !== item.unit);
};
const restoreWord = (item: DraftWord): void => {
    Object.assign(item, builtinOf(item.word));
};
</script>

<template>
    <aside ref="root" class="cal-rules">
        <section class="cal-origin cal-card" :class="{'is-wrong': goneEra !== null || why('/dayOne') !== null}" data-cal-section="day-one">
            <header>
                <div class="cal-origin__head">
                    <span class="i-lucide-flag cal-origin__icon" aria-hidden="true" />
                    <h3>{{ text("storyTime.edit.dayOne") }}</h3>
                </div>
                <IconButton v-if="draft.dayOne !== null" size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.clearDayOne')" :aria-label="text('storyTime.edit.clearDayOne')" data-cal-clear-day-one @click="draft.dayOne = null" />
            </header>
            <div v-if="draft.dayOne !== null" class="cal-start" data-cal-start>
                <span class="cal-start__lead">{{ text("storyTime.edit.startFrom") }}</span>
                <div class="cal-start__fields" :class="{'no-era': !(draft.eras.length > 0 || goneEra !== null)}">
                    <Select v-if="draft.eras.length > 0 || goneEra !== null" :placeholder="goneEra ?? ''" :invalid="goneEra !== null" :model-value="draft.dayOne.era === '' ? NONE : draft.dayOne.era" :options="eraOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.era')" data-cal-day-one-era @update:model-value="(value) => (draft.dayOne!.era = value === NONE ? '' : value)" />
                    <NumberInput v-model="draft.dayOne.year" size="sm" class="cal-start__year" :disabled="disabled" :invalid="why('/dayOne') !== null" :aria-label="text('storyTime.edit.year')" data-cal-day-one-year />
                    <span class="cal-start__unit">{{ text("storyTime.edit.year") }}</span>
                    <Select v-model="draft.dayOne.month" :options="monthOptions" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.month')" data-cal-day-one-month />
                    <Select v-model="draft.dayOne.day" :options="dayOptions" size="sm" width="100%" class="cal-start__day" :disabled="disabled" :invalid="why('/dayOne') !== null" :aria-label="text('storyTime.edit.day')" data-cal-day-one-day />
                    <span class="cal-start__unit">{{ text("storyTime.edit.startEnd").trim() }}</span>
                </div>
            </div>
            <div v-else class="cal-start is-unset">
                <span class="cal-start__empty">{{ text("storyTime.edit.startUnset") }}</span>
                <Button size="sm" variant="secondary" icon-class="i-lucide-flag" :disabled="disabled || compiled === null" data-cal-set-day-one @click="setDayOne">{{ text("storyTime.edit.startHere", {date: hereText}) }}</Button>
            </div>
            <p v-if="goneEra !== null" class="cal-problem" role="status" data-cal-gone-era>{{ goneEra === "" ? text("storyTime.edit.eraGone") : text("storyTime.edit.eraGoneWas", {name: goneEra}) }}</p>
            <p v-else-if="why('/dayOne') !== null" class="cal-problem" role="status">{{ why("/dayOne") }}</p>
        </section>

        <div class="cal-folds">
            <Collapsible v-model:open="open.eras" class="cal-fold cal-card" :class="{'is-open': open.eras, 'is-wrong': wrong.eras}" data-cal-section="eras">
                <template #trigger>
                    <button type="button" class="cal-fold__row nb-ui-focus-ring-inset" data-cal-fold="eras">
                        <span class="cal-fold__head">
                            <span class="i-lucide-scroll-text cal-fold__icon" aria-hidden="true" />
                            <span class="cal-fold__name">{{ text("storyTime.edit.eras") }}</span>
                            <span v-if="wrong.eras" class="cal-fold__wrong">{{ text("storyTime.edit.toFix") }}</span>
                            <span class="i-lucide-chevron-down cal-fold__turn" aria-hidden="true" />
                        </span>
                        <span class="cal-fold__sum" :title="eraSum">{{ eraSum }}</span>
                    </button>
                </template>
                <div class="cal-fold__body">
                    <template v-for="(era, index) in draft.eras" :key="era.id">
                        <div class="cal-era-row">
                            <Input v-model="era.name" size="sm" class="min-w-0" :disabled="disabled" :invalid="why(`/eras/${index}/name`) !== null" :aria-label="text('storyTime.edit.eraName')" />
                            <span class="cal-muted">{{ text("storyTime.edit.eraFrom") }}</span>
                            <NumberInput v-model="era.start" size="sm" class="cal-num-wide" :disabled="disabled" :aria-label="text('storyTime.edit.eraStart', {name: era.name})" />
                            <span v-if="text('storyTime.edit.eraTo').trim() !== ''" class="cal-muted">{{ text("storyTime.edit.eraTo") }}</span>
                            <span v-else aria-hidden="true" />
                            <IconButton size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="removeText('era', era.id, era.name)" :aria-label="removeText('era', era.id, era.name)" @click="draft.eras.splice(index, 1)" />
                        </div>
                        <p v-if="why(`/eras/${index}`) !== null" class="cal-problem" role="status">{{ why(`/eras/${index}`) }}</p>
                        <p v-else-if="uses('era', era.id) > 0" class="cal-used">{{ text("storyTime.edit.uses", {count: uses("era", era.id)}) }}</p>
                    </template>
                    <Button size="xs" variant="ghost" icon-class="i-lucide-plus" class="cal-fold__add" :disabled="disabled" data-cal-add-era @click="newEra">{{ text("storyTime.edit.addEra") }}</Button>
                </div>
            </Collapsible>
            <Collapsible v-model:open="open.leap" class="cal-fold cal-card" :class="{'is-open': open.leap, 'is-wrong': wrong.leap}" data-cal-section="leap">
                <template #trigger>
                    <button type="button" class="cal-fold__row nb-ui-focus-ring-inset" data-cal-fold="leap">
                        <span class="cal-fold__head">
                            <span class="i-lucide-calendar-plus cal-fold__icon" aria-hidden="true" />
                            <span class="cal-fold__name">{{ text("storyTime.edit.leap") }}</span>
                            <span v-if="wrong.leap" class="cal-fold__wrong">{{ text("storyTime.edit.toFix") }}</span>
                            <span class="i-lucide-chevron-down cal-fold__turn" aria-hidden="true" />
                        </span>
                        <span class="cal-fold__sum" :title="leapSum">{{ leapSum }}</span>
                    </button>
                </template>
                <div class="cal-fold__body">
                    <div v-for="(rule, index) in draft.leap" :key="index" class="cal-leap-group">
                        <div class="cal-leap-head">
                            <div class="cal-leap-row">
                                <span class="cal-leap-pair"><span class="cal-muted">{{ text("storyTime.edit.leapEvery") }}</span><NumberInput v-model="rule.every" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapEveryLabel')" /></span>
                                <span class="cal-leap-pair"><span class="cal-muted">{{ text("storyTime.edit.leapOffset") }}</span><NumberInput v-model="rule.offset" size="sm" min="0" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapOffsetLabel')" /></span>
                            </div>
                            <IconButton size="xs" class="cal-leap-del" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.removeLeap')" :aria-label="text('storyTime.edit.removeLeap')" @click="draft.leap.splice(index, 1)" />
                        </div>
                        <div v-for="(month, at) in rule.months" :key="at" class="cal-leap-month">
                            <Select v-model="month.id" :options="leapMonthOptions(index, month.id)" size="sm" width="100%" :disabled="disabled" :aria-label="text('storyTime.edit.month')" />
                            <span class="cal-muted">{{ text("storyTime.edit.leapBecomes") }}</span>
                            <NumberInput v-model="month.days" size="sm" min="1" class="cal-num" :disabled="disabled" :aria-label="text('storyTime.edit.leapBecomes')" />
                            <span class="cal-muted">{{ text("storyTime.edit.days") }}</span>
                            <IconButton v-if="rule.months.length > 1" size="xs" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.leapMonthRemove', {name: monthName(month.id)})" :aria-label="text('storyTime.edit.leapMonthRemove', {name: monthName(month.id)})" @click="rule.months.splice(at, 1)" />
                        </div>
                        <Button v-if="rule.months.length < draft.months.length" size="xs" variant="ghost" icon-class="i-lucide-plus" class="cal-leap-more" :disabled="disabled" data-cal-leap-month @click="addLeapMonth(index)">{{ text("storyTime.edit.leapMonthAdd") }}</Button>
                        <p v-if="why(`/leap/${index}`) !== null" class="cal-problem" role="status">{{ why(`/leap/${index}`) }}</p>
                    </div>
                    <p v-if="why('/leap') !== null && draft.leap.every((_rule, index) => why(`/leap/${index}`) === null)" class="cal-problem" role="status">{{ why("/leap") }}</p>
                    <p v-if="leapYears.length > 0" class="cal-near"><span class="cal-muted">{{ text("storyTime.edit.nearLeap") }}</span><button v-for="item in leapYears" :key="item.year" type="button" class="nb-ui-focus-ring-offset" data-cal-leap-year @click="emit('update:view', {...view, year: item.year})">{{ item.text }}</button></p>
                    <Button size="xs" variant="ghost" icon-class="i-lucide-plus" class="cal-fold__add" :disabled="disabled || draft.months.length === 0" data-cal-add-leap @click="addLeap(draft)">{{ text("storyTime.edit.addLeap") }}</Button>
                </div>
            </Collapsible>
            <Collapsible v-model:open="open.clock" class="cal-fold cal-card" :class="{'is-open': open.clock, 'is-wrong': wrong.clock}" data-cal-section="clock">
                <template #trigger>
                    <button type="button" class="cal-fold__row nb-ui-focus-ring-inset" data-cal-fold="clock">
                        <span class="cal-fold__head">
                            <span class="i-lucide-clock-3 cal-fold__icon" aria-hidden="true" />
                            <span class="cal-fold__name">{{ text("storyTime.edit.clock") }}</span>
                            <span v-if="wrong.clock" class="cal-fold__wrong">{{ text("storyTime.edit.toFix") }}</span>
                            <span class="i-lucide-chevron-down cal-fold__turn" aria-hidden="true" />
                        </span>
                        <span class="cal-fold__sum" :title="clockSum">{{ clockSum }}</span>
                    </button>
                </template>
                <div class="cal-fold__body">
                    <h4>{{ text("storyTime.edit.daySection") }}</h4>
                    <div class="cal-inline-field">
                        <span class="cal-muted">{{ text("storyTime.edit.finest") }}</span>
                        <Select v-model="draft.unit" :options="unitOptions" size="sm" width="120px" :disabled="disabled" :aria-label="text('storyTime.edit.finest')" data-cal-unit />
                    </div>
                    <template v-if="draft.unit !== 'day'">
                        <div class="cal-inline-field cal-inline-field--wrap">
                            <span class="cal-muted">{{ text("storyTime.edit.dayHas") }}</span>
                            <span class="cal-inline-field"><NumberInput v-model="draft.hours" size="sm" min="1" class="cal-num" :disabled="disabled" :invalid="why('/hoursPerDay') !== null" :aria-label="text('storyTime.edit.dayHours')" data-cal-hours />
                            <span class="cal-muted">{{ text("storyTime.edit.dayHours") }}</span></span>
                            <template v-if="draft.unit === 'minute'">
                                <span class="cal-inline-field"><NumberInput v-model="draft.minutes" size="sm" min="1" class="cal-num" :disabled="disabled" :invalid="why('/minutesPerHour') !== null" :aria-label="text('storyTime.edit.hourMinutes')" />
                                <span class="cal-muted">{{ text("storyTime.edit.hourMinutes") }}</span></span>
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
                    <Button size="xs" variant="ghost" icon-class="i-lucide-plus" class="cal-fold__add" :disabled="disabled" v-if="draft.unit !== 'day'" data-cal-add-period @click="newPeriod">{{ text("storyTime.edit.addPeriod") }}</Button>
                    <h4 class="is-next">{{ text("storyTime.edit.words") }}</h4>
                    <p class="cal-hint">{{ text("storyTime.edit.wordsHint") }}</p>
                    <div class="cal-word-list">
                        <template v-for="(item, index) in draft.words" :key="index">
                            <div class="cal-word-row" :data-cal-word="item.word">
                                <span v-if="item.builtin" class="cal-word-label" :title="item.word">{{ item.word }}</span>
                                <Input v-else v-model="item.word" size="sm" class="cal-word-input" :disabled="disabled" :invalid="why(`/words/${item.word}`) !== null" :aria-label="text('storyTime.edit.word')" />
                                <NumberInput v-model="item.min" size="sm" min="0" class="cal-word-min" :disabled="disabled" :aria-label="text('storyTime.edit.wordMin', {word: item.word})" />
                                <span class="cal-word-to">{{ text("storyTime.edit.to") }}</span>
                                <NumberInput v-model="item.max" size="sm" min="0" class="cal-word-max" :placeholder="text('storyTime.edit.open')" :disabled="disabled" :aria-label="text('storyTime.edit.wordMax', {word: item.word})" />
                                <Select v-model="item.unit" :options="gapUnits" size="sm" width="100%" class="cal-word-unit" :disabled="disabled" :aria-label="text('storyTime.edit.wordUnit', {word: item.word})" />
                                <IconButton v-if="!item.builtin" size="xs" class="cal-word-remove" icon-class="i-lucide-x" :disabled="disabled" :title="text('storyTime.edit.remove', {name: item.word})" :aria-label="text('storyTime.edit.remove', {name: item.word})" @click="draft.words.splice(index, 1)" />
                                <IconButton v-else-if="changedWord(item)" size="xs" class="cal-word-remove" icon-class="i-lucide-rotate-ccw" :disabled="disabled" :title="text('storyTime.edit.restoreWord', {word: item.word})" :aria-label="text('storyTime.edit.restoreWord', {word: item.word})" data-cal-restore-word @click="restoreWord(item)" />
                                <span v-else class="cal-word-slot" aria-hidden="true" />
                            </div>
                            <p v-if="why(`/words/${item.word}`) !== null" class="cal-problem" role="status">{{ why(`/words/${item.word}`) }}</p>
                        </template>
                    </div>
                    <Button size="xs" variant="ghost" icon-class="i-lucide-plus" class="cal-fold__add" :disabled="disabled" data-cal-add-word @click="addWord">{{ text("storyTime.edit.addWord") }}</Button>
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
                </div>
            </Collapsible>
        </div>
    </aside>
</template>

<style scoped>
.cal-rules {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 10px;
}

.cal-origin {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 14px 13px;
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.cal-origin.is-wrong,
.cal-fold.is-wrong {
    border-color: color-mix(in srgb, var(--status-danger) 55%, var(--border-color));
}

.cal-origin > header {
    display: flex;
    min-height: 24px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.cal-origin__head {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.cal-origin__icon {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--accent-main);
}

.cal-rules h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-ui);
}

.cal-rules h4 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-xs) / 18px var(--font-ui);
}

.cal-rules h4.is-next {
    margin-block-start: 6px;
    padding-block-start: 12px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 76%, transparent);
}

/* 紧跟在小标题下面：说的是那一段 */
.cal-hint {
    margin: -6px 0 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 16px;
}

/* 起始日字段：左右两端严格对齐的两行网格，宽栏自动展成一行，告别控件悬空乱折。 */
.cal-start {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.cal-start.is-unset {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-block-start: 2px;
}

.cal-start__lead,
.cal-start__empty {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
}

.cal-start__fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.04fr) auto;
    align-items: center;
    gap: 7px 6px;
}

.cal-start__fields.no-era {
    grid-template-columns: minmax(0, 1.1fr) auto minmax(0, 1fr) minmax(0, 0.9fr) auto;
}

.cal-start__year {
    width: 100%;
}

.cal-start__unit {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.cal-folds {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.cal-fold {
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.cal-fold:hover:not(.is-open) {
    border-color: var(--border-strong);
}

.cal-fold.is-open {
    border-color: color-mix(in srgb, var(--accent-main) 42%, var(--border-color));
}

.cal-fold__row {
    display: flex;
    flex-direction: column;
    width: 100%;
    gap: 3px;
    padding: 10px 14px;
    border: 0;
    border-radius: calc(var(--radius-panel) + 1px);
    background: none;
    color: var(--text-secondary);
    font: 400 var(--text-sm) / 20px var(--font-ui);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
}

.cal-fold.is-open .cal-fold__row {
    border-end-start-radius: 0;
    border-end-end-radius: 0;
}

.cal-fold__row:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 52%, transparent);
}

.cal-fold__head {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.cal-fold__icon {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.cal-fold.is-open .cal-fold__icon {
    color: var(--accent-main);
}

.cal-fold__name {
    flex: 1 1 0;
    min-width: 0;
    color: var(--text-main);
    font-weight: 600;
}

.cal-fold__wrong {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-tag);
    background-color: var(--status-danger-bg);
    color: var(--status-danger);
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 16px;
}

.cal-fold__sum {
    display: block;
    width: 100%;
    min-width: 0;
    padding-inline-start: 23px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    overflow-wrap: anywhere;
}

.cal-fold__turn {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: rotate var(--motion-move) var(--ease-layout);
}

.is-open .cal-fold__turn {
    rotate: 180deg;
}

.cal-fold__body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 14px 14px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.cal-fold__add,
.cal-leap-more {
    align-self: flex-start;
    margin-inline-start: -6px;
}

.cal-leap-more {
    margin-inline-start: 6px;
}

/* 紧跟在上一行下面：说的是那一行 */
.cal-used {
    margin: -6px 0 0;
    padding-inline-start: 2px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 16px;
}

.cal-near {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 4px;
    margin: 0;
}

.cal-near button {
    min-height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--accent-text);
    font: 400 var(--text-xs) / 20px var(--font-ui);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-near button:hover {
    background-color: var(--bg-hover);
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
    width: 78px;
}

.cal-num-wide {
    width: 92px;
}

/* 纪年：名称弹性铺开，起始年与移除键严格右对齐。 */
.cal-era-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 92px auto 24px;
    align-items: center;
    gap: 6px;
}

/* 闰年：每条规则单独成组，英文与窄屏自动换行零溢出。 */
.cal-leap-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 10px;
    border: var(--border-w) solid color-mix(in srgb, var(--divider) 68%, transparent);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--bg-subtle) 48%, var(--paper-surface));
}

:root[data-nb-appearance="dark"] .cal-leap-group {
    background-color: color-mix(in srgb, var(--bg-sidebar) 58%, var(--paper-surface));
}

.cal-leap-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 24px;
    align-items: start;
    gap: 6px;
}

.cal-leap-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
}

.cal-leap-pair {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.cal-leap-del {
    margin-block-start: 2px;
}

.cal-leap-month {
    display: grid;
    grid-template-columns: minmax(88px, 112px) auto 78px auto 24px;
    align-items: center;
    justify-content: start;
    gap: 6px;
    padding-inline-start: 10px;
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
    grid-template-columns: minmax(0, 1fr) 78px 16px 78px 24px;
    align-items: center;
    gap: 6px;
}

/* 时间词：6 列固定网格（词名 / 最小 / 到 / 最大 / 单位 / 移除占位），所有行垂直严格齐平。 */
.cal-word-list {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 8px;
}

.cal-word-row {
    display: grid;
    grid-template-columns: minmax(56px, 1fr) 78px 14px 78px 84px 24px;
    align-items: center;
    gap: 5px;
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

/* “约”的前后误差：独立一行小标题 + 等宽自适应格子，不与词表混排。 */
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
    gap: 8px 14px;
}

.cal-approx__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

@container calendar (min-width: 640px) and (max-width: 1020px) {
    /* 单列宽屏（如 900px）：起始日四个控件优雅单行铺开 */
    .cal-start {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }

    .cal-start__fields {
        flex: 1 1 auto;
        grid-template-columns: minmax(110px, 144px) 118px auto minmax(100px, 132px) minmax(92px, 118px) auto;
    }

    .cal-start__fields.no-era {
        grid-template-columns: 118px auto minmax(100px, 132px) minmax(92px, 118px) auto;
    }
}

/* 窄容器（手机宽）：时间词切为规整两行，列仍对齐、绝不横向溢出。 */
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
        grid-template-columns: minmax(0, 1fr) auto 86px auto 24px;
        gap: 5px;
    }

    .cal-leap-month {
        grid-template-columns: minmax(0, 1fr) auto 76px auto 24px;
        padding-inline-start: 4px;
    }
}
</style>
