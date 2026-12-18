<script setup lang="ts">
/**
 * 章节目录的夹具：注入 canon 的翻译端口（`canon-text.ts`）。折叠的卷是场景的双向绑定，由 Lab 管；`open`、`visible`、`retry`
 * 记成事件。侧栏的宽度给 `min(20rem, 100%)`：390 宽的手机画布上不溢出舞台；高度给定，目录在自己里面滚（视图声明 `layout: "fill"`）。
 */
import ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ChaptersView>(() => props.input, ["open", "visible", "retry"]);
</script>

<template>
    <ChaptersView data-lab-subject class="h-96 w-[min(20rem,100%)]" v-bind="subject.bindings.value" />
</template>
