<script setup lang="ts">
import UiKitShowcase from "../components/UiKitShowcase.vue";
import type {LabFixtureProps} from "../lab-subject";

defineProps<LabFixtureProps>();

/**
 * UiKitShowcase 的 fixture。展示台不接 props，演示数据都在组件内部，所以这里只负责挂载。
 */
</script>

<template>
    <UiKitShowcase data-lab-subject />
</template>
