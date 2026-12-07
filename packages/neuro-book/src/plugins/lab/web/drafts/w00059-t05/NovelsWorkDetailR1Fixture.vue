<script setup lang="ts">
/** w00059 t05 作品详情静态稿台子。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsWorkDetailR1 from "./NovelsWorkDetailR1.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsWorkDetailR1>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-main)]" data-lab-subject>
        <NovelsWorkDetailR1 v-bind="subject.bindings.value" />
    </div>
</template>
