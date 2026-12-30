<script setup lang="ts">
/**
 * 第 24 轮因果网图的拍卡片（w00039 t54）。样子照第 23 轮因果图的卡：外壳、圆角、标题行、摘要行、
 * 底行色点的排法、字号与留白都同它；只有一种疏密。卡片不写章（先后与因果网不挂章），底行写样子与讲述的次数。卡片只画，选中、
 * 跳转、悬停联动都由宿主处理。第六段：底行只写例外（未写、设想、未讲、讲 N 次）与在场的人物，不写“已写”；开端是标题行右端的小旗；
 * 未写、设想是浅灰底、圆点淡一档（淡强调底留给查找命中）。尺寸由宿主按 `story-beat-graph.ts` 的 `CARD` 给（elkjs 要先知道节点尺寸），卡片撑满宿主给的框。
 * 一场戏里的拍画成竖排块 `StoryBeatNetSceneCard` 里的一行，外壳与这张同一套；这张卡只画没归场的拍。
 */
import {computed} from "vue";

import type {BeatActorNote} from "../../beats/actor-lens";
import {layerMarkParts, type BeatLook} from "../../beats/story-beat-model";
import KnowingMark from "../KnowingMark.vue";
import {bt} from "../../beats/beat-text";

export interface BeatCardTag {
    readonly id: string;
    readonly name: string;
    readonly hue: string;
}

const props = withDefaults(
    defineProps<{
        text: string;
        description?: string;
        look: BeatLook;
        /** 第一个标签的颜色画在左竖条上；底行写第一个标签的名字，其余写“+N”。 */
        tags?: readonly BeatCardTag[];
        /** 讲述那一格：没讲过“未讲”，讲过两次以上“讲 N 次”，讲过一次为空串（不写）。不写章。 */
        tellNote?: string;
        timeLabel?: string | null;
        timeIsQuote?: boolean;
        standalone?: boolean;
        /** 作者标的开端：摘要行最前面一个安静的记号。 */
        opening?: boolean;
        unplaced?: boolean;
        selected?: boolean;
        lit?: boolean;
        dimmed?: boolean;
        /** 标题行可以拿起（编辑那一段拖动改先后用）：标题行带 `data-card-drag-handle`、指针变成抓手。 */
        dragHandle?: boolean;
        /** 查找命中、淡化其余时路过、检查里走到的时间打架（同竖排块里的一行）。 */
        hit?: boolean;
        /** 命中里只是“可能”在时间条件那一段里的。 */
        maybe?: boolean;
        passing?: boolean;
        warn?: boolean;
        /** 上下游里第几层（“↑1”）。 */
        layerMark?: string;
        /** 算进检查的问题（悬停写是什么）；没有为空串。 */
        problems?: string;
        timeConflict?: boolean;
        /** 画布在 Tab 顺序里只有一站：只有当前拍 `tabindex=0`。 */
        tabStop?: boolean;
        /** 键盘焦点在这张卡上。 */
        kbd?: boolean;
        /** 在场的人物（宿主截好）；没有为空串。 */
        people?: string;
        /** 悬停的那条线的一头：和线一起加深。 */
        touched?: boolean;
        /** 刚建、刚挪、刚改过（第八段）：亮一下再退。 */
        recent?: boolean;
        /** 演员视角：这一拍与秘密有关时那个人知道多少，占人物那一格；没有就照常写人物。 */
        actor?: BeatActorNote | null;
    }>(),
    {
        description: "",
        tags: () => [],
        tellNote: "",
        timeLabel: null,
        timeIsQuote: false,
        standalone: false,
        opening: false,
        unplaced: false,
        selected: false,
        lit: false,
        dimmed: false,
        dragHandle: false,
        hit: false,
        maybe: false,
        passing: false,
        warn: false,
        layerMark: "",
        problems: "",
        timeConflict: false,
        tabStop: false,
        kbd: false,
        people: "",
        touched: false,
        recent: false,
        actor: null,
    },
);

const emit = defineEmits<{
    (event: "click", payload: MouseEvent): void;
    (event: "dblclick", payload: MouseEvent): void;
    (event: "keydown", payload: KeyboardEvent): void;
    (event: "mouseenter", payload: MouseEvent): void;
    (event: "mouseleave", payload: MouseEvent): void;
    /** 宿主据此从标题行（`data-card-drag-handle`）拿起卡片。 */
    (event: "pointerdown", payload: PointerEvent): void;
    (event: "focus", payload: FocusEvent): void;
    /** 点了问题记号。 */
    (event: "problem"): void;
}>();

const LOOK_TEXT: Readonly<Record<BeatLook, string>> = {get written() { return bt("written"); }, get unwritten() { return bt("unwritten"); }, get idea() { return bt("idea"); }};
const layerMark = computed(() => (props.layerMark ? layerMarkParts(props.layerMark) : null));
</script>

<template>
    <article
        class="bnc"
        :class="[
            `is-${props.look}`,
            {
                'is-unplaced': props.unplaced,
                'is-standalone': props.standalone,
                'is-selected': props.selected,
                'is-lit': props.lit,
                'is-dimmed': props.dimmed,
                'has-drag-handle': props.dragHandle,
                'is-hit': props.hit,
                'is-maybe': props.maybe,
                'is-passing': props.passing,
                'is-warn': props.warn,
                'is-kbd': props.kbd,
                'is-touched': props.touched,
                'is-recent': props.recent,
            },
        ]"
        :style="props.tags[0] ? {'--bnc-bar-hue': props.tags[0].hue} : undefined"
        role="button"
        :tabindex="props.tabStop ? 0 : -1"
        :aria-label="bt('text8', {text: props.text, opening: props.opening ? bt('opening2') : '', value: LOOK_TEXT[props.look], value2: props.tellNote ? bt('text7', {tellNote: props.tellNote}) : '', value3: props.timeLabel ? bt('text7', {tellNote: props.timeLabel}) : '', timeConflict: props.timeConflict ? bt('timeConflict2') : '', unplaced: props.unplaced ? bt('noOrder3') : '', value4: props.problems ? bt('text7', {tellNote: props.problems}) : ''})"
        :aria-pressed="props.selected"
        :data-look="props.look"
        :data-card-hit="props.hit ? (props.maybe ? 'maybe' : 'true') : undefined"
        :data-card-passing="props.passing ? 'true' : undefined"
        :data-card-layer="props.layerMark || undefined"
        :data-card-problem="props.problems ? 'true' : undefined"
        :data-card-warn="props.warn ? 'true' : undefined"
        :data-card-recent="props.recent ? 'true' : undefined"
        @click="emit('click', $event)"
        @dblclick="emit('dblclick', $event)"
        @keydown="emit('keydown', $event)"
        @mouseenter="emit('mouseenter', $event)"
        @mouseleave="emit('mouseleave', $event)"
        @pointerdown="emit('pointerdown', $event)"
        @focus="emit('focus', $event)"
    >
        <header class="bnc-head" :data-card-drag-handle="props.dragHandle ? 'true' : undefined">
            <span v-if="props.tags[0]" class="bnc-title-dot" aria-hidden="true" />
            <h3 class="bnc-title" :title="props.text">{{ props.text }}</h3>
            <span v-if="props.opening" class="bnc-opening" :title="bt('openingTheStoryStartsHereSo')" data-card-opening><span class="i-lucide-flag bnc-opening-ico" role="img" :aria-label="bt('opening')" /></span>
            <span v-if="layerMark" class="bnc-layer" :title="bt('level', {label: layerMark.label, depth: layerMark.depth})" data-card-layer-mark><span class="bnc-layer-ico" :class="layerMark.icon" role="img" :aria-label="layerMark.label" />{{ layerMark.depth }}</span>
            <span v-if="props.problems" class="bnc-problem" :title="props.problems" data-card-problem-mark @click.stop="emit('problem')"><span class="i-lucide-triangle-alert bnc-problem-ico" aria-hidden="true" /></span>
        </header>

        <!-- 摘要行：时间写在前面（第 23 轮 timeLabel 的位置），再写描述 -->
        <p class="bnc-summary" :title="[props.timeLabel ?? '', props.description].filter(Boolean).join(' · ') || undefined">
            <span v-if="props.timeLabel" class="bnc-time" :class="{'is-quote': props.timeIsQuote}" data-card-time>
                <span class="bnc-time-text">{{ props.timeLabel }}</span>
                <span v-if="props.timeConflict" class="i-lucide-triangle-alert bnc-time-warn" :title="bt('timeConflict')" data-card-time-conflict />
            </span>
            <span v-if="props.description" class="bnc-desc">{{ props.description }}</span>
        </p>

        <footer class="bnc-foot">
            <div class="bnc-tags">
                <span v-if="props.tags[0]" class="bnc-tag" :style="{'--bnc-tag-hue': props.tags[0].hue}">
                    <span class="bnc-tag-dot" aria-hidden="true" />
                    <span class="bnc-tag-name">{{ props.tags[0].name }}</span>
                </span>
                <span v-if="props.tags.length > 1" class="bnc-tag-more" :title="props.tags.slice(1).map((t) => t.name).join(bt('text3'))">+{{ props.tags.length - 1 }}</span>
            </div>
            <div v-if="props.actor || props.people || props.look !== 'written' || props.tellNote" class="bnc-foot-right">
                <span v-if="props.actor" class="bnc-actor" :title="props.actor.title" data-card-actor><KnowingMark quiet :degree="props.actor.degree" :label="props.actor.label" /></span>
                <span v-else-if="props.people" class="bnc-people" data-card-people>{{ props.people }}</span>
                <span v-if="props.look !== 'written'" class="bnc-look-word" :class="`is-${props.look}`" data-card-look>{{ LOOK_TEXT[props.look] }}</span>
                <span v-if="props.tellNote" class="bnc-told" :class="{'is-untold': props.tellNote === '未讲'}" data-card-told>{{ props.tellNote }}</span>
            </div>
        </footer>
    </article>
</template>

<style scoped>
.bnc {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 5px;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 9px 11px 8px 11px;
    border-radius: var(--radius-panel);
    border: var(--border-w) solid var(--border-color);
    background: color-mix(in srgb, var(--bg-input) 88%, var(--panel-surface));
    color: var(--text-main);
    box-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 4px 12px -4px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    cursor: pointer;
    user-select: none;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .bnc {
    border-color: color-mix(in srgb, var(--text-main) 12%, var(--border-color));
    background: color-mix(in srgb, var(--text-main) 5%, var(--panel-surface));
    box-shadow:
        0 1px 3px color-mix(in srgb, var(--shadow-color) 36%, transparent),
        0 6px 16px -6px color-mix(in srgb, var(--shadow-color) 46%, transparent);
}

/* 三种样子：已写是浮起卡片；未写、设想暖微灰底、圆点淡一档，设想的字也淡一档（第六段：淡强调底留给查找命中）。虚线只留给没先后 */
.bnc.is-unwritten,
.bnc.is-idea {
    background-color: color-mix(in srgb, var(--bg-subtle) 84%, var(--panel-surface));
    box-shadow: none;
}

:root[data-nb-appearance="dark"] .bnc.is-unwritten,
:root[data-nb-appearance="dark"] .bnc.is-idea {
    background-color: color-mix(in srgb, var(--bg-sidebar) 55%, var(--panel-surface));
}

.bnc.is-unwritten .bnc-title-dot,
.bnc.is-idea .bnc-title-dot {
    opacity: 0.46;
}

.bnc.is-idea .bnc-title {
    color: var(--text-secondary);
}

/* 悬停的那条线的一头 */
.bnc.is-touched {
    border-color: var(--text-secondary);
}

.bnc.is-unplaced {
    border-style: dashed;
    border-color: var(--border-strong);
}


.bnc:hover {
    border-color: var(--border-strong);
    box-shadow: 0 3px 10px -2px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.bnc:focus-visible {
    outline: none;
}

/* 查找命中、路过、时间打架：同竖排块里的一行 */
.bnc.is-hit {
    border-color: color-mix(in srgb, var(--accent-main) 40%, var(--border-color));
    background-image: linear-gradient(color-mix(in srgb, var(--accent-main) 11%, transparent), color-mix(in srgb, var(--accent-main) 11%, transparent));
}

.bnc.is-hit.is-maybe {
    border-style: dotted;
    background-image: linear-gradient(color-mix(in srgb, var(--accent-main) 5%, transparent), color-mix(in srgb, var(--accent-main) 5%, transparent));
}

.bnc.is-passing {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--accent-main) 55%, var(--border-color));
}

.bnc.is-warn {
    border-color: var(--status-warning);
}

.bnc.is-lit {
    border-color: color-mix(in srgb, var(--accent-main) 55%, var(--border-color));
}

.bnc.is-selected {
    border-color: var(--accent-main);
}

.bnc.is-selected::after,
.bnc.is-kbd::after,
.bnc:focus-visible::after {
    content: "";
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    box-shadow: inset 0 0 0 2px var(--accent-main);
    pointer-events: none;
    z-index: 2;
}

/* 键盘焦点：和选中同一圈，外面多一圈淡光 */
.bnc.is-kbd::after,
.bnc:focus-visible::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.bnc.is-selected.is-warn::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 2px color-mix(in srgb, var(--status-warning) 70%, transparent);
}

.bnc.is-dimmed {
    opacity: 0.22;
}

/* 刚建、刚挪、刚改过：底色亮一下再退（同竖排块里的一行） */
.bnc.is-recent {
    animation: bnc-recent 1.4s var(--ease-layout) both;
}

@keyframes bnc-recent {
    0% {
        box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-main) 30%, transparent);
    }

    100% {
        box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-main) 0%, transparent);
    }
}

/* 标题行左侧轻标签色点：用柔和圆点替代贯穿左缘的粗竖条 */
.bnc-title-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--bnc-bar-hue, var(--border-strong));
    pointer-events: none;
}

.bnc-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 20px;
}

.bnc-layer {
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

.bnc-layer-ico {
    width: 9px;
    height: 9px;
}

.bnc-problem {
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

.bnc-problem:hover {
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
}

.bnc-problem-ico {
    width: 11px;
    height: 11px;
}

.bnc.has-drag-handle [data-card-drag-handle] {
    cursor: grab;
    touch-action: none;
}

.bnc-title {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.28;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bnc.is-standalone .bnc-title {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.bnc-summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 17px;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--text-secondary);
    white-space: nowrap;
}

.bnc-opening {
    display: grid;
    flex: none;
    place-items: center;
    width: 14px;
    height: 16px;
    color: var(--text-secondary);
}

.bnc-opening-ico {
    width: 11px;
    height: 11px;
}

.bnc-time {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 2px;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.bnc-time-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bnc-time-warn {
    flex: none;
    width: 10px;
    height: 10px;
    color: var(--status-warning);
}

.bnc-time.is-quote {
    color: var(--text-muted);
    font-family: var(--font-emphasis);
    font-weight: var(--weight-normal);
}

.bnc-desc {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-muted);
}

.bnc-foot {
    margin-top: auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 18px;
    padding-top: 2px;
}

/* 底行先保样子与讲述：放不下时先截标签名 */
.bnc-tags {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
}

.bnc-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-secondary);
}

.bnc-tag-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--bnc-tag-hue, var(--text-muted));
}

.bnc-tag-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bnc-tag-more {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnc-foot-right {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: 0 0 auto;
    max-width: 78%;
    min-width: 0;
    padding-left: 6px;
    border-left: var(--border-w) solid var(--divider);
}

.bnc-actor {
    display: inline-flex;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-2xs);
}

.bnc-people {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bnc-look-word {
    flex: none;
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.bnc-foot-right > * + *::before {
    content: "·";
    margin-right: 5px;
    color: var(--text-muted);
}

.bnc-told {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.bnc-told.is-untold {
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .bnc {
        transition: none;
    }

    .bnc.is-recent {
        animation: none;
    }
}
</style>
