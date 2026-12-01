<script setup lang="ts">
/** w00039 t47 第 1 轮静态稿的夹具：注入 canon 的翻译端口与样本图。 */
import {provideSampleImages} from "nbook/plugins/canon/web/lab/canon-images";
import {provideCanonText} from "nbook/plugins/canon/web/lab/canon-text";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import ModuleTabsDraft from "./ModuleTabsDraft.vue";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
provideSampleImages();

const subject = useLabSubject<typeof ModuleTabsDraft>(() => props.input, []);
</script>

<template>
    <ModuleTabsDraft data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
