<script setup lang="ts">
/**
 * 第 24 轮因果网图里的一场戏（w00039 t54 第四段，第六段改了小字那一行）：它那一列里的一个竖排块，上面一条标题（场名、地点），
 * 下面按先后一拍一行，总是展开。外壳与拍卡 `StoryBeatNetCard` 同一套（圆角、边、面板底、浅投影）；一行是一张拍卡的缩写：一句话（右端
 * 是开端、层数、问题这几个小记号），下面一行小字写时间、在场的人物与例外（未写、设想、未讲、讲 N 次；已写、讲过一次是缺省，不写），
 * 一句话左边的 6 像素圆点是这一拍第一个标签的颜色。未写、设想的圆点淡一档，底色是浅灰（淡强调底留给查找命中）。
 *
 * 场里相邻两拍之间的前因不画线（竖排的先后已经说明）：有前因时两行分界的左端有一枚朝下的小箭头，没有前因就不画。
 *
 * 尺寸由宿主按 `story-beat-graph.ts` 的 `SCENE_BLOCK` 给，行高与标题条高也从那里读（线接在每行第一行字的高度上，`sceneRowPortY`），
 * 不量内容。只画：点一行、在一行上按空格发 `select`（带事件，宿主看 Shift），悬停一行发 `hover`，一行拿到焦点发 `focus`，
 * 点问题记号发 `problem`；选中、点亮、淡化、查找命中、层数、问题、哪一行是 Tab 停靠点都由宿主算好给进来。回车（第八段起是建一拍
 * 与它同一个前因）、`Tab` 不在这里处理，冒泡给宿主的画布。
 */
import {computed} from "vue";

import {SCENE_BLOCK} from "../../beats/story-beat-graph";
import type {BeatActorNote} from "../../beats/actor-lens";
import {layerMarkParts, type BeatLook} from "../../beats/story-beat-model";
import KnowingMark from "../KnowingMark.vue";
import {bt} from "../../beats/beat-text";

export interface SceneBlockRow {
    readonly beatId: string;
    readonly text: string;
    readonly description?: string;
    readonly look: BeatLook;
    /** 第一个标签的颜色（圆点用）与全部标签的名字（悬停提示里写）。 */
    readonly tagHue?: string;
    readonly tagNames?: string;
    /** 时间；和上一行同一时间时宿主给 null，不重复写。 */
    readonly timeLabel: string | null;
    readonly timeIsQuote?: boolean;
    /** “未讲”“讲 N 次”，讲过一次为空串。 */
    readonly tellNote: string;
    /** 在场的人物（宿主截好：前两个，多的写“等 N 人”）；没有为空串。 */
    readonly people?: string;
    readonly opening?: boolean;
    readonly standalone?: boolean;
    readonly selected?: boolean;
    readonly lit?: boolean;
    readonly dimmed?: boolean;
    /** 和下一行之间有前因（分界上画小箭头）。 */
    readonly linkedNext?: boolean;
    /** 查找命中（标出、淡化其余）：强调色的一圈加淡底。 */
    readonly hit?: boolean;
    /** 命中里只是“可能”在时间条件那一段里的：淡底浅一半、点线圈。 */
    readonly maybe?: boolean;
    /** 淡化其余时连接两件命中的事、路过的拍：虚的一圈。 */
    readonly passing?: boolean;
    /** 检查里走到的时间打架：两拍都描警示色。 */
    readonly warn?: boolean;
    /** 上下游里第几层（“↑1”“↓2”）；直接前因后果与不在层里的为空。 */
    readonly layerMark?: string;
    /** 悬停的那条线的一头：和线一起加深。 */
    readonly touched?: boolean;
    /** 算进检查的问题（悬停写是什么）；没有为空串。 */
    readonly problems?: string;
    /** 时间打架：时间后面一个警示色的记号。 */
    readonly timeConflict?: boolean;
    /** 画布在 Tab 顺序里只有一站：只有当前拍那一行 `tabindex=0`。 */
    readonly tabStop?: boolean;
    /** 键盘焦点在这一行上（焦点环与选中是同一圈，外面多一圈淡光）。 */
    readonly kbd?: boolean;
    /** 刚建、刚挪、刚改过（第八段）：亮一下再退。 */
    readonly recent?: boolean;
    /** 演员视角：这一拍与秘密有关时那个人知道多少，占人物那一格；没有就照常写人物。 */
    readonly actor?: BeatActorNote | null;
}

const props = withDefaults(
    defineProps<{
        title: string;
        place?: string;
        rows: readonly SceneBlockRow[];
    }>(),
    {place: ""},
);

const emit = defineEmits<{
    (event: "select", beatId: string, ev: MouseEvent | KeyboardEvent): void;
    (event: "hover", beatId: string | null): void;
    (event: "focus", beatId: string): void;
    (event: "problem", beatId: string): void;
}>();

const LOOK_TEXT: Readonly<Record<BeatLook, string>> = {get written() { return bt("written"); }, get unwritten() { return bt("unwritten"); }, get idea() { return bt("idea"); }};

/** 每一行都淡了（上下游或筛选淡化其余）时整块一起淡，标题条也跟着；只淡几行时标题条照常。 */
const allDimmed = computed(() => props.rows.length > 0 && props.rows.every((r) => r.dimmed));
const sizeVars = computed(() => ({"--bns-head": `${SCENE_BLOCK.head}px`, "--bns-row": `${SCENE_BLOCK.row}px`, "--bns-foot": `${SCENE_BLOCK.foot}px`}));

function rowLabel(row: SceneBlockRow): string {
    return [row.text, row.opening ? bt("opening") : "", LOOK_TEXT[row.look], row.tellNote, row.timeLabel ?? "", row.timeConflict ? bt("timeConflict") : "", row.people ?? "", row.actor?.title ?? "", row.problems ?? ""].filter(Boolean).join(bt("text10"));
}

function rowTitle(row: SceneBlockRow): string {
    return [row.text, row.description ?? "", row.tagNames ?? ""].filter(Boolean).join("\n");
}

function onRowKeydown(ev: KeyboardEvent, beatId: string) {
    if (ev.key !== " ") return;
    ev.preventDefault();
    emit("select", beatId, ev);
}
</script>

<template>
    <div class="bns" :class="{'is-dimmed': allDimmed}" :style="sizeVars" role="group" :aria-label="bt('sceneBeats', {title: props.title, n: props.rows.length})">
        <header class="bns-head">
            <span class="bns-title" :title="props.place ? `${props.title} · ${props.place}` : props.title">{{ props.title }}</span>
            <span v-if="props.place" class="bns-place">{{ props.place }}</span>
        </header>
        <ol class="bns-rows">
            <li
                v-for="(row, i) in props.rows"
                :key="row.beatId"
                class="bns-row"
                :class="[
                    `is-${row.look}`,
                    {
                        'is-selected': row.selected,
                        'is-lit': row.lit,
                        'is-dimmed': row.dimmed && !allDimmed,
                        'is-standalone': row.standalone,
                        'is-hit': row.hit,
                        'is-maybe': row.maybe,
                        'is-passing': row.passing,
                        'is-warn': row.warn,
                        'is-kbd': row.kbd,
                        'is-touched': row.touched,
                        'is-recent': row.recent,
                    },
                ]"
                :style="row.tagHue ? {'--bns-bar-hue': row.tagHue} : undefined"
                role="button"
                :tabindex="row.tabStop ? 0 : -1"
                :aria-label="rowLabel(row)"
                :aria-pressed="row.selected ? 'true' : 'false'"
                :title="rowTitle(row)"
                :data-scene-row="row.beatId"
                :data-row-index="i"
                :data-row-look="row.look"
                :data-row-linked="row.linkedNext ? 'true' : undefined"
                :data-row-opening="row.opening ? 'true' : undefined"
                :data-row-lit="row.lit ? 'true' : undefined"
                :data-row-dim="row.dimmed ? 'true' : undefined"
                :data-row-hit="row.hit ? (row.maybe ? 'maybe' : 'true') : undefined"
                :data-row-passing="row.passing ? 'true' : undefined"
                :data-row-layer="row.layerMark || undefined"
                :data-row-problem="row.problems ? 'true' : undefined"
                :data-row-warn="row.warn ? 'true' : undefined"
                :data-row-recent="row.recent ? 'true' : undefined"
                @click.stop="emit('select', row.beatId, $event)"
                @focus="emit('focus', row.beatId)"
                @keydown="onRowKeydown($event, row.beatId)"
                @mouseenter="emit('hover', row.beatId)"
                @mouseleave="emit('hover', null)"
            >
                <span v-if="i < props.rows.length - 1 && row.linkedNext" class="bns-link" :title="bt('thisBeatIsTheCauseOf')" data-row-link-mark />
                <span class="bns-line">
                    <span v-if="row.tagHue" class="bns-tag-dot" aria-hidden="true" />
                    <span class="bns-text">{{ row.text }}</span>
                    <span v-if="row.opening" class="bns-opening" :title="bt('openingTheStoryStartsHereSo')" data-row-opening-mark><span class="i-lucide-flag bns-opening-ico" role="img" :aria-label="bt('opening')" /></span>
                    <span v-if="row.layerMark" class="bns-layer" :title="bt('level', {label: layerMarkParts(row.layerMark).label, depth: layerMarkParts(row.layerMark).depth})" data-row-layer-mark><span class="bns-layer-ico" :class="layerMarkParts(row.layerMark).icon" role="img" :aria-label="layerMarkParts(row.layerMark).label" />{{ layerMarkParts(row.layerMark).depth }}</span>
                    <span v-if="row.problems" class="bns-problem" :title="row.problems" data-row-problem-mark @click.stop="emit('problem', row.beatId)"><span class="i-lucide-triangle-alert bns-problem-ico" aria-hidden="true" /></span>
                </span>
                <span class="bns-meta">
                    <span v-if="row.actor" class="bns-actor" :title="row.actor.title" data-row-actor><KnowingMark quiet :degree="row.actor.degree" :label="row.actor.label" /></span>
                    <span v-if="row.timeLabel" class="bns-time" :class="{'is-quote': row.timeIsQuote, 'is-conflict': row.timeConflict}" data-row-time>
                        <span class="bns-time-text">{{ row.timeLabel }}</span>
                        <span v-if="row.timeConflict" class="i-lucide-triangle-alert bns-time-warn" :title="bt('timeConflict')" data-row-time-conflict />
                    </span>
                    <span v-if="row.people && !row.actor" class="bns-people" data-row-people>{{ row.people }}</span>
                    <span v-if="row.look !== 'written'" class="bns-look" :class="`is-${row.look}`" data-row-look-word>{{ LOOK_TEXT[row.look] }}</span>
                    <span v-if="row.tellNote" class="bns-told" :class="{'is-untold': row.tellNote === '未讲'}">{{ row.tellNote }}</span>
                </span>
            </li>
        </ol>
    </div>
</template>

<style scoped>
/* 外壳同拍卡；高度由宿主给（SCENE_BLOCK），行按固定行高排，不随内容撑 */
.bns {
    position: relative;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding-bottom: var(--bns-foot);
    border-radius: var(--radius-panel);
    border: var(--border-w) solid var(--border-color);
    background: color-mix(in srgb, var(--bg-input) 88%, var(--panel-surface));
    color: var(--text-main);
    box-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 4px 12px -4px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    overflow: hidden;
    user-select: none;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .bns {
    border-color: color-mix(in srgb, var(--text-main) 12%, var(--border-color));
    background: color-mix(in srgb, var(--text-main) 5%, var(--panel-surface));
    box-shadow:
        0 1px 3px color-mix(in srgb, var(--shadow-color) 36%, transparent),
        0 6px 16px -6px color-mix(in srgb, var(--shadow-color) 46%, transparent);
}

.bns:hover {
    border-color: var(--border-strong);
    box-shadow: 0 3px 10px -2px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.bns.is-dimmed {
    opacity: 0.22;
}

/* 标题条：场名与地点，和行分开靠字重与下面一道细线，不另上底色（底色留给行的三种样子） */
.bns-head {
    flex: none;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 6px;
    height: var(--bns-head);
    min-width: 0;
    padding: 1px 12px 0 15px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bns-title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.bns-place {
    flex: 0 10 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bns-place::before {
    content: "·";
    margin-right: 6px;
}

.bns-rows {
    flex: none;
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 一行：一句话一行，下面一行小字；底色照拍卡的三种样子 */
.bns-row {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 1px;
    height: var(--bns-row);
    padding: 5px 12px 0 15px;
    cursor: pointer;
    outline: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

/* 未写、设想：浅灰底（比第五段深一档，亮色下和面板底分得开），圆点淡一档；设想的字也淡一档。不用淡强调底：那是查找命中 */
.bns-row.is-unwritten,
.bns-row.is-idea {
    background-color: color-mix(in srgb, var(--bg-subtle) 92%, var(--bg-panel));
}

.bns-row.is-unwritten .bns-tag-dot,
.bns-row.is-idea .bns-tag-dot {
    opacity: 0.46;
}

.bns-row.is-idea .bns-text {
    color: var(--text-secondary);
}

/* 行与行之间：一道很淡的细线，从字的左边起、离右边留一点，不像表格的整行格线 */
.bns-row + .bns-row::before {
    content: "";
    position: absolute;
    left: 15px;
    right: 10px;
    top: 0;
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
    pointer-events: none;
}

.bns-row:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 70%, var(--bg-panel));
}

.bns-row.is-unwritten:hover,
.bns-row.is-idea:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 60%, color-mix(in srgb, var(--bg-subtle) 92%, var(--bg-panel)));
}

/* 悬停的那条线的一头：和行的悬停同一个底色，外加一圈中性的细线（不用强调色：那是选中与点亮） */
.bns-row.is-touched {
    background-color: color-mix(in srgb, var(--bg-hover) 80%, var(--bg-panel));
}

.bns-row.is-touched::after {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-secondary) 55%, transparent);
}

/*
 * 选中、点亮、键盘焦点：行里面一圈圆角描边；整块不跟着亮。圆角与外壳同心：外壳圆角减边框再减缩进。外壳裁切，焦点外面那圈淡光
 * 宽 3px，缩进不能比它小。最后一行往块底的留白（`--bns-foot`）里伸，底边离外壳也是同一个缩进，四边一样宽。
 */
.bns-row::after {
    --bns-ring-gap: 4px;

    content: "";
    position: absolute;
    /* 上沿比行再高一点：行里第一行字离行顶只有几像素，描边不能贴着字 */
    inset: -1px var(--bns-ring-gap) 3px;
    border-radius: max(2px, calc(var(--radius-panel) - var(--border-w) - var(--bns-ring-gap)));
    border: 1px dashed transparent;
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.bns-row:last-child::after {
    /* 宿主给的高度没算上下两道边框，块底实际的留白比 `--bns-foot` 少这两道 */
    bottom: calc(var(--bns-ring-gap) - var(--bns-foot) + var(--border-w) * 2);
}

/* 键盘焦点：和选中是同一圈强调色（焦点就是选中），外面多一圈淡光，看得出键盘停在这里 */
.bns-row:focus-visible::after,
.bns-row.is-kbd::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

/* 点亮（上下游、直接前因后果、筛选）：一圈细的淡强调色 */
.bns-row.is-lit::after {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 42%, transparent);
}

/* 查找命中：一层淡强调底加一圈很淡的边（和选中的实线圈、点亮的细圈分得开；底色仍看得出三种样子） */
.bns-row.is-hit {
    background-image: linear-gradient(color-mix(in srgb, var(--accent-main) 11%, transparent), color-mix(in srgb, var(--accent-main) 11%, transparent));
}

.bns-row.is-hit::after {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 30%, transparent);
}

/* 时间条件里只是“可能”的命中：淡底浅一半、点线的一圈 */
.bns-row.is-hit.is-maybe {
    background-image: linear-gradient(color-mix(in srgb, var(--accent-main) 5%, transparent), color-mix(in srgb, var(--accent-main) 5%, transparent));
}

.bns-row.is-hit.is-maybe::after {
    box-shadow: none;
    border: 1px dotted color-mix(in srgb, var(--accent-main) 70%, transparent);
}

/* 路过的拍：虚的一圈，和命中分得开 */
.bns-row.is-passing::after {
    border: 1px dashed color-mix(in srgb, var(--accent-main) 55%, transparent);
}

.bns-row.is-warn::after {
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--status-warning) 85%, transparent);
}

.bns-row.is-selected::after {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}

.bns-row.is-selected.is-warn::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 2px color-mix(in srgb, var(--status-warning) 70%, transparent);
}

.bns-row.is-selected.is-kbd::after,
.bns-row.is-selected:focus-visible::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.bns-row.is-selected::before,
.bns-row.is-selected + .bns-row::before {
    border-top-color: transparent;
}

.bns-row.is-dimmed {
    opacity: 0.22;
}

/* 刚建、刚挪、刚改过：底色亮一下再退（一次，不常驻；常驻的淡强调底只给查找命中） */
.bns-row.is-recent {
    animation: bns-recent 1.4s var(--ease-layout) both;
}

/* 盖在底色上的一层内阴影（渐变不能插值）：底色还是三种样子之一，退完就看不出来了 */
@keyframes bns-recent {
    0% {
        box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--accent-main) 20%, transparent);
    }

    100% {
        box-shadow: inset 0 0 0 999px color-mix(in srgb, var(--accent-main) 0%, transparent);
    }
}

/* 标题行左侧轻标签色点：替代贯穿卡片左缘的 3px 粗竖条 */
.bns-tag-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--bns-bar-hue, var(--border-strong));
    pointer-events: none;
}

/* 和下一行之间有前因：在两行分界左内侧画一枚小而克制的朝下接续尖点 */
.bns-link {
    position: absolute;
    z-index: 1;
    left: 15px;
    bottom: -3px;
    width: 6px;
    height: 5px;
    background: var(--bns-bar-hue, var(--text-muted));
    opacity: 0.72;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    pointer-events: none;
}

.bns-row.is-unwritten .bns-link,
.bns-row.is-idea .bns-link {
    opacity: 0.6;
}

.bns-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}

.bns-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 17px;
    color: var(--text-main);
}

/* 层数（↑1、↓2）与问题记号：小、不压字，放在一句话那一行的右端 */
.bns-layer {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 1px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    line-height: 14px;
    font-weight: var(--weight-medium);
    color: var(--accent-text);
    font-variant-numeric: tabular-nums;
}

.bns-layer-ico {
    width: 9px;
    height: 9px;
}

.bns-problem {
    display: grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 16px;
    margin-right: -3px;
    border-radius: var(--radius-pill);
    color: var(--status-warning);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bns-problem:hover {
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
}

.bns-problem-ico {
    width: 11px;
    height: 11px;
}

.bns-row.is-standalone .bns-text {
    color: var(--text-secondary);
}

.bns-row.is-selected .bns-text {
    font-weight: var(--weight-strong);
}

.bns-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: 15px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bns-meta > * + *::before {
    content: "·";
    margin-right: 5px;
    color: var(--text-muted);
}

/* 开端：一句话那一行右端的小旗（第五段放在小字那一行最前面，把时间挤成“约 2022.9 到 202…”） */
.bns-opening {
    display: grid;
    flex: none;
    place-items: center;
    width: 14px;
    height: 16px;
    color: var(--text-secondary);
}

.bns-opening-ico {
    width: 11px;
    height: 11px;
}

.bns-actor {
    display: inline-flex;
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
}

.bns-people {
    flex: 0 3 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* 时间：时间打架时字照写（作者要看到两边各写了什么），后面一个警示色的小记号 */
.bns-time {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 2px;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.bns-time-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bns-time-warn {
    flex: none;
    width: 10px;
    height: 10px;
    color: var(--status-warning);
}

.bns-time.is-quote {
    color: var(--text-muted);
    font-family: var(--font-emphasis);
    font-weight: var(--weight-normal);
}

.bns-look {
    flex: none;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.bns-told {
    flex: none;
    color: var(--text-secondary);
}

.bns-told.is-untold {
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .bns,
    .bns-row {
        transition: none;
    }

    .bns-row.is-recent {
        animation: none;
    }
}
</style>
