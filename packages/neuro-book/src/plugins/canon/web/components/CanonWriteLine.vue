<script setup lang="ts">
/**
 * 对话里写设定调用展开后的内容（同名 .md）：这一次写了什么的一句话，与审批卡上的同一句。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {canonWriteApproval} from "../approval";

const props = withDefaults(defineProps<{
    call: ToolCallView;
    /** 包装组件传来的会话编号；这里不用它，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>(), {sessionId: null});

const port = useText();
const summary = computed(() => {
    const card = canonWriteApproval(props.call.args, {text: (value) => port.t(value)});
    return typeof card?.summary === "string" ? card.summary : "";
});
</script>

<template>
    <p v-if="summary !== ''" class="canon-write-line" data-canon-write-line>{{ summary }}</p>
</template>

<style scoped>
.canon-write-line {
    margin: 0;
    padding: var(--space-1) 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.5;
    overflow-wrap: anywhere;
}
</style>
