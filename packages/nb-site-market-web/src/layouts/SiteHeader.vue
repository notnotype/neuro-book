<script setup lang="ts">
import {BrandLockup} from "@notnotype/nb-site-shell/brand";
import {SiteTopBar} from "@notnotype/nb-site-shell/shell";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
const route = useRoute();
const router = useRouter();

const signedIn = computed(() => ctx.sessionState.value === "authenticated" && ctx.user.value !== null);
const isAdmin = computed(() => ctx.user.value?.role === "admin");

/** 目录页上搜索框跟着地址里的词走（后退、前进也是）；别的页上是空的。 */
const searched = computed(() => (route.name === "plugins" && typeof route.query.q === "string" ? route.query.q : ""));
const term = ref(searched.value);
watch(searched, (next) => {
    term.value = next;
});

function submitSearch(): void {
    const q = term.value.trim();
    void router.push(q === "" ? {path: "/plugins"} : {path: "/plugins", query: {q}});
}

const appearanceLabel = computed(() => {
    const current = ctx.theme.appearance.value;
    if (current === "light") return t("brand.appearanceLight");
    if (current === "dark") return t("brand.appearanceDark");
    return t("brand.appearanceSystem");
});

const appearanceIcon = computed(() => {
    const current = ctx.theme.appearance.value;
    if (current === "light") return "i-lucide-sun";
    if (current === "dark") return "i-lucide-moon";
    return "i-lucide-monitor";
});

/** 当前地址在这一节里（详情页也算目录）：按钮自己不知道路由，高亮由这里给。 */
function inSection(prefix: string): boolean {
    return route.path === prefix || route.path.startsWith(`${prefix}/`);
}

/** 退出成功后回首页；先让会话变匿名、门不跳登录（`signedOut`），再换路由。失败时留在原页，状态行提示重试。 */
async function logout(): Promise<void> {
    if (await ctx.logout()) await router.replace("/");
}

function goLogin(): void {
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}
</script>

<template>
    <SiteTopBar class="market-header" :search-label="t('header.search')" :search-close-label="t('common.cancel')">
        <template #brand>
            <RouterLink to="/" class="market-header__brand" data-market-brand>
                <BrandLockup :suffix="t('brand.suffix')" />
            </RouterLink>
        </template>

        <template #nav>
            <nav :aria-label="t('header.nav')">
                <Button :as="RouterLink" to="/plugins" variant="ghost" size="sm" :class="{'market-header__link--active': inSection('/plugins')}" data-market-nav-plugins>
                    {{ t("brand.browse") }}
                </Button>
                <Button :as="RouterLink" to="/categories" variant="ghost" size="sm" :class="{'market-header__link--active': inSection('/categories')}" data-market-nav-categories>
                    {{ t("brand.categories") }}
                </Button>
            </nav>
        </template>

        <template #search>
            <form role="search" @submit.prevent="submitSearch">
                <Input
                    v-model="term"
                    type="search"
                    icon-class="i-lucide-search"
                    :placeholder="t('header.searchPlaceholder')"
                    :aria-label="t('header.search')"
                    data-market-search
                />
            </form>
        </template>

        <template #actions>
            <!-- 会话读完之前这一格固定宽度，读完后换成登录或账号入口，顶栏上别的东西不动。 -->
            <div class="market-header__session" data-market-session :data-state="ctx.sessionState.value">
                <IconButton
                    :icon-class="appearanceIcon"
                    :title="`${t('brand.appearance')}：${appearanceLabel}`"
                    :aria-label="`${t('brand.appearance')}：${appearanceLabel}`"
                    data-market-appearance
                    @click="ctx.theme.cycleAppearance()"
                />
                <template v-if="signedIn">
                    <Button :as="RouterLink" to="/console" variant="subtle" icon-class="i-lucide-layout-dashboard" :aria-label="t('brand.console')" data-market-console>
                        <span class="market-header__console-label">{{ t("brand.console") }}</span>
                    </Button>
                    <Button v-if="isAdmin" :as="RouterLink" to="/admin" variant="ghost" class="market-header__admin" data-market-admin>{{ t("brand.admin") }}</Button>
                    <IconButton icon-class="i-lucide-log-out" :title="t('brand.logout')" :aria-label="t('brand.logout')" data-market-logout @click="logout" />
                </template>
                <Button v-else-if="ctx.sessionState.value === 'anonymous'" data-market-login @click="goLogin">{{ t("brand.login") }}</Button>
                <Button v-else-if="ctx.sessionState.value === 'unavailable'" variant="subtle" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
            </div>
        </template>
    </SiteTopBar>
</template>

<style scoped>
.market-header__brand {
    display: inline-flex;
    color: inherit;
    text-decoration: none;
}

.market-header__session {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 32px;
}

.market-header :deep(nav) {
    display: inline-flex;
    gap: var(--space-1);
}

/* 当前页高亮：RouterLink 命中时加这个 class（Button 自己不知道路由）。 */
.market-header__link--active {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

/* 登录态在 390 宽时右侧四个按钮占去的宽度，让品牌的“/ 插件市场”后缀压到搜索图标上；窄到这个程度只留品牌名。 */
@media (max-width: 440px) {
    .market-header__brand :deep(.nb-site-lockup__slash),
    .market-header__brand :deep(.nb-site-lockup__suffix) {
        display: none;
    }
}

/* 手机宽只留品牌、搜索、外观与账号入口（控制台入口只剩图标）：管理入口在控制台页里也能进。 */
@media (max-width: 720px) {
    .market-header__admin,
    .market-header__console-label {
        display: none;
    }
}
</style>
