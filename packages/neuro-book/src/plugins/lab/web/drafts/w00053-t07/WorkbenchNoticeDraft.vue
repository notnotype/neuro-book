<script setup lang="ts">
/**
 * w00053 t07 第 1 轮静态稿：向导被跳过、或在浏览器里打开时，工作台里的告知（同名 .md）。两个候选画在同一块假的编辑区上：
 * A 是右下角的工作台通知（不自动消失，一个动作“打开设置”加关闭）；B 是右下角一张带“使用统计”开关的小卡片。
 */
import {Button, Notification, Switch} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {NOTICE} from "./copy";

withDefaults(defineProps<{
    variant?: "toast" | "card";
}>(), {variant: "toast"});

const usageOn = ref(false);
const PARAGRAPHS = [
    "雨下到第三天，镇上的人开始把船拖上屋顶。",
    "她站在码头尽头，看水一寸一寸漫过最后一级台阶，手里那封信已经湿透，字迹晕开成一片蓝。",
    "“你还在等他？”渡口的老人问。她没回头。",
];
</script>

<template>
    <div class="workbench-notice-draft">
        <div class="workbench-notice-draft__page" aria-hidden="true">
            <h1>第十二章 水位</h1>
            <p v-for="line in PARAGRAPHS" :key="line">{{ line }}</p>
        </div>
        <div class="workbench-notice-draft__corner">
            <Notification
                v-if="variant === 'toast'"
                tone="info"
                :title="NOTICE.toast.title"
                :message="NOTICE.toast.message"
                :action-label="NOTICE.toast.open"
                dismissible
                :close-label="NOTICE.toast.dismiss"
                class="workbench-notice-draft__toast"
            />
            <section v-else class="workbench-notice-draft__card" aria-labelledby="workbench-notice-draft-card">
                <h2 id="workbench-notice-draft-card">{{ NOTICE.toast.title }}</h2>
                <p>{{ NOTICE.toast.message }}</p>
                <label class="workbench-notice-draft__row">
                    <span class="workbench-notice-draft__row-text">
                        <span>{{ NOTICE.usage.title }}</span>
                        <span>{{ NOTICE.usage.detail }}</span>
                    </span>
                    <Switch v-model="usageOn" :aria-label="NOTICE.usage.title" />
                </label>
                <div class="workbench-notice-draft__actions">
                    <Button variant="ghost" size="sm">{{ NOTICE.toast.open }}</Button>
                    <Button variant="primary" size="sm">{{ NOTICE.toast.dismiss }}</Button>
                </div>
            </section>
        </div>
    </div>
</template>

<style scoped>
.workbench-notice-draft {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 520px;
    overflow: hidden;
    background: var(--bg-editor, var(--bg-panel));
}

.workbench-notice-draft__page {
    max-width: 40em;
    margin: 0 auto;
    padding: 64px var(--space-6);
    font-family: var(--font-display);
    line-height: 2;
    color: var(--text-main);
}

.workbench-notice-draft__page h1 {
    margin: 0 0 var(--space-6);
    font-size: 24px;
    font-weight: 600;
}

.workbench-notice-draft__page p {
    margin: 0 0 var(--space-4);
    font-size: 17px;
    text-indent: 2em;
}

/* 与工作台通知视口同一个角：右下，离边 16px。 */
.workbench-notice-draft__corner {
    position: absolute;
    right: 16px;
    bottom: 16px;
    width: 360px;
    max-width: calc(100% - 32px);
}

.workbench-notice-draft__toast {
    box-shadow: var(--shadow-popover);
}

.workbench-notice-draft__card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border: var(--border-w) solid var(--border-subtle, var(--divider));
    border-radius: var(--radius-panel);
    background: var(--bg-popover, var(--bg-panel));
    box-shadow: var(--shadow-popover);
}

.workbench-notice-draft__card h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.workbench-notice-draft__card p {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.workbench-notice-draft__row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    cursor: pointer;
}

.workbench-notice-draft__row-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--text-sm);
}

.workbench-notice-draft__row-text span + span {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.workbench-notice-draft__actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
}
</style>
