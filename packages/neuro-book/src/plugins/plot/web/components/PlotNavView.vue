<script setup lang="ts">
/** 侧栏“剧情”分节的内容：两张画布、一条待定、四张核查表的入口（docs/specs/plot/author-ui.md 输出 1；同名 .md）。 */
import {computed, useId} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import "nbook/ui/sidebar/sidebar-paper.css";

import {AUDIT_ITEMS, auditLine, CANVAS_ITEMS, canvasNote, sketchCells} from "../nav-items";
import type {ArrangeSketch, AuditStats} from "../nav-items";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    /** 五张表的数；某一张是 null 时那一处写说明句。 */
    stats: AuditStats;
    /** 章节编排那张卡上的小图；还没读到时为 null。 */
    arrange?: ArrangeSketch | null;
    /** 窗口绑着作品。 */
    bound: boolean;
    /** 编辑器活动组当前页面的类型 id；普通文件或没有时为空串。 */
    activePage: string;
    /** 分节收成了标题行：头上换成几个直达入口。 */
    collapsed?: boolean;
    /** 面板头给的位置；没有时（Lab、并成标签条）不画头。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
}>(), {arrange: null, collapsed: false, headSlots: null});

const emit = defineEmits<{
    (event: "open", command: string): void;
    (event: "open-aside", page: string): void;
}>();

const text = usePlotText();
const uid = useId();

const canvases = computed(() => CANVAS_ITEMS.map((item) => {
    const count = item.id === "causal-net" ? props.stats.timeline?.beats ?? 0 : props.arrange?.chapters ?? 0;
    return {
        ...item,
        name: text(`nav.${item.id}.title`),
        note: canvasNote(item.id, props.stats, text),
        count: count === 0 ? "" : item.id === "causal-net" ? text("nav.beatCount", {count}) : text("nav.chapterCount", {count}),
    };
}));
const checks = computed(() => AUDIT_ITEMS.map((item) => ({...item, name: text(`nav.${item.id}.title`), short: text(`nav.${item.id}.short`), line: auditLine(item.id, props.stats, text)})));
/** 待定单独一条，写得出超期几条；其余四张排成两列。 */
const pending = computed(() => checks.value.find((item) => item.id === "decisions")!);
const tables = computed(() => checks.value.filter((item) => item.id !== "decisions"));
const overdue = computed(() => props.stats.decisions?.overdue ?? 0);
const pendingNote = computed(() => (overdue.value > 0 ? text("nav.decisions.overdue", {count: overdue.value}) : pending.value.line.count === null ? pending.value.line.note : ""));

/** 小图的几何：五列，每列从上往下排格。 */
const CELL = {width: 16, height: 4, left: 13, top: 2, column: 21, row: 6.2};
const cells = computed(() => (props.arrange?.columns ?? []).flatMap((column, at) => sketchCells(column).map((solid, row) => ({x: CELL.left + at * CELL.column, y: CELL.top + row * CELL.row, solid}))));

const currentOf = (page: string): "page" | undefined => (props.activePage === page ? "page" : undefined);
/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="plot-nav" data-plot-nav>
        <template v-if="headAt !== null">
            <Teleport :to="headAt.title"><span class="plot-nav__title">{{ text("views.nav.title") }}</span></Teleport>
            <Teleport :to="headAt.end">
                <!-- 收起后剩一条纸边：两张画布与待定仍能直接点，点了只开主画布，这一节照旧收着。 -->
                <Transition name="plot-nav-quick">
                    <span v-if="props.collapsed && props.bound" class="plot-nav__quick" data-head-strip data-plot-nav-quick>
                        <button v-for="item in canvases" :key="item.id" type="button" class="plot-nav__quick-item nb-ui-focus-ring-inset" :aria-current="currentOf(item.page)" :data-plot-nav-quick-item="item.id" @click="emit('open', item.command)">{{ text(`nav.${item.id}.short`) }}</button>
                        <button type="button" class="plot-nav__quick-item nb-ui-focus-ring-inset" :aria-current="currentOf(pending.page)" :data-warning="overdue > 0 ? '' : undefined" data-plot-nav-quick-item="decisions" @click="emit('open', pending.command)">{{ pending.line.count === null ? pending.short : text("nav.decisions.shortCount", {count: pending.line.count}) }}</button>
                    </span>
                </Transition>
            </Teleport>
        </template>
        <p v-if="!props.bound" class="plot-nav__unbound">{{ text("page.unbound") }}</p>
        <template v-else>
            <nav class="plot-nav__pair" :aria-label="text('nav.canvases')" data-plot-nav-group="canvases">
                <div v-for="item in canvases" :key="item.id" class="plot-nav__tile plot-nav__canvas" :data-current="currentOf(item.page) === undefined ? undefined : ''">
                    <button type="button" class="plot-nav__open nb-ui-focus-ring" :title="item.note" :aria-label="item.name" :aria-describedby="`${uid}-${item.id}`" :aria-current="currentOf(item.page)" :data-plot-nav-item="item.id" @click="emit('open', item.command)">
                        <svg v-if="item.id === 'causal-net'" class="plot-nav__sketch" viewBox="0 0 124 46" fill="none" stroke="currentColor" aria-hidden="true">
                            <path d="M16 24C30 8 34 9 46 12S66 34 78 33s20-14 32-15M16 24c14 12 20 14 34 13s18-4 28-4M46 12c14-4 22-3 34 0" opacity="0.45" />
                            <g class="plot-nav__node" stroke-width="1.5"><circle cx="16" cy="24" r="4" /><circle cx="46" cy="12" r="3.5" /><circle cx="50" cy="37" r="3.5" /><circle cx="80" cy="12" r="3" /><circle cx="110" cy="18" r="3.5" /></g>
                            <circle class="plot-nav__node--main" cx="78" cy="33" r="5" stroke="none" />
                        </svg>
                        <svg v-else class="plot-nav__sketch" viewBox="0 0 124 46" fill="currentColor" aria-hidden="true">
                            <rect v-for="(cell, at) in cells" :key="at" :class="cell.solid ? 'plot-nav__cell--written' : 'plot-nav__cell'" :x="cell.x" :y="cell.y" :width="CELL.width" :height="CELL.height" rx="1.5" />
                        </svg>
                        <span class="plot-nav__caption">
                            <span class="plot-nav__name">{{ item.name }}</span>
                            <span class="plot-nav__count" aria-hidden="true" data-plot-nav-canvas-count>{{ item.count }}</span>
                        </span>
                        <span :id="`${uid}-${item.id}`" class="sr-only" data-plot-nav-note>{{ item.note }}</span>
                    </button>
                    <IconButton class="plot-nav__aside" size="xs" icon-class="i-lucide-columns-2" :title="text('nav.openAside', {name: item.name})" :data-plot-nav-aside="item.id" @click="emit('open-aside', item.page)" />
                </div>
            </nav>
            <nav class="plot-nav__checks" :aria-label="text('nav.checks')" data-plot-nav-group="checks">
                <div class="plot-nav__tile plot-nav__row plot-nav__row--wide" :data-current="currentOf(pending.page) === undefined ? undefined : ''" :data-warning="overdue > 0 ? '' : undefined">
                    <button type="button" class="plot-nav__open nb-ui-focus-ring" :title="pending.line.note" :aria-label="pending.name" :aria-describedby="`${uid}-${pending.id}`" :aria-current="currentOf(pending.page)" :data-plot-nav-item="pending.id" @click="emit('open', pending.command)">
                        <span :class="[pending.icon, 'plot-nav__icon']" aria-hidden="true"></span>
                        <span class="plot-nav__name">{{ pending.name }}</span>
                        <span class="plot-nav__sub" aria-hidden="true">{{ pendingNote }}</span>
                        <span v-if="pending.line.count !== null" class="plot-nav__count" :data-warning="pending.line.countWarning ? '' : undefined" aria-hidden="true" data-plot-nav-count>{{ pending.line.count }}</span>
                        <span :id="`${uid}-${pending.id}`" class="sr-only" data-plot-nav-note>{{ pending.line.note }}</span>
                    </button>
                    <IconButton class="plot-nav__aside" size="xs" icon-class="i-lucide-columns-2" :title="text('nav.openAside', {name: pending.name})" :data-plot-nav-aside="pending.id" @click="emit('open-aside', pending.page)" />
                </div>
                <div v-for="item in tables" :key="item.id" class="plot-nav__tile plot-nav__row" :data-current="currentOf(item.page) === undefined ? undefined : ''" :data-warning="item.line.warning ? '' : undefined">
                    <button type="button" class="plot-nav__open nb-ui-focus-ring" :title="text('nav.tileHint', {name: item.name, note: item.line.note})" :aria-label="item.name" :aria-describedby="`${uid}-${item.id}`" :aria-current="currentOf(item.page)" :data-plot-nav-item="item.id" @click="emit('open', item.command)">
                        <span :class="[item.icon, 'plot-nav__icon']" aria-hidden="true"></span>
                        <span class="plot-nav__name">{{ item.short }}</span>
                        <!-- 这个数那一句里已经写了，读屏不用再念一遍 -->
                        <span v-if="item.line.count !== null" class="plot-nav__count" :data-warning="item.line.countWarning ? '' : undefined" aria-hidden="true" data-plot-nav-count>{{ item.line.count }}</span>
                        <span :id="`${uid}-${item.id}`" class="sr-only" data-plot-nav-note>{{ item.line.note }}</span>
                    </button>
                    <IconButton class="plot-nav__aside" size="xs" icon-class="i-lucide-columns-2" :title="text('nav.openAside', {name: item.name})" :data-plot-nav-aside="item.id" @click="emit('open-aside', item.page)" />
                </div>
            </nav>
        </template>
    </div>
</template>

<style scoped>
.plot-nav {
    display: grid;
    container-type: inline-size;
    min-width: 0;
    gap: 6px;
    padding-inline: 4px;
    color: var(--text-main);
}

.plot-nav__title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.plot-nav__unbound {
    margin: 0;
    padding: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

/* 收起后的直达入口：热区 26px 高。 */
.plot-nav__quick {
    display: flex;
    margin-inline-end: 6px;
}

.plot-nav__quick-item {
    height: 26px;
    padding-inline: 7px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.plot-nav__quick-item:hover {
    background: var(--side-press);
}

.plot-nav__quick-item[aria-current="page"] {
    color: var(--accent-text);
}

.plot-nav__quick-item[data-warning] {
    color: var(--status-warning);
    font-weight: var(--weight-strong);
}

.plot-nav-quick-enter-active,
.plot-nav-quick-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.plot-nav-quick-enter-from,
.plot-nav-quick-leave-to {
    opacity: 0;
}

.plot-nav__pair,
.plot-nav__checks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
}

/* 入口是一枚浅纸：指过来提亮，正开着的浮起。底画在整枚上，指针移到分屏按钮时不断。 */
.plot-nav__tile {
    position: relative;
    min-width: 0;
    border-radius: 10px;
    background: var(--side-tile);
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
}

.plot-nav__tile:hover {
    background: var(--bg-panel);
}

.plot-nav__tile[data-current] {
    background: var(--bg-panel);
    box-shadow: var(--side-lift);
}

.plot-nav__open {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    text-align: left;
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.plot-nav__name {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

[aria-current="page"] .plot-nav__name {
    color: var(--accent-text);
}

.plot-nav__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: right;
}

/* 窄栏里名字比数要紧：放不下两样时只留名字，数在悬停提示与读屏里。“待定与约束”占整行，照旧写着。 */
@container (max-width: 250px) {
    .plot-nav__tile:not(.plot-nav__row--wide) .plot-nav__count {
        display: none;
    }
}

/* 两张画布：上面是小图，名字与数压在下沿。 */
.plot-nav__canvas {
    height: 86px;
}

.plot-nav__sketch {
    position: absolute;
    top: 7px;
    right: 0;
    left: 0;
    width: 100%;
    height: 40px;
    color: var(--text-muted);
}

.plot-nav__node {
    fill: var(--bg-panel);
}

.plot-nav__node--main {
    fill: var(--accent-main);
}

.plot-nav__cell {
    opacity: 0.32;
}

.plot-nav__cell--written {
    fill: var(--accent-main);
    opacity: 0.75;
}

.plot-nav__caption {
    position: absolute;
    right: 10px;
    bottom: 7px;
    left: 12px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
}

.plot-nav__canvas .plot-nav__name {
    font-weight: var(--weight-medium);
}

/* 待定一整行，四张表两列。 */
.plot-nav__row {
    height: 32px;
}

.plot-nav__row--wide {
    grid-column: 1 / -1;
}

.plot-nav__row > .plot-nav__open {
    display: flex;
    align-items: center;
    gap: 7px;
    padding-inline: 10px;
}

.plot-nav__row:not(.plot-nav__row--wide) .plot-nav__name {
    flex: 1;
}

.plot-nav__sub {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 至少和右边的按钮一样宽的位置：悬停时两者原地互换，名字不跳。 */
.plot-nav__row .plot-nav__count {
    min-width: 18px;
}

.plot-nav__icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
}

.plot-nav__tile[data-warning] :is(.plot-nav__icon, .plot-nav__sub),
.plot-nav__count[data-warning] {
    color: var(--status-warning);
}

.plot-nav__count[data-warning] {
    font-weight: var(--weight-strong);
}

.plot-nav__aside {
    position: absolute;
    top: 4px;
    right: 4px;
    background: var(--bg-panel);
}

/* 键盘焦点才算：点过一处之后焦点还留在里面，不该一直盖着数。 */
@media (hover: hover) {
    .plot-nav__aside {
        opacity: 0;
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .plot-nav__row .plot-nav__count {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .plot-nav__tile:hover .plot-nav__aside,
    .plot-nav__tile:has(:focus-visible) .plot-nav__aside {
        opacity: 1;
    }

    .plot-nav__row:hover .plot-nav__count,
    .plot-nav__row:has(:focus-visible) .plot-nav__count {
        opacity: 0;
    }
}

/* 触屏没有悬停：按钮一直在，数让到它左边。 */
@media (hover: none) {
    .plot-nav__row > .plot-nav__open {
        padding-right: 32px;
    }
}
</style>
