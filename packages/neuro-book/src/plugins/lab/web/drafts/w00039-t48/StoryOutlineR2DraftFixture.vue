<script setup lang="ts">
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import StoryOutlineR2Draft from "./StoryOutlineR2Draft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StoryOutlineR2Draft>(() => props.input, []);
</script>

<template>
    <StoryOutlineR2Draft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
