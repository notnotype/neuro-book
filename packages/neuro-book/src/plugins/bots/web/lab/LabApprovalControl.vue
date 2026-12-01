<script setup lang="ts">
/**
 * 夹具里审批模式一行用的控件：`nbook.agent` 的真组件，值放在这里，选了就换（不写会话）。产品里这一行由 `approvalModeControlKey`
 * 交出的宿主包好的组件画，它读写会话；那一层的界面在 agent 的 `ApprovalModeControl` 场景里看。
 */
import {computed, ref} from "vue";
import {useText} from "@notnotype/nb-ui/text-port";

import {approvalOptionViews} from "nbook/plugins/agent/web/approval-mode-control";
import ApprovalModeControl from "nbook/plugins/agent/web/components/ApprovalModeControl.vue";

defineProps<{sessionId: string; report: (subject: string, failure: {reason: string}) => void}>();

const port = useText();
const options = computed(() => approvalOptionViews(port));
const value = ref("allow-writes");
</script>

<template>
    <ApprovalModeControl :options="options" :value="value" @select="(key: string) => (value = key)" />
</template>
