<script setup lang="ts">
import {provideSampleImages} from "nbook/plugins/canon/web/lab/canon-images";
import {provideCanonText} from "nbook/plugins/canon/web/lab/canon-text";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import CharacterPlotDraft from "./CharacterPlotDraft.vue";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
provideSampleImages();

const subject = useLabSubject<typeof CharacterPlotDraft>(() => props.input, []);
</script>

<template>
    <CharacterPlotDraft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
