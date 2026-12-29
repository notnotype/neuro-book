<script setup lang="ts">
import {ref} from "vue";
import {ATTACHMENT_TYPES} from "../../core/attachments.js";
import {extractImageFiles} from "../host/attachment-placeholders.js";

/** 图片进入区域的来源，供调用方按粘贴光标或拖放目标决定 `[图 N]` 占位符落点。 */
export type ImageAttachSource = {
    kind: "paste" | "drop" | "pick";
    target: EventTarget | null;
};

/** 给一块区域加上粘贴、拖入与选文件三种贴图入口，只交出图片文件；契约见同名 .md。 */
const props = withDefaults(defineProps<{disabled?: boolean}>(), {disabled: false});
const emit = defineEmits<{files: [files: File[], source: ImageAttachSource]}>();

const ACCEPT = Object.keys(ATTACHMENT_TYPES).join(",");
const input = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
/** 拖过子元素时 dragenter 与 dragleave 成对出现：按进出次数算，归零才算拖离。 */
let depth = 0;

const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;

function onPaste(event: ClipboardEvent): void {
    if (props.disabled) return;
    const files = extractImageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    emit("files", files, {kind: "paste", target: event.target});
}
function onDragEnter(event: DragEvent): void {
    if (props.disabled || !carriesFiles(event)) return;
    event.preventDefault();
    depth += 1;
    dragging.value = true;
}
function onDragOver(event: DragEvent): void {
    if (props.disabled || !carriesFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
}
function onDragLeave(event: DragEvent): void {
    if (!carriesFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) dragging.value = false;
}
function onDrop(event: DragEvent): void {
    depth = 0;
    dragging.value = false;
    if (props.disabled || !carriesFiles(event)) return;
    event.preventDefault();
    const files = extractImageFiles(event.dataTransfer);
    if (files.length > 0) emit("files", files, {kind: "drop", target: event.target});
}
function pick(): void {
    if (!props.disabled) input.value?.click();
}
function onPicked(): void {
    const files = [...(input.value?.files ?? [])];
    // 清空：同一张图删掉以后还能再选一次（值不变时浏览器不发 change）。
    if (input.value) input.value.value = "";
    if (files.length > 0) emit("files", files, {kind: "pick", target: null});
}
</script>

<template>
    <div class="nbdev-drop" :data-dragging="dragging || undefined" @paste="onPaste" @dragenter="onDragEnter" @dragover="onDragOver" @dragleave="onDragLeave" @drop="onDrop">
        <slot :pick="pick" :dragging="dragging" />
        <input ref="input" type="file" class="hidden" :accept="ACCEPT" multiple tabindex="-1" aria-hidden="true" @change="onPicked">
    </div>
</template>

<style scoped>
.nbdev-drop {
    border-radius: var(--radius-control);
    outline: 2px dashed transparent;
    outline-offset: 4px;
    transition: outline-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-drop[data-dragging] {
    outline-color: var(--accent-main);
    background-color: color-mix(in srgb, var(--accent-main) 8%, transparent);
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-drop {
        transition: none;
    }
}
</style>
