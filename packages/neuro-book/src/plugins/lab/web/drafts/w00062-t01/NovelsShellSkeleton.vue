<script setup lang="ts">
/**
 * 慢网加载时的同版式骨架占位（全部复用 nb-ui `Skeleton`）。
 * 按目标路由精确匹配真实页面的列数、卡片间距、护封比例与行高，加载完成切换时不产生内容跳动。
 */
import {Skeleton} from "@notnotype/nb-ui/components";

import type {ShellRouteKind} from "./samples";

const props = withDefaults(
    defineProps<{
        route: ShellRouteKind;
        /** true 时仅渲染单张分节卡片骨架（用于 /me、/admin 与账号站内部切分节，左导航保持不动）。 */
        sectionOnly?: boolean;
    }>(),
    {
        sectionOnly: false,
    },
);
</script>

<template>
    <div class="ns-skeleton-root" role="status" aria-busy="true" aria-live="polite" data-shell-skeleton :data-shell-skeleton-route="props.route">
        <span class="sr-only">正在加载页面</span>

        <!-- 单张分节卡片骨架（用户中心 / 管理页 / 账号站内部切分节，含卡外页标题占位） -->
        <div v-if="props.sectionOnly" class="ns-skel-section-wrap">
            <div class="ns-skel-head">
                <Skeleton shape="text" width="112px" height="28px" />
                <Skeleton shape="text" width="44px" height="16px" />
            </div>
            <div class="ns-skel-panel">
                <div class="ns-skel-rows">
                    <div v-for="i in 4" :key="i" class="ns-skel-row">
                        <Skeleton shape="text" width="38%" height="18px" />
                        <Skeleton shape="text" width="20%" height="14px" />
                        <Skeleton shape="block" width="60px" height="28px" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 用户中心 / 管理页：1160px 容器内 208px 左导航 + 48px 间距 + 紧邻内容列骨架 -->
        <div
            v-else-if="props.route === 'me' || props.route === 'admin'"
            class="ns-skel-account"
        >
            <div class="ns-skel-account__mobile-tabs">
                <Skeleton v-for="i in 4" :key="i" shape="block" width="68px" height="34px" />
            </div>
            <div class="ns-skel-account__rail">
                <Skeleton v-for="i in (props.route === 'me' ? 5 : 4)" :key="i" shape="block" width="100%" height="34px" />
            </div>
            <div class="ns-skel-account__main">
                <div class="ns-skel-account__page">
                    <div class="ns-skel-head">
                        <Skeleton shape="text" width="112px" height="28px" />
                        <Skeleton shape="text" width="44px" height="16px" />
                    </div>
                    <div class="ns-skel-panel">
                        <div class="ns-skel-rows">
                            <div v-for="i in 4" :key="i" class="ns-skel-row">
                                <Skeleton shape="text" width="38%" height="18px" />
                                <Skeleton shape="text" width="20%" height="14px" />
                                <Skeleton shape="block" width="60px" height="28px" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <!-- 作品详情骨架 -->
        <div v-else-if="props.route === 'work-detail'" class="ns-skel-page">
            <Skeleton shape="text" width="210px" height="16px" />
            <div class="ns-skel-panel ns-skel-detail-hero">
                <Skeleton shape="block" width="128px" height="192px" class="ns-skel-cover-lg" />
                <div class="ns-skel-detail-meta">
                    <Skeleton shape="text" width="220px" height="28px" />
                    <Skeleton shape="text" width="180px" height="16px" />
                    <Skeleton shape="text" width="92%" height="16px" />
                    <Skeleton shape="text" width="76%" height="16px" />
                    <div class="ns-skel-btn-row">
                        <Skeleton shape="block" width="108px" height="34px" />
                        <Skeleton shape="block" width="108px" height="34px" />
                    </div>
                </div>
            </div>
            <div class="ns-skel-panel">
                <Skeleton shape="text" width="84px" height="22px" />
                <div class="ns-skel-rows">
                    <div v-for="i in 5" :key="i" class="ns-skel-row">
                        <Skeleton shape="text" width="46%" height="16px" />
                        <Skeleton shape="text" width="16%" height="14px" />
                        <Skeleton shape="text" width="84px" height="14px" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 创作中心作品列表骨架 -->
        <div v-else-if="props.route === 'studio'" class="ns-skel-page">
            <div class="ns-skel-head">
                <Skeleton shape="text" width="120px" height="26px" />
                <Skeleton shape="block" width="104px" height="34px" />
            </div>
            <div class="ns-skel-panel">
                <div class="ns-skel-rows">
                    <div v-for="i in 4" :key="i" class="ns-skel-row">
                        <Skeleton shape="text" width="36%" height="18px" />
                        <Skeleton shape="block" width="60px" height="22px" />
                        <Skeleton shape="text" width="76px" height="14px" />
                        <Skeleton shape="block" width="88px" height="28px" />
                    </div>
                </div>
            </div>
        </div>

        <!-- 沉浸阅读器稿纸骨架 -->
        <div v-else-if="props.route === 'reader'" class="ns-skel-reader">
            <div class="ns-skel-reader__sheet">
                <div class="ns-skel-reader__measure">
                    <Skeleton shape="text" width="240px" height="28px" />
                    <Skeleton shape="text" width="160px" height="14px" />
                    <div class="ns-skel-reader__paras">
                        <div v-for="p in 4" :key="p" class="ns-skel-reader__para">
                            <Skeleton shape="text" width="96%" height="16px" />
                            <Skeleton shape="text" width="100%" height="16px" />
                            <Skeleton shape="text" width="94%" height="16px" />
                            <Skeleton shape="text" width="72%" height="16px" />
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- 创作工作台骨架 -->
        <div v-else-if="props.route === 'workbench'" class="ns-skel-workbench">
            <div class="ns-skel-workbench__rail">
                <Skeleton v-for="i in 6" :key="i" shape="text" :width="i === 1 || i === 4 ? '68%' : '88%'" height="20px" />
            </div>
            <div class="ns-skel-workbench__paper">
                <Skeleton shape="text" width="220px" height="26px" />
                <Skeleton shape="text" width="100%" height="16px" />
                <Skeleton shape="text" width="95%" height="16px" />
                <Skeleton shape="text" width="98%" height="16px" />
                <Skeleton shape="text" width="68%" height="16px" />
            </div>
        </div>

        <!-- 首页 / 分类 / 搜索 / 作者主页：标准宽页 + 双列等高书目卡骨架 -->
        <div v-else class="ns-skel-page">
            <div class="ns-skel-head">
                <Skeleton shape="text" width="112px" height="26px" />
                <Skeleton shape="text" width="88px" height="16px" />
            </div>
            <div v-if="props.route === 'categories'" class="ns-skel-chips">
                <Skeleton v-for="i in 5" :key="i" shape="block" width="72px" height="32px" />
            </div>
            <div class="ns-skel-cards">
                <div v-for="i in 4" :key="i" class="ns-skel-card">
                    <Skeleton shape="block" width="84px" height="126px" class="ns-skel-card__cover" />
                    <div class="ns-skel-card__body">
                        <div class="ns-skel-card__top">
                            <Skeleton shape="text" width="52%" height="20px" />
                            <Skeleton shape="block" width="56px" height="22px" />
                        </div>
                        <Skeleton shape="text" width="38%" height="14px" />
                        <Skeleton shape="text" width="96%" height="14px" />
                        <Skeleton shape="text" width="80%" height="14px" />
                        <div class="ns-skel-card__foot">
                            <Skeleton shape="text" width="120px" height="14px" />
                            <Skeleton shape="text" width="72px" height="14px" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.ns-skeleton-root {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
    width: 100%;
}

.ns-skeleton-root[data-shell-skeleton-route="workbench"] {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
}

.ns-skel-page {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    max-width: 1160px;
    margin-inline: auto;
    padding: 32px 24px 56px;
}

.ns-skel-section-wrap {
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
}

.ns-skel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-height: var(--control-h-md);
}

.ns-skel-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
}

.ns-skel-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-6);
}

.ns-skel-card {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
    gap: var(--space-6);
    min-height: 162px;
    padding: var(--space-6);
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-skel-card__cover {
    border-radius: var(--radius-control);
}

.ns-skel-card__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
}

.ns-skel-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.ns-skel-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: auto;
}

.ns-skel-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: 28px 32px;
    border-radius: var(--radius-panel);
    background-color: var(--panel-surface);
}

.ns-skel-account {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 208px minmax(0, 1fr);
    gap: 48px;
    align-items: start;
    width: 100%;
    max-width: 1160px;
    margin-inline: auto;
    padding-inline: 24px;
}

.ns-skel-account__mobile-tabs {
    display: none;
}

.ns-skel-account__rail {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 32px 0 24px;
}

.ns-skel-account__main {
    min-width: 0;
}

.ns-skel-account__page {
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    padding: 32px 0 56px;
}
.ns-skel-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-5) var(--space-6);
}

.ns-skel-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.ns-skel-rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.ns-skel-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-height: 44px;
}

.ns-skel-detail-hero {
    display: grid;
    grid-template-columns: 128px minmax(0, 1fr);
    gap: var(--space-7);
}

.ns-skel-cover-lg {
    border-radius: var(--radius-control);
}

.ns-skel-detail-meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.ns-skel-btn-row {
    display: flex;
    gap: var(--space-4);
    margin-top: auto;
}

.ns-skel-reader {
    width: 100%;
    max-width: 840px;
    margin-inline: auto;
    padding: var(--space-7) var(--space-6) 56px;
}

.ns-skel-reader__sheet {
    padding: 40px 60px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-skel-reader__measure {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 720px;
    margin-inline: auto;
}

.ns-skel-reader__paras {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
    margin-top: var(--space-5);
}

.ns-skel-reader__para {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.ns-skel-workbench {
    display: grid;
    grid-template-columns: 252px minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-height: 0;
}

.ns-skel-workbench__rail {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-6);
    background-color: var(--bg-main);
}

.ns-skel-workbench__paper {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-8);
    background-color: var(--bg-panel);
}

@container ns-shell (max-width: 860px) {
    .ns-skel-cards {
        grid-template-columns: minmax(0, 1fr);
    }
}

@container ns-shell (max-width: 720px) {
    .ns-skel-page {
        padding: 20px 16px 40px;
    }

    .ns-skel-panel {
        padding: 20px;
    }

    .ns-skel-account {
        grid-template-columns: minmax(0, 1fr);
        gap: 0;
        max-width: none;
        padding-inline: 0;
    }

    .ns-skel-account__page {
        padding: 20px 16px 40px;
    }

    .ns-skel-account__rail {
        display: none;
    }

    .ns-skel-account__mobile-tabs {
        display: flex;
        gap: 6px;
        padding: 6px 16px 8px;
        overflow: hidden;
    }
    .ns-skel-form-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-skel-detail-hero {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-skel-reader__sheet {
        padding: var(--space-7) var(--space-6);
    }

    .ns-skel-workbench {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-skel-workbench__rail {
        display: none;
    }
}
</style>
