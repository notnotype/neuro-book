<script setup lang="ts">
/** 历法编辑的起步历法（同名 .md）：几份能直接套用的历法，每张卡画出它各月的长短。 */
import {computed} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import {sameCalendar} from "../../calendar-draft";
import type {CalendarDraft} from "../../calendar-draft";
import {CALENDAR_TEMPLATES, TEMPLATE_CALENDARS} from "../../calendar-templates";
import type {CalendarTemplate} from "../../calendar-templates";
import {useCanonText} from "../../text";
import "./calendar-paper.css";

const props = defineProps<{
    /** 草稿和哪一份一样就标出哪一份；源文字读不成时为 null。 */
    draft: CalendarDraft | null;
    disabled: boolean;
}>();
const emit = defineEmits<{
    (event: "pick", template: CalendarTemplate): void;
    (event: "close"): void;
}>();
const text = useCanonText();

const cards = CALENDAR_TEMPLATES.map((id) => {
    const days = TEMPLATE_CALENDARS[id].months.map((month) => month.days);
    const [low, high] = [Math.min(...days), Math.max(...days)];
    return {id, total: days.reduce((sum, one) => sum + one, 0), bars: days.map((one) => (high === low ? 0.7 : 0.45 + (0.55 * (one - low)) / (high - low)))};
});
const current = computed(() => (props.draft === null ? null : (CALENDAR_TEMPLATES.find((id) => sameCalendar(props.draft!, TEMPLATE_CALENDARS[id])) ?? null)));
</script>

<template>
    <section class="cal-starter cal-card" :aria-label="text('storyTime.edit.starter')" data-cal-starter>
        <header>
            <div class="cal-starter__head">
                <span class="i-lucide-layout-template cal-starter__icon" aria-hidden="true" />
                <h3>{{ text("storyTime.edit.starter") }}</h3>
            </div>
            <IconButton size="xs" icon-class="i-lucide-x" :title="text('storyTime.edit.closeStarter')" :aria-label="text('storyTime.edit.closeStarter')" data-cal-starter-close @click="emit('close')" />
        </header>
        <div class="cal-starter__cards">
            <button v-for="card in cards" :key="card.id" type="button" class="nb-ui-focus-ring-offset" :aria-pressed="card.id === current" :disabled="disabled" :data-cal-template="card.id" @click="emit('pick', card.id)">
                <span class="cal-starter__top"><strong>{{ text(`storyTime.template.${card.id}.title`) }}</strong><span class="cal-starter__sum">{{ text("storyTime.edit.yearShape", {months: card.bars.length, days: card.total}) }}</span></span>
                <span class="cal-starter__note">{{ text(`storyTime.template.${card.id}.note`) }}</span>
                <span class="cal-starter__bars" aria-hidden="true"><i v-for="(height, index) in card.bars" :key="index" :style="{height: `${height * 100}%`}" /></span>
            </button>
        </div>
    </section>
</template>

<style scoped>
.cal-starter {
    margin-block-end: 12px;
    padding: 11px 14px 13px;
}

.cal-starter header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-block-end: 9px;
}

.cal-starter__head {
    display: inline-flex;
    align-items: center;
    gap: 8px;
}

.cal-starter__icon {
    width: 15px;
    height: 15px;
    color: var(--accent-main);
}

.cal-starter h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-ui);
}

.cal-starter__cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
}

.cal-starter__cards button {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    padding: 10px 12px 11px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 72%, transparent);
    border-radius: calc(var(--radius-control) + 2px);
    background-color: color-mix(in srgb, var(--bg-subtle) 58%, var(--paper-surface));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .cal-starter__cards button {
    border-color: color-mix(in srgb, var(--border-strong) 48%, transparent);
    background-color: color-mix(in srgb, var(--bg-input) 54%, var(--paper-surface));
}

.cal-starter__cards button:hover:not(:disabled) {
    border-color: var(--border-strong);
    background-color: var(--paper-surface);
}

:root[data-nb-appearance="dark"] .cal-starter__cards button:hover:not(:disabled) {
    background-color: var(--bg-hover);
}

.cal-starter__cards button:disabled {
    opacity: 0.5;
    cursor: default;
}

.cal-starter__cards button[aria-pressed="true"] {
    border-color: var(--accent-main);
    background-color: var(--paper-surface);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 24%, transparent);
}

:root[data-nb-appearance="dark"] .cal-starter__cards button[aria-pressed="true"] {
    background-color: color-mix(in srgb, var(--accent-bg) 42%, var(--bg-input));
}

.cal-starter__top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px 8px;
}

.cal-starter__top strong {
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-display, var(--font-ui));
}

.cal-starter__sum {
    padding: 0 6px;
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 17px;
    white-space: nowrap;
}

.cal-starter__cards button[aria-pressed="true"] .cal-starter__sum {
    background-color: var(--accent-bg);
    color: var(--accent-text);
}

.cal-starter__bars {
    display: flex;
    align-items: flex-end;
    gap: 2.5px;
    height: 16px;
    margin-block-start: auto;
    padding-block-start: 6px;
}

.cal-starter__bars i {
    flex: 1 1 0;
    border-radius: 1.5px;
    background-color: color-mix(in srgb, var(--text-main) 14%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.cal-starter__cards button[aria-pressed="true"] i {
    background-color: color-mix(in srgb, var(--accent-main) 78%, transparent);
}

@container calendar (max-width: 920px) {
    .cal-starter__cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container calendar (max-width: 480px) {
    .cal-starter__cards {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
