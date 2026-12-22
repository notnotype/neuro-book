<script setup lang="ts">
/**
 * 伏笔脉络轴的画布（docs/specs/plot/author-ui.md 输出 10–11）：上面一条章节刻度尺（卷的范围、刻度、所选位置的朱砂章签），下面一行一条
 * 伏笔丝弦。数据由页面算好（`foreshadow-timeline.ts`），这里只摆位置、发选择。
 *
 * 版面：一个滚动容器同时管横竖两向。刻度尺吸顶，每行左边的名字列吸左，所以长篇横滚时名字与刻度不走；竖的网格线、所选位置的竖线
 * 画在丝弦上面、名字列下面（层次：网格 1 < 珠子 3 < 名字列 4 < 刻度尺 20）。每章占的像素按可用宽度均分，少于 `MIN_PX` 时改成
 * 横向滚动；宽度一变就重算（拖窗口宽度是高频操作，珠子不做位移过渡）。
 *
 * 键盘：每行的名字按钮在 Tab 序里，上下键换行；右键进到这一行的珠子，左右键在珠子间走，左到头回到名字，Enter 打开。
 */
import {computed, nextTick, onBeforeUnmount, shallowRef, watch} from "vue";

import type {AuthorName} from "../../core/author/knowing";
import type {Role} from "../../core/foreshadowing";
import type {LaneBead, TimelineGroup, TimelineLane, TimelineLens, TimelineVolume} from "../foreshadow-timeline";
import {tickStep, ticksOf} from "../foreshadow-timeline";
import {useContainerWidth} from "../page-shell";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    groups: readonly TimelineGroup[];
    lens: TimelineLens;
    names: Readonly<Record<string, AuthorName>>;
    /** 画哪一段章：序号，从 1 起。 */
    from: number;
    to: number;
    volumes: readonly TimelineVolume[];
    /** 所选位置所在章的序号；0 是还没到第一章，不画竖线。 */
    now: number;
    /** 打开着抽屉的那一条。 */
    selected?: string | null;
    /** 需留心：其余丝弦压淡。 */
    attention?: boolean;
    /** 这一行的状态文字（页面按读取位置写）。 */
    status: (lane: TimelineLane) => {readonly text: string; readonly warning: boolean; readonly success: boolean};
    kindLabel: (kind: string | null) => string;
}>(), {
    selected: null,
    attention: false,
});

const emit = defineEmits<{
    /** 点了一行（`bead` 为 null）或一颗珠子。 */
    (event: "select", lane: string, bead: string | null): void;
}>();

const text = usePlotText();

/** 名字列的宽；容器窄时收窄。 */
const META_WIDE = 236;
const META_NARROW = 148;
/** 轨道两端留白：第一章与最后一章的珠子不贴边。 */
const PAD = 16;
/** 每章至少这么多像素，再挤就横向滚动。 */
const MIN_PX = 8;
/** 珠子下的章号至少隔这么远才画，挤在一起时只画前一个。 */
const LABEL_GAP = 22;

const scroller = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(scroller);
/** 窄屏：名字栏收窄，丝弦名与副行改为折行而不是省略号截断，图例让给条数。 */
const narrow = computed(() => Number.isFinite(width.value) && width.value < 640);
const meta = computed(() => (narrow.value ? META_NARROW : META_WIDE));
const span = computed(() => Math.max(1, props.to - props.from));
/** 量不到宽度时（组件测试）按 1024 排。 */
const available = computed(() => Math.max(0, (Number.isFinite(width.value) ? width.value : 1024) - meta.value - 24));
const pxPer = computed(() => Math.max(MIN_PX, (available.value - PAD * 2) / span.value));
const trackWidth = computed(() => pxPer.value * span.value + PAD * 2);
const x = (index: number): number => PAD + (index - props.from) * pxPer.value;
const inRange = (index: number): boolean => index >= props.from && index <= props.to;
const clampX = (index: number): number => x(Math.min(Math.max(index, props.from), props.to));

const ticks = computed(() => ticksOf(props.from, props.to, tickStep(pxPer.value)));
const bands = computed(() =>
    props.volumes
        .filter((volume) => volume.to >= props.from && volume.from <= props.to)
        .map((volume) => {
            const left = clampX(volume.from) - pxPer.value / 2;
            const right = clampX(volume.to) + pxPer.value / 2;
            return {title: volume.title, left: Math.max(0, left), width: Math.max(0, Math.min(trackWidth.value, right) - Math.max(0, left))};
        }),
);
const nowVisible = computed(() => props.now > 0 && inRange(props.now));
/** 朱砂章号标签约 60px 宽，盖在刻度数字上：挨着它的刻度数字让位，刻度线照画。 */
const underCap = (tick: number): boolean => nowVisible.value && Math.abs(x(tick) - x(props.now)) < 40;
const laneCount = computed(() => new Set(props.groups.flatMap((group) => group.lanes.map((lane) => lane.id))).size);

const SHORT = {main: "timeline.importanceShort.main", side: "timeline.importanceShort.side", minor: "timeline.importanceShort.minor"} as const;
const ROLE = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const;

const beadLabel = (bead: LaneBead): string => {
    const label = text("timeline.bead", {chapter: text("chapter.of", {index: bead.index}), role: text(ROLE[bead.role]).trim(), state: text(bead.written ? "ledger.legendWritten" : "ledger.legendPlanned")});
    return bead.nodes.length > 1 ? text("timeline.beadMore", {label, count: bead.nodes.length - 1}) : label;
};
const nameOf = (id: string): string => props.names[id]?.name ?? id;
const groupTitle = (group: TimelineGroup): string =>
    group.entry === null ? text(props.lens === "person" ? "timeline.group.nonePerson" : "timeline.group.noneObject") : nameOf(group.entry);

/** 每行要画的珠子与它们的章号是否画出（挤在一起时让给前一个）。 */
const beadsOf = (lane: TimelineLane): readonly {readonly bead: LaneBead; readonly left: number; readonly showLabel: boolean}[] => {
    let lastLabel = Number.NEGATIVE_INFINITY;
    return lane.beads.filter((bead) => inRange(bead.index)).map((bead) => {
        const left = x(bead.index);
        const showLabel = left - lastLabel >= LABEL_GAP;
        if (showLabel) lastLabel = left;
        return {bead, left, showLabel};
    });
};
const segment = (from: number, to: number): {readonly left: string; readonly width: string} | null => {
    if (to < props.from || from > props.to || to <= from) return null;
    const left = clampX(from);
    return {left: `${String(left)}px`, width: `${String(clampX(to) - left)}px`};
};

const ROLE_CLASS: Readonly<Record<Role, string>> = {plant: "fs-bead--plant", echo: "fs-bead--echo", mislead: "fs-bead--mislead", partial: "fs-bead--partial", payoff: "fs-bead--payoff"};

/* ---------- 键盘 ---------- */
const laneButtons = (): HTMLElement[] => [...(scroller.value?.querySelectorAll<HTMLElement>("[data-fs-lane-name]") ?? [])];
const beadButtonsOf = (laneEl: Element | null): HTMLElement[] => [...(laneEl?.querySelectorAll<HTMLElement>("[data-fs-bead]") ?? [])];
const onNameKey = (event: KeyboardEvent): void => {
    const current = event.currentTarget as HTMLElement;
    const all = laneButtons();
    const at = all.indexOf(current);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        all[Math.min(all.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if (event.key === "ArrowRight") {
        const first = beadButtonsOf(current.closest("[data-fs-lane]"))[0];
        if (first !== undefined) {
            event.preventDefault();
            first.focus();
        }
    }
};
const onBeadKey = (event: KeyboardEvent): void => {
    const current = event.currentTarget as HTMLElement;
    const laneEl = current.closest("[data-fs-lane]");
    const beads = beadButtonsOf(laneEl);
    const at = beads.indexOf(current);
    const name = laneEl?.querySelector<HTMLElement>("[data-fs-lane-name]") ?? null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const next = at + (event.key === "ArrowRight" ? 1 : -1);
        if (next < 0) name?.focus();
        else beads[Math.min(next, beads.length - 1)]?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const all = laneButtons();
        const index = name === null ? -1 : all.indexOf(name);
        all[Math.min(all.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
    }
};

/* ---------- 网格覆盖层不画到名字列下面 ----------
 * 名字列吸左，行里靠它的底色盖住横滚过来的轨道；最后一行下面没有名字列，网格线、朱砂针会露出来。按横滚量从左边裁掉覆盖层，
 * 直接写元素样式、不走响应式：滚动每帧都触发，不必为此重排模板。 */
const overlay = shallowRef<HTMLElement | null>(null);
const clipOverlay = (): void => {
    if (overlay.value !== null && scroller.value !== null) overlay.value.style.clipPath = `inset(0 0 0 ${String(scroller.value.scrollLeft)}px)`;
};
watch([scroller, overlay], ([el], [old]) => {
    old?.removeEventListener("scroll", clipOverlay);
    el?.addEventListener("scroll", clipOverlay, {passive: true});
    clipOverlay();
});
onBeforeUnmount(() => scroller.value?.removeEventListener("scroll", clipOverlay));

/* ---------- 轴第一次放不下、要横向滚动时，把所选位置滚进视野 ----------
 * 只在真的滚过之后才算居中过：轴放得下时没有可滚的，等之后变窄（宽度先量到大的、再收窄）放不下了再居中一次；
 * 居中过之后不再动，读者自己滚到哪里就停在哪里。 */
let centered = false;
watch(
    [() => trackWidth.value, () => props.now, () => laneCount.value, () => available.value],
    async () => {
        if (centered || scroller.value === null || laneCount.value === 0 || !Number.isFinite(width.value)) return;
        if (!nowVisible.value || trackWidth.value <= available.value) return;
        centered = true;
        await nextTick();
        const el = scroller.value;
        if (el === null) return;
        el.scrollLeft = Math.max(0, x(props.now) - available.value / 2);
    },
    {flush: "post"},
);
</script>

<template>
    <div ref="scroller" class="fs-scroller" :class="{'is-narrow': narrow}" data-fs-timeline :style="{'--fs-meta': `${meta}px`}">
        <div class="fs-canvas" :style="{width: `${meta + trackWidth + 24}px`}">
            <!-- 刻度尺：吸顶；左上角是条数与重要程度的图例 -->
            <div class="fs-ruler">
                <div class="fs-corner">
                    <span class="whitespace-nowrap tabular-nums">{{ text("timeline.corner", {count: laneCount}) }}</span>
                    <span v-if="!narrow" class="fs-legend" aria-hidden="true">
                        <span v-for="key in (['main', 'side', 'minor'] as const)" :key="key" class="inline-flex items-center gap-1">
                            <span class="fs-dot" :class="`fs-dot--${key}`" />{{ text(SHORT[key]) }}
                        </span>
                    </span>
                </div>
                <div class="fs-ruler-track" :style="{width: `${trackWidth}px`}" aria-hidden="true">
                    <span v-for="band in bands" :key="band.title + band.left" class="fs-band" :style="{left: `${band.left}px`, width: `${band.width}px`}">{{ band.title }}</span>
                    <span v-for="tick in ticks" :key="tick" class="fs-tick" :style="{left: `${x(tick)}px`}">
                        <span :class="{invisible: underCap(tick)}">{{ tick }}</span>
                        <span class="fs-tick-mark" />
                    </span>
                    <span v-if="nowVisible" class="fs-now-cap" :style="{left: `${x(now)}px`}" data-fs-now>{{ text("timeline.now", {index: now}) }}</span>
                </div>
            </div>

            <div class="fs-body">
                <!-- 网格与所选位置的竖线：在丝弦上面、名字列下面，不接指针 -->
                <div ref="overlay" class="fs-overlay" :style="{width: `${trackWidth}px`}" aria-hidden="true">
                    <span v-for="tick in ticks" :key="tick" class="fs-grid-line" :style="{left: `${x(tick)}px`}" />
                    <span v-if="nowVisible" class="fs-future" :style="{left: `${x(now)}px`}" />
                    <span v-if="nowVisible" class="fs-needle" :style="{left: `${x(now)}px`}" />
                </div>

                <section v-for="group in groups" :key="group.key" class="fs-group" :data-fs-group="group.entry ?? ''">
                    <div v-if="lens !== 'volume'" class="fs-group-head">
                        <div class="fs-group-title">
                            <span class="fs-group-badge" :class="{'fs-group-badge--none': group.entry === null}" aria-hidden="true">
                                <span v-if="group.entry === null" class="i-lucide-minus size-3.5" />
                                <template v-else>{{ groupTitle(group).slice(0, 1) }}</template>
                            </span>
                            <h3 class="font-semibold text-[var(--text-main)]">{{ groupTitle(group) }}</h3>
                            <span class="text-[var(--text-muted)] tabular-nums">{{ text("timeline.group.meta", {count: group.lanes.length}) }}</span>
                        </div>
                    </div>
                    <div
                        v-for="lane in group.lanes"
                        :key="lane.id"
                        class="fs-lane"
                        :class="{
                            'is-selected': selected === lane.id,
                            'is-dropped': lane.tone === 'dropped',
                            'is-dimmed': attention && !lane.attention,
                            'is-attention': attention && lane.attention,
                        }"
                        data-fs-lane
                        :data-fs-lane-id="lane.id"
                        :data-fs-tone="lane.tone"
                        @click="emit('select', lane.id, null)"
                    >
                        <div class="fs-meta">
                            <button
                                type="button"
                                class="fs-name nb-ui-focus-ring"
                                data-fs-lane-name
                                :aria-label="text('timeline.lane', {name: nameOf(lane.id), status: status(lane).text})"
                                :aria-pressed="selected === lane.id"
                                @click.stop="emit('select', lane.id, null)"
                                @keydown="onNameKey"
                            >
                                <span class="fs-dot" :class="`fs-dot--${lane.importance}`" aria-hidden="true" />
                                <span :class="narrow ? 'min-w-0' : 'truncate'">{{ nameOf(lane.id) }}</span>
                                <span v-if="lane.attention" class="fs-breath" aria-hidden="true" />
                            </button>
                            <p class="fs-sub">
                                <span :class="narrow ? '' : 'truncate'">{{ kindLabel(lane.row.kind) }}</span>
                                <span aria-hidden="true">·</span>
                                <span class="tabular-nums" :class="{truncate: !narrow, 'text-[var(--status-warning)]': status(lane).warning, 'text-[var(--status-success)]': status(lane).success}" data-fs-status>{{ status(lane).text }}</span>
                            </p>
                        </div>
                        <div class="fs-track" :style="{width: `${trackWidth}px`}">
                            <span v-if="lane.solid && segment(lane.solid.from, lane.solid.to)" class="fs-span" :class="`fs-span--${lane.tone}`" :style="segment(lane.solid.from, lane.solid.to)!" />
                            <span v-if="lane.tail && segment(lane.tail.from, lane.tail.to)" class="fs-tail" :class="{'fs-tail--stale': lane.tail.stale}" :style="segment(lane.tail.from, lane.tail.to)!" />
                            <span v-if="lane.future && segment(lane.future.from, lane.future.to)" class="fs-future-line" :style="segment(lane.future.from, lane.future.to)!" />
                            <button
                                v-for="item in beadsOf(lane)"
                                :key="item.bead.key"
                                type="button"
                                tabindex="-1"
                                class="fs-bead-btn"
                                :style="{left: `${item.left}px`}"
                                :title="beadLabel(item.bead)"
                                :aria-label="beadLabel(item.bead)"
                                data-fs-bead
                                :data-fs-bead-key="item.bead.key"
                                :data-fs-written="item.bead.written ? 'true' : 'false'"
                                @click.stop="emit('select', lane.id, item.bead.key)"
                                @keydown="onBeadKey"
                            >
                                <span class="fs-bead" :class="[ROLE_CLASS[item.bead.role], item.bead.written ? '' : 'fs-bead--planned']">
                                    <span v-if="item.bead.role === 'payoff'" class="i-lucide-check size-2.5" aria-hidden="true" />
                                    <span v-if="item.bead.derived" class="fs-bead-derived" aria-hidden="true" />
                                </span>
                                <span v-if="item.showLabel" class="fs-bead-label tabular-nums" aria-hidden="true">{{ item.bead.index }}</span>
                            </button>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    </div>
</template>

<style scoped>
.fs-scroller {
    /* 所选位置用朱砂：配色表里没有单独的“标记”色，nbook 的 danger 就是朱砂红；这里只当位置标记用，不表示出错。 */
    --fs-now: var(--status-danger);
    position: relative;
    height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
    /* 吸顶的刻度尺高 52px：键盘走到的行不被它挡住（开发规范第 5 节第 12 条）。 */
    scroll-padding-top: 60px;
    scroll-padding-left: var(--fs-meta);
}
/* 纵向排成一列、丝弦区撑满剩下的高度：行少时网格线与朱砂针仍画到看板底，不在最后一行下面断掉。 */
.fs-canvas {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 100%;
    min-height: 100%;
    padding-bottom: 72px;
}

/* ---------- 刻度尺 ---------- */
.fs-ruler {
    position: sticky;
    top: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: var(--fs-meta) auto;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-sidebar);
}
.fs-corner {
    position: sticky;
    left: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 14px 0 18px;
    background: var(--bg-sidebar);
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.fs-legend {
    display: inline-flex;
    gap: 8px;
}
.fs-ruler-track {
    position: relative;
    height: 52px;
    user-select: none;
}
.fs-band {
    position: absolute;
    top: 6px;
    overflow: hidden;
    padding: 0 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-inline: 1px solid var(--divider);
}
.fs-tick {
    position: absolute;
    bottom: 4px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    transform: translateX(-50%);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.fs-tick-mark {
    width: 1px;
    height: 5px;
    background: var(--border-strong);
}
.fs-now-cap {
    position: absolute;
    bottom: 5px;
    z-index: 1;
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background: var(--fs-now);
    color: var(--text-inverse);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transform: translateX(-50%);
    box-shadow: 0 2px 6px color-mix(in srgb, var(--fs-now) 28%, transparent);
}

/* ---------- 丝弦 ---------- */
.fs-body {
    position: relative;
    flex: 1 0 auto;
    padding-top: 6px;
}
.fs-overlay {
    position: absolute;
    top: 0;
    bottom: 0;
    left: var(--fs-meta);
    z-index: 1;
    pointer-events: none;
}
.fs-grid-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--divider);
    opacity: 0.65;
}
.fs-needle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    transform: translateX(-50%);
    background: repeating-linear-gradient(to bottom, var(--fs-now) 0 5px, transparent 5px 9px);
    opacity: 0.72;
}
.fs-future {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
}

.fs-group-head {
    position: relative;
    z-index: 4;
    margin-top: 8px;
    border-block: 1px solid var(--divider);
    background: var(--bg-sidebar);
}
/* 分组前面还有一层网格覆盖的 div，按 section 数第一个，不用 first-child。 */
.fs-group:first-of-type .fs-group-head {
    margin-top: 0;
    border-top: 0;
}
.fs-group-title {
    position: sticky;
    left: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 18px;
    font-size: var(--text-xs);
}
.fs-group-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-control);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}
/* “没关联人物/物件”不是一个条目，不取名字的头一个字，画一条短横、底色退成中性。 */
.fs-group-badge--none {
    background: var(--bg-subtle);
    color: var(--text-muted);
}

.fs-lane {
    --fs-lane-bg: var(--panel-surface);
    position: relative;
    display: grid;
    grid-template-columns: var(--fs-meta) auto;
    min-height: 62px;
    align-items: center;
    background: var(--fs-lane-bg);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.fs-lane:hover {
    --fs-lane-bg: color-mix(in srgb, var(--text-main) 4%, var(--panel-surface));
}
.fs-lane.is-selected {
    --fs-lane-bg: color-mix(in srgb, var(--accent-main) 9%, var(--panel-surface));
}
.fs-lane.is-attention {
    --fs-lane-bg: color-mix(in srgb, var(--status-warning) 7%, var(--panel-surface));
}
/* 淡化只淡内容，不淡整行：名字列吸左、靠自己的底色盖住横滚过来的轨道与网格线，底色一透明就会透出来。 */
.fs-lane > .fs-track,
.fs-meta > * {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.fs-lane.is-dropped > .fs-track,
.fs-lane.is-dropped .fs-meta > * {
    opacity: 0.58;
}
.fs-lane.is-dimmed > .fs-track,
.fs-lane.is-dimmed .fs-meta > * {
    opacity: 0.26;
}
.fs-meta {
    position: sticky;
    left: 0;
    z-index: 4;
    display: flex;
    min-width: 0;
    height: 100%;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    padding: 8px 14px 8px 12px;
    background: var(--fs-lane-bg);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.fs-name {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 7px;
    /* 上下 2px：可点区域不低于 24px（开发规范“可点区域与焦点”）。 */
    padding: 2px 6px;
    margin-left: -6px;
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-align: left;
    cursor: pointer;
}
.fs-sub {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    padding-left: 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}
/* 窄屏折行：圆点与呼吸点对齐第一行，副行可以换行。 */
.fs-scroller.is-narrow .fs-name {
    align-items: flex-start;
}
.fs-scroller.is-narrow .fs-name > .fs-dot,
.fs-scroller.is-narrow .fs-name > .fs-breath {
    margin-top: 0.55em;
}
.fs-scroller.is-narrow .fs-sub {
    flex-wrap: wrap;
    row-gap: 0;
    column-gap: 4px;
    white-space: normal;
}
.fs-dot {
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}
.fs-dot--main {
    background: var(--accent-main);
}
.fs-dot--side {
    background: var(--status-warning);
}
.fs-dot--minor {
    background: var(--text-muted);
}
.fs-breath {
    width: 7px;
    height: 7px;
    margin-left: auto;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
    animation: fs-breathe 2.6s var(--ease-loop) infinite;
}
@keyframes fs-breathe {
    0%,
    100% {
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--status-warning) 36%, transparent);
    }
    50% {
        box-shadow: 0 0 0 5px color-mix(in srgb, var(--status-warning) 0%, transparent);
    }
}

.fs-track {
    position: relative;
    height: 56px;
}
.fs-span,
.fs-tail,
.fs-future-line {
    position: absolute;
    top: 27px;
    height: 2px;
}
.fs-span {
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    opacity: 0.58;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.fs-lane:hover .fs-span,
.fs-lane.is-selected .fs-span {
    opacity: 0.92;
}
.fs-span--paid {
    background: var(--status-success);
}
.fs-span--dropped {
    background: var(--text-muted);
    opacity: 0.45;
}
.fs-tail {
    background: repeating-linear-gradient(to right, var(--accent-main) 0 4px, transparent 4px 8px);
    opacity: 0.42;
}
.fs-tail--stale {
    background: repeating-linear-gradient(to right, var(--status-warning) 0 4px, transparent 4px 8px);
    opacity: 0.8;
}
.fs-future-line {
    height: 1.5px;
    background: repeating-linear-gradient(to right, var(--border-strong) 0 3px, transparent 3px 7px);
    opacity: 0.7;
}

/* 珠子：点按区 28×28，看得见的珠子 12px。 */
.fs-bead-btn {
    position: absolute;
    top: 14px;
    z-index: 3;
    display: inline-flex;
    width: 28px;
    height: 28px;
    align-items: center;
    justify-content: center;
    padding: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    cursor: pointer;
    transform: translateX(-50%);
    outline: 2px solid transparent;
    outline-offset: 0;
}
.fs-bead-btn:focus-visible {
    outline-color: var(--accent-main);
}
.fs-bead {
    position: relative;
    display: inline-flex;
    width: 12px;
    height: 12px;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--accent-main);
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
    color: var(--text-inverse);
    transition:
        transform var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.fs-bead-btn:hover .fs-bead {
    transform: scale(1.28);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-main) 16%, transparent);
}
.fs-bead--plant {
    background: var(--accent-main);
}
.fs-bead--mislead {
    width: 10px;
    height: 10px;
    border-color: var(--status-warning);
    border-radius: 2px;
    background: var(--status-warning);
    transform: rotate(45deg);
}
.fs-bead-btn:hover .fs-bead--mislead {
    transform: rotate(45deg) scale(1.26);
}
.fs-bead--partial {
    background: linear-gradient(90deg, var(--accent-main) 50%, var(--panel-surface) 50%);
}
.fs-bead--payoff {
    width: 14px;
    height: 14px;
    border-color: var(--status-success);
    background: var(--status-success);
}
.fs-bead--planned {
    border-style: dashed;
    background: var(--panel-surface);
}
.fs-bead--planned.fs-bead--payoff {
    color: var(--status-success);
}
.fs-bead--planned.fs-bead--mislead {
    background: var(--panel-surface);
}
.fs-bead-derived {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--status-info);
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}
.fs-bead-label {
    position: absolute;
    top: 26px;
    left: 50%;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 14px;
    white-space: nowrap;
    transform: translateX(-50%);
    pointer-events: none;
}
.fs-bead-btn:hover .fs-bead-label {
    color: var(--text-main);
}
.is-dropped .fs-bead {
    border-color: var(--text-muted);
    background: var(--panel-surface);
}
.is-dropped .fs-bead--plant {
    background: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .fs-breath {
        animation: none;
    }
}
</style>
