<script setup lang="ts">
/** 底下的世界线轨（同名 .md）：有子线才出现，主线一行，子线从切口往下引；点名字换线。 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef} from "vue";

import {changeLine, MAIN_LINE} from "@notnotype/nb-canon/schema";
import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import {carryLabel, useCarryFields} from "../../timeline/carry";
import {LINE_ICONS} from "../../timeline/line-look";
import {railLayout} from "../../timeline/rail-layout";
import {sequenceOf} from "../../timeline/read";

const props = defineProps<{desk: TimelineDesk; narrow: boolean}>();
const {desk} = props;
const t = desk.text;
const ROW = 30;

const board = useTemplateRef<HTMLElement>("board");
const width = ref(600);
let observer: ResizeObserver | null = null;
onMounted(() => {
    observer = new ResizeObserver((entries) => {
        const next = entries[0]?.contentRect.width;
        if (next !== undefined && next > 0) width.value = next;
    });
    if (board.value !== null) observer.observe(board.value);
});
onBeforeUnmount(() => observer?.disconnect());

const own = computed(() => {
    const written = desk.snapshot.value?.writtenBeatIds ?? new Set<string>();
    return new Map([MAIN_LINE, ...desk.lines.value.map((line) => line.id)].map((id) => [id, sequenceOf(desk.store, id).filter((change) => changeLine(change) === id).map((change) => ({id: change.id, written: written.has(change.id) || change.booked === true}))] as const));
});
const layout = computed(() => railLayout({lines: desk.lines.value, own: (line) => own.value.get(line) ?? [], width: Math.max(80, width.value - 12), selected: desk.selected.value}));
const mid = (row: number): number => row * ROW + ROW / 2;
const iconOf = (id: string): string => LINE_ICONS[desk.summaryOf(id)?.type ?? "main"];
const paths = computed(() => layout.value.lines.map((line) => {
    const y = mid(line.row);
    return {
        id: line.id,
        run: `M${line.from} ${y}H${Math.max(line.from, line.to)}`,
        branch: line.branch === null ? null : `M${line.branch.x} ${mid(line.branch.parentRow)}V${y - 8}Q${line.branch.x} ${y} ${line.branch.x + 8} ${y}H${line.from}`,
        loop: line.loop === null ? null : `M${line.loop.from} ${mid(line.loop.row) - 4}C${line.loop.from} ${mid(line.loop.row) - 15} ${line.loop.to} ${mid(line.loop.row) - 15} ${line.loop.to} ${mid(line.loop.row) - 4}`,
    };
}));

const current = computed(() => desk.summaryOf(desk.line.value));
const fields = useCarryFields(desk.reads, () => current.value?.who ?? null);
const chapters = computed(() => desk.chaptersOfLine(desk.line.value));
/** 看着的这条线说清几件事（输出 32、33）。 */
const facts = computed(() => {
    const line = current.value;
    const words = desk.frame.value?.words;
    if (line === null || words === undefined) return [];
    const carry = (line.carry ?? []).map((address) => carryLabel(fields.value, address.path));
    return [
        t(`time.fork.type.${line.type}`),
        t("time.rail.cut", {beat: words.beatName(line.cut, 12)}),
        ...(line.trigger === undefined ? [] : [t("time.rail.trigger", {beat: words.beatName(line.trigger, 12)})]),
        ...(line.back === undefined ? [] : [t("time.rail.back", {gap: words.gap(line.back)})]),
        ...(line.who === undefined || carry.length === 0 ? [] : [t("time.rail.carry", {name: words.personName(line.who), fields: carry.join(t("time.comma"))})]),
        ...(line.end === undefined || line.end === "continue" ? [] : [t(`time.rail.${line.end}`, {beat: line.endAt === undefined ? "" : words.beatName(line.endAt, 12)})]),
    ];
});
const chapterText = computed(() => (chapters.value.length === 0 ? t("time.rail.noChapter") : chapters.value.length === 1 ? t("time.rail.chapter", {index: chapters.value[0]!.index}) : t("time.rail.chapters", {count: chapters.value.length, first: chapters.value[0]!.index, last: chapters.value.at(-1)!.index})));
</script>

<template>
    <section class="tlr" :aria-label="t('time.rail.label')" data-tl-rail>
        <header>
            <button type="button" class="tlr-toggle nb-ui-focus-ring-offset" :aria-expanded="desk.state.railOpen" data-tl-rail-toggle @click="desk.state.railOpen = !desk.state.railOpen">
                <span class="i-lucide-chevron-down" :class="{'is-shut': !desk.state.railOpen}" aria-hidden="true" />
                {{ t("time.rail.label") }}
            </button>
            <p>
                <strong>{{ desk.lineName(desk.line.value) }}</strong>
                <span v-for="fact in narrow ? facts.slice(0, 1) : facts" :key="fact">{{ fact }}</span>
                <span data-tl-rail-chapters>{{ chapterText }}</span>
            </p>
            <Button v-if="chapters.length === 0" size="xs" variant="secondary" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-rail-chapter @click="desk.createChapter(desk.line.value)">{{ t("time.rail.newChapter") }}</Button>
            <IconButton v-if="current !== null" size="xs" icon-class="i-lucide-pencil" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? t('time.fork.edit')" :aria-label="t('time.fork.edit')" data-tl-rail-edit @click="desk.fork.value = {kind: 'edit', line: current.id}" />
        </header>
        <Transition name="nb-ui-expand">
            <div v-if="desk.state.railOpen" class="nb-ui-expand">
                <div class="tlr-board">
                    <ul>
                        <li v-for="line in layout.lines" :key="line.id">
                            <button type="button" class="tlr-line nb-ui-focus-ring-offset" :aria-pressed="line.id === desk.line.value" :disabled="line.id !== MAIN_LINE && desk.summaryOf(line.id)?.exists !== true" :title="line.id !== MAIN_LINE && desk.summaryOf(line.id)?.exists !== true ? t('time.line.unbuildable') : desk.lineName(line.id)" :data-tl-rail-line="line.id" @click="desk.setLine(line.id)">
                                <span :class="iconOf(line.id)" aria-hidden="true" />
                                <span>{{ desk.lineName(line.id) }}</span>
                            </button>
                        </li>
                    </ul>
                    <div ref="board" class="tlr-map" :style="{height: `${layout.rows * ROW}px`}">
                        <svg aria-hidden="true" :width="width" :height="layout.rows * ROW">
                            <g v-for="path in paths" :key="path.id" :class="{'is-current': path.id === desk.line.value}">
                                <path v-if="path.branch !== null" :d="path.branch" class="tlr-branch" />
                                <path v-if="path.loop !== null" :d="path.loop" class="tlr-loop" />
                                <path :d="path.run" />
                            </g>
                        </svg>
                        <template v-for="line in layout.lines" :key="line.id">
                            <button
                                v-for="dot in line.dots"
                                :key="dot.beat"
                                type="button"
                                tabindex="-1"
                                class="tlr-dot"
                                :class="{'is-written': dot.written, 'is-key': dot.key, 'is-chosen': dot.beat === desk.selected.value}"
                                :style="{insetInlineStart: `${dot.x}px`, insetBlockStart: `${mid(line.row)}px`}"
                                :title="desk.frame.value?.words.beatName(dot.beat, 40)"
                                :aria-label="desk.frame.value?.words.beatName(dot.beat, 40)"
                                @click="desk.select(dot.beat, {reveal: true})"
                            />
                            <span v-if="line.ended" class="tlr-end" :style="{insetInlineStart: `${line.to + 8}px`, insetBlockStart: `${mid(line.row)}px`}" aria-hidden="true" />
                        </template>
                    </div>
                </div>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
.tlr {
    flex: none;
    /* 场景里收着的写作搭子占着窗口右下角：线与改分叉的按钮都让开它 */
    padding-inline-end: var(--workbench-corner-reserve, 0px);
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-subtle);
}

.tlr header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 4px 12px 4px 8px;
}

.tlr-toggle {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    margin: 0;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-secondary);
    font: 500 var(--text-xs) / 18px var(--font-ui);
    cursor: pointer;
}

.tlr-toggle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.tlr-toggle > span {
    width: 14px;
    height: 14px;
    transition: rotate var(--motion-fast);
}

.tlr-toggle > .is-shut {
    rotate: -90deg;
}

.tlr p {
    display: flex;
    flex: 1 1 0;
    gap: 14px;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.tlr p > * {
    overflow: hidden;
    text-overflow: ellipsis;
}

.tlr p strong {
    flex: none;
    max-width: 12em;
    color: var(--text-main);
    font-weight: 500;
}

.tlr-board {
    display: grid;
    grid-template-columns: minmax(96px, 168px) minmax(0, 1fr);
    max-height: 190px;
    padding: 0 12px 8px 8px;
    overflow: hidden auto;
}

.tlr ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.tlr li {
    display: flex;
    align-items: center;
    height: 30px;
}

.tlr-line {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 26px;
    margin: 0;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-secondary);
    font: 400 var(--text-sm) / 20px var(--font-ui);
    cursor: pointer;
}

.tlr-line > span:first-child {
    flex: none;
    width: 14px;
    height: 14px;
}

.tlr-line > span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlr-line:hover:not(:disabled) {
    background: var(--bg-hover);
}

.tlr-line[aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent-main) 14%, var(--bg-subtle));
    color: var(--text-main);
    font-weight: 500;
}

.tlr-line:disabled {
    color: var(--text-muted);
    text-decoration: line-through;
    cursor: not-allowed;
}

.tlr-map {
    position: relative;
    overflow: hidden;
}

.tlr-map svg {
    position: absolute;
    inset: 0;
}

.tlr-map path {
    fill: none;
    stroke: var(--border-strong);
    stroke-width: 1.5;
}

.tlr-map .is-current path {
    stroke: var(--tl-ink);
    stroke-width: 2;
}

.tlr-map .tlr-loop,
.tlr-map .is-current .tlr-loop {
    stroke: var(--tl-back);
    stroke-dasharray: 4 3;
    stroke-width: 1.5;
}

.tlr-dot {
    position: absolute;
    width: 18px;
    height: 24px;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    transform: translate(-50%, -50%);
}

.tlr-dot::before {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 5px;
    height: 5px;
    border: 1.5px solid var(--text-secondary);
    border-radius: 50%;
    background: var(--bg-subtle);
    content: "";
    transform: translate(-50%, -50%);
}

.tlr-dot.is-written::before {
    background: var(--text-secondary);
}

.tlr-dot.is-key::before {
    width: 8px;
    height: 8px;
}

.tlr-dot.is-chosen::before {
    border-color: var(--tl-ink);
    background: var(--tl-ink);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 24%, transparent);
}

.tlr-end {
    position: absolute;
    width: 2px;
    height: 14px;
    background: var(--text-secondary);
    transform: translateY(-50%);
}
</style>
