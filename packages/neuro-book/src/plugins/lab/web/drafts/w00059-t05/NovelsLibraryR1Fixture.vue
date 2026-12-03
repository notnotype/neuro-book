<script setup lang="ts">
/** w00059 t05 书库首页静态稿台子。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsLibraryR1 from "./NovelsLibraryR1.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsLibraryR1>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-main)]" data-lab-subject>
        <NovelsLibraryR1 v-bind="subject.bindings.value" />
    </div>
</template>
