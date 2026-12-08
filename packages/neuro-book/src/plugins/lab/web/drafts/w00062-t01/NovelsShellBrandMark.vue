<script setup lang="ts">
/**
 * NeuroBook 品牌图形徽记（草稿目录本地副本 ./neurobook-mark.svg）。
 * 以 CSS mask + currentColor 渲染，自动跟随主题明暗文字色，无字面颜色。
 */
const props = withDefaults(
    defineProps<{
        /** 旁边已有字标时作为纯装饰隐藏。 */
        decorative?: boolean;
    }>(),
    {
        decorative: true,
    },
);
</script>

<template>
    <span v-if="props.decorative" class="ns-brand-mark" aria-hidden="true" />
    <span v-else class="ns-brand-mark" role="img" aria-label="NeuroBook" />
</template>

<style scoped>
.ns-brand-mark {
    display: inline-block;
    flex: none;
    width: 22px;
    height: 22px;
    background-color: currentColor;
    -webkit-mask: url("./neurobook-mark.svg") no-repeat center / contain;
    mask: url("./neurobook-mark.svg") no-repeat center / contain;
}
</style>
