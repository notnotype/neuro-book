<script setup lang="ts">
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import StoryWorkshopDraft from "./StoryWorkshopDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StoryWorkshopDraft>(() => props.input, []);
</script>

<template>
    <StoryWorkshopDraft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
