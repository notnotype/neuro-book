<script setup lang="ts">
/**
 * 数值的“添加数值”：注入 canon 的翻译端口；开合是双向绑定，加预设、恢复、自己写一项记成事件。
 */
import PanelAdd from "nbook/plugins/canon/web/components/groups/PanelAdd.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof PanelAdd>(() => props.input, ["add-preset", "restore", "add-own"]);
</script>

<template>
    <div class="w-full">
        <PanelAdd data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
