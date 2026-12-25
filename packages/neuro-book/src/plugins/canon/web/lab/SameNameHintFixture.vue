<script setup lang="ts">
/** 同名提示的夹具：注入 canon 的翻译端口（`canon-text.ts`），`open` 记成事件。 */
import SameNameHint from "nbook/plugins/canon/web/components/editing/SameNameHint.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof SameNameHint>(() => props.input, ["open"]);
</script>

<template>
    <div class="max-w-80">
        <SameNameHint data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
