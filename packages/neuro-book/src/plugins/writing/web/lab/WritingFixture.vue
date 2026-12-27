<script setup lang="ts">
/**
 * 写作在窗口里的几块：稿面上缘的胶囊、运行视图里的候选稿与动作、“写这一章”窗口。运行与文字在内存里（`sample-run.ts`），会话是真的。
 *
 * 每个场景给一份 `SampleOptions` 和画法：`panel` 把候选稿与动作放进真实的运行视图（产品里就是这样挂的），`part` 只画那一块，
 * `paper` 把胶囊浮在一张稿纸上，`dialog` 打开窗口。英文场景的 id 以 `-english` 结尾。
 */
import {defineComponent, h, ref, shallowRef} from "vue";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {InlineChapterSource} from "nbook/plugins/inline-ai/shared/contracts";
import WorkflowRunPanel from "nbook/plugins/workflow/web/components/WorkflowRunPanel.vue";
import {workflowCatalogs} from "nbook/plugins/workflow/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import DraftActions from "../components/DraftActions.vue";
import DraftArtifact from "../components/DraftArtifact.vue";
import DraftCapsule from "../components/DraftCapsule.vue";
import StartDraftDialog from "../components/StartDraftDialog.vue";
import {writingCatalogs} from "../text";
import {CHAPTER, sampleWriting} from "./sample-run";
import type {SampleOptions} from "./sample-run";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();

type View = "panel" | "artifact" | "actions" | "paper" | "dialog";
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
    refining: {view: "paper", tier: "quality", state: "running", versions: ["v0", "v1"]},
    finished: {view: "paper", tier: "fast", state: "completed", versions: ["v0"]},
    failed: {view: "paper", tier: "quality", state: "failed", versions: []},
    outline: {view: "dialog", tier: "fast", state: "completed", versions: []},
};
const scene = SCENES[props.scene.replace(/-english$/u, "")]!;

const engine = createHostTextEngine({locale: props.scene.endsWith("-english") ? "en-US" : "zh-CN"});
engine.register("nbook.writing", writingCatalogs.catalogs, writingCatalogs.source);
engine.register("nbook.workflow", workflowCatalogs.catalogs, workflowCatalogs.source);
provideHostText(engine.port);

const {session, handle} = sampleWriting({...scene, record});
if (scene.view === "dialog") session.dialog.value = {target: CHAPTER, name: "第 12 章 渡口"};

const bound = (component: typeof DraftArtifact | typeof DraftActions) => defineComponent({
    props: {handle: {type: Object, required: true}},
    setup: () => () => h(component, {session, handle}),
});
const parts = {artifact: bound(DraftArtifact), actions: bound(DraftActions)};
const selected = ref<string | null>(null);

const source: InlineChapterSource = {
    open: () => ({knowing: shallowRef([]), foreshadows: shallowRef([]), beats: shallowRef([
        {id: "b1", title: "渡口", detail: "沈砚戌时赶到渡口，船家不肯渡", written: false},
        {id: "b2", title: "铜符", detail: "他拿出半枚铜符，船家认出来", written: false},
        {id: "b3", title: "上船", detail: "船家答应在灯灭之前送他过河", written: false},
    ])}) as unknown as ReturnType<InlineChapterSource["open"]>,
};
const PAPER = ["雨是在戌时落下来的。沈砚赶到渡口时，船家正把最后一盏灯笼摘下来，灯油顺着竹骨往下滴。", "“今夜不渡了。”船家头也不抬，“水涨了三尺，过不去。”"];
</script>

<template>
    <div v-if="scene.view === 'panel'" class="writing-fixture__panel" data-lab-subject>
        <WorkflowRunPanel :handle="handle" :parts="parts" :selected="selected" @update:selected="(id: string | null) => (selected = id)" />
    </div>
    <DraftArtifact v-else-if="scene.view === 'artifact'" class="w-full" data-lab-subject :session="session" :handle="handle" />
    <DraftActions v-else-if="scene.view === 'actions'" data-lab-subject :session="session" :handle="handle" />
    <div v-else-if="scene.view === 'paper'" class="writing-fixture__paper" data-lab-subject>
        <div class="writing-fixture__edge"><DraftCapsule :session="session" :address="CHAPTER.address" /></div>
        <div class="writing-fixture__text"><p v-for="line in PAPER" :key="line">{{ line }}</p></div>
    </div>
    <div v-else data-lab-subject><StartDraftDialog :session="session" :source="source" /></div>
</template>

<style scoped>
.writing-fixture__panel {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.writing-fixture__paper {
    width: 100%;
    min-height: 100%;
}

/* 产品里胶囊挂在控件不占高度的一条里，这里照样给它一个定位的容器。 */
.writing-fixture__edge {
    position: relative;
    height: 0;
}

.writing-fixture__text {
    max-width: 680px;
    margin-inline: auto;
    padding: 64px 24px;
    font-family: var(--font-display);
    font-size: 17px;
    line-height: 2;
}
</style>
