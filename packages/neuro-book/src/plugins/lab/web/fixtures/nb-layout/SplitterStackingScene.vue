<script setup lang="ts">
/**
 * Splitter 面板内容的层级与分隔线：左右两栏各有一条不透明、`z-index` 比分隔线高的吸顶栏，压不掉悬停线；
 * 中间一栏写了 `overflow: "visible"`，里面就地渲染的 `position: fixed` 浮层盖得住两边的栏与分隔线（Splitter.md“布局”）。
 * 断言在 e2e/lab-splitter.e2e.ts。
 */
import {Button} from "@notnotype/nb-ui/components";
import {Splitter} from "@notnotype/nb-layout/vue";
import type {SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {ref} from "vue";

import type {LabFixtureProps} from "../../lab-subject";

defineProps<LabFixtureProps>();

const PANELS: SplitterPanelConfig[] = [
    {id: "outline", label: "大纲", defaultSizePx: 220, minSizePx: 120, sizing: "fixed"},
    {id: "preview", label: "预览", minSizePx: 160, sizing: "weight", overflow: "visible"},
    {id: "notes", label: "批注", defaultSizePx: 220, minSizePx: 120, sizing: "fixed"},
];

const fullscreen = ref(false);
</script>

<template>
    <div class="splitter-stacking" data-lab-subject>
        <Splitter :panels="PANELS">
            <template #panel-outline>
                <div class="splitter-stacking__scroll">
                    <header class="splitter-stacking__sticky" data-sticky="outline">大纲</header>
                </div>
            </template>
            <template #panel-preview>
                <div class="splitter-stacking__body">
                    <Button size="sm" data-overlay-open @click="fullscreen = true">全屏预览</Button>
                </div>
                <div v-if="fullscreen" class="splitter-stacking__overlay" data-overlay>
                    <Button size="sm" data-overlay-close @click="fullscreen = false">退出全屏</Button>
                </div>
            </template>
            <template #panel-notes>
                <div class="splitter-stacking__scroll">
                    <header class="splitter-stacking__sticky" data-sticky="notes">批注</header>
                </div>
            </template>
        </Splitter>
    </div>
</template>

<style scoped>
.splitter-stacking {
    width: 100%;
    height: 100%;
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.splitter-stacking__scroll {
    height: 100%;
    overflow-y: auto;
}

.splitter-stacking__sticky {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: 64px;
    padding: 0 var(--space-3);
    background: var(--bg-main);
    font-weight: 600;
}

.splitter-stacking__body {
    padding: var(--space-3);
}

.splitter-stacking__overlay {
    position: fixed;
    inset: 0;
    z-index: 40;
    padding: var(--space-3);
    background: var(--bg-main);
}
</style>
