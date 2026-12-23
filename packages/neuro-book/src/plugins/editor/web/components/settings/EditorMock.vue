<script setup lang="ts">
/** “写作与编辑”页上方那张会动的编辑器（同名 .md）：照当前设置画，点标签、路径或拖工具栏就改对应的设置。 */
import {computed, ref, shallowRef} from "vue";

import {useEditorText} from "../../text";

defineOptions({name: "EditorMock"});

export type MockPart = "tabs" | "crumbs" | "toolbar";
export type ToolbarPlacement = "full" | "merged" | "bottom";

const props = defineProps<{
    preview: boolean;
    wrap: boolean;
    crumbs: boolean;
    toolbar: boolean;
    placement: ToolbarPlacement;
    disabled: boolean;
    /** 下面哪一行正被指着：图里对应的一块描一圈。 */
    glow: MockPart | null;
}>();
const emit = defineEmits<{
    (event: "toggle", part: "tabs" | "crumbs"): void;
    (event: "place", placement: ToolbarPlacement): void;
}>();

const text = useEditorText();

const TABS = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"] as const;
const PARAGRAPHS = ["p1", "p2", "p3", "p4"] as const;
const TOOLS = ["i-lucide-bold", "i-lucide-heading", "i-lucide-quote", "i-lucide-list", "i-lucide-link", "i-lucide-image"] as const;
const PLACEMENTS: ReadonlyArray<ToolbarPlacement> = ["full", "merged", "bottom"];
const TOOL_WIDTH = 198;

const root = ref<HTMLElement | null>(null);
/** 三个落脚处：按现在有没有路径行、标签排几行算出上边，左边写成 CSS 长度，窗口变宽时跟着走。 */
const spots = computed(() => {
    const top = props.wrap ? 84 : 44;
    const crumb = props.crumbs ? 38 : 0;
    return {
        full: {left: "12px", top: top + crumb + 5},
        merged: props.crumbs ? {left: `calc(100% - ${String(TOOL_WIDTH + 12)}px)`, top: top + 2} : {left: "12px", top: top + 5},
        bottom: {left: `calc(50% - ${String(TOOL_WIDTH / 2)}px)`, top: 238},
    } satisfies Record<ToolbarPlacement, {left: string; top: number}>;
});

const drag = shallowRef<{readonly x: number; readonly y: number; readonly near: ToolbarPlacement} | null>(null);
const toolStyle = computed(() => (drag.value === null
    ? {left: spots.value[props.placement].left, top: `${String(spots.value[props.placement].top)}px`}
    : {left: `${String(drag.value.x)}px`, top: `${String(drag.value.y)}px`}));

const hovered = ref<MockPart | null>(null);
const lit = computed(() => (drag.value === null ? hovered.value ?? props.glow : null));
const tip = computed(() => {
    if (hovered.value === null || drag.value !== null || props.disabled) return null;
    if (hovered.value === "toolbar") return text("settingsPages.nbook.editor.mock.dragToolbar");
    if (hovered.value === "tabs") return text(props.wrap ? "settingsPages.nbook.editor.mock.unwrap" : "settingsPages.nbook.editor.mock.wrap");
    return text("settingsPages.nbook.editor.mock.hidePath");
});

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

/** 工具栏跟着指针走，离哪个落脚处近哪个就亮；松手落到那里。移动不到 4 像素不算拖。 */
function lift(event: PointerEvent): void {
    const box = root.value;
    const tool = event.currentTarget;
    if (props.disabled || box === null || !(tool instanceof HTMLElement) || event.button !== 0) return;
    const frame = box.getBoundingClientRect();
    const at = tool.getBoundingClientRect();
    const offset = {x: event.clientX - at.left, y: event.clientY - at.top};
    const lefts: Record<ToolbarPlacement, number> = {full: 12, merged: props.crumbs ? frame.width - TOOL_WIDTH - 12 : 12, bottom: (frame.width - TOOL_WIDTH) / 2};
    tool.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent): void => {
        if (drag.value === null && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return;
        const x = clamp(next.clientX - frame.left - offset.x, 6, frame.width - TOOL_WIDTH - 6);
        const y = clamp(next.clientY - frame.top - offset.y, 6, frame.height - 40);
        // 三处的差别主要在上下，竖直方向按两倍算。
        const distance = (placement: ToolbarPlacement): number => Math.hypot(lefts[placement] - x, (spots.value[placement].top - y) * 2);
        drag.value = {x, y, near: PLACEMENTS.reduce((best, placement) => (distance(placement) < distance(best) ? placement : best))};
    };
    const end = (finished: Event): void => {
        tool.removeEventListener("pointermove", move);
        tool.removeEventListener("pointerup", end);
        tool.removeEventListener("pointercancel", end);
        const dropped = drag.value;
        drag.value = null;
        if (finished.type === "pointerup" && dropped !== null && dropped.near !== props.placement) emit("place", dropped.near);
    };
    tool.addEventListener("pointermove", move);
    tool.addEventListener("pointerup", end);
    tool.addEventListener("pointercancel", end);
}

function toggle(part: "tabs" | "crumbs"): void {
    if (props.disabled) return;
    hovered.value = null;
    emit("toggle", part);
}
</script>

<template>
    <!-- 图里能点的都在下面的行里有对应的控件，读屏与键盘走那里。 -->
    <div
        ref="root"
        class="editor-mock"
        aria-hidden="true"
        :data-wrap="wrap ? '' : undefined"
        :data-crumbs="crumbs ? '' : undefined"
        :data-toolbar="toolbar ? placement : 'off'"
        :data-lifted="drag === null ? undefined : ''"
        :data-disabled="disabled ? '' : undefined"
        data-editor-mock
        @pointerleave="hovered = null"
    >
        <div class="editor-mock__tabs editor-mock__part" :data-lit="lit === 'tabs' ? '' : undefined" data-mock-part="tabs" @pointerenter="hovered = 'tabs'" @pointerleave="hovered = null" @click="toggle('tabs')">
            <span v-for="(key, index) in TABS" :key="key" class="editor-mock__tab" :data-on="index === 0 ? '' : undefined" :data-peek="index === 3 && preview ? '' : undefined">
                <i v-if="index === 0" class="i-lucide-file-text"></i>{{ text(`settingsPages.nbook.editor.mock.tabs.${key}`) }}
            </span>
        </div>
        <div class="editor-mock__body">
            <div class="editor-mock__crumbs editor-mock__part" :data-lit="lit === 'crumbs' ? '' : undefined" data-mock-part="crumbs" @pointerenter="hovered = 'crumbs'" @pointerleave="hovered = null" @click="toggle('crumbs')">
                {{ text("settingsPages.nbook.editor.mock.book") }}<i class="i-lucide-chevron-right"></i>{{ text("settingsPages.nbook.editor.mock.volume") }}<i class="i-lucide-chevron-right"></i>{{ text("settingsPages.nbook.editor.mock.tabs.t1") }}
            </div>
            <div class="editor-mock__slot"></div>
            <div class="editor-mock__text"><p v-for="key in PARAGRAPHS" :key="key">{{ text(`settingsPages.typography.sample.${key}`) }}</p></div>
        </div>
        <div class="editor-mock__foot"><span>{{ text("settingsPages.nbook.editor.mock.words") }}</span><span class="editor-mock__saved">{{ text("settingsPages.nbook.editor.mock.saved") }}</span></div>
        <div
            v-for="target in PLACEMENTS"
            :key="target"
            class="editor-mock__target"
            :style="{left: spots[target].left, top: `${String(spots[target].top)}px`}"
            :data-near="drag?.near === target ? '' : undefined"
        >{{ text(`settings.markdownToolbarPlacement.choices.${target}.title`) }}</div>
        <div
            class="editor-mock__tool"
            :data-lit="lit === 'toolbar' ? '' : undefined"
            :style="toolStyle"
            data-mock-part="toolbar"
            @pointerenter="hovered = 'toolbar'"
            @pointerleave="hovered = null"
            @pointerdown="lift"
        >
            <b class="editor-mock__grip"><i class="i-lucide-grip-vertical"></i></b>
            <b v-for="icon in TOOLS" :key="icon"><i :class="icon"></i></b>
        </div>
        <div class="editor-mock__tip" :data-on="tip === null ? undefined : ''">{{ tip ?? "" }}</div>
    </div>
</template>

<style scoped>
.editor-mock {
    position: relative;
    display: flex;
    height: 312px;
    overflow: clip;
    flex-direction: column;
    border-radius: inherit;
    background: var(--bg-sidebar);
    user-select: none;
}

.editor-mock[data-disabled] {
    pointer-events: none;
}

.editor-mock i {
    display: inline-block;
    width: 14px;
    height: 14px;
    flex: none;
}

.editor-mock__part {
    cursor: pointer;
}

.editor-mock__part[data-lit] {
    box-shadow: inset 0 0 0 2px var(--accent-main);
    border-radius: 9px;
}

.editor-mock__tabs {
    display: flex;
    height: 44px;
    flex: none;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: 4px 2px;
    overflow: hidden;
    padding: 8px 12px 0;
    transition: height var(--motion-move) var(--ease-layout);
}

.editor-mock[data-wrap] .editor-mock__tabs {
    height: 84px;
}

.editor-mock__tab {
    display: flex;
    height: 36px;
    align-items: center;
    gap: 7px;
    padding: 0 13px;
    border-radius: var(--radius-control) var(--radius-control) 0 0;
    color: var(--text-muted);
    font-size: 13px;
    white-space: nowrap;
}

.editor-mock[data-wrap] .editor-mock__tab {
    border-radius: var(--radius-control);
}

.editor-mock__tab[data-on] {
    background: var(--bg-panel);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

/* 预览标签：产品里也是同一个位置被下一个文件换掉，这里用虚线框表示还没留下。 */
.editor-mock__tab[data-peek] {
    outline: 1px dashed color-mix(in srgb, var(--text-main) 26%, transparent);
    outline-offset: -1px;
}

.editor-mock__body {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    overflow: hidden;
    border-radius: var(--radius-control) var(--radius-control) 0 0;
    background: var(--bg-panel);
}

.editor-mock__crumbs {
    display: flex;
    height: 0;
    flex: none;
    align-items: center;
    gap: 5px;
    overflow: hidden;
    padding: 0 16px;
    color: var(--text-muted);
    font-size: 13px;
    opacity: 0;
    transition: height var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.editor-mock[data-crumbs] .editor-mock__crumbs {
    height: 38px;
    opacity: 1;
}

.editor-mock__crumbs i {
    width: 12px;
    height: 12px;
}

.editor-mock__slot {
    height: 0;
    flex: none;
    transition: height var(--motion-move) var(--ease-layout);
}

.editor-mock[data-toolbar="full"] .editor-mock__slot,
.editor-mock[data-toolbar="merged"]:not([data-crumbs]) .editor-mock__slot {
    height: 44px;
}

.editor-mock__text {
    width: min(34em, 100% - 32px);
    min-height: 0;
    flex: 1;
    margin: auto;
    overflow: hidden;
    padding-top: 12px;
    color: var(--text-main);
    font-family: var(--font-prose, inherit);
    font-size: 15px;
    line-height: 1.9;
    mask: linear-gradient(currentColor 45%, transparent 98%);
}

.editor-mock__text p {
    margin: 0;
    text-indent: 2em;
}

.editor-mock__foot {
    display: flex;
    height: 28px;
    flex: none;
    align-items: center;
    gap: 14px;
    padding: 0 16px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.editor-mock__saved {
    margin-left: auto;
}

.editor-mock__tool {
    position: absolute;
    z-index: 2;
    display: flex;
    width: 198px;
    height: 34px;
    align-items: center;
    justify-content: space-between;
    padding: 0 5px 0 2px;
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 12%, transparent);
    cursor: grab;
    touch-action: none;
    transition: left var(--motion-move) var(--ease-layout), top var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout), box-shadow var(--motion-move) var(--ease-layout);
}

.editor-mock:is([data-toolbar="bottom"], [data-lifted]) .editor-mock__tool {
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 6px 18px -4px color-mix(in srgb, var(--shadow-color) 30%, transparent);
}

.editor-mock[data-lifted] .editor-mock__tool {
    cursor: grabbing;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.editor-mock[data-toolbar="off"] .editor-mock__tool {
    opacity: 0;
    pointer-events: none;
}

.editor-mock__tool[data-lit] {
    box-shadow: 0 0 0 2px var(--accent-main);
}

.editor-mock__tool b {
    display: grid;
    width: 26px;
    height: 26px;
    place-items: center;
    color: var(--text-secondary);
}

.editor-mock__tool .editor-mock__grip {
    width: 18px;
    color: var(--text-muted);
}

.editor-mock__target {
    position: absolute;
    z-index: 1;
    display: grid;
    width: 198px;
    height: 34px;
    place-items: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent-main) 38%, transparent);
    color: var(--accent-text);
    font-size: var(--text-xs);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.editor-mock[data-lifted] .editor-mock__target {
    opacity: 1;
}

.editor-mock__target[data-near] {
    background: color-mix(in srgb, var(--accent-main) 24%, transparent);
}

.editor-mock__tip {
    position: absolute;
    top: 8px;
    right: 10px;
    z-index: 3;
    display: flex;
    height: 26px;
    align-items: center;
    padding: 0 11px;
    border-radius: var(--radius-pill);
    background: var(--text-main);
    color: var(--bg-panel);
    font-size: var(--text-xs);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.editor-mock__tip[data-on] {
    opacity: 0.92;
}
</style>
