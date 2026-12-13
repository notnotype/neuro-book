<script setup lang="ts">
/**
 * 控制台与管理区的门：按会话状态决定画内容还是画说明（`site.market-web` 输出 10）。
 * - 加载中：占位，不闪登录。
 * - 匿名：整页跳登录；跳之前记一笔，登录回来仍是匿名就停在错误页，不再自动跳（环保护）。
 * - 条款待补、被封、不可用：顶栏下的状态行已经说明原因，这里只占住页面，不画内容。
 * - 管理区只给管理员：别的账号回控制台首页。
 */
import {Button, EmptyState, Skeleton} from "@notnotype/nb-ui/components";
import {computed, watch} from "vue";
import {RouterView, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {useNoindex} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const route = useRoute();
const router = useRouter();
const t = useMarketText();
useNoindex();

const area = computed(() => (route.meta.area === "admin" ? "admin" : "console"));
const state = computed(() => ctx.sessionState.value);
/** `next` 只带路径与查询串，不带片段。 */
const here = computed(() => route.fullPath.split("#")[0] ?? "/");
const looped = computed(() => state.value === "anonymous" && ctx.loginRedirected());

watch(
    state,
    (value) => {
        if (value !== "anonymous" || ctx.loginRedirected()) return;
        ctx.markLoginRedirect();
        ctx.navigateExternal(ctx.loginUrl(here.value));
    },
    {immediate: true},
);

watch(
    () => [area.value, state.value, ctx.user.value?.role] as const,
    ([current, session, role]) => {
        if (current === "admin" && session === "authenticated" && role !== "admin") void router.replace("/console");
    },
    {immediate: true},
);

const allowed = computed(() => state.value === "authenticated" && (area.value === "console" || ctx.user.value?.role === "admin"));

function loginAgain(): void {
    ctx.navigateExternal(ctx.loginUrl(here.value));
}
</script>

<template>
    <div class="market-account" :data-market-account="area" :data-gate="allowed ? 'open' : state">
        <div class="market-account__inner">
            <RouterView v-if="allowed" />
            <div v-else-if="state === 'loading'" class="market-account__gate" role="status" aria-busy="true" :aria-label="t('console.gate.loading')">
                <Skeleton width="40%" />
                <Skeleton shape="block" height="140px" />
                <Skeleton shape="block" height="220px" />
            </div>
            <EmptyState v-else-if="looped" class="market-account__gate" :title="t('console.gate.loopTitle')" :description="t('console.gate.loopDesc')" icon-class="i-lucide-cookie" data-gate-loop>
                <template #action><Button variant="primary" data-gate-login @click="loginAgain">{{ t("console.gate.login") }}</Button></template>
            </EmptyState>
            <EmptyState v-else-if="state === 'anonymous'" class="market-account__gate" :title="t('console.gate.redirecting')" icon-class="i-lucide-log-in" />
            <EmptyState v-else-if="state === 'unavailable'" class="market-account__gate" :title="t('console.gate.unavailableTitle')" icon-class="i-lucide-cloud-off" data-gate-unavailable>
                <template #action><Button variant="subtle" data-gate-retry @click="ctx.refreshSession()">{{ t("console.gate.retry") }}</Button></template>
            </EmptyState>
            <EmptyState v-else class="market-account__gate" :title="t('console.gate.blockedTitle')" icon-class="i-lucide-shield-alert" data-gate-blocked />
        </div>
    </div>
</template>

<style scoped>
.market-account {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
}

/* 版心与公开页相同：宽度上限、左右边距和上下留白都放在内层，外层交给换页过渡去铺满。 */
.market-account__inner {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-7) var(--market-shell-gutter) var(--space-8);
}

.market-account__gate {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding-top: var(--space-8);
}
</style>
