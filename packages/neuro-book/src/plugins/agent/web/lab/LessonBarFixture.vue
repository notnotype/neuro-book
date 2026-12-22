<script setup lang="ts">
/** “学一遍”那一条的 Lab 夹具：放在一块对话宽的地方（`-narrow` 结尾 390px 宽），事件记进事件栏。 */
import LessonBar from "nbook/plugins/agent/web/components/LessonBar.vue";
import type {LessonState} from "nbook/plugins/agent/web/lesson";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const state = ((props.input?.props as {state?: LessonState} | undefined)?.state ?? {kind: "skipped"}) as Exclude<LessonState, {kind: "off"}>;
</script>

<template>
    <div :class="props.scene.endsWith('-narrow') ? 'w-[min(390px,100%)]' : 'w-[min(480px,100%)]'" class="py-4">
        <LessonBar :state="state" @skip="record('skip')" @close="record('close')" @starter="(text: string) => record('starter', text)" />
    </div>
</template>
