<script setup lang="ts">
/** 拆完那一句（同名 .md）：多了几条、改了几条、其中几条会改设定；点它展开清单，旁边一步撤回。没事可说时它自己收起。 */
import {computed} from "vue";

import type {SplitDone} from "../../beats/chapter-split";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitNote"});

const props = withDefaults(defineProps<{
    done: SplitDone;
    open: boolean;
    blocked?: string | null;
    /** 这里有地方去看细纲：拆完接着看汇总出来的是什么样。 */
    outline?: boolean;
}>(), {blocked: null, outline: false});
const emit = defineEmits<{"update:open": [open: boolean]; undo: []; outline: []; hold: [on: boolean]}>();

const text = usePlotText();
const said = computed(() => {
    const {added, changed, untouched, elsewhere, touching, stale} = props.done;
    const parts = [
        ...(added.length === 0 ? [] : [text("cheat.split.added", {count: added.length})]),
        ...(changed.length === 0 ? [] : [text("cheat.split.edited", {count: changed.length})]),
        ...(touching === 0 ? [] : [text("cheat.split.touching", {count: touching})]),
        ...(untouched === 0 ? [] : [text("cheat.split.untouched", {count: untouched})]),
        ...(elsewhere === 0 ? [] : [text("cheat.split.elsewhere", {count: elsewhere})]),
        ...(stale === 0 ? [] : [text("cheat.split.stale", {count: stale})]),
    ];
    return parts.length === 0 ? [text("cheat.split.nothing")] : parts;
});
const some = computed(() => props.done.added.length + props.done.changed.length > 0);
</script>

<template>
    <span class="csn" @pointerenter="emit('hold', true)" @pointerleave="emit('hold', false)" @focusin="emit('hold', true)" @focusout="emit('hold', false)">
        <button v-if="some" type="button" class="csn-said nb-ui-focus-ring" :aria-expanded="props.open" :title="said.join(text('cheat.split.join'))" data-cheat-split-done @click="emit('update:open', !props.open)"><span class="csn-text"><template v-for="(part, at) in said" :key="at"><template v-if="at > 0">{{ text("cheat.split.join") }}</template><b>{{ part }}</b></template></span><i class="i-lucide-chevron-up" :data-open="props.open ? '' : undefined" aria-hidden="true" /></button>
        <span v-else class="csn-said" :title="said.join(text('cheat.split.join'))" data-cheat-split-done><span class="csn-text"><template v-for="(part, at) in said" :key="at"><template v-if="at > 0">{{ text("cheat.split.join") }}</template><b>{{ part }}</b></template></span></span>
        <button v-if="props.done.revision !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-split-undo @click="emit('undo')">{{ text("cheat.takeBack") }}</button>
        <button v-if="props.outline" type="button" class="csn-outline cp-dock__act cp-hit nb-ui-focus-ring" :title="text('cheat.goOutline')" :aria-label="text('cheat.goOutline')" data-cheat-split-outline @click="emit('outline')"><span class="csn-outline__icon i-lucide-list-tree" aria-hidden="true" /><span class="csn-outline__text">{{ text("cheat.goOutline") }}</span></button>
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
    min-height: 24px;
    align-items: center;
    gap: 3px;
    padding: 2px 4px;
    border-radius: 6px;
    color: var(--accent-text);
    line-height: 1.45;
    overflow: hidden;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.csn-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csn-said b {
    font-weight: inherit;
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

.csn-outline {
    flex: none;
}

.csn-outline__icon {
    display: none;
    width: 14px;
    height: 14px;
}

/* 右边还有“写正文”：窄了先收成图标，不挤掉“拆出几条”。 */
@container chapter-plot (max-width: 400px) {
    .csn-outline__icon {
        display: block;
    }

    .csn-outline__text {
        display: none;
    }
}
</style>
