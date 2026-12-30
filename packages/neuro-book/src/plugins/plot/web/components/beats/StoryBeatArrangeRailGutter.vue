<script setup lang="ts">
/**
 * 纵向单轴的极简视角线窄槽（默认关闭，由顶栏「视角线」开关控制；承袭旧版视角线窄槽）：
 * - 每个活跃视角一条直的细竖线，讲述卡在自己视角那条线上落一个实心圆点；
 * - 超过 6 条视角道时保留 6 条专属轨，其余并入最右一条虚线合轨，保持窄槽宽度有界；
 * - 视角的开始与退役直接表现为竖线的起点与终点，悬停或点击高亮/钉选对应视角。
 *
 * 竖轨命中条采用非原生按钮元素，避免 14px 窄轨触发小目标告警。
 */
import {computed} from "vue";

import {
    beatColumnOccupantAfterChapter,
    beatColumnOccupantAtCard,
    beatColumnOccupantBeforeChapter,
    type BeatPerspectiveSpan,
    type BeatRailPacking,
    type BeatRailTrack,
    type CardLifecycle,
} from "../../beats/story-beat-arrange-model";
import type {TellCard} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const RAIL_PITCH = 14;
const RAIL_PAD_X = 7;

const props = defineProps<{
    mode: "pass" | "gap" | "card";
    packing: BeatRailPacking;
    lifecycles: ReadonlyMap<string, CardLifecycle>;
    chapterOrder: number;
    cards: readonly TellCard[];
    /** pass 模式区分章前（before）或章后（after）。 */
    passPhase?: "before" | "after";
    /** 最后一章章尾淡出延续竖轨。 */
    fadeBottom?: boolean;
    /** gap / card 模式下的卡片序号与讲述卡。 */
    cardIndex?: number;
    card?: TellCard;
    /** gap 模式的固定像素高度。 */
    gapHeight?: number;
    /** 当前悬停或钉选的视角 ID（悬停优先）。 */
    activeFocusPovId: string | null;
    /** 当前卡片是否被选中。 */
    isSelected?: boolean;
    /** 当前卡片是否处于淡出态。 */
    isDimmed?: boolean;
}>();

const emit = defineEmits<{
    (e: "hover-pov", povId: string | null): void;
    (e: "toggle-pov", povId: string): void;
}>();

const widthPx = computed(() => Math.max(1, props.packing.tracks.length) * RAIL_PITCH + RAIL_PAD_X * 2);

/** 圆点纵坐标与 `StoryBeatArrangeCard` 首行对齐（计入非首卡顶部的 `.sbac-gap` 高度）。 */
const nodeY = computed(() => {
    const ci = props.cardIndex ?? 0;
    if (ci <= 0) return 22;
    return props.card?.breakBefore ? 44 : 36;
});

function slotCenterX(slotIndex: number): number {
    return RAIL_PAD_X + slotIndex * RAIL_PITCH + RAIL_PITCH / 2;
}

interface ResolvedTrack {
    readonly track: BeatRailTrack;
    readonly x: number;
    readonly occupant: BeatPerspectiveSpan | null;
    readonly isSelf: boolean;
    readonly upperAlive: boolean;
    readonly lowerAlive: boolean;
    readonly isDebut: boolean;
    readonly isRetire: boolean;
    readonly isFocused: boolean;
    readonly isDimmed: boolean;
    readonly title: string;
}

function resolveOccupant(track: BeatRailTrack, kind: "before-ch" | "after-ch" | "before-card" | "row"): BeatPerspectiveSpan | null {
    const ci = props.cardIndex ?? 0;
    for (const col of track.columns) {
        const occ =
            kind === "before-ch"
                ? beatColumnOccupantBeforeChapter(col, props.cards, props.lifecycles, props.chapterOrder)
                : kind === "after-ch"
                  ? beatColumnOccupantAfterChapter(col, props.cards, props.lifecycles, props.chapterOrder)
                  : kind === "before-card"
                    ? beatColumnOccupantAtCard(col, props.cards, props.lifecycles, props.chapterOrder, ci, "before")
                    : beatColumnOccupantAtCard(col, props.cards, props.lifecycles, props.chapterOrder, ci, "row");
        if (occ) return occ;
    }
    return null;
}

function trackContainsPov(track: BeatRailTrack, povId: string): boolean {
    return track.columns.some((col) => col.occupants.some((sp) => sp.perspective.id === povId));
}

function overflowOtherAlive(track: BeatRailTrack, excludePovId: string, kind: "before-card" | "after-card"): boolean {
    const ci = props.cardIndex ?? 0;
    for (const col of track.columns) {
        const occ =
            kind === "before-card"
                ? beatColumnOccupantAtCard(col, props.cards, props.lifecycles, props.chapterOrder, ci, "before")
                : ci + 1 < props.cards.length
                  ? beatColumnOccupantAtCard(col, props.cards, props.lifecycles, props.chapterOrder, ci + 1, "before")
                  : beatColumnOccupantAfterChapter(col, props.cards, props.lifecycles, props.chapterOrder);
        if (occ && occ.perspective.id !== excludePovId) return true;
    }
    return false;
}

function formatSpanRange(sp: BeatPerspectiveSpan): string {
    const startText = bt("chapter", {value: sp.debutOrder});
    if (sp.perspective.retiredChapterId) {
        return bt("chRetired", {startText, retireOrder: sp.retireOrder});
    }
    return bt("from4", {startText});
}

const resolvedTracks = computed<ResolvedTrack[]>(() => {
    const focusPov = props.activeFocusPovId;
    const card = props.card;
    const cardPovId = card?.perspectiveId ?? "";
    const selfSlot = card && cardPovId ? (props.packing.slotByPovId.get(cardPovId) ?? -1) : -1;
    const lc = card ? props.lifecycles.get(card.key) : undefined;
    const cardIsDebut = Boolean(lc?.isDebut);
    const cardIsRetire = Boolean(lc?.isRetire);

    return props.packing.tracks.map((track) => {
        const x = slotCenterX(track.slotIndex);
        let occupant: BeatPerspectiveSpan | null = null;
        if (props.mode === "pass") {
            occupant = resolveOccupant(track, props.passPhase === "after" ? "after-ch" : "before-ch");
        } else if (props.mode === "gap") {
            occupant = resolveOccupant(track, "before-card");
        } else {
            occupant = resolveOccupant(track, "row");
        }

        const isSelf = props.mode === "card" && track.slotIndex === selfSlot && Boolean(card);
        let upperAlive = Boolean(occupant);
        let lowerAlive = Boolean(occupant);
        const isDebut = Boolean(isSelf && cardIsDebut);
        const isRetire = Boolean(isSelf && cardIsRetire);
        if (isSelf && card) {
            if (track.isOverflow) {
                upperAlive = !cardIsDebut || overflowOtherAlive(track, cardPovId, "before-card");
                lowerAlive = !cardIsRetire || overflowOtherAlive(track, cardPovId, "after-card");
            } else {
                upperAlive = !cardIsDebut;
                lowerAlive = !cardIsRetire;
            }
        }

        const selfSpan =
            isSelf && card
                ? (track.columns.flatMap((c) => c.occupants).find((sp) => sp.perspective.id === cardPovId) ?? occupant)
                : occupant;
        const selfPovId = isSelf && card ? cardPovId : (occupant?.perspective.id ?? null);
        const isFocused = Boolean(
            focusPov && (track.isOverflow ? trackContainsPov(track, focusPov) : selfPovId === focusPov),
        );
        const isDimmed = Boolean(focusPov && !isFocused);

        let title = "";
        if (track.isOverflow && !isSelf) {
            const names = track.columns.map((c) => c.headerSpan.perspective.name).join(bt("text3"));
            title = bt("sharedTrack2", {n: track.columns.length, names});
        } else if (selfSpan) {
            const prefix = isDebut && isRetire ? bt("fromTo2") : isDebut ? bt("from5") : isRetire ? bt("to6") : "";
            title = `${prefix}${selfSpan.perspective.name} · ${formatSpanRange(selfSpan)}`;
        }

        return {
            track,
            x,
            occupant: selfSpan,
            isSelf,
            upperAlive,
            lowerAlive,
            isDebut,
            isRetire,
            isFocused,
            isDimmed,
            title,
        };
    });
});

const selfNode = computed(() => {
    if (props.mode !== "card" || !props.card || !props.card.perspectiveId) return null;
    const pid = props.card.perspectiveId;
    const slot = props.packing.slotByPovId.get(pid) ?? -1;
    if (slot < 0) return null;
    const tr = props.packing.tracks[slot];
    if (!tr) return null;
    const span = tr.columns.flatMap((c) => c.occupants).find((sp) => sp.perspective.id === pid);
    const hue = span?.perspective.hue ?? "var(--accent-main)";
    const focusPov = props.activeFocusPovId;
    const isFocused = Boolean(focusPov && focusPov === pid);
    const isDimmed = Boolean(focusPov ? !isFocused : props.isDimmed && !props.isSelected);
    return {
        x: slotCenterX(slot),
        hue,
        isOverflow: tr.isOverflow,
        isFocused,
        isDimmed,
    };
});

function onTrackEnter(rt: ResolvedTrack) {
    if (rt.track.isOverflow) {
        if (rt.isSelf && props.card?.perspectiveId) emit("hover-pov", props.card.perspectiveId);
        return;
    }
    const pid = rt.isSelf && props.card?.perspectiveId ? props.card.perspectiveId : (rt.occupant?.perspective.id ?? null);
    if (pid) emit("hover-pov", pid);
}

function onTrackClick(rt: ResolvedTrack) {
    if (rt.track.isOverflow) {
        if (rt.isSelf && props.card?.perspectiveId) emit("toggle-pov", props.card.perspectiveId);
        return;
    }
    const pid = rt.isSelf && props.card?.perspectiveId ? props.card.perspectiveId : (rt.occupant?.perspective.id ?? null);
    if (pid) emit("toggle-pov", pid);
}
</script>

<template>
    <div
        class="sbarg"
        :class="[`is-${mode}`, {'is-fade-bottom': fadeBottom}]"
        :style="{width: `${widthPx}px`, height: mode === 'gap' ? `${gapHeight ?? 10}px` : undefined}"
        data-ba-pov-rail
        @mouseleave="emit('hover-pov', null)"
    >
        <template v-for="rt in resolvedTracks" :key="rt.track.slotIndex">
            <div
                v-if="rt.occupant || rt.isSelf"
                class="sbarg-hit"
                :class="{
                    'is-focused': rt.isFocused,
                    'is-dimmed': rt.isDimmed,
                    'is-overflow': rt.track.isOverflow,
                    'is-endpoint': rt.isDebut || rt.isRetire,
                }"
                :style="{
                    left: `${rt.x - RAIL_PITCH / 2}px`,
                    width: `${RAIL_PITCH}px`,
                    '--pov-hue': rt.occupant?.perspective.hue ?? selfNode?.hue ?? 'var(--border-strong)',
                }"
                :data-rail-slot="rt.track.slotIndex"
                :data-rail-pov-id="rt.track.isOverflow ? (rt.isSelf ? card?.perspectiveId : undefined) : (rt.occupant?.perspective.id ?? card?.perspectiveId)"
                :title="rt.title || undefined"
                @mouseenter="onTrackEnter(rt)"
                @click.stop="onTrackClick(rt)"
            >
                <span
                    v-if="!rt.isSelf && rt.occupant"
                    class="sbarg-line"
                    :class="{'is-dashed': rt.track.isOverflow}"
                />
                <template v-else-if="rt.isSelf">
                    <span
                        v-if="rt.upperAlive"
                        class="sbarg-line is-upper"
                        :class="{'is-dashed': rt.track.isOverflow}"
                        :style="{height: `${nodeY}px`}"
                    />
                    <span
                        v-if="rt.lowerAlive"
                        class="sbarg-line is-lower"
                        :class="{'is-dashed': rt.track.isOverflow}"
                        :style="{top: `${nodeY}px`}"
                    />
                </template>
            </div>
        </template>

        <svg
            v-if="mode === 'card' && selfNode"
            class="sbarg-node-svg"
            :width="widthPx"
            :height="nodeY + 12"
            :viewBox="`0 0 ${widthPx} ${nodeY + 12}`"
            aria-hidden="true"
        >
            <circle
                v-if="isSelected"
                :cx="selfNode.x"
                :cy="nodeY"
                r="6.5"
                fill="none"
                stroke="var(--accent-main)"
                stroke-width="1.5"
                opacity="0.45"
            />
            <circle
                class="sbarg-dot"
                :class="{'is-dim': selfNode.isDimmed}"
                :cx="selfNode.x"
                :cy="nodeY"
                :r="isSelected || selfNode.isFocused ? 4.4 : 3.6"
                :fill="selfNode.isOverflow ? 'var(--bg-panel)' : selfNode.hue"
                :stroke="selfNode.isOverflow ? selfNode.hue : 'var(--sba-canvas, var(--panel-surface))'"
                :stroke-width="selfNode.isOverflow ? 1.75 : 1.5"
            />
        </svg>
    </div>
</template>

<style scoped>
.sbarg {
    position: relative;
    flex-shrink: 0;
    align-self: stretch;
    user-select: none;
}
.sbarg.is-fade-bottom {
    mask-image: linear-gradient(to bottom, currentColor 0%, currentColor 30%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, currentColor 0%, currentColor 30%, transparent 100%);
}
.sbarg-hit {
    position: absolute;
    top: 0;
    bottom: 0;
    cursor: pointer;
    z-index: 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbarg-hit.is-dimmed {
    opacity: 0.2;
}
.sbarg-line {
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: 1.5px;
    transform: translateX(-50%);
    background: color-mix(in srgb, var(--pov-hue) 52%, var(--border-color));
    transition:
        width var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
    pointer-events: none;
}
.sbarg-line.is-upper {
    bottom: auto;
}
.sbarg-line.is-lower {
    bottom: 0;
}
.sbarg-line.is-dashed {
    width: 0;
    background: transparent;
    border-left: 1.5px dashed var(--border-strong);
}
.sbarg-hit:hover .sbarg-line:not(.is-dashed),
.sbarg-hit.is-focused .sbarg-line:not(.is-dashed) {
    width: 2.5px;
    background: var(--pov-hue);
}
.sbarg-hit:hover .sbarg-line.is-dashed,
.sbarg-hit.is-focused .sbarg-line.is-dashed {
    border-left-color: var(--text-secondary);
}
.sbarg-node-svg {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
    overflow: visible;
    pointer-events: none;
    z-index: 3;
}
.sbarg-dot {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        r var(--motion-fast) var(--ease-layout);
}
.is-dim {
    opacity: 0.18;
}

@media (prefers-reduced-motion: reduce) {
    .sbarg-hit,
    .sbarg-line,
    .sbarg-dot {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }
}
</style>
