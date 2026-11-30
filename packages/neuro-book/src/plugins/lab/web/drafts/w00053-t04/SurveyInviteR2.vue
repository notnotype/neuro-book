<script setup lang="ts">
/**
 * w00053 t04 第 2 轮静态稿：工作台右下角的问卷邀请（同名 .md），两种候选并排比较：
 * - `notice`：仍是工作台通知，给 nb-ui 的 Notification 加一种中性色调（不带色调图标、不染底，面同浮层）。
 *   草稿里用样式改出这个样子；实现时是 Notification 的一个新 tone，别的插件也能用。邀请照旧进通知中心。
 * - `card`：问卷自己的邀请卡，两个有名字的按钮（关闭、参加），没有右上角的叉；不经工作台通知，也不进通知中心。
 * 背景是一块假的编辑区，看邀请压在正文上的分量。
 */
import {Button, Notification} from "@notnotype/nb-ui/components";

import {SURVEY} from "./samples";

withDefaults(defineProps<{
    variant?: "notice" | "card";
}>(), {variant: "notice"});

const PARAGRAPHS = [
    "雨下到第三天，镇上的人开始把船拖上屋顶。",
    "她站在码头尽头，看水一寸一寸漫过最后一级台阶，手里那封信已经湿透，字迹晕开成一片蓝。",
    "“你还在等他？”渡口的老人问。她没回头。",
];
const MESSAGE = `${SURVEY.questions.length} 道题，不包含账号、设备或安装标识。`;
</script>

<template>
    <div class="survey-invite-r2" data-survey-invite-r2>
        <div class="survey-invite-r2__page" aria-hidden="true">
            <h1>第十二章 水位</h1>
            <p v-for="line in PARAGRAPHS" :key="line">{{ line }}</p>
        </div>
        <div class="survey-invite-r2__corner">
            <Notification
                v-if="variant === 'notice'"
                :title="SURVEY.title"
                :message="MESSAGE"
                action-label="参加"
                dismissible
                close-label="关闭"
                class="survey-invite-r2__notice"
            />
            <section v-else class="survey-invite-r2__card" role="status" :aria-label="SURVEY.title">
                <h2>{{ SURVEY.title }}</h2>
                <p>{{ MESSAGE }}</p>
                <div class="survey-invite-r2__actions">
                    <Button variant="ghost" size="sm">关闭</Button>
                    <Button variant="primary" size="sm">参加</Button>
                </div>
            </section>
        </div>
    </div>
</template>

<style scoped>
.survey-invite-r2 {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 480px;
    overflow: hidden;
    background: var(--bg-editor, var(--bg-panel));
}

.survey-invite-r2__page {
    max-width: 40em;
    margin: 0 auto;
    padding: 64px var(--space-6);
    font-family: var(--font-display);
    line-height: 2;
    color: var(--text-main);
}

.survey-invite-r2__page h1 {
    margin: 0 0 var(--space-6);
    font-size: 24px;
    font-weight: 600;
}

.survey-invite-r2__page p {
    margin: 0 0 var(--space-4);
    font-size: 17px;
    text-indent: 2em;
}

/* 与工作台通知视口同一个角：右下，离边 16px。 */
.survey-invite-r2__corner {
    position: absolute;
    right: 16px;
    bottom: 16px;
    width: 340px;
    max-width: calc(100% - 32px);
    animation: survey-invite-r2-in var(--motion-dialog) var(--ease-layout) both;
}

/* 中性色调：不染底、不带色调图标，面同浮层；动作取强调色（主操作）。 */
.survey-invite-r2__notice {
    border-color: var(--divider) !important;
    background: var(--overlay-surface) !important;
    box-shadow: var(--shadow-popover) !important;
    --nb-notification-tone: var(--accent-main) !important;
}

.survey-invite-r2__notice:deep(> span:first-child) {
    display: none;
}

.survey-invite-r2__card {
    padding: var(--space-4) var(--space-4) var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--overlay-surface);
    box-shadow: var(--shadow-popover);
    color: var(--text-main);
}

.survey-invite-r2__card h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.survey-invite-r2__card p {
    margin: var(--space-1) 0 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-secondary);
}

.survey-invite-r2__actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-3);
}

/* 原地轻浮落位，不从屏外滑入，免得惊扰写作的余光。 */
@keyframes survey-invite-r2-in {
    from {
        opacity: 0;
        transform: translateY(10px);
    }
}

@media (prefers-reduced-motion: reduce) {
    .survey-invite-r2__corner {
        animation-name: none;
    }
}
</style>
