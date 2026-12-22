<script setup lang="ts">
/**
 * 伏笔脉络轴的工具条：看法、需留心、搜索、卷是受控的模型。注入剧情的翻译端口（`plot-text.ts`）。
 */
import ForeshadowToolbar from "nbook/plugins/plot/web/components/ForeshadowToolbar.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const subject = useLabSubject<typeof ForeshadowToolbar>(() => props.input, ["update:lens", "update:attention", "update:query", "update:volume", "create"]);
</script>

<template>
    <ForeshadowToolbar data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
