<script setup lang="ts">
/** 首次引导的外框（同名 .md）：固定尺寸的模态框，自己画页头、五步内容、页脚与状态行；每一步的内容在 `Step*.vue`。 */
import {computed, nextTick, ref, watch} from "vue";

import {Button, ModalDialog} from "@notnotype/nb-ui/components";

import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";

import type {ConnectFailure, ProviderId} from "../connect-ai";
import type {OnboardingChange, OnboardingStepKey, OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";
import StepAccount from "./StepAccount.vue";
import StepAi from "./StepAi.vue";
import StepAppearance from "./StepAppearance.vue";
import StepFinish from "./StepFinish.vue";
import StepPreferences from "./StepPreferences.vue";

const props = defineProps<{
    view: Omit<OnboardingView, "message">;
    /** 状态行的错误；宿主按当前语言取好。 */
    error: string | null;
    /** 账号插件交来了登录面板（`account` 插槽）。 */
    accountSlot: boolean;
}>();

defineSlots<{
    /** 登录一步里的账号面板；账号插件贡献。 */
    account?(): unknown;
    /** “发送哪些数据”（收尾一步里）；遥测贡献。 */
    telemetry?(): unknown;
}>();

const emit = defineEmits<{
    (event: "change", change: OnboardingChange): void;
    (event: "open-place", place: "state-root" | "library"): void;
    (event: "next"): void;
    (event: "back"): void;
    (event: "skip"): void;
    /** Esc：先收起来，不算跳过。 */
    (event: "postpone"): void;
    (event: "finish"): void;
    (event: "reveal-ai"): void;
    (event: "ai-enter"): void;
    (event: "ai-choose", provider: ProviderId): void;
    (event: "ai-leave"): void;
    (event: "ai-set", field: "secret" | "name" | "address", value: string): void;
    (event: "ai-connect"): void;
    (event: "ai-bind-main"): void;
}>();

const text = useOnboardingText();

const current = computed((): OnboardingStepKey => props.view.steps[props.view.step - 1] ?? "appearance");
const last = computed(() => props.view.step >= props.view.steps.length);
const progress = computed(() => text("progress", {step: props.view.step, total: props.view.steps.length, name: text(`steps.${current.value}`)}));

/** 往前走的那颗按钮：第四步没连好时它就是“先跳过”，连好了是“已连好，继续”。 */
const forward = computed((): {label: string; primary: boolean} => {
    if (last.value) return {label: text("buttons.finish"), primary: true};
    if (current.value === "account") return props.view.account.phase === "signed-in" ? {label: text("buttons.next"), primary: true} : {label: text("buttons.skipStep"), primary: false};
    if (current.value === "ai") return props.view.aiConnected ? {label: text("buttons.connected"), primary: true} : {label: text("buttons.skipAi"), primary: false};
    return {label: text("buttons.next"), primary: true};
});
const onForward = (): void => {
    if (last.value) emit("finish");
    else emit("next");
};
const onBack = (): void => {
    if (props.view.step === 1) emit("skip");
    else emit("back");
};

/** Esc 只是先收起来；点遮罩已关掉，别的原因不会来。 */
const onRequestClose = (reason: string): void => {
    if (reason === "escape") emit("postpone");
};

/**
 * 收尾写入中前进按钮是原生 disabled（nb-ui `Button` 的 `loading`），焦点在它上面时浏览器把焦点挪到 body。结束时焦点还没落到别处的，放回
 * 前进按钮；`watch` 在更新 DOM 之前跑，开始写入的那一刻焦点还在按钮上。
 */
const forwardButton = ref<{$el: HTMLElement} | null>(null);
let refocus = false;
watch(() => props.view.busy, (busy) => {
    const button = forwardButton.value?.$el ?? null;
    if (busy) {
        refocus = button !== null && document.activeElement === button;
        return;
    }
    if (!refocus) return;
    refocus = false;
    void nextTick(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) forwardButton.value?.$el.focus();
    });
});

/** 切换的方向固定（nb-ui `.nb-ui-switch`）；key 换了就是换步。 */
const contentKey = computed(() => `step-${props.view.step}`);
const failureText = (failure: ConnectFailure | null): string => (failure === null ? "" : text(`ai.failures.${failure}`));
</script>

<template>
    <!-- 挡页面：阻断，首次引导走完（或跳过）之前不该使用应用；框的尺寸全程不变，各步内容在中间的区域里滚动 -->
    <ModalDialog
        :open="view.open"
        width="min(860px, 92cqw)"
        height="min(616px, 86cqh)"
        max-height="none"
        :title="text('title')"
        :show-header="false"
        :show-footer="false"
        flush
        :close-on-overlay="false"
        :close-on-request="false"
        :dirty="false"
        initial-focus="[data-first-run-primary]"
        body-class="onboarding__body"
        data-first-run-wizard
        :data-step="view.step"
        :data-step-key="current"
        @request-close="onRequestClose"
    >
        <div class="onboarding">
            <header class="onboarding__header">
                <NeuroBookMark class="onboarding__mark" aria-hidden="true" />
                <h1 class="onboarding__title">{{ text("title") }}</h1>
                <span class="onboarding__count" aria-hidden="true">{{ text("progressShort", {step: view.step, total: view.steps.length}) }}</span>
                <div class="onboarding__progress" aria-hidden="true">
                    <span v-for="index in view.steps.length" :key="index" class="onboarding__segment" :class="{'is-on': index <= view.step}" />
                </div>
                <p class="sr-only" aria-live="polite" data-first-run-progress>{{ progress }}</p>
            </header>

            <main class="onboarding__main" data-onboarding-main>
                <Transition name="nb-ui-switch" mode="out-in">
                    <div :key="contentKey" class="onboarding__step">
                        <StepAppearance v-if="current === 'appearance'" :view="view" @change="(change) => emit('change', change)" />
                        <StepAccount v-else-if="current === 'account'" :has-panel="accountSlot" :available="view.account.available">
                            <slot name="account" />
                        </StepAccount>
                        <StepPreferences v-else-if="current === 'preferences'" :view="view" @change="(change) => emit('change', change)" />
                        <StepAi
                            v-else-if="current === 'ai'"
                            :view="view"
                            @reveal="emit('reveal-ai')"
                            @enter="emit('ai-enter')"
                            @choose="(provider) => emit('ai-choose', provider)"
                            @leave="emit('ai-leave')"
                            @set="(field, value) => emit('ai-set', field, value)"
                            @connect="emit('ai-connect')"
                            @bind-main="emit('ai-bind-main')"
                        />
                        <StepFinish v-else :view="view" @change="(change) => emit('change', change)" @open-place="(place) => emit('open-place', place)">
                            <template #telemetry><slot name="telemetry" /></template>
                        </StepFinish>
                    </div>
                </Transition>
            </main>

            <footer class="onboarding__footer">
                <!-- 状态行常驻一格：出现与消失不推动按钮，框的尺寸也不变。 -->
                <p class="onboarding__status" role="status" data-onboarding-status>{{ error ?? (current === "ai" ? failureText(view.ai?.failure ?? null) : "") }}</p>
                <div class="onboarding__buttons">
                    <Button :variant="'ghost'" :disabled="view.busy" data-first-run-secondary @click="onBack">{{ text(view.step === 1 ? "buttons.skipGuide" : "buttons.back") }}</Button>
                    <Button
                        ref="forwardButton"
                        :variant="forward.primary ? 'primary' : 'secondary'"
                        :loading="view.busy"
                        data-first-run-primary
                        @click="onForward"
                    >{{ forward.label }}</Button>
                </div>
            </footer>
        </div>
    </ModalDialog>
</template>

<style scoped>
:global(.onboarding__body) {
    padding: 0 !important;
}

/* 各步的窄版按这个框的宽度折，不按视口：框会放进比视口窄的容器（组件库的手机画布）。 */
.onboarding {
    container-type: inline-size;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    width: 100%;
    height: 100%;
    min-height: 0;
    color: var(--text-main);
}

.onboarding__header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    column-gap: var(--space-3);
    row-gap: var(--space-3);
    padding: var(--space-5) var(--space-8) 0;
}

.onboarding__mark {
    width: 24px;
    height: 24px;
}

.onboarding__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--text-main);
}

.onboarding__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 每段一列、等宽，列数随步数。 */
.onboarding__progress {
    display: grid;
    grid-column: 1 / -1;
    grid-auto-columns: 1fr;
    grid-auto-flow: column;
    gap: 6px;
}

.onboarding__segment {
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 12%, transparent);
    transition: background-color var(--motion-move) var(--ease-layout);
}

.onboarding__segment.is-on {
    background: var(--accent-main);
}

/* 中间这一块吃掉框里剩下的高度；内容多了在这里滚，框不变。 */
.onboarding__main {
    min-height: 0;
    overflow: auto;
    padding: var(--space-5) var(--space-8) var(--space-3);
}

.onboarding__step {
    display: flex;
    flex-direction: column;
    min-height: 100%;
}

/* 每一步的根撑满这一块：想垂直居中的步骤才居中得起来。 */
.onboarding__step > :deep(*) {
    flex: 1 1 auto;
}

.onboarding__footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-3) var(--space-8) var(--space-5);
}

.onboarding__status {
    flex: 1 1 14em;
    min-width: 0;
    min-height: 2.8em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--status-danger);
}

.onboarding__buttons {
    display: flex;
    flex: none;
    gap: var(--space-2);
}

@container (max-width: 480px) {
    .onboarding__header,
    .onboarding__main,
    .onboarding__footer {
        padding-inline: var(--space-4);
    }

    .onboarding__buttons {
        width: 100%;
    }

    .onboarding__buttons > * {
        flex: 1;
    }
}
</style>
