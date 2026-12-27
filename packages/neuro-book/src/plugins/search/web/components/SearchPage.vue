<script setup lang="ts">
/**
 * 侧边分屏独立检索编辑页（`nbook.search.page`，同名 .md）：
 * - 与居中大浮窗共享同一 `SearchController` 实例，点击「在侧边展开对照页」后原位迁移至此；
 * - 保留左侧整幅宽敞的检索与安全替换台，与右侧真实编辑器稿纸实时对照。
 */
import type {SearchController} from "../search-controller";
import SearchPanel from "./SearchPanel.vue";

defineOptions({name: "SearchPage"});

const props = defineProps<{
    controller: SearchController;
}>();
</script>

<template>
    <section
        class="flex h-full min-h-0 w-full flex-col overflow-hidden"
        data-search-page
        data-page-rendered
    >
        <SearchPanel
            :controller="props.controller"
            mode="split"
            :focus-seq="props.controller.openSeq.value"
        />
    </section>
</template>
