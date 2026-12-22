<script setup lang="ts">
/** 时光书签带的夹具：注入 canon 的翻译端口（`canon-text.ts`）；选着的位置是场景的双向绑定，由 Lab 管。放在页头那样的一行里。 */
import TimelineBand from "nbook/plugins/canon/web/components/entry-page/TimelineBand.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof TimelineBand>(() => props.input, []);
</script>

<template>
    <div class="w-full px-4 pb-4">
        <TimelineBand data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
