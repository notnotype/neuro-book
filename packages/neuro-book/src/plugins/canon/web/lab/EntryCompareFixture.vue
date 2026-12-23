<script setup lang="ts">
/** 双章对比的表：换锚、点值、重试记成事件，“只看有变动的”是场景的双向绑定。 */
import EntryCompare from "nbook/plugins/canon/web/components/entry-page/EntryCompare.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof EntryCompare>(() => props.input, ["choose", "value", "retry"]);
</script>

<template>
    <div class="w-full px-4 py-4">
        <EntryCompare data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
