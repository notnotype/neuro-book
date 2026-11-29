<script setup lang="ts">
/**
 * 首次启动向导里“发送哪些数据”这一步的内容（同名 .md；docs/specs/telemetry/client.md 输出 3）：标题、一段说明、两行开关与“会发送什么”。
 * 受控零件：两个开关的值经 props 进来，拨了发 `update:*`，写入时机在宿主（`web/wizard-step.ts`）与向导。
 */
import {Button, Dialog, Switch} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {useTelemetryText} from "../text";

const props = defineProps<{
    basic: boolean;
    /** 显示的值：基础统计关着时宿主给 false。 */
    usage: boolean;
}>();

const emit = defineEmits<{
    (event: "update:basic", value: boolean): void;
    (event: "update:usage", value: boolean): void;
}>();

const text = useTelemetryText();
const details = ref(false);
const SUMMARY = ["basic", "heartbeat", "usage", "never", "server"] as const;
</script>

<template>
    <div class="telemetry-wizard-step" data-telemetry-wizard-step>
        <h2 class="telemetry-wizard-step__title">{{ text("notice.wizard.heading") }}</h2>
        <p class="telemetry-wizard-step__lead">{{ text("notice.wizard.lead") }}</p>
        <div class="telemetry-wizard-step__rows">
            <label class="telemetry-wizard-step__row" data-telemetry-option="basic">
                <span class="telemetry-wizard-step__icon i-lucide-chart-no-axes-column" aria-hidden="true" />
                <span class="telemetry-wizard-step__text">
                    <span class="telemetry-wizard-step__row-title">{{ text("settings.basic.title") }}</span>
                    <span class="telemetry-wizard-step__row-detail">{{ text("settings.basic.description") }}</span>
                </span>
                <Switch :model-value="props.basic" :aria-label="text('settings.basic.title')" @update:model-value="(value: boolean) => emit('update:basic', value)" />
            </label>
            <label class="telemetry-wizard-step__row" :class="{'is-off': !props.basic}" data-telemetry-option="usage">
                <span class="telemetry-wizard-step__icon i-lucide-bug" aria-hidden="true" />
                <span class="telemetry-wizard-step__text">
                    <span class="telemetry-wizard-step__row-title">{{ text("settings.usage.title") }}</span>
                    <Transition name="telemetry-wizard-step-fade" mode="out-in">
                        <span :key="String(props.basic)" class="telemetry-wizard-step__row-detail">{{ text(props.basic ? "settings.usage.description" : "page.basicOff") }}</span>
                    </Transition>
                </span>
                <Switch :model-value="props.usage" :disabled="!props.basic" :aria-label="text('settings.usage.title')" @update:model-value="(value: boolean) => emit('update:usage', value)" />
            </label>
        </div>
        <Button variant="ghost" size="sm" data-telemetry-details @click="details = true">{{ text("notice.wizard.more") }}</Button>
        <Dialog v-model:open="details" size="md" :width="560" :title="text('notice.full.title')" data-telemetry-details-dialog>
            <div class="telemetry-wizard-step__full">
                <p v-for="line in SUMMARY" :key="line">{{ text(`notice.full.summary.${line}`) }}</p>
            </div>
            <template #footer>
                <Button variant="primary" @click="details = false">{{ text("notice.full.close") }}</Button>
            </template>
        </Dialog>
    </div>
</template>

<style scoped>
/* 版式同向导的其它几步（`FirstRunWizard` 的内容区）：标题、说明、圆角面上的几行开关，居中排。 */
.telemetry-wizard-step {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    text-align: center;
}

.telemetry-wizard-step__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

.telemetry-wizard-step__lead {
    max-width: 30em;
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.6;
    color: var(--text-muted);
}

.telemetry-wizard-step__rows {
    display: flex;
    flex-direction: column;
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    text-align: left;
}

.telemetry-wizard-step__row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    cursor: pointer;
}

.telemetry-wizard-step__row + .telemetry-wizard-step__row {
    border-top: 1px solid color-mix(in srgb, var(--text-main) 8%, transparent);
}

.telemetry-wizard-step__row.is-off {
    cursor: default;
}

.telemetry-wizard-step__row-title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
    transition: opacity var(--motion-fast);
}

.telemetry-wizard-step__row.is-off .telemetry-wizard-step__row-title {
    opacity: 0.55;
}

.telemetry-wizard-step__icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.telemetry-wizard-step__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.telemetry-wizard-step__row-detail {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.telemetry-wizard-step-fade-enter-active,
.telemetry-wizard-step-fade-leave-active {
    transition-property: opacity;
    transition-duration: var(--motion-fast);
}

.telemetry-wizard-step-fade-enter-from,
.telemetry-wizard-step-fade-leave-to {
    opacity: 0;
}

.telemetry-wizard-step__full {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-main);
}

.telemetry-wizard-step__full p {
    margin: 0;
}
</style>
