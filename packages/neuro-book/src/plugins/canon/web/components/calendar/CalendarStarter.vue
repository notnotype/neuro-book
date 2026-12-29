<script setup lang="ts">
/** 历法编辑的起步历法（同名 .md）：几份能直接套用的历法，每张卡画出它各月的长短。 */
import {computed} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import {sameCalendar} from "../../calendar-draft";
import type {CalendarDraft} from "../../calendar-draft";
import {CALENDAR_TEMPLATES, TEMPLATE_CALENDARS} from "../../calendar-templates";
import type {CalendarTemplate} from "../../calendar-templates";
import {useCanonText} from "../../text";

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
    <section class="cal-starter" :aria-label="text('storyTime.edit.starter')" data-cal-starter>
        <header>
            <h3>{{ text("storyTime.edit.starter") }}</h3>
            <IconButton size="sm" icon-class="i-lucide-x" :title="text('storyTime.edit.closeStarter')" :aria-label="text('storyTime.edit.closeStarter')" data-cal-starter-close @click="emit('close')" />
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
    padding-block-end: 20px;
}

.cal-starter header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-block-end: 8px;
}

.cal-starter h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 var(--text-lg) / 28px var(--font-display, var(--font-ui));
}

.cal-starter__cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
}

.cal-starter__cards button {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 11px 14px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--paper-surface);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-starter__cards button:hover:not(:disabled) {
    border-color: var(--border-strong);
}

.cal-starter__cards button:disabled {
    opacity: 0.5;
    cursor: default;
}

.cal-starter__cards button[aria-pressed="true"] {
    border-color: var(--accent-main);
    box-shadow: inset 0 0 0 1px var(--accent-main);
}

.cal-starter__top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 8px;
}

.cal-starter__top strong {
    color: var(--text-main);
    font: 600 15px / 22px var(--font-display, var(--font-ui));
}

.cal-starter__sum {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.cal-starter__bars {
    display: flex;
    align-items: flex-end;
    gap: 3px;
    height: 20px;
    margin-block-start: auto;
    padding-block-start: 6px;
}

.cal-starter__bars i {
    flex: 1 1 0;
    border-radius: 1.5px;
    background: color-mix(in srgb, var(--text-main) 18%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.cal-starter__cards button[aria-pressed="true"] i {
    background: var(--accent-main);
}

@container calendar (max-width: 860px) {
    .cal-starter__cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container calendar (max-width: 480px) {
    .cal-starter__top {
        flex-direction: column;
    }
}
</style>
