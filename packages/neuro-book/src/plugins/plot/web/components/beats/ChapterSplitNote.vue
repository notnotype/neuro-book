<script setup lang="ts">
/** 拆完那一句（同名 .md）：多了几条、改了几条、其中几条会改设定；点它展开清单，旁边一步撤回。没事可说时它自己收起。 */
import {computed} from "vue";

import type {SplitDone} from "../../beats/chapter-split";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitNote"});

const props = withDefaults(defineProps<{done: SplitDone; open: boolean; blocked?: string | null}>(), {blocked: null});
const emit = defineEmits<{"update:open": [open: boolean]; undo: []; hold: [on: boolean]}>();

const text = usePlotText();
const said = computed(() => {
    const {added, changed, untouched, touching} = props.done;
    const parts = [
        ...(added.length === 0 ? [] : [text("cheat.split.added", {count: added.length})]),
        ...(changed.length === 0 ? [] : [text("cheat.split.edited", {count: changed.length})]),
        ...(touching === 0 ? [] : [text("cheat.split.touching", {count: touching})]),
        ...(untouched === 0 ? [] : [text("cheat.split.untouched", {count: untouched})]),
    ];
    return parts.length === 0 ? text("cheat.split.nothing") : parts.join(text("cheat.split.join"));
});
const some = computed(() => props.done.added.length + props.done.changed.length > 0);
</script>

<template>
    <span class="csn" @pointerenter="emit('hold', true)" @pointerleave="emit('hold', false)" @focusin="emit('hold', true)" @focusout="emit('hold', false)">
        <button v-if="some" type="button" class="csn-said nb-ui-focus-ring" :aria-expanded="props.open" :title="said" data-cheat-split-done @click="emit('update:open', !props.open)"><span>{{ said }}</span><i class="i-lucide-chevron-up" :data-open="props.open ? '' : undefined" aria-hidden="true" /></button>
        <span v-else class="csn-said" data-cheat-split-done><span>{{ said }}</span></span>
        <button v-if="props.done.revision !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-split-undo @click="emit('undo')">{{ text("cheat.takeBack") }}</button>
    </span>
</template>

<style scoped>
.csn {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
}

.csn-said {
    display: inline-flex;
    min-width: 0;
    height: 24px;
    align-items: center;
    gap: 3px;
    padding: 0 4px;
    border-radius: 6px;
    color: var(--accent-text);
    transition: background-color var(--motion-fast);
}

.csn-said > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

button.csn-said:hover {
    background: var(--cp-wash-2);
}

.csn-said i {
    width: 13px;
    height: 13px;
    flex: none;
    opacity: 0.7;
    transition: transform var(--motion-move) var(--ease-layout);
}

.csn-said i[data-open] {
    transform: rotate(180deg);
}
</style>
