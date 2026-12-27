<script setup lang="ts">
/**
 * 章节目录的夹具：注入 canon 的翻译端口（`canon-text.ts`）。折叠的卷与细纲开关是场景的双向绑定，由 Lab 管；`open`、`refused`、`retry`
 * 这些记成事件。侧栏的宽度给 `min(20rem, 100%)`：390 宽的手机画布上不溢出舞台；高度给定，目录在自己里面滚（视图声明 `layout: "fill"`）。
 * 场景的输入只能是数据，改章与卷的入口由场景 id 定（见 `EDITORS`）：写入都答应、目录不变，只看新建、改名、菜单、拖动与确认框的样子。
 */
import {computed} from "vue";

import type {ChaptersEditor} from "nbook/plugins/canon/web/components/chapters/chapters-edit";
import ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ChaptersView>(() => props.input, ["open", "open-aside", "refused", "retry"]);

const accept = () => Promise.resolve({ok: true as const});
const editable: ChaptersEditor = {blocked: null, createChapter: accept, renameChapter: accept, moveChapter: accept, moveChapters: accept, deleteChapter: accept, createVolume: accept, renameVolume: accept, moveVolume: accept, deleteVolume: accept, undo: accept, redo: accept};
const EDITORS: Readonly<Record<string, ChaptersEditor>> = {
    "editable": editable,
    "editable-blocked": {...editable, blocked: "世界只读"},
    "empty-editable": editable,
};
const editor = computed(() => EDITORS[props.scene] ?? null);
</script>

<template>
    <ChaptersView data-lab-subject class="h-96 w-[min(20rem,100%)]" v-bind="subject.bindings.value" :editor="editor" />
</template>
