<script setup lang="ts">
/**
 * w00053 t04 第 1 轮静态稿：工作台右下角的问卷邀请（同名 .md）。用产品的工作台通知：常驻，一个动作“参加”，加关闭。
 * 背景是一块假的编辑区，看邀请压在正文上的分量。
 */
import {Notification} from "@notnotype/nb-ui/components";

import {SURVEY} from "./samples";

const PARAGRAPHS = [
    "雨下到第三天，镇上的人开始把船拖上屋顶。",
    "她站在码头尽头，看水一寸一寸漫过最后一级台阶，手里那封信已经湿透，字迹晕开成一片蓝。",
    "“你还在等他？”渡口的老人问。她没回头。",
];
</script>

<template>
    <div class="survey-invite-draft" data-survey-invite-draft>
        <div class="survey-invite-draft__page" aria-hidden="true">
            <h1>第十二章 水位</h1>
            <p v-for="line in PARAGRAPHS" :key="line">{{ line }}</p>
        </div>
        <div class="survey-invite-draft__corner">
            <Notification
                tone="info"
                :title="SURVEY.title"
                :message="`${SURVEY.questions.length} 道题，不包含账号、设备或安装标识。`"
                action-label="参加"
                dismissible
                close-label="关闭"
                class="survey-invite-draft__toast"
            />
        </div>
    </div>
</template>

<style scoped>
.survey-invite-draft {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 480px;
    overflow: hidden;
    background: var(--bg-editor, var(--bg-panel));
}

.survey-invite-draft__page {
    max-width: 40em;
    margin: 0 auto;
    padding: 64px var(--space-6);
    font-family: var(--font-display);
    line-height: 2;
    color: var(--text-main);
}

.survey-invite-draft__page h1 {
    margin: 0 0 var(--space-6);
    font-size: 24px;
    font-weight: 600;
}

.survey-invite-draft__page p {
    margin: 0 0 var(--space-4);
    font-size: 17px;
    text-indent: 2em;
}

/* 与工作台通知视口同一个角：右下，离边 16px。 */
.survey-invite-draft__corner {
    position: absolute;
    right: 16px;
    bottom: 16px;
    width: 360px;
    max-width: calc(100% - 32px);
}

.survey-invite-draft__toast {
    box-shadow: var(--shadow-popover);
}
</style>
