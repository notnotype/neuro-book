<script setup lang="ts">
/** 知情记号：一枚圆点加一句话，全部由属性给。 */
import KnowingMark from "nbook/plugins/plot/web/components/KnowingMark.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof KnowingMark>(() => props.input, []);
</script>

<template>
    <KnowingMark data-lab-subject v-bind="subject.bindings.value" />
</template>
