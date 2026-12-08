<script setup lang="ts">
/**
 * 强行解除对话框的夹具：注入 canon 的翻译端口（`canon-text.ts`）；开关是场景的双向绑定，由 Lab 管。`run` 是函数，场景的 JSON 输入
 * 放不下，按场景 id 在这里给：`saving` 点了一直等，`failed` 点了留下一句原因，别的点了成功。
 */
import BreakExclusiveDialog from "nbook/plugins/canon/web/components/revisions/BreakExclusiveDialog.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof BreakExclusiveDialog>(() => props.input, []);
const run = (): Promise<string | null> => (props.scene === "saving" ? new Promise<string | null>(() => undefined) : Promise.resolve(props.scene === "failed" ? "世界已断开" : null));
</script>

<template>
    <BreakExclusiveDialog data-lab-subject v-bind="subject.bindings.value" :run="run" />
</template>
