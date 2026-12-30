<script setup lang="ts">
/**
 * 会话由谁托管（同名 .md）：名单每一行右侧同一列的一枚小标，NeuroBook 淡、外部引擎用品牌原色，不看标题也分得清是哪一家。
 */
import {computed, ref, watch} from "vue";

import type {AgentHostView} from "../types";

const props = defineProps<{host: AgentHostView}>();

const icon = computed(() => props.host.icon);
/** 品牌图取不到时退回通用图标，这一格不空着。 */
const broken = ref(false);
watch(() => (icon.value.kind === "image" ? icon.value.src : null), () => {
    broken.value = false;
});
/** 加引号：data 地址里可能有空格、括号，不加引号的 `url()` 会在那里断开。 */
const mask = computed(() => (icon.value.kind === "mask" ? {"--acv-host-src": `url("${icon.value.src.replace(/"/gu, "%22")}")`} : undefined));
</script>

<template>
    <span class="acv-host" role="img" :aria-label="props.host.label" :title="props.host.label" :data-session-host="props.host.key">
        <img v-if="icon.kind === 'image' && !broken" :src="icon.src" alt="" class="acv-host__glyph" @error="broken = true">
        <span v-else-if="icon.kind === 'mask'" class="acv-host__glyph acv-host__glyph--mask" :style="mask" />
        <span v-else :class="icon.kind === 'class' ? icon.name : 'i-lucide-square-terminal'" class="acv-host__glyph" />
    </span>
</template>

<style scoped>
.acv-host {
    display: inline-flex;
    flex: 0 0 16px;
    align-items: center;
    justify-content: center;
    height: 16px;
    color: var(--text-muted);
}

.acv-host__glyph {
    display: block;
    width: 14px;
    height: 14px;
    /* 有的品牌图自带白底：暗色下是一枚小圆角的应用图标，不是一块白方块。 */
    border-radius: 4px;
    object-fit: contain;
}

/* 自家的那一枚最常见：淡一档，外部引擎的品牌色才跳得出来。 */
.acv-host__glyph--mask {
    background: currentColor;
    opacity: 0.58;
    mask: var(--acv-host-src) center / contain no-repeat;
}
</style>
