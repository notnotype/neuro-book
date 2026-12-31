<script setup lang="ts">
/** 运行页底边的“打开这一章”（同名 .md）：拆好了在那里写进节拍，没拆成在那里改粗纲。 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import {chapterOfSplit} from "../../../shared/split";
import {usePlotText} from "../../text";

defineOptions({name: "SplitRunOpen"});

const props = defineProps<{handle: WorkflowRunHandle}>();
const emit = defineEmits<{open: [chapter: string]}>();

const text = usePlotText();
const chapter = computed(() => (props.handle.summary.value === null ? null : chapterOfSplit(props.handle.summary.value)));
</script>

<template>
    <Button v-if="chapter !== null" size="sm" data-split-run-open @click="emit('open', chapter)">{{ text("cheat.split.runOpen") }}</Button>
</template>
