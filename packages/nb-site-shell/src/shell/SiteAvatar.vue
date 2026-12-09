<script setup lang="ts">
import {computed, shallowRef, watch} from "vue";

const props = withDefaults(defineProps<{name: string; src?: string | null; size?: number}>(), {src: null, size: 22});

const failed = shallowRef(false);
watch(
    () => props.src,
    () => {
        failed.value = false;
    },
);

/** 地址是账号持有人填的：跨源只认 `https:` 与 `data:`，明文请求不发。 */
function displayable(src: string): boolean {
    try {
        const url = new URL(src, window.location.href);
        return url.protocol === "https:" || url.protocol === "data:" || url.origin === window.location.origin;
    } catch {
        return false;
    }
}

const image = computed(() => (!failed.value && props.src && displayable(props.src) ? props.src : undefined));
const initial = computed(() => Array.from(props.name)[0] ?? "");

function onError(event: Event): void {
    // 换过地址之后，上一张图迟到的失败事件不算在新地址上。
    if ((event.target as HTMLImageElement).getAttribute("src") === image.value) failed.value = true;
}
</script>

<template>
    <span class="nb-site-avatar" :style="{'--nb-site-avatar-size': `${props.size}px`}" aria-hidden="true" data-nb-site-avatar>
        <img v-if="image !== undefined" :key="image" :src="image" alt="" referrerpolicy="no-referrer" decoding="async" @error="onError">
        <template v-else>{{ initial }}</template>
    </span>
</template>

<style scoped>
.nb-site-avatar {
    display: grid;
    flex: none;
    place-items: center;
    overflow: hidden;
    width: var(--nb-site-avatar-size);
    height: var(--nb-site-avatar-size);
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: max(var(--text-xs), calc(var(--nb-site-avatar-size) * 0.42));
    font-weight: var(--weight-medium);
    line-height: 1;
}

.nb-site-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}
</style>
