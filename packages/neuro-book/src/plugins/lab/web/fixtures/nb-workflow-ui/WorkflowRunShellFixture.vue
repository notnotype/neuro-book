<script setup lang="ts">
/**
 * WorkflowRunShell 的夹具：扮演宿主。选中、视图与展开由场景给初值、用户点了就写回输入；详情按选中的节点从样本里找，没有备好的就按图上的
 * 节点现拼一份。Lab 窗口的端口跟着窗口的语言走，所以按场景的 `locale` 另建一个。插槽放中性的占位内容：领域内容归流程的主人，包里不认识。
 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";
import {WorkflowRunShell} from "@notnotype/nb-workflow-ui/vue";
import type {WorkflowGraphNodeDetail} from "@notnotype/nb-workflow/protocol";

import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {triageDetail, worldBatchDetail} from "./samples";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof WorkflowRunShell>(() => props.input, ["update:selected", "update:view", "update:expanded", "stop", "retry-detail"]);

provideHostText(createHostTextEngine({locale: subject.bindings.value.locale === "en-US" ? "en-US" : "zh-CN"}).port);

const DETAILS: readonly WorkflowGraphNodeDetail[] = [triageDetail, worldBatchDetail];
const detail = computed(() => {
    const {graph, selected} = subject.bindings.value;
    const node = graph.nodes.find((item) => item.nodeId === selected);
    if (node === undefined) return null;
    return DETAILS.find((item) => item.node.nodeId === node.nodeId) ?? {runId: graph.runId, node, ...(node.ioPreview === undefined ? {} : {outputPreview: node.ioPreview})};
});
</script>

<template>
    <div class="h-full w-full">
        <WorkflowRunShell
            data-lab-subject
            v-bind="subject.bindings.value"
            :detail="detail"
            @update:selected="subject.write('model', 'selected', $event)"
            @update:view="subject.write('model', 'view', $event)"
            @update:expanded="subject.write('model', 'expanded', $event)"
        >
            <template v-if="subject.slots.value.actions" #actions>
                <Button size="sm">先扩容</Button>
                <Button size="sm" variant="primary">先回滚</Button>
            </template>
        </WorkflowRunShell>
    </div>
</template>
