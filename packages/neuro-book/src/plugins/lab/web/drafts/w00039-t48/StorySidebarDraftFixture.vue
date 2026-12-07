<script setup lang="ts">
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import StorySidebarDraft from "./StorySidebarDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof StorySidebarDraft>(() => props.input, []);
</script>

<template>
    <StorySidebarDraft data-lab-subject v-bind="subject.bindings.value" />
</template>
