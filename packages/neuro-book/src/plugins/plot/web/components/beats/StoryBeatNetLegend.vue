<script setup lang="ts">
/**
 * 因果网图的图例与按键（w00039 t54 第六段，顶栏“图例”打开，`?` 也能打开）：圆点是哪个标签（点了按这个标签找）、一行的几种样子、
 * 几种线、几个小记号、全部快捷键。熟练手第一次打开这张图时在这里一次看全，界面上别处不加说明文字。只画；样子的小样照着
 * `StoryBeatNetSceneCard` 与宿主的线画（颜色与线型取同一批主题变量），改那边的样子要跟着改这里。
 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";
import {bt} from "../../beats/beat-text";

export interface LegendTag {
    readonly id: string;
    readonly name: string;
    readonly hue: string;
    readonly count: number;
}

const props = defineProps<{tags: readonly LegendTag[]}>();
const emit = defineEmits<{(event: "tag", id: string): void}>();

/** 样子的小样里的圆点：取这本书最常用的标签的颜色，没有标签时用中性色。 */
const sampleHue = computed(() => props.tags[0]?.hue ?? "var(--text-muted)");

/** 看：找、走、跳。 */
const KEYS = computed<readonly {readonly keys: readonly string[]; readonly what: string}[]>(() => [
    {keys: ["Ctrl F", "/"], what: bt("find")},
    {keys: [bt("enter"), bt("shiftEnter")], what: bt("inTheFindBoxNextOr")},
    {keys: ["F8", "Shift F8"], what: bt("nextOrPreviousCheck")},
    {keys: ["← →"], what: bt("goToTheCauseOrEffect")},
    {keys: ["↑ ↓"], what: bt("previousOrNextBeatInThe")},
    {keys: ["Shift ← →"], what: bt("pickAmongSeveralCausesEffects")},
    {keys: [bt("shiftClick")], what: bt("theCausalChainBetweenTwoBeats")},
    {keys: ["Alt ←", "Alt →"], what: bt("backForward")},
    {keys: ["F6"], what: bt("switchBetweenToolbarFindCanvasSide")},
    {keys: ["← →"], what: bt("pageAlongTheBookTrackShift")},
    {keys: ["Shift 2"], what: bt("fitTheSelectedBeats")},
    {keys: ["Shift 0"], what: bt("backTo100")},
    {keys: ["Esc"], what: bt("clearSelectionCloseTheCausalChain")},
    {keys: ["?"], what: bt("openThis")},
]);

/** 改（第八段）：建拍、接因果、改字、删、撤销。都对着选中的那一拍。 */
const EDIT_KEYS = computed<readonly {readonly keys: readonly string[]; readonly what: string}[]>(() => [
    {keys: ["Tab", "Shift Tab"], what: bt("newEffectNewCause")},
    {keys: [bt("enter")], what: bt("newBeatWithTheSameCause")},
    {keys: [bt("ctrlEnter")], what: bt("newEffectInANewScene")},
    {keys: [bt("doubleClickEmptySpace")], what: bt("createABeatHere")},
    {keys: [bt("enter"), "Esc"], what: bt("whileTypingDoneDiscardTabTo")},
    {keys: ["L", "Shift L"], what: bt("connectCauseOrEffectTypeTo")},
    {keys: [bt("dragTheSmallDot")], what: bt("dragToAnotherBeatToMake")},
    {keys: ["F2"], what: bt("editSentence")},
    {keys: ["Delete"], what: bt("deleteThisBeat")},
    {keys: [bt("rightClick")], what: bt("menuForABeatOrLine")},
    {keys: ["Ctrl Z", "Ctrl Shift Z"], what: bt("undoRedoTheViewReturnsTo")},
]);
</script>

<template>
    <div class="bnl" data-bn-legend>
        <section class="bnl-sec">
            <h4 class="bnl-h">{{ bt("dotsTags") }}</h4>
            <ul class="bnl-tags">
                <li v-for="t in props.tags" :key="t.id">
                    <Button size="sm" variant="ghost" block class="bnl-tag" :title="bt('findBy', {name: t.name})" :data-legend-tag="t.id" @click="emit('tag', t.id)">
                        <span class="bnl-dot" :style="{background: t.hue}" aria-hidden="true" />
                        <span class="bnl-tag-name">{{ t.name }}</span>
                        <span class="bnl-num">{{ bt("beats", {count: t.count}) }}</span>
                    </Button>
                </li>
            </ul>
        </section>

        <section class="bnl-sec">
            <h4 class="bnl-h">{{ bt("whatABeatLooksLike") }}</h4>
            <div class="bnl-rows" :style="{'--bnl-sample-hue': sampleHue}">
                <div class="bnl-row is-written"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("written") }}</span><span class="bnl-row-meta">{{ bt("smallTextHidden") }}</span></div>
                <div class="bnl-row is-unwritten"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("unwritten") }}</span><span class="bnl-row-meta">{{ bt("lightGrayFill") }}</span></div>
                <div class="bnl-row is-idea"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("idea") }}</span><span class="bnl-row-meta">{{ bt("textIsLighterToo") }}</span></div>
                <div class="bnl-row is-unplaced"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("noOrder") }}</span><span class="bnl-row-meta">{{ bt("dashedFrame") }}</span></div>
                <div class="bnl-block" data-legend-linked>
                    <div class="bnl-row"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("previousBeatInScene") }}</span><span class="bnl-link" aria-hidden="true" /></div>
                    <div class="bnl-row"><span class="bnl-dot" aria-hidden="true" /><span class="bnl-row-text">{{ bt("thisBeat") }}</span><span class="bnl-row-meta">{{ bt("smallArrowThePreviousBeatIs") }}</span></div>
                </div>
            </div>
        </section>

        <section class="bnl-sec">
            <h4 class="bnl-h">{{ bt("lines") }}</h4>
            <ul class="bnl-lines">
                <li><svg class="bnl-svg" viewBox="0 0 44 12" aria-hidden="true"><path d="M2 6 H38" class="bnl-line" /><path d="M36 2.5 L42 6 L36 9.5 z" class="bnl-arrow" /></svg>{{ bt("causeClickToJumpToThe") }}</li>
                <li><svg class="bnl-svg" viewBox="0 0 44 12" aria-hidden="true"><path d="M2 6 H38" class="bnl-line is-lit" /><path d="M36 2.5 L42 6 L36 9.5 z" class="bnl-arrow is-lit" /></svg>{{ bt("causesAndEffectsOfTheSelected") }}</li>
                <li><svg class="bnl-svg" viewBox="0 0 44 12" aria-hidden="true"><rect x="1" y="2" width="16" height="8" rx="2" class="bnl-refbox" /><path d="M18 6 H40" class="bnl-line is-conn" /></svg>{{ bt("farAwayOnAnotherWorldLine") }}</li>
                <li><svg class="bnl-svg" viewBox="0 0 44 12" aria-hidden="true"><path d="M2 6 H38" class="bnl-line is-via" /><path d="M36 2.5 L42 6 L36 9.5 z" class="bnl-arrow" /></svg>{{ bt("passesThroughHiddenBeats") }}</li>
                <li><svg class="bnl-svg" viewBox="0 0 44 12" aria-hidden="true"><path d="M8 1 H16 V11 H8" class="bnl-line" /><rect x="0" y="0" width="7" height="12" class="bnl-blockedge" /></svg>{{ bt("aCauseAFewBeatsEarlier") }}</li>
            </ul>
        </section>

        <section class="bnl-sec">
            <h4 class="bnl-h">{{ bt("marks") }}</h4>
            <ul class="bnl-marks">
                <li><span class="i-lucide-flag bnl-mark" aria-hidden="true" />{{ bt("opening") }}</li>
                <li><span class="i-lucide-triangle-alert bnl-mark is-warn" aria-hidden="true" />{{ bt("hasAProblemClickToSee") }}</li>
                <li><span class="bnl-layer"><span class="i-lucide-arrow-up bnl-layer-ico" aria-hidden="true" />2</span>{{ bt("upstreamLevel2") }}</li>
                <li><span class="bnl-why"><span class="i-lucide-quote bnl-why-ico" aria-hidden="true" /></span>{{ bt("hasAReasonHoverTheLine") }}</li>
                <li><span class="bnl-hit" />{{ bt("searchMatch") }}</li>
                <li><span class="bnl-hit is-maybe" />{{ bt("mayBeInThisTime") }}</li>
            </ul>
        </section>

        <!-- 全书轨上的东西：和 StoryBeatNetRail 同一套画法 -->
        <section class="bnl-sec">
            <h4 class="bnl-h">{{ bt("bookTrack") }}</h4>
            <ul class="bnl-marks is-rail">
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><path d="M0 12 L4 9 L8 10 L12 4 L16 6 L20 9 L26 10 L26 12 Z" class="bnl-rail-density" /></svg>{{ bt("density") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><rect x="7" y="0.75" width="12" height="10.5" rx="2" class="bnl-rail-window" /></svg>{{ bt("theViewItsTimeIsWritten") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><rect x="12" y="2" width="2" height="10" class="bnl-rail-sel" /><circle cx="13" cy="2" r="2.5" class="bnl-rail-sel" /></svg>{{ bt("theSelectedBeat") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><rect x="7" y="3" width="1.5" height="9" class="bnl-rail-hit" /><rect x="12" y="3" width="1.5" height="9" class="bnl-rail-hit" /><rect x="17" y="1" width="3" height="11" class="bnl-rail-current" /></svg>{{ bt("searchMatchTheThickOneIs") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><path d="M13 3 L16 6 L13 9 L10 6 Z" class="bnl-rail-warn" /></svg>{{ bt("timeConflict") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><circle cx="13" cy="6" r="2.4" class="bnl-rail-ring" /></svg>{{ bt("isolatedBeat") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><path d="M10.6 3 L16 6 L10.6 9 Z" class="bnl-rail-warn" /></svg>{{ bt("writtenNothingFollows") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><rect x="10.5" y="3.5" width="5" height="5" class="bnl-rail-unplaced" /></svg>{{ bt("noOrder") }}</li>
                <li><svg class="bnl-rail" viewBox="0 0 26 12" aria-hidden="true"><path d="M9 1 L17 1 L13 7 Z" class="bnl-rail-recent" /></svg>{{ bt("beatChangedJustNow") }}</li>
            </ul>
        </section>

        <section class="bnl-sec is-keys">
            <h4 class="bnl-h">{{ bt("keysLook") }}</h4>
            <dl class="bnl-keys">
                <template v-for="k in KEYS" :key="k.what">
                    <dt class="bnl-keys-k">
                        <kbd v-for="key in k.keys" :key="key" class="bnl-kbd">{{ key }}</kbd>
                    </dt>
                    <dd class="bnl-keys-v">{{ k.what }}</dd>
                </template>
            </dl>
            <h4 class="bnl-h is-second">{{ bt("keysEdit") }}</h4>
            <dl class="bnl-keys" data-legend-edit-keys>
                <template v-for="k in EDIT_KEYS" :key="k.what">
                    <dt class="bnl-keys-k">
                        <kbd v-for="key in k.keys" :key="key" class="bnl-kbd">{{ key }}</kbd>
                    </dt>
                    <dd class="bnl-keys-v">{{ k.what }}</dd>
                </template>
            </dl>
        </section>
    </div>
</template>

<style scoped>
/* 三栏：标签、样子与线；记号与全书轨；按键。一屏放得下，不用滚 */
.bnl {
    display: grid;
    grid-template-columns: 210px 230px 270px;
    grid-template-rows: auto auto 1fr;
    grid-auto-flow: column;
    gap: 14px 24px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 120px);
    overflow: auto;
    padding: 4px 2px;
    color: var(--text-main);
}

.bnl-sec.is-keys {
    grid-column: 3;
    grid-row: 1 / span 3;
}

.bnl-h {
    margin: 0 0 6px;
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    color: var(--text-muted);
}

.bnl-h.is-second {
    margin-top: 14px;
}

.bnl-tags {
    display: flex;
    flex-direction: column;
    margin: 0 -8px;
    padding: 0;
    list-style: none;
}

.bnl-tag {
    justify-content: flex-start;
    gap: 8px;
}

/* 和 StoryBeatNetCard、StoryBeatNetSceneCard 的标签圆点同一画法 */
.bnl-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--bnl-sample-hue);
}

.bnl-tag-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
}

.bnl-num {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 一行的样子：照竖排块里的一行缩小画 */
.bnl-rows {
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.bnl-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px;
    box-sizing: border-box;
    border-radius: 4px;
    border: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    font-size: var(--text-xs);
}

.bnl-row.is-unwritten,
.bnl-row.is-idea {
    background: color-mix(in srgb, var(--bg-subtle) 92%, var(--bg-panel));
}

.bnl-row.is-unplaced {
    border-style: dashed;
    border-color: var(--border-strong);
}

.bnl-row.is-idea .bnl-row-text {
    color: var(--text-secondary);
}

.bnl-row.is-unwritten .bnl-dot,
.bnl-row.is-idea .bnl-dot {
    opacity: 0.46;
}

/* 一场里相邻的两行：同一个块、中间一道细线，前因的小箭头骑在线上 */
.bnl-block {
    border: var(--border-w) solid var(--border-color);
    border-radius: 4px;
    background: var(--bg-panel);
}

.bnl-block .bnl-row {
    padding: 0 calc(8px - var(--border-w));
    border: 0;
    background: none;
}

.bnl-block .bnl-row + .bnl-row {
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
}

.bnl-link {
    position: absolute;
    z-index: 1;
    left: calc(8px - var(--border-w));
    bottom: -3px;
    width: 6px;
    height: 5px;
    background: var(--bnl-sample-hue);
    opacity: 0.72;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
}

.bnl-row-text {
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
}

.bnl-row-meta {
    margin-left: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bnl-lines,
.bnl-marks {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.bnl-lines li,
.bnl-marks li {
    display: flex;
    align-items: center;
    gap: 8px;
}

.bnl-svg {
    flex: none;
    width: 44px;
    height: 12px;
    overflow: visible;
}

.bnl-line {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.4px;
}

.bnl-line.is-lit {
    stroke: var(--accent-main);
    stroke-width: 2px;
}

.bnl-line.is-conn {
    stroke-dasharray: 2 3;
}

.bnl-line.is-via {
    stroke-dasharray: 3 4;
}

.bnl-arrow {
    fill: var(--text-muted);
}

.bnl-arrow.is-lit {
    fill: var(--accent-main);
}

.bnl-refbox {
    fill: var(--bg-panel);
    stroke: var(--text-muted);
    stroke-width: 1px;
    stroke-dasharray: 2 2;
}

.bnl-blockedge {
    fill: var(--bg-panel);
    stroke: var(--border-strong);
    stroke-width: 1px;
}

.bnl-mark {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-secondary);
}

.bnl-mark.is-warn {
    color: var(--status-warning);
}

.bnl-layer {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 1px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    line-height: 14px;
    color: var(--accent-text);
}

.bnl-layer-ico {
    width: 9px;
    height: 9px;
}

.bnl-why {
    display: grid;
    flex: none;
    place-items: center;
    width: 14px;
    height: 14px;
    border-radius: var(--radius-pill);
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 45%, var(--divider));
    background: var(--bg-panel);
}

.bnl-why-ico {
    width: 8px;
    height: 8px;
    color: var(--accent-text);
}

.bnl-hit {
    flex: none;
    width: 26px;
    height: 14px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 30%, transparent);
    background: color-mix(in srgb, var(--accent-main) 11%, var(--bg-panel));
}

/* 全书轨上的小样：颜色与 StoryBeatNetRail 一致 */
.bnl-rail {
    flex: none;
    width: 26px;
    height: 12px;
    overflow: visible;
}

.bnl-rail-density {
    fill: color-mix(in srgb, var(--text-muted) 24%, transparent);
    stroke: color-mix(in srgb, var(--text-muted) 45%, transparent);
    stroke-width: 0.8;
}

.bnl-rail-window {
    fill: color-mix(in srgb, var(--accent-main) 10%, transparent);
    stroke: var(--accent-main);
    stroke-width: 1.5;
}

.bnl-rail-sel {
    fill: var(--accent-main);
}

.bnl-rail-hit {
    fill: color-mix(in srgb, var(--accent-main) 72%, transparent);
}

.bnl-rail-current {
    fill: var(--accent-text);
}

.bnl-rail-warn {
    fill: var(--status-warning);
}

.bnl-rail-ring {
    fill: none;
    stroke: var(--status-warning);
    stroke-width: 1.4;
}

.bnl-rail-recent {
    fill: var(--text-main);
}

.bnl-rail-unplaced {
    fill: none;
    stroke: var(--text-secondary);
    stroke-width: 1;
    stroke-dasharray: 2 1.2;
}

.bnl-hit.is-maybe {
    box-shadow: none;
    border: 1px dotted color-mix(in srgb, var(--accent-main) 70%, transparent);
    background: color-mix(in srgb, var(--accent-main) 5%, var(--bg-panel));
    box-sizing: border-box;
}

.bnl-keys {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 12px;
    align-items: center;
    margin: 0;
    font-size: var(--text-xs);
}

.bnl-keys-k {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    margin: 0;
}

.bnl-keys-v {
    margin: 0;
    color: var(--text-secondary);
}

.bnl-kbd {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-inline);
    background: var(--bg-subtle);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 18px;
    color: var(--text-secondary);
}
</style>
