<script setup lang="ts">
/**
 * w00039 t52 第 1 轮静态稿（见同名 .md）：编辑版式的富文本照用户视图画。`<PersonFacts />` 挂真实的 `CharacterCard`（值按钮不可用，
 * 悬停写“编辑版式时不能改值”），外面一圈块的外框；`<V />` 有值写值、空着写字段的提示，悬停在左上角出字段名。状态（悬停、选中）
 * 由场景定，稿里不跟鼠标走。
 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";

import EntryPage from "nbook/plugins/canon/web/components/entry-page/EntryPage.vue";
import CharacterCard from "nbook/plugins/canon/web/components/groups/CharacterCard.vue";

import {CONDITION, FACTS, PASSAGES, PORTRAIT} from "./person";

const props = withDefaults(defineProps<{
    /** 哪一块是悬停或选中的样子：没有、人物卡悬停、人物卡选中、“性格”的值悬停、空着的“说话方式”悬停。 */
    focus?: "none" | "card-hover" | "card-selected" | "value-hover" | "empty-hover";
}>(), {focus: "none"});

const tabs = [
    {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own" as const, removable: true, looks: true},
    {value: "data:look", label: "形象", iconClass: "i-lucide-shirt", segment: "own" as const, removable: true, looks: true},
    {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const},
];
const chapters = [{chapter: "1", index: 1, title: "雨夜的来客", start: "1:start", end: "1:end"}, {chapter: "3", index: 3, title: null, start: "3:start", end: "3:end"}];
const cardState = (): string => (props.focus === "card-hover" ? "hover" : props.focus === "card-selected" ? "selected" : "rest");
const valueState = (id: string): string => ((props.focus === "value-hover" && id === "性格") || (props.focus === "empty-hover" && id === "说话方式") ? "hover" : "rest");
</script>

<template>
    <EntryPage status="normal" name="星瑕" summary="前蓝星最强的魔法少女，隐退后以哥哥的样子把妹妹接回家住" :chapters="chapters" :tabs="tabs" tab="data:character" kind="人物" appears="一开始就在" position="3:end" :editable="true">
        <div class="layout-edit">
            <div class="layout-edit__bar">
                <div class="layout-edit__bar-left">
                    <Button size="sm" variant="ghost"><span class="i-lucide-plus mr-1 size-3.5" aria-hidden="true" />插入</Button>
                    <SegmentedControl size="sm" :model-value="'rich'" :options="[{value: 'rich', label: '富文本'}, {value: 'source', label: '源文字'}]" aria-label="编辑方式" />
                </div>
                <div class="layout-edit__bar-right">
                    <Button size="sm" variant="ghost">取消</Button>
                    <Button size="sm" variant="primary" disabled>提交</Button>
                </div>
            </div>
            <div class="layout-edit__surface" data-layout-draft>
                <div class="layout-block" :data-state="cardState()">
                    <span class="layout-label">人物资料</span>
                    <CharacterCard :facts="FACTS" :condition="CONDITION" :portrait="PORTRAIT" edit-reason="编辑版式时不能改值" />
                </div>
                <template v-for="passage in PASSAGES" :key="passage.id">
                    <h3 class="layout-edit__heading">{{ passage.label }}</h3>
                    <p class="layout-edit__para">
                        <span class="layout-value" :class="passage.text === null ? 'layout-value--empty' : ''" :data-state="valueState(passage.id)">
                            <span class="layout-label">{{ passage.label }}</span>{{ passage.text ?? passage.hint }}
                        </span>
                    </p>
                </template>
            </div>
        </div>
    </EntryPage>
</template>

<style scoped>
.layout-edit {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.layout-edit__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}
.layout-edit__bar-left,
.layout-edit__bar-right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
/* 编辑区同主文字编辑的输入框：一圈边、里面照阅读视图排。 */
.layout-edit__surface {
    padding: var(--space-5) var(--space-4) var(--space-5);
    border: var(--border-w) solid var(--accent-main);
    border-radius: var(--radius-control);
    background: var(--bg-input);
}
.layout-edit__heading {
    margin: var(--space-5) 0 var(--space-2);
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--text-main);
}
.layout-edit__para {
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.7;
    color: var(--text-main);
}

/*
 * 块的外框（只给整块摆的视图标签）：常态一圈淡虚线，告诉作者“这是一整块、不是能打字的文字”；悬停换实线、左上角外沿出名字；
 * 选中 2px 强调色。外框与名字都不占位（outline、绝对定位），出现消失淡入淡出。
 */
.layout-block {
    position: relative;
    margin-block: var(--space-1);
    border-radius: var(--radius-panel);
    outline: 1px dashed color-mix(in srgb, var(--text-main) 22%, transparent);
    outline-offset: 4px;
    transition: outline-color var(--motion-fast) var(--ease-layout);
}
.layout-block[data-state="hover"] {
    outline: 1px solid color-mix(in srgb, var(--accent-main) 55%, transparent);
}
.layout-block[data-state="selected"] {
    outline: 2px solid var(--accent-main);
}
/* 名字骑在外框线的左上角（同表单分组的标题），不伸出编辑区、不压住上面的工具行。 */
.layout-label {
    position: absolute;
    top: calc(-0.75em - 2px);
    left: 10px;
    z-index: 1;
    padding: 0 6px;
    border-radius: 4px;
    font-size: var(--text-xs);
    line-height: 1.5;
    white-space: nowrap;
    color: var(--text-secondary);
    background: var(--bg-input);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.layout-block .layout-label {
    top: calc(-4px - 0.75em);
}
/* 行内的取值没有外框线可骑：名字浮在值的上方，只在指着时出现，像提示条，可以暂时盖住上一行。 */
.layout-value .layout-label {
    top: auto;
    bottom: calc(100% + 2px);
    left: 0;
    padding: 1px 6px;
    background: var(--bg-panel);
    box-shadow: 0 1px 3px var(--shadow-color), inset 0 0 0 1px var(--border-color);
}
[data-state="hover"] > .layout-label,
[data-state="selected"] > .layout-label {
    opacity: 1;
}
.layout-block[data-state="selected"] > .layout-label {
    color: var(--text-inverse);
    background: var(--accent-main);
    box-shadow: none;
}

/* 取值：有值同现在编辑里的小块（浅底、强调色细框）；空着写字段的提示，次级色、虚线框，不写“未知”。 */
.layout-value {
    position: relative;
    padding: 0.05em 0.3em;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 26%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.layout-value[data-state="hover"] {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}
.layout-value--empty {
    background: transparent;
    box-shadow: none;
    outline: 1px dashed color-mix(in srgb, var(--text-main) 28%, transparent);
    outline-offset: -1px;
    color: var(--text-muted);
}
.layout-value--empty[data-state="hover"] {
    background: var(--bg-hover);
}
</style>
