<script setup lang="ts">
/** 历法编辑的月格（同名 .md）：一月一行、一天一格，写着的日子点在格里，放不下的当场标红并列出原话。 */
import {computed} from "vue";

import {Button, DropdownMenu, IconButton, Input, NumberInput} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {addMonth, moveMonth, removeMonth} from "../../calendar-draft";
import type {CalendarDraft, DayMark} from "../../calendar-draft";
import {useCanonText} from "../../text";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    marks: readonly DayMark[];
    why: (prefix: string) => string | null;
    uses: (list: "month" | "era" | "period", id: string) => number;
    disabled: boolean;
}>();
const text = useCanonText();

const daysOf = (value: string): number => (/^\d+$/u.test(value.trim()) ? Number(value) : 0);
/** 闰年里这个月最多几天：多出来的那几格画淡。 */
const longest = (id: string, days: number): number => Math.max(days, ...props.draft.leap.flatMap((rule) => rule.months.filter((month) => month.id === id).map((month) => daysOf(month.days))));
const rows = computed(() => props.draft.months.map((month, index) => {
    const days = daysOf(month.days);
    const own = props.marks.filter((mark) => mark.month === month.id);
    return {
        ...month, index, days, longest: longest(month.id, days),
        dots: [...new Set(own.filter((mark) => !mark.out).map((mark) => mark.day))],
        out: own.filter((mark) => mark.out),
    };
}));
/** 放不下、掉出某个月份末尾的日子：统一收在月份列表下方提示，绝不插进月份条中间打断节奏。 */
const outMarks = computed(() => rows.value.flatMap((row) => row.out.map((mark) => ({monthName: row.name, mark}))));
const widest = computed(() => Math.max(1, ...rows.value.map((row) => Math.max(row.longest, ...row.out.map((mark) => mark.day)))));
const cell = computed(() => 100 / widest.value);
const items = (index: number, id: string): DropdownMenuItemData[] => {
    const used = props.uses("month", id);
    return [
        {id: "up", label: text("storyTime.edit.up"), iconClass: "i-lucide-arrow-up", disabled: index === 0},
        {id: "down", label: text("storyTime.edit.down"), iconClass: "i-lucide-arrow-down", disabled: index === props.draft.months.length - 1},
        {id: "sep", label: "", separator: true},
        {id: "remove", label: text("storyTime.edit.removeMonth"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: props.draft.months.length === 1, ...(used === 0 ? {} : {description: text("storyTime.edit.uses", {count: used})})},
    ];
};
const act = (id: string, index: number): void => {
    if (id === "remove") removeMonth(props.draft, index);
    else moveMonth(props.draft, index, id === "up" ? -1 : 1);
};
const titleOf = (id: string, day: number): string => props.marks.filter((mark) => mark.month === id && mark.day === day).map((mark) => mark.used.text).join("\n");
</script>

<template>
    <section class="cal-months" :aria-label="text('storyTime.edit.months', {count: draft.months.length})">
        <header>
            <h3>{{ text("storyTime.edit.months", {count: draft.months.length}) }}</h3>
            <Button size="sm" variant="ghost" icon-class="i-lucide-plus" :disabled="disabled" data-cal-add-month @click="addMonth(draft, text('storyTime.edit.newMonth', {n: draft.months.length + 1}))">{{ text("storyTime.edit.addMonth") }}</Button>
        </header>
        <ol>
            <li v-for="row in rows" :key="row.id" :data-cal-month="row.id">
                <Input v-model="draft.months[row.index]!.name" size="sm" class="cal-name" :disabled="disabled" :invalid="why(`/months/${row.index}/name`) !== null" :aria-label="text('storyTime.edit.monthName', {n: row.index + 1})" />
                <div class="cal-strip" aria-hidden="true">
                    <i v-if="row.longest > row.days" class="cal-leap" :style="{width: `${row.longest * cell}%`}" />
                    <i v-if="row.days > 0" class="cal-days" :class="{'is-dense': widest > 90}" :style="{width: `${row.days * cell}%`, '--one': `${100 / row.days}%`, '--five': `${500 / row.days}%`}" />
                    <b v-for="day in row.dots" :key="day" :style="{insetInlineStart: `${(day - 0.5) * cell}%`}" :title="titleOf(row.id, day)" />
                    <em v-for="mark in row.out" :key="`${mark.used.change}:${mark.day}`" :style="{insetInlineStart: `${(mark.day - 1) * cell}%`, width: `${cell}%`}" :title="mark.used.text" data-cal-out />
                </div>
                <NumberInput v-model="draft.months[row.index]!.days" size="sm" min="1" class="cal-count" :disabled="disabled" :invalid="why(`/months/${row.index}/days`) !== null" :aria-label="text('storyTime.edit.monthDays', {name: row.name})" :data-cal-days="row.id" />
                <DropdownMenu :items="items(row.index, row.id)" align="end" @select="(id: string) => act(id, row.index)">
                    <IconButton size="sm" icon-class="i-lucide-ellipsis-vertical" :disabled="disabled" :title="text('storyTime.edit.more', {name: row.name})" :aria-label="text('storyTime.edit.more', {name: row.name})" />
                </DropdownMenu>
                <p v-if="why(`/months/${row.index}`) !== null" class="cal-problem" role="status">{{ why(`/months/${row.index}`) }}</p>
            </li>
        </ol>
        <div v-if="outMarks.length > 0" class="cal-out-list" role="status">
            <p v-for="{monthName, mark} in outMarks" :key="`${mark.used.change}:${mark.day}`" class="cal-out-item" data-cal-out-line>
                <span class="i-lucide-triangle-alert size-3.5 shrink-0" aria-hidden="true" />
                <span>{{ text("storyTime.edit.outOfMonth", {beat: mark.used.text, month: monthName, day: mark.day}) }}<q v-if="mark.used.statement.quote !== undefined">{{ mark.used.statement.quote }}</q></span>
            </p>
        </div>
        <p v-if="why('/months') !== null && draft.months.length === 0" class="cal-problem" role="status">{{ why("/months") }}</p>
    </section>
</template>

<style scoped>
.cal-months header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    margin-block-end: 12px;
}

.cal-months h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-lg) / 28px var(--font-display, var(--font-ui));
    font-variant-numeric: tabular-nums;
}

.cal-months ol {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.cal-months li {
    display: grid;
    grid-template-columns: 80px minmax(0, 1fr) 96px 28px;
    align-items: center;
    gap: 0 10px;
}

.cal-strip {
    position: relative;
    height: 22px;
}

.cal-strip > * {
    position: absolute;
    inset-block: 0;
}

.cal-days {
    inset-inline-start: 0;
    border-radius: 3px;
    background:
        linear-gradient(90deg, transparent calc(100% - 1px), var(--bg-panel) 0) 0 0 / var(--one) 100%,
        linear-gradient(90deg, transparent 80%, color-mix(in srgb, var(--text-main) 14%, transparent) 0) 0 0 / var(--five) 100%,
        color-mix(in srgb, var(--text-main) 9%, transparent);
}

.cal-days.is-dense {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.cal-leap {
    inset-inline-start: 0;
    border: 1px dashed var(--border-strong);
    border-radius: 3px;
}

.cal-strip b {
    top: 50%;
    bottom: auto;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--text-main);
    transform: translate(-50%, -50%);
}

.cal-strip em {
    border: 1px solid var(--status-danger);
    border-radius: 2px;
    background: repeating-linear-gradient(135deg, var(--status-danger) 0 1.5px, transparent 1.5px 4px);
}

.cal-problem {
    grid-column: 1 / -1;
    margin: 4px 0 2px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.cal-out-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-block-start: 14px;
    padding: 10px 12px;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: var(--radius-control);
    background: var(--status-danger-bg);
}

.cal-out-item {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.cal-out-item > .i-lucide-triangle-alert {
    align-self: center;
}

.cal-out-item q {
    margin-inline-start: 6px;
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-size: var(--text-sm);
    quotes: "「" "」";
}

@container calendar (max-width: 560px) {
    .cal-months li {
        grid-template-columns: 68px minmax(0, 1fr) 88px 28px;
        gap: 0 6px;
    }
}
</style>
