<script setup lang="ts">
/** 时间轴的主画布（同名 .md）：时间像文字一样一行一行往下排，只画看得见的几行。 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import {BAR_HEIGHT, flowLayout, LANE_HEIGHT, rowAt, STRIP_HEIGHT, visibleRows} from "../../timeline/layout";
import type {FlowCell, FlowRow, FlowScale, FlowUnitRow} from "../../timeline/layout";
import type {TimelineBeat} from "../../timeline/read";
import {clip} from "../../timeline/time-text";

const props = defineProps<{desk: TimelineDesk; narrow: boolean}>();
const {desk} = props;
const t = desk.text;

const host = useTemplateRef<HTMLElement>("host");
const width = ref(0);
const height = ref(0);
const top = ref(0);
/** 名字与小字各多大：主题各有一档，估宽要照实际的来。 */
const type = ref({name: 13, note: 12});
let observer: ResizeObserver | null = null;
onMounted(() => {
    const element = host.value!;
    const measureHost = (): void => {
        if (element.clientWidth > 0 && element.clientHeight > 0) {
            width.value = element.clientWidth;
            height.value = element.clientHeight;
        }
    };
    measureHost();
    const style = getComputedStyle(element);
    const size = (token: string, fallback: number): number => Number.parseFloat(style.getPropertyValue(token)) || fallback;
    type.value = {name: size("--text-sm", 13), note: size("--text-xs", 12)};
    observer = new ResizeObserver(measureHost);
    observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

const scale = computed<FlowScale>(() => (desk.scale.value === "hour" ? "day" : desk.scale.value));
/** 窄的时候月名用 72；别的刻度左边写的是年，要宽一点才不折行。 */
const gutter = computed(() => (props.narrow ? (scale.value === "day" ? 72 : 92) : 112));
const PAD = 24;

/* ---------- 名字 ---------- */
interface Label {
    readonly text: string;
    readonly time: string;
    readonly ages: string;
}
/** 日刻度上格子里写的数：这个月几日，或第几天。 */
const dayText = (serial: number): string => String((desk.naming.value === "n" ? desk.frame.value!.words.dayNumber(serial) : null) ?? desk.frame.value!.compiled.dayParts(serial).day);
const cellFits = (text: string, cellWidth: number): boolean => cellWidth >= text.length * 6.5 + 1;
const labelOf = (beat: TimelineBeat, cellWidth: number): Label => {
    const {words, snapshot} = desk.frame.value!;
    const sameDay = Number.isFinite(beat.lo) && Number.isFinite(beat.hi) && words.serialOf(beat.lo) === words.serialOf(beat.hi);
    const inDay = scale.value === "day" && sameDay;
    const clock = inDay ? words.clock(beat.lo, beat.hi) : "";
    // 格子里写不下是哪一天，就写在名字旁边：有事的那几天最要看得见日子
    const date = inDay && !cellFits(dayText(words.serialOf(beat.lo)), cellWidth) ? words.dayOnly(words.serialOf(beat.lo), desk.naming.value) : "";
    const time = !inDay ? words.range(beat.lo, beat.hi, desk.naming.value, true) : date !== "" && clock !== "" ? t("time.withClock", {day: date, clock}) : date + clock;
    const ages = desk.state.people.flatMap((person) => {
        const answer = beat.row?.ages?.[person];
        const name = snapshot.entryById.get(person)?.name;
        // 算不出几岁的只在右栏说，每一拍旁边都重复一遍没有用
        return answer === undefined || name === undefined || answer.kind === "unknown" ? [] : [`${name} ${words.age(answer)}`];
    });
    return {text: clip(beat.text, props.narrow ? 12 : 18), time, ages: ages.join(t("time.comma"))};
};
/** 汉字占一个字宽，拉丁字母与数字约占六成；量宽在版面里要跑上千次，不去问浏览器。 */
const wide = (text: string, size: number): number => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? size : size * 0.6), 0);
const measure = (beat: TimelineBeat, cellWidth: number): number => {
    const label = labelOf(beat, cellWidth);
    const note = (text: string): number => (text === "" ? 0 : wide(text, type.value.note) + 8);
    return Math.ceil(wide(label.text, type.value.name) + note(label.time) + note(label.ages) + (beat.written ? 0 : note(t("time.unwritten"))) + 14);
};

const layout = computed(() => {
    const frame = desk.frame.value;
    const room = width.value - gutter.value - PAD * 2;
    return frame === null || room <= 0 ? null : flowLayout({compiled: frame.compiled, beats: frame.model.placed, scale: scale.value, width: room, measure, pinned: desk.selected.value});
});
const shown = computed(() => (layout.value === null ? [] : visibleRows(layout.value.rows, top.value, top.value + height.value)));

/* ---------- 视野：换刻度、换数据、换宽度都留在原来那一刻 ---------- */
const anchor = shallowRef<{readonly tick: number; readonly offset: number} | null>(null);
/** 程序定位到的那一刻与滚到的位置：面板高度要过几帧才定，作者自己滚动以前一直照它重新对正。 */
let held: {readonly tick: number; readonly top: number} | null = null;
const keep = (rows: readonly FlowRow[] = layout.value?.rows ?? []): void => {
    const middle = top.value + height.value / 2;
    const row = rows.find((item): item is FlowUnitRow => item.kind === "unit" && item.y + item.height >= middle);
    if (row === undefined) return;
    anchor.value = {tick: row.lo, offset: row.y - top.value};
    desk.center.value = row.lo;
};
const onScroll = (): void => {
    top.value = host.value!.scrollTop;
    if (held !== null && Math.abs(top.value - held.top) <= 1) return;
    held = null;
    keep();
};
const calm = (): boolean => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
function goTo(tick: number, smooth: boolean): void {
    const row = rowAt(layout.value?.rows ?? [], tick);
    if (row === null || host.value === null) return;
    const target = Math.max(0, row.y - (height.value - row.height) / 2);
    anchor.value = {tick: row.lo, offset: row.y - target};
    desk.center.value = tick;
    host.value.scrollTo({top: target, behavior: smooth && !calm() ? "smooth" : "auto"});
    if (!smooth || calm()) {
        top.value = host.value.scrollTop;
        held = {tick, top: top.value};
    } else held = null;
}
const tickOf = (beat: TimelineBeat): number => (Number.isFinite(beat.lo) ? beat.lo : beat.hi);
watch(layout, async (now, before) => {
    if (now === null) return;
    const [first, rescaled] = [before === null || before === undefined, before !== null && lastScale !== scale.value];
    lastScale = scale.value;
    // 作者刚滚过、滚动事件还没到：先按旧的几行记住看到哪。纸变短被截到底的不算
    const paper = host.value;
    if (!first && paper !== null && (paper.scrollTop > top.value + 1 || (paper.scrollTop < top.value - 1 && paper.scrollTop + paper.clientHeight < paper.scrollHeight - 1))) {
        held = null;
        top.value = paper.scrollTop;
        keep(before!.rows);
    }
    await nextTick();
    if (host.value === null) return;
    if (first || rescaled) {
        const chosen = desk.beat.value;
        // 第一次打开、什么也没选：停在书里讲到的第一拍，不停在最早的前史
        const start = chosen !== null && "lo" in chosen ? chosen : desk.frame.value?.model.placed.find((beat) => beat.chapters.length > 0);
        const tick = desk.center.value ?? (start === undefined ? null : tickOf(start));
        if (tick !== null) goTo(tick, false);
        return;
    }
    if (held !== null) return goTo(held.tick, false);
    if (anchor.value === null) return;
    const row = rowAt(now.rows, anchor.value.tick);
    if (row !== null) host.value.scrollTop = row.y - anchor.value.offset;
}, {flush: "post", immediate: true});
let lastScale: FlowScale | null = null;
watch(height, () => {
    if (held !== null) goTo(held.tick, false);
}, {flush: "post"});
watch(() => desk.focus.value, async (asked) => {
    if (asked === null) return;
    await nextTick();
    const beat = desk.frame.value?.model.byId.get(asked.beat);
    if (beat === undefined || !("lo" in beat)) return;
    if (host.value !== null) top.value = host.value.scrollTop;
    const row = rowAt(layout.value?.rows ?? [], tickOf(beat));
    // 已经整行露着就不动
    if (row !== null && row.y >= top.value && row.y + row.height <= top.value + height.value) return;
    goTo(tickOf(beat), true);
}, {immediate: true});

/* ---------- 行与格 ---------- */
const words = computed(() => desk.frame.value!.words);
const rowTitle = (row: FlowUnitRow): string => {
    switch (scale.value) {
        case "day": return words.value.month(row.month!);
        case "month": return words.value.year(row.year);
        case "year": return t("time.decade", {from: words.value.year(row.year), to: words.value.year(row.year + 9)});
        case "era": return row.era === null || row.era < 0 ? t("time.eraBefore") : (desk.frame.value!.snapshot.calendar.eras?.[row.era]?.name ?? "");
    }
};
const cellName = (row: FlowUnitRow, cell: FlowCell): string => {
    switch (scale.value) {
        case "day": return words.value.day(cell.serial!, desk.naming.value);
        case "month": return words.value.yearMonth(row.year, cell.index);
        default: return words.value.range(cell.lo, cell.hi, "date");
    }
};
const cellTitle = (row: FlowUnitRow, cell: FlowCell): string => [cellName(row, cell), ...(cell.sure > 0 ? [t("time.cell.sure", {count: cell.sure})] : []), ...(cell.maybe > 0 ? [t("time.cell.maybe", {count: cell.maybe})] : [])].join(t("time.comma"));
/** 格里的字：放得下才写；空着的日子隔五天写一个，有拍的都写。 */
const cellText = (row: FlowUnitRow, cell: FlowCell): string => {
    const size = row.cellWidth;
    if (scale.value === "month") return size >= 34 ? words.value.month(cell.index) : String(cell.index + 1);
    if (scale.value !== "day") {
        const year = desk.frame.value!.compiled.dayParts(words.value.serialOf(cell.lo)).year;
        const text = String(inEra(year));
        return size >= text.length * 6.5 + 4 ? text : "";
    }
    const text = dayText(cell.serial!);
    if (cell.sure > 0) return cellFits(text, size) ? text : "";
    return Number(text) % 5 === 0 && size * 4 >= text.length * 8 ? text : "";
};
const inEra = (year: number): number => {
    const era = (desk.frame.value!.snapshot.calendar.eras ?? []).filter((item) => item.start <= year).at(-1);
    return era === undefined ? year : year - era.start + 1;
};
const FINER = {era: "year", year: "month", month: "day"} as const;
const openCell = (cell: FlowCell): void => {
    if (scale.value === "day") {
        if (desk.scales.value.includes("hour")) desk.openDay(cell.serial!);
        return;
    }
    // 走到格里第一拍所在的地方，不停在空着的开头
    const inside = desk.frame.value!.model.placed.find((beat) => tickOf(beat) >= cell.lo && tickOf(beat) <= cell.hi);
    desk.setScale(FINER[scale.value], inside === undefined ? cell.lo : tickOf(inside));
};
/** “还有 N 拍”：放大一级，走到藏着的第一拍那里（输出 9）。历法没有时段、日已经是最细时放不大，选中它，选中的总露出来。 */
const openHidden = (row: FlowUnitRow): void => {
    const beat = beatOf(row.hidden[0]!);
    if (scale.value !== "day") desk.setScale(FINER[scale.value], tickOf(beat));
    else if (desk.scales.value.includes("hour")) desk.openDay(words.value.serialOf(tickOf(beat)));
    else open(beat.id);
};
const labelsTop = (row: FlowUnitRow): number => STRIP_HEIGHT + (row.barLanes === 0 ? 0 : row.barLanes * BAR_HEIGHT + 4) + 2;
const beatOf = (id: string): TimelineBeat => desk.frame.value!.model.byId.get(id) as TimelineBeat;
const foldText = (unit: "year" | "month" | "decade", count: number): string => t(`time.fold.${unit}`, {count: unit === "decade" ? count * 10 : count});
const open = (id: string): void => {
    desk.select(id);
    // 窄的时候右栏缺省收着：第一次点一拍就打开，作者自己收起以后不再动
    desk.state.sideOpen ??= true;
};

/* ---------- 键盘：整张画布一个 Tab 停靠点，方向键逐拍走 ---------- */
const focusable = computed(() => {
    const visible = new Set(shown.value.flatMap((row) => (row.kind === "unit" ? row.labels.map((label) => label.beat) : [])));
    const chosen = desk.selected.value;
    return chosen !== null && visible.has(chosen) ? chosen : ([...visible][0] ?? null);
});
async function onKey(event: KeyboardEvent): Promise<void> {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const by = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (by !== 0) {
        event.preventDefault();
        const id = desk.step(by);
        if (id === null) return;
        // 等画布滚到那一行、把它画出来
        for (let tries = 0; tries < 20; tries += 1) {
            await new Promise((done) => requestAnimationFrame(done));
            const label = host.value?.querySelector<HTMLElement>(`[data-tl-beat="${CSS.escape(id)}"]`);
            if (label != null) return label.focus({preventScroll: true});
        }
    } else if (event.key === "+" || event.key === "=") desk.zoom(1);
    else if (event.key === "-") desk.zoom(-1);
    else if (event.key === "Enter" && desk.selected.value !== null) desk.showSide("beat");
    else if (event.key === "Escape") desk.select(null);
}
</script>

<template>
    <div ref="host" class="tlc" :class="[`is-${scale}`, {'is-narrow': narrow}]" role="region" :aria-label="t('time.canvas')" data-tl-canvas @scroll.passive="onScroll" @keydown="onKey">
        <div v-if="desk.frame.value !== null && desk.frame.value.model.placed.length === 0" class="tlc-empty" data-tl-empty>
            <p>{{ desk.frame.value.model.loose.length === 0 ? t("time.empty.none") : t("time.empty.loose", {count: desk.frame.value.model.loose.length}) }}</p>
            <Button v-if="desk.frame.value.model.loose.length > 0" size="sm" @click="desk.showSide('loose')">{{ t("time.empty.show") }}</Button>
        </div>
        <div v-else-if="layout !== null" class="tlc-sheet" :style="{height: `${layout.height + PAD * 2}px`}">
            <template v-for="row in shown" :key="row.key">
                <h3 v-if="row.kind === 'head'" class="tlc-year" :style="{top: `${row.y + PAD}px`, height: `${row.height}px`}">{{ words.year(row.year) }}</h3>
                <div v-else-if="row.kind === 'fold'" class="tlc-fold" :style="{top: `${row.y + PAD}px`, height: `${row.height}px`, paddingLeft: `${gutter}px`}" data-tl-fold>
                    <span>{{ foldText(row.unit, row.count) }}</span>
                    <span v-if="row.crossing.length > 0" class="tlc-fold-cross">{{ t("time.fold.crossing", {beat: words.beatName(row.crossing[0]!, 12)}) }}</span>
                    <i aria-hidden="true" />
                </div>
                <section v-else class="tlc-row" :style="{top: `${row.y + PAD}px`, height: `${row.height}px`, '--cell': `${row.cellWidth}px`, '--gutter': `${gutter}px`}" :data-tl-row="row.key">
                    <h4 class="tlc-name">{{ rowTitle(row) }}</h4>
                    <div class="tlc-strip">
                        <template v-for="cell in row.cells" :key="cell.index">
                            <button v-if="cell.sure > 0 || cell.maybe > 0" type="button" tabindex="-1" class="tlc-cell nb-ui-focus-ring-offset" :class="{'is-sure': cell.sure > 0, 'is-maybe': cell.sure === 0}" :title="cellTitle(row, cell)" :aria-label="cellTitle(row, cell)" :data-tl-cell="cell.serial ?? cell.index" @click="openCell(cell)">{{ cellText(row, cell) }}</button>
                            <span v-else class="tlc-cell" aria-hidden="true">{{ cellText(row, cell) }}</span>
                        </template>
                    </div>
                    <span
                        v-for="bar in row.bars"
                        :key="`${bar.beat}-${bar.kind}`"
                        class="tlc-bar"
                        :class="[`is-${bar.kind}`, {'open-start': bar.openStart, 'open-end': bar.openEnd, 'is-chosen': bar.beat === desk.selected.value, 'is-ghost': beatOf(bar.beat).ghost}]"
                        :style="{left: `${gutter + bar.from * row.cellWidth}px`, width: `${(bar.to - bar.from + 1) * row.cellWidth}px`, top: `${STRIP_HEIGHT + 4 + bar.lane * BAR_HEIGHT}px`}"
                        :data-tl-bar="bar.kind"
                        aria-hidden="true"
                    />
                    <template v-for="label in row.labels" :key="label.beat">
                        <span class="tlc-stem" :class="{'is-chosen': label.beat === desk.selected.value}" :style="{left: `${gutter + label.stem}px`, top: `${STRIP_HEIGHT}px`, height: `${labelsTop(row) - STRIP_HEIGHT + label.lane * LANE_HEIGHT + 4}px`}" aria-hidden="true" />
                        <button
                            type="button"
                            class="tlc-label nb-ui-focus-ring-offset"
                            :class="{'is-chosen': label.beat === desk.selected.value, 'is-ghost': beatOf(label.beat).ghost, 'is-unwritten': !beatOf(label.beat).written, 'is-end': label.alignEnd}"
                            :style="{left: `${gutter + label.x}px`, top: `${labelsTop(row) + label.lane * LANE_HEIGHT}px`, width: `${label.width}px`}"
                            :tabindex="label.beat === focusable ? 0 : -1"
                            :aria-pressed="label.beat === desk.selected.value"
                            :title="beatOf(label.beat).ghost ? t('time.ghost', {beat: beatOf(label.beat).text}) : beatOf(label.beat).text"
                            :data-tl-beat="label.beat"
                            @click="open(label.beat)"
                        >
                            <small v-if="!beatOf(label.beat).written">{{ t("time.unwritten") }}</small>
                            <span class="tlc-text">{{ labelOf(beatOf(label.beat), row.cellWidth).text }}</span>
                            <small v-if="labelOf(beatOf(label.beat), row.cellWidth).time !== ''">{{ labelOf(beatOf(label.beat), row.cellWidth).time }}</small>
                            <small v-if="labelOf(beatOf(label.beat), row.cellWidth).ages !== ''" class="tlc-ages" data-tl-age>{{ labelOf(beatOf(label.beat), row.cellWidth).ages }}</small>
                        </button>
                    </template>
                    <Button v-if="row.hidden.length > 0" size="xs" variant="ghost" class="tlc-more" :style="{left: `${gutter}px`, top: `${labelsTop(row) + (row.labelLanes - 1) * LANE_HEIGHT}px`}" data-tl-more @click="openHidden(row)">{{ t("time.hidden", {count: row.hidden.length}) }}</Button>
                </section>
            </template>
        </div>
    </div>
</template>

<style scoped>
.tlc {
    position: relative;
    height: 100%;
    overflow: hidden auto;
    scrollbar-gutter: stable;
    outline: none;
}

.tlc-empty {
    display: grid;
    gap: 12px;
    place-content: center;
    justify-items: center;
    height: 100%;
    padding: 24px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.tlc-empty p {
    margin: 0;
}

.tlc-sheet {
    position: relative;
    margin-inline: 24px;
}

.tlc-year,
.tlc-fold,
.tlc-row {
    position: absolute;
    inset-inline: 0;
}

.tlc-year {
    display: flex;
    align-items: flex-end;
    margin: 0;
    padding-bottom: 10px;
    font: 600 var(--text-lg) / 1.2 var(--font-display);
    font-variant-numeric: tabular-nums;
}

.tlc-fold {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-bottom: 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.tlc-fold-cross {
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
}

.tlc-fold > i {
    flex: 1 1 0;
    min-width: 24px;
    border-top: 1px dashed var(--border-strong);
}

.tlc-name {
    position: absolute;
    top: 0;
    left: 0;
    width: calc(var(--gutter) - 12px);
    margin: 0;
    font: 500 var(--text-sm) / 22px var(--font-ui);
    font-variant-numeric: tabular-nums;
}

.is-day .tlc-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlc-strip {
    position: absolute;
    top: 0;
    left: var(--gutter);
    display: flex;
    height: 22px;
}

.tlc-cell {
    box-sizing: border-box;
    flex: none;
    width: var(--cell);
    height: 22px;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--tl-line);
    border-inline-start-width: 0;
    border-radius: 0;
    background: transparent;
    color: var(--text-muted);
    font: 400 var(--text-2xs) / 20px var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
    white-space: nowrap;
}

.tlc-cell:first-child {
    border-inline-start-width: 1px;
}

button.tlc-cell {
    cursor: pointer;
}

button.tlc-cell:focus-visible {
    z-index: 2;
}

.tlc-cell.is-sure {
    border-color: var(--tl-ink);
    background: var(--tl-ink);
    color: var(--tl-paper);
    font-weight: 600;
}

.tlc-cell.is-maybe {
    background: var(--tl-hatch);
    color: var(--text-secondary);
}

button.tlc-cell:hover {
    border-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-main) 14%, var(--tl-paper));
    color: var(--text-main);
}

.tlc-bar {
    position: absolute;
    box-sizing: border-box;
    height: 6px;
}

.tlc-bar.is-range {
    border-inline: 1.5px solid var(--tl-ink);
    background: var(--tl-hatch-ink);
}

.tlc-bar.is-range.open-start {
    border-inline-start-color: transparent;
}

.tlc-bar.is-range.open-end {
    border-inline-end-color: transparent;
}

.tlc-bar.is-solid::before,
.tlc-bar.is-dashed::before {
    position: absolute;
    inset: 2px 0 auto;
    border-top: 2px solid var(--tl-ink);
    content: "";
}

.tlc-bar.is-dashed::before {
    border-top-style: dashed;
}

.tlc-bar.is-chosen {
    --tl-ink: var(--accent-main);
}

.tlc-bar.is-ghost {
    opacity: 0.5;
}

.tlc-stem {
    position: absolute;
    width: 1px;
    background: var(--border-strong);
}

.tlc-stem.is-chosen {
    background: var(--accent-main);
}

.tlc-label {
    position: absolute;
    /* 盖住从上面穿下来的别的引线 */
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    height: 24px;
    margin: 0;
    padding: 0 6px;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--tl-paper);
    color: var(--text-main);
    font: 400 var(--text-sm) / 24px var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast);
}

.tlc-label.is-end {
    justify-content: flex-end;
}

.tlc-label small {
    flex: none;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.tlc-label .tlc-ages {
    color: var(--accent-text);
}

.tlc-text {
    overflow: hidden;
    text-overflow: ellipsis;
}

.tlc-label.is-unwritten {
    color: var(--text-secondary);
}

.tlc-label.is-ghost {
    color: var(--text-muted);
}

.tlc-label.is-ghost .tlc-text {
    text-decoration: line-through;
}

.tlc-label:hover {
    background: color-mix(in srgb, var(--text-main) 6%, var(--tl-paper));
}

.tlc-label.is-chosen {
    z-index: 2;
    background: color-mix(in srgb, var(--accent-main) 14%, var(--tl-paper));
}

.tlc-more {
    position: absolute;
}
</style>
