<script setup lang="ts">
/** 一份设定在各卷牵涉几处剧情的小柱（说明在 `GalleryPage.md`）。 */
import {computed} from "vue";

import {useCanonText} from "../../text";

const props = defineProps<{counts: readonly number[]; volumes: readonly string[]}>();
const text = useCanonText();
const peak = computed(() => Math.max(1, ...props.counts));
const label = computed(() => props.counts.map((count, index) => text("gallery.perVolume", {volume: props.volumes[index] ?? "", count})).join(text("gallery.join")));
</script>

<template>
    <span class="gallery-bars" role="img" :aria-label="label" :title="label">
        <span v-for="(count, index) in props.counts" :key="index" class="gallery-bars__bar" :data-empty="count === 0 ? '' : undefined" :data-peak="count === peak ? '' : undefined" :style="{height: count === 0 ? '2px' : `${String(Math.max(4, Math.round((count / peak) * 14)))}px`}"></span>
    </span>
</template>

<style scoped>
.gallery-bars {
    display: inline-flex;
    height: 14px;
    align-items: flex-end;
    gap: 2px;
}

.gallery-bars__bar {
    width: 3px;
    border-radius: 1px;
    background: color-mix(in srgb, var(--accent-main) 55%, transparent);
}

.gallery-bars__bar[data-peak] {
    background: var(--accent-main);
}

.gallery-bars__bar[data-empty] {
    background: var(--border-strong);
}
</style>
