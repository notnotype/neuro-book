<script setup lang="ts">
/** 原位失败的诊断原文（同名 .md）：平时只有“详情”按钮，点开才显示；没有原文时什么都不画。 */
import {ref, useId} from "vue";

import {Button, Collapsible} from "@notnotype/nb-ui/components";
import {useUiText} from "@notnotype/nb-ui/text-port";

defineOptions({name: "FailureDetail"});

const props = withDefaults(defineProps<{
    detail: string | null;
    /** 跟着上面那段文字的对齐走：整块居中的失败页用 `center`，列表与设置行用 `start`。 */
    align?: "center" | "start";
}>(), {align: "center"});

const uiText = useUiText();
const open = ref(false);
const id = useId();
</script>

<template>
    <div v-if="props.detail !== null && props.detail !== ''" class="failure-detail" :class="{'failure-detail--start': props.align === 'start'}" data-failure-detail>
        <Button size="sm" variant="ghost" :aria-expanded="open" :aria-controls="id" data-failure-detail-toggle @click="open = !open">{{ uiText("notification.detail") }}</Button>
        <Collapsible :open="open">
            <pre :id="id" class="failure-detail__text nb-ui-scrollbar-thin" data-failure-detail-text>{{ props.detail }}</pre>
        </Collapsible>
    </div>
</template>

<style scoped>
.failure-detail {
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 100%;
}

.failure-detail--start {
    align-items: flex-start;
}

.failure-detail__text {
    max-width: 100%;
    max-height: 12lh;
    margin: var(--space-2) 0 0;
    overflow: auto;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.65;
    color: var(--text-main);
    text-align: start;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
}
</style>
