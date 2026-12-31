<script setup lang="ts">
/** 契约的题材与基调（同名 .md）：一项一枚小牌，没有时写“未定”。 */
import {useBookOpeningText} from "../text";

defineOptions({name: "ToneChips"});

defineProps<{tone: readonly string[]}>();

const text = useBookOpeningText();
</script>

<template>
    <span class="tone-chips"><span v-for="(item, index) in tone.length === 0 ? [text('bookPact.undecided')] : tone" :key="index" class="tone-chips__chip">{{ item }}</span></span>
</template>

<style scoped>
.tone-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.tone-chips__chip {
    padding: 2px 8px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.3;
}
</style>
