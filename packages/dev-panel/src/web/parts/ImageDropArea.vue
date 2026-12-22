<script setup lang="ts">
import {ref} from "vue";
import {ATTACHMENT_TYPES} from "../../core/attachments.js";

/** 给一块区域加上粘贴、拖入与选文件三种贴图入口，只交出图片文件；契约见同名 .md。 */
const props = withDefaults(defineProps<{disabled?: boolean}>(), {disabled: false});
const emit = defineEmits<{files: [files: File[]]}>();

const ACCEPT = Object.keys(ATTACHMENT_TYPES).join(",");
const input = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
/** 拖过子元素时 dragenter 与 dragleave 成对出现：按进出次数算，归零才算拖离。 */
let depth = 0;

/** 剪贴板与拖放里的图片文件：有的浏览器粘贴截图时 `files` 为空、只在 `items` 里给文件。 */
function imageFiles(transfer: DataTransfer | null): File[] {
    if (!transfer) return [];
    const files = [...transfer.files];
    if (files.length > 0) return files.filter((file) => file.type.startsWith("image/"));
    return [...transfer.items].flatMap((item) => {
        if (item.kind !== "file" || !item.type.startsWith("image/")) return [];
        const file = item.getAsFile();
        return file ? [file] : [];
    });
}
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;

function onPaste(event: ClipboardEvent): void {
    if (props.disabled) return;
    const files = imageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    emit("files", files);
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
    const files = imageFiles(event.dataTransfer);
    if (files.length > 0) emit("files", files);
}
function pick(): void {
    if (!props.disabled) input.value?.click();
}
function onPicked(): void {
    const files = [...(input.value?.files ?? [])];
    // 清空：同一张图删掉以后还能再选一次（值不变时浏览器不发 change）。
    if (input.value) input.value.value = "";
    if (files.length > 0) emit("files", files);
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
