<script setup lang="ts">
const props = withDefaults(defineProps<{size?: number}>(), {size: 22});
</script>

<template>
    <span class="nb-site-brand-mark" :style="{width: `${props.size}px`, height: `${props.size}px`}" aria-hidden="true" data-nb-site-brand-mark />
</template>

<style scoped>
/* 用遮罩而不是 `<img>`：图形填 `currentColor`，原件里写死的颜色只在直接当图片用时生效。 */
.nb-site-brand-mark {
    display: inline-block;
    flex: none;
    background-color: currentColor;
    mask: url("./mark.svg") center / contain no-repeat;
}
</style>
