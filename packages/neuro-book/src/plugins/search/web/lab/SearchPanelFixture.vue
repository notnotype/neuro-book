<script setup lang="ts">
import {onBeforeUnmount, shallowRef, watch} from "vue";

import SearchPanel from "nbook/plugins/search/web/components/SearchPanel.vue";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {createLabSearchController} from "./fixture-data";
import type {SearchLabPreset} from "./fixture-data";

const props = defineProps<LabFixtureProps>();

function presetOf(scene: string): SearchLabPreset {
    if (scene === "replace-diff") return "replace-diff";
    if (scene === "batch-done") return "batch-done";
    if (scene === "empty-filtered") return "empty-filtered";
    if (scene === "error") return "error";
    if (scene === "english") return "english";
    return "browse";
}

const modeOf = (): "modal" | "split" => {
    const inputMode = props.input?.props?.mode;
    if (inputMode === "split" || inputMode === "modal") return inputMode;
    return props.scene === "split" ? "split" : "modal";
};

const controller = shallowRef(createLabSearchController(presetOf(props.scene)));

watch(() => props.scene, (next) => {
    controller.value.dispose();
    controller.value = createLabSearchController(presetOf(next));
});

onBeforeUnmount(() => {
    controller.value.dispose();
});
</script>

<template>
    <SearchPanel
        data-lab-subject
        class="h-full w-full"
        :controller="controller"
        :mode="modeOf()"
    />
</template>
