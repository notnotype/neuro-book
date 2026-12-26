<script setup lang="ts">
/** 同名提示（同名 .md）：名字的输入框下面的一行，说这一类里已有同名的条目，给“打开它”。不拦。 */
import {Button} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    found?: {readonly id: string; readonly name: string; readonly kind: string} | null;
}>(), {found: null});
const emit = defineEmits<{
    (event: "open", id: string): void;
}>();
const text = useCanonText();
</script>

<template>
    <Transition name="nb-ui-switch">
        <div v-if="props.found !== null" role="status" class="same-name" data-same-name>
            <span class="i-lucide-triangle-alert size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
            <span class="min-w-0 truncate">{{ props.found.kind === "" ? text("sameName.hintPlain", {name: props.found.name}) : text("sameName.hint", {kind: props.found.kind, name: props.found.name}) }}</span>
            <Button size="sm" variant="ghost" class="shrink-0" data-same-name-open @click="emit('open', props.found.id)">{{ text("sameName.open") }}</Button>
        </div>
    </Transition>
</template>

<style scoped>
.same-name {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
</style>
