<script setup lang="ts">
import {computed} from "vue";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import RelationComparison from "../components/RelationComparison.vue";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const subject = useLabSubject<typeof RelationComparison>(() => props.input, ["focus", "edit", "revise", "open"]);
const chapters = new Map();
const graph = computed(() => {
    const {roots, focus, graph} = subject.bindings.value;
    const nodes = new Map(roots.map(node => [node.id, node]));
    if (focus) nodes.set(focus.id, focus);
    return {nodes, edges: graph.edges};
});
</script>

<template>
    <RelationComparison data-lab-subject class="w-full min-w-0" v-bind="subject.bindings.value" :graph="graph" :chapters="chapters" />
</template>
