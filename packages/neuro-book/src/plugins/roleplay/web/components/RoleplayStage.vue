<script setup lang="ts">
import {Button, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {coverUrl} from "../../shared/contracts";
import type {GameView, StageNode} from "../../shared/contracts";
import {sealOf} from "../prose";
import {useRoleplayText} from "../text";
import StageComposer from "./StageComposer.vue";
import StageProse from "./StageProse.vue";
import StageTurn from "./StageTurn.vue";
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
}>(), {earlier: 0, streaming: "", sending: false, failure: "", problem: ""});

const emit = defineEmits<{
    (e: "update:compose", value: string): void;
    (e: "update:as", value: "user" | "director"): void;
    (e: "send"): void;
    (e: "proceed"): void;
    (e: "stop"): void;
    (e: "turn", node: string): void;
    (e: "retry", node: string): void;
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
const atEnd = ref(true);
const running = computed(() => props.game.run !== null);
const active = computed(() => props.game.lore.rows.filter((row) => row.state === "constant" || row.state === "pinned" || row.state === "key" || row.state === "project"));
const words = computed(() => active.value.flatMap((row) => row.words));
const last = computed(() => props.nodes.at(-1) ?? null);
/** 末尾是玩家的话，没有人在写：上次没有得到回复。 */
const unanswered = computed(() => !running.value && last.value !== null && (last.value.kind === "user" || last.value.kind === "director"));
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

watch([() => props.game.id, () => last.value?.id], ([game, end], [previousGame, previousEnd]) => {
    if (game !== previousGame || end !== previousEnd) void nextTick(toEnd);
});
watch([() => props.streaming, running, () => props.failure], () => {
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
        if (atEnd.value) void nextTick(toEnd);
    });
    if (dock.value !== null) observer.observe(dock.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <div class="rp-stage" data-rp-stage>
        <div ref="scroller" class="rp-stage__scroll" tabindex="-1" @scroll.passive="onScroll">
            <div class="rp-stage__column" :style="{paddingBottom: `${dockHeight + 40}px`}">
                <header class="rp-title">
                    <img v-if="game.card.cover" class="rp-title__cover" :src="coverUrl(game.card.id)" alt="">
                    <span v-else class="rp-title__cover is-seal" aria-hidden="true">{{ sealOf(game.card.name) }}</span>
                    <h1 class="rp-title__name">{{ game.card.name }}</h1>
                    <div class="rp-title__meta">
                        <span>{{ game.name }}</span>
                        <span v-if="game.card.removed > 0">{{ text("stage.cleaned", {count: game.card.removed}) }}</span>
                        <span data-rp-experimental>{{ text("common.experimental") }}</span>
                        <button type="button" class="rp-title__change nb-ui-focus-ring" data-rp-change-card @click="emit('shelf')">{{ text("stage.changeCard") }}</button>
                    </div>
                    <span class="rp-title__rule" aria-hidden="true" />
                </header>
                <button v-if="earlier > 0" type="button" class="rp-stage__earlier nb-ui-focus-ring" data-rp-earlier @click="emit('earlier')">{{ text("stage.earlier", {count: earlier}) }}</button>
                <p v-if="nodes.length === 0 && !running" class="rp-stage__blank">{{ text("stage.blank") }}</p>
                <StageTurn
                    v-for="node in nodes"
                    :key="node.id"
                    :node="node"
                    :speaker="speakerOf(node)"
                    :words="node.kind === 'director' ? [] : words"
                    :here="node.id === game.head"
                    :locked="running"
                    @turn="(id: string) => emit('turn', id)"
                    @retry="emit('retry', node.id)"
                    @fork="emit('fork', node.id)"
                    @pick="(picked: boolean) => emit('pick', node.id, picked)"
                    @rewrite="(value: string) => emit('rewrite', node.id, value)"
                />
                <article v-if="running" class="rp-writing" data-rp-writing>
                    <header class="rp-writing__head"><span class="rp-writing__dot" aria-hidden="true" /><span role="status">{{ game.run?.folding ? text("stage.folding") : text("stage.writing") }}</span></header>
                    <StageProse v-if="streaming !== ''" :text="streaming" />
                </article>
                <div v-else-if="failure !== '' || unanswered" class="rp-stage__failed" :role="failure === '' ? 'status' : 'alert'" data-rp-failure>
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
            <StageComposer
                :model-value="compose"
                :as="as"
                :player="game.player.name"
                :lore-count="active.length"
                :lore-chars="game.lore.chars"
                :running="running"
                :sending="sending"
                :problem="problem"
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
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--paper-surface);
    container: rp-stage / inline-size;
}

.rp-stage__scroll {
    height: 100%;
    overflow: hidden auto;
    outline: none;
    scrollbar-width: none;
}

.rp-stage__column {
    display: flex;
    flex-direction: column;
    gap: 30px;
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
    border: var(--border-w) solid var(--border-color);
    border-radius: 10px;
    object-fit: cover;
}

.rp-title__cover.is-seal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-panel);
    font-family: var(--rp-font-prose);
    font-size: 22px;
    color: var(--accent-text);
}

.rp-title__name {
    margin: 12px 0 0;
    font-family: var(--rp-font-prose);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
}

.rp-title__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    margin-top: 6px;
    font-size: var(--text-xs);
    line-height: 22px;
    color: var(--text-muted);
}

.rp-title__meta > * + *::before {
    display: inline-block;
    width: 1px;
    height: 10px;
    margin: 0 10px;
    background: var(--border-color);
    content: "";
}

.rp-title__change {
    border-radius: var(--radius-inline);
    color: var(--accent-text);
}

.rp-title__change:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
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
    background: linear-gradient(to top, var(--paper-surface) 72%, transparent);
    pointer-events: none;
}

.rp-stage__dock {
    position: absolute;
    bottom: 0;
    left: 50%;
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
    border-radius: 12px;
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
        gap: 24px;
        padding: 20px 16px 0;
    }

    .rp-stage__dock {
        padding: 0 8px 8px;
    }
}
</style>
