<script setup lang="ts">
/** “写这章”的条目列表（同名 .md）：左侧是本章里互为因果的连线，可以拖动或按键换次序，末尾记一条。 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useSortable} from "@notnotype/nb-layout/vue";
import {motionMs} from "@notnotype/nb-ui/composables";

import {BEAT_TEXT_MAX} from "../../../core/beats/beats";
import {itemEdges} from "../../beats/chapter-items";
import type {ChapterItem, ItemMark, KnownName} from "../../beats/chapter-items";
import type {PlotPerson} from "../../beats/chapter-people";
import type {PatchLook} from "../../beats/item-patch";
import {ROW_MOTION} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import ChapterItemRow from "./ChapterItemRow.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterItemList"});

const props = withDefaults(defineProps<{
    items: readonly ChapterItem[];
    names: readonly KnownName[];
    people: ReadonlyMap<string, PlotPerson>;
    /** 每一拍改了设定里的什么。 */
    patches: ReadonlyMap<string, readonly PatchLook[]>;
    /** 每一拍是从草稿的哪几个字来的。 */
    quotes: ReadonlyMap<string, string>;
    chapterLabel: (chapter: string) => string;
    expanded: string | null;
    editing?: {readonly beat: string; readonly text: string} | null;
    blocked?: string | null;
    hasNext?: boolean;
    /** 能挪去的别的章，按卷分组的菜单项。 */
    moveTargets?: readonly DropdownMenuItemData[];
    /** 记一条里写着的字（按章存在外面）。 */
    adding?: string;
    addBusy?: boolean;
    addFailure?: string | null;
    /** 只看这个人的条目：他在场的亮着，别的变淡。 */
    spotlight?: string | null;
    /** 换次序，`before` 是放到哪一条前面，null 是末尾。写完（成或不成都说过原因）才完成：这段时间列表留着放下的样子。模板里写 `@reorder`。 */
    onReorder?: (beat: string, before: string | null) => void | PromiseLike<unknown>;
}>(), {editing: null, blocked: null, hasNext: true, moveTargets: () => [], adding: "", addBusy: false, addFailure: null, spotlight: null, onReorder: undefined});

const emit = defineEmits<{
    toggle: [beat: string];
    action: [action: string, beat: string];
    save: [beat: string, text: string];
    "cancel-edit": [];
    "open-person": [person: string];
    "open-mark": [mark: ItemMark];
    "update:adding": [text: string];
    add: [];
}>();

const text = usePlotText();
/** 只有一组；`useSortable` 按组认位置。 */
const SECTION = "items";
const list = useTemplateRef<HTMLElement>("list");

const order = computed(() => props.items.map((item) => item.beatId));
/** 按键挪的那一条：滑过去时画在别的上面。 */
const mover = ref<string | null>(null);

// ── 拖动换次序：手里拿着的就是那一条，别的实时让位 ──

const {preview, held, announcement} = useSortable({
    root: list,
    sections: () => [{id: SECTION, keys: order.value}],
    disabled: () => props.blocked !== null || props.editing !== null || props.items.length < 2,
    autoScroll: (root) => [root.closest<HTMLElement>("[data-cheat-scroll]") ?? root],
    label: (beat) => props.items.find((item) => item.beatId === beat)?.text ?? "",
    sectionLabel: () => text("cheat.title"),
    onMove: ({key, to}) => props.onReorder?.(key, order.value.filter((beat) => beat !== key)[to.index] ?? null),
});
/** 画出来的次序，拖着与等写入时是放下以后的样子。先并成一个字符串：预览每一帧都是新数组，次序没变就不重画。 */
const drawn = computed(() => preview.value.flatMap((section) => section.keys).join("\n"));
const shown = computed(() => {
    const byBeat = new Map(props.items.map((item) => [item.beatId, item]));
    return drawn.value.split("\n").flatMap((beat) => byBeat.get(beat) ?? []);
});

function menuOf(item: ChapterItem, at: number): readonly DropdownMenuItemData[] {
    const off = props.blocked;
    const written = item.state === "written" ? text("cheat.writtenStays") : null;
    const write = (id: string, label: string, icon: string, reason: string | null = off): DropdownMenuItemData => ({id, label, iconClass: icon, disabled: reason !== null, ...(reason === null ? {} : {description: reason})});
    return [
        write("edit", text("cheat.editLine"), "i-lucide-pencil"),
        ...(props.quotes.has(item.beatId) ? [{id: "quote", label: text("cheat.menuQuote"), iconClass: "i-lucide-quote"}] : []),
        ...(item.state === "written" ? [{id: "prose", label: text("cheat.menuProse"), iconClass: "i-lucide-arrow-right"}] : []),
        write("more", text("cheat.editMore"), "i-lucide-square-pen"),
        write("key", text(item.keyed ? "cheat.unsetKey" : "cheat.setKey"), item.keyed ? "i-lucide-star-off" : "i-lucide-star"),
        {id: "sep-1", label: "", separator: true},
        {...write("up", text("cheat.moveUp"), "i-lucide-arrow-up"), disabled: off !== null || at === 0, shortcut: "Alt+↑"},
        {...write("down", text("cheat.moveDown"), "i-lucide-arrow-down"), disabled: off !== null || at === props.items.length - 1, shortcut: "Alt+↓"},
        write("next", text("cheat.toNextChapter"), "i-lucide-move-right", off ?? written ?? (props.hasNext ? null : text("cheat.lastChapter"))),
        ...(props.moveTargets.length > 0 && off === null && written === null ? [{id: "move", label: text("cheat.toOtherChapter"), iconClass: "i-lucide-corner-down-right", children: props.moveTargets}] : []),
        {id: "sep-2", label: "", separator: true},
        {id: "net", label: text("cheat.locateNet"), iconClass: "i-lucide-network"},
        {id: "arrange", label: text("cheat.locateArrange"), iconClass: "i-lucide-columns-3"},
        {id: "sep-3", label: "", separator: true},
        {...write("aside", text("cheat.setAside"), "i-lucide-archive", off ?? written), tone: "danger"},
    ];
}

/** 按键挪的那一条：行在页面上换了位置，浏览器会丢掉它的焦点，挪完还给它，接着能再按。 */
let moved: string | null = null;
watch(() => order.value.join("\n"), () => {
    const beat = moved;
    moved = null;
    if (beat !== null && (document.activeElement === null || document.activeElement === document.body)) list.value?.querySelector<HTMLElement>(`[data-cheat-beat="${CSS.escape(beat)}"] [data-cheat-toggle]`)?.focus();
}, {flush: "post"});
/** 上移、下移：换次序写成“放到哪一条前面”。 */
function step(beat: string, by: -1 | 1): void {
    const at = order.value.indexOf(beat);
    const to = at + by;
    if (props.blocked !== null || at < 0 || to < 0 || to >= order.value.length) return;
    moved = beat;
    mover.value = beat;
    void props.onReorder?.(beat, by < 0 ? order.value[to]! : (order.value[to + 1] ?? null));
}
function onAction(action: string, beat: string): void {
    if (action === "up" || action === "down") step(beat, action === "up" ? -1 : 1);
    else emit("action", action, beat);
}
function onKey(event: KeyboardEvent): void {
    const at = event.target as Element;
    const beat = at.closest("[data-cheat-beat]")?.getAttribute("data-cheat-beat");
    if (beat == null || !event.altKey || event.ctrlKey || event.metaKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || at.closest("textarea") !== null) return;
    event.preventDefault();
    event.stopPropagation();
    step(beat, event.key === "ArrowUp" ? -1 : 1);
}

// ── 左侧连线：两条之间的位置要等行画好才量得到 ──

interface Wire {
    readonly key: string;
    readonly path: string;
    readonly arrow: string;
    /** `near` 是接着展开那一条的线，别的线这时退淡。 */
    readonly tone: "near" | "far" | "dim" | undefined;
}
const wires = shallowRef<readonly Wire[]>([]);
/** 条目多过这么多时，隔着几条的连线只在展开其中一条时画：不然左边是一团。 */
const LONG_LIST = 10;
const edges = computed(() => itemEdges(props.items));
/**
 * 节点中心在列表里的位置，按排版算（`offset*`），不按画出来的盒子：换次序、换章时行带着位移动画，量画面会把半路上的位置记下来，而动画完了列表的
 * 高没变，不会再量一次。列表自己是定位元素，往上加到它为止。
 */
function centerIn(root: HTMLElement, node: HTMLElement): {readonly x: number; readonly y: number} {
    let [x, y] = [node.offsetWidth / 2, node.offsetHeight / 2];
    for (let at: HTMLElement | null = node; at !== null && at !== root; at = (at.offsetParent ?? null) as HTMLElement | null) {
        x += at.offsetLeft;
        y += at.offsetTop;
    }
    return {x, y};
}
function measure(): void {
    const root = list.value;
    if (root === null) return;
    const points = [...root.querySelectorAll<HTMLElement>("[data-cheat-node]")].map((node) => centerIn(root, node));
    const open = props.expanded === null ? -1 : order.value.indexOf(props.expanded);
    let lane = 0;
    wires.value = edges.value.flatMap(({from, to}): Wire[] => {
        const [start, end] = [points[from], points[to]];
        const touches = open >= 0 && (from === open || to === open);
        const next = to === from + 1;
        if (start === undefined || end === undefined || (props.items.length > LONG_LIST && !next && !touches)) return [];
        const tone = touches ? (next ? "near" : "far") : open >= 0 ? "dim" : undefined;
        const key = `${order.value[from]!}>${order.value[to]!}`;
        const n = (value: number): string => value.toFixed(1);
        if (next) return [{key, tone, path: `M ${n(start.x)} ${n(start.y + 6)} L ${n(end.x)} ${n(end.y - 7)}`, arrow: `${n(end.x)},${n(end.y - 5)} ${n(end.x - 2.6)},${n(end.y - 9.5)} ${n(end.x + 2.6)},${n(end.y - 9.5)}`}];
        const x = Math.max(5, start.x - 10 - (lane % 3) * 5.5);
        lane += 1;
        const r = 6;
        return [{
            key, tone,
            path: `M ${n(start.x - 5)} ${n(start.y)} L ${n(x + r)} ${n(start.y)} Q ${n(x)} ${n(start.y)} ${n(x)} ${n(start.y + r)} L ${n(x)} ${n(end.y - r)} Q ${n(x)} ${n(end.y)} ${n(x + r)} ${n(end.y)} L ${n(end.x - 8)} ${n(end.y)}`,
            arrow: `${n(end.x - 5.5)},${n(end.y)} ${n(end.x - 10)},${n(end.y - 2.6)} ${n(end.x - 10)},${n(end.y + 2.6)}`,
        }];
    });
}
watch([edges, () => props.expanded, () => props.editing], () => void nextTick(measure), {immediate: true, flush: "post"});
/** 换次序时行要滑一会儿才到位，线按到位以后的位置量：滑着的时候线先隐去，到了再现出来，不指着空处。 */
const sliding = ref(false);
/** 拖着和等写入的时候，画出来的次序和条目的次序对不上，线没有地方可指。 */
const wireless = computed(() => sliding.value || held.value !== null || drawn.value !== order.value.join("\n"));
watch(wireless, (off) => {
    if (!off) measure();
}, {flush: "post"});
let slid: ReturnType<typeof setTimeout> | undefined;
watch(order, (now, before) => {
    const kept = before.filter((beat) => now.includes(beat));
    if (list.value === null || now.filter((beat) => before.includes(beat)).join("\n") === kept.join("\n")) return;
    clearTimeout(slid);
    sliding.value = true;
    slid = setTimeout(() => (sliding.value = false), motionMs(list.value, "--motion-move"));
});
onBeforeUnmount(() => clearTimeout(slid));
/** 设为重点时节点长大，长完圆心挪了一点：再量一次。 */
function onSettled(event: TransitionEvent): void {
    if (event.propertyName === "width" && event.target instanceof Element && event.target.matches("[data-cheat-node]")) measure();
}
// 展开、折行、面板变宽都会挪动节点：跟着列表的盒子量。
let resized: ResizeObserver | null = null;
onMounted(() => {
    resized = new ResizeObserver(measure);
    if (list.value !== null) resized.observe(list.value);
});
onBeforeUnmount(() => resized?.disconnect());

// ── 记一条 ──

const addBox = useTemplateRef<HTMLTextAreaElement>("addBox");
const focused = ref(false);
function onAddKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter") {
        event.preventDefault();
        if (props.adding.trim() !== "" && !props.addBusy) emit("add");
    } else if (event.key === "Escape" && props.adding === "") {
        event.stopPropagation();
        addBox.value?.blur();
    }
}
defineExpose({focusAdd: () => addBox.value?.focus({preventScroll: false})});
</script>

<template>
    <div class="cil cp-scope">
        <div ref="list" class="cil-list" :data-cheat-dragging="held === null ? undefined : ''" data-cheat-beats @keydown="onKey" @transitionend="onSettled">
            <svg class="cil-wires" aria-hidden="true" :data-sliding="wireless ? '' : undefined">
                <g v-for="wire in wires" :key="wire.key" :data-tone="wire.tone" data-cheat-wire><path :d="wire.path" /><polygon :points="wire.arrow" /></g>
            </svg>
            <TransitionGroup tag="ol" name="cil-row" class="cil-rows" :css="false" v-bind="ROW_MOTION">
                <ChapterItemRow
                    v-for="(item, at) in shown"
                    :key="item.beatId"
                    :item="item"
                    :names="props.names"
                    :people="props.people"
                    :patches="props.patches.get(item.beatId) ?? []"
                    :quote="props.quotes.get(item.beatId) ?? null"
                    :chapter-label="props.chapterLabel"
                    :expanded="props.expanded === item.beatId"
                    :editing="props.editing?.beat === item.beatId ? props.editing.text : null"
                    :blocked="props.blocked"
                    :has-next="props.hasNext"
                    :data-mover="mover === item.beatId ? '' : undefined"
                    :data-sortable-key="item.beatId"
                    :data-sortable-section="SECTION"
                    :held="held === item.beatId"
                    :spot="props.spotlight === null ? null : item.cast.some((person) => person.id === props.spotlight) ? 'lit' : 'dim'"
                    :menu="menuOf(item, at)"
                    @toggle="emit('toggle', item.beatId)"
                    @menu="(action) => onAction(action, item.beatId)"
                    @save="(words) => emit('save', item.beatId, words)"
                    @cancel="emit('cancel-edit')"
                    @open-person="(person) => emit('open-person', person)"
                    @open-mark="(mark) => emit('open-mark', mark)"
                />
            </TransitionGroup>
            <span class="sr-only" role="status">{{ announcement }}</span>
        </div>
        <div class="cil-add" :data-first="props.items.length === 0 ? '' : undefined">
            <span class="cil-add__mark i-lucide-plus" aria-hidden="true" />
            <textarea
                ref="addBox"
                class="cil-add__box"
                rows="1"
                :value="props.adding"
                :maxlength="BEAT_TEXT_MAX"
                :disabled="props.blocked !== null"
                :title="props.blocked ?? undefined"
                :placeholder="text(props.items.length === 0 ? 'cheat.addFirst' : 'cheat.addBeat')"
                :aria-label="text('cheat.addBeat')"
                :aria-invalid="props.addFailure !== null || undefined"
                data-cheat-add-text
                @input="emit('update:adding', ($event.target as HTMLTextAreaElement).value)"
                @keydown="onAddKey"
                @focus="focused = true"
                @blur="focused = false"
            />
            <Transition name="cp-fade"><button v-if="props.adding.trim() !== ''" type="button" class="cil-add__save nb-ui-focus-ring" :disabled="props.blocked !== null || props.addBusy" :aria-busy="props.addBusy || undefined" data-cheat-add-save @click="emit('add')">{{ text("cheat.addBeatSave") }}</button></Transition>
            <Transition name="nb-ui-expand"><div v-if="props.addFailure !== null" class="cil-add__failure nb-ui-expand"><div><p role="alert" data-cheat-add-failure>{{ props.addFailure }}</p></div></div></Transition>
            <span v-if="focused && props.adding.length > BEAT_TEXT_MAX * 0.8" class="cil-add__count" data-cheat-add-count>{{ props.adding.length }}/{{ BEAT_TEXT_MAX }}</span>
        </div>
    </div>
</template>

<style scoped>
.cil-list {
    position: relative;
    padding: 4px 0;
}

.cil-rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

.cil-list[data-cheat-dragging] {
    cursor: grabbing;
    user-select: none;
}

.cil-wires {
    position: absolute;
    z-index: 2;
    top: 0;
    left: 0;
    width: 38px;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.cil-wires[data-sliding] {
    opacity: 0;
}

.cil-wires path {
    fill: none;
    stroke: color-mix(in srgb, var(--accent-main) 46%, var(--border-strong));
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 1.6;
    transition: stroke var(--motion-fast), opacity var(--motion-fast);
}

.cil-wires polygon {
    fill: color-mix(in srgb, var(--accent-main) 60%, var(--border-strong));
    transition: fill var(--motion-fast), opacity var(--motion-fast);
}

.cil-wires [data-tone="near"] path {
    stroke: var(--accent-main);
    stroke-width: 2;
}

.cil-wires [data-tone="far"] path {
    stroke: var(--accent-main);
    stroke-width: 1.8;
}

.cil-wires :is([data-tone="near"], [data-tone="far"]) polygon {
    fill: var(--accent-main);
}

.cil-wires [data-tone="dim"] {
    opacity: 0.22;
}

/* 两条交错而过时各是一张不透的纸，挪的那条在上面：透着的话两行字叠成一团。 */
.cil-rows > .cil-row-move {
    background-color: var(--bg-panel);
    transition: transform var(--motion-move) var(--ease-layout);
}

.cil-rows > .cil-row-move[data-mover] {
    z-index: 1;
}

.cil-add {
    position: relative;
    display: grid;
    align-items: start;
    padding: 6px 10px 9px 6px;
    grid-template-columns: 32px minmax(0, 1fr) auto;
}

.cil-add:not([data-first])::before {
    position: absolute;
    top: 0;
    right: 12px;
    left: 38px;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.cil-add__mark {
    width: 13px;
    height: 13px;
    margin: 5px 3px 0 auto;
    color: var(--text-muted);
}

.cil-add__box {
    display: block;
    min-width: 0;
    margin-inline-start: 2px;
    padding: 1px 4px;
    border: 0;
    border-radius: 6px;
    outline: 1.5px solid transparent;
    background: transparent;
    color: var(--text-main);
    field-sizing: content;
    font: 13.5px/1.55 var(--font-ui);
    overflow: hidden;
    resize: none;
    transition: outline-color var(--motion-fast), background-color var(--motion-fast);
}

.cil-add__box:hover:not(:focus, :disabled) {
    background: var(--cp-wash);
}

.cil-add__box:focus {
    background: var(--bg-input);
    outline-color: color-mix(in srgb, var(--accent-main) 55%, transparent);
}

.cil-add__box::placeholder {
    color: var(--text-muted);
}

.cil-add__save {
    height: 23px;
    margin-inline-start: 6px;
    padding: 0 9px;
    border-radius: 6px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: 11.5px;
    font-weight: 500;
    white-space: nowrap;
}

.cil-add__save:disabled {
    opacity: 0.5;
}

/* 按钮淡出时停在原来那一格，不盖到输入框上。 */
.cil-add__save.cp-fade-leave-active {
    top: 6px;
    right: 10px;
}

.cil-add__failure p {
    padding-top: 4px;
}

.cil-add__failure,
.cil-add__count {
    margin: 0 0 0 6px;
    font-size: 11.5px;
    grid-column: 2 / -1;
}

.cil-add__failure {
    color: var(--status-danger);
}

.cil-add__count {
    margin-top: 4px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
    .cil-rows > .cil-row-move {
        transition: none;
    }
}
</style>
