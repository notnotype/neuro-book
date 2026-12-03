<script setup lang="ts">
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import PlotTablesEditDraft from "./PlotTablesEditDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof PlotTablesEditDraft>(() => props.input, []);
</script>

<template>
    <PlotTablesEditDraft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
