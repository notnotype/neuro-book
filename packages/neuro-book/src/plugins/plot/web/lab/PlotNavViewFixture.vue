<script setup lang="ts">
/** 侧栏“剧情”分节的内容，画在侧栏那么宽的一列里；点入口与侧开记成事件。 */
import PlotNavView from "nbook/plugins/plot/web/components/PlotNavView.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const subject = useLabSubject<typeof PlotNavView>(() => props.input, ["open", "open-aside"]);
</script>

<template>
    <div class="w-full max-w-[275px] bg-[var(--bg-sidebar)] py-2">
        <PlotNavView data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
