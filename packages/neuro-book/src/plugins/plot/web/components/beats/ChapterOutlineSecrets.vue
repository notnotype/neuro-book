<script setup lang="ts">
/** 细纲一组里的“秘密”一行（同名 .md）：这一组动到的几件，各写读者知不知道；没动到、还要守住的收着，点开才列。 */
import {ref} from "vue";

import type {LedgerSecret} from "../../beats/chapter-outline-view";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterOutlineSecrets"});

const props = defineProps<{secrets: readonly LedgerSecret[]; guarded: readonly string[]}>();
const text = usePlotText();
const open = ref(false);
</script>

<template>
    <div class="cos" data-cheat-secrets>
        <span class="cos__label">{{ text("cheat.outline.secrets") }}</span>
        <div class="cos__body">
            <span v-for="item in props.secrets" :key="item.key" class="cos__item">{{ item.name }}<small>{{ item.reader }}</small></span>
            <button v-if="props.guarded.length > 0" type="button" class="cos__more cp-hit nb-ui-focus-ring" :aria-expanded="open" data-cheat-guarded @click="open = !open">{{ text("cheat.outline.guardedMore", {count: props.guarded.length}) }}<span class="i-lucide-chevron-down" aria-hidden="true" /></button>
            <Transition name="nb-ui-expand"><div v-if="open && props.guarded.length > 0" class="cos__guarded nb-ui-expand"><div><ul><li v-for="name in props.guarded" :key="name">{{ name }}</li></ul></div></div></Transition>
        </div>
    </div>
</template>

<style scoped>
.cos {
    display: flex;
    align-items: baseline;
    gap: 7px;
    font-size: 11.5px;
    line-height: 1.5;
}

.cos__label {
    min-width: 28px;
    flex: none;
    color: var(--status-warning);
    font-size: 10.5px;
    font-weight: 600;
}

.cos__body {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 12px;
}

.cos__item {
    color: var(--status-warning);
}

.cos__item small {
    display: inline-block;
    margin-inline-start: 5px;
    color: var(--text-muted);
    font-size: 10.5px;
    white-space: nowrap;
}

.cos__more {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border-radius: 4px;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.cos__more:hover {
    color: var(--text-main);
}

.cos__more > .i-lucide-chevron-down {
    width: 11px;
    height: 11px;
    transition: transform var(--motion-base) var(--ease-layout);
}

.cos__more[aria-expanded="true"] > .i-lucide-chevron-down {
    transform: rotate(180deg);
}

.cos__guarded {
    flex: 1 0 100%;
}

.cos__guarded ul {
    margin: 0;
    padding: 3px 0 2px;
    color: var(--text-secondary);
    list-style: none;
}

@media (prefers-reduced-motion: reduce) {
    .cos__more > .i-lucide-chevron-down {
        transition: none;
    }
}
</style>
