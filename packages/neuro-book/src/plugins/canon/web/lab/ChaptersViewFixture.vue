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
import {acceptingEditor as editable} from "./xingxia-outline";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ChaptersView>(() => props.input, ["open", "open-aside", "refused", "retry"]);

const EDITORS: Readonly<Record<string, ChaptersEditor>> = {
    "editable": editable,
    "editable-blocked": {...editable, blocked: "世界只读"},
    "empty-editable": editable,
    "book": editable,
    "book-outlined": editable,
};
const editor = computed(() => EDITORS[props.scene] ?? null);
/** 定稿的两个场景画成左岛：与设计稿同宽、同底色，占满画布高。 */
const island = computed(() => props.scene.startsWith("book"));
</script>

<template>
    <ChaptersView data-lab-subject v-bind="subject.bindings.value" :style="island ? {height: 'min(848px, calc(100dvh - 16px))'} : undefined" :class="island ? 'w-[min(274px,100%)] rounded-[var(--radius-panel)] border border-[color:var(--divider)] bg-[var(--bg-sidebar)]' : 'h-96 w-[min(20rem,100%)]'" :editor="editor" />
</template>
