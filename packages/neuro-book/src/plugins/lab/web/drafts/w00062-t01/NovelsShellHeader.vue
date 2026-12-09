<script setup lang="ts">
/**
 * 通用站点顶栏（零业务耦合，可由小说站与账号站共用）。
 * - 桌面宽：左侧品牌标识 + 主导航；中间常驻搜索框；右侧 actions 插槽 + user 插槽。
 * - 窄屏（<= 720px）：
 *   - `mobileNav="tabs"`：品牌标识 + 搜索图标 + user 插槽（底部标签栏由同级轨道承接）；
 *   - `mobileNav="drawer"`：菜单图标按钮 + 品牌标识 + 搜索图标，点菜单按钮打开 nb-ui `Drawer`。
 * - 窄屏搜索条原地覆盖在顶栏内部，淡入淡出不推动下方页面内容。
 * - 底部紧贴一条 2px 细进度条（复用 nb-ui `Progress`），加载结束平滑淡出。
 */
import {Button, Drawer, IconButton, Input, Progress, Separator} from "@notnotype/nb-ui/components";
import {nextTick, ref, useTemplateRef, watch} from "vue";

import type {ShellMobileNav, ShellNavItem} from "./samples";

const props = withDefaults(
    defineProps<{
        brandTitle: string;
        brandSub?: string;
        brandAriaLabel?: string;
        navItems: readonly ShellNavItem[];
        activeNavId?: string;
        searchable?: boolean;
        searchQuery?: string;
        searchPlaceholder?: string;
        mobileNav?: ShellMobileNav;
        drawerOpen?: boolean;
        drawerTitle?: string;
        loading?: boolean;
        progress?: number;
        scrolled?: boolean;
        maxWidth?: string;
        /** 窄屏（<= 720px）是否保留底部分隔线；账号站 header 模式传 false 以对齐 sidebar 外壳。 */
        showRuleOnMobile?: boolean;
    }>(),
    {
        brandSub: "",
        brandAriaLabel: "返回首页",
        activeNavId: "",
        searchable: true,
        searchQuery: "",
        searchPlaceholder: "搜索",
        mobileNav: "tabs",
        drawerOpen: false,
        drawerTitle: "导航菜单",
        loading: false,
        progress: 0,
        scrolled: false,
        maxWidth: "1160px",
        showRuleOnMobile: true,
    },
);

const emit = defineEmits<{
    (event: "brand-click"): void;
    (event: "navigate", id: string): void;
    (event: "update:searchQuery", value: string): void;
    (event: "search-submit", value: string): void;
    (event: "update:drawerOpen", value: boolean): void;
}>();

const mobileSearchOpen = ref(false);
const mobileSearchHost = useTemplateRef<HTMLElement>("mobileSearchHost");

function openMobileSearch(): void {
    mobileSearchOpen.value = true;
    void nextTick(() => {
        const el = mobileSearchHost.value?.querySelector<HTMLInputElement>("input");
        el?.focus();
    });
}

function closeMobileSearch(): void {
    mobileSearchOpen.value = false;
}

function submitSearch(): void {
    emit("search-submit", props.searchQuery);
    mobileSearchOpen.value = false;
}

function onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
        event.preventDefault();
        submitSearch();
    } else if (event.key === "Escape" && mobileSearchOpen.value) {
        event.preventDefault();
        closeMobileSearch();
    }
}

watch(
    () => props.drawerOpen,
    (open) => {
        if (open) mobileSearchOpen.value = false;
    },
);
</script>

<template>
    <header
        class="ns-header select-none"
        :class="{'ns-header--scrolled': props.scrolled, 'ns-header--drawer': props.mobileNav === 'drawer'}"
        data-shell-header
    >
        <div
            class="ns-header__inner"
            :class="{'ns-header__inner--no-search': !props.searchable}"
            :style="{maxWidth: props.maxWidth}"
        >
            <div class="ns-header__brand-col">
                <IconButton
                    v-if="props.mobileNav === 'drawer'"
                    class="ns-header__menu-btn"
                    icon-class="i-lucide-menu"
                    size="md"
                    aria-label="打开导航菜单"
                    data-shell-action="open-drawer"
                    @click="emit('update:drawerOpen', true)"
                />

                <Button
                    variant="ghost"
                    size="md"
                    class="ns-header__brand"
                    :aria-label="props.brandAriaLabel"
                    data-shell-action="brand-home"
                    @click="emit('brand-click')"
                >
                    <slot name="brand-mark" />
                    <span class="ns-header__wordmark">{{ props.brandTitle }}</span>
                    <span v-if="props.brandSub" class="ns-header__divider" aria-hidden="true">/</span>
                    <span v-if="props.brandSub" class="ns-header__sub">{{ props.brandSub }}</span>
                </Button>
            </div>

            <div class="ns-header__content-col">
                <nav v-if="props.navItems.length > 0" class="ns-header__nav" aria-label="主导航">
                    <Button
                        v-for="item in props.navItems"
                        :key="item.id"
                        :variant="item.id === props.activeNavId ? 'secondary' : 'ghost'"
                        size="md"
                        class="ns-header__nav-btn"
                        :aria-current="item.id === props.activeNavId ? 'page' : undefined"
                        :data-shell-nav="item.id"
                        @click="emit('navigate', item.id)"
                    >
                        {{ item.label }}
                    </Button>
                </nav>

                <form
                    v-if="props.searchable"
                    class="ns-header__search"
                    role="search"
                    @submit.prevent="submitSearch"
                >
                    <Input
                        :model-value="props.searchQuery"
                        type="search"
                        size="md"
                        icon-class="i-lucide-search"
                        clearable
                        :placeholder="props.searchPlaceholder"
                        aria-label="站内搜索"
                        data-shell-search-input
                        @update:model-value="emit('update:searchQuery', $event)"
                        @keydown="onSearchKeydown"
                    />
                </form>

                <div class="ns-header__right">
                    <div class="ns-header__desktop-actions">
                        <slot name="actions" />
                    </div>

                    <IconButton
                        v-if="props.searchable"
                        class="ns-header__mobile-search-btn"
                        icon-class="i-lucide-search"
                        size="md"
                        aria-label="搜索"
                        data-shell-action="open-mobile-search"
                        @click="openMobileSearch"
                    />

                    <div
                        class="ns-header__user"
                        :class="{'ns-header__user--desktop-only': props.mobileNav === 'drawer'}"
                    >
                        <slot name="user" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 窄屏原地覆盖搜索条，淡入淡出零位移 -->
        <Transition name="ns-search-bar">
            <div
                v-if="mobileSearchOpen"
                ref="mobileSearchHost"
                class="ns-header__search-overlay"
                data-shell-mobile-search
            >
                <form class="ns-header__search-overlay-form" role="search" @submit.prevent="submitSearch">
                    <div class="ns-header__search-overlay-input">
                        <Input
                            :model-value="props.searchQuery"
                            type="search"
                            size="md"
                            icon-class="i-lucide-search"
                            clearable
                            :placeholder="props.searchPlaceholder"
                            aria-label="站内搜索"
                            data-shell-mobile-search-input
                            @update:model-value="emit('update:searchQuery', $event)"
                            @keydown="onSearchKeydown"
                        />
                    </div>
                    <Button
                        variant="ghost"
                        size="md"
                        data-shell-action="close-mobile-search"
                        @click="closeMobileSearch"
                    >
                        取消
                    </Button>
                </form>
            </div>
        </Transition>

        <div class="ns-header__rule" :class="{'ns-header__rule--hide-mobile': !props.showRuleOnMobile}">
            <Separator />
        </div>

        <div
            class="ns-header__progress"
            :class="{'is-active': props.loading}"
            aria-hidden="true"
            data-shell-progress
        >
            <Progress :model-value="props.progress" size="sm" tone="accent" class="ns-header__progress-bar" />
        </div>

        <Drawer
            v-if="props.mobileNav === 'drawer'"
            :open="props.drawerOpen"
            direction="left"
            :title="$slots['drawer-header'] ? undefined : props.drawerTitle"
            content-class="ns-drawer-panel"
            @update:open="emit('update:drawerOpen', $event)"
        >
            <template v-if="$slots['drawer-header']" #header>
                <slot name="drawer-header" />
            </template>
            <slot name="drawer-body" />
            <template v-if="$slots['drawer-footer']" #footer>
                <slot name="drawer-footer" />
            </template>
        </Drawer>
    </header>
</template>

<style scoped>
.ns-header {
    position: sticky;
    top: 0;
    flex: none;
    z-index: 10;
    background-color: var(--bg-main);
    transition: background-color var(--motion-base) var(--ease-layout);
}

.ns-header--scrolled {
    background-color: var(--bg-sidebar);
}

/* 与用户中心共用 208px 左栏 + 48px 间距网格，使品牌与左导航同轴、主导航与内容列同轴、头像菜单右缘与内容列右缘对齐。 */
.ns-header__inner {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 208px minmax(0, 1fr);
    align-items: center;
    gap: 48px;
    width: 100%;
    height: 58px;
    margin-inline: auto;
    padding-inline: 24px;
}

.ns-header__inner--no-search .ns-header__content-col {
    justify-content: flex-end;
}

.ns-header__brand-col {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.ns-header__content-col {
    display: flex;
    align-items: center;
    gap: var(--space-6);
    min-width: 0;
}

.ns-header__menu-btn {
    display: none;
    flex: none;
}

.ns-header__brand {
    gap: 10px;
    margin-left: -9px;
    padding-inline: 8px;
    color: var(--text-main);
}

.ns-header__wordmark {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    letter-spacing: var(--tracking-ui);
    color: var(--text-main);
}

.ns-header__divider {
    color: var(--border-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
}

.ns-header__sub {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
}

.ns-header__nav {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    margin-left: -14px;
}

.ns-header__search {
    flex: 1 1 200px;
    max-width: 340px;
    min-width: 0;
    margin-inline: auto;
}

.ns-header__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    flex: none;
    margin-left: auto;
}

.ns-header__desktop-actions {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.ns-header__mobile-search-btn {
    display: none;
}

.ns-header__user {
    display: flex;
    align-items: center;
}

.ns-header__rule {
    opacity: 0.55;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.ns-header--scrolled .ns-header__rule {
    opacity: 1;
}

.ns-header__progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-header__progress.is-active {
    opacity: 1;
}

.ns-header__progress-bar {
    height: 2px;
}

.ns-header__search-overlay {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    padding-inline: var(--space-6);
    background-color: var(--toolbar-surface);
}

.ns-header__search-overlay-form {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
}

.ns-header__search-overlay-input {
    flex: 1 1 0;
    min-width: 0;
}

.ns-search-bar-enter-active,
.ns-search-bar-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.ns-search-bar-enter-from,
.ns-search-bar-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .ns-search-bar-enter-from,
    .ns-search-bar-leave-to {
        transform: none;
    }
}

@container ns-shell (max-width: 960px) {
    .ns-header__inner {
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--space-5);
        padding-inline: 20px;
    }

    .ns-header__nav {
        margin-left: 0;
    }
}

@container ns-shell (max-width: 720px) {
    .ns-header__inner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        height: 54px;
        padding-inline: 16px;
    }

    .ns-header__content-col {
        flex: none;
        gap: var(--space-2);
    }

    .ns-header__rule--hide-mobile {
        display: none;
    }

    .ns-header__menu-btn {
        display: inline-flex;
    }

    .ns-header__brand {
        gap: var(--space-3);
        margin-left: -4px;
        padding-inline: 4px;
    }
    .ns-header__nav,
    .ns-header__search,
    .ns-header__desktop-actions {
        display: none;
    }

    .ns-header__mobile-search-btn {
        display: inline-flex;
    }

    .ns-header__user--desktop-only {
        display: none;
    }

    .ns-header__right {
        gap: var(--space-2);
    }
}
</style>
