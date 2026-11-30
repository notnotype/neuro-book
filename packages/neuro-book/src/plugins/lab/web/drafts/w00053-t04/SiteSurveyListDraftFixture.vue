<script setup lang="ts">
/** w00053 t04 第 3 轮静态稿的台子：草稿铺满画布。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SiteSurveyListDraft from "./SiteSurveyListDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SiteSurveyListDraft>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-hidden" data-lab-subject>
        <SiteSurveyListDraft v-bind="subject.bindings.value" />
    </div>
</template>
