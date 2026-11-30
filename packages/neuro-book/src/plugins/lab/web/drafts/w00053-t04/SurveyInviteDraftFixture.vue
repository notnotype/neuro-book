<script setup lang="ts">
/** w00053 t04 静态稿的台子：草稿铺满画布，底色取面板色。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import SurveyInviteDraft from "./SurveyInviteDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof SurveyInviteDraft>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <SurveyInviteDraft v-bind="subject.bindings.value" />
    </div>
</template>
