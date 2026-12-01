<script setup lang="ts">
/**
 * 登录后各页的外壳（w00037 t14 第 1 条：账号页与管理面板合成一套）：左栏是站名、导航与左下角的账号菜单，右边是这一页。
 * 由 `App.vue` 按路由的 `layout: "shell"` 套在页面外面（页面经插槽给进来），单独一个块；在账号的各节与管理面板的各页之间切换时它不重建。
 *
 * - 导航按身份分组：人人都有“我的账号”五项（`account/sections.ts`），管理员下面再多一组“管理”（`admin/AdminNav.vue`，带着管理面板的
 *   文字目录单独一个块）。普通用户只有一组，不写组名。
 * - 账号菜单只有外观与退出登录：去哪一页都在左栏里。
 * - 外壳占满窗口的高度，自己不滚：滚的是右边的内容区，所以内容区有确定的高度，管理面板的列表页让数据表格占满它
 *   （`.site-main__page` 是纵向的弹性盒，页面根元素设 `flex: 1`）。账号的各节内容列封顶 640 像素，管理面板的页面封顶 1280 像素，
 *   都在内容区里水平居中（开发者 2026-11-27 看管理面板演示后定的居中）。
 * - 手机宽（720 像素以下）：左栏变成钉在顶上的一条，站名与账号菜单一行，导航是下面一排横向滑动的标签；页面跟着窗口滚。
 *   管理面板只做桌面宽（t09 定），窄窗口里照样能点进去，页面自己负责不横向溢出。
 */

import {Button, DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import type {TextRef} from "@notnotype/nb-ui/text";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, defineAsyncComponent, onMounted, shallowRef, useTemplateRef, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";

import FormStatus from "../components/FormStatus.vue";
import {useSite} from "../context";
import {failureText} from "../http/failure-text";
import {signOut} from "../session/sign-out";
import {useSiteText} from "../text";
import {ACCOUNT_SECTIONS} from "./account/sections";
import type {AccountSectionId} from "./account/sections";
import {appearanceMenuItem, selectedAppearance} from "./appearance-menu";
import {loadAdminNav} from "./shell-chunks";

const AdminNav = defineAsyncComponent(loadAdminNav);

const t = useSiteText();
const port = useText();
const {account, identity, storage, theme} = useSite();
const route = useRoute();
const router = useRouter();

const me = computed(() => (account.state.value.kind === "signed-in" ? account.state.value.me : undefined));
const isAdmin = computed(() => me.value?.role === "admin");
const initial = computed(() => Array.from(me.value?.displayName ?? me.value?.username ?? "")[0] ?? "");
/** 内容区按哪一块封顶宽度。 */
const area = computed(() => (route.name === "account" ? "account" : "admin"));

function isCurrentSection(id: AccountSectionId): boolean {
    return route.name === "account" && route.params.section === id;
}

/** 资料一节在邮箱待补时，导航那一项行尾显出一个点（t09 第 11 条）。每一项都留着点的位置，显不显都不推动文字。 */
const emailPending = computed(() => me.value?.emailPending === true);

// ---- 手机宽时把当前的标签滚进那一排 ----

const links = useTemplateRef<HTMLElement>("links");

function prefersReducedMotion(): boolean {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 只动这一排的 `scrollLeft`：`scrollIntoView` 会连页面一起纵向滚。宽屏时这一排不横向溢出，什么都不做。打开时（直接进 `/account/apps`）
 * 与每次换页后各做一次。“管理”一组晚一拍才画出来，打开在管理面板的页时那次找不到当前项，不另补：管理面板只做桌面宽（t09 定）。
 */
function revealCurrent(behavior: ScrollBehavior): void {
    const row = links.value;
    if (row === null || row.scrollWidth <= row.clientWidth) return;
    const item = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (item === null) return;
    const padding = Number.parseFloat(getComputedStyle(row).paddingLeft) || 0;
    const rowBox = row.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    let delta = 0;
    if (itemBox.left < rowBox.left + padding) delta = itemBox.left - rowBox.left - padding;
    else if (itemBox.right > rowBox.right - padding) delta = itemBox.right - rowBox.right + padding;
    if (delta !== 0) row.scrollTo({left: row.scrollLeft + delta, behavior});
}

onMounted(() => revealCurrent("auto"));
watch(
    () => route.fullPath,
    () => revealCurrent(prefersReducedMotion() ? "auto" : "smooth"),
    {flush: "post"},
);

// ---- 换页时回到顶上 ----

const main = useTemplateRef<HTMLElement>("main");

/**
 * 外壳不重建，宽屏时滚的是内容区（`.site-main`），它的滚动位置会带到下一页：从往下翻过的看板点到资料，资料一节在视口外面。
 * 只在路径变了时回到顶上：管理面板的列表翻页、筛选只改查询参数，留在原处。手机宽时滚的是窗口，一起回去。
 */
watch(
    () => route.path,
    () => {
        if (main.value !== null) main.value.scrollTop = 0;
        window.scrollTo({top: 0});
    },
);

// ---- 账号菜单 ----

const menuItems = computed<DropdownMenuItemData[]>(() => [
    appearanceMenuItem(t, theme.appearance.value),
    {id: "separator", label: "", separator: true},
    {id: "sign-out", label: t("account.signOut")},
]);

/**
 * 菜单与触发按钮同宽、左右边缘对齐（开发者 2026-11-27）：宽度取 reka 写在菜单浮层上的触发器宽度。手机宽时触发按钮只有头像与名字，
 * 菜单不比它窄就行，所以写的是最小宽度（nb-ui 缺省最小 160 像素，左栏里的按钮比它宽，两者就相等）；级联的“外观”子菜单是另一块面板，照 nb-ui 的缺省宽度。
 */
const MENU_STYLE = {minWidth: "var(--reka-dropdown-menu-trigger-width)"};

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
    <div class="site-shell" data-site-shell>
        <nav class="site-nav" :aria-label="t('shell.nav')">
            <div class="site-brand">{{ t("paper.title") }}</div>
            <div ref="links" class="site-nav__links">
                <div class="site-nav-group" role="group" :aria-label="t('account.group')" data-site-nav-group="account">
                    <div v-if="isAdmin" class="site-nav-group__title" aria-hidden="true">{{ t("account.group") }}</div>
                    <RouterLink
                        v-for="section in ACCOUNT_SECTIONS"
                        :key="section.id"
                        :to="{name: 'account', params: {section: section.id}}"
                        class="site-nav-item nb-ui-focus-ring-inset"
                        :data-site-account-nav="section.id"
                        :aria-current="isCurrentSection(section.id) ? 'page' : undefined"
                    >
                        <span :class="[section.icon, 'site-nav-item__icon']" aria-hidden="true" />
                        <span class="site-nav-item__label">{{ t(section.title) }}</span>
                        <span
                            class="site-nav-item__dot"
                            :class="{'is-on': section.id === 'profile' && emailPending}"
                            :role="section.id === 'profile' && emailPending ? 'img' : undefined"
                            :aria-label="section.id === 'profile' && emailPending ? t('account.pending') : undefined"
                            :data-site-account-nav-dot="section.id === 'profile' && emailPending ? 'on' : 'off'"
                        />
                    </RouterLink>
                </div>
                <AdminNav v-if="isAdmin" />
            </div>
            <div class="site-nav__foot">
                <FormStatus :text="signOutStatus === undefined ? '' : port.t(signOutStatus.text)" :reason="signOutStatus?.reason" />
                <DropdownMenu v-if="me !== undefined" :items="menuItems" side="top" align="start" :popover-style="MENU_STYLE" @select="onMenu">
                    <Button variant="ghost" class="site-me" :aria-label="t('account.menu', {username: me.username})" :loading="signingOut" data-site-shell-menu>
                        <span class="site-avatar" aria-hidden="true">{{ initial }}</span>
                        <span class="site-me__name">{{ me.username }}</span>
                        <span class="i-lucide-chevron-up site-me__more" aria-hidden="true" />
                    </Button>
                </DropdownMenu>
            </div>
        </nav>

        <main ref="main" class="site-main">
            <div class="site-main__page" :data-site-shell-area="area">
                <slot />
            </div>
        </main>
    </div>
</template>

<!-- 不加 scoped：导航项的样子同时给“管理”一组（`admin/AdminNav.vue`）用。类名都以 `site-` 开头，不与页面的类撞。 -->
<style>
.site-shell {
    display: grid;
    grid-template-columns: 216px minmax(0, 1fr);
    height: 100svh;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.site-nav {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    min-height: 0;
    padding: 16px 10px 12px;
}

.site-brand {
    padding: 4px 10px 14px;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
}

.site-nav__links {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    overflow-y: auto;
}

.site-nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.site-nav-group__title {
    padding: 0 10px 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.site-nav-item {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: var(--control-h-md);
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.site-nav-item__label {
    overflow: hidden;
    text-overflow: ellipsis;
}

.site-nav-item:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.site-nav-item[aria-current="page"] {
    background: var(--overlay-item-active);
    color: var(--text-main);
    font-weight: 600;
}

/* 当前项加粗：字宽变了也不推动点，点靠右（宽屏）或紧跟文字但每项都留着位置（窄屏）。 */
.site-nav-item__dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-left: auto;
    border-radius: 50%;
    background: var(--status-warning);
    visibility: hidden;
}

.site-nav-item__dot.is-on {
    visibility: visible;
}

.site-nav__foot {
    display: grid;
    gap: 4px;
    padding-top: 8px;
}

.site-me {
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    padding: 0 10px;
    color: var(--text-secondary);
}

.site-me__name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.site-me__more {
    color: var(--text-muted);
}

.site-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: 600;
}

.site-main {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
}

.site-main__page {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-height: 100%;
    max-width: 1280px;
    margin-inline: auto;
    padding: 14px 20px 20px 6px;
}

.site-main__page[data-site-shell-area="account"] {
    max-width: 680px;
    padding: 20px 20px 48px;
}

@media (max-width: 720px) {
    /* 顶上钉着站名与一排标签：页面滚动、焦点移进输入框时（标红后聚焦）留出它们的高度，不让输入框落在它们后面。 */
    html:has(.site-shell) {
        scroll-padding-top: 96px;
    }

    .site-shell {
        display: block;
        height: auto;
        min-height: 100svh;
        overflow: visible;
    }

    .site-nav {
        position: sticky;
        top: 0;
        z-index: 1;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        align-items: center;
        padding: 6px 12px 0;
        background: var(--bg-main);
    }

    .site-brand {
        padding: 0 4px;
    }

    /* 状态行（退出登录没成）排在按钮左边，不在按钮上面另占一行：那样按钮比站名低半行。 */
    .site-nav__foot {
        grid-column: 2;
        grid-row: 1;
        display: flex;
        flex-direction: row-reverse;
        align-items: center;
        gap: 8px;
        padding-top: 0;
    }

    .site-me__name {
        flex: none;
        max-width: 8em;
    }

    .site-me__more {
        rotate: 180deg;
    }

    /* 两组排成一排横向滑动的标签；组名不写，组与组之间隔一道竖线。 */
    .site-nav__links {
        grid-column: 1 / -1;
        flex-direction: row;
        gap: 2px;
        margin: 0 -12px;
        padding: 6px 12px 8px;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
    }

    .site-nav-group {
        flex-direction: row;
    }

    .site-nav-group + .site-nav-group {
        margin-left: 6px;
        padding-left: 8px;
        border-left: var(--border-w) solid var(--border-color);
    }

    .site-nav-group__title {
        display: none;
    }

    .site-nav-item {
        gap: 6px;
    }

    .site-nav-item__icon {
        display: none;
    }

    .site-nav-item .site-nav-item__dot {
        margin-left: 0;
    }

    .site-main {
        overflow: visible;
    }

    .site-main__page,
    .site-main__page[data-site-shell-area="account"] {
        padding: 8px 12px 32px;
    }
}
</style>
