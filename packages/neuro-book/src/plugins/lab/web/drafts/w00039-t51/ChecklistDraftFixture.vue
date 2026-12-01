<script setup lang="ts">
/** w00039 t51 静态稿：单独看模块清单（勾与取消的标记）。 */
import {provideCanonText} from "nbook/plugins/canon/web/lab/canon-text";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import ChecklistDraft from "./ChecklistDraft.vue";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ChecklistDraft>(() => props.input, ["present", "submit"]);
</script>

<template>
    <ChecklistDraft data-lab-subject class="w-[22rem]" v-bind="subject.bindings.value" />
</template>
