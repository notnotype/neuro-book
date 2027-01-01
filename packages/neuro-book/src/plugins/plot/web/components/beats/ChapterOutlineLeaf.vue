<script setup lang="ts">
/** 细纲这张纸里写的（同名 .md）：读到以后整份换上，等的时候留着上一章的。面板里与单独摆着时是同一份。 */
import {useTemplateRef} from "vue";

import {useHeightFollow} from "../../beats/pane-motion";
import {viewKey} from "../../beats/use-chapter-plot";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import {usePlotText} from "../../text";
import ChapterOutlinePane from "./ChapterOutlinePane.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterOutlineLeaf"});

const props = defineProps<{plot: ChapterPlot}>();
const text = usePlotText();
const {outlineView, outlineReads, entryName, people, outlineLit, go, stale, notes, noteCards, readonlyReason} = props.plot;
const held = stale.outline;
const inner = useTemplateRef<HTMLElement>("inner");
useHeightFollow(() => viewKey(outlineView.value), () => inner.value);
</script>

<template>
    <div ref="inner" class="col-leaves" :class="{'cp-held': held}" :inert="held">
        <Transition name="cp-swap">
            <div :key="viewKey(outlineView)">
                <ChapterOutlinePane v-if="outlineView.data !== null" :outline="outlineView.data" :name-of="(id) => outlineView.data?.names[id]?.name ?? entryName(id)" :people="people" :items="outlineView.items" :avoid="outlineView.avoid" :lit="outlineLit" :notes="notes" :cards="noteCards" :blocked="readonlyReason" @open-beat="(beat) => go({to: 'beat', beat})" />
                <p v-else-if="outlineReads.phase.value === 'failed'" class="cp-blank" role="status" data-cheat-outline-failed>{{ text("cheat.readFailed") }}<button type="button" class="cp-head__act cp-hit nb-ui-focus-ring" data-cheat-outline-retry @click="outlineReads.retry()">{{ text("page.retry") }}</button></p>
                <div v-else class="cp-lines" role="status" aria-busy="true"><span class="sr-only">{{ text("page.loading") }}</span></div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.col-leaves {
    position: relative;
}
</style>
