<script setup lang="ts">
/**
 * 运行视图里的候选稿与动作。运行与文字在内存里（`sample-run.ts`），会话是真的。
 *
 * 每个场景给一份 `SampleOptions` 和画法：`panel` 把候选稿与动作放进真实的运行视图（产品里就是这样挂的），别的只画那一块。英文场景的 id
 * 以 `-english` 结尾。
 */
import {defineComponent, h, ref} from "vue";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import WorkflowRunPanel from "nbook/plugins/workflow/web/components/WorkflowRunPanel.vue";
import {workflowCatalogs} from "nbook/plugins/workflow/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import DraftActions from "../components/DraftActions.vue";
import DraftArtifact from "../components/DraftArtifact.vue";
import {writingCatalogs} from "../text";
import {sampleWriting} from "./sample-run";
import type {SampleOptions} from "./sample-run";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();

type View = "panel" | "artifact" | "actions";
type Scene = Omit<SampleOptions, "record"> & {readonly view: View; readonly selected?: string};
const LIVE = "雨是在戌时落下来的。沈砚赶到渡口时，船家正把最后一盏灯笼摘下来，灯油顺着竹骨往下滴。\n\n“今夜不渡了。”船家头也不抬，“水涨了三尺，";
const DONE = {state: "completed", versions: ["v0", "v1", "v2"]} as const;
const SCENES: Readonly<Record<string, Scene>> = {
    loop: {view: "panel", tier: "quality", ...DONE},
    single: {view: "panel", tier: "fast", state: "completed", versions: ["v0"]},
    writing: {view: "panel", tier: "fast", state: "running", versions: [], live: LIVE},
    versions: {view: "artifact", tier: "quality", ...DONE},
    "rolled-back": {view: "artifact", tier: "quality", ...DONE, rolledBack: true},
    ready: {view: "actions", tier: "quality", ...DONE},
    changed: {view: "actions", tier: "quality", ...DONE, changed: true},
};
const scene = SCENES[props.scene.replace(/-english$/u, "")]!;

const engine = createHostTextEngine({locale: props.scene.endsWith("-english") ? "en-US" : "zh-CN"});
engine.register("nbook.writing", writingCatalogs.catalogs, writingCatalogs.source);
engine.register("nbook.workflow", workflowCatalogs.catalogs, workflowCatalogs.source);
provideHostText(engine.port);

const {session, handle} = sampleWriting({...scene, record});

const bound = (component: typeof DraftArtifact | typeof DraftActions) => defineComponent({
    props: {handle: {type: Object, required: true}},
    setup: () => () => h(component, {session, handle}),
});
const parts = {artifact: bound(DraftArtifact), actions: bound(DraftActions)};
const selected = ref<string | null>(null);
</script>

<template>
    <div v-if="scene.view === 'panel'" class="writing-fixture__panel" data-lab-subject>
        <WorkflowRunPanel :handle="handle" :parts="parts" :selected="selected" @update:selected="(id: string | null) => (selected = id)" />
    </div>
    <DraftArtifact v-else-if="scene.view === 'artifact'" class="w-full" data-lab-subject :session="session" :handle="handle" />
    <DraftActions v-else data-lab-subject :session="session" :handle="handle" />
</template>

<style scoped>
.writing-fixture__panel {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
}
</style>
