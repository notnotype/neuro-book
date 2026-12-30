<script setup lang="ts">
/**
 * 跨章伏笔（docs/specs/plot/chapter-arrange.md 输出 28）：贴着章列下边的抽屉，一条伏笔一根弦。两把尺：同轴时珠子落在章列的正中、跟着
 * 章列横滚；压缩时全书的章铺进看得见的宽。纵排没有横着的章列，只有压缩。
 *
 * 版面：标题条 34px，收起后只剩它，写着几条、几条久没提；展开后下面是会竖滚的弦，刻度吸在顶上。弦区的高总是整数行：没拖过时
 * 按条数定，拖上沿或在上沿按上下键改，双击回到按条数定。一条能画的弦都没有时展不开。横着平移的一层（珠子、线、刻度、朱砂针）由 `axis-planes.ts`
 * 带动，与章列同一帧；名字贴在左边不走。同轴时名字浮在弦的上方、不占宽度，否则弦就要比章列往右错；压缩时名字单独占
 * 左边一列。
 *
 * 长书有几百章、上百条伏笔：只画看得见的几行与视野附近的刻度。横滚时珠子与线的位置不变（平移的是整层），要跟着变的只有行两端的
 * “第 N 章”、朱砂章签停不停在边上与刻度的窗口，它们没变时组件不重画。
 *
 * 键盘同脉络轴：名字按钮在 Tab 序里，上下键换行；右键进到这一行的珠子，左到头回到名字，Enter 打开。
 */
import {computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch} from "vue";

import {Button, OverlayScrollbar, ViewSwitch} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import {bookAxis, chaptersInView, coaxialAxis, strandNeighbors, strandOrder, strandRow} from "../../beats/arrange-axis";
import type {ArrangeAxis, StrandBead, StrandScale} from "../../beats/arrange-axis";
import {useAxisPlanes} from "../../beats/axis-planes";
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
    /** 作者拖出来的行数；null 是没拖过，按条数定。 */
    rowsShown?: number | null;
    nameOf: (id: string) => string;
    status: (lane: TimelineLane) => LaneStatus;
    /** 编辑抽屉打开着的那一条。 */
    selected?: string | null;
    loading?: boolean;
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
}>(), {
    rowsShown: null,
    selected: null,
    loading: false,
    blockedReason: "",
});

const emit = defineEmits<{
    (event: "update:scale", value: StrandScale): void;
    (event: "update:open", value: boolean): void;
    /** 拖了高：露出几行；null 是回到按条数定。 */
    (event: "update:rows-shown", value: number | null): void;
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
/** 一行弦的高。 */
const ROW = 41;
/** 标题条加刻度的高，算露得下几行时扣掉。 */
const CHROME = 58;
/** 没拖过时至多露几行；连同标题条不超过舞台的四成半，拖的时候放宽到六成。 */
const ROWS_DEFAULT = 6;
const SHARE_DEFAULT = 0.45;
const SHARE_DRAGGED = 0.6;
/** 滚到半行时多碰到一行；上下各多画几行，滚动、Tab 走到下一行时它已经在。 */
const ROWS_OVERSCAN = 3;

const coaxial = computed(() => props.scale === "coaxial" && props.axis.horizontal);
const names = computed(() => (props.axis.viewW < 640 ? NAMES_NARROW : NAMES_WIDE));
const total = computed(() => Math.max(0, ...props.chapters.values()));
const bookLeft = computed(() => names.value + PAD);
const bookRight = computed(() => Math.max(bookLeft.value + 1, props.axis.viewW - PAD - 6));
/** 单独取出来：横滚时它是同一个数组，下面的位置都不重算。 */
const axisChapters = computed(() => props.axis.chapters);
const axisOf = computed(() =>
    coaxial.value ? coaxialAxis(axisChapters.value, (id) => props.chapters.get(id)) : bookAxis(total.value, bookLeft.value, bookRight.value),
);
const rows = computed(() => strandOrder(props.lanes).map((lane) => strandRow(lane, axisOf.value)));
const vPlane = useAxisPlanes(() => (coaxial.value ? -props.axis.scrollX : null));

const staleCount = computed(() => rows.value.filter((row) => row.lane.tone === "stale").length);
/** 有没有一条画得出珠子；没有时展开也是空的。 */
const drawable = computed(() => rows.value.some((row) => row.beads.length > 0));
const expanded = computed(() => props.open && drawable.value);

/* ---------- 露几行 ---------- */
const rowsFit = (share: number): number => Math.max(1, Math.min(rows.value.length, Math.floor((props.axis.stageH * share - CHROME) / ROW)));
/** 拖着上沿时的行数；松手才交出去。 */
const dragRows = shallowRef<number | null>(null);
const rowsMax = computed(() => rowsFit(SHARE_DRAGGED));
const rowsOpen = computed(() => {
    const wanted = dragRows.value ?? props.rowsShown;
    return wanted === null ? Math.min(ROWS_DEFAULT, rowsFit(SHARE_DEFAULT)) : Math.min(rowsMax.value, Math.max(1, wanted));
});
let gripFrom: {readonly y: number; readonly rows: number} | null = null;
const onGripDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    gripFrom = {y: event.clientY, rows: rowsOpen.value};
    dragRows.value = rowsOpen.value;
};
const onGripMove = (event: PointerEvent): void => {
    if (gripFrom !== null) dragRows.value = Math.min(rowsMax.value, Math.max(1, gripFrom.rows + Math.round((gripFrom.y - event.clientY) / ROW)));
};
const onGripEnd = (commit: boolean): void => {
    if (gripFrom === null) return;
    const next = dragRows.value;
    if (commit && next !== null && next !== gripFrom.rows) emit("update:rows-shown", next);
    gripFrom = null;
    dragRows.value = null;
};
const onGripKey = (event: KeyboardEvent): void => {
    const next = {ArrowUp: rowsOpen.value + 1, ArrowDown: rowsOpen.value - 1, Home: 1, End: rowsMax.value}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = Math.min(rowsMax.value, Math.max(1, next));
    if (clamped !== rowsOpen.value) emit("update:rows-shown", clamped);
};

/* ---------- 只画看得见的行 ---------- */
const rowAt = computed(() => new Map(rows.value.map((row, at) => [row.lane.id, at])));
/** 滚到第几行。 */
const scrolledRow = shallowRef(0);
/** 最后聚焦或选中的那一行：滚出视野也留着，连同上下各一行。留着它，焦点不会丢，方向键接着走，抽屉收起时焦点也还得回来。 */
const anchorLane = shallowRef<string | null>(null);
watch(() => props.selected, (lane) => {
    if (lane !== null) anchorLane.value = lane;
}, {immediate: true});
const mounted = computed((previous?: readonly number[]) => {
    const count = rows.value.length;
    const first = Math.min(scrolledRow.value, Math.max(0, count - rowsOpen.value));
    const at = new Set<number>();
    for (let row = first - ROWS_OVERSCAN; row < first + rowsOpen.value + ROWS_OVERSCAN; row += 1) at.add(row);
    const anchor = anchorLane.value === null ? undefined : rowAt.value.get(anchorLane.value);
    if (anchor !== undefined) for (const row of [anchor - 1, anchor, anchor + 1]) at.add(row);
    const next = [...at].filter((row) => row >= 0 && row < count).sort((a, b) => a - b);
    return previous !== undefined && previous.length === next.length && previous.every((row, index) => row === next[index]) ? previous : next;
});
const shownRows = computed(() => mounted.value.map((at) => ({...rows.value[at]!, top: at * ROW, status: props.status(rows.value[at]!.lane)})));
/** 每一行两端写的邻珠，与 `shownRows` 一一对应；一颗都没换时交回上一份，横滚时不重画。 */
const edges = computed((previous?: readonly ReturnType<typeof strandNeighbors>[]) => {
    const next = shownRows.value.map((row) => (coaxial.value ? strandNeighbors(row, props.axis) : {before: null, after: null}));
    return previous !== undefined && previous.length === next.length && previous.every((edge, at) => edge.before === next[at]!.before && edge.after === next[at]!.after) ? previous : next;
});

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
    const chapter = axisChapters.value.find((item) => props.chapters.get(item.id) === props.now);
    if (chapter !== undefined) emit("jump", chapter.id);
};
/** 横滚到第几屏：刻度按它换窗口，一屏以内不重算。 */
const screen = computed(() => (coaxial.value ? Math.floor(props.axis.scrollX / Math.max(1, props.axis.viewW)) : 0));
/** 同轴时每章一个刻度，只画视野左右各一屏以内的；压缩时按宽度抽稀，第一章总在。朱砂章签盖住的刻度不写数。 */
const ticks = computed(() => {
    const indexes = coaxial.value
        ? chaptersInView({chapters: axisChapters.value, scrollX: screen.value * props.axis.viewW, viewW: props.axis.viewW * 2}, props.axis.viewW).flatMap((chapter) => props.chapters.get(chapter.id) ?? [])
        : total.value === 0
          ? []
          : ticksOf(1, total.value, tickStep((bookRight.value - bookLeft.value) / Math.max(1, total.value - 1), 40));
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

const readScroll = (): void => {
    scrolledRow.value = Math.floor((scroller.value?.scrollTop ?? 0) / ROW);
};
// 弦会整块卸掉再挂上（伏笔删光、重读），页面停放再回来时滚动位置也可能变而没有滚动事件：换了元素、尺寸变了都重读一次。
const resized = new ResizeObserver(readScroll);
watch(scroller, (element) => {
    resized.disconnect();
    if (element !== null) resized.observe(element);
    readScroll();
}, {flush: "post"});
onBeforeUnmount(() => resized.disconnect());

/* ---------- 键盘 ---------- */
const nameButton = (lane: string): HTMLElement | null => root.value?.querySelector<HTMLElement>(`[data-fs-lane-id="${CSS.escape(lane)}"] [data-fs-lane-name]`) ?? null;
const beadButtons = (row: Element | null): HTMLElement[] => [...(row?.querySelectorAll<HTMLElement>("[data-fs-bead]") ?? [])];
const laneOf = (target: EventTarget | null): string | null => (target as Element | null)?.closest<HTMLElement>("[data-fs-lane]")?.dataset["fsLaneId"] ?? null;
const onRowFocus = (event: FocusEvent): void => {
    anchorLane.value = laneOf(event.target) ?? anchorLane.value;
};
/** 按次序走，不按页面里有的行走。旁边一行总是画着的（`anchorLane`），聚焦时浏览器把它滚进来。 */
const stepRow = (row: Element, delta: 1 | -1): void => {
    const at = rowAt.value.get(laneOf(row) ?? "");
    if (at === undefined) return;
    const next = rows.value[Math.min(rows.value.length - 1, Math.max(0, at + delta))]!.lane.id;
    nameButton(next)?.focus();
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
    <section ref="root" class="ast" :class="{'is-open': expanded, 'is-low': !expanded || rowsOpen < 2, 'is-coaxial': coaxial}" :aria-label="text('arrange.strands.title')" data-ba-strands :aria-busy="loading || undefined" :data-ba-strands-scale="coaxial ? 'coaxial' : 'book'" :style="{'--ast-names': `${names}px`, '--ast-row': `${ROW}px`, '--ast-shown': rowsOpen}" @keydown="onRowKey">
        <div
            v-if="expanded"
            class="ast-grip"
            role="separator"
            aria-orientation="horizontal"
            tabindex="0"
            :aria-label="text('arrange.strands.resize')"
            :aria-valuemin="1"
            :aria-valuemax="rowsMax"
            :aria-valuenow="rowsOpen"
            :aria-valuetext="text('arrange.strands.rows', {count: rowsOpen})"
            data-ba-strands-resize
            @pointerdown="onGripDown"
            @pointermove="onGripMove"
            @pointerup="onGripEnd(true)"
            @pointercancel="onGripEnd(false)"
            @keydown="onGripKey"
            @dblclick="emit('update:rows-shown', null)"
        />
        <header class="ast-head">
            <button type="button" class="ast-toggle nb-ui-focus-ring-inset" :aria-expanded="expanded" :disabled="!drawable" data-ba-strands-toggle @click="emit('update:open', !open)">
                <span class="i-lucide-chevron-down ast-caret" aria-hidden="true" />
                <span class="ast-title">{{ text("arrange.strands.title") }}</span>
                <span class="ast-count" data-ba-strands-count>{{ rows.length }}</span>
                <span v-if="staleCount > 0" class="ast-stale-count" data-ba-strands-stale>{{ text("arrange.strands.staleCount", {count: staleCount}) }}</span>
            </button>
            <span v-if="expanded && axis.viewW >= 560" class="ast-legend" aria-hidden="true">
                <span v-for="role in LEGEND" :key="role"><ForeshadowBead :role="role" written />{{ text(ROLE[role]).trim() }}</span>
                <span><i class="ast-stale" />{{ text("arrange.strands.stale") }}</span>
            </span>
            <span class="ast-tools">
                <ViewSwitch v-if="expanded && axis.horizontal" size="xs" focus-ring="inset" :options="scaleOptions" :model-value="scale" :aria-label="text('arrange.strands.scale')" data-ba-strands-scale-choice @update:model-value="(value) => emit('update:scale', value as StrandScale)" />
                <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :aria-label="text('ledger.create')" :title="blockedReason || text('ledger.create')" :disabled="blockedReason !== ''" data-ba-strands-create @click="emit('create')">{{ axis.viewW >= 640 ? text("ledger.create") : "" }}</Button>
            </span>
        </header>
        <div class="ast-fold" :inert="!expanded || undefined">
            <div class="ast-fold__inner">
                <div v-if="rows.length > 0" ref="content" class="ast-body">
                    <div ref="scroller" class="ast-scroll" tabindex="-1" @scroll.passive="readScroll">
                        <div class="ast-canvas">
                            <div class="ast-ruler">
                                <div v-plane class="ast-plane" aria-hidden="true">
                                    <span v-for="tick in ticks" :key="tick.index" class="ast-tick" :style="{left: `${tick.x}px`}">{{ tick.under ? "" : tick.index }}</span>
                                    <span v-if="nowX !== null && nowEdge === null" class="ast-now" :style="{left: `${nowX}px`}" data-ba-strands-now>{{ text("timeline.now", {index: now}) }}</span>
                                </div>
                                <button v-if="nowEdge !== null" type="button" class="ast-now ast-now--edge nb-ui-focus-ring-inset" :class="`is-${nowEdge}`" data-ba-strands-now-edge @click="jumpToNow">
                                    <span v-if="nowEdge === 'before'" class="i-lucide-arrow-left size-3" aria-hidden="true" />{{ text("timeline.now", {index: now}) }}<span v-if="nowEdge === 'after'" class="i-lucide-arrow-right size-3" aria-hidden="true" />
                                </button>
                            </div>
                            <div class="ast-rows" :style="{height: `${rows.length * ROW}px`}" @focusin="onRowFocus">
                                <div class="ast-grid" aria-hidden="true">
                                    <div v-plane class="ast-plane">
                                        <span v-for="tick in ticks" :key="tick.index" class="ast-line" :style="{left: `${tick.x}px`}" />
                                        <span v-if="nowX !== null" class="ast-needle" :style="{left: `${nowX}px`}" />
                                    </div>
                                </div>
                                <div
                                    v-for="(row, at) in shownRows"
                                    :key="row.lane.id"
                                    class="ast-row"
                                    :class="{'is-selected': selected === row.lane.id, 'is-dropped': row.lane.tone === 'dropped'}"
                                    :style="{top: `${row.top}px`}"
                                    data-fs-lane
                                    :data-fs-lane-id="row.lane.id"
                                    :data-fs-tone="row.lane.tone"
                                    @click="emit('select', row.lane.id, null)"
                                >
                                    <div v-plane class="ast-plane">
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
                                            <span v-if="coaxial" class="ast-bead__chapter" aria-hidden="true">{{ item.bead.index }}</span>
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
                                            <span class="ast-dot" :class="`is-${row.lane.importance}`" aria-hidden="true" />
                                            <span class="ast-name__text">{{ nameOf(row.lane.id) }}</span>
                                            <span class="ast-name__status" :class="{'is-warning': row.status.warning, 'is-success': row.status.success}">{{ row.status.text }}</span>
                                        </button>
                                        <button v-if="edges[at]?.before" type="button" class="ast-off nb-ui-focus-ring-inset" :title="beadLabel(edges[at]!.before!.bead)" data-ba-strand-before @click.stop="jumpTo(edges[at]!.before!)">
                                            <span class="i-lucide-arrow-left size-3" aria-hidden="true" />{{ text("chapter.of", {index: edges[at]!.before!.bead.index}) }}
                                        </button>
                                    </div>
                                    <button v-if="edges[at]?.after" type="button" class="ast-off ast-off--after nb-ui-focus-ring-inset" :title="beadLabel(edges[at]!.after!.bead)" data-ba-strand-after @click.stop="jumpTo(edges[at]!.after!)">
                                        {{ text("chapter.of", {index: edges[at]!.after!.bead.index}) }}<span class="i-lucide-arrow-right size-3" aria-hidden="true" />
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
    /* 弦离行顶多远：同轴时名字浮在弦上方，弦靠下；压缩时名字在左边一列，弦居中。 */
    --ast-y: 20px;
    /* 工作台右下角收着写作搭子时，贴右边的东西往里让出它的宽。 */
    --ast-corner: min(var(--workbench-corner-reserve, 0px), 60px);
    position: relative;
    border-top: var(--border-w) solid var(--border-color);
    background: var(--panel-surface);
}
/* 上沿的把手：平时看不见，悬停、拖着、键盘停在上面时一条细线。 */
.ast-grip {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 6;
    height: 7px;
    outline: none;
    cursor: ns-resize;
    touch-action: none;
}
.ast-grip::after {
    content: "";
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    height: 2px;
    background: var(--accent-main);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.ast-grip:hover::after,
.ast-grip:active::after,
.ast-grip:focus-visible::after {
    opacity: 0.7;
}
.ast.is-coaxial {
    --ast-y: 24px;
}
.ast-head {
    display: flex;
    height: 34px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px 0 6px;
    transition: padding-right var(--motion-layout) var(--ease-layout);
}
/* 收着，或展开了却没几行时，标题行就在搭子的高度里。 */
.ast.is-low .ast-head {
    padding-right: calc(10px + var(--ast-corner));
}
.ast-toggle {
    display: inline-flex;
    min-width: 0;
    height: 26px;
    flex: 0 1 auto;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 6px;
    border-radius: var(--radius-control);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.ast-toggle:disabled {
    cursor: default;
}
.ast-toggle:disabled .ast-caret {
    opacity: 0.4;
}
.ast-toggle:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}
.ast-caret {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-muted);
    transform: rotate(-90deg);
    transition: transform var(--motion-layout) var(--ease-layout);
}
.ast.is-open .ast-caret {
    transform: rotate(0deg);
}
.ast-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}
.ast-count {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.ast-stale-count {
    flex-shrink: 0;
    color: var(--status-warning);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.ast-stale-count::before {
    content: "·";
    margin-right: 6px;
    color: var(--text-muted);
}
.ast-legend {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-wrap: wrap;
    height: 16px;
    margin-left: 6px;
    align-items: center;
    gap: 16px 12px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}
@media (max-width: 560px) {
    .ast-legend {
        display: none;
    }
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
/* 弦铺在比标题条深一点的纸上，刻度再深一点。 */
.ast-body {
    --ast-paper: color-mix(in srgb, var(--bg-subtle) 45%, var(--bg-panel));
    position: relative;
    background: var(--ast-paper);
    border-top: var(--border-w) solid var(--divider);
}
/* 刻度加整数行，不切半行；行数由脚本按条数、舞台的高与作者拖的定。 */
.ast-scroll {
    height: calc(24px + var(--ast-row) * var(--ast-shown));
    transition: height var(--motion-fast) var(--ease-layout);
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

.ast-ruler {
    position: sticky;
    top: 0;
    z-index: 5;
    height: 24px;
    overflow: hidden;
    border-bottom: var(--border-w) solid var(--divider);
    background: color-mix(in srgb, var(--bg-subtle) 85%, var(--bg-panel));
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
    position: absolute;
    left: 0;
    right: 0;
    height: var(--ast-row);
    overflow: hidden;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.ast-row::after {
    content: "";
    position: absolute;
    right: 16px;
    bottom: 0;
    left: 16px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
    pointer-events: none;
}
.ast-row:hover {
    --ast-row-paper: color-mix(in srgb, var(--text-main) 4%, var(--ast-paper));
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}
.ast-row.is-selected {
    --ast-row-paper: color-mix(in srgb, var(--accent-main) 9%, var(--ast-paper));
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
/* 垫在珠子后面：纸底要盖住穿过的线，不能盖到珠子的下沿；底色与过渡跟着整行走，悬停、选中时看不出接缝。 */
.ast-bead__chapter {
    position: absolute;
    top: 16px;
    left: 50%;
    z-index: -1;
    padding: 0 2px;
    background: var(--ast-row-paper, var(--ast-paper));
    color: var(--text-muted);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    line-height: 10px;
    pointer-events: none;
    transform: translateX(-50%);
    transition: background-color var(--motion-fast) var(--ease-layout);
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
/* 重要程度，三档颜色与脉络轴一致；名字按钮的读屏说明与脉络轴的抽屉里都有字。 */
.ast-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}
.ast-dot.is-main {
    background: var(--accent-main);
}
.ast-dot.is-side {
    background: var(--status-warning);
}
.ast-dot.is-minor {
    background: var(--text-muted);
}
/* 压缩时名字是两行，点落在名字左边、对着第一行。 */
.ast:not(.is-coaxial) .ast-dot {
    position: absolute;
    left: 9px;
    top: 10px;
}
.ast:not(.is-coaxial) .ast-name {
    padding-left: 14px;
}
.ast-name__text {
    color: var(--text-main);
    font-weight: var(--weight-strong);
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
    .ast-grip::after,
    .ast-scroll,
    .ast-row,
    .ast-bead__chapter {
        transition: none;
    }
}
</style>
