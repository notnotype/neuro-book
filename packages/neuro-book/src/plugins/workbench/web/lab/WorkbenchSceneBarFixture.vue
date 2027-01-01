<script setup lang="ts">
/** 场景顶栏没有自己的根元素，三段是标题栏三栏网格的格子：这里给一条同样三栏、按场景的宽画的 44 像素横条。 */
import WorkbenchSceneBar from "nbook/plugins/workbench/web/components/WorkbenchSceneBar.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof WorkbenchSceneBar>(() => props.input, ["select-menu", "menu-open", "open-book", "open-project", "select-scene", "set-mode", "set-appearance", "toggle-settings", "run-item", "focus-waiting-bot"]);
</script>

<template>
    <div data-lab-subject class="grid h-11 max-w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center" :style="{width: `${String(subject.bindings.value.width)}px`}">
        <WorkbenchSceneBar v-bind="subject.bindings.value" />
    </div>
</template>
