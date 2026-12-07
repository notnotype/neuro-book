<script setup lang="ts">
/** w00059 t05 第 2 轮：创作中心首页与作品设置静态稿台子。 */
import {useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import NovelsStudioHomeR2 from "./NovelsStudioHomeR2.vue";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof NovelsStudioHomeR2>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto bg-[var(--bg-main)]" data-lab-subject>
        <NovelsStudioHomeR2 v-bind="subject.bindings.value" />
    </div>
</template>
