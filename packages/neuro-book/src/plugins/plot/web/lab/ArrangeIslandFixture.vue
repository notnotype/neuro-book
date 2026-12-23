<script setup lang="ts">
/** 编排景的右岛：三个页签与换页；两页的内容在产品里由编排页放进来，这里各放一句占位。 */
import {computed, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {createArrangeIsland} from "../beats/arrange-island";
import ArrangeIsland from "../components/beats/ArrangeIsland.vue";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const open = shallowRef(true);
const island = createArrangeIsland({hosted: () => true, visible: () => open.value, toggle: () => (open.value = !open.value)});
if (!props.scene.startsWith("closed")) island.page.value = {chapter: () => null, goChapter: () => undefined, untold: () => 14, ideas: () => 3};
const elementOf = (host: object | null) => (host instanceof HTMLElement ? host : null);
const poolHost = computed(() => elementOf(island.poolHost.value));
const ideasHost = computed(() => elementOf(island.ideasHost.value));
</script>

<template>
    <div class="h-full w-full">
        <ArrangeIsland data-lab-subject :island="island"><p class="p-4 text-[length:var(--text-sm)]">本章剧情</p></ArrangeIsland>
        <template v-if="island.page.value !== null">
            <Teleport v-if="poolHost !== null" :to="poolHost"><p class="p-4 text-[length:var(--text-sm)]">还没讲的拍</p></Teleport>
            <Teleport v-if="ideasHost !== null" :to="ideasHost"><p class="py-3 text-[length:var(--text-sm)]">待排的构想</p></Teleport>
        </template>
    </div>
</template>
