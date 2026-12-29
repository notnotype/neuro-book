<script setup lang="ts">
/** 一段纯文字，检索命中的地方标出来（同名 .md）。 */
import {computed} from "vue";

import {splitMatches} from "../bot-files-text";

const props = defineProps<{text: string; query: string}>();
const segments = computed(() => splitMatches(props.text, props.query));
</script>

<template>
    <span><template v-for="(segment, index) in segments" :key="index"><mark v-if="segment.match" class="bfm-mark">{{ segment.text }}</mark><template v-else>{{ segment.text }}</template></template></span>
</template>

<style scoped>
.bfm-mark {
    padding: 0 1px;
    border-radius: var(--radius-inline);
    background: var(--selection-bg);
    color: var(--text-main);
}
</style>
