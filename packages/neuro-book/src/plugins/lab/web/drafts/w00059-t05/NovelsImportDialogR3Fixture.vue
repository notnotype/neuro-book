<script setup lang="ts">
/** w00059 t05 第 3 轮：导入核对宽屏 Dialog（零 Banner 固定状态轨）夹具。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsImportDialogR3 from "./NovelsImportDialogR3.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsImportDialogR3>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-hidden bg-[var(--bg-main)]" data-lab-subject>
        <NovelsImportDialogR3 v-bind="subject.bindings.value" />
    </div>
</template>
