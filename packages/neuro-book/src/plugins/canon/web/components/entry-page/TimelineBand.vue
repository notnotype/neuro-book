<script setup lang="ts">
/**
 * 时光书签带（同名 .md）：条目页页头里一排横向滚动的位置，每个节点是这个条目变过的一章，点了把整页换到那一章末尾。节点由宿主按
 * `timeline-band.ts` 算好给；本组件只管滚动、居中、键盘与卷次快跳。受控：选着哪一处由宿主给，点了发出新值。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import {activeNode} from "./timeline-band";
import type {BandNode, BandVolume} from "./timeline-band";

const props = withDefaults(defineProps<{
    nodes: readonly BandNode[];
    /** 卷次快跳；空时不出。 */
    volumes?: readonly BandVolume[];
    /** 此刻选着的位置（`positionValue` 的写法）。 */
    modelValue: string;
    /** 位置现在不能换的原因（有没提交的主文字）：节点不可点、悬停写它。默认空（能换）。 */
    locked?: string;
    /** 双章对比的基准（`positionValue` 的写法）：给了时 `modelValue` 是对照，两处都标出来，点一处由宿主决定移哪个。默认没有。 */
    base?: string | null;
}>(), {volumes: () => [], locked: "", base: null});

const emit = defineEmits<{
    (event: "update:modelValue", value: string): void;
}>();

defineSlots<{
    /** 第一行右端（“档案活页 | 双章对比”）。 */
    end?(): unknown;
}>();

const text = useCanonText();
const active = computed(() => activeNode(props.nodes, props.modelValue));
const comparing = computed(() => props.base !== null);
const baseIndex = computed(() => (props.base === null ? -1 : activeNode(props.nodes, props.base)));
/** 对比时方向键只挪焦点（回车才移锚）：键盘停过的那个节点；没挪过时是对照。 */
const roving = shallowRef<number | null>(null);
watch([comparing, () => props.nodes], () => {
    roving.value = null;
});
/** 键盘停在哪个节点（roving tabindex）：选着的那个，没有时第一个。 */
const focusIndex = computed(() => (comparing.value && roving.value !== null ? roving.value : active.value >= 0 ? active.value : 0));
const changeTotal = computed(() => props.nodes.reduce((sum, node) => sum + (node.planned ? 0 : node.count), 0));
/** 卷次快跳里高亮的一卷：选着的节点所在的那一卷。 */
const activeVolume = computed(() => props.nodes[active.value]?.volume ?? -1);

const scroller = ref<HTMLElement | null>(null);
/** 两头还有没露出来的节点：那一头画羽化、步进按钮可用。 */
const edges = shallowRef({back: false, forward: false});
const measureEdges = (): void => {
    const element = scroller.value;
    if (element === null) return;
    const back = element.scrollLeft > 1;
    const forward = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    if (back !== edges.value.back || forward !== edges.value.forward) edges.value = {back, forward};
};

const reducedMotion = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
/**
 * 把一个节点滚到中间。不用 `scrollIntoView`：它会连带滚动编辑区（设计语言坑 11）。首次挂上直接到位（首次显示不播入场），之后平滑滚动；
 * 减弱动效时直接到位。
 */
const centre = (index: number, smooth: boolean): void => {
    const element = scroller.value;
    const node = element?.querySelector<HTMLElement>(`[data-band-index="${String(index)}"]`);
    if (element === null || element === undefined || node === null || node === undefined) return;
    const left = node.offsetLeft + node.offsetWidth / 2 - element.clientWidth / 2;
    element.scrollTo({left: Math.max(0, left), behavior: smooth && !reducedMotion() ? "smooth" : "instant"});
};

let sizes: ResizeObserver | null = null;
onMounted(() => {
    centre(active.value, false);
    measureEdges();
    if (typeof ResizeObserver === "undefined" || scroller.value === null) return;
    sizes = new ResizeObserver(measureEdges);
    sizes.observe(scroller.value);
});
onBeforeUnmount(() => sizes?.disconnect());
// 换了选着的一处（点节点、方向键、页头的“在看”）：滚到中间。节点增减（拨“算上计划”）以后同样重新居中、量两头。
watch([active, () => props.nodes.length], async ([index]) => {
    await nextTick();
    if (index >= 0) centre(index, true);
    measureEdges();
});

/** 一个节点在带子上的样子：对比时两锚之间是一段连着的线，锚各有各的颜色。 */
const nodeState = (index: number): Record<string, boolean> => {
    if (!comparing.value) return {"timeline-band__node--active": index === active.value, "timeline-band__node--past": active.value >= 0 && index < active.value};
    return {
        "timeline-band__node--active": index === active.value,
        "timeline-band__node--base": index === baseIndex.value,
        "timeline-band__node--past": index > baseIndex.value && index < active.value,
    };
};

/** 选着的就是这个节点（选着那一章的开头也算）时不发：点一下不把开头换成末尾。 */
const pick = (index: number): void => {
    const node = props.nodes[index];
    if (props.locked !== "" || node === undefined || index === active.value) return;
    emit("update:modelValue", node.value);
};

/** 方向键、Home、End 在节点之间移，移到哪就选哪（单选组的惯例）。 */
const onKeydown = (event: KeyboardEvent): void => {
    if (props.locked !== "" || props.nodes.length === 0) return;
    const from = focusIndex.value;
    const to = event.key === "ArrowRight" || event.key === "ArrowDown" ? Math.min(props.nodes.length - 1, from + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? Math.max(0, from - 1)
        : event.key === "Home" ? 0
        : event.key === "End" ? props.nodes.length - 1
        : null;
    if (to === null) return;
    event.preventDefault();
    if (comparing.value) roving.value = to;
    else pick(to);
    void nextTick(() => scroller.value?.querySelector<HTMLElement>(`[data-band-index="${String(to)}"]`)?.focus({preventScroll: true}));
};

/** 竖着滚滚轮时带子横着走；带子已经到头、或放得下不用滚时把滚轮还给编辑区。 */
const onWheel = (event: WheelEvent): void => {
    const element = scroller.value;
    if (element === null || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const before = element.scrollLeft;
    element.scrollLeft = before + event.deltaY;
    if (element.scrollLeft !== before) event.preventDefault();
};

/** 两头的步进按钮：滚过大半屏，不换选着的一处。 */
const step = (direction: -1 | 1): void => {
    const element = scroller.value;
    if (element === null) return;
    element.scrollBy({left: direction * element.clientWidth * 0.7, behavior: reducedMotion() ? "instant" : "smooth"});
};

/** 卷次快跳：把这一卷的第一个节点滚到中间，不换选着的一处。 */
const jump = (volume: BandVolume): void => {
    const index = props.nodes.findIndex((node) => node.value === volume.first);
    if (index >= 0) centre(index, true);
};

const countText = (node: BandNode): string => (node.planned ? text("band.planned") : node.count > 0 ? text("band.count", {count: node.count}) : "");
const anchorName = (index: number): string => (!comparing.value ? "" : index === baseIndex.value ? text("compare.base") : index === active.value ? text("compare.target") : "");
const nodeName = (node: BandNode, index: number): string => [anchorName(index), node.label, countText(node), node.note].filter((part) => part !== "").join("，");
</script>

<template>
    <section class="timeline-band" :aria-label="text('band.label')" data-timeline-band>
        <div class="timeline-band__head">
            <span class="timeline-band__title">{{ text("band.label") }}</span>
            <div v-if="props.volumes.length > 0" class="flex flex-wrap items-center gap-1" data-band-volumes>
                <button
                    v-for="(volume, index) in props.volumes"
                    :key="volume.first"
                    type="button"
                    class="timeline-band__volume nb-ui-focus-ring-offset"
                    :class="index === activeVolume ? 'timeline-band__volume--active' : ''"
                    :data-band-volume="index"
                    @click="jump(volume)"
                >
                    {{ volume.title }}
                </button>
            </div>
            <span v-if="comparing && baseIndex >= 0 && active >= 0" class="timeline-band__meta" data-band-span>{{ text("compare.span", {from: props.nodes[baseIndex]!.label, to: props.nodes[active]!.label}) }}</span>
            <span v-else class="timeline-band__meta" data-band-total>{{ text("band.total", {count: changeTotal}) }}</span>
            <div v-if="$slots.end" class="ml-auto"><slot name="end" /></div>
        </div>
        <div class="timeline-band__rail">
            <IconButton size="sm" icon-class="i-lucide-chevron-left" :disabled="!edges.back" :aria-label="text('band.back')" :title="text('band.back')" data-band-back @click="step(-1)" />
            <div class="timeline-band__viewport" :data-fade-back="edges.back ? '' : undefined" :data-fade-forward="edges.forward ? '' : undefined">
                <div ref="scroller" class="timeline-band__track" :role="comparing ? 'group' : 'radiogroup'" :aria-label="text('band.label')" :aria-disabled="props.locked === '' ? undefined : 'true'" @wheel="onWheel" @scroll.passive="measureEdges" @keydown="onKeydown">
                    <TransitionGroup tag="div" name="timeline-band-node" class="timeline-band__row">
                        <button
                            v-for="(node, index) in props.nodes"
                            :key="node.value"
                            type="button"
                            :role="comparing ? undefined : 'radio'"
                            class="timeline-band__node nb-ui-focus-ring-offset"
                            :class="[nodeState(index), node.planned ? 'timeline-band__node--planned' : '']"
                            :aria-checked="comparing ? undefined : index === active ? 'true' : 'false'"
                            :aria-pressed="comparing ? (index === active || index === baseIndex ? 'true' : 'false') : undefined"
                            :data-band-anchor="!comparing ? undefined : index === baseIndex ? 'base' : index === active ? 'target' : undefined"
                            :aria-label="nodeName(node, index)"
                            :tabindex="index === focusIndex ? 0 : -1"
                            :disabled="props.locked !== ''"
                            :title="props.locked === '' ? (node.note === '' ? undefined : node.note) : props.locked"
                            :data-band-index="index"
                            :data-band-value="node.value"
                            @click="pick(index)"
                        >
                            <span class="timeline-band__count" aria-hidden="true">{{ countText(node) }}</span>
                            <span class="timeline-band__bead-slot" aria-hidden="true"><span class="timeline-band__bead" /></span>
                            <span class="timeline-band__label" aria-hidden="true">{{ node.label }}</span>
                            <span class="timeline-band__note" aria-hidden="true">{{ node.note }}</span>
                        </button>
                    </TransitionGroup>
                </div>
            </div>
            <IconButton size="sm" icon-class="i-lucide-chevron-right" :disabled="!edges.forward" :aria-label="text('band.forward')" :title="text('band.forward')" data-band-forward @click="step(1)" />
        </div>
    </section>
</template>

<style scoped>
/*
 * 带子压在页头的面上（层级轴，不另起一层面）：上面一条发丝线与身份栏分开，不画框。节点等宽、四行定高（条数、珠子、章、一句话），
 * 没有的那一行照样留着，一排节点一样高（开发规范第 3 节第 5 条）。
 */
.timeline-band {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
    border-top: var(--border-w) solid var(--divider);
    padding-top: 10px;
}
.timeline-band__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    min-height: 24px;
}
.timeline-band__title {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}
.timeline-band__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.timeline-band__volume {
    display: inline-flex;
    height: 24px;
    align-items: center;
    border-radius: var(--radius-pill);
    padding-inline: 10px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.timeline-band__volume:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.timeline-band__volume--active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}
.timeline-band__rail {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px;
}
/* 两头的羽化：还有没露出来的节点的那一头渐隐，告诉人带子还能滚。减弱透明度时不渐隐（设计语言“六、无障碍”的 mask 一条）。 */
.timeline-band__viewport {
    --band-fade-back: 0px;
    --band-fade-forward: 0px;
    min-width: 0;
    mask-image: linear-gradient(to right, transparent 0, var(--text-main) var(--band-fade-back), var(--text-main) calc(100% - var(--band-fade-forward)), transparent 100%);
}
.timeline-band__viewport[data-fade-back] {
    --band-fade-back: 40px;
}
.timeline-band__viewport[data-fade-forward] {
    --band-fade-forward: 40px;
}
@media (prefers-reduced-transparency: reduce) {
    .timeline-band__viewport {
        mask-image: none;
    }
}
/* 横向滚动、不画滚动条（两头的羽化与步进按钮说明还能滚）；竖向内边距给焦点环留出地方，不被滚动盒裁掉。 */
.timeline-band__track {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    padding: 4px 8px;
}
.timeline-band__track::-webkit-scrollbar {
    display: none;
}
.timeline-band__row {
    display: flex;
    width: max-content;
}
.timeline-band__node {
    position: relative;
    display: grid;
    width: 92px;
    flex: 0 0 auto;
    grid-template-rows: 16px 16px 18px 16px;
    justify-items: center;
    border-radius: var(--radius-control);
    padding: 2px 4px 4px;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.timeline-band__node:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}
.timeline-band__node:disabled {
    cursor: not-allowed;
}
/* 脊线：每个节点画自己左半与右半两段，选着的节点之前的那些段是强调色；第一个节点不画左段、最后一个不画右段。 */
.timeline-band__node::before,
.timeline-band__node::after {
    content: "";
    position: absolute;
    top: 25px;
    height: 1.5px;
    background: var(--border-strong);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.timeline-band__node::before {
    left: 0;
    right: calc(50% + 6px);
}
.timeline-band__node::after {
    left: calc(50% + 6px);
    right: 0;
}
.timeline-band__node:first-child::before,
.timeline-band__node:last-child::after {
    display: none;
}
.timeline-band__node--past::before,
.timeline-band__node--past::after,
.timeline-band__node--active::before {
    background: var(--accent-main);
}
/* 对比：基准右边那半段也在两锚之间。 */
.timeline-band__node--base::after {
    background: var(--accent-main);
}
.timeline-band__node--planned::before,
.timeline-band__node--planned::after {
    background: repeating-linear-gradient(to right, var(--status-warning) 0 4px, transparent 4px 8px);
}
.timeline-band__count {
    font-size: var(--text-2xs);
    line-height: 16px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.timeline-band__bead-slot {
    display: flex;
    align-items: center;
    justify-content: center;
}
.timeline-band__bead {
    width: 9px;
    height: 9px;
    border: 1.5px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}
.timeline-band__node--past .timeline-band__bead {
    border-color: var(--accent-main);
}
.timeline-band__node--planned .timeline-band__bead {
    border-style: dashed;
    border-color: var(--status-warning);
}
.timeline-band__node--active .timeline-band__bead {
    border-color: var(--accent-main);
    background: var(--accent-main);
    box-shadow: 0 0 0 3px var(--accent-bg);
}
.timeline-band__node--active.timeline-band__node--planned .timeline-band__bead {
    border-color: var(--status-warning);
    background: var(--status-warning);
    box-shadow: 0 0 0 3px var(--status-warning-bg);
}
.timeline-band__node--base .timeline-band__bead {
    border-color: var(--text-main);
    background: var(--text-main);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--text-main) 14%, transparent);
}
.timeline-band__node--base,
.timeline-band__node--base .timeline-band__label {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}
.timeline-band__label {
    font-size: var(--text-xs);
    line-height: 18px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.timeline-band__node--active {
    color: var(--accent-text);
}
.timeline-band__node--active .timeline-band__label {
    font-weight: var(--weight-strong);
}
.timeline-band__node--planned {
    color: var(--status-warning);
}
.timeline-band__note {
    max-width: 100%;
    overflow: hidden;
    font-size: var(--text-2xs);
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}
/* 拨“算上计划”时计划里的章淡入，别的节点滑到新位置；去掉的直接离开（列表里卡片的出现与移动）。 */
.timeline-band-node-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.timeline-band-node-enter-from {
    opacity: 0;
}
.timeline-band-node-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
</style>
