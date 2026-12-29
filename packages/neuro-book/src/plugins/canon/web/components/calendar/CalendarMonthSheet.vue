<script setup lang="ts">
/** 历法编辑的一页月历（同名 .md）：一天一格，月末加一天、减一天；写着的日子点在格里，放不下的留在月末之后。 */
import {computed, nextTick, ref, watch} from "vue";

import type {CompiledCalendar} from "@notnotype/nb-time";
import {Button, DropdownMenu, IconButton, Input, NumberInput, Popover} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {daysAnchor, fitMonth, MAX_DAYS, moveMonth, removeMonth, setMonthDays, stepMonthDays} from "../../calendar-draft";
import type {CalendarDraft, DayMark, DaysAnchor} from "../../calendar-draft";
import {baseDays, dateOf, dayNumberOf, longerYearNear, longestDays, MAX_CELLS, monthPage, pageRows, viewOfDayNumber, viewText, yearText} from "../../calendar-view";
import type {CalendarView, DayCell} from "../../calendar-view";
import {useCanonText} from "../../text";
import "./calendar-paper.css";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    /** 最近一份读得成的历法。 */
    compiled: CompiledCalendar | null;
    /** `compiled` 就是草稿现在的样子；不是时格子只按填着的天数画。 */
    live: boolean;
    view: CalendarView;
    marks: readonly DayMark[];
    /** 第 1 天在哪；没定或读不成时为 null。 */
    origin: CalendarView | null;
    why: (prefix: string) => string | null;
    uses: (list: "month" | "era" | "period", id: string) => number;
    disabled: boolean;
}>();
const emit = defineEmits<{(event: "update:view", view: CalendarView): void}>();
const text = useCanonText();

const index = computed(() => props.draft.months.findIndex((month) => month.id === props.view.month));
const month = computed(() => props.draft.months[index.value]!);
const name = computed(() => (month.value.name.trim() === "" ? text("storyTime.edit.newMonth", {n: index.value + 1}) : month.value.name));
const base = computed(() => baseDays(props.draft, props.view.month));
const longest = computed(() => longestDays(props.draft, props.view.month));
const page = computed(() => monthPage(props.draft, props.live ? props.compiled : null, props.view, props.marks, props.origin));
const rows = computed(() => pageRows(props.draft, props.marks));
/** “加一天”和日子排在同一列里，键不变：连着按它长天数时，焦点一直在它上面。 */
const slots = computed<readonly {readonly key: string; readonly cell: DayCell | null}[]>(() => {
    const cells = page.value.cells.map((cell) => ({key: String(cell.day), cell: cell as DayCell | null}));
    return page.value.days >= MAX_CELLS ? cells : cells.toSpliced(page.value.growAt, 0, {key: "grow", cell: null});
});
const growsNext = computed(() => page.value.cells[page.value.days]?.day !== page.value.days + 1);
const selected = computed(() => page.value.cells.find((cell) => cell.day === props.view.day));
const pick = (day: number): void => emit("update:view", {...props.view, day});

const grid = ref<HTMLElement | null>(null);

/* ---------- 翻月 ---------- */
const turn = (by: 1 | -1): void => {
    const count = props.draft.months.length;
    const to = index.value + by;
    const year = props.view.year + (to < 0 ? -1 : to >= count ? 1 : 0);
    emit("update:view", {year, month: props.draft.months[(to + count) % count]!.id, day: 1});
};
const items = computed<DropdownMenuItemData[]>(() => {
    const used = props.uses("month", month.value.id);
    return [
        {id: "up", label: text("storyTime.edit.up"), iconClass: "i-lucide-arrow-left", disabled: index.value === 0},
        {id: "down", label: text("storyTime.edit.down"), iconClass: "i-lucide-arrow-right", disabled: index.value === props.draft.months.length - 1},
        {id: "sep", label: "", separator: true},
        {id: "remove", label: text("storyTime.edit.removeMonth"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: props.draft.months.length === 1, ...(props.draft.months.length === 1 ? {description: text("storyTime.edit.keepOneMonth")} : used === 0 ? {} : {description: text("storyTime.edit.uses", {count: used})})},
    ];
});
const act = (id: string): void => {
    if (id !== "remove") return moveMonth(props.draft, index.value, id === "up" ? -1 : 1);
    const next = props.draft.months[index.value === 0 ? 1 : index.value - 1]!.id;
    const gone = index.value;
    emit("update:view", {...props.view, month: next, day: 1});
    removeMonth(props.draft, gone);
};

/* ---------- 改天数 ---------- */
/**
 * 在天数框里打字时，闰年多出的几天一直照打字之前的差算；离开框或换了月就重新取。取没取过另外记：框里原来就填得不对时取到的是 null，
 * 不能等打到半截的“3”再取一次。
 */
let anchored = false;
let anchor: DaysAnchor | null = null;
/** 上次在这里写完时闰年那几格的样子；别处改过它们，记着的差就作废。 */
let leapWas = "";
const leapNow = (): string => JSON.stringify(props.draft.leap);
const letGo = (): void => {
    anchored = false;
    anchor = null;
};
/** 离开框时填得不对的，记着的差先留着：回来填好还接得上。 */
const leaveDays = (): void => {
    if (base.value >= 1) letGo();
};
/** 闰年天数跟着平年变成了几天，写在说明那一行里。 */
const followed = ref<number | null>(null);
const change = (edit: () => void): void => {
    const before = longest.value;
    edit();
    if (longest.value !== before && longest.value > base.value) followed.value = longest.value;
};
const typeDays = (value: string): void => {
    if (anchored && leapNow() !== leapWas) letGo();
    if (!anchored) anchor = daysAnchor(props.draft, props.view.month);
    anchored = true;
    change(() => setMonthDays(props.draft, props.view.month, value, anchor));
    leapWas = leapNow();
};
/** 刚长出来的那一格占了“加一天”原来的位置，而且已经选中：指针没移开又接着点，点的还是“加一天”。 */
const REPEAT = 1000;
const grown = ref<number | null>(null);
let repeat: {readonly day: number; readonly at: number} | null = null;
const stopRepeat = (event: PointerEvent): void => {
    // 手指抬起也算离开，触屏只看隔了多久
    if (event.pointerType !== "touch") repeat = null;
};
watch([() => props.view.month, () => props.draft], () => {
    letGo();
    followed.value = null;
    grown.value = null;
    repeat = null;
});
const grow = (event: Event): void => {
    letGo();
    // 改之前先算好新的一天：`compiled` 要等父组件重画才换成新的，改完马上读还是旧天数
    const day = page.value.days + 1;
    change(() => stepMonthDays(props.draft, props.view.month, 1));
    grown.value = day;
    repeat = {day, at: event.timeStamp};
    pick(day);
};
const fit = (day: number): void => {
    letGo();
    change(() => fitMonth(props.draft, props.view.month, day));
    pick(day);
};
const press = (cell: DayCell, event: Event): void => {
    if (repeat?.day === cell.day && event.timeStamp - repeat.at < REPEAT && !props.disabled) return grow(event);
    if (cell.kind === "gap" && !props.disabled) return fit(cell.day);
    const other = cell.kind === "leap-off" && props.compiled !== null ? longerYearNear(props.compiled, props.view.month, props.view.year) : null;
    emit("update:view", {...props.view, day: cell.day, ...(other === null ? {} : {year: other})});
};

/* ---------- 键盘 ---------- */
const MOVES: Readonly<Record<string, number>> = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7};
const onKey = async (event: KeyboardEvent): Promise<void> => {
    const last = page.value.days;
    if (event.key === "PageUp" || event.key === "PageDown") turn(event.key === "PageUp" ? -1 : 1);
    else {
        const to = event.key === "Home" ? 1 : event.key === "End" ? last : MOVES[event.key] === undefined ? null : props.view.day + MOVES[event.key]!;
        if (to === null) return;
        if (to >= 1 && (to <= last || page.value.cells.some((cell) => cell.day === to))) pick(to);
    }
    event.preventDefault();
    await nextTick();
    grid.value?.querySelector<HTMLElement>(`[data-cal-day="${String(props.view.day)}"]`)?.focus();
};

/* ---------- 写着的日子 ---------- */
const outs = computed(() => props.marks.filter((mark) => mark.out && mark.month === props.view.month));
const outText = computed(() => {
    const [first] = outs.value;
    if (first !== undefined) return text("storyTime.edit.outOfMonth", {beat: first.used.text, month: name.value, day: first.day});
    return page.value.fit > 0 ? text("storyTime.edit.outDayOne", {month: name.value, day: page.value.fit}) : "";
});
const problem = computed(() => (index.value < 0 ? null : props.why(`/months/${String(index.value)}`)));
/** 选中那一天写着的事，这一年的排在前面。 */
const beats = computed(() => (selected.value === undefined ? [] : [...selected.value.here, ...selected.value.elsewhere].map((mark) => {
    const {era, year} = mark.used.statement;
    const start = era === undefined ? 1 : (props.compiled?.era(era)?.start ?? 1);
    return {key: `${mark.used.change}:${String(year)}`, text: mark.used.text, quote: mark.used.statement.quote ?? null, year: selected.value!.elsewhere.includes(mark) && props.compiled !== null ? yearText(props.compiled, start + year - 1) : null};
})));
const cellLabel = (cell: DayCell): string => [
    text("storyTime.edit.dayLabel", {month: name.value, day: cell.day}),
    ...(cell.kind === "gap" ? [text("storyTime.edit.growTo", {days: cell.day})] : []),
    ...(cell.kind === "leap" ? [text("storyTime.edit.legendLeap")] : []),
    ...(cell.kind === "leap-off" ? [text("storyTime.edit.notThisYear")] : []),
    ...(cell.kind === "out" ? [text("storyTime.edit.tooShort", {month: name.value, days: page.value.days})] : []),
    ...(cell.dayOne ? [text("storyTime.edit.dayOneHere")] : []),
    ...[...cell.here, ...cell.elsewhere].map((mark) => mark.used.text),
].join(text("storyTime.edit.comma"));

/* ---------- 第 1 天与第 N 天 ---------- */
const real = computed(() => selected.value?.kind === "day" || selected.value?.kind === "leap");
/** 能拿来数天数的第 1 天。`origin` 在那个月放不下它时也有值，只用来画出它掉在哪；拿它去数，结果是错的，nb-time 也会抛错。 */
const validOrigin = computed(() => (props.why("/dayOne") === null ? props.origin : null));
const number = computed(() => (props.compiled === null || !props.live || validOrigin.value === null || !real.value ? null : dayNumberOf(props.compiled, validOrigin.value, props.view)));
const numberText = computed(() => {
    const n = number.value;
    if (n === null) return null;
    return n === 1 ? text("storyTime.edit.dayOneHere") : n > 1 ? text("storyTime.edit.dayNumber", {n}) : text("storyTime.edit.beforeDayOne", {n: 1 - n});
});
const makeDayOne = (): void => {
    if (props.compiled === null) return;
    const date = dateOf(props.compiled, props.view);
    props.draft.dayOne = {era: date.era ?? "", year: String(date.year), month: date.month, day: String(date.day)};
};
/** 框里平时写着选中那一天是第几天；正在打字时听打字的。 */
const typed = ref<string | null>(null);
const goDay = (n: number): void => {
    if (props.compiled === null || validOrigin.value === null || !props.live) return;
    const view = viewOfDayNumber(props.compiled, dateOf(props.compiled, validOrigin.value), n);
    if (view !== null) emit("update:view", view);
};
const typeDay = (value: string): void => {
    typed.value = value;
    if (/^[1-9]\d{0,8}$/u.test(value.trim())) goDay(Number(value));
};
const jump = (n: number): void => {
    typed.value = null;
    goDay(n);
};
</script>

<template>
    <article class="cal-sheet cal-card" :aria-label="name" :data-cal-month="view.month">
        <header>
            <div class="cal-sheet__pager">
                <IconButton size="sm" icon-class="i-lucide-chevron-left" :title="text('storyTime.edit.prevMonth')" :aria-label="text('storyTime.edit.prevMonth')" data-cal-month-prev @click="turn(-1)" />
                <IconButton size="sm" icon-class="i-lucide-chevron-right" :title="text('storyTime.edit.nextMonth')" :aria-label="text('storyTime.edit.nextMonth')" data-cal-month-next @click="turn(1)" />
            </div>
            <label class="cal-sheet__name"><Input v-model="month.name" variant="inline" :disabled="disabled" :invalid="why(`/months/${index}/name`) !== null" :aria-label="text('storyTime.edit.monthName', {n: index + 1})" data-cal-month-name /><span v-if="!disabled" class="i-lucide-pencil cal-sheet__pencil" aria-hidden="true" /></label>
            <span class="cal-sheet__order">{{ text("storyTime.edit.order", {n: index + 1, count: draft.months.length}) }}</span>
            <div class="cal-sheet__days" @focusout="leaveDays">
                <NumberInput :model-value="month.days" size="sm" min="1" :max="String(MAX_DAYS)" class="cal-sheet__num" :disabled="disabled" :invalid="why(`/months/${index}/days`) !== null" :aria-label="text('storyTime.edit.monthDays', {name})" :data-cal-days="view.month" @update:model-value="typeDays" />
                <span>{{ text("storyTime.edit.days") }}</span>
                <DropdownMenu :items="items" align="end" @select="act">
                    <IconButton size="sm" icon-class="i-lucide-ellipsis-vertical" :disabled="disabled" :title="text('storyTime.edit.more', {name})" :aria-label="text('storyTime.edit.more', {name})" data-cal-month-menu />
                </DropdownMenu>
            </div>
        </header>

        <div class="cal-sheet__note" :class="{'is-alert': problem !== null || outText !== ''}" role="status">
            <p v-if="problem !== null" class="cal-problem">{{ problem }}</p>
            <template v-else-if="outText !== ''">
                <p class="cal-sheet__out" data-cal-out-line><span class="i-lucide-triangle-alert" aria-hidden="true" /><span class="cal-sheet__out-text">{{ outText }}<q v-if="outs[0]?.used.statement.quote !== undefined">{{ outs[0].used.statement.quote }}</q><template v-if="outs.length > 1">{{ text("storyTime.edit.outMore", {count: outs.length}) }}</template></span></p>
                <Button size="xs" variant="secondary" :disabled="disabled" data-cal-fit @click="fit(page.fit)">{{ text("storyTime.edit.fit", {days: page.fit}) }}</Button>
            </template>
            <template v-else>
                <p class="cal-sheet__lengths"><template v-if="longest > base"><span>{{ text("storyTime.edit.common", {days: base}) }}</span><span :data-cal-followed="followed === longest ? '' : undefined">{{ text(followed === longest ? "storyTime.edit.leapFollowed" : "storyTime.edit.leapDays", {days: longest}) }}</span></template><span v-else-if="page.days > MAX_CELLS">{{ text("storyTime.edit.cellsCut", {count: MAX_CELLS}) }}</span></p>
                <ul class="cal-sheet__legend" aria-hidden="true">
                    <li v-if="origin !== null"><span class="cal-seal">{{ text("storyTime.edit.seal") }}</span>{{ text("storyTime.edit.dayOne") }}</li>
                    <li v-if="longest > base"><span class="cal-leap-tag">{{ text("storyTime.edit.leapMark") }}</span>{{ text("storyTime.edit.legendLeap") }}</li>
                    <li v-if="marks.length > 0"><i class="cal-ink" />{{ text("storyTime.edit.legendUsed") }}</li>
                </ul>
            </template>
        </div>

        <div ref="grid" class="cal-grid" :class="{'is-dense': page.cells.length > 56}" :style="{'--rows': rows}" role="group" :aria-label="name" data-cal-grid @keydown="onKey">
            <template v-for="{key, cell} in slots" :key="key">
                <button v-if="cell === null" type="button" class="cal-day cal-day--grow nb-ui-focus-ring-offset" :disabled="disabled" :aria-label="text('storyTime.edit.growTo', {days: page.days + 1})" data-cal-grow @keydown.stop @click="grow">
                    <span class="cal-day__num"><span class="i-lucide-plus" aria-hidden="true" /><template v-if="growsNext">{{ page.days + 1 }}</template></span>
                    <span class="cal-day__foot">{{ text("storyTime.edit.addDay") }}</span>
                </button>
                <div v-else class="cal-slot" :class="{'is-new': grown === cell.day}" @pointerleave="stopRepeat">
                    <button
                        type="button"
                        class="cal-day nb-ui-focus-ring-offset"
                        :class="[`is-${cell.kind}`, {'is-origin': cell.dayOne}]"
                        :tabindex="cell.day === (selected?.day ?? 1) ? 0 : -1"
                        :aria-pressed="cell.day === view.day"
                        :aria-label="cellLabel(cell)"
                        :title="[...cell.here, ...cell.elsewhere].map((mark) => mark.used.text).join('\n') || undefined"
                        :data-cal-day="cell.day"
                        :data-cal-out="cell.kind === 'out' ? '' : undefined"
                        @click="press(cell, $event)"
                    >
                        <span class="cal-day__top">
                            <span class="cal-day__num">{{ cell.day }}</span>
                            <span v-if="cell.dayOne" class="cal-seal" data-cal-seal>{{ text("storyTime.edit.seal") }}</span>
                            <span v-else-if="cell.kind === 'leap' || cell.kind === 'leap-off'" class="cal-leap-tag">{{ text("storyTime.edit.leapMark") }}</span>
                        </span>
                        <span class="cal-day__foot">
                            <template v-if="cell.here.length > 0"><i class="cal-ink" /><span class="cal-day__beat">{{ cell.here[0]!.used.text }}</span></template>
                            <i v-else-if="cell.elsewhere.length > 0" class="cal-ink is-hollow" />
                        </span>
                    </button>
                </div>
            </template>
        </div>

        <footer>
            <div class="cal-picked" aria-live="polite" data-cal-picked>
                <p class="cal-picked__date"><strong>{{ compiled === null ? text("storyTime.edit.dayLabel", {month: name, day: view.day}) : viewText(compiled, view, name) }}</strong><span v-if="numberText !== null" :class="{'is-origin': number === 1}">{{ numberText }}</span></p>
                <p class="cal-picked__beat">
                    <span v-if="selected?.kind === 'out'" class="is-wrong">{{ text("storyTime.edit.tooShort", {month: name, days: page.days}) }}</span>
                    <template v-if="beats.length > 0"><span class="cal-picked__text"><template v-if="beats[0]!.year !== null">{{ beats[0]!.year }}{{ text("storyTime.edit.comma") }}</template>{{ beats[0]!.text }}<q v-if="beats[0]!.quote !== null">{{ beats[0]!.quote }}</q></span>
                        <Popover v-if="beats.length > 1" align="start" :title="viewText(compiled!, view, name)">
                            <template #trigger><button type="button" class="cal-picked__more nb-ui-focus-ring-offset" data-cal-beats>{{ text("storyTime.edit.beatsMore", {count: beats.length}) }}</button></template>
                            <ul class="cal-picked__list"><li v-for="beat in beats" :key="beat.key"><span v-if="beat.year !== null">{{ beat.year }}</span>{{ beat.text }}<q v-if="beat.quote !== null">{{ beat.quote }}</q></li></ul>
                        </Popover>
                    </template>
                    <template v-else-if="selected?.kind !== 'out'">{{ text("storyTime.edit.noBeats") }}</template>
                </p>
            </div>
            <Button size="sm" variant="secondary" icon-class="i-lucide-flag" :disabled="disabled || !live || !real || number === 1" data-cal-make-day-one @click="makeDayOne">{{ text("storyTime.edit.makeDayOne") }}</Button>
            <div class="cal-go">
                <template v-if="validOrigin !== null">
                    <span>{{ text("storyTime.edit.goDayBefore") }}</span>
                    <Input :model-value="typed ?? (number !== null && number > 0 ? String(number) : '')" size="sm" inputmode="numeric" class="cal-go__num" :disabled="!live" :aria-label="text('storyTime.edit.goDay')" data-cal-go @update:model-value="typeDay" @blur="typed = null" @keydown.enter="typed = null" />
                    <span v-if="text('storyTime.edit.goDayAfter').trim() !== ''">{{ text("storyTime.edit.goDayAfter") }}</span>
                    <Button v-for="n in [1, 42, 100]" :key="n" size="sm" variant="secondary" class="cal-go__chip" :disabled="!live" :aria-label="text('storyTime.edit.dayNumber', {n})" :title="text('storyTime.edit.dayNumber', {n})" :data-cal-go-to="n" @click="jump(n)">{{ text("storyTime.edit.goDayChip", {n}) }}</Button>
                    <Button size="sm" variant="secondary" class="cal-go__chip" :disabled="!live" :aria-label="text('storyTime.edit.plusTen')" :title="text('storyTime.edit.plusTen')" data-cal-go-ten @click="jump(Math.max(1, (number ?? 0) + 10))">{{ text("storyTime.edit.plusTenShort") }}</Button>
                </template>
                <span v-else class="cal-go__hint" data-cal-go-hint>{{ text(draft.dayOne !== null && why("/dayOne") !== null ? "storyTime.edit.goDayFix" : "storyTime.edit.goDayNeeds") }}</span>
            </div>
        </footer>
    </article>
</template>

<style scoped>
.cal-sheet {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 12px 18px 14px;
}

.cal-sheet > header {
    display: flex;
    align-items: center;
    gap: 8px;
}

.cal-sheet__pager {
    display: flex;
    gap: 1px;
    margin-inline-start: -4px;
}

.cal-sheet__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: 0 1 auto;
    min-width: 0;
    padding-inline-start: 8px;
    color: var(--text-main);
    font: 600 21px / 28px var(--font-display, var(--font-ui));
}

.cal-sheet__name :deep(input) {
    field-sizing: content;
    min-width: 2em;
    max-width: 176px;
}

/* 月名看着像标题：轻轻一支笔说明它能改，正在改时让开 */
.cal-sheet__pencil {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    cursor: text;
    transition: opacity var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.cal-sheet__name:hover .cal-sheet__pencil {
    color: var(--text-secondary);
}

.cal-sheet__name:focus-within .cal-sheet__pencil {
    opacity: 0;
}

.cal-sheet__order {
    padding: 1px 7px;
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    white-space: nowrap;
}

.cal-sheet__days {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    margin-inline: auto -6px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.cal-sheet__num {
    width: 102px;
}

/* 错、掉出去的日子、平年闰年各几天都写在这一行：最小高度稳定，下面的格子不动。 */
.cal-sheet__note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 28px;
    margin-block: 5px 7px;
    padding-block: 2px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.cal-sheet__note.is-alert {
    padding: 5px 10px;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--status-danger-bg) 72%, var(--paper-surface));
}

.cal-sheet__note p {
    margin: 0;
}

.cal-sheet__out {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--status-danger);
}

.cal-sheet__out > .i-lucide-triangle-alert {
    flex: none;
    width: 14px;
    height: 14px;
}

.cal-sheet__out-text {
    overflow: hidden;
    line-height: 17px;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.cal-sheet q {
    margin-inline: 6px;
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-style: normal;
    quotes: "「" "」";
}

.cal-sheet__lengths {
    display: flex;
    gap: 12px;
    font-variant-numeric: tabular-nums;
}

.cal-sheet__legend {
    display: flex;
    gap: 14px;
    margin: 0 0 0 auto;
    padding: 0;
    color: var(--text-muted);
    list-style: none;
}

.cal-sheet__legend li {
    display: flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
}

.cal-leap-tag {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 3px;
    border: 1px dashed color-mix(in srgb, var(--status-warning) 56%, transparent);
    border-radius: var(--radius-inline);
    background-color: color-mix(in srgb, var(--status-warning-bg) 70%, transparent);
    color: var(--status-warning);
    font: 500 10px / 14px var(--font-ui);
}

.cal-grid {
    --cell-h: 47px;
    --cell-gap: 5px;

    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-auto-rows: var(--cell-h);
    gap: var(--cell-gap);
    align-content: start;
    min-height: calc(var(--rows) * (var(--cell-h) + var(--cell-gap)) - var(--cell-gap));
}

.cal-grid.is-dense {
    --cell-h: 38px;
}

.cal-slot {
    position: relative;
    min-width: 0;
}

.cal-slot.is-new {
    animation: cal-day-in var(--motion-move) var(--ease-layout);
}

@keyframes cal-day-in {
    from {
        opacity: 0;
        scale: 0.86;
    }
}

.cal-day {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 100%;
    height: 100%;
    min-width: 0;
    padding: 5px 7px 4px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 64%, transparent);
    border-radius: calc(var(--radius-control) + 1px);
    background-color: color-mix(in srgb, var(--bg-subtle) 64%, var(--paper-surface));
    color: var(--text-main);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .cal-day {
    border-color: color-mix(in srgb, var(--border-strong) 46%, transparent);
    background-color: color-mix(in srgb, var(--bg-input) 58%, var(--paper-surface));
}

.cal-day:hover {
    border-color: var(--border-strong);
    background-color: color-mix(in srgb, var(--bg-hover) 58%, var(--paper-surface));
}

:root[data-nb-appearance="dark"] .cal-day:hover {
    border-color: var(--border-strong);
    background-color: var(--bg-hover);
}

.cal-day.is-leap,
.cal-day.is-leap-off {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--status-warning) 50%, transparent);
    background-color: color-mix(in srgb, var(--status-warning-bg) 55%, var(--paper-surface));
}

.cal-day.is-leap-off,
.cal-day.is-gap {
    color: var(--text-muted);
}

.cal-day.is-gap {
    border-style: dashed;
    background-color: transparent;
}

.cal-day.is-out {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--status-danger) 65%, transparent);
    background-color: color-mix(in srgb, var(--status-danger-bg) 78%, var(--paper-surface));
    color: var(--status-danger);
}

.cal-day.is-origin {
    border-color: color-mix(in srgb, var(--accent-main) 44%, var(--border-color));
    background-color: color-mix(in srgb, var(--accent-bg) 74%, var(--paper-surface));
}

:root[data-nb-appearance="dark"] .cal-day.is-origin {
    border-color: color-mix(in srgb, var(--accent-main) 52%, var(--border-color));
    background-color: color-mix(in srgb, var(--accent-bg) 52%, var(--bg-input));
}

.cal-day.is-origin .cal-seal {
    border-color: transparent;
    background-color: var(--accent-main);
    color: var(--text-inverse);
}

.cal-day[aria-pressed="true"] {
    border-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-bg) 48%, var(--paper-surface));
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--accent-main) 26%, transparent),
        0 2px 7px -2px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

:root[data-nb-appearance="dark"] .cal-day[aria-pressed="true"] {
    border-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-bg) 68%, var(--bg-input));
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--accent-main) 34%, transparent),
        0 2px 8px -2px color-mix(in srgb, var(--shadow-color) 46%, transparent);
}

.cal-day.is-origin .cal-day__num,
.cal-day[aria-pressed="true"] .cal-day__num {
    color: var(--accent-text);
    font-weight: 600;
}

.cal-day.is-out .cal-day__num {
    color: var(--status-danger);
    font-weight: 600;
}

.cal-day__top,
.cal-day__foot {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}

.cal-day__top {
    justify-content: space-between;
}

.cal-day__num {
    display: inline-flex;
    align-items: center;
    font: 500 15px / 18px var(--font-display, var(--font-ui));
    font-variant-numeric: tabular-nums;
}

.cal-day__foot {
    height: 15px;
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 15px;
}

.cal-day__beat {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-dense .cal-day {
    flex-direction: row;
    align-items: center;
}

.is-dense .cal-day__beat {
    display: none;
}

.cal-day--grow,
:root[data-nb-appearance="dark"] .cal-day--grow {
    align-items: center;
    justify-content: center;
    border-style: dashed;
    border-color: color-mix(in srgb, var(--border-strong) 82%, transparent);
    background-color: transparent;
    color: var(--text-secondary);
}

.cal-day--grow:hover,
:root[data-nb-appearance="dark"] .cal-day--grow:hover {
    border-color: var(--accent-main);
    background-color: var(--accent-bg);
    color: var(--accent-text);
}

.cal-day--grow .cal-day__num > span {
    width: 14px;
    height: 14px;
}

.cal-day--grow .cal-day__foot {
    color: inherit;
}

.cal-sheet > footer {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 9px 14px;
    margin: 11px -18px -14px;
    padding: 10px 18px 11px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 80%, transparent);
    border-radius: 0 0 calc(var(--radius-panel) + 1px) calc(var(--radius-panel) + 1px);
    background-color: color-mix(in srgb, var(--bg-subtle) 54%, var(--paper-surface));
}

:root[data-nb-appearance="dark"] .cal-sheet > footer {
    background-color: color-mix(in srgb, var(--bg-sidebar) 62%, var(--paper-surface));
}

.cal-picked {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.cal-picked p {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 22px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    white-space: nowrap;
}

.cal-picked__date strong {
    overflow: hidden;
    color: var(--text-main);
    font-weight: 600;
    text-overflow: ellipsis;
}

.cal-picked__date span {
    padding: 1px 7px;
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
}

.cal-picked .is-origin {
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.cal-picked .is-wrong {
    color: var(--status-danger);
}

.cal-picked__beat {
    font-size: var(--text-xs) !important;
}

.cal-picked__text {
    overflow: hidden;
    text-overflow: ellipsis;
}

.cal-picked__more {
    min-height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-picked__more:hover {
    background-color: var(--bg-hover);
}

.cal-picked__list {
    display: grid;
    gap: 6px;
    max-width: 340px;
    margin: 0;
    padding: 0;
    font-size: var(--text-sm);
    line-height: 20px;
    list-style: none;
}

.cal-picked__list span {
    margin-inline-end: 8px;
    color: var(--text-secondary);
}

.cal-picked__list q {
    margin-inline-start: 6px;
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-style: normal;
    quotes: "「" "」";
}

.cal-go {
    display: flex;
    flex-wrap: wrap;
    grid-column: 1 / -1;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding-block-start: 9px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.cal-go__num {
    width: 68px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}

.cal-go__hint {
    color: var(--text-muted);
    white-space: normal;
}

.cal-go__chip {
    font-variant-numeric: tabular-nums;
}

@container calendar (max-width: 620px) {
    .cal-sheet {
        padding: 12px 12px 14px;
    }

    .cal-sheet__order,
    .cal-day__beat {
        display: none;
    }

    .cal-sheet__legend {
        gap: 10px;
    }

    /* 平年闰年各几天比图例要紧，一行只放得下一样 */
    .cal-sheet__lengths:has(span) + .cal-sheet__legend {
        display: none;
    }

    .cal-sheet__num {
        width: 90px;
    }

    .cal-go__num {
        width: 58px;
    }

    .cal-grid {
        --cell-gap: 4px;
    }

    .cal-day {
        padding-inline: 3px;
    }

    .cal-day__top {
        gap: 1px;
    }

    /* 手机上一格不到 50 像素：两位数旁边的印和闰字小一号 */
    .cal-grid :is(.cal-seal, .cal-leap-tag) {
        min-width: 14px;
        height: 14px;
        padding: 0 2px;
        font-size: 9px;
        line-height: 12px;
    }

    .cal-picked p {
        flex-wrap: wrap;
        height: auto;
        min-height: 22px;
        gap: 2px 8px;
        white-space: normal;
    }

    .cal-day--grow .cal-day__foot {
        display: none;
    }

    .cal-sheet > footer {
        grid-template-columns: minmax(0, 1fr);
        margin: 12px -12px -14px;
        padding: 10px 12px 11px;
    }

    .cal-sheet > footer > :deep(button) {
        justify-self: start;
    }
}
</style>
