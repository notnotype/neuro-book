<script setup lang="ts">
/** 历法编辑的年历（同名 .md）：一年的每个月各一张小月历，长短一眼比得出；点进去回到那个月。 */
import {computed} from "vue";

import type {CompiledCalendar} from "@notnotype/nb-time";
import {IconButton} from "@notnotype/nb-ui/components";

import {addMonth, stepMonthDays} from "../../calendar-draft";
import type {CalendarDraft, DayMark} from "../../calendar-draft";
import {baseDays, longestDays, monthPage} from "../../calendar-view";
import type {CalendarView} from "../../calendar-view";
import {useCanonText} from "../../text";
import "./calendar-paper.css";

const props = defineProps<{
    /** 直接改这一份草稿。 */
    draft: CalendarDraft;
    compiled: CompiledCalendar | null;
    live: boolean;
    view: CalendarView;
    marks: readonly DayMark[];
    origin: CalendarView | null;
    why: (prefix: string) => string | null;
    disabled: boolean;
}>();
const emit = defineEmits<{
    /** 打开那个月，停在那一天。 */
    (event: "open", view: CalendarView): void;
}>();
const text = useCanonText();

/** 小月历最多画七行，再长的写还有几天。 */
const MAX = 49;
const cards = computed(() => props.draft.months.map((month, index) => {
    const page = monthPage(props.draft, props.live ? props.compiled : null, {...props.view, month: month.id}, props.marks, props.origin);
    const cells = page.cells.filter((cell) => cell.kind !== "gap");
    const base = baseDays(props.draft, month.id);
    const longest = longestDays(props.draft, month.id);
    const used = props.marks.filter((mark) => mark.month === month.id).length;
    return {
        id: month.id, base,
        name: month.name.trim() === "" ? text("storyTime.edit.newMonth", {n: index + 1}) : month.name,
        cells: cells.length > MAX ? cells.slice(0, MAX - 1) : cells, more: cells.length > MAX ? cells.length - MAX + 1 : 0,
        problem: props.why(`/months/${String(index)}`) ?? (page.fit > 0 ? text("storyTime.edit.tooShort", {month: month.name, days: page.days}) : null),
        note: longest > base ? text("storyTime.edit.leapDays", {days: longest}) : used > 0 ? text("storyTime.edit.uses", {count: used}) : "",
    };
}));
const rows = computed(() => Math.max(1, ...cards.value.map((card) => Math.ceil((card.cells.length + (card.more > 0 ? 1 : 0)) / 7))));
const open = (month: string, day = 1): void => emit("open", {...props.view, month, day});
const add = (): void => addMonth(props.draft, text("storyTime.edit.newMonth", {n: props.draft.months.length + 1}));
</script>

<template>
    <div class="cal-almanac" :style="{'--rows': rows}" data-cal-almanac>
        <article v-for="card in cards" :key="card.id" class="cal-mini nb-surface-paper" :class="{'is-wrong': card.problem !== null}" :data-cal-mini="card.id">
            <header>
                <button type="button" class="cal-mini__name nb-ui-focus-ring-offset" :aria-label="text('storyTime.edit.openMonth', {name: card.name, days: card.base})" :data-cal-open="card.id" @click="open(card.id)">{{ card.name }}</button>
                <div class="cal-mini__days">
                    <IconButton size="xs" icon-class="i-lucide-minus" :disabled="disabled || card.base <= 1" :title="text('storyTime.edit.trimTo', {days: card.base - 1})" :aria-label="`${card.name} ${text('storyTime.edit.trimTo', {days: card.base - 1})}`" :data-cal-less="card.id" @click="stepMonthDays(draft, card.id, -1)" />
                    <span>{{ card.base > 0 ? text("storyTime.edit.daysShort", {days: card.base}) : "—" }}</span>
                    <IconButton size="xs" icon-class="i-lucide-plus" :disabled="disabled" :title="text('storyTime.edit.growTo', {days: card.base + 1})" :aria-label="`${card.name} ${text('storyTime.edit.growTo', {days: card.base + 1})}`" :data-cal-more="card.id" @click="stepMonthDays(draft, card.id, 1)" />
                </div>
            </header>
            <!-- 格子是给指针的近路，键盘走月名那颗：一屏几百个停靠点没法用 -->
            <div class="cal-mini__grid" aria-hidden="true">
                <button v-for="cell in card.cells" :key="cell.day" type="button" tabindex="-1" :class="[`is-${cell.kind}`, {'is-origin': cell.dayOne, 'is-used': cell.here.length > 0}]" :title="[...cell.here, ...cell.elsewhere].map((mark) => mark.used.text).join('\n') || undefined" :data-cal-mini-day="`${card.id}:${cell.day}`" @click="open(card.id, cell.day)">{{ cell.day }}</button>
                <span v-if="card.more > 0">+{{ card.more }}</span>
            </div>
            <p :class="{'cal-problem': card.problem !== null}">{{ card.problem ?? card.note }}</p>
        </article>
        <button type="button" class="cal-mini cal-mini--add nb-ui-focus-ring-offset" :disabled="disabled" data-cal-add-mini @click="add"><span class="i-lucide-plus" aria-hidden="true" />{{ text("storyTime.edit.addMonth") }}</button>
    </div>
</template>

<style scoped>
.cal-almanac {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
}

.cal-mini {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 9px 11px 8px;
    border-radius: var(--radius-panel);
}

.cal-mini.is-wrong {
    border-color: color-mix(in srgb, var(--status-danger) 55%, transparent);
}

.cal-mini header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

.cal-mini__name {
    min-width: 0;
    min-height: 26px;
    margin-inline-start: -6px;
    padding: 0 6px;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    font: 600 15px / 26px var(--font-display, var(--font-ui));
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-mini__name:hover {
    background: var(--bg-hover);
}

.cal-mini__days {
    display: flex;
    flex: none;
    align-items: center;
    margin-inline-end: -5px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.cal-mini__days > span {
    min-width: 38px;
    text-align: center;
    white-space: nowrap;
}

.cal-mini__grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-auto-rows: 24px;
    align-content: start;
    min-height: calc(var(--rows) * 24px);
    margin-block: 5px 4px;
}

.cal-mini__grid > * {
    position: relative;
    min-width: 0;
    padding: 0;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-inline);
    background: none;
    color: var(--text-secondary);
    font: 400 var(--text-xs) / 22px var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
}

.cal-mini__grid > button {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.cal-mini__grid > button:hover {
    background: var(--bg-hover);
}

.cal-mini__grid > .is-used {
    color: var(--text-main);
    font-weight: 600;
}

.cal-mini__grid > .is-used::after {
    position: absolute;
    inset-block-end: 1px;
    inset-inline-start: calc(50% - 1.5px);
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: currentcolor;
    content: "";
}

.cal-mini__grid > .is-leap,
.cal-mini__grid > .is-leap-off {
    border: 1px dashed color-mix(in srgb, var(--status-warning) 55%, transparent);
    color: var(--status-warning);
}

.cal-mini__grid > .is-leap-off {
    color: var(--text-muted);
}

.cal-mini__grid > .is-out {
    border: 1px dashed var(--status-danger);
    color: var(--status-danger);
}

.cal-mini__grid > .is-origin,
.cal-mini__grid > .is-origin:hover {
    background: var(--status-danger);
    color: var(--paper-surface);
    font-weight: 600;
}

.cal-mini > p {
    height: 18px;
    margin: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cal-mini > p.cal-problem {
    color: var(--status-danger);
}

.cal-mini--add {
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 120px;
    border: var(--border-w) dashed var(--border-strong);
    background: none;
    color: var(--text-secondary);
    font: 500 var(--text-sm) / 20px var(--font-ui);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-mini--add:hover:not(:disabled) {
    border-color: var(--accent-main);
    background: var(--accent-bg);
    color: var(--accent-text);
}

.cal-mini--add:disabled {
    opacity: 0.5;
    cursor: default;
}

.cal-mini--add > span {
    width: 18px;
    height: 18px;
}

@container calendar (max-width: 980px) {
    .cal-almanac {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}

@container calendar (max-width: 720px) {
    .cal-almanac {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
    }

    .cal-mini {
        padding-inline: 8px;
    }
}
</style>
