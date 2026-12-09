<script setup lang="ts">
/**
 * 登录后各页的外壳（w00037 t14 第 1 条：账号页与管理面板合成一套）：左栏是品牌、导航与左下角的账号菜单，右边是这一页。
 * 由 `App.vue` 按路由的 `layout: "shell"` 套在页面外面（页面经插槽给进来），单独一个块；在账号的各节与管理面板的各页之间切换时它不重建。
 * 版式、手机宽的形态与导航零件在两站共用的外壳包里（`@notnotype/nb-site-shell`）。
 *
 * - 导航按身份分组：人人都有“我的账号”五项（`account/sections.ts`），管理员下面再多一组“管理”（`admin/AdminNav.vue`，带着管理面板的
 *   文字目录单独一个块）。普通用户只有一组，不写组名。
 * - 账号菜单只有外观与退出登录：去哪一页都在左栏里。
 * - 切页的过渡分两层。这里按路由名换页：账号的五节是同一条路由，页面实例与进页时取到的列表要留着，节与节之间的过渡在
 *   账号页里做。
 * - 宽屏时滚的是右边的内容区，它有确定的高度，管理面板的列表页让数据表格占满它：从内容列到页面根元素一路是纵向的弹性盒。
 */

import {AvatarMenu, SectionLayout, SectionNavGroup, SectionNavLink} from "@notnotype/nb-site-shell/shell";
import {appearanceMenuItem, selectedAppearance} from "@notnotype/nb-site-shell/appearance";
import {BrandLockup} from "@notnotype/nb-site-shell/brand";
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import type {TextRef} from "@notnotype/nb-ui/text";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, defineAsyncComponent, provide, shallowRef, useTemplateRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import FormStatus from "../components/FormStatus.vue";
import {useSite} from "../context";
import {failureText} from "../http/failure-text";
import {signOut} from "../session/sign-out";
import {useSiteText} from "../text";
import {ACCOUNT_SECTIONS} from "./account/sections";
import type {AccountSectionId} from "./account/sections";
import {SECTION_GONE} from "./section-gone";
import {loadAdminNav} from "./shell-chunks";

const AdminNav = defineAsyncComponent(loadAdminNav);

const t = useSiteText();
const port = useText();
const {account, identity, storage, theme} = useSite();
const route = useRoute();
const router = useRouter();

const me = computed(() => (account.state.value.kind === "signed-in" ? account.state.value.me : undefined));
const isAdmin = computed(() => me.value?.role === "admin");
/** 当前页属于账号还是管理面板。 */
const area = computed(() => (route.name === "account" ? "account" : "admin"));

function isCurrentSection(id: AccountSectionId): boolean {
    return route.name === "account" && route.params.section === id;
}

/** 资料一节在邮箱待补时，导航那一项行尾显出一个点（t09 第 11 条）。每一项都留着点的位置，显不显都不推动文字。 */
const emailPending = computed(() => me.value?.emailPending === true);

// ---- 内容列的宽度与回到顶上 ----

const layout = useTemplateRef<InstanceType<typeof SectionLayout>>("layout");

/**
 * 管理面板的内容列比账号的宽。跟着旧页离开才换：路由一变就换的话，还看得见的旧页会跟着改宽、左右跳一下。
 */
const wide = shallowRef(area.value === "admin");

/**
 * 外壳不重建，滚动位置会带到下一页：从往下翻过的看板点到资料，资料一节在视口外面。只在路径变了时回到顶上：管理面板的列表翻页、
 * 筛选只改查询参数，留在原处。
 *
 * 要过渡时等旧页离开再回去，免得还看得见的旧页跳一下。这里记着等哪一层：换了路由名等本组件的过渡；账号里换节等账号页的。
 * 同一条路由换参数（一份问卷换到另一份）不过渡，当场回去。
 */
let topAfter: "page" | "section" | undefined;

watch(
    () => [route.name, route.path] as const,
    ([name, path], [oldName, oldPath]) => {
        if (path === oldPath) return;
        if (name !== oldName) topAfter = "page";
        else if (name === "account") topAfter = "section";
        else layout.value?.scrollToTop();
    },
);

function scrollAfter(layer: "page" | "section"): void {
    if (topAfter !== layer) return;
    topAfter = undefined;
    layout.value?.scrollToTop();
}

function onPageGone(): void {
    wide.value = area.value === "admin";
    scrollAfter("page");
}

provide(SECTION_GONE, () => scrollAfter("section"));

// ---- 账号菜单 ----

const menuItems = computed<DropdownMenuItemData[]>(() => [
    appearanceMenuItem(
        {title: t("account.appearance.title"), system: t("account.appearance.system"), light: t("account.appearance.light"), dark: t("account.appearance.dark")},
        theme.appearance.value,
    ),
    {id: "separator", label: "", separator: true},
    {id: "sign-out", label: t("account.signOut")},
]);

const signingOut = shallowRef(false);
const signOutStatus = shallowRef<{readonly reason: string; readonly text: TextRef}>();

async function onMenu(id: string): Promise<void> {
    const appearance = selectedAppearance(id);
    if (appearance !== undefined) {
        theme.setAppearance(appearance);
        return;
    }
    if (id !== "sign-out" || signingOut.value) return;
    signingOut.value = true;
    signOutStatus.value = undefined;
    try {
        const result = await signOut(identity, account, storage);
        if (!result.ok) {
            const failure = result.failure;
            if (failure.kind !== "code" || failure.handled !== true) {
                signOutStatus.value = {reason: failure.kind === "code" ? failure.code : failure.kind, text: failureText("identity", failure)};
            }
            return;
        }
        await router.replace("/");
    } catch (error) {
        // 已经登出、当前账号已清空，只是去首页的跳转没成：守卫在下一次导航时照样把他当访客。
        console.warn("登出之后没能回到首页", error);
    } finally {
        signingOut.value = false;
    }
}
</script>

<template>
    <SectionLayout ref="layout" :nav-label="t('shell.nav')" :wide="wide" data-site-shell>
        <template #brand>
            <BrandLockup />
        </template>
        <template #nav>
            <SectionNavGroup :label="t('account.group')" :show-title="isAdmin" data-site-nav-group="account">
                <SectionNavLink
                    v-for="section in ACCOUNT_SECTIONS"
                    :key="section.id"
                    :to="{name: 'account', params: {section: section.id}}"
                    :icon="section.icon"
                    :label="t(section.title)"
                    :current="isCurrentSection(section.id)"
                    :dot="section.id === 'profile' && emailPending"
                    :dot-label="t('account.pending')"
                    :dot-attrs="{'data-site-account-nav-dot': section.id === 'profile' && emailPending ? 'on' : 'off'}"
                    :data-site-account-nav="section.id"
                />
            </SectionNavGroup>
            <AdminNav v-if="isAdmin" />
        </template>
        <template #foot>
            <FormStatus class="site-shell__sign-out" :class="{'site-shell__sign-out--failed': signOutStatus !== undefined}" :text="signOutStatus === undefined ? '' : port.t(signOutStatus.text)" :reason="signOutStatus?.reason" />
            <AvatarMenu
                v-if="me !== undefined"
                :name="me.username"
                :avatar-name="me.displayName"
                :avatar-url="me.avatarUrl"
                :label="t('account.menu', {username: me.username})"
                :items="menuItems"
                placement="sidebar"
                :loading="signingOut"
                data-site-shell-menu
                @select="onMenu"
            />
        </template>
        <PageTransition fill @after-leave="onPageGone">
            <div :key="String(route.name)" class="site-shell__page" :data-site-shell-area="area">
                <slot />
            </div>
        </PageTransition>
    </SectionLayout>
</template>

<style scoped>
/* 页面根元素按这一层排：列表页的根按 0 起算再长满，长页面照内容撑高。 */
.site-shell__page {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

/* 手机宽时账号区是横排，退出没成的那一句排在按钮左边。状态行里的字是绝对定位的，没有自己的宽度，要在这里给。 */
@media (max-width: 720px) {
    .site-shell__sign-out {
        flex: 1 1 0;
        min-width: 0;
    }

    /* 有这一句时给它留出两行放得下的宽度，让长用户名先省略：否则账号按钮占满整格，这一句一个字都看不见。 */
    .site-shell__sign-out--failed {
        min-width: 9em;
    }
}
</style>
