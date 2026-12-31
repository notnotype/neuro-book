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
const {outlineView, outlineReads, entryName, people, lit, chapterNo, chapterTight, go, stale} = props.plot;
const held = stale.outline;
const inner = useTemplateRef<HTMLElement>("inner");
useHeightFollow(() => viewKey(outlineView.value), () => inner.value);
</script>

<template>
    <div ref="inner" class="col-leaves" :class="{'cp-held': held}" :inert="held">
        <Transition name="cp-swap">
            <div :key="viewKey(outlineView)">
                <ChapterOutlinePane v-if="outlineView.data !== null && outlineView.data.groups.length > 0" :outline="outlineView.data" :name-of="(id) => outlineView.data?.names[id]?.name ?? entryName(id)" :people="people" :items="outlineView.items" :avoid="outlineView.avoid" :lit="lit" :chapter-no="chapterNo" :chapter-label="chapterTight" @open-beat="(beat) => go({to: 'beat', beat})" />
                <p v-else-if="outlineView.data !== null" class="cp-blank" data-cheat-outline-empty>{{ text("cheat.outline.empty") }}</p>
                <p v-else-if="outlineReads.phase.value === 'failed'" class="cp-blank" role="status">{{ text("cheat.readFailed") }}</p>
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
