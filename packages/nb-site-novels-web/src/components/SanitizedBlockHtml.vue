<script setup lang="ts">
/**
 * 全包唯一允许使用 `v-html` 的组件（由 `tests/design-guards.test.ts` 守卫，t06 设计审查 I5）：
 * 仅接收后端净化器生成的 `renderedHtml`，并在挂载/更新后把服务端安全校验过的 `[data-color]` 属性映射到文字色。
 */
import {onMounted, onUpdated, ref} from "vue";

const props = defineProps<{
    readonly html: string;
}>();

const rootRef = ref<HTMLElement | null>(null);

const SAFE_COLOR = /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(?:rgb|hsl)a?\(\s*[0-9.%\s,/+-]{3,40}\))$/u;

function applyDataColors(): void {
    const root = rootRef.value;
    if (!root) return;
    const nodes = root.querySelectorAll<HTMLElement>("[data-color]");
    for (const el of nodes) {
        const raw = el.getAttribute("data-color")?.trim() ?? "";
        if (SAFE_COLOR.test(raw)) {
            el.style.color = raw;
        }
    }
}

onMounted(applyDataColors);
onUpdated(applyDataColors);
</script>

<template>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div ref="rootRef" class="novels-prose" v-html="props.html" />
</template>
