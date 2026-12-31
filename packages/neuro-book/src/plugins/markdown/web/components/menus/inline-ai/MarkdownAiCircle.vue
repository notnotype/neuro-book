<script setup lang="ts">
/** 写要求时又选了别的字：贴着它的一枚小按钮，把它也圈上（同名 .md）。 */
import {Button} from "@notnotype/nb-ui/components";
import type {Editor} from "@tiptap/core";
import {onBeforeUnmount, onMounted, ref, useTemplateRef} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {placePill} from "../float/place";
import {textRect} from "../selection-anchor";

const props = defineProps<{
    editor: Editor;
    /** 稿面的滚动容器；这一枚与它平级，收在它露出来的那一块里。 */
    scroller: HTMLElement;
    /** 已经圈着的几处：正好选着其中一处时不出。 */
    circled: ReadonlyArray<{readonly from: number; readonly to: number}>;
    /** 改写框：不压在它上面。 */
    card: () => HTMLElement | null;
    /** 按键的写法，按平台写好。 */
    shortcut: string;
}>();
const emit = defineEmits<{(event: "circle"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const clip = useTemplateRef<HTMLElement>("clip");
const pill = useTemplateRef<HTMLElement>("pill");
const shown = ref(false);
/** 鼠标正在拖选：松开再出，免得跟着指针跑。 */
let dragging = false;

function update(): void {
    const {editor, scroller} = props;
    const {from, to, empty} = editor.state.selection;
    shown.value = !dragging && !empty && editor.view.hasFocus() && editor.state.doc.textBetween(from, to).trim() !== "" && !props.circled.some((place) => from === place.from && to === place.to);
    const [layer, element] = [clip.value, pill.value];
    if (!shown.value || layer === null || element === null) return;
    const area = {width: scroller.clientWidth, height: scroller.clientHeight};
    Object.assign(layer.style, {left: `${String(scroller.offsetLeft)}px`, top: `${String(scroller.offsetTop)}px`, width: `${String(area.width)}px`, height: `${String(area.height)}px`});
    const [rect, origin] = [textRect(editor, from, to), scroller.getBoundingClientRect()];
    const card = props.card()?.getBoundingClientRect();
    const spot = placePill({left: rect.left - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top}, area, {width: element.offsetWidth, height: element.offsetHeight}, card === undefined ? null : {top: card.top - origin.top, bottom: card.bottom - origin.top});
    element.style.transform = `translate(${String(spot.left)}px, ${String(spot.top)}px)`;
}
let frame: number | null = null;
/** 等正文、焦点都定下来再量；一帧里只量一次。 */
const later = (): void => void (frame ??= requestAnimationFrame(() => {
    frame = null;
    update();
}));
const onDown = (): void => {
    dragging = true;
};
const onUp = (): void => {
    dragging = false;
    later();
};
onMounted(() => {
    props.editor.on("transaction", later);
    props.editor.on("focus", later);
    props.editor.on("blur", later);
    props.scroller.addEventListener("pointerdown", onDown);
    props.scroller.addEventListener("scroll", update, {passive: true});
    window.addEventListener("pointerup", onUp);
});
onBeforeUnmount(() => {
    if (frame !== null) cancelAnimationFrame(frame);
    props.editor.off("transaction", later);
    props.editor.off("focus", later);
    props.editor.off("blur", later);
    props.scroller.removeEventListener("pointerdown", onDown);
    props.scroller.removeEventListener("scroll", update);
    window.removeEventListener("pointerup", onUp);
});
</script>

<template>
    <div ref="clip" class="markdown-ai-circle-clip">
        <div ref="pill" class="markdown-ai-circle nb-surface-glass-elevated" :data-shown="shown ? '' : undefined" :inert="!shown">
            <Button size="sm" variant="ghost" icon-class="i-lucide-plus" :kbd="props.shortcut" data-inline-ai-circle @mousedown.prevent @click="emit('circle')">{{ text("ai.places.add") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.markdown-ai-circle-clip {
    position: absolute;
    z-index: 3;
    overflow: clip;
    pointer-events: none;
}

.markdown-ai-circle {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: var(--radius-menu);
    padding: 3px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.markdown-ai-circle[data-shown] {
    opacity: 1;
    pointer-events: auto;
}
</style>
