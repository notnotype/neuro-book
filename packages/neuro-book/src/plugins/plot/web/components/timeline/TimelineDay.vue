<script setup lang="ts">
/** 一天展开成钟点（同名 .md）：倒回去重来过的一天，几遍并排，一条线从触发处绕回落点。 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import {carryLabel, useCarryFields} from "../../timeline/carry";
import {busyDays, dayLayout} from "../../timeline/day-layout";
import type {DayBlock} from "../../timeline/day-layout";
import type {TimelineDesk} from "../../timeline/desk";
import {wipedBeats} from "../../timeline/read";

const props = defineProps<{desk: TimelineDesk; narrow: boolean}>();
const {desk} = props;
const t = desk.text;

const host = useTemplateRef<HTMLElement>("host");
const width = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
    if (host.value!.clientWidth > 0) width.value = host.value!.clientWidth;
    observer = new ResizeObserver(() => {
        if ((host.value?.clientWidth ?? 0) > 0) width.value = host.value!.clientWidth;
    });
    observer.observe(host.value!);
});
onBeforeUnmount(() => observer?.disconnect());

const words = computed(() => desk.frame.value!.words);
const days = computed(() => busyDays(desk.frame.value!.compiled, desk.frame.value!.model.placed));
/** 看的是哪一天：没定过时取选中的那一拍，再取有事的第一天。 */
const serial = computed(() => {
    if (desk.state.day !== null) return desk.state.day;
    const beat = desk.beat.value;
    if (beat !== null && "lo" in beat && Number.isFinite(beat.lo)) return words.value.serialOf(beat.lo);
    return days.value[0] ?? 0;
});
const previous = computed(() => days.value.filter((day) => day < serial.value).at(-1) ?? null);
const next = computed(() => days.value.find((day) => day > serial.value) ?? null);
const go = (day: number | null): void => {
    if (day !== null) desk.openDay(day);
};
// 选中了别的一天的拍：跟过去
watch(() => desk.focus.value, (asked) => {
    const beat = asked === null ? undefined : desk.frame.value?.model.byId.get(asked.beat);
    if (beat === undefined || !("lo" in beat) || !Number.isFinite(beat.lo)) return;
    const [from, to] = [words.value.serialOf(beat.lo), words.value.serialOf(beat.hi)];
    if (serial.value < from || serial.value > to) desk.openDay(from);
});

const day = computed(() => {
    const frame = desk.frame.value!;
    return dayLayout({
        compiled: frame.compiled,
        fuzzy: frame.snapshot.fuzzy,
        read: frame.read,
        lines: frame.snapshot.lines,
        line: frame.line,
        serial: serial.value,
        wiped: (line) => wipedBeats(desk.store, frame.snapshot.lines.find((item) => item.id === line)),
    });
});
const twice = computed(() => (day.value?.passes.length ?? 0) > 1);

/* ---------- 尺寸 ---------- */
const HOUR = 34;
const PERIOD = 44;
const CLOCK = 48;
const left = computed(() => (props.narrow ? CLOCK + 8 : PERIOD + CLOCK + 8));
const loopWidth = computed(() => (props.narrow ? 76 : 148));
const column = computed(() => {
    const passes = day.value?.passes.length ?? 1;
    const room = width.value - left.value - (props.narrow ? 24 : 48) - (passes - 1) * loopWidth.value;
    return Math.max(props.narrow ? 112 : 168, Math.min(passes === 1 ? 560 : 420, Math.floor(room / passes)));
});
const x = (pass: number): number => left.value + pass * (column.value + loopWidth.value);
const y = (hour: number): number => (hour - (day.value?.firstHour ?? 0)) * HOUR;
const sheet = computed(() => ({width: `${x((day.value?.passes.length ?? 1) - 1) + column.value}px`, height: `${y(day.value?.lastHour ?? 0)}px`}));
const hours = computed(() => (day.value === null ? [] : Array.from({length: day.value.lastHour - day.value.firstHour + 1}, (_, index) => day.value!.firstHour + index)));
const hourText = (hour: number): string => {
    const total = desk.frame.value!.compiled.calendar.hoursPerDay;
    return hour >= total && hour < total * 2 && hour !== day.value!.lastHour ? t("time.day.nextHour", {hour: hour - total}) : `${String(hour >= total ? hour - total : hour)}:00`;
};

const boxOf = (block: DayBlock, from: number, span: number) => {
    const lane = span / block.lanes;
    return {left: `${from + block.lane * lane + 3}px`, width: `${lane - 6}px`, top: `${y(block.from) + 1}px`, height: `${Math.max(24, (block.to - block.from) * HOUR - 2)}px`};
};
const sharedSpan = computed(() => x((day.value?.passes.length ?? 1) - 1) + column.value - left.value);
const beatText = (id: string): string => desk.frame.value!.snapshot.changes.find((change) => change.id === id)?.text ?? "";
const written = (id: string): boolean => desk.frame.value!.snapshot.writtenBeatIds.has(id) || desk.frame.value!.snapshot.changes.find((change) => change.id === id)?.booked === true;
const exact = (block: DayBlock): boolean => block.hi - block.lo < desk.frame.value!.compiled.ticksPerHour;

/* ---------- 倒回去的那条线 ---------- */
const loops = computed(() => (day.value === null ? [] : day.value.loops.map((loop) => {
    const pass = day.value!.passes.findIndex((item) => item.line === loop.line);
    const [from, to] = [x(pass - 1) + column.value, x(pass)];
    const middle = from + (to - from) / 2;
    const [start, end] = [y(loop.from), y((loop.landing.from + loop.landing.to) / 2)];
    const bend = Math.min(14, Math.abs(start - end) / 2);
    const summary = desk.summaryOf(loop.line);
    return {
        ...loop, summary, from, to, middle, start, end,
        // 从第一栏的触发处出发；第三遍起也从第一栏来，穿过中间那几栏的留白
        path: `M ${String(x(0) + column.value)} ${String(start)} H ${String(middle - bend)} Q ${String(middle)} ${String(start)} ${String(middle)} ${String(start - bend)} V ${String(end + bend)} Q ${String(middle)} ${String(end)} ${String(middle + bend)} ${String(end)} H ${String(to - 6)}`,
        bracket: {top: y(loop.landing.from), height: Math.max(8, y(loop.landing.to) - y(loop.landing.from))},
    };
})));
const carrier = computed(() => loops.value.find((loop) => loop.line === desk.line.value) ?? loops.value[0] ?? null);
const fields = useCarryFields(desk.reads, () => carrier.value?.summary?.who ?? null);
const landingText = (loop: {readonly landing: {readonly lo: number; readonly hi: number}}): string => t("time.loop.landing", {range: `${words.value.clockAt(loop.landing.lo)} – ${words.value.clockAt(loop.landing.hi)}`});
const carried = computed(() => {
    const summary = carrier.value?.summary;
    if (summary?.who === undefined) return null;
    const name = words.value.personName(summary.who);
    const labels = (summary.carry ?? []).map((address) => carryLabel(fields.value, address.path));
    return labels.length === 0 ? t("time.loop.whoOnly", {name}) : t("time.loop.carries", {name, what: labels.join(t("time.comma"))});
});

const PASS_NAMES = ["first", "second", "third"] as const;
const passName = (index: number): string => (index < 3 ? t(`time.pass.${PASS_NAMES[index]!}`) : t("time.pass.nth", {n: index + 1}));

/* ---------- 走动 ---------- */
const order = computed(() => (day.value === null ? [] : [...day.value.shared, ...day.value.passes.flatMap((pass) => pass.blocks)].map((block) => block.beat)));
const focusable = computed(() => (desk.selected.value !== null && order.value.includes(desk.selected.value) ? desk.selected.value : (order.value[0] ?? null)));
const open = (id: string, line: string | null): void => {
    // 另一遍里的拍不在看的线上：换过去才选得中
    if (line !== null && desk.frame.value?.model.byId.has(id) !== true) desk.setLine(line);
    desk.select(id);
    // 与画布一致：窄的时候第一次点一拍就打开右栏
    desk.state.sideOpen ??= true;
};
async function onKey(event: KeyboardEvent): Promise<void> {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const by = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (by !== 0 && order.value.length > 0) {
        event.preventDefault();
        const at = desk.selected.value === null ? -1 : order.value.indexOf(desk.selected.value);
        const id = order.value[Math.min(order.value.length - 1, Math.max(0, at + by))]!;
        desk.select(id);
        await nextTick();
        host.value?.querySelector<HTMLElement>(`[data-tl-block="${CSS.escape(id)}"]`)?.focus();
    } else if (event.key === "PageDown") go(next.value);
    else if (event.key === "PageUp") go(previous.value);
    else if (event.key === "-") desk.zoom(-1);
    else if (event.key === "Enter" && desk.selected.value !== null) desk.showSide("beat");
    else if (event.key === "Escape") desk.select(null);
}
</script>

<template>
    <div ref="host" class="tld" :class="{'is-narrow': narrow}" role="region" :aria-label="t('time.day.region', {day: words.day(serial, desk.naming.value)})" data-tl-day :data-tl-serial="serial" @keydown="onKey">
        <header class="tld-head">
            <h2>{{ words.day(serial, desk.naming.value) }}</h2>
            <span v-if="words.dayNumber(serial) !== null" class="tld-other">{{ desk.naming.value === "n" ? words.date(serial) : t("time.dayN", {n: words.dayNumber(serial)!}) }}</span>
            <span v-if="twice" class="tld-other" data-tl-passes>{{ t("time.day.passes", {count: day!.passes.length}) }}</span>
            <span class="tld-space" />
            <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-chevron-left" :disabled="previous === null" :title="t('time.day.previous')" :aria-label="t('time.day.previous')" data-tl-previous @click="go(previous)" />
            <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-chevron-right" :disabled="next === null" :title="t('time.day.next')" :aria-label="t('time.day.next')" data-tl-next @click="go(next)" />
        </header>

        <div v-if="day !== null" class="tld-scroll">
            <div v-if="twice" class="tld-passes" :style="{width: sheet.width}">
                <div v-for="(pass, index) in day.passes" :key="pass.line" class="tld-pass" :class="{'is-current': pass.line === desk.line.value}" :style="{left: `${x(index)}px`, width: `${column}px`}">
                    <strong>{{ passName(index) }}</strong>
                    <button v-if="pass.line !== desk.line.value" type="button" class="nb-ui-focus-ring-offset" :title="t('time.line.switchTo', {line: desk.lineName(pass.line)})" @click="desk.setLine(pass.line)">{{ desk.lineName(pass.line) }}</button>
                    <span v-else>{{ desk.lineName(pass.line) }}</span>
                </div>
            </div>
            <div class="tld-sheet" :style="sheet">
                <template v-if="!narrow">
                    <span v-for="period in day.periods.filter((item) => !item.nested)" :key="`${period.id}-${period.from}`" class="tld-period" :style="{top: `${y(period.from)}px`, height: `${(period.to - period.from) * HOUR}px`}"><span>{{ period.name }}</span></span>
                </template>
                <span v-for="hour in hours" :key="hour" class="tld-hour" :style="{top: `${y(hour)}px`, left: `${narrow ? 0 : PERIOD}px`}">{{ hourText(hour) }}</span>
                <div v-for="(pass, index) in day.passes" :key="pass.line" class="tld-column" :style="{left: `${x(index)}px`, width: `${column}px`, backgroundSize: `100% ${HOUR}px`}" aria-hidden="true" />

                <svg v-if="loops.length > 0" class="tld-loops" :width="sheet.width" :height="sheet.height" aria-hidden="true">
                    <defs><marker id="tld-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1 L6.5 4 L1 7" fill="none" stroke="var(--tl-back)" stroke-width="1.6" /></marker></defs>
                    <g v-for="loop in loops" :key="loop.line">
                        <path :d="loop.path" marker-end="url(#tld-arrow)" data-tl-loop />
                        <path :d="`M ${loop.to + 5} ${loop.bracket.top} H ${loop.to - 1} V ${loop.bracket.top + loop.bracket.height} H ${loop.to + 5}`" />
                    </g>
                </svg>

                <button
                    v-for="block in day.shared"
                    :key="`shared-${block.beat}`"
                    type="button"
                    class="tld-block is-shared nb-ui-focus-ring-offset"
                    :class="{'is-exact': exact(block), 'is-chosen': block.beat === desk.selected.value}"
                    :style="boxOf(block, left, sharedSpan)"
                    :tabindex="block.beat === focusable ? 0 : -1"
                    :aria-pressed="block.beat === desk.selected.value"
                    :title="beatText(block.beat)"
                    :data-tl-block="block.beat"
                    @click="open(block.beat, null)"
                ><span><b>{{ beatText(block.beat) }}</b><small>{{ words.clock(block.lo, block.hi) }}</small></span></button>
                <template v-for="(pass, index) in day.passes" :key="`blocks-${pass.line}`">
                    <button
                        v-for="block in pass.blocks"
                        :key="block.beat"
                        type="button"
                        class="tld-block nb-ui-focus-ring-offset"
                        :class="{'is-exact': exact(block), 'is-wiped': block.wiped, 'is-unwritten': !written(block.beat), 'is-chosen': block.beat === desk.selected.value}"
                        :style="boxOf(block, x(index), column)"
                        :tabindex="block.beat === focusable ? 0 : -1"
                        :aria-pressed="block.beat === desk.selected.value"
                        :title="block.wiped ? t('time.ghost', {beat: beatText(block.beat)}) : beatText(block.beat)"
                        :data-tl-block="block.beat"
                        :data-tl-wiped="block.wiped || undefined"
                        @click="open(block.beat, pass.line)"
                    ><span><b>{{ beatText(block.beat) }}</b><small>{{ words.clock(block.lo, block.hi) }}</small></span></button>
                </template>

                <div v-for="loop in loops" :key="`note-${loop.line}`" class="tld-note" :style="{left: `${loop.from + 4}px`, width: `${loop.to - loop.from - 8}px`, top: `${(loop.start + loop.end) / 2}px`}" data-tl-loop-note>
                    <strong v-if="loop.summary?.back !== undefined">{{ t("time.loop.back", {gap: words.gap(loop.summary.back)}) }}</strong>
                    <span>{{ landingText(loop) }}</span>
                    <span v-if="carried !== null && loop.line === carrier?.line && !narrow" class="tld-carry">{{ carried }}</span>
                </div>
            </div>
            <p v-if="narrow && carried !== null" class="tld-foot">{{ carried }}</p>
        </div>
    </div>
</template>

<style scoped>
.tld {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.tld-head {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 14px;
    padding: 18px 24px 12px;
}

.is-narrow .tld-head {
    padding: 12px 12px 8px;
}

.tld-head h2 {
    margin: 0;
    font: 600 var(--text-xl) / 1.25 var(--font-display);
    font-variant-numeric: tabular-nums;
    text-wrap: balance;
}

.is-narrow .tld-head h2 {
    font-size: var(--text-lg);
}

.tld-head > button {
    align-self: center;
}

.tld-other {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.tld-space {
    flex: 1 1 0;
}

.tld-scroll {
    flex: 1 1 0;
    min-height: 0;
    padding: 4px 24px 24px;
    overflow: auto;
}

.is-narrow .tld-scroll {
    padding-inline: 12px;
}

.tld-passes {
    position: sticky;
    z-index: 3;
    top: -4px;
    height: 36px;
    background: var(--tl-paper);
}

.tld-pass {
    position: absolute;
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 6px 6px 8px;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    white-space: nowrap;
}

.tld-pass strong {
    color: var(--text-main);
    font: 600 var(--text-md) / 1.25 var(--font-display);
}

.tld-pass.is-current strong {
    color: var(--tl-back);
}

.tld-pass button {
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    text-overflow: ellipsis;
    cursor: pointer;
}

.tld-pass button:hover {
    text-decoration: underline;
}

.tld-sheet {
    position: relative;
    margin-top: 6px;
}

.tld-period {
    position: absolute;
    left: 0;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 30px;
    border-top: 1px solid var(--tl-line);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.tld-period > span {
    letter-spacing: 0.2em;
    writing-mode: vertical-rl;
}

.tld-hour {
    position: absolute;
    width: 44px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: end;
    transform: translateY(-8px);
}

.tld-column {
    position: absolute;
    inset-block: 0;
    box-sizing: border-box;
    border: 1px solid var(--tl-line);
    background-image: linear-gradient(to bottom, var(--tl-line) 1px, transparent 1px);
}

.tld-loops {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.tld-loops path {
    fill: none;
    stroke: var(--tl-back);
    stroke-width: 1.75;
}

.tld-block {
    position: absolute;
    display: grid;
    box-sizing: border-box;
    margin: 0;
    padding: 4px 6px;
    overflow: hidden;
    border: 1px solid var(--tl-ink);
    border-radius: 0;
    background-color: var(--tl-paper);
    background-image: var(--tl-hatch);
    color: var(--text-main);
    font: 400 var(--text-sm) / 18px var(--font-ui);
    text-align: start;
    cursor: pointer;
    align-content: center;
}

.tld-block > span {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-self: start;
    gap: 0 8px;
    max-width: 100%;
    max-height: 100%;
    padding: 0 4px;
    overflow: hidden;
    background: var(--tl-paper);
    overflow-wrap: anywhere;
}

.tld-block b {
    font-weight: 400;
}

.tld-block small {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.tld-block.is-exact {
    border-width: 2px 1px 1px;
    background-image: none;
}

.tld-block.is-unwritten {
    border-style: dashed;
    color: var(--text-secondary);
}

.tld-block.is-wiped {
    border-style: dashed;
    border-color: var(--border-strong);
    background-image: none;
    color: var(--text-muted);
}

.tld-block.is-wiped b {
    text-decoration: line-through;
}

.tld-block:hover {
    border-color: var(--accent-main);
}

.tld-block.is-chosen {
    border-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-main) 12%, var(--tl-paper));
    box-shadow: 0 0 0 1px var(--accent-main);
}

.tld-note {
    position: absolute;
    z-index: 2;
    display: grid;
    gap: 4px;
    justify-items: center;
    box-sizing: border-box;
    padding: 6px 2px;
    background: var(--tl-paper);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    text-align: center;
    text-wrap: balance;
    transform: translateY(-50%);
}

.tld-note strong {
    color: var(--tl-back);
    font-size: var(--text-sm);
    font-weight: 600;
}

.is-narrow .tld-note strong {
    font-size: var(--text-xs);
}

.tld-foot {
    margin: 12px 0 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}
</style>
