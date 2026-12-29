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
    const hasOrigin = props.origin?.month === month.id;
    const usedNote = used > 0 ? text("storyTime.edit.uses", {count: used}) : "";
    const leapNote = longest > base ? text("storyTime.edit.leapDays", {days: longest}) : "";
    return {
        id: month.id, base, hasOrigin,
        ord: String(index + 1).padStart(2, "0"),
        name: month.name.trim() === "" ? text("storyTime.edit.newMonth", {n: index + 1}) : month.name,
        cells: cells.length > MAX ? cells.slice(0, MAX - 1) : cells, more: cells.length > MAX ? cells.length - MAX + 1 : 0,
        problem: props.why(`/months/${String(index)}`) ?? (page.fit > 0 ? text("storyTime.edit.tooShort", {month: month.name, days: page.days}) : null),
        footStart: hasOrigin ? text("storyTime.edit.dayOneHere") : usedNote !== "" ? usedNote : leapNote,
        footEnd: hasOrigin ? [usedNote, leapNote].filter(Boolean).join(" · ") : usedNote !== "" ? leapNote : "",
    };
}));
const rows = computed(() => Math.max(1, ...cards.value.map((card) => Math.ceil((card.cells.length + (card.more > 0 ? 1 : 0)) / 7))));
const open = (month: string, day = 1): void => emit("open", {...props.view, month, day});
const add = (): void => addMonth(props.draft, text("storyTime.edit.newMonth", {n: props.draft.months.length + 1}));
</script>

<template>
    <div class="cal-almanac" :style="{'--rows': rows}" data-cal-almanac>
        <article v-for="card in cards" :key="card.id" class="cal-mini cal-card" :class="{'is-wrong': card.problem !== null, 'has-origin': card.hasOrigin}" :data-cal-mini="card.id">
            <header>
                <button type="button" class="cal-mini__name nb-ui-focus-ring-offset" :aria-label="text('storyTime.edit.openMonth', {name: card.name, days: card.base})" :data-cal-open="card.id" @click="open(card.id)">
                    <span class="cal-mini__ord">{{ card.ord }}</span>
                    <span class="cal-mini__title">{{ card.name }}</span>
                    <span v-if="card.hasOrigin" class="cal-seal" aria-hidden="true">{{ text("storyTime.edit.seal") }}</span>
                </button>
                <div class="cal-mini__days">
                    <IconButton size="xs" icon-class="i-lucide-minus" :disabled="disabled || card.base <= 1" :title="text('storyTime.edit.trimTo', {days: card.base - 1})" :aria-label="`${card.name} ${text('storyTime.edit.trimTo', {days: card.base - 1})}`" :data-cal-less="card.id" @click="stepMonthDays(draft, card.id, -1)" />
                    <span>{{ card.base > 0 ? text("storyTime.edit.daysShort", {days: card.base}) : "—" }}</span>
                    <IconButton size="xs" icon-class="i-lucide-plus" :disabled="disabled" :title="text('storyTime.edit.growTo', {days: card.base + 1})" :aria-label="`${card.name} ${text('storyTime.edit.growTo', {days: card.base + 1})}`" :data-cal-more="card.id" @click="stepMonthDays(draft, card.id, 1)" />
                </div>
            </header>
            <!-- 格子是给指针的近路，键盘走月名那颗：一屏几百个停靠点没法用 -->
            <div class="cal-mini__grid" aria-hidden="true">
                <button
                    v-for="cell in card.cells"
                    :key="cell.day"
                    type="button"
                    tabindex="-1"
                    :class="[`is-${cell.kind}`, {'is-last': cell.day === card.base && cell.kind === 'day' && !cell.dayOne, 'is-origin': cell.dayOne, 'is-used': cell.here.length > 0}]"
                    :title="[...cell.here, ...cell.elsewhere].map((mark) => mark.used.text).join('\n') || undefined"
                    :data-cal-mini-day="`${card.id}:${cell.day}`"
                    @click="open(card.id, cell.day)"
                >{{ cell.day }}</button>
                <span v-if="card.more > 0" class="cal-mini__more">+{{ card.more }}</span>
            </div>
            <footer class="cal-mini__foot">
                <p v-if="card.problem !== null" class="cal-problem">{{ card.problem }}</p>
                <template v-else>
                    <span :class="{'is-accent': card.hasOrigin}">{{ card.footStart }}</span>
                    <span v-if="card.footEnd !== ''" class="cal-mini__end">{{ card.footEnd }}</span>
                </template>
            </footer>
        </article>
        <button type="button" class="cal-mini cal-mini--add nb-ui-focus-ring-offset" :disabled="disabled" data-cal-add-mini @click="add">
            <span class="i-lucide-plus" aria-hidden="true" />
            <strong>{{ text("storyTime.edit.addMonth") }}</strong>
            <small>{{ text("storyTime.edit.months", {count: draft.months.length}) }}</small>
        </button>
    </div>
</template>

<style scoped>
.cal-almanac {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 9px 10px;
}

.cal-mini {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 7px 11px 6px;
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.cal-mini:hover:not(.cal-mini--add) {
    border-color: color-mix(in srgb, var(--border-strong) 78%, var(--border-color));
}

.cal-mini.has-origin {
    border-color: color-mix(in srgb, var(--accent-main) 40%, var(--border-color));
}

.cal-mini.is-wrong {
    border-color: color-mix(in srgb, var(--status-danger) 55%, var(--border-color));
}

.cal-mini header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-block-end: 5px;
    border-block-end: var(--border-w) solid color-mix(in srgb, var(--divider) 55%, transparent);
}

.cal-mini__name {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    min-height: 26px;
    margin-inline-start: -5px;
    padding: 0 6px;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-mini__name:hover {
    background-color: var(--bg-hover);
}

.cal-mini__ord {
    flex: none;
    color: var(--text-muted);
    font: 500 var(--text-2xs) / 1 var(--font-ui);
    font-variant-numeric: tabular-nums;
}

.cal-mini__title {
    overflow: hidden;
    font: 600 15px / 22px var(--font-display, var(--font-ui));
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cal-mini__days {
    display: inline-flex;
    flex: none;
    align-items: center;
    padding: 1px;
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
}

.cal-mini__days > span {
    min-width: 40px;
    padding-inline: 2px;
    text-align: center;
    white-space: nowrap;
}

.cal-mini__grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-auto-rows: 20px;
    gap: 1px 2px;
    align-content: start;
    min-height: calc(var(--rows) * 21px - 1px);
    margin-block: 4px 3px;
}

.cal-mini__grid > * {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding: 0;
    border: var(--border-w) solid transparent;
    border-radius: calc(var(--radius-inline) + 1px);
    background: none;
    color: var(--text-secondary);
    font: 400 var(--text-xs) / 1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
}

.cal-mini__grid > button {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.cal-mini__grid > button:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
}

.cal-mini__grid > .is-last {
    background-color: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-main);
    font-weight: 500;
}

:root[data-nb-appearance="dark"] .cal-mini__grid > .is-last {
    background-color: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.cal-mini__grid > .is-used {
    padding-block-end: 3px;
    color: var(--text-main);
    font-weight: 600;
}

.cal-mini__grid > .is-used::after {
    position: absolute;
    inset-block-end: 1.5px;
    inset-inline-start: calc(50% - 1.5px);
    width: 3px;
    height: 3px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-main);
    content: "";
}

.cal-mini__grid > .is-leap,
.cal-mini__grid > .is-leap-off {
    border: 1px dashed color-mix(in srgb, var(--status-warning) 55%, transparent);
    color: var(--status-warning);
}

.cal-mini__grid > .is-leap-off {
    border-color: var(--border-strong);
    color: var(--text-muted);
}

.cal-mini__grid > .is-out {
    border: 1px dashed var(--status-danger);
    background-color: var(--status-danger-bg);
    color: var(--status-danger);
    font-weight: 600;
}

.cal-mini__grid > .is-origin,
.cal-mini__grid > .is-origin:hover {
    background-color: var(--accent-main);
    color: var(--text-inverse);
    font-weight: 600;
}

.cal-mini__grid > .is-origin.is-used::after {
    background-color: var(--text-inverse);
}

.cal-mini__more {
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.cal-mini__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 19px;
    margin-block-start: auto;
    padding-block-start: 4px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 46%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 15px;
}

.cal-mini__foot > span,
.cal-mini__foot > p {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cal-mini__foot .is-accent {
    color: var(--accent-text);
    font-weight: 500;
}

.cal-mini__end {
    margin-inline-start: auto;
}

.cal-mini--add {
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 140px;
    border: 1.5px dashed color-mix(in srgb, var(--border-strong) 78%, transparent);
    border-radius: calc(var(--radius-panel) + 2px);
    background-color: color-mix(in srgb, var(--paper-surface) 38%, transparent);
    color: var(--text-secondary);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .cal-mini--add {
    background-color: color-mix(in srgb, var(--paper-surface) 45%, transparent);
}

.cal-mini--add:hover:not(:disabled) {
    border-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-bg) 52%, var(--paper-surface));
    color: var(--accent-text);
}

.cal-mini--add:disabled {
    opacity: 0.5;
    cursor: default;
}

.cal-mini--add > span {
    width: 18px;
    height: 18px;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.cal-mini--add:hover:not(:disabled) > span {
    color: var(--accent-main);
}

.cal-mini--add strong {
    font: 600 var(--text-xs) / 18px var(--font-ui);
}

.cal-mini--add small {
    color: var(--text-muted);
    font: 400 var(--text-2xs) / 16px var(--font-ui);
}

@container calendar (max-width: 1020px) {
    .cal-almanac {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}

@container calendar (max-width: 740px) {
    .cal-almanac {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }
}

@container calendar (max-width: 480px) {
    .cal-almanac {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
