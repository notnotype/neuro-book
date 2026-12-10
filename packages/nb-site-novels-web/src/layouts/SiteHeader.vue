<script setup lang="ts">
import {BrandLockup} from "@notnotype/nb-site-shell/brand";
import {SiteTopBar} from "@notnotype/nb-site-shell/shell";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";
import {useLogout} from "./account-actions";
import {UserMenu} from "./user-menu";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();
const logout = useLogout();

const signedIn = computed(() => ctx.sessionState.value === "authenticated" && ctx.user.value !== null);

/** 搜索页上搜索框跟着地址里的词走（后退、前进也是）；别的页上是空的。 */
const searched = computed(() => (route.name === "search" && typeof route.query.q === "string" ? route.query.q : ""));
const term = ref(searched.value);
watch(searched, (next) => {
    term.value = next;
});

function submitSearch(): void {
    const q = term.value.trim();
    if (q !== "") void router.push({name: "search", query: {q}});
    // 搜索页上提交空框：回到不带词的结果。
    else if (route.name === "search") void router.push({name: "search"});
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

function goLogin(): void {
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}
</script>

<template>
    <SiteTopBar class="novels-header" :class="{'novels-header--consent': ctx.sessionState.value === 'consent_required'}" :search-label="t('header.search')" :search-close-label="t('common.cancel')">
        <template #brand>
            <RouterLink to="/" class="novels-header__brand" data-novels-brand>
                <BrandLockup :suffix="t('brand.suffix')" />
            </RouterLink>
        </template>

        <template #nav>
            <nav :aria-label="t('header.nav')">
                <RouterLink to="/" class="novels-header__link" exact-active-class="novels-header__link--active">
                    {{ t("brand.home") }}
                </RouterLink>
            </nav>
        </template>

        <template #search>
            <form role="search" @submit.prevent="submitSearch">
                <Input
                    v-model="term"
                    type="search"
                    icon-class="i-lucide-search"
                    :placeholder="t('library.searchPlaceholder')"
                    :aria-label="t('header.search')"
                    data-novels-search
                />
            </form>
        </template>

        <template #actions>
            <!-- 手机宽的底部标签栏有书架，顶栏上这个收起。游客点了先到 /me/shelf，由用户中心带去登录。 -->
            <!-- 待确认条款与被封禁时用户中心的接口都拒绝，不给入口；省下的宽度也留给搜索框。 -->
            <IconButton
                v-if="ctx.sessionState.value !== 'consent_required' && ctx.sessionState.value !== 'banned'"
                icon-class="i-lucide-bookmark"
                class="novels-header__shelf"
                :title="t('header.shelf')"
                :aria-label="t('header.shelf')"
                data-novels-shelf
                @click="router.push('/me/shelf')"
            />
            <Button variant="subtle" icon-class="i-lucide-pen-line" class="novels-header__write" data-novels-write @click="router.push('/studio')">
                {{ t("brand.write") }}
            </Button>

            <UserMenu v-if="signedIn" />
            <template v-else>
                <!-- 没有账号菜单时，外观在顶栏上换。 -->
                <IconButton
                    :icon-class="appearanceIcon"
                    :title="`${t('brand.appearance')}：${appearanceLabel}`"
                    :aria-label="`${t('brand.appearance')}：${appearanceLabel}`"
                    data-novels-appearance
                    @click="ctx.theme.cycleAppearance()"
                />
                <template v-if="ctx.sessionState.value === 'consent_required'">
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" class="novels-header__consent" rel="noopener">
                        {{ t("session.consentAction") }}
                    </a>
                    <Button variant="ghost" data-novels-logout @click="logout">{{ t("brand.logout") }}</Button>
                </template>
                <Button v-else-if="ctx.sessionState.value === 'unavailable'" variant="subtle" @click="ctx.refreshSession()">
                    {{ t("common.retry") }}
                </Button>
                <span v-else-if="ctx.sessionState.value === 'loading'" class="novels-header__muted novels-header__wide">{{ t("common.loading") }}</span>
                <span v-else-if="ctx.sessionState.value === 'banned'" class="novels-header__muted novels-header__wide">{{ t("session.bannedTitle") }}</span>
                <Button v-else data-novels-login @click="goLogin">{{ t("brand.login") }}</Button>
            </template>
        </template>
    </SiteTopBar>
</template>

<style scoped>
.novels-header__brand {
    display: inline-flex;
    color: inherit;
    text-decoration: none;
}

.novels-header__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.novels-header__link:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.novels-header__link--active {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.novels-header__consent {
    color: var(--accent-text);
    font-size: var(--text-xs);
    text-decoration: none;
    white-space: nowrap;
}

.novels-header__consent:hover {
    text-decoration: underline;
}

.novels-header__muted {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

/* 条款链接很长，比手机宽早一档收起，免得把搜索框挤没；状态行里有同一个链接。 */
@media (max-width: 960px) {
    .novels-header__consent {
        display: none;
    }

    /* 书架图标在 721 到 960 像素之间也让位，免得宽版式的搜索框窄过可打字的下限；账号菜单里有“书架”。 */
    .novels-header__shelf {
        display: none;
    }
}

/* 手机宽只留品牌、搜索与账号：写作入口收进账号菜单的“创作中心”，条款与封禁的说明在状态行里。 */
@media (max-width: 720px) {
    .novels-header__write,
    .novels-header__shelf,
    .novels-header__wide {
        display: none;
    }
}

/* 昵称长时账号菜单会把搜索框挤窄：窄一档只留头像。 */
@media (max-width: 960px) {
    .novels-header :deep(.nb-site-avatar-menu__name),
    .novels-header :deep(.nb-site-avatar-menu__chevron) {
        display: none;
    }
}

/* 窄手机先收紧按钮间距；实在放不下时品牌才去掉“小说”后缀，免得品牌压住搜索图标。 */
@media (max-width: 380px) {
    .novels-header :deep(.nb-site-top-bar__actions) {
        gap: var(--space-1);
    }

    /* 待确认条款时右边多一个“退出”文字按钮，比别的状态早放不下。 */
    .novels-header--consent .novels-header__brand :deep(.nb-site-lockup__slash),
    .novels-header--consent .novels-header__brand :deep(.nb-site-lockup__suffix) {
        display: none;
    }
}

@media (max-width: 350px) {
    .novels-header__brand :deep(.nb-site-lockup__slash),
    .novels-header__brand :deep(.nb-site-lockup__suffix) {
        display: none;
    }
}
</style>
