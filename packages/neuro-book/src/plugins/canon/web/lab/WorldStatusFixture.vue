<script setup lang="ts">
/**
 * 世界状态槽的夹具：注入 canon 的翻译端口（`canon-text.ts`）；`retry` 记成事件。
 */
import WorldStatus from "nbook/plugins/canon/web/components/entry-page/WorldStatus.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof WorldStatus>(() => props.input, ["retry"]);
</script>

<template>
    <div data-lab-subject class="w-full">
        <WorldStatus v-bind="subject.bindings.value" />
    </div>
</template>
