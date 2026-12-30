<script setup lang="ts">
/**
 * 章节目录的夹具：注入 canon 的翻译端口（`canon-text.ts`）。折叠的卷与显示方式是场景的双向绑定，由 Lab 管；`open`、`refused`、`retry`
 * 这些记成事件。侧栏的宽度给 `min(20rem, 100%)`：390 宽的手机画布上不溢出舞台；高度给定，目录在自己里面滚（视图声明 `layout: "fill"`）。
 * 场景的输入只能是数据，改章与卷的入口由场景 id 定（见 `EDITORS`）：写入都答应、目录不变，只看新建、改名、菜单、拖动与确认框的样子。
 */
import {computed, shallowRef} from "vue";

import type {ChaptersEditor} from "nbook/plugins/canon/web/components/chapters/chapters-edit";
import type {ChaptersTools} from "nbook/plugins/canon/web/components/chapters/chapters-options";
import ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";
import {acceptingEditor as editable} from "./xingxia-outline";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ChaptersView>(() => props.input, ["open", "keep", "open-aside", "beat", "refused", "retry"]);

const EDITORS: Readonly<Record<string, ChaptersEditor>> = {
    "editable": editable,
    "editable-blocked": {...editable, blocked: "世界只读"},
    "empty-editable": editable,
    "r3": editable,
    "r3-long": editable,
    "r3-lines": editable,
    "book": editable,
    "book-outlined": editable,
};
const editor = computed(() => EDITORS[props.scene] ?? null);
/** 定稿的两个场景画成左岛：与设计稿同宽、同底色，占满画布高。 */
const island = computed(() => props.scene.startsWith("book") || props.scene.startsWith("r3"));
/** 全书查找、导出与面板的几项：只看菜单与底栏里的样子，点了不做事。 */
const tools: ChaptersTools = {find: {shortcut: "Ctrl+Shift+F", run: () => undefined}, exportBook: () => undefined, panel: {maximized: false, float: () => undefined, toggleMaximized: () => undefined}};
/** 点一章就换过去：换章时纸片滑动、列表不跳要在这里看。 */
const active = shallowRef<string | null>(null);
const pick = (chapter: string): void => {
    active.value = chapter;
};
</script>

<template>
    <ChaptersView data-lab-subject v-bind="{...subject.bindings.value, ...(active === null ? {} : {active})}" :style="island ? {height: 'min(848px, calc(100dvh - 16px))'} : undefined" :class="island ? 'w-[min(275px,100%)] rounded-[var(--radius-panel)] bg-[var(--bg-sidebar)]' : 'h-96 w-[min(20rem,100%)]'" :editor="editor" :tools="island ? tools : null" v-on="island ? {open: pick, keep: pick, beat: pick} : {}" />
</template>
