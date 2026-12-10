<script setup lang="ts">
/**
 * 手机宽的底部标签栏：首页、书架、我的（分类入口 t03 决定暂不做）。只在套站点版式的页面里出现，沉浸页（阅读器、写作工作台）
 * 不挂 `SiteLayout`，也就没有它。
 *
 * 栏在版式末尾、页脚之后用 `position: sticky` 贴着视口底边：它占着文档流里的位置，页面内容不会被盖住，也不用给页面加底部留白。
 * 游客点书架与我的直接去登录（带回目标页），不先进一个马上弹走的 `/me`。
 */
import {Button, Separator} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

type TabId = "home" | "shelf" | "me";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const TABS: readonly {readonly id: TabId; readonly icon: string; readonly path: string}[] = [
    {id: "home", icon: "i-lucide-house", path: "/"},
    {id: "shelf", icon: "i-lucide-bookmark", path: "/me/shelf"},
    {id: "me", icon: "i-lucide-user-round", path: "/me/profile"},
];

/** 当前页对应哪一格；创作中心、管理页等不属于三格任何一个时都不亮。 */
const active = computed<TabId | null>(() => {
    if (route.name === "me") return route.params.section === "shelf" ? "shelf" : "me";
    if (route.name === "library" || route.name === "search" || route.name === "work") return "home";
    return null;
});

function open(tab: (typeof TABS)[number]): void {
    if (tab.id !== "home" && ctx.sessionState.value === "anonymous") {
        ctx.navigateExternal(ctx.loginUrl(tab.path));
        return;
    }
    void router.push(tab.path);
}
</script>

<template>
    <nav class="novels-tabs select-none" :aria-label="t('tabs.label')" data-novels-tabs>
        <Separator />
        <div class="novels-tabs__grid">
            <div v-for="tab in TABS" :key="tab.id" class="novels-tabs__cell" :class="{'is-active': tab.id === active}">
                <span class="novels-tabs__indicator" aria-hidden="true" />
                <Button
                    :variant="tab.id === active ? 'subtle' : 'ghost'"
                    size="sm"
                    block
                    focus-ring="inset"
                    class="novels-tabs__btn"
                    :aria-current="tab.id === active ? 'page' : undefined"
                    :data-novels-tab="tab.id"
                    @click="open(tab)"
                >
                    <span :class="tab.icon" class="novels-tabs__icon" aria-hidden="true" />
                    <span class="novels-tabs__label">{{ t(`tabs.${tab.id}` as const) }}</span>
                </Button>
            </div>
        </div>
    </nav>
</template>

<style scoped>
.novels-tabs {
    display: none;
    position: sticky;
    bottom: 0;
    z-index: 10;
    flex: none;
    background-color: var(--toolbar-surface);
    padding-bottom: env(safe-area-inset-bottom);
}

.novels-tabs__grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
}

.novels-tabs__cell {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.novels-tabs__indicator {
    position: absolute;
    top: calc(var(--space-2) * -1);
    right: 22%;
    left: 22%;
    height: 2px;
    border-radius: 0 0 var(--radius-pill) var(--radius-pill);
    background-color: var(--accent-main);
    opacity: 0;
    transform: scaleX(0.4);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.novels-tabs__cell.is-active .novels-tabs__indicator {
    opacity: 1;
    transform: scaleX(1);
}

.novels-tabs__btn {
    flex-direction: column;
    height: 46px;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
}

.novels-tabs__cell.is-active .novels-tabs__icon,
.novels-tabs__cell.is-active .novels-tabs__label {
    color: var(--accent-text);
}

.novels-tabs__icon {
    flex: none;
    width: 18px;
    height: 18px;
}

.novels-tabs__label {
    line-height: 1.2;
    white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
    .novels-tabs__indicator {
        transform: none;
    }
}

@media (max-width: 720px) {
    .novels-tabs {
        display: block;
    }
}
</style>
