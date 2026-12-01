<script setup lang="ts">
/**
 * “调整头像”的夹具：按场景输入的尺寸在浏览器里画一张样图（格子、对角线与中心圆，看得出移动与缩放），交给对话框。
 * “取消”“使用”关掉后过一会儿重新打开，方便反复试。
 */
import {computed, onBeforeUnmount, onMounted, shallowRef} from "vue";

import AvatarCropDialog from "nbook/plugins/bots/web/components/AvatarCropDialog.vue";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<{scene: string; input?: LabSceneInput}>();
const size = computed(() => {
    const source = (props.input?.props as {source?: {width?: number; height?: number}} | undefined)?.source;
    return {width: source?.width ?? 1200, height: source?.height ?? 800};
});

const url = shallowRef<string | null>(null);
const open = shallowRef(true);
let reopen: ReturnType<typeof setTimeout> | undefined;

/** 样图：画在画布上再转成地址；尺寸跟着场景输入。 */
function drawSample(width: number, height: number): Promise<string | null> {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) return Promise.resolve(null);
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#7c9cbf");
    gradient.addColorStop(1, "#d9a46c");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    const cell = Math.max(4, Math.round(Math.min(width, height) / 8));
    context.strokeStyle = "rgba(255, 255, 255, 0.45)";
    context.lineWidth = Math.max(1, cell / 24);
    for (let x = 0; x <= width; x += cell) context.strokeRect(x, 0, 0, height);
    for (let y = 0; y <= height; y += cell) context.strokeRect(0, y, width, 0);
    context.beginPath();
    context.arc(width / 2, height / 2, Math.min(width, height) / 4, 0, Math.PI * 2);
    context.fillStyle = "rgba(255, 255, 255, 0.85)";
    context.fill();
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob === null ? null : URL.createObjectURL(blob)), "image/png"));
}

onMounted(async () => {
    url.value = await drawSample(size.value.width, size.value.height);
});

onBeforeUnmount(() => {
    clearTimeout(reopen);
    if (url.value !== null) URL.revokeObjectURL(url.value);
});

const source = computed(() => (url.value === null ? null : {url: url.value, ...size.value}));

function onOpen(value: boolean): void {
    open.value = value;
}

function onClosed(): void {
    reopen = setTimeout(() => {
        open.value = true;
    }, 600);
}
</script>

<template>
    <div class="avatar-crop-fixture" data-lab-subject>
        <AvatarCropDialog :open="open && source !== null" :source="source" @update:open="onOpen" @use="onOpen(false)" @closed="onClosed" />
    </div>
</template>

<style scoped>
.avatar-crop-fixture {
    width: 100%;
    height: 100%;
    min-height: 520px;
}
</style>
