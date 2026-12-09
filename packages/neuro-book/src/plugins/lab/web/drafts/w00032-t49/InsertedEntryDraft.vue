<script setup lang="ts">
/**
 * w00032 t49 第 1 轮：插进对话的一条消息（扩展事件、后台任务的回执、插件的提醒）的两种画法，静态稿，见同名 .md。
 * line：沿用信息条目的一行，常显，点开看全文；card：轻量卡片，短的直接全显，长的露三行、渐隐，点展开。
 * 模型看不到的（只给用户看的）在标题后挂一个“仅你可见”的标记。
 */
import {AgentMarkdown} from "@notnotype/nb-agent-ui/lab";
import type {AgentConversationServices} from "@notnotype/nb-agent-ui";
import {computed, ref} from "vue";

import type {DraftEntry} from "./samples";

const props = defineProps<{
    entry: DraftEntry;
    variant: "line" | "card";
    services: AgentConversationServices;
    /** 英文场景。 */
    english?: boolean;
    /** 场景里预先展开。 */
    initiallyOpen?: boolean;
}>();

const open = ref(props.initiallyOpen === true);
/** 卡片：三行以内直接全显，不给展开。 */
const long = computed(() => props.entry.text.split("\n").filter((line) => line.trim() !== "").length > 3);
const firstLine = computed(() => props.entry.text.split("\n").find((line) => line.trim() !== "") ?? "");
const onlyYou = computed(() => (props.english === true ? "Only you" : "仅你可见"));
const expandLabel = computed(() => (props.english === true ? (open.value ? "Show less" : "Show more") : (open.value ? "收起" : "展开")));
</script>

<template>
    <!-- A：信息条目的一行 -->
    <div v-if="props.variant === 'line'" class="ied ied--line" role="note" :aria-label="props.entry.label" :data-model-visible="props.entry.modelVisible">
        <button type="button" class="ied-line__row" :aria-expanded="open" :disabled="props.entry.text === ''" @click="open = !open">
            <span :class="[props.entry.icon, 'ied__icon']" aria-hidden="true" />
            <span class="ied__label">{{ props.entry.label }}</span>
            <span v-if="!props.entry.modelVisible" class="ied__only"><span class="i-lucide-eye-off" aria-hidden="true" />{{ onlyYou }}</span>
            <span v-if="!open && props.entry.text !== ''" class="ied-line__text">{{ firstLine }}</span>
            <span v-if="props.entry.text !== ''" class="i-lucide-chevron-right ied__chevron" aria-hidden="true" />
        </button>
        <AgentMarkdown v-if="open" class="ied-line__body" :text="props.entry.text" :resolve-asset="props.services.resolveMarkdownAsset" />
    </div>

    <!-- B：轻量卡片 -->
    <div v-else class="ied ied--card" role="note" :aria-label="props.entry.label" :data-model-visible="props.entry.modelVisible">
        <div class="ied-card__head">
            <span :class="[props.entry.icon, 'ied__icon']" aria-hidden="true" />
            <span class="ied__label ied-card__label">{{ props.entry.label }}</span>
            <span v-if="!props.entry.modelVisible" class="ied__only"><span class="i-lucide-eye-off" aria-hidden="true" />{{ onlyYou }}</span>
        </div>
        <div v-if="props.entry.text !== ''" class="ied-card__body" :data-clamped="long && !open">
            <AgentMarkdown :text="props.entry.text" :resolve-asset="props.services.resolveMarkdownAsset" />
        </div>
        <button v-if="long" type="button" class="ied-card__more" :aria-expanded="open" @click="open = !open">
            {{ expandLabel }}<span class="i-lucide-chevron-down ied__chevron ied-card__chevron" aria-hidden="true" />
        </button>
    </div>
</template>

<style scoped>
.ied {
    min-width: 0;
}

.ied__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.ied__label {
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 只给用户看的：状态标记，不是说明文字；不只靠颜色，带图标。 */
.ied__only {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.ied__only > span {
    width: 11px;
    height: 11px;
}

.ied__chevron {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    opacity: 0.7;
    transition: transform var(--motion-move) var(--ease-layout);
}

/* A：与信息条目同一种一行，只是常显、字号大一档、与头像左缘对齐。 */
.ied-line__row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    min-height: 24px;
    padding: 0 4px;
    margin-left: -4px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ied-line__row:not(:disabled):hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ied-line__row:disabled {
    cursor: default;
}

.ied-line__text {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

[aria-expanded="true"] > .ied__chevron {
    transform: rotate(90deg);
}

.ied-line__body {
    margin: 2px 0 4px 6px;
    padding: 2px 10px;
    border-left: var(--border-w, 1px) solid var(--divider);
    --nb-agent-markdown-color: var(--text-secondary);
    --nb-agent-markdown-size: var(--text-sm);
}

/* B：轻量卡片。不铺发言的底色，只有一圈淡框；没有头像、角色行与操作栏，一眼看出不是谁说的话。 */
.ied--card {
    padding: 8px 12px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-panel);
}

.ied-card__head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.ied-card__label {
    color: var(--text-main);
    font-weight: 600;
}

.ied-card__body {
    margin-top: 4px;
    --nb-agent-markdown-color: var(--text-secondary);
    --nb-agent-markdown-size: var(--text-sm);
}

/* 长的露三行，底部渐隐；不设内滚，免得和对话的滚动嵌套。 */
.ied-card__body[data-clamped="true"] {
    max-height: calc(3 * 1.65em);
    overflow: hidden;
    mask-image: linear-gradient(to bottom, black 55%, transparent);
}

.ied-card__more {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-top: 2px;
    padding: 0 4px;
    margin-left: -4px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ied-card__more:hover {
    background: var(--bg-hover);
    color: var(--text-secondary);
}

[aria-expanded="true"] > .ied-card__chevron {
    transform: rotate(180deg);
}
</style>
