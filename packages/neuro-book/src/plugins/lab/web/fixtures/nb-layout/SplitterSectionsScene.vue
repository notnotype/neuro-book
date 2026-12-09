<script setup lang="ts">
/**
 * Splitter 的“上下分区，各自收起”场景：四个叠放的分区，每个标题行有一个收起按钮，收起后只剩标题行。
 * 这是 `Splitter` 的收起过渡与分区用法（Splitter.md“收起与展开的过渡”“分区用法”）的真实浏览器验收面：
 * 标题上的按钮由夹具翻 `collapsed`，收着的分区同时 `locked`，拖别的分隔线不会拉开它；两侧都挪不动的分隔线不接手势。
 * 逐帧量各分区高度之和等于容器、两侧都收着的分隔线 `aria-disabled` 之类的断言在 e2e 里做，这里不另设读数。
 */
import {IconButton} from "@notnotype/nb-ui/components";
import {Splitter} from "@notnotype/nb-layout/vue";
import type {SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {computed, ref} from "vue";

import type {LabFixtureProps} from "../../lab-subject";

defineProps<LabFixtureProps>();

/** 标题行高：收起后分区只剩它。 */
const HEADER_PX = 32;

const SECTIONS = [
    {id: "outline", title: "大纲", note: "卷与章的层级"},
    {id: "cast", title: "人物", note: "出场人物与关系"},
    {id: "places", title: "地点", note: "场景与地图"},
    {id: "timeline", title: "时间线", note: "故事内的先后"},
] as const;

/** 起始时第三个分区收着：打开就能看到只剩标题的分区。 */
const collapsed = ref<Record<string, boolean>>({outline: false, cast: false, places: true, timeline: false});

const panels = computed<SplitterPanelConfig[]>(() => SECTIONS.map((section) => ({
    id: section.id,
    label: section.title,
    defaultSizePx: 120,
    minSizePx: HEADER_PX + 48,
    collapse: {
        collapsedSize: HEADER_PX,
        restoreSize: 120,
        collapseThreshold: 24,
        expandThreshold: 24,
        collapsed: collapsed.value[section.id] === true,
        // 收着的分区只由标题上的按钮展开，拖分隔线拉不开它。
        locked: collapsed.value[section.id] === true,
    },
})));

function toggle(id: string): void {
    collapsed.value = {...collapsed.value, [id]: collapsed.value[id] !== true};
}
</script>

<template>
    <div class="splitter-sections" data-lab-subject>
        <Splitter direction="vertical" :panels="panels" data-splitter-sections>
            <template v-for="section in SECTIONS" :key="section.id" #[`panel-${section.id}`]>
                <section class="splitter-sections__section" :data-section="section.id" :data-collapsed="collapsed[section.id] === true ? 'true' : undefined">
                    <header class="splitter-sections__header">
                        <IconButton
                            size="xs"
                            :ariaLabel="collapsed[section.id] === true ? `展开${section.title}` : `收起${section.title}`"
                            :iconClass="collapsed[section.id] === true ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'"
                            :data-section-toggle="section.id"
                            @click="toggle(section.id)"
                        />
                        <span class="splitter-sections__title">{{ section.title }}</span>
                    </header>
                    <div class="splitter-sections__body">{{ section.note }}</div>
                </section>
            </template>
        </Splitter>
    </div>
</template>

<style scoped>
.splitter-sections {
    box-sizing: border-box;
    width: 320px;
    height: 480px;
    margin: 16px;
    border: var(--border-w) solid var(--panel-outline);
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.splitter-sections__section {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.splitter-sections__header {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    box-sizing: border-box;
    height: 32px;
    padding: 0 var(--space-2);
}

.splitter-sections__title {
    font-weight: 600;
}

.splitter-sections__body {
    flex: 1;
    min-height: 0;
    padding: var(--space-2);
    color: var(--text-secondary);
}
</style>
