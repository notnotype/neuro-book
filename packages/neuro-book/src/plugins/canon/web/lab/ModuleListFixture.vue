<script setup lang="ts">
/**
 * 技能、物品栏、关系三个分页的展示层：注入 canon 的翻译端口；事件记在 Lab 的事件栏里。
 */
import ModuleList from "nbook/plugins/canon/web/components/groups/ModuleList.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof ModuleList>(() => props.input, ["edit", "remove", "add", "count", "open-entry"]);
</script>

<template>
    <div class="w-full px-2">
        <ModuleList data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
