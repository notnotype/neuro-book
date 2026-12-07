<script setup lang="ts">
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import StoryOutlineDraft from "./StoryOutlineDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StoryOutlineDraft>(() => props.input, []);
</script>

<template>
    <StoryOutlineDraft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
