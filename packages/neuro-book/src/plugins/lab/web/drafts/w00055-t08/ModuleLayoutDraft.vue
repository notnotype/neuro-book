<script setup lang="ts">
/**
 * w00055 t08 第 1 轮静态稿（见同名 .md）：人物分页由一段版式画出。整块的标签（`<PersonCard />`、`<PersonFacts />`）直接画成
 * 占满一行的真实 `CharacterCard`：现在的阅读视图把登记的标签画成行内按钮，交互的整块卡放不进去，这是 t08 实现要改的地方，
 * 草稿先按定稿的样子画。下半三段用真实的 `EntryText` 画（块与值表手写，同 `canon/web/lab/text.scenes.ts`）。
 */
import {Button} from "@notnotype/nb-ui/components";

import EntryPage from "nbook/plugins/canon/web/components/entry-page/EntryPage.vue";
import CharacterCard from "nbook/plugins/canon/web/components/groups/CharacterCard.vue";
import EntryText from "nbook/plugins/canon/web/components/text/EntryText.vue";
import type {EntryTextBlock, EntryTextValue} from "nbook/plugins/canon/web/components/text/entry-text";

import {CONDITION, FACTS, PASSAGES, PORTRAIT} from "./person";

const props = withDefaults(defineProps<{variant?: "whole" | "split"}>(), {variant: "split"});

/** 一段小标题加一个值。空着的字段定稿写它的提示（淡字，点了就填），不写“未知”；草稿借值的位置写提示，样子同普通的值。 */
const passage = (id: string, label: string, display: string | null, hint: string): EntryTextBlock => {
    const source = `### ${label}\n\n<V of="character.${label}" />`;
    const value = {tag: "V", start: source.indexOf("<V"), path: `character.${label}`, entry: null, label, raw: display, display: display ?? hint};
    return {id, source, values: [value as unknown as EntryTextValue]};
};
const blocks = PASSAGES.map((item, index) => passage(`b${String(index + 2)}`, item.label, item.text, item.hint));

const tabs = [
    {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own" as const, removable: true, looks: true},
    {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const},
    {value: "data:panel", label: "数值", iconClass: "i-lucide-gauge", segment: "own" as const, removable: true, looks: true},
    {value: "plot", label: "情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view" as const, count: 4},
];
const looks = [{value: "card", label: "用户视图"}, {value: "raw", label: "原始视图"}];
const chapters = [{chapter: "1", index: 1, title: "雨夜的来客", start: "1:start", end: "1:end"}, {chapter: "2", index: 2, title: null, start: "2:start", end: "2:end"}];
</script>

<template>
    <EntryPage
        status="normal"
        name="星瑕"
        summary="第三魔法学院一年级，靠打工交学费"
        :chapters="chapters"
        :tabs="tabs"
        tab="data:character"
        kind="人物"
        appears="一开始就在"
        position="2:end"
        :editable="true"
        :looks="looks"
        look="card"
    >
        <div class="flex flex-col gap-4">
            <div class="flex justify-end">
                <Button size="sm" variant="ghost" data-layout-edit>
                    <span class="i-lucide-pencil-line mr-1 size-3.5" aria-hidden="true" />编辑版式
                </Button>
            </div>
            <CharacterCard v-if="props.variant === 'whole'" :facts="FACTS" :condition="CONDITION" :passages="PASSAGES" :portrait="PORTRAIT" :can-add="true" />
            <template v-else>
                <CharacterCard :facts="FACTS" :condition="CONDITION" :portrait="PORTRAIT" :can-add="true" />
                <EntryText :blocks="blocks" self="xingxia" />
            </template>
        </div>
    </EntryPage>
</template>
