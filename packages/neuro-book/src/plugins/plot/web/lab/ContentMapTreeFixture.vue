<script setup lang="ts">
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import ContentMapTree from "../components/ContentMapTree.vue";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const subject = useLabSubject<typeof ContentMapTree>(() => props.input, ["open"]);
</script>

<template>
    <ContentMapTree data-lab-subject v-bind="subject.bindings.value" />
</template>
