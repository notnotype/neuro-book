<script setup lang="ts">
/**
 * 创作工作台占位外壳（某部作品的目录树 + 稿面）。
 * 不使用站点顶栏，换为紧凑工作台顶栏（返回创作中心、作品名、保存状态、发布按钮），稿面占满剩余高度。
 * 窄屏下目录树收进左侧 nb-ui `Drawer`。
 */
import {Badge, Button, Drawer, IconButton, Separator, Textarea} from "@notnotype/nb-ui/components";
import LabNavTree from "../../components/LabNavTree.vue";
import type {LabTreeNodeData as GenericTreeNode} from "../../components/LabNavTree.vue";
import {computed, ref, watch} from "vue";

import {buildWorkTree, SAMPLE_READER_PARAGRAPHS, type SampleWork} from "./samples";

const props = defineProps<{
    work: SampleWork;
}>();

const emit = defineEmits<{
    (event: "back"): void;
}>();

const treeItems = computed<GenericTreeNode[]>(() => buildWorkTree(props.work));
const expanded = ref<string[]>(["vol-1", "vol-2"]);
const selectedChapterId = ref<string>(props.work.chapters[0]?.id ?? "ch-1");
const tocDrawerOpen = ref(false);
const saveState = ref<"saved" | "dirty" | "published">("saved");

const currentChapter = computed(
    () => props.work.chapters.find((ch) => ch.id === selectedChapterId.value) ?? props.work.chapters[0],
);

const draftBody = ref(SAMPLE_READER_PARAGRAPHS.slice(0, 4).join("\n\n"));

watch(
    () => props.work.id,
    () => {
        selectedChapterId.value = props.work.chapters[0]?.id ?? "ch-1";
        expanded.value = ["vol-1", "vol-2"];
        saveState.value = "saved";
    },
);

function onTreeSelect(node: GenericTreeNode): void {
    if (node.children !== undefined && node.children.length > 0) return;
    selectedChapterId.value = node.id;
    tocDrawerOpen.value = false;
}

function onBodyInput(next: string): void {
    draftBody.value = next;
    saveState.value = "dirty";
}

function onPublish(): void {
    saveState.value = "published";
}

const saveStatusLabel = computed(() => {
    if (saveState.value === "dirty") return "未保存";
    if (saveState.value === "published") return "已发布";
    return "已保存";
});

const saveStatusTone = computed<"success" | "warning" | "accent">(() => {
    if (saveState.value === "dirty") return "warning";
    if (saveState.value === "published") return "accent";
    return "success";
});

const wordCount = computed(() => draftBody.value.replace(/\s+/gu, "").length);
</script>

<template>
    <div class="ns-workbench" data-shell-page="workbench">
        <header class="ns-workbench__bar select-none" data-shell-workbench-header>
            <div class="ns-workbench__bar-left">
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-arrow-left"
                    data-shell-action="workbench-back"
                    @click="emit('back')"
                >
                    <span class="ns-workbench__back-text">创作中心</span>
                </Button>

                <IconButton
                    class="ns-workbench__toc-btn"
                    icon-class="i-lucide-panel-left"
                    size="sm"
                    aria-label="打开目录树"
                    data-shell-action="workbench-toc"
                    @click="tocDrawerOpen = true"
                />

                <div class="ns-workbench__bar-sep" aria-hidden="true">
                    <Separator orientation="vertical" />
                </div>

                <h1 class="ns-workbench__work-title">{{ props.work.title }}</h1>
            </div>

            <div class="ns-workbench__bar-right">
                <div class="ns-workbench__status-slot" role="status" aria-live="polite">
                    <Badge :tone="saveStatusTone" variant="soft" size="sm" dot>
                        {{ saveStatusLabel }}
                    </Badge>
                </div>
                <span class="ns-workbench__words tabular-nums">{{ wordCount.toLocaleString("zh-CN") }} 字</span>
                <Button
                    variant="primary"
                    size="sm"
                    icon-class="i-lucide-send"
                    data-shell-action="workbench-publish"
                    @click="onPublish"
                >
                    发布
                </Button>
            </div>
        </header>

        <Separator />

        <div class="ns-workbench__body">
            <aside class="ns-workbench__rail select-none" aria-label="卷章目录">
                <div class="ns-workbench__rail-head">
                    <span class="ns-workbench__rail-title">目录</span>
                    <span class="ns-workbench__rail-count tabular-nums">{{ props.work.chapters.length }} 章</span>
                </div>
                <div class="ns-workbench__rail-tree">
                    <LabNavTree
                        :items="treeItems"
                        :model-value="selectedChapterId"
                        :expanded="expanded"
                        surface="plain"
                        @update:expanded="expanded = $event"
                        @select="onTreeSelect"
                    />
                </div>
            </aside>

            <div class="ns-workbench__divider" aria-hidden="true">
                <Separator orientation="vertical" />
            </div>

            <main class="ns-workbench__editor">
                <div class="ns-workbench__sheet select-text">
                    <h2 class="ns-workbench__chapter-title">{{ currentChapter?.title ?? "未命名章节" }}</h2>
                    <Separator class="ns-workbench__chapter-rule" />
                    <Textarea
                        :model-value="draftBody"
                        variant="bare"
                        autosize
                        :rows="12"
                        :max-rows="30"
                        class="ns-workbench__textarea"
                        aria-label="章节正文"
                        @update:model-value="onBodyInput"
                    />
                </div>
            </main>
        </div>

        <Drawer
            :open="tocDrawerOpen"
            direction="left"
            title="卷章目录"
            @update:open="tocDrawerOpen = $event"
        >
            <LabNavTree
                :items="treeItems"
                :model-value="selectedChapterId"
                :expanded="expanded"
                surface="plain"
                @update:expanded="expanded = $event"
                @select="onTreeSelect"
            />
        </Drawer>
    </div>
</template>

<style scoped>
.ns-workbench {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background-color: var(--bg-main);
    color: var(--text-main);
}

.ns-workbench__bar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    height: 48px;
    padding-inline: var(--space-6);
    background-color: var(--toolbar-surface);
}

.ns-workbench__bar-left {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
}

.ns-workbench__toc-btn {
    display: none;
    flex: none;
}

.ns-workbench__bar-sep {
    height: 16px;
    flex: none;
}

.ns-workbench__work-title {
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-workbench__bar-right {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
}

.ns-workbench__status-slot {
    display: flex;
    justify-content: flex-end;
    min-width: 66px;
}

.ns-workbench__words {
    min-width: 58px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
}

.ns-workbench__body {
    display: grid;
    grid-template-columns: 252px auto minmax(0, 1fr);
    flex: 1 1 0;
    min-height: 0;
}

.ns-workbench__rail {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: var(--space-5) var(--space-4);
    background-color: var(--bg-main);
}

.ns-workbench__rail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-4) var(--space-4);
}

.ns-workbench__rail-title {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.ns-workbench__rail-count {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-workbench__rail-tree {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
}

.ns-workbench__divider {
    padding-block: var(--space-6);
}

.ns-workbench__editor {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-7) var(--space-7) 64px;
    background-color: var(--bg-main);
}

.ns-workbench__sheet {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 780px;
    min-height: 100%;
    margin-inline: auto;
    padding: var(--space-8) 44px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-workbench__chapter-title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-workbench__chapter-rule {
    flex: none;
}

.ns-workbench__textarea {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    line-height: var(--leading-reading);
    color: var(--text-main);
}

@container (max-width: 720px) {
    .ns-workbench__bar {
        padding-inline: var(--space-4);
    }

    .ns-workbench__back-text,
    .ns-workbench__bar-sep,
    .ns-workbench__words,
    .ns-workbench__rail,
    .ns-workbench__divider {
        display: none;
    }

    .ns-workbench__toc-btn {
        display: inline-flex;
    }

    .ns-workbench__body {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-workbench__editor {
        padding: var(--space-4);
    }

    .ns-workbench__sheet {
        padding: var(--space-6);
    }
}
</style>
