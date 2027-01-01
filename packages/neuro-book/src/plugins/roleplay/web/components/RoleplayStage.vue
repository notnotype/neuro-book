<script setup lang="ts">
import {Button, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {coverUrl} from "../../shared/contracts";
import type {CardCleaned, GameView, StageNode} from "../../shared/contracts";
import {sealOf} from "../prose";
import {useRoleplayText} from "../text";
import CheckCard from "./CheckCard.vue";
import CleanedMark from "./CleanedMark.vue";
import StageComposer from "./StageComposer.vue";
import StageProse from "./StageProse.vue";
import StageTurn from "./StageTurn.vue";
import WidgetSlot from "./WidgetSlot.vue";
import {widgetContext} from "../widgets";
import type {StageWidget} from "../widgets";
import type {RetryMode} from "../desk";
import "../roleplay.css";

/** 剧场（同名 .md）。 */
const props = withDefaults(defineProps<{
    game: GameView;
    nodes: readonly StageNode[];
    earlier?: number;
    streaming?: string;
    compose: string;
    as: "user" | "director";
    sending?: boolean;
    /** 失败与没有模型的原因，已翻成文字。 */
    failure?: string;
    problem?: string;
    /** 别的插件贡献的界面；这里只画放在舞台底部的。 */
    widgets?: readonly StageWidget[];
    /** 取这张卡清理掉了什么。 */
    cleaned?: () => Promise<CardCleaned | null>;
}>(), {cleaned: async () => null, widgets: () => [], earlier: 0, streaming: "", sending: false, failure: "", problem: ""});

const emit = defineEmits<{
    (e: "update:compose", value: string): void;
    (e: "update:as", value: "user" | "director"): void;
    (e: "send"): void;
    (e: "proceed"): void;
    (e: "stop"): void;
    (e: "turn", node: string): void;
    (e: "retry", node: string, hint: string, mode?: RetryMode): void;
    (e: "roll-check"): void;
    (e: "skip-check"): void;
    (e: "fork", node: string): void;
    (e: "pick", node: string, picked: boolean): void;
    (e: "rewrite", node: string, text: string): void;
    (e: "earlier"): void;
    (e: "shelf"): void;
    (e: "lore"): void;
    (e: "models"): void;
    (e: "clear-picks"): void;
    (e: "harvest"): void;
}>();

const text = useRoleplayText();
const scroller = ref<HTMLElement | null>(null);
const dock = ref<HTMLElement | null>(null);
const dockHeight = ref(140);
const stageHeight = ref(0);
/** 卡片面板至多占舞台的四成半：再高正文就没地方了。 */
const cardMax = computed(() => Math.max(160, Math.round(stageHeight.value * 0.45)));
const atEnd = ref(true);
const running = computed(() => props.game.run !== null);
const active = computed(() => props.game.lore.rows.filter((row) => row.state === "constant" || row.state === "pinned" || row.state === "key" || row.state === "project"));
const waiting = computed(() => !running.value && props.game.check !== null);
/** 走向不能动：主持在写，或停在一次检定上。 */
const held = computed(() => running.value || waiting.value);
/** 掷骰的按钮随卡片换掉：焦点先交给正文，不落到页面上。 */
function rollCheck(): void {
    emit("roll-check");
    scroller.value?.focus({preventScroll: true});
}
const words = computed(() => active.value.flatMap((row) => row.words));
const last = computed(() => props.nodes.at(-1) ?? null);
/** 末尾是玩家的话，没有人在写：上次没有得到回复。没有模型时执笔台已经说明了原因，再试也没有用。 */
const unanswered = computed(() => props.problem === "" && !held.value && last.value !== null && (last.value.kind === "user" || last.value.kind === "director"));
const speakerOf = (node: StageNode): string => (node.kind === "user" ? props.game.player.name : props.game.card.name);

const FOLLOW_PX = 80;
function onScroll(): void {
    const at = scroller.value;
    if (at !== null) atEnd.value = at.scrollHeight - at.scrollTop - at.clientHeight < FOLLOW_PX;
}
function toEnd(): void {
    const at = scroller.value;
    if (at !== null) at.scrollTop = at.scrollHeight;
    atEnd.value = true;
}

/**
 * ← → 翻末尾那一段的版本：焦点在正文里，或执笔台还空着时。只翻已有的，不发请求；写着字、在别的控件里时方向键照旧归它们。
 */
function onKey(event: KeyboardEvent): void {
    if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || held.value) return;
    const target = event.target as HTMLElement;
    const box = target.closest("textarea, input");
    if (box !== null ? props.compose !== "" || box.closest("[data-rp-composer]") === null : target.closest("[data-rp-composer]") !== null) return;
    const to = event.key === "ArrowLeft" ? last.value?.previous : last.value?.next;
    if (to === null || to === undefined) return;
    event.preventDefault();
    emit("turn", to);
}
/** 翻到头时刚按的按钮停用、焦点丢掉：交给正文，方向键接着能用。 */
watch(() => last.value?.id, () => void nextTick(() => {
    const at = document.activeElement;
    if (at instanceof HTMLButtonElement && at.disabled && scroller.value?.contains(at) === true) scroller.value.focus({preventScroll: true});
}));

watch([() => props.game.id, () => last.value?.id], ([game, end], [previousGame, previousEnd]) => {
    if (game !== previousGame || end !== previousEnd) void nextTick(toEnd);
});
watch([() => props.streaming, running, waiting, () => props.game.run?.check ?? null, () => props.failure], () => {
    if (atEnd.value) void nextTick(toEnd);
});
/** 前面接上更早的段时，按长出来的高度把滚动位置往下挪，眼前的字不动。 */
watch(() => props.nodes[0]?.id, (first, before) => {
    const at = scroller.value;
    if (at === null || before === undefined || !props.nodes.some((node) => node.id === before)) return;
    const height = at.scrollHeight;
    const top = at.scrollTop;
    void nextTick(() => (at.scrollTop = top + at.scrollHeight - height));
}, {flush: "pre"});

let observer: ResizeObserver | null = null;
onMounted(() => {
    toEnd();
    observer = new ResizeObserver(() => {
        dockHeight.value = dock.value?.offsetHeight ?? 140;
        stageHeight.value = scroller.value?.clientHeight ?? 0;
        if (atEnd.value) void nextTick(toEnd);
    });
    if (dock.value !== null) observer.observe(dock.value);
    if (scroller.value !== null) observer.observe(scroller.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <div class="rp-stage" data-rp-stage @keydown="onKey">
        <header v-if="$slots['scene-actions']" class="rp-stage__bar" data-rp-stage-bar>
            <slot name="scene-actions" />
        </header>
        <div ref="scroller" class="rp-stage__scroll" tabindex="-1" @scroll.passive="onScroll">
            <div class="rp-stage__column" :style="{paddingBottom: `${dockHeight + 40}px`}">
                <header class="rp-title">
                    <img v-if="game.card.cover" class="rp-title__cover" :src="coverUrl(game.card.id)" alt="">
                    <span v-else class="rp-title__cover is-seal" aria-hidden="true">{{ sealOf(game.card.name) }}</span>
                    <h1 class="rp-title__name">{{ game.card.name }}</h1>
                    <div class="rp-title__meta">
                        <span>{{ game.name }}</span>
                        <span v-if="game.card.removed > 0"><CleanedMark :count="game.card.removed" :load="cleaned" /></span>
                        <span data-rp-experimental>{{ text("common.experimental") }}</span>
                        <span><button type="button" class="rp-title__change nb-ui-focus-ring" data-rp-change-card @click="emit('shelf')">{{ text("stage.changeCard") }}</button></span>
                    </div>
                    <span class="rp-title__rule" aria-hidden="true" />
                </header>
                <button v-if="earlier > 0" type="button" class="rp-stage__earlier nb-ui-focus-ring" data-rp-earlier @click="emit('earlier')">{{ text("stage.earlier", {count: earlier}) }}</button>
                <p v-if="nodes.length === 0 && !running" class="rp-stage__blank">{{ text("stage.blank") }}</p>
                <StageTurn
                    v-for="node in nodes"
                    :key="`after:${node.parent}`"
                    :node="node"
                    :speaker="speakerOf(node)"
                    :words="node.kind === 'director' ? [] : words"
                    :here="node.id === game.head"
                    :locked="held"
                    :off="game.rules.off"
                    @turn="(id: string) => emit('turn', id)"
                    @retry="(hint: string, mode?: RetryMode) => emit('retry', node.id, hint, mode)"
                    @fork="emit('fork', node.id)"
                    @pick="(picked: boolean) => emit('pick', node.id, picked)"
                    @rewrite="(value: string) => emit('rewrite', node.id, value)"
                    @lore="emit('lore')"
                />
                <CheckCard v-if="waiting && game.check !== null" :check="game.check" :busy="sending" :problem="problem" @roll="rollCheck" @skip="emit('skip-check')" />
                <article v-if="running" class="rp-writing" data-rp-writing>
                    <CheckCard v-if="game.run !== null && game.run.check !== null" :check="game.run.check" :roll="game.run.check.roll" />
                    <header class="rp-writing__head"><span class="rp-writing__dot" aria-hidden="true" /><span role="status">{{ game.run?.folding ? text("stage.folding") : game.run?.simulating ? text("stage.simulating") : text("stage.writing") }}</span></header>
                    <StageProse v-if="streaming !== ''" :text="streaming" :off="game.rules.off" />
                </article>
                <div v-else-if="!waiting && (failure !== '' || unanswered)" class="rp-stage__failed" :role="failure === '' ? 'status' : 'alert'" data-rp-failure>
                    <span>{{ failure === "" ? text("stage.waiting") : text("stage.failed", {reason: failure}) }}</span>
                    <Button size="sm" variant="secondary" data-rp-again @click="emit('proceed')">{{ text("stage.tryAgain") }}</Button>
                </div>
            </div>
        </div>
        <OverlayScrollbar :target="scroller" />
        <div class="rp-stage__veil" :style="{height: `${dockHeight + 36}px`}" aria-hidden="true" />
        <div ref="dock" class="rp-stage__dock">
            <Transition name="rp-rise">
                <Button v-if="!atEnd" class="rp-stage__latest" size="xs" variant="secondary" icon-class="i-lucide-arrow-down" @click="toEnd">{{ text("stage.toLatest") }}</Button>
            </Transition>
            <Transition name="rp-rise">
                <div v-if="game.picks > 0" class="rp-picks nb-surface-glass-subtle" data-rp-picks>
                    <span class="i-lucide-bookmark rp-picks__icon" aria-hidden="true" />
                    <span class="rp-picks__count">{{ text("composer.picks", {count: game.picks}) }}</span>
                    <Button size="xs" variant="ghost" @click="emit('clear-picks')">{{ text("composer.clear") }}</Button>
                    <Button size="xs" variant="accent" data-rp-harvest @click="emit('harvest')">{{ text("composer.preview") }}</Button>
                </div>
            </Transition>
            <WidgetSlot v-for="widget in widgets.filter((item) => item.placement === 'stage')" :key="widget.id" :widget="widget" :context="widgetContext(game)" />
            <slot name="card" :max-height="cardMax" />
            <StageComposer
                :model-value="compose"
                :as="as"
                :player="game.player.name"
                :lore-count="active.length"
                :lore-chars="game.lore.chars"
                :running="running"
                :waiting="waiting"
                :sending="sending"
                :problem="problem"
                :local-dice="!game.rules.off.includes('dice')"
                @update:model-value="(value: string) => emit('update:compose', value)"
                @update:as="(value: 'user' | 'director') => emit('update:as', value)"
                @send="emit('send')"
                @proceed="emit('proceed')"
                @stop="emit('stop')"
                @lore="emit('lore')"
                @models="emit('models')"
            />
        </div>
    </div>
</template>

<style scoped>
.rp-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--paper-surface);
    container: rp-stage / inline-size;
}

.rp-stage__bar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    min-height: 40px;
    padding: 6px 12px 0;
    z-index: 2;
}

.rp-stage::before {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 1;
    height: 22px;
    background: linear-gradient(to bottom, var(--paper-surface), transparent);
    pointer-events: none;
    content: "";
}

.rp-stage__scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden auto;
    outline: none;
    scrollbar-width: none;
}

.rp-stage__column {
    display: flex;
    flex-direction: column;
    gap: 24px;
    max-width: calc(36 * 16px + 48px);
    margin: 0 auto;
    padding: 28px 24px 0;
}

.rp-title {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-bottom: 14px;
    text-align: center;
}

.rp-title__cover {
    width: 44px;
    height: 44px;
    border: var(--border-w) solid var(--divider);
    border-radius: calc(var(--radius-panel) - 1px);
    object-fit: cover;
}

.rp-title__cover.is-seal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-sidebar);
    box-shadow: var(--elevation-raised);
    font-family: var(--rp-font-prose);
    font-size: 22px;
    color: var(--accent-text);
}

.rp-title__name {
    margin: 10px 0 0;
    font-family: var(--rp-font-prose);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0.04em;
    overflow-wrap: anywhere;
}

.rp-title__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    margin-top: 6px;
    font-size: var(--text-xs);
    line-height: 24px;
    color: var(--text-muted);
}

.rp-title__meta > * {
    display: inline-flex;
    align-items: center;
}

.rp-title__meta > * + *::before {
    display: inline-block;
    width: 1px;
    height: 11px;
    margin: 0 10px;
    background: var(--border-strong);
    content: "";
}

.rp-title__change {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    padding: 0 6px;
    border-radius: var(--radius-inline);
    color: var(--accent-text);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-title__change:hover {
    background: var(--accent-bg);
}

.rp-title__rule {
    width: 64px;
    height: 1px;
    margin-top: 18px;
    background: var(--border-strong);
}

.rp-stage__earlier {
    align-self: center;
    height: 28px;
    padding: 0 12px;
    border-radius: var(--radius-button-sm);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-stage__earlier:hover {
    background: var(--bg-hover);
}

.rp-stage__blank {
    margin: 24px 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
    text-align: center;
}

.rp-writing {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.rp-writing__head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-writing__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent-main);
    animation: rp-breathe 1.6s var(--ease-loop) infinite;
}

.rp-stage__failed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.rp-stage__failed[role="alert"] {
    color: var(--status-danger);
}

.rp-stage__veil {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 1;
    background: linear-gradient(
        to top,
        var(--paper-surface) 58%,
        color-mix(in srgb, var(--paper-surface) 92%, transparent) 72%,
        color-mix(in srgb, var(--paper-surface) 64%, transparent) 84%,
        transparent 100%
    );
    pointer-events: none;
}

.rp-stage__dock {
    position: absolute;
    bottom: 0;
    left: 50%;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(100%, 636px);
    padding: 0 12px 16px;
    transform: translateX(-50%);
}

.rp-stage__latest {
    align-self: center;
    background: var(--bg-panel);
    box-shadow: var(--shadow-float);
}

.rp-picks {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 6px 0 12px;
    border-radius: var(--radius-panel);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-picks__icon {
    width: 13px;
    height: 13px;
}

.rp-picks__count {
    margin-right: auto;
    font-variant-numeric: tabular-nums;
}

.rp-rise-enter-active,
.rp-rise-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.rp-rise-enter-from,
.rp-rise-leave-to {
    opacity: 0;
    transform: translateY(6px);
}

@keyframes rp-breathe {
    50% {
        opacity: 0.3;
    }
}

@media (prefers-reduced-motion: reduce) {
    .rp-writing__dot {
        animation: none;
    }
}

@container rp-stage (max-width: 560px) {
    .rp-stage__column {
        gap: 20px;
        padding: 20px 16px 0;
    }

    .rp-stage__dock {
        padding: 0 8px 8px;
    }
}
</style>
