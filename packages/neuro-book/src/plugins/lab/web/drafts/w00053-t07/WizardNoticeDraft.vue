<script setup lang="ts">
/**
 * w00053 t07 第 1 轮静态稿：首次启动向导里新加的一步“匿名统计”（同名 .md）。照 `FirstRunWizard` 的外框、进度、看板娘与行的画法，
 * 进度改成五段，这一步排在“桌面”之后、“准备好了”之前。只画这一步；前后几步不变，评审板旁附现状截图。
 */
import {Button, ModalDialog, Switch} from "@notnotype/nb-ui/components";
import {ref, watch} from "vue";

import NeuroBookMood from "nbook/ui/brand/NeuroBookMood.vue";

import {NOTICE} from "./copy";

const props = withDefaults(defineProps<{
    /** 两个开关的初值：缺省是“匿名统计开、使用统计关”。 */
    usage?: boolean;
    anonymous?: boolean;
    /** 候选：A 两行开关都给；B 只给“使用统计”一行，匿名统计只在正文里说、到设置里关。 */
    variant?: "both" | "usage-only";
    /** 点开“完整说明”的样子。 */
    details?: boolean;
}>(), {usage: false, anonymous: true, variant: "both", details: false});

const usageOn = ref(props.usage);
const anonymousOn = ref(props.anonymous);
const showDetails = ref(props.details);
watch(() => [props.usage, props.anonymous, props.details] as const, ([usage, anonymous, details]) => {
    usageOn.value = usage;
    anonymousOn.value = anonymous;
    showDetails.value = details;
});
</script>

<template>
    <ModalDialog
        :open="true"
        size="md"
        :width="640"
        :height="540"
        title="首次启动向导"
        :show-header="false"
        :close-on-overlay="false"
        :close-on-request="false"
        body-class="wizard-notice-draft__body"
        data-telemetry-wizard-draft
    >
        <div class="wizard-notice-draft">
            <div class="wizard-notice-draft__progress" aria-hidden="true">
                <span v-for="index in 5" :key="index" class="wizard-notice-draft__segment" :class="{'is-on': index <= 4}" />
            </div>
            <div class="wizard-notice-draft__stage" aria-hidden="true">
                <div class="wizard-notice-draft__mood">
                    <NeuroBookMood state="focus" />
                </div>
            </div>
            <div class="wizard-notice-draft__content">
                <h2 class="wizard-notice-draft__title">{{ NOTICE.wizard.heading }}</h2>
                <p class="wizard-notice-draft__lead">{{ NOTICE.wizard.lead }}</p>
                <div class="wizard-notice-draft__rows">
                    <label v-if="variant === 'both'" class="wizard-notice-draft__row">
                        <span class="wizard-notice-draft__icon i-lucide-chart-no-axes-column" aria-hidden="true" />
                        <span class="wizard-notice-draft__text">
                            <span class="wizard-notice-draft__row-title">{{ NOTICE.anonymous.title }}</span>
                            <span class="wizard-notice-draft__row-detail">{{ NOTICE.anonymous.detail }}</span>
                        </span>
                        <Switch v-model="anonymousOn" :aria-label="NOTICE.anonymous.title" />
                    </label>
                    <label class="wizard-notice-draft__row" :class="{'is-off': !anonymousOn}">
                        <span class="wizard-notice-draft__icon i-lucide-bug" aria-hidden="true" />
                        <span class="wizard-notice-draft__text">
                            <span class="wizard-notice-draft__row-title">{{ NOTICE.usage.title }}</span>
                            <span class="wizard-notice-draft__row-detail">{{ NOTICE.usage.detail }}</span>
                        </span>
                        <Switch v-model="usageOn" :disabled="!anonymousOn" :aria-label="NOTICE.usage.title" />
                    </label>
                </div>
                <Button variant="ghost" size="sm" class="wizard-notice-draft__more" @click="showDetails = true">{{ NOTICE.wizard.more }}</Button>
            </div>
        </div>
        <template #status>
            <span>以后都能在设置里改</span>
        </template>
        <template #footer>
            <Button variant="secondary">上一步</Button>
            <Button variant="primary">下一步</Button>
        </template>
    </ModalDialog>
    <ModalDialog v-model:open="showDetails" size="md" :width="560" :title="NOTICE.full.title">
        <div class="wizard-notice-draft__full">
            <p v-for="line in NOTICE.full.summary" :key="line">{{ line }}</p>
        </div>
        <template #footer>
            <Button variant="primary" @click="showDetails = false">知道了</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
:global(.wizard-notice-draft__body) {
    padding: 0 !important;
}

.wizard-notice-draft {
    display: flex;
    flex-direction: column;
    min-height: 100%;
    padding: var(--space-5) var(--space-8) var(--space-2);
}

.wizard-notice-draft__progress {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
}

.wizard-notice-draft__segment {
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 12%, transparent);
}

.wizard-notice-draft__segment.is-on {
    background: var(--accent-main);
}

.wizard-notice-draft__stage {
    position: relative;
    height: 48px;
    margin: var(--space-5) 0 var(--space-4);
}

.wizard-notice-draft__mood {
    position: absolute;
    top: 0;
    left: 50%;
    width: 128px;
    margin-left: -64px;
    overflow: hidden;
    border-radius: 28px;
    transform: scale(0.375);
    transform-origin: top center;
}

.wizard-notice-draft__content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    text-align: center;
}

.wizard-notice-draft__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

.wizard-notice-draft__lead {
    max-width: 30em;
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.6;
    color: var(--text-muted);
}

.wizard-notice-draft__rows {
    display: flex;
    flex-direction: column;
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    text-align: left;
}

.wizard-notice-draft__row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    cursor: pointer;
}

.wizard-notice-draft__row + .wizard-notice-draft__row {
    border-top: 1px solid color-mix(in srgb, var(--text-main) 8%, transparent);
}

.wizard-notice-draft__row.is-off .wizard-notice-draft__text {
    opacity: 0.55;
    transition: opacity var(--motion-fast);
}

.wizard-notice-draft__icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.wizard-notice-draft__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.wizard-notice-draft__row-title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
}

.wizard-notice-draft__row-detail {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.wizard-notice-draft__more {
    align-self: center;
}

.wizard-notice-draft__full {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-main);
}

.wizard-notice-draft__full p {
    margin: 0;
}
</style>
