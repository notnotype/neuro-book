<script setup lang="ts">
/**
 * 查出来的那几块的展示层：注入 canon 的翻译端口；事件记在 Lab 的事件栏里。
 */
import ReferrerList from "nbook/plugins/canon/web/components/groups/ReferrerList.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ReferrerList>(() => props.input, ["open-entry", "more", "retry"]);
</script>

<template>
    <div class="w-full">
        <ReferrerList data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
