<script setup lang="ts">
/**
 * 跨章伏笔（docs/specs/plot/chapter-arrange.md 输出 28）：画布底边一条，一条伏笔一根弦。两把尺：同轴时珠子落在章列的正中、跟着
 * 章列横滚；压缩时全书的章铺进看得见的宽。纵排没有横着的章列，只有压缩。
 *
 * 版面：标题条 34px，收起后只剩它；下面是会竖滚的弦，刻度吸在顶上。横着平移的一层（珠子、线、刻度、朱砂针）靠外面写在容器上的
 * `--sba-x` 带动，与章列同一帧；名字贴在左边不走。同轴时名字浮在弦的上方、不占宽度，否则弦就要比章列往右错；压缩时名字单独占
 * 左边一列。
 *
 * 键盘同脉络轴：名字按钮在 Tab 序里，上下键换行；右键进到这一行的珠子，左到头回到名字，Enter 打开。
 */
import {computed, nextTick, useTemplateRef, watch} from "vue";

import {Button, IconButton, OverlayScrollbar, SegmentedControl} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import {bookAxis, coaxialAxis, strandNeighbors, strandOrder, strandRow} from "../../beats/arrange-axis";
import type {ArrangeAxis, StrandBead, StrandScale} from "../../beats/arrange-axis";
import type {LaneStatus} from "../../foreshadow-desk";
import {tickStep, ticksOf} from "../../foreshadow-timeline";
import type {LaneBead, TimelineLane} from "../../foreshadow-timeline";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import ForeshadowBead from "../ForeshadowBead.vue";

const props = withDefaults(defineProps<{
    axis: ArrangeAxis;
    lanes: readonly TimelineLane[];
    /** 章 id 到序号，与 `lanes` 用的是同一份。 */
    chapters: ChapterIndex;
    /** 写到第几章；0 是还没到第一章，不画针。 */
    now: number;
    scale: StrandScale;
    open: boolean;
    nameOf: (id: string) => string;
    status: (lane: TimelineLane) => LaneStatus;
    /** 编辑抽屉打开着的那一条。 */
    selected?: string | null;
    loading?: boolean;
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
}>(), {
    selected: null,
    loading: false,
    blockedReason: "",
});

const emit = defineEmits<{
    (event: "update:scale", value: StrandScale): void;
    (event: "update:open", value: boolean): void;
    (event: "select", lane: string, bead: string | null): void;
    /** 滚到这一章（章 id）。 */
    (event: "jump", chapter: string): void;
    (event: "create"): void;
}>();

const text = usePlotText();

/** 压缩时名字一列的宽；窄时收窄。 */
const NAMES_WIDE = 208;
const NAMES_NARROW = 132;
const PAD = 22;

const coaxial = computed(() => props.scale === "coaxial" && props.axis.horizontal);
const names = computed(() => (props.axis.viewW < 640 ? NAMES_NARROW : NAMES_WIDE));
const total = computed(() => Math.max(0, ...props.chapters.values()));
const bookSpan = computed(() => ({left: names.value + PAD, right: Math.max(names.value + PAD + 1, props.axis.viewW - PAD - 6)}));
const axisOf = computed(() =>
    coaxial.value ? coaxialAxis(props.axis.chapters, (id) => props.chapters.get(id)) : bookAxis(total.value, bookSpan.value.left, bookSpan.value.right),
);
const ordered = computed(() => strandOrder(props.lanes));
const rows = computed(() =>
    ordered.value.map((lane) => {
        const row = strandRow(lane, axisOf.value);
        return {...row, status: props.status(lane), ...(coaxial.value ? strandNeighbors(row, props.axis) : {before: null, after: null})};
    }),
);

const nowX = computed(() => (props.now > 0 ? axisOf.value(props.now) : null));
/** 章签的半宽：针离边不到这么多时居中的章签会被切掉一截，改成停在边上。 */
const NOW_HALF = 28;
/** 针滚出视野（或快到边）时朱砂章签停在那一侧的边上，点了滚回去；在视野里为 null。 */
const nowEdge = computed<"before" | "after" | null>(() => {
    if (!coaxial.value || nowX.value === null) return null;
    if (nowX.value < props.axis.scrollX + props.axis.coveredLeft + NOW_HALF) return "before";
    return nowX.value > props.axis.scrollX + props.axis.viewW - NOW_HALF ? "after" : null;
});
const jumpToNow = () => {
    const chapter = props.axis.chapters.find((item) => props.chapters.get(item.id) === props.now);
    if (chapter !== undefined) emit("jump", chapter.id);
};
/** 同轴时每章一个刻度；压缩时按宽度抽稀，第一章总在。朱砂章签盖住的刻度不写数。 */
const ticks = computed(() => {
    const indexes = coaxial.value
        ? props.axis.chapters.flatMap((chapter) => props.chapters.get(chapter.id) ?? [])
        : total.value === 0
          ? []
          : ticksOf(1, total.value, tickStep((bookSpan.value.right - bookSpan.value.left) / Math.max(1, total.value - 1), 40));
    return indexes.flatMap((index) => {
        const x = axisOf.value(index);
        return x === null ? [] : [{index, x, under: nowX.value !== null && Math.abs(x - nowX.value) < 40}];
    });
});

const scaleOptions = computed(() => [
    {value: "coaxial", label: text("arrange.strands.coaxial")},
    {value: "book", label: text("arrange.strands.book")},
]);
const LEGEND = ["plant", "echo", "payoff"] as const;
const ROLE = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const;
const beadLabel = (bead: LaneBead): string => {
    const label = text("timeline.bead", {chapter: text("chapter.of", {index: bead.index}), role: text(ROLE[bead.role]).trim(), state: text(bead.written ? "ledger.legendWritten" : "ledger.legendPlanned")});
    return bead.nodes.length > 1 ? text("timeline.beadMore", {label, count: bead.nodes.length - 1}) : label;
};
const box = (span: {readonly from: number; readonly to: number}) => ({left: `${span.from}px`, width: `${span.to - span.from}px`});
const jumpTo = (item: StrandBead) => emit("jump", item.bead.chapter);

const root = useTemplateRef<HTMLElement>("root");
const scroller = useTemplateRef<HTMLElement>("scroller");
const content = useTemplateRef<HTMLElement>("content");
// 换尺：珠子的位置整个换了一套坐标，逐颗滑过去会互相穿插，改成整块换上。
watch(coaxial, async () => {
    await nextTick();
    if (content.value !== null) playContentEnter(content.value, {y: 1});
});

/* ---------- 键盘 ---------- */
const nameButtons = (): HTMLElement[] => [...(root.value?.querySelectorAll<HTMLElement>("[data-fs-lane-name]") ?? [])];
const beadButtons = (row: Element | null): HTMLElement[] => [...(row?.querySelectorAll<HTMLElement>("[data-fs-bead]") ?? [])];
const stepRow = (row: Element | null, delta: 1 | -1): void => {
    const all = nameButtons();
    const at = all.findIndex((el) => el.closest("[data-fs-lane]") === row);
    all[Math.min(all.length - 1, Math.max(0, at + delta))]?.focus();
};
const onRowKey = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement;
    const row = target.closest("[data-fs-lane]");
    if (row === null || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    // 画布的方向键在外面挪选中的拍，弦上的方向键不交给它。
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") return stepRow(row, event.key === "ArrowDown" ? 1 : -1);
    const beads = beadButtons(row);
    const at = beads.indexOf(target);
    const next = at + (event.key === "ArrowRight" ? 1 : -1);
    if (next < 0) row.querySelector<HTMLElement>("[data-fs-lane-name]")?.focus({preventScroll: true});
    else beads[Math.min(next, beads.length - 1)]?.focus({preventScroll: true});
};
/** 走到视野外的珠子时把它那一章滚进来：珠子在平移的一层上，浏览器自己的聚焦滚动会滚错容器。 */
const onBeadFocus = (item: StrandBead): void => {
    if (coaxial.value && (item.x < props.axis.scrollX + props.axis.coveredLeft || item.x > props.axis.scrollX + props.axis.viewW)) jumpTo(item);
};
</script>

<template>
    <section ref="root" class="ast" :class="{'is-open': open, 'is-low': !open || rows.length < 2, 'is-coaxial': coaxial}" :aria-label="text('arrange.strands.title')" data-ba-strands :data-ba-strands-scale="coaxial ? 'coaxial' : 'book'" :style="{'--ast-names': `${names}px`}" @keydown="onRowKey">
        <header class="ast-head">
            <button type="button" class="ast-toggle nb-ui-focus-ring" :aria-expanded="open" data-ba-strands-toggle @click="emit('update:open', !open)">
                <span class="i-lucide-chevron-down ast-caret" aria-hidden="true" />
                <span class="ast-title">{{ text("arrange.strands.title") }}</span>
                <span class="ast-count" data-ba-strands-count>{{ rows.length }}</span>
            </button>
            <span class="ast-legend" aria-hidden="true">
                <span v-for="role in LEGEND" :key="role"><ForeshadowBead :role="role" written />{{ text(ROLE[role]).trim() }}</span>
                <span><i class="ast-stale" />{{ text("arrange.strands.stale") }}</span>
            </span>
            <span class="ast-tools">
                <SegmentedControl v-if="open && axis.horizontal" size="sm" variant="raised" :options="scaleOptions" :model-value="scale" :aria-label="text('arrange.strands.scale')" data-ba-strands-scale-choice @update:model-value="(value) => emit('update:scale', value as StrandScale)" />
                <IconButton size="xs" icon-class="i-lucide-plus" :aria-label="text('ledger.create')" :title="blockedReason || text('ledger.create')" :disabled="blockedReason !== ''" data-ba-strands-create @click="emit('create')" />
            </span>
        </header>
        <div class="ast-fold" :inert="!open || undefined">
            <div class="ast-fold__inner">
                <div v-if="rows.length === 0" class="ast-empty" role="status" :aria-busy="loading">{{ text(loading ? "page.loading" : "timeline.empty") }}</div>
                <div v-else ref="content" class="ast-body">
                    <div ref="scroller" class="ast-scroll" tabindex="-1">
                        <div class="ast-canvas">
                            <div class="ast-ruler">
                                <div class="ast-plane" aria-hidden="true">
                                    <span v-for="tick in ticks" :key="tick.index" class="ast-tick" :style="{left: `${tick.x}px`}">{{ tick.under ? "" : tick.index }}</span>
                                    <span v-if="nowX !== null && nowEdge === null" class="ast-now" :style="{left: `${nowX}px`}" data-ba-strands-now>{{ text("timeline.now", {index: now}) }}</span>
                                </div>
                                <button v-if="nowEdge !== null" type="button" class="ast-now ast-now--edge nb-ui-focus-ring-inset" :class="`is-${nowEdge}`" data-ba-strands-now-edge @click="jumpToNow">
                                    <span v-if="nowEdge === 'before'" class="i-lucide-arrow-left size-3" aria-hidden="true" />{{ text("timeline.now", {index: now}) }}<span v-if="nowEdge === 'after'" class="i-lucide-arrow-right size-3" aria-hidden="true" />
                                </button>
                            </div>
                            <div class="ast-rows">
                                <div class="ast-grid" aria-hidden="true">
                                    <div class="ast-plane">
                                        <span v-for="tick in ticks" :key="tick.index" class="ast-line" :style="{left: `${tick.x}px`}" />
                                        <span v-if="nowX !== null" class="ast-needle" :style="{left: `${nowX}px`}" />
                                    </div>
                                </div>
                                <div
                                    v-for="row in rows"
                                    :key="row.lane.id"
                                    class="ast-row"
                                    :class="{'is-selected': selected === row.lane.id, 'is-dropped': row.lane.tone === 'dropped'}"
                                    data-fs-lane
                                    :data-fs-lane-id="row.lane.id"
                                    :data-fs-tone="row.lane.tone"
                                    @click="emit('select', row.lane.id, null)"
                                >
                                    <div class="ast-plane">
                                        <span v-if="row.solid" class="ast-solid" :class="`is-${row.lane.tone}`" :style="box(row.solid)" />
                                        <span v-if="row.tail" class="ast-tail" :class="{'is-stale': row.tail.stale}" :style="box(row.tail)" />
                                        <span v-if="row.future" class="ast-future" :style="box(row.future)" />
                                        <button
                                            v-for="item in row.beads"
                                            :key="item.bead.key"
                                            type="button"
                                            tabindex="-1"
                                            class="ast-bead"
                                            :style="{left: `${item.x}px`}"
                                            :title="beadLabel(item.bead)"
                                            :aria-label="beadLabel(item.bead)"
                                            data-fs-bead
                                            :data-fs-bead-key="item.bead.key"
                                            :data-ba-strand-chapter="item.bead.chapter"
                                            @click.stop="emit('select', row.lane.id, item.bead.key)"
                                            @focus="onBeadFocus(item)"
                                        >
                                            <ForeshadowBead :role="item.bead.role" :written="item.bead.written" :derived="item.bead.derived" :dropped="row.lane.tone === 'dropped'" />
                                        </button>
                                    </div>
                                    <div class="ast-meta">
                                        <button
                                            type="button"
                                            class="ast-name nb-ui-focus-ring-inset"
                                            :aria-label="text('timeline.lane', {name: nameOf(row.lane.id), status: row.status.text})"
                                            data-fs-lane-name
                                            @click.stop="emit('select', row.lane.id, null)"
                                        >
                                            <span class="ast-name__text">{{ nameOf(row.lane.id) }}</span>
                                            <span class="ast-name__status" :class="{'is-warning': row.status.warning, 'is-success': row.status.success}">{{ row.status.text }}</span>
                                        </button>
                                        <button v-if="row.before" type="button" class="ast-off nb-ui-focus-ring-inset" :title="beadLabel(row.before.bead)" data-ba-strand-before @click.stop="jumpTo(row.before)">
                                            <span class="i-lucide-arrow-left size-3" aria-hidden="true" />{{ text("chapter.of", {index: row.before.bead.index}) }}
                                        </button>
                                    </div>
                                    <button v-if="row.after" type="button" class="ast-off ast-off--after nb-ui-focus-ring-inset" :title="beadLabel(row.after.bead)" data-ba-strand-after @click.stop="jumpTo(row.after)">
                                        {{ text("chapter.of", {index: row.after.bead.index}) }}<span class="i-lucide-arrow-right size-3" aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <OverlayScrollbar :target="scroller" />
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.ast {
    --ast-now: var(--status-danger);
    --ast-row: 38px;
    /* 弦离行顶多远：同轴时名字浮在弦上方，弦靠下；压缩时名字在左边一列，弦居中。 */
    --ast-y: 19px;
    /* 工作台右下角收着写作搭子时，贴右边的东西往里让出它的宽。 */
    --ast-corner: min(var(--workbench-corner-reserve, 0px), 60px);
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
.ast.is-coaxial {
    --ast-y: 27px;
}
.ast-head {
    display: flex;
    height: 34px;
    align-items: center;
    gap: 14px;
    padding: 0 10px 0 6px;
    transition: padding-right var(--motion-layout) var(--ease-layout);
}
/* 收着，或展开了却没几行时，标题行就在搭子的高度里。 */
.ast.is-low .ast-head {
    padding-right: calc(10px + var(--ast-corner));
}
.ast-toggle {
    display: inline-flex;
    height: 26px;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 6px;
    border-radius: var(--radius-control);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.ast-toggle:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}
.ast-caret {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transform: rotate(-90deg);
    transition: transform var(--motion-layout) var(--ease-layout);
}
.ast.is-open .ast-caret {
    transform: rotate(0deg);
}
.ast-title {
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}
.ast-count {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.ast-legend {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-wrap: wrap;
    height: 16px;
    align-items: center;
    gap: 16px 12px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}
.ast-legend > span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}
.ast-legend :deep(.fs-bead) {
    transform: scale(0.75);
}
.ast-stale {
    width: 14px;
    height: 2px;
    background: repeating-linear-gradient(to right, var(--status-warning) 0 3px, transparent 3px 5px);
}
.ast-tools {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

/* 收起剩标题条：高度走 grid 的 0fr 到 1fr，里面的内容不跟着压扁。 */
.ast-fold {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-layout) var(--ease-layout);
}
.ast.is-open .ast-fold {
    grid-template-rows: 1fr;
}
.ast-fold__inner {
    min-height: 0;
    overflow: hidden;
}
.ast-empty {
    padding: 14px 16px 18px;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
.ast-body {
    position: relative;
    border-top: var(--border-w) solid var(--divider);
}
/* 至多露出四行半，露出半行提示下面还有。 */
.ast-scroll {
    max-height: min(calc(24px + var(--ast-row) * 4.5), 30vh);
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    outline: none;
    scroll-padding-top: 24px;
}
.ast-canvas {
    position: relative;
}
.ast-plane {
    position: absolute;
    inset: 0;
}
.ast.is-coaxial .ast-plane {
    transform: translateX(var(--sba-x, 0));
}

.ast-ruler {
    position: sticky;
    top: 0;
    z-index: 5;
    height: 24px;
    overflow: hidden;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
.ast-tick,
.ast-now {
    position: absolute;
    top: 3px;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    white-space: nowrap;
    transform: translateX(-50%);
}
.ast-tick {
    color: var(--text-muted);
}
.ast-now {
    padding: 0 8px;
    border-radius: var(--radius-pill);
    background: var(--ast-now);
    color: var(--text-inverse);
    font-weight: var(--weight-strong);
}
.ast-now--edge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    transform: none;
    cursor: pointer;
}
.ast-now--edge.is-before {
    left: 8px;
}
.ast-now--edge.is-after {
    right: 8px;
}

.ast-rows {
    position: relative;
}
.ast-grid {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
}
.ast-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--divider);
    transform: translateX(-50%);
}
.ast-needle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    background: repeating-linear-gradient(to bottom, var(--ast-now) 0 5px, transparent 5px 9px);
    transform: translateX(-50%);
}

.ast-row {
    position: relative;
    height: var(--ast-row);
    overflow: hidden;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.ast-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}
.ast-row.is-selected {
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
}
.ast-row.is-dropped {
    opacity: 0.62;
}
.ast-solid,
.ast-tail,
.ast-future {
    position: absolute;
    top: calc(var(--ast-y) - 1px);
    height: 2px;
}
.ast-solid {
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 58%, transparent);
}
.ast-solid.is-paid {
    background: color-mix(in srgb, var(--status-success) 62%, transparent);
}
.ast-solid.is-dropped {
    background: color-mix(in srgb, var(--text-muted) 50%, transparent);
}
.ast-tail {
    background: repeating-linear-gradient(to right, color-mix(in srgb, var(--accent-main) 48%, transparent) 0 4px, transparent 4px 8px);
}
.ast-tail.is-stale {
    background: repeating-linear-gradient(to right, var(--status-warning) 0 4px, transparent 4px 8px);
}
.ast-future {
    background: repeating-linear-gradient(to right, var(--border-strong) 0 3px, transparent 3px 7px);
}
/* 点按区 24×22，看得见的珠子由 ForeshadowBead 画。 */
.ast-bead {
    position: absolute;
    top: calc(var(--ast-y) - 11px);
    z-index: 2;
    display: inline-flex;
    width: 24px;
    height: 22px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-pill);
    cursor: pointer;
    transform: translateX(-50%);
    outline: 2px solid transparent;
    outline-offset: -2px;
}
.ast-bead:focus-visible {
    outline-color: var(--accent-main);
}

/* 名字：同轴时是左上角一枚贴片，有自己的底，弦从它下面过；压缩时占左边一列。 */
.ast-meta {
    position: absolute;
    top: 1px;
    left: 8px;
    z-index: 3;
    display: flex;
    max-width: min(420px, calc(100% - 110px));
    align-items: center;
    gap: 2px;
}
.ast:not(.is-coaxial) .ast-meta {
    top: 0;
    bottom: 0;
    left: 0;
    width: var(--ast-names);
    max-width: none;
    padding-left: 8px;
}
.ast-name {
    display: inline-flex;
    min-width: 0;
    height: 18px;
    align-items: center;
    gap: 6px;
    padding: 0 6px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--bg-panel) 86%, transparent);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
}
.ast:not(.is-coaxial) .ast-name {
    height: 34px;
    flex: 1 1 auto;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
    background: none;
    line-height: 15px;
}
.ast-name__text,
.ast-name__status {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ast-name__text {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}
.ast-name__status {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.ast-name__status.is-warning {
    color: var(--status-warning);
}
.ast-name__status.is-success {
    color: var(--status-success);
}
.ast-off {
    display: inline-flex;
    height: 18px;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--bg-panel) 86%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
}
.ast-off:hover {
    color: var(--accent-text);
}
.ast-off--after {
    position: absolute;
    top: 1px;
    right: calc(8px + var(--ast-corner));
    z-index: 3;
}
@media (prefers-reduced-motion: reduce) {
    .ast-head,
    .ast-toggle,
    .ast-caret,
    .ast-fold,
    .ast-row {
        transition: none;
    }
}
</style>
