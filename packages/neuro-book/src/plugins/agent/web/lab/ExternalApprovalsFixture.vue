<script setup lang="ts">
/**
 * 外部 Agent 审批卡的 Lab 夹具：按场景给几个等批准的事项，答一个就从队列里拿掉，可以在 Lab 里看换事项与淡出；“重新排上”把队列
 * 复原。卡传送到画布、固定在底部。样本见 `external-approval-samples.ts`，`english` 用英文界面。
 */
import {shallowRef} from "vue";

import type {PendingApprovalView} from "@notnotype/nb-agent-ui";
import {Button} from "@notnotype/nb-ui/components";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import ExternalApprovals from "nbook/plugins/agent/web/components/ExternalApprovals.vue";

import {externalApprovalSamples} from "./external-approval-samples";

const props = defineProps<{scene: string; input?: LabSceneInput}>();

/** 场景输入给的事项（Lab 能改）；读不到时按场景取样本。 */
const initial = (): PendingApprovalView[] => [...((props.input?.props?.["items"] as PendingApprovalView[] | undefined) ?? externalApprovalSamples(props.scene))];
const items = shallowRef(initial());
const answered = shallowRef<string[]>([]);
function onAnswer(id: string, answer: {decision: string}): void {
    answered.value = [...answered.value, `${id}：${answer.decision}`];
    items.value = items.value.filter((item) => item.id !== id);
}
function reset(): void {
    items.value = initial();
}
</script>

<template>
    <div class="flex flex-col items-start gap-2 text-sm">
        <Button size="sm" variant="secondary" :disabled="items.length > 0" @click="reset">重新排上</Button>
        <p class="text-[var(--text-muted)]" data-lab-answered>{{ answered.join("，") }}</p>
        <ExternalApprovals :items="items" @answer="onAnswer" />
    </div>
</template>
