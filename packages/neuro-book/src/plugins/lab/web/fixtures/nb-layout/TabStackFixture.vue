<script setup lang="ts">
/**
 * TabStack 的场景：夹具持有标签与选中项，换位、关闭真的改得动；标签里只画名字与小字。编辑区里的完整样子看 `EditorTabBar` 的场景。
 */
import {TabStack} from "@notnotype/nb-workbench-layout/vue";
import type {TabStackTab} from "@notnotype/nb-workbench-layout/vue";
import {ref, shallowRef} from "vue";

import type {LabFixtureProps} from "../../lab-subject";

const props = defineProps<LabFixtureProps>();

const few: ReadonlyArray<TabStackTab> = [
    {id: "t0", title: "大纲", icon: false},
    {id: "t1", title: "第一章 雨夜", icon: false},
    {id: "t2", title: "说明", hint: "notes", icon: false},
    {id: "t3", title: "说明", hint: "drafts", icon: false},
];
const many: ReadonlyArray<TabStackTab> = Array.from({length: 18}, (_unused, index) => ({id: `t${String(index)}`, title: `第 ${String(index + 1)} 章 一个相当长的章节标题`, icon: false}));

const items = shallowRef<ReadonlyArray<TabStackTab>>(props.scene === "piles" ? many : few);
const active = ref<string | null>(props.scene === "piles" ? "t9" : "t1");

const pileLabel = (side: "before" | "after" | "rest", count: number): string => `${{before: "左边还有", after: "右边还有", rest: "还有"}[side]} ${String(count)} 个标签`;

function reorder(id: string, delta: -1 | 1): void {
    const list = [...items.value];
    const at = list.findIndex((item) => item.id === id);
    const item = list[at];
    if (item === undefined || at + delta < 0 || at + delta >= list.length) return;
    list.splice(at, 1);
    list.splice(at + delta, 0, item);
    items.value = list;
}

/** 关掉选中的那张时，选右边挨着的，没有就选左边的。 */
function close(id: string): void {
    const at = items.value.findIndex((item) => item.id === id);
    const rest = items.value.filter((item) => item.id !== id);
    if (active.value === id) active.value = (rest[at] ?? rest.at(-1))?.id ?? null;
    items.value = rest;
}
</script>

<template>
    <div data-lab-subject class="w-full">
        <TabStack :items="items" :active="active" label="打开的标签" :pile-label="pileLabel" @activate="(id: string) => active = id" @reorder="reorder" @close="close">
            <template #tab="{item}">
                <span class="min-w-0 truncate">{{ item.title }}</span>
                <span v-if="item.hint !== undefined" class="shrink-0 text-xs text-[var(--text-muted)]">{{ item.hint }}</span>
            </template>
            <template #action="{item, close: closeByPointer}">
                <button type="button" class="nb-ui-focus-ring-inset grid size-6 place-items-center rounded" tabindex="-1" data-no-drag-start :aria-label="`关闭 ${item.title}`" @click="closeByPointer">
                    <span class="i-lucide-x size-3.5" aria-hidden="true"></span>
                </button>
            </template>
        </TabStack>
    </div>
</template>
