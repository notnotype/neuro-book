<script setup lang="ts">
/**
 * 第 24 轮因果网图的引用节点（w00039 t54 第六段）：不画成整条线的连接（回溯、跨世界线的前因、跨 12 列以上的前因）在它所属那一拍旁边
 * 画的一个小块，写清楚那一头是什么、在哪、多远、为什么接到这里，不点开也看得懂。和卡片一眼分得清：没有标签圆点、没有投影、虚线边
 * （回溯是实线边）、字小一档。
 *
 * 尺寸由宿主按 `story-beat-graph.ts` 的 `REF_NODE` 与 `refNodeHeight` 给（elkjs 要先知道节点尺寸），这里的行高与它一致。单条的
 * 两行（第三行是“为什么”）；几条合成的上面一行写几条，下面一条一行，最多三条，多了写“另 N 条”。每条是一个能点的行：点了跳过去，
 * 悬停发 `peek`（宿主弹对方那一拍的预览）。引用节点不进 Tab 顺序（画布在 Tab 顺序里只占一站），键盘从“这一拍”页签到达。
 */
import {computed} from "vue";

import {REF_NODE, type BeatRefKind} from "../../beats/story-beat-graph";
import {bt} from "../../beats/beat-text";

export interface RefItemView {
    readonly beatId: string;
    /** 对方那一拍的一句话；回溯时是“回溯到「…」”。 */
    readonly text: string;
    /** 在哪、多远、写没写：宿主拼好的一行。 */
    readonly meta: string;
    /** 这条前因的“为什么”（第三行，引号括起）。 */
    readonly note?: string;
    /** 不是“为什么”的第三行（“回溯自”写这条线自己几拍），不加引号。和 `note` 只给一个。 */
    readonly sub?: string;
}

const props = withDefaults(
    defineProps<{
        kind: BeatRefKind;
        horizontal: boolean;
        items: readonly RefItemView[];
        /** 对方在先后轴上更早（箭头朝回指），否则朝前指。回溯与跨世界线不画箭头，画世界线图标。 */
        earlier?: boolean;
        /** 几条合成的：上面那一行（“前因 3 条”）。 */
        head?: string;
        lit?: boolean;
        dimmed?: boolean;
        open?: boolean;
    }>(),
    {earlier: true, head: "", lit: false, dimmed: false, open: false},
);

const emit = defineEmits<{
    /** 点了一条（`more` 是“另 N 条”那一行：宿主列出全部）。 */
    (event: "activate", beatId: string | null, ev: MouseEvent): void;
    (event: "peek", beatId: string | null, el: HTMLElement | null): void;
}>();

const isFork = computed(() => props.kind === "fork-to" || props.kind === "fork-from");
const merged = computed(() => !isFork.value && props.items.length > 1);
const shown = computed(() => (merged.value ? props.items.slice(0, REF_NODE.maxItems) : props.items.slice(0, 1)));
const hidden = computed(() => props.items.length - shown.value.length);
const arrow = computed(() => {
    if (isFork.value || props.kind === "cross") return "i-lucide-git-branch";
    if (props.horizontal) return props.earlier ? "i-lucide-arrow-left" : "i-lucide-arrow-right";
    return props.earlier ? "i-lucide-arrow-up" : "i-lucide-arrow-down";
});
const sizeVars = computed(() => ({
    "--bnr-pad": `${REF_NODE.pad}px`,
    "--bnr-line1": `${REF_NODE.line1}px`,
    "--bnr-line2": `${REF_NODE.line2}px`,
    "--bnr-why": `${REF_NODE.why}px`,
    "--bnr-item": `${REF_NODE.item}px`,
    "--bnr-head": `${REF_NODE.head}px`,
}));

function label(item: RefItemView): string {
    return [item.text, item.meta, item.sub ?? "", item.note ? bt("why", {text: item.note}) : ""].filter(Boolean).join(bt("text10"));
}

function onKeydown(ev: KeyboardEvent, beatId: string | null) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    emit("activate", beatId, ev as unknown as MouseEvent);
}
</script>

<template>
    <div
        class="bnr"
        :class="[`is-${props.kind}`, {'is-merged': merged, 'is-lit': props.lit, 'is-dimmed': props.dimmed, 'is-open': props.open}]"
        :style="sizeVars"
        role="group"
        :aria-label="merged ? props.head : label(props.items[0]!)"
    >
        <div v-if="merged" class="bnr-head">
            <span class="bnr-ico" :class="arrow" aria-hidden="true" />
            <span class="bnr-head-text">{{ props.head }}</span>
        </div>
        <div
            v-for="item in shown"
            :key="item.beatId"
            class="bnr-item"
            role="button"
            tabindex="-1"
            :aria-label="label(item)"
            :data-ref-item="item.beatId"
            @click.stop="emit('activate', item.beatId, $event)"
            @keydown="onKeydown($event, item.beatId)"
            @mouseenter="emit('peek', item.beatId, $event.currentTarget as HTMLElement)"
            @mouseleave="emit('peek', null, null)"
        >
            <template v-if="merged">
                <span class="bnr-line is-compact">
                    <span class="bnr-text">{{ item.text }}</span>
                    <span class="bnr-meta-inline">{{ item.meta }}</span>
                </span>
            </template>
            <template v-else>
                <span class="bnr-line">
                    <span v-if="!props.horizontal || props.earlier || isFork || props.kind === 'cross'" class="bnr-ico" :class="arrow" aria-hidden="true" />
                    <span class="bnr-text">{{ item.text }}</span>
                    <span v-if="props.horizontal && !props.earlier && !isFork && props.kind !== 'cross'" class="bnr-ico" :class="arrow" aria-hidden="true" />
                </span>
                <span class="bnr-meta">{{ item.meta }}</span>
                <span v-if="item.note" class="bnr-why">“{{ item.note }}”</span>
                <span v-else-if="item.sub" class="bnr-why is-sub">{{ item.sub }}</span>
            </template>
        </div>
        <div v-if="hidden > 0" class="bnr-more" role="button" tabindex="-1" data-ref-more @click.stop="emit('activate', null, $event)">{{ bt("more", {hidden}) }}</div>
    </div>
</template>

<style scoped>
/* 外框：浅底、虚线边、没有标签圆点与投影（卡片有），字小一档；回溯是实线边 */
.bnr {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    padding: var(--bnr-pad) 0;
    border-radius: var(--radius-control);
    border: var(--border-w) dashed color-mix(in srgb, var(--text-muted) 55%, transparent);
    background: color-mix(in srgb, var(--bg-panel) 72%, var(--bg-subtle));
    color: var(--text-secondary);
    overflow: hidden;
    user-select: none;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.bnr.is-fork-to,
.bnr.is-fork-from {
    border-style: solid;
    border-color: var(--border-strong);
}

.bnr:hover,
.bnr.is-open {
    border-color: var(--border-strong);
    background: var(--bg-panel);
}

/* 选中了这一头或那一头：和点亮的行同一个淡强调色 */
.bnr.is-lit {
    border-style: solid;
    border-color: color-mix(in srgb, var(--accent-main) 70%, transparent);
    background: var(--bg-panel);
}

.bnr.is-dimmed {
    opacity: 0.22;
}

.bnr-head {
    display: flex;
    align-items: center;
    gap: 5px;
    height: var(--bnr-head);
    padding: 0 9px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 一条：能点的一行，悬停加深底色；单条时就是整块 */
.bnr-item {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    padding: 0 9px;
    cursor: pointer;
    outline: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bnr:not(.is-merged) .bnr-item {
    flex: 1 1 auto;
}

.bnr.is-merged .bnr-item {
    flex: none;
    height: var(--bnr-item);
}

.bnr-item:hover,
.bnr-item:focus-visible {
    background: color-mix(in srgb, var(--bg-hover) 80%, transparent);
}

.bnr-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: var(--bnr-line1);
}

.bnr-line.is-compact {
    height: var(--bnr-item);
    gap: 6px;
}

.bnr-ico {
    flex: none;
    width: 11px;
    height: 11px;
    color: var(--text-muted);
}

.bnr-text {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.bnr-meta,
.bnr-meta-inline,
.bnr-more {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: var(--bnr-line2);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnr-meta-inline {
    flex: 0 10 auto;
}

.bnr-why {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: var(--bnr-why);
    color: var(--text-secondary);
}

.bnr-why.is-sub {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnr-more {
    padding: 0 9px;
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.bnr-more:hover {
    color: var(--text-main);
}

@media (prefers-reduced-motion: reduce) {
    .bnr,
    .bnr-item,
    .bnr-more {
        transition: none;
    }
}
</style>
