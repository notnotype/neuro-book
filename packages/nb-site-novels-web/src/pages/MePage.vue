<script setup lang="ts">
/**
 * 用户中心 `/me/<节>`（t01 定稿，版式照账号站）：左边是分节导航，右边只画当前这一节。五节是同一条路由，换节时本组件不重建，
 * 左栏与进页时取到的计数留着；节与节之间的过渡在这里做（`SiteLayout` 按路由名换页，看不到换节），旧的一节离开后才放行
 * 路由要等的回到顶部（`router.ts` 的 `scrollBehavior`）。每一节自己取数、自己画加载骨架与失败重试。
 *
 * 要登录：会话确认是匿名后整页跳登录（带回当前地址）；会话还在确认、条款待确认、封禁、服务不可达时不画任何一节，
 * 前三种的说明已经在页面顶上的会话状态行里。
 *
 * `SectionLayout`（`@notnotype/nb-site-shell`）是账号站的全高侧栏版式，放不进带顶栏与页脚的小说站；这里照它的网格与手机形态
 * 用共用的导航件、页标题与卡片自己排一个站点容器态，缺口记在 t04 前端片 A 的交回说明里。
 */
import {SectionNavGroup, SectionNavLink} from "@notnotype/nb-site-shell/shell";
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {Button, EmptyState} from "@notnotype/nb-ui/components";
import {computed, inject, watch} from "vue";
import {useRoute} from "vue-router";

import {useAppContext} from "../app-context";
import {PAGE_SWAP} from "../page-swap";
import {useNovelsText} from "../text";
import MeComments from "./me/MeComments.vue";
import MeHistory from "./me/MeHistory.vue";
import {createMeSummary, provideMeSummary} from "./me/me-summary";
import MeProfile from "./me/MeProfile.vue";
import MeSettings from "./me/MeSettings.vue";
import MeShelf from "./me/MeShelf.vue";
import {ME_SECTIONS, meSectionOf, type MeSectionId} from "./me/sections";
import {useMeHead} from "./me/use-me-head";

const SECTION_COMPONENT = {
    profile: MeProfile,
    shelf: MeShelf,
    history: MeHistory,
    comments: MeComments,
    settings: MeSettings,
} as const satisfies Record<MeSectionId, unknown>;

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const pageSwap = inject(PAGE_SWAP, null);

/** 路由表的参数正则只放五节进来，取不到时按资料画。 */
const section = computed<MeSectionId>(() => meSectionOf(route.params.section) ?? "profile");
const current = computed(() => ME_SECTIONS.find((item) => item.id === section.value)!);
const signedIn = computed(() => ctx.sessionState.value === "authenticated");

const summary = createMeSummary(ctx.api);
provideMeSummary(summary);

useMeHead(computed(() => t("me.documentTitle", {section: t(current.value.title)})));

watch(
    () => ctx.sessionState.value,
    (state) => {
        if (state === "anonymous") ctx.navigateExternal(ctx.loginUrl(route.fullPath));
        // 计数在确认登录后取一次；已登录的会话再被刷新（`refreshSession`）不重取。
        else if (state === "authenticated" && summary.state.value.kind === "loading") void summary.reload();
    },
    {immediate: true},
);
</script>

<template>
    <div class="me-page" :class="{'me-page--bare': !signedIn}" data-me-page :data-me-current="section">
        <nav v-if="signedIn" class="me-page__rail" :aria-label="t('me.nav.label')" data-me-rail>
            <SectionNavGroup :label="t('me.title')">
                <SectionNavLink
                    v-for="item in ME_SECTIONS"
                    :key="item.id"
                    :to="{name: 'me', params: {section: item.id}}"
                    :icon="item.icon"
                    :label="t(item.title)"
                    :current="section === item.id"
                    :data-me-nav="item.id"
                />
            </SectionNavGroup>
        </nav>

        <div class="me-page__main">
            <h1 v-if="!signedIn" class="sr-only">{{ t("me.title") }}</h1>
            <PageTransition fill @after-leave="pageSwap?.left()">
                <div v-if="signedIn" :key="section" class="me-page__section">
                    <component :is="SECTION_COMPONENT[section]" />
                </div>
                <div v-else-if="ctx.sessionState.value === 'anonymous'" key="login" class="me-page__section me-page__section--gate" data-me-login-required>
                    <EmptyState icon-class="i-lucide-lock" :title="t('session.loginRequired')">
                        <template #action>
                            <Button variant="primary" @click="ctx.navigateExternal(ctx.loginUrl(route.fullPath))">{{ t("brand.login") }}</Button>
                        </template>
                    </EmptyState>
                </div>
                <div v-else key="wait" class="me-page__section me-page__section--gate" aria-busy="true" data-me-waiting />
            </PageTransition>
        </div>
    </div>
</template>

<style scoped>
/* 与顶栏、页脚共用版心宽度与边距（`layouts/SiteLayout.vue`）：左栏 208 加 48 的间距，内容列紧邻左栏。 */
.me-page {
    display: grid;
    flex: 1 0 auto;
    grid-template-columns: 208px minmax(0, 1fr);
    align-items: start;
    column-gap: 48px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--novels-shell-width);
    margin-inline: auto;
    padding-inline: var(--novels-shell-gutter);
}

.me-page--bare {
    grid-template-columns: minmax(0, 1fr);
}

/* 左栏跟着页面滚动停在顶栏下面；内容列顶边（32 像素）与左栏第一项齐平。 */
.me-page__rail {
    position: sticky;
    top: 58px;
    padding: 32px 0 24px;
}

.me-page__main {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    min-width: 0;
}

.me-page__section {
    display: flex;
    flex: 1;
    flex-direction: column;
    padding: 32px 0 56px;
}

.me-page__section--gate {
    justify-content: center;
    min-height: 40vh;
}

@media (max-width: 960px) {
    .me-page {
        grid-template-columns: 184px minmax(0, 1fr);
        column-gap: 28px;
    }
}

/* 手机宽：左栏变成顶栏下面一条横向滑动的标签，内容列占满。 */
@media (max-width: 720px) {
    .me-page {
        display: flex;
        flex-direction: column;
        align-items: stretch;
    }

    .me-page__rail {
        top: 54px;
        z-index: 5;
        margin-inline: calc(var(--novels-shell-gutter) * -1);
        padding: 6px var(--novels-shell-gutter) 8px;
        overflow-x: auto;
        border-bottom: var(--border-w) solid var(--divider);
        background-color: var(--bg-main);
        scrollbar-width: none;
    }

    .me-page__rail::-webkit-scrollbar {
        display: none;
    }

    .me-page__section {
        padding: 20px 0 40px;
    }
}
</style>
