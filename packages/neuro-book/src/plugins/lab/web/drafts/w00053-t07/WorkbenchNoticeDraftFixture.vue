<script setup lang="ts">
/** w00053 t07 静态稿的台子：草稿铺满画布，底色取面板色。 */
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";
import WorkbenchNoticeDraft from "./WorkbenchNoticeDraft.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof WorkbenchNoticeDraft>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-panel)]" data-lab-subject>
        <WorkbenchNoticeDraft v-bind="subject.bindings.value" />
    </div>
</template>
