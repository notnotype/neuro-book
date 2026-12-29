<script setup lang="ts">
import {IconButton, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {useBackLayer} from "../host/back-layers.js";

/** 答复里图片的缩略图条：上传中、已暂存、失败三种格子，点开看原图，能删的给去掉按钮。契约见同名 .md。 */
export type AttachmentTile = {
    key: string;
    name: string;
    src: string | null;
    state: "ready" | "uploading" | "failed";
    error: string | null;
    width: number | null;
    height: number | null;
    size: number | null;
    /** 缩略图左下角序号徽标（如“图 1”），与输入里的 `[图 1]` 占位符一一对应；省略或为 null 时不显示。 */
    badge?: string | null;
    caption?: string | null;
    missingText?: string | null;
};

const props = withDefaults(defineProps<{items: AttachmentTile[]; removable?: boolean; label: string}>(), {removable: false});
const emit = defineEmits<{remove: [key: string]}>();

/** 读不出的图（已提交的图不在这台机器上、暂存过期）：按键记下，换成占位格子；给了 `missingText` 的写明，不当成出错。 */
const broken = ref<Record<string, boolean>>({});
const previewKey = ref<string | null>(null);
const preview = computed(() => props.items.find((item) => item.key === previewKey.value && item.src !== null) ?? null);
useBackLayer(() => preview.value !== null, () => (previewKey.value = null));
const failures = computed(() => props.items.filter((item) => item.state === "failed"));

function sizeText(bytes: number | null): string {
    if (bytes === null) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function displayLabel(item: AttachmentTile): string {
    return item.badge ? `${item.badge} · ${item.name}` : item.name;
}
function details(item: AttachmentTile): string {
    const dimension = item.width !== null && item.height !== null ? `${item.width}×${item.height}` : "";
    return [dimension, sizeText(item.size), item.caption ?? ""].filter((part) => part !== "").join(" · ");
}
</script>

<template>
    <div v-if="items.length > 0" class="flex flex-col gap-1.5">
        <!-- 首次挂载不播入场（没有 appear）；去掉的立刻离开（离场不过渡），后面的滑过来补位。 -->
        <TransitionGroup tag="ul" name="nbdev-tile" class="flex flex-wrap gap-2" :aria-label="label">
            <li v-for="item in items" :key="item.key" class="nbdev-tile relative size-16 shrink-0" :data-state="item.state" :aria-busy="item.state === 'uploading' || undefined">
                <button
                    v-if="item.state !== 'failed' && item.src !== null && !broken[item.key]"
                    type="button"
                    class="nbdev-tile-face block size-full overflow-hidden"
                    :disabled="item.state !== 'ready'"
                    :aria-label="`看大图：${displayLabel(item)}`"
                    :title="[displayLabel(item), details(item)].filter(Boolean).join(' · ')"
                    @click="previewKey = item.key"
                >
                    <!-- 按顶部裁切：截图的要点（标题、顶栏、报错）通常在上方。 -->
                    <img :src="item.src" alt="" class="size-full object-cover object-top" decoding="async" draggable="false" @error="broken = {...broken, [item.key]: true}">
                </button>
                <div v-else-if="item.state === 'ready' && item.missingText" class="nbdev-tile-face nbdev-secondary flex size-full flex-col items-center justify-center gap-0.5 p-1" :title="`${displayLabel(item)} · ${item.missingText}`" role="img" :aria-label="`${displayLabel(item)}：${item.missingText}`">
                    <span class="i-lucide-image-off size-4 shrink-0" aria-hidden="true" />
                    <span class="nbdev-tile-missing text-center" aria-hidden="true">{{ item.missingText }}</span>
                </div>
                <div v-else class="nbdev-tile-face flex size-full items-center justify-center" :title="item.error ?? displayLabel(item)" role="img" :aria-label="item.state === 'failed' ? `${item.name}没有附上` : `${displayLabel(item)}读不出`">
                    <span v-if="item.state === 'uploading'" class="i-lucide-image size-5 nbdev-secondary" aria-hidden="true" />
                    <span v-else class="i-lucide-image-off size-5 nbdev-danger" aria-hidden="true" />
                </div>
                <span v-if="item.badge" class="nbdev-tile-badge" data-tile-badge="true" aria-hidden="true">{{ item.badge }}</span>
                <div class="nbdev-tile-busy pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
                    <span class="i-lucide-loader-circle size-5 animate-spin motion-reduce:animate-none" />
                </div>
                <IconButton v-if="removable" class="nbdev-tile-remove absolute -right-2 -top-2" size="xs" variant="secondary" icon-class="i-lucide-x" :aria-label="`去掉 ${displayLabel(item)}`" :title="`去掉 ${displayLabel(item)}`" @click="emit('remove', item.key)" />
            </li>
        </TransitionGroup>
        <p v-for="item in failures" :key="item.key" class="nbdev-danger nbdev-small break-words" role="alert">{{ item.name }}：{{ item.error }}</p>
        <!-- 挡页面：只看，点开一张图看原图，关掉回到原处。 -->
        <ModalDialog :open="preview !== null" size="xl" :title="preview ? displayLabel(preview) : ''" @update:open="(open: boolean) => !open && (previewKey = null)">
            <figure v-if="preview" class="flex min-h-0 flex-col items-center gap-2">
                <img :src="preview.src!" :alt="preview.name" class="max-h-[70vh] max-w-full object-contain">
                <figcaption class="nbdev-note nbdev-num flex flex-wrap items-center justify-center gap-x-3">
                    <span v-if="details(preview)">{{ details(preview) }}</span>
                    <a :href="preview.src!" target="_blank" rel="noopener noreferrer" class="nbdev-accent hover:underline">在新标签页打开</a>
                </figcaption>
            </figure>
        </ModalDialog>
    </div>
</template>

<style scoped>
.nbdev-tile-face {
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}
.nbdev-tile-missing {
    font-size: var(--text-xs);
    line-height: 1.2;
}
.nbdev-tile-face:disabled {
    cursor: progress;
}
.nbdev-tile-remove {
    z-index: 2;
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
    box-shadow: 0 0 0 1px var(--divider);
}
/* 序号徽标贴左下角，避开顶部裁切要点与右上角去掉按钮；纯令牌配色兼容亮暗双态。 */
.nbdev-tile-badge {
    position: absolute;
    left: 3px;
    bottom: 3px;
    z-index: 1;
    pointer-events: none;
    max-width: calc(100% - 6px);
    height: 17px;
    line-height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--panel-surface) 88%, transparent);
    color: var(--text-main);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 18%, transparent);
    font-size: var(--text-2xs);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    backdrop-filter: blur(4px);
}
/* 上传中：预览图上盖一层面色与转圈；传完同一格淡掉遮罩，格子不动。 */
.nbdev-tile-busy {
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--panel-surface) 55%, transparent);
    color: var(--text-secondary);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.nbdev-tile[data-state="uploading"] .nbdev-tile-busy {
    opacity: 1;
}
.nbdev-tile-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.nbdev-tile-enter-from {
    opacity: 0;
}
.nbdev-tile-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
/* 离场立刻离开：脱离文档流，后面的格子才能马上滑过来补位。 */
.nbdev-tile-leave-active {
    position: absolute;
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-tile-busy, .nbdev-tile-enter-active, .nbdev-tile-move {
        transition: none;
    }
}
</style>
