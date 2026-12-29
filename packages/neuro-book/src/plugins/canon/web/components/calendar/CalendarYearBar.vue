<script setup lang="ts">
/** 历法编辑的年栏（同名 .md）：正看着哪一年、这一年多少天，下面一排是各月的天数；月历与年历共用。 */
import {computed, ref, watch} from "vue";

import type {CompiledCalendar} from "@notnotype/nb-time";
import {Button, IconButton, NumberInput, Popover, Select} from "@notnotype/nb-ui/components";

import {addMonth, MAX_DAYS, lookOf, setMonthDays} from "../../calendar-draft";
import type {CalendarDraft, DayMark} from "../../calendar-draft";
import {baseDays, dateOf, longestDays, yearText} from "../../calendar-view";
import type {CalendarView} from "../../calendar-view";
import {useCanonText} from "../../text";
import "./calendar-paper.css";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    /** 最近一份读得成的历法；一份都没有时为 null，这时不能换年。 */
    compiled: CompiledCalendar | null;
    view: CalendarView;
    marks: readonly DayMark[];
    origin: CalendarView | null;
    why: (prefix: string) => string | null;
    disabled: boolean;
    /** 画不画各月那一排。 */
    tiles: boolean;
}>();
const emit = defineEmits<{(event: "update:view", view: CalendarView): void}>();
const text = useCanonText();

const goYear = (year: number): void => emit("update:view", {...props.view, year});
const look = computed(() => {
    if (props.compiled === null) return null;
    const {common, leap} = lookOf(props.compiled, props.view.year);
    const now = props.compiled.monthDays(props.view.year).reduce((sum, days) => sum + days, 0);
    return {common, leap, now};
});

/* 去哪一年：选了纪年就按那一纪数，改一下就翻过去 */
const NONE = "none";
const jumping = ref(false);
const here = computed(() => (props.compiled === null ? null : dateOf(props.compiled, props.view)));
const jumpEra = ref(NONE);
const jumpYear = ref("");
watch(jumping, (open) => {
    if (!open || here.value === null) return;
    jumpEra.value = here.value.era ?? NONE;
    jumpYear.value = String(here.value.year);
});
const eraOptions = computed(() => [...props.draft.eras.map((era) => ({value: era.id, label: era.name})), {value: NONE, label: text("storyTime.edit.noEra")}]);
const jump = (): void => {
    if (!/^-?\d+$/u.test(jumpYear.value.trim())) return;
    const start = props.compiled?.era(jumpEra.value)?.start ?? 1;
    const year = start + Number(jumpYear.value) - 1;
    if (Math.abs(year) <= 9_999_999) goYear(year);
};

const longest = computed(() => Math.max(1, ...props.draft.months.map((month) => longestDays(props.draft, month.id))));
const cards = computed(() => props.draft.months.map((month, index) => {
    const days = baseDays(props.draft, month.id);
    const own = props.marks.filter((mark) => mark.month === month.id);
    return {
        id: month.id, days, leap: longestDays(props.draft, month.id),
        name: month.name.trim() === "" ? text("storyTime.edit.newMonth", {n: index + 1}) : month.name,
        wrong: props.why(`/months/${String(index)}`) !== null || own.some((mark) => mark.out),
        origin: props.origin?.month === month.id, used: own.length > 0,
    };
}));

/** 一排最多放 max 个时用几列：各排一样满，不剩孤零零的一格。 */
const columns = (max: number, least: number): number => {
    const count = Math.max(1, cards.value.length), rows = Math.ceil(count / max);
    return rows === 1 ? Math.max(least, count) : Math.ceil(count / rows);
};
const uniforming = ref(false);
const uniform = ref("30");
watch(uniforming, (open) => {
    if (open) uniform.value = props.draft.months.find((month) => month.id === props.view.month)?.days ?? "30";
});
const uniformDays = computed(() => (/^[1-9]\d*$/u.test(uniform.value.trim()) && Number(uniform.value) <= MAX_DAYS ? uniform.value.trim() : null));
const applyUniform = (): void => {
    if (uniformDays.value === null) return;
    for (const month of props.draft.months) setMonthDays(props.draft, month.id, uniformDays.value);
    uniforming.value = false;
};
const add = (): void => {
    addMonth(props.draft, text("storyTime.edit.newMonth", {n: props.draft.months.length + 1}));
    emit("update:view", {...props.view, month: props.draft.months.at(-1)!.id, day: 1});
};
</script>

<template>
    <section class="cal-year" :class="{'has-tiles': tiles}" :aria-label="text('storyTime.edit.months', {count: draft.months.length})">
        <header>
            <div v-if="compiled !== null" class="cal-year__pager">
                <IconButton size="sm" icon-class="i-lucide-chevron-left" :title="text('storyTime.edit.prevYear')" :aria-label="text('storyTime.edit.prevYear')" data-cal-year-prev @click="goYear(view.year - 1)" />
                <Popover v-model:open="jumping" align="start" :title="text('storyTime.edit.goYear')">
                    <template #trigger>
                        <button type="button" class="cal-year__name nb-ui-focus-ring-offset" data-cal-year>{{ yearText(compiled, view.year) }}<span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                    </template>
                    <div class="cal-year__jump">
                        <Select v-if="draft.eras.length > 0" v-model="jumpEra" :options="eraOptions" size="sm" width="120px" :aria-label="text('storyTime.edit.era')" @update:model-value="jump" />
                        <NumberInput v-model="jumpYear" size="sm" class="cal-year__jump-num" :aria-label="text('storyTime.edit.yearN')" data-cal-year-jump @update:model-value="jump" @submit="jumping = false" />
                        <span>{{ text("storyTime.edit.year") }}</span>
                    </div>
                </Popover>
                <IconButton size="sm" icon-class="i-lucide-chevron-right" :title="text('storyTime.edit.nextYear')" :aria-label="text('storyTime.edit.nextYear')" data-cal-year-next @click="goYear(view.year + 1)" />
            </div>
            <p class="cal-year__sum" data-cal-year-sum>
                <span>{{ text("storyTime.edit.months", {count: draft.months.length}) }}</span>
                <template v-if="look !== null">
                    <span :class="{'is-now': look.now === look.common && look.leap.length > 0}">{{ text("storyTime.edit.common", {days: look.common}) }}</span>
                    <span v-for="days in look.leap" :key="days" :class="{'is-now': look.now === days}">{{ text("storyTime.edit.leapDays", {days}) }}</span>
                </template>
            </p>
            <div class="cal-year__acts">
                <Button v-if="origin !== null" size="sm" variant="ghost" icon-class="i-lucide-flag" data-cal-home @click="emit('update:view', origin)">{{ text("storyTime.edit.toDayOne") }}</Button>
                <Popover v-model:open="uniforming" align="center" :title="text('storyTime.edit.uniform')">
                    <template #trigger><Button size="sm" variant="ghost" icon-class="i-lucide-equal" :disabled="disabled || draft.months.length === 0" data-cal-uniform>{{ text("storyTime.edit.uniform") }}</Button></template>
                    <form class="cal-year__uniform" @submit.prevent="applyUniform">
                        <NumberInput v-model="uniform" size="sm" min="1" :max="String(MAX_DAYS)" class="cal-year__jump-num" :aria-label="text('storyTime.edit.uniformLabel')" data-cal-uniform-days @submit="applyUniform" />
                        <Button type="submit" size="sm" variant="secondary" :disabled="uniformDays === null" data-cal-uniform-apply>{{ text("storyTime.edit.uniformApply", {count: draft.months.length, days: uniformDays ?? "…"}) }}</Button>
                    </form>
                </Popover>
                <Button size="sm" variant="ghost" icon-class="i-lucide-plus" :disabled="disabled" data-cal-add-month @click="add">{{ text("storyTime.edit.addMonth") }}</Button>
            </div>
        </header>
        <div v-if="tiles && cards.length > 0" class="cal-year__months" :style="{'--wide': columns(13, 8), '--mid': columns(9, 6), '--narrow': columns(5, 4)}">
            <button v-for="card in cards" :key="card.id" type="button" class="cal-tile nb-ui-focus-ring-offset" :class="{'is-wrong': card.wrong, 'has-leap': card.leap > card.days}" :aria-pressed="card.id === view.month" :aria-label="text('storyTime.edit.openMonth', {name: card.name, days: card.days})" :title="card.name" :data-cal-tile="card.id" @click="emit('update:view', {...view, month: card.id})">
                <span class="cal-tile__top">
                    <span class="cal-tile__name">{{ card.name }}</span>
                    <span v-if="card.wrong" class="i-lucide-triangle-alert cal-tile__alert" aria-hidden="true" />
                    <span v-else-if="card.origin" class="cal-seal" aria-hidden="true">{{ text("storyTime.edit.seal") }}</span>
                    <i v-else-if="card.used" class="cal-ink" aria-hidden="true" />
                </span>
                <span class="cal-tile__days"><strong>{{ card.days > 0 ? card.days : "—" }}</strong><span class="cal-tile__unit">{{ text("storyTime.edit.days") }}</span><span v-if="card.leap > card.days" class="cal-tile__leap">{{ text("storyTime.edit.leapMark") }} {{ card.leap }}</span></span>
                <span class="cal-tile__bar" aria-hidden="true"><i :style="{transform: `scaleX(${card.days / longest})`}" /></span>
            </button>
        </div>
        <p v-if="why('/months') !== null && draft.months.length === 0" class="cal-problem" role="status">{{ why("/months") }}</p>
    </section>
</template>

<style scoped>
.cal-year header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
}

.cal-year__pager,
.cal-year__acts,
.cal-year__jump,
.cal-year__uniform {
    display: flex;
    align-items: center;
    gap: 2px;
}

.cal-year__pager {
    margin-inline-start: -6px;
}

.cal-year__name {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    font: 600 var(--text-lg) / 28px var(--font-display, var(--font-ui));
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-year__name:hover,
.cal-year__name[data-state="open"] {
    background: var(--bg-hover);
}

.cal-year__name > span {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.cal-year__jump,
.cal-year__uniform {
    gap: 8px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.cal-year__jump-num {
    width: 104px;
}

.cal-year__sum {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: 0 14px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 22px;
}

.cal-year__sum .is-now {
    color: var(--text-main);
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    text-underline-offset: 4px;
}

.cal-year__acts {
    margin-inline: auto -8px;
}

.cal-year__months {
    display: grid;
    grid-template-columns: repeat(var(--wide), minmax(0, 1fr));
    gap: 6px;
    margin-block-start: 10px;
}

.cal-tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 7px 9px 8px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-tile:hover {
    background: var(--bg-hover);
}

.cal-tile[aria-pressed="true"] {
    border-color: var(--accent-main);
    background: var(--paper-surface);
    box-shadow: var(--paper-shadow);
}

.cal-tile__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    height: 16px;
}

.cal-tile__name {
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cal-tile__alert {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--status-danger);
}

.cal-tile__days {
    display: flex;
    align-items: baseline;
    gap: 3px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.cal-tile__days strong {
    color: var(--text-main);
    font: 600 19px / 24px var(--font-display, var(--font-ui));
}

.cal-tile__leap {
    margin-inline-start: auto;
    color: var(--text-secondary);
}

.cal-tile__bar {
    height: 2px;
    margin-block-start: 2px;
}

.cal-tile__bar i {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 22%, transparent);
    transform-origin: 0 50%;
    transition: transform var(--motion-move) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.cal-tile[aria-pressed="true"] .cal-tile__bar i {
    background: var(--accent-main);
}

.cal-tile.is-wrong .cal-tile__bar i {
    background: var(--status-danger);
}

@container calendar (max-width: 1000px) {
    .cal-year__months {
        grid-template-columns: repeat(var(--mid), minmax(0, 1fr));
    }
}

@container calendar (max-width: 620px) {
    .cal-year__acts {
        flex-wrap: wrap;
        margin-inline: -8px 0;
    }

    .cal-year__months {
        grid-template-columns: repeat(var(--narrow), minmax(0, 1fr));
        gap: 5px;
    }

    .cal-tile {
        padding-inline: 7px;
    }

    /* 放不下“天”又放得下“闰 37”：有闰年的月让出“天” */
    .has-leap .cal-tile__unit {
        display: none;
    }
}
</style>
