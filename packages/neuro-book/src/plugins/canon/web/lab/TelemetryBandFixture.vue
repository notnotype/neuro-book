<script setup lang="ts">
/** 仪带的夹具：各格与对比的差别由场景手写；点了一格记成事件。 */
import TelemetryBand from "nbook/plugins/canon/web/components/entry-page/TelemetryBand.vue";
import "nbook/plugins/canon/web/sheet-tone.css";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof TelemetryBand>(() => props.input, ["pick"]);
</script>

<template>
    <div class="canon-sheet-tone w-full">
        <TelemetryBand data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
