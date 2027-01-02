<script setup lang="ts">
/** 行下的小字（同名 .md）：正文外面的一层，不占高度，照画着的标记把每句话摆到它那一行下面。 */
import {useText} from "@notnotype/nb-ui/text-port";
import type {Editor} from "@tiptap/core";
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import {layoutNotes} from "../../parts/annotations/note-layout";
import type {NoteAsk, NoteLayout, NoteSpot, Reading} from "../../parts/annotations/note-layout";
import {paintedNotes} from "../../parts/annotations/paint";
import type {PaintedNote} from "../../parts/annotations/paint";
import {blockAt, linesOf} from "../../parts/annotations/text-lines";
import "../../parts/annotations/annotations.css";

const props = defineProps<{
    editor: Editor | null;
    scroller: HTMLElement | null;
    /** 画着的标记、正文或光标所在的段变了就加一。 */
    version: number;
}>();
const emit = defineEmits<{pick: [note: PaintedNote]}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");

interface Shown extends NoteSpot {
    readonly note: PaintedNote;
    /** 它的那一段在“只亮当前段”里是哪一档。 */
    readonly focus: "here" | "near" | undefined;
    /** 光标在它那一段。 */
    readonly here: boolean;
}

const layer = ref<HTMLElement | null>(null);
const shown = shallowRef<ReadonlyArray<Shown>>([]);
const size = shallowRef<NoteLayout["size"]>(null);
/** 正拖着选字：小字不接指针，不然选区会被它挡断。 */
const dragging = ref(false);
const style = computed(() => (size.value === null ? undefined : {fontSize: `${String(size.value.font)}px`, lineHeight: `${String(size.value.line)}px`}));

let pencil: CanvasRenderingContext2D | null = null;
let font = "";
const widths = new Map<string, number>();
/** 定稿的字号（11.5 像素）下的宽，连左右各 4 像素的内边距。字宽只跟字体有关，记着不重量。 */
function measure(text: string): number {
    const known = widths.get(text);
    if (known !== undefined) return known;
    pencil ??= document.createElement("canvas").getContext("2d");
    if (pencil !== null) pencil.font = font;
    const width = (pencil?.measureText(text).width ?? text.length * 11.5) + 8;
    widths.set(text, width);
    return width;
}

let frame: number | null = null;
function schedule(): void {
    frame ??= requestAnimationFrame(() => {
        frame = null;
        // 用输入法选字时不动；选完那一次会再叫。
        if (props.editor?.view.composing !== true) place();
    });
}

function place(): void {
    const {editor} = props;
    if (editor === null || layer.value === null) return;
    const notes = paintedNotes(editor);
    if (notes.length === 0) {
        if (shown.value.length > 0) shown.value = [];
        return;
    }
    const prose = editor.view.dom;
    const origin = layer.value.getBoundingClientRect();
    // 控件藏着时量不出来，等露出来尺寸变了再摆。
    if (origin.width === 0) return;
    const {fontFamily, fontWeight} = getComputedStyle(layer.value);
    const family = `${fontWeight} 11.5px ${fontFamily}`;
    if (family !== font) {
        font = family;
        widths.clear();
    }
    const {fontSize, lineHeight} = getComputedStyle(prose);
    const said = new Map<string, number>();
    const byKey = new Map<string, {readonly note: PaintedNote; readonly block: Node}>();
    const asks = notes.flatMap((note): NoteAsk[] => {
        const last = linesOf(editor, note.from, note.to).at(-1);
        if (last === undefined) return [];
        // 同一句话说几次时按先后编号：改字、重排时还是原来那一个，不重新淡入。
        const name = `${note.kind}\n${note.detail ?? ""}\n${note.note.text}`;
        const nth = said.get(name) ?? 0;
        said.set(name, nth + 1);
        const key = `${name}\n${String(nth)}`;
        const block = blockAt(editor, note.from);
        byKey.set(key, {note, block});
        const followed = block instanceof Element && block.getBoundingClientRect().bottom - last.bottom > (last.bottom - last.top) / 2;
        return [{key, left: last.left - origin.left, middle: (last.top + last.bottom) / 2 - origin.top, text: note.note.text, followed, ...(note.note.short === undefined ? {} : {short: note.note.short})}];
    });
    const layout = layoutNotes({width: origin.width, fontSize: Number.parseFloat(fontSize), lineHeight: Number.parseFloat(lineHeight)}, asks, readingsNear([...byKey.values()].map(({block}) => block), origin), measure);
    size.value = layout.size;
    shown.value = layout.spots.map((spot) => {
        const {note, block} = byKey.get(spot.key)!;
        const classes = block instanceof Element ? block.classList : null;
        return {...spot, note, focus: classes?.contains("nb-paragraph-here") === true ? "here" : classes?.contains("nb-paragraph-near") === true ? "near" : undefined, here: classes?.contains("nb-mark-here") === true};
    });
}

/** 有小字的几段与它们下面一段里的读音：段距小的时候，下一段第一行的读音也伸得到这里。 */
function readingsNear(blocks: ReadonlyArray<Node>, origin: DOMRect): Reading[] {
    const near = new Set(blocks.flatMap((block) => (block instanceof Element ? [block, ...(block.nextElementSibling === null ? [] : [block.nextElementSibling])] : [])));
    return [...near].flatMap((block) => [...block.querySelectorAll(".nb-ruby-text")]).map((reading) => reading.getBoundingClientRect()).filter(({width}) => width > 0).map(({left, right, top, bottom}) => ({left: left - origin.left, right: right - origin.left, top: top - origin.top, bottom: bottom - origin.top}));
}

defineExpose({
    /** 指针底下的那一条；不在小字上时为 null。 */
    noteAt: (node: Element): PaintedNote | null => {
        const key = layer.value?.contains(node) === true ? node.closest<HTMLElement>("[data-prose-note]")?.dataset.proseNote : undefined;
        return key === undefined ? null : (shown.value[Number(key)]?.note ?? null);
    },
    /** 这会儿看得见、写全了的小字说的是哪几件事。 */
    topics: (): ReadonlySet<string> => {
        const {scroller} = props;
        if (scroller === null || layer.value === null) return new Set();
        const top = layer.value.getBoundingClientRect().top;
        const area = scroller.getBoundingClientRect();
        return new Set(shown.value.filter((spot) => !spot.clipped && top + spot.y + (size.value?.line ?? 0) > area.top && top + spot.y < area.bottom).flatMap(({note}) => note.note.topics));
    },
});

watch(() => props.version, schedule);
watch(() => props.editor, (editor, _before, onCleanup) => {
    schedule();
    if (editor === null) return;
    // 栏宽、字号、行距、折行变了都会改正文的尺寸。只摆小字，不动正文里的元素，所以选字中途换了行也照摆。
    const observer = new ResizeObserver(place);
    observer.observe(editor.view.dom);
    onCleanup(() => observer.disconnect());
}, {immediate: true, flush: "post"});
watch(() => props.scroller, (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const listeners = new AbortController();
    const {signal} = listeners;
    scroller.addEventListener("pointerdown", (event) => {
        if (event.target instanceof Element && layer.value?.contains(event.target) !== true) dragging.value = true;
    }, {signal});
    for (const end of ["pointerup", "pointercancel"] as const) window.addEventListener(end, () => {
        dragging.value = false;
    }, {signal});
    onCleanup(() => listeners.abort());
}, {immediate: true});
function onFonts(): void {
    widths.clear();
    schedule();
}
onMounted(() => document.fonts?.addEventListener("loadingdone", onFonts));
onBeforeUnmount(() => {
    if (frame !== null) cancelAnimationFrame(frame);
    document.fonts?.removeEventListener("loadingdone", onFonts);
});
</script>

<template>
    <div ref="layer" class="annotation-notes" :class="{'annotation-notes--dragging': dragging}" :style="style" role="group" :aria-label="shown.length === 0 ? undefined : t('annotations.notes')" data-prose-notes>
        <button v-for="(spot, index) in shown" :key="spot.key" type="button" tabindex="-1" class="annotation-notes__note" :style="{left: `${String(spot.x)}px`, top: `${String(spot.y)}px`, width: `${String(spot.width)}px`, height: `${String(size?.line ?? 0)}px`, color: `var(--nb-mark-${spot.note.tone})`}" :title="spot.clipped ? port.t(spot.note.note.text) : undefined" :data-prose-note="index" :data-note-kind="spot.note.kind" :data-paragraph="spot.focus" :data-here="spot.here ? '' : undefined" @pointerdown.stop @mousedown.prevent.stop @click="emit('pick', spot.note)">{{ spot.text }}</button>
    </div>
</template>

<style scoped>
.annotation-notes {
    position: relative;
    /* 正文也是定位的、又排在后面：不抬高的话，段落里还有下一行时小字压在正文底下，点不到。 */
    z-index: 1;
    height: 0;
    font-family: var(--font-ui);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 15px;
    letter-spacing: 0;
    pointer-events: none;
    user-select: none;
}
.annotation-notes__note {
    position: absolute;
    box-sizing: border-box;
    padding: 0 4px;
    overflow: hidden;
    border-radius: 4px;
    font: inherit;
    letter-spacing: inherit;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.76;
    cursor: pointer;
    pointer-events: auto;
    animation: annotation-note-in 260ms ease-out;
    transition: opacity 200ms var(--ease-layout), background-color 160ms var(--ease-layout);
}
.annotation-notes__note[data-here],
.annotation-notes__note:hover { opacity: 0.96; }
.annotation-notes__note:hover { background: color-mix(in srgb, currentColor 12%, var(--bg-panel)); }
.annotation-notes--dragging .annotation-notes__note { pointer-events: none; }

/* 只亮当前段时跟着它那一段一起退下去，仍看得见（数值同 `MarkdownControl` 里段落的）。 */
:global([data-paragraph-focus="on"] .annotation-notes__note:not([data-paragraph])) { opacity: 0.34; }
:global([data-paragraph-focus="on"] .annotation-notes__note[data-paragraph="near"]) { opacity: 0.54; }
:global([data-paragraph-focus="browsing"] .annotation-notes__note:not([data-paragraph="here"])) { opacity: 0.74; }

@keyframes annotation-note-in { from { opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
    .annotation-notes__note { animation: none; transition: none; }
}
</style>
