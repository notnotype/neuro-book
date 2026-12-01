<script setup lang="ts">
/** bot 的圆头像（同名 .md）：图取不到时画名字的第一个字。 */
import {computed, ref, watch} from "vue";

const props = defineProps<{
    src: string | null;
    name: string;
    size: number;
}>();

/** 这个地址加载失败过；换了地址再试。 */
const broken = ref(false);
watch(() => props.src, () => {
    broken.value = false;
});
const initial = computed(() => [...props.name.trim()][0] ?? "");
</script>

<template>
    <span class="bot-avatar" :style="{width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.45)}px`}" data-bot-avatar-image>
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
    border-radius: 50%;
    background: var(--bg-hover);
    color: var(--text-secondary);
    line-height: 1;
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
