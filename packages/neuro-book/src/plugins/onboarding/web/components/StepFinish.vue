<script setup lang="ts">
/**
 * 最后一步：前面几步的选择概况；桌面壳里再加快捷方式、终端、开机自启、托盘四行与两个目录；遥测给了“发送哪些数据”时放在最后（同名 .md）。
 * 桌面几行与遥测都是可选伙伴，没有时这一步只有概况与一句话。
 */
import {computed} from "vue";

import {Button, Switch} from "@notnotype/nb-ui/components";

import type {DesktopOption} from "nbook/plugins/desktop/shared/contracts";

import type {OnboardingChange, OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";

const props = defineProps<{view: Omit<OnboardingView, "message">}>();
const emit = defineEmits<{
    (event: "change", change: OnboardingChange): void;
    (event: "open-place", place: "state-root" | "library"): void;
}>();
defineSlots<{telemetry?(): unknown}>();

const text = useOnboardingText();
const OPTION_ICONS: Readonly<Record<DesktopOption, string>> = {desktopShortcut: "i-lucide-monitor", terminalCommand: "i-lucide-terminal", openAtLogin: "i-lucide-log-in", tray: "i-lucide-panel-bottom"};

const desktop = computed(() => props.view.desktop);
const accountLine = computed(() => (props.view.account.phase === "signed-in" ? text("finish.summary.accountSignedIn", {name: props.view.account.name ?? ""}) : text("finish.summary.accountNone")));
const aiLine = computed(() => text(props.view.aiConnected ? "finish.summary.aiConnected" : "finish.summary.aiNone"));
const modeLine = computed(() => text(props.view.defaultMode === "ide" ? "finish.summary.modeIde" : "finish.summary.modeScene"));
const summary = computed(() => [
    {key: "account", icon: "i-lucide-user-round", label: text("finish.summary.account"), value: accountLine.value},
    {key: "ai", icon: "i-lucide-sparkles", label: text("finish.summary.ai"), value: aiLine.value},
    {key: "mode", icon: "i-lucide-layout-dashboard", label: text("finish.summary.mode"), value: modeLine.value},
]);
</script>

<template>
    <div class="step-finish" data-step-panel="finish">
        <h2 class="step-finish__title">{{ text("finish.heading") }}</h2>
        <p class="step-finish__lead">{{ text("finish.browserLead") }}</p>

        <dl class="step-finish__summary" data-finish-summary>
            <div v-for="row in summary" :key="row.key" class="step-finish__summary-row" :data-summary="row.key">
                <span class="step-finish__icon" :class="row.icon" aria-hidden="true" />
                <dt>{{ row.label }}</dt>
                <dd>{{ row.value }}</dd>
            </div>
        </dl>

        <section v-if="desktop !== null && desktop.shownOptions.length > 0" class="step-finish__section" data-finish-desktop>
            <h3 class="step-finish__heading">{{ text("finish.desktop.heading") }}</h3>
            <div class="step-finish__rows">
                <label v-for="option in desktop.shownOptions" :key="option" class="step-finish__row" :data-desktop-option="option">
                    <span class="step-finish__icon" :class="OPTION_ICONS[option]" aria-hidden="true" />
                    <span class="step-finish__text">
                        <span class="step-finish__row-title">{{ text(`finish.desktop.${option}.title`) }}</span>
                        <span class="step-finish__detail">{{ text(`finish.desktop.${option}.detail`) }}</span>
                    </span>
                    <Switch
                        :model-value="desktop.options[option]"
                        :aria-label="text(`finish.desktop.${option}.title`)"
                        @update:model-value="(value) => emit('change', {key: option, value: value === true})"
                    />
                </label>
            </div>
        </section>

        <section v-if="desktop !== null" class="step-finish__section">
            <div class="step-finish__rows">
                <div class="step-finish__row" data-place="state-root">
                    <span class="step-finish__icon i-lucide-library" aria-hidden="true" />
                    <span class="step-finish__text">
                        <span class="step-finish__row-title">{{ text("finish.desktop.stateRoot") }}</span>
                        <span class="step-finish__path">{{ desktop.places.stateRoot ?? "" }}</span>
                    </span>
                    <Button variant="secondary" size="sm" @click="emit('open-place', 'state-root')">{{ text("finish.desktop.open") }}</Button>
                </div>
                <div class="step-finish__row" data-place="library">
                    <span class="step-finish__icon i-lucide-folder-open" aria-hidden="true" />
                    <span class="step-finish__text">
                        <span class="step-finish__row-title">{{ text("finish.desktop.library") }}</span>
                        <span class="step-finish__path">{{ desktop.places.library ?? "" }}</span>
                        <span v-if="desktop.libraryMissing" class="step-finish__detail" data-library-missing>{{ text("finish.desktop.missing") }}</span>
                    </span>
                    <Button variant="secondary" size="sm" @click="emit('open-place', 'library')">{{ text("finish.desktop.open") }}</Button>
                </div>
            </div>
        </section>

        <section v-if="view.hasTelemetry" class="step-finish__section" data-finish-telemetry>
            <slot name="telemetry" />
        </section>
    </div>
</template>

<style scoped>
.step-finish {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-4);
}

.step-finish__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    text-align: center;
    color: var(--text-main);
}

.step-finish__lead {
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.6;
    text-align: center;
    color: var(--text-muted);
}

.step-finish__summary {
    display: flex;
    flex-direction: column;
    margin: 0;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.step-finish__summary-row {
    display: grid;
    grid-template-columns: auto 6em 1fr;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    font-size: var(--text-sm);
}

.step-finish__summary-row + .step-finish__summary-row {
    border-top: 1px solid color-mix(in srgb, var(--text-main) 8%, transparent);
}

.step-finish__summary-row dt {
    color: var(--text-muted);
}

.step-finish__summary-row dd {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--text-main);
}

.step-finish__section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.step-finish__heading {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.step-finish__rows {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.step-finish__row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
}

.step-finish__row + .step-finish__row {
    border-top: 1px solid color-mix(in srgb, var(--text-main) 8%, transparent);
}

label.step-finish__row {
    cursor: pointer;
}

.step-finish__icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.step-finish__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.step-finish__row-title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
}

.step-finish__detail {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 路径是内容：在不可选的外框里也要能选中复制（ui-development-spec 4.7）。 */
.step-finish__path {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-muted);
    overflow-wrap: anywhere;
    user-select: text;
}
</style>
