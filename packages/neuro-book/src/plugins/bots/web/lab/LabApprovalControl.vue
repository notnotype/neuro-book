<script setup lang="ts">
/**
 * 夹具里审批模式一行用的替身：按 `nbook.agent` 交出的控件的公开属性（`ApprovalModeControlProps`）收会话 id 与 `report`，画一个同宽的
 * 下拉，四档的名字取 agent 目录里对话菜单的那几条；值放在这里、选了就换（不写会话）。产品里这一行由 `approvalModeControlKey` 交出的
 * 组件画，真控件的样子与读取中、停用、写入中在 agent 的 `ApprovalModeControl` 场景里看；这里不引用 agent 的网页组件，它的内部改了
 * 这个夹具不受影响。
 */
import {Select} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref} from "vue";

import type {ApprovalModeControlProps} from "nbook/plugins/agent/shared/contracts";
import {agentText} from "nbook/plugins/agent/shared/text";

defineProps<ApprovalModeControlProps>();

const port = useText();
const MODES = [
    {value: "ask", label: agentText("conversation.approval.ask.label")},
    {value: "allow-writes", label: agentText("conversation.approval.allowWrites.label")},
    {value: "auto", label: agentText("conversation.approval.auto.label")},
    {value: "yolo", label: agentText("conversation.approval.yolo.label")},
] as const;
const options = computed(() => MODES.map((mode) => ({value: mode.value, label: port.t(mode.label)})));
const value = ref("allow-writes");
</script>

<template>
    <!-- 根要是元素：这一行在 BotMainGroup 的 <Transition> 里换出换入，Select 的根不是单个元素，直接当根时动画不了。真控件的根也是 div。 -->
    <div data-lab-approval-control>
        <Select v-model="value" :options="options" size="sm" :aria-label="port.t(agentText('approvalControl.label'))" />
    </div>
</template>
