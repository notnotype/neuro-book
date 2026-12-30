<script setup lang="ts">
/**
 * 整张运行视图的场景：真实的 `WorkflowRunPanel` 接内存里的一次运行（`panel-samples.ts`），档位、产物与动作按产品里的插槽放进去。
 * 场景 id 的第一段是哪次运行，带 `timeline` 的先看耗时时间线；`agents` 上面多一条对话消息，画发起这次运行的聊天卡。
 */
import {computed, defineComponent, h, ref} from "vue";

import {ViewSwitch} from "@notnotype/nb-ui/components";
import {WorkflowCompactCard} from "@notnotype/nb-workflow-ui/vue";

import {useLabEventSink, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import WorkflowRunPanel from "../components/WorkflowRunPanel.vue";
import {workflowCatalogs} from "../text";
import {PANEL_SAMPLES, panelHandle} from "./panel-samples";
import SampleActions from "./SampleActions.vue";
import SampleArtifact from "./SampleArtifact.vue";

const props = defineProps<LabFixtureProps>();
const engine = createHostTextEngine({locale: "zh-CN"});
engine.register("nbook.workflow", workflowCatalogs.catalogs, workflowCatalogs.source);
provideHostText(engine.port);

const key = props.scene.split("-")[0] as keyof typeof PANEL_SAMPLES;
const sample = PANEL_SAMPLES[key] ?? PANEL_SAMPLES.writing;
const handle = panelHandle(sample, useLabEventSink());
const selected = ref<string | null>(sample.selected);

const tier = ref("l1");
const TierDock = defineComponent(() => () => h(ViewSwitch, {
    "size": "sm", "modelValue": tier.value, "ariaLabel": "档位",
    "options": [{value: "l0", label: "L0 极速直出", iconClass: "i-lucide-zap"}, {value: "l1", label: "L1 精修回环", iconClass: "i-lucide-repeat-2"}],
    "onUpdate:modelValue": (value: unknown) => (tier.value = String(value)),
}));
const parts = {artifact: SampleArtifact, actions: SampleActions, ...(key === "writing" ? {dock: TierDock} : {})};
const chat = computed(() => key === "agents");
</script>

<template>
    <div class="panel-fixture" data-lab-subject>
        <div v-if="chat" class="panel-fixture__chat">
            <p>三路代理已交叉质询完毕，收敛出 2 项分歧待拍板：</p>
            <WorkflowCompactCard :title="sample.title" tone="waiting" status-text="待拍板" :graph="handle.graph.value" :duration-ms="sample.took" @open="(node: string | null) => (selected = node ?? selected)" />
        </div>
        <WorkflowRunPanel :handle="handle" :parts="parts" :selected="selected" :initial-view="scene.endsWith('timeline') ? 'timeline' : 'graph'" @update:selected="(id: string | null) => (selected = id)" />
    </div>
</template>

<style scoped>
.panel-fixture {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--bg-main);
}

.panel-fixture__chat {
    flex: none;
    padding: var(--space-5) var(--space-5) 0;
}

.panel-fixture__chat p {
    margin: 0 0 var(--space-3);
    color: var(--text-secondary);
}
</style>
