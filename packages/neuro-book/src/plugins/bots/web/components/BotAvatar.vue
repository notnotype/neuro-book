<script setup lang="ts">
/** bot 的头像（同名 .md）：缺省为圆头像，传 `shape="square"` 时为圆角方头像；图取不到时画名字的第一个字。 */
import {computed, ref, watch} from "vue";

const props = withDefaults(defineProps<{
    src: string | null;
    name: string;
    size: number;
    shape?: "circle" | "square";
}>(), {
    shape: "circle",
});

/** 这个地址加载失败过；换了地址再试。 */
const broken = ref(false);
watch(() => props.src, () => {
    broken.value = false;
});
const initial = computed(() => [...props.name.trim()][0] ?? "");
const radius = computed(() => (props.shape === "square" ? `${Math.max(6, Math.round(props.size * 0.24))}px` : "50%"));
</script>

<template>
    <span class="bot-avatar" :class="{'bot-avatar--square': shape === 'square'}" :style="{width: `${size}px`, height: `${size}px`, borderRadius: radius, fontSize: `${Math.round(size * 0.45)}px`}" data-bot-avatar-image>
        <img v-if="src !== null && !broken" :src="src" alt="" draggable="false" @error="broken = true" />
        <span v-else class="bot-avatar__initial" aria-hidden="true">{{ initial }}</span>
    </span>
</template>

<style scoped>
.bot-avatar {
    display: inline-grid;
    flex-shrink: 0;
    place-items: center;
    overflow: hidden;
    background: var(--bg-hover);
    color: var(--text-secondary);
    line-height: 1;
}

.bot-avatar--square {
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--text-main) 10%, transparent);
    background: var(--bg-subtle);
}

.bot-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.bot-avatar__initial {
    font-weight: var(--weight-strong);
}
</style>
