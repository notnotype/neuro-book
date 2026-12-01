<script setup lang="ts">
/** w00039 t51 第 1 轮静态稿的夹具：注入 canon 的翻译端口。 */
import {provideCanonText} from "nbook/plugins/canon/web/lab/canon-text";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import PropertiesDraftDialog from "./PropertiesDraftDialog.vue";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof PropertiesDraftDialog>(() => props.input, []);
</script>

<template>
    <PropertiesDraftDialog data-lab-subject v-bind="subject.bindings.value" />
</template>
