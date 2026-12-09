<script setup lang="ts">
/** w00032 t49 第 1 轮静态稿的台子：做法与场景来自场景登记的 props。 */
import InsertedConversationDraft from "./InsertedConversationDraft.vue";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof InsertedConversationDraft>(() => props.input, []);
</script>

<template>
    <div class="h-full w-full overflow-auto" data-lab-subject>
        <InsertedConversationDraft :key="props.scene" v-bind="subject.bindings.value" />
    </div>
</template>
