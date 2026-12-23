<script setup lang="ts">
/**
 * 编排景的右岛（docs/specs/plot/chapter-arrange.md 输出 29）：本章剧情、未讲拍、伏笔构想三个页签，平时收着，要时才开。
 *
 * 本章剧情由外面从缺省插槽给；另两页的内容属于编排页，这里只给空容器，编排页 `Teleport` 进来（`beats/arrange-island.ts` 说明为什么）。
 * 三页都挂着、用显隐切换：换页签不丢滚动位置与筛选，编排页也一直有地方放。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef} from "vue";

import {OverlayScrollbar, Tabs} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import type {ArrangeIslandController, ArrangeIslandTab} from "../../beats/arrange-island";
import {usePlotText} from "../../text";

const props = withDefaults(defineProps<{
    island: ArrangeIslandController;
    /** 面板头给的位置；没有时页签画在自己顶上。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
}>(), {headSlots: null});

const text = usePlotText();
const ORDER: readonly ArrangeIslandTab[] = ["cheat", "pool", "ideas"];
const items = computed(() => {
    const page = props.island.page.value;
    return [
        {value: "cheat", label: text("cheat.title")},
        {value: "pool", label: text("arrange.island.pool"), ...(page === null ? {} : {count: page.untold()})},
        {value: "ideas", label: text("arrange.island.ideas"), ...(page === null ? {} : {count: page.ideas()})},
    ];
});

const panes = {cheat: useTemplateRef<HTMLElement>("cheat"), pool: useTemplateRef<HTMLElement>("pool"), ideas: useTemplateRef<HTMLElement>("ideas")};
const ideasScroll = useTemplateRef<HTMLElement>("ideasScroll");
const ideasHost = useTemplateRef<HTMLElement>("ideasHost");
function show(next: string): void {
    const from = ORDER.indexOf(props.island.tab.value);
    const to = ORDER.indexOf(next as ArrangeIslandTab);
    if (to < 0 || to === from) return;
    props.island.tab.value = next as ArrangeIslandTab;
    void nextTick(() => {
        const pane = panes[next as ArrangeIslandTab].value;
        if (pane !== null) playContentEnter(pane, {x: to > from ? 1 : -1});
    });
}

onMounted(() => {
    props.island.poolHost.value = panes.pool.value;
    props.island.ideasHost.value = ideasHost.value;
});
onBeforeUnmount(() => {
    // 换视图时新的一份可能先挂上，别把它的位置撤掉。
    if (props.island.poolHost.value === panes.pool.value) props.island.poolHost.value = null;
    if (props.island.ideasHost.value === ideasHost.value) props.island.ideasHost.value = null;
});

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="ais" data-ba-island>
        <header v-show="headAt === null" class="ais-head">
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <Tabs :model-value="island.tab.value" :items="items" size="sm" plain-count flush :baseline="false" :aria-label="text('arrange.island.label')" data-ba-island-tabs @update:model-value="show" />
            </Teleport>
        </header>
        <div class="ais-panes">
            <div v-show="island.tab.value === 'cheat'" ref="cheat" class="ais-pane" role="tabpanel" :aria-label="text('cheat.title')" data-ba-island-pane="cheat"><slot /></div>
            <div v-show="island.tab.value === 'pool'" ref="pool" class="ais-pane" role="tabpanel" :aria-label="text('arrange.island.pool')" data-ba-island-pane="pool" />
            <div v-show="island.tab.value === 'ideas'" ref="ideas" class="ais-pane" role="tabpanel" :aria-label="text('arrange.island.ideas')" data-ba-island-pane="ideas">
                <div ref="ideasScroll" class="ais-scroll" tabindex="-1"><div ref="ideasHost" class="ais-ideas" /></div>
                <OverlayScrollbar :target="ideasScroll" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.ais {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
}
.ais-head {
    flex-shrink: 0;
    padding: 6px 12px 0;
}
.ais-panes {
    position: relative;
    min-height: 0;
    flex: 1 1 auto;
    overflow: hidden;
}
.ais-pane {
    position: relative;
    height: 100%;
    min-height: 0;
}
.ais-scroll {
    height: 100%;
    overflow: hidden auto;
    scrollbar-width: none;
    outline: none;
}
.ais-ideas {
    padding: 4px 16px 24px;
}
</style>
