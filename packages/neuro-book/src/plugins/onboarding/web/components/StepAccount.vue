<script setup lang="ts">
/** 第二步：登录（同名 .md）。面板由账号插件经 `onboarding.account-step` 贡献、放进默认插槽；没有贡献时只有一句话，这一步照样可以跳过。 */
import {useOnboardingText} from "../text";

defineProps<{
    /** 账号插件交来了面板。 */
    hasPanel: boolean;
    /** 窗口里有账号插件（面板还在加载时也为真）。 */
    available: boolean;
}>();

defineSlots<{default?(): unknown}>();

const text = useOnboardingText();
</script>

<template>
    <div class="step-account" data-step-panel="account">
        <h2 class="step-account__title">{{ text("account.heading") }}</h2>
        <div class="step-account__panel" data-onboarding-account>
            <slot v-if="hasPanel" />
            <p v-else-if="!available" class="step-account__none">{{ text("account.none") }}</p>
        </div>
    </div>
</template>

<style scoped>
.step-account {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-6);
    min-height: 100%;
    text-align: center;
}

.step-account__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

.step-account__panel {
    display: flex;
    justify-content: center;
    width: min(420px, 100%);
    min-height: 140px;
}

.step-account__none {
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.6;
    color: var(--text-muted);
}
</style>
