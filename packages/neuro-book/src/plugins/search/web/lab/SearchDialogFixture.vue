<script setup lang="ts">
import {onBeforeUnmount, shallowRef, watch} from "vue";

import SearchDialog from "nbook/plugins/search/web/components/SearchDialog.vue";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {createLabSearchController} from "./fixture-data";
import type {SearchLabPreset} from "./fixture-data";

const props = defineProps<LabFixtureProps>();

function presetOf(scene: string): SearchLabPreset {
    if (scene === "replace-diff") return "replace-diff";
    if (scene === "batch-done") return "batch-done";
    if (scene === "english") return "english";
    return "browse";
}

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
    <SearchDialog data-lab-subject :controller="controller" />
</template>
