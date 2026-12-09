<script setup lang="ts">
/**
 * 阅读器工具栏：桌面悬浮顶栏，手机沉浸式悬浮上下双栏。
 * - 全部悬浮定位在正文上方，显隐不推动正文；
 * - 隐藏态同时写入 `aria-hidden` 与 `inert`，屏蔽读屏与键盘焦点；
 * - 手机底栏固定等分 5 个入口：目录、进度、外观、设置（Aa）、听书（最右固定预留槽）；
 * - 手机收起栏后的 2px 进度线与分页页码由阅读舞台画，不在这里。
 */
import {Button, IconButton, Progress, Tooltip} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {ReaderThemeMode} from "../prefs";
import {useReaderText} from "./text";
import type {ListenBarMode} from "./types";

const props = withDefaults(
    defineProps<{
        /** 切换桌面单顶栏与手机上下双栏。 */
        readonly isMobile: boolean;
        /** 顶栏是否可见；为 false 时同时置 `aria-hidden` 与 `inert`。 */
        readonly topVisible: boolean;
        /** 手机底栏是否可见；为 false 时同时置 `aria-hidden` 与 `inert`。 */
        readonly bottomVisible: boolean;
        /** 是否启用出入过渡；宿主在首帧关掉，避免进页面时闪一下。 */
        readonly animated?: boolean;
        /** 桌面左上返回按钮上写的书名。 */
        readonly bookTitle: string;
        readonly chapterTitle: string;
        /** 评论按钮上的总评论数。 */
        readonly commentCount: number;
        /** 宿主没有评论能力（例如作者以读者视角预览）时给 false，评论入口整个不画。 */
        readonly showComments?: boolean;
        /** 桌面滚动模式下是否在顶栏底边画 2px 进度线。 */
        readonly showScrollProgress?: boolean;
        /** 进度线的百分比，0 到 100。 */
        readonly scrollProgress?: number;
        /** 当前外观模式，决定外观按钮的图标与提示。 */
        readonly theme: ReaderThemeMode;
        /** `reserved` 听书入口灰显；`demo` 可点击切出迷你条。 */
        readonly listenMode: ListenBarMode;
        readonly listenOpen: boolean;
        /** 目录、进度、评论、设置四个面板是否展开，驱动 `aria-expanded` 与激活色。 */
        readonly tocOpen?: boolean;
        readonly progressOpen?: boolean;
        readonly commentsOpen?: boolean;
        readonly settingsOpen?: boolean;
    }>(),
    {
        animated: true,
        showComments: true,
        showScrollProgress: false,
        scrollProgress: 0,
        tocOpen: false,
        progressOpen: false,
        commentsOpen: false,
        settingsOpen: false,
    },
);

const emit = defineEmits<{
    (event: "back"): void;
    (event: "toggle-toc"): void;
    (event: "toggle-progress"): void;
    (event: "cycle-theme"): void;
    (event: "toggle-settings"): void;
    (event: "toggle-comments"): void;
    (event: "toggle-listen"): void;
}>();

const {t} = useReaderText();

/** 图标类名写成完整字面量：宿主的 Tailwind 靠扫描源码生成它们，拼接的类名扫不到。 */
const THEME_ICONS: Readonly<Record<ReaderThemeMode, string>> = {
    follow: "i-lucide-contrast",
    light: "i-lucide-sun",
    dark: "i-lucide-moon",
};

const currentThemeIcon = computed(() => THEME_ICONS[props.theme]);
const currentThemeTooltip = computed(() => t("chrome.themeTooltip", {theme: t(`theme.${props.theme}`)}));
const listenDisabled = computed(() => props.listenMode === "reserved");
const listenTooltip = computed(() => (listenDisabled.value ? t("chrome.listenSoon") : props.listenOpen ? t("chrome.listenClose") : t("chrome.listenOpen")));
const listenLabel = computed(() => (listenDisabled.value ? t("chrome.listenSoonLabel") : t("chrome.listen")));
</script>

<template>
    <!-- 手机按钮用 nb-ui 现有最大档（lg）；w00063 t20 的触控档合入后改用它。 -->
    <!-- 顶栏（桌面常驻可切；手机沉浸悬浮于正文上方） -->
    <header
        class="nbr-topbar"
        :class="{
            'nbr-topbar--mobile': isMobile,
            'nbr-bar--animated': animated,
            'is-hidden': !topVisible,
        }"
        :aria-hidden="!topVisible || undefined"
        :inert="!topVisible || undefined"
        data-reader-topbar
        :data-bar-visible="String(topVisible)"
    >
        <div class="nbr-topbar__left">
            <span class="nbr-touch-slot">
                <IconButton
                    v-if="isMobile"
                    icon-class="i-lucide-arrow-left"
                    size="lg"
                    :aria-label="t('chrome.back')"
                    focus-ring="inset"
                    data-reader-action="back"
                    @click="emit('back')"
                />
                <Button
                    v-else
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-arrow-left"
                    data-reader-action="back"
                    @click="emit('back')"
                >
                    {{ bookTitle }}
                </Button>
            </span>
            <template v-if="!isMobile && chapterTitle">
                <span class="nbr-topbar__sep" aria-hidden="true">/</span>
                <span class="nbr-topbar__chapter nbr-truncate" data-reader-topbar-title>{{ chapterTitle }}</span>
            </template>
        </div>

        <span v-if="isMobile" class="nbr-topbar__mobile-title nbr-truncate" data-reader-topbar-title>
            {{ chapterTitle }}
        </span>

        <div class="nbr-topbar__right">
            <template v-if="isMobile">
                <span v-if="showComments" class="nbr-touch-slot">
                    <Button
                        variant="ghost"
                        size="lg"
                        icon-class="i-lucide-message-square"
                        :aria-expanded="commentsOpen"
                        :aria-label="t('chrome.comments')"
                        focus-ring="inset"
                        data-reader-action="comments"
                        @click="emit('toggle-comments')"
                    >
                        <span class="nbr-count">{{ commentCount }}</span>
                    </Button>
                </span>
            </template>

            <template v-else>
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-list"
                    :aria-expanded="tocOpen"
                    data-reader-action="toc"
                    @click="emit('toggle-toc')"
                >
                    {{ t("chrome.toc") }}
                </Button>

                <slot name="desktop-progress">
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-sliders-horizontal"
                        :aria-expanded="progressOpen"
                        data-reader-action="progress"
                        @click="emit('toggle-progress')"
                    >
                        {{ t("chrome.progress") }}
                    </Button>
                </slot>

                <Button
                    v-if="showComments"
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-message-square"
                    :aria-expanded="commentsOpen"
                    data-reader-action="comments"
                    @click="emit('toggle-comments')"
                >
                    {{ t("chrome.comments") }}
                    <span class="nbr-count">{{ commentCount }}</span>
                </Button>

                <Tooltip :text="currentThemeTooltip" side="bottom">
                    <span class="nbr-icon-wrap">
                        <IconButton
                            :icon-class="currentThemeIcon"
                            size="sm"
                            :aria-label="currentThemeTooltip"
                            data-reader-action="theme"
                            @click="emit('cycle-theme')"
                        />
                    </span>
                </Tooltip>

                <slot name="desktop-settings">
                    <Button
                        variant="ghost"
                        size="sm"
                        :aria-expanded="settingsOpen"
                        data-reader-action="settings"
                        @click="emit('toggle-settings')"
                    >
                        Aa
                    </Button>
                </slot>

                <Tooltip :text="listenTooltip" side="bottom">
                    <span class="nbr-icon-wrap" data-reader-listen-slot :data-listen-mode="listenMode">
                        <IconButton
                            icon-class="i-lucide-headphones"
                            size="sm"
                            :variant="listenOpen && !listenDisabled ? 'accent' : 'default'"
                            :disabled="listenDisabled"
                            :aria-label="listenLabel"
                            :aria-pressed="!listenDisabled ? listenOpen : undefined"
                            data-reader-action="listen"
                            @click="emit('toggle-listen')"
                        />
                    </span>
                </Tooltip>
            </template>
        </div>

        <!-- Progress 最细档是 6px，2px 的线靠外框裁切；nb-ui 有了发丝档（w00063 t20）后换掉。 -->
        <div v-if="!isMobile && showScrollProgress" class="nbr-topbar__progress" aria-hidden="true">
            <Progress size="sm" :model-value="scrollProgress" />
        </div>
    </header>

    <!-- 手机沉浸式悬浮底栏（固定 5 槽：目录 / 进度 / 外观 / Aa / 听书） -->
    <nav
        v-if="isMobile"
        class="nbr-bottombar"
        :class="{
            'nbr-bar--animated': animated,
            'is-hidden': !bottomVisible,
        }"
        :aria-label="t('chrome.toolbarLabel')"
        :aria-hidden="!bottomVisible || undefined"
        :inert="!bottomVisible || undefined"
        data-reader-bottombar
        :data-bar-visible="String(bottomVisible)"
    >
        <div class="nbr-bottombar__slot" data-bottom-slot="toc">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="tocOpen"
                data-reader-action="toc"
                @click="emit('toggle-toc')"
            >
                <span class="nbr-bottom-item" :class="{'is-active': tocOpen}">
                    <span class="i-lucide-list nbr-bottom-item__icon" aria-hidden="true" />
                    <span class="nbr-bottom-item__label">{{ t("chrome.toc") }}</span>
                </span>
            </Button>
        </div>

        <div class="nbr-bottombar__slot" data-bottom-slot="progress">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="progressOpen"
                data-reader-action="progress"
                @click="emit('toggle-progress')"
            >
                <span class="nbr-bottom-item" :class="{'is-active': progressOpen}">
                    <span class="i-lucide-sliders-horizontal nbr-bottom-item__icon" aria-hidden="true" />
                    <span class="nbr-bottom-item__label">{{ t("chrome.progress") }}</span>
                </span>
            </Button>
        </div>

        <div class="nbr-bottombar__slot" data-bottom-slot="theme">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-label="currentThemeTooltip"
                data-reader-action="theme"
                @click="emit('cycle-theme')"
            >
                <span class="nbr-bottom-item">
                    <span :class="currentThemeIcon" class="nbr-bottom-item__icon" aria-hidden="true" />
                    <span class="nbr-bottom-item__label">{{ t("chrome.appearance") }}</span>
                </span>
            </Button>
        </div>

        <div class="nbr-bottombar__slot" data-bottom-slot="settings">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="settingsOpen"
                :aria-label="t('chrome.settings')"
                data-reader-action="settings"
                @click="emit('toggle-settings')"
            >
                <span class="nbr-bottom-item" :class="{'is-active': settingsOpen}">
                    <span class="i-lucide-type nbr-bottom-item__icon" aria-hidden="true" />
                    <span class="nbr-bottom-item__label">Aa</span>
                </span>
            </Button>
        </div>

        <div class="nbr-bottombar__slot" data-bottom-slot="listen" data-reader-listen-slot :data-listen-mode="listenMode">
            <Tooltip :text="listenTooltip" side="top">
                <span class="nbr-bottom-tooltip-wrap">
                    <Button
                        variant="ghost"
                        size="lg"
                        block
                        focus-ring="inset"
                        :disabled="listenDisabled"
                        :aria-label="listenLabel"
                        :aria-pressed="!listenDisabled ? listenOpen : undefined"
                        data-reader-action="listen"
                        @click="emit('toggle-listen')"
                    >
                        <span class="nbr-bottom-item" :class="{'is-active': listenOpen && !listenDisabled}">
                            <span class="i-lucide-headphones nbr-bottom-item__icon" aria-hidden="true" />
                            <span class="nbr-bottom-item__label">{{ t("chrome.listen") }}</span>
                        </span>
                    </Button>
                </span>
            </Tooltip>
        </div>
    </nav>
</template>

<style scoped>
.nbr-topbar,
.nbr-bottombar {
    user-select: none;
}

.nbr-topbar {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 20;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    height: var(--nbr-bar-h, 48px);
    padding: 0 var(--space-6);
    background-color: color-mix(in srgb, var(--bg-main) 88%, transparent);
    backdrop-filter: var(--overlay-blur);
    border-bottom: var(--border-w) solid var(--divider);
    transform: translateY(0);
    opacity: 1;
}

.nbr-topbar--mobile {
    height: calc(52px + env(safe-area-inset-top));
    padding: env(safe-area-inset-top) calc(var(--space-2) + env(safe-area-inset-right)) 0 calc(var(--space-2) + env(safe-area-inset-left));
    background-color: color-mix(in srgb, var(--page-surface) 90%, transparent);
}

.nbr-bottombar {
    position: absolute;
    inset: auto 0 0 0;
    z-index: 20;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    align-items: center;
    height: calc(56px + env(safe-area-inset-bottom));
    padding: var(--space-2) env(safe-area-inset-right) calc(var(--space-2) + env(safe-area-inset-bottom)) env(safe-area-inset-left);
    background-color: color-mix(in srgb, var(--page-surface) 92%, transparent);
    backdrop-filter: var(--overlay-blur);
    border-top: var(--border-w) solid var(--divider);
    transform: translateY(0);
    opacity: 1;
}

.nbr-bar--animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nbr-bar--animated.is-hidden {
    transition:
        transform var(--motion-base) var(--ease-dialog-leave),
        opacity var(--motion-base) var(--ease-dialog-leave);
}

.nbr-topbar.is-hidden {
    transform: translateY(-100%);
    opacity: 0;
    pointer-events: none;
}

.nbr-bottombar.is-hidden {
    transform: translateY(100%);
    opacity: 0;
    pointer-events: none;
}

.nbr-topbar__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 0;
}

.nbr-topbar--mobile .nbr-topbar__left {
    flex: 0 0 auto;
}

.nbr-topbar__sep {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nbr-topbar__chapter {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.nbr-topbar__mobile-title {
    flex: 1 1 0;
    min-width: 0;
    text-align: center;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.nbr-topbar__right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: none;
}

.nbr-touch-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.nbr-topbar--mobile .nbr-touch-slot {
    min-width: 44px;
    min-height: 44px;
}

.nbr-icon-wrap {
    display: inline-flex;
}

.nbr-count {
    font-variant-numeric: tabular-nums;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nbr-topbar__progress {
    position: absolute;
    inset: auto 0 0 0;
    display: flex;
    align-items: center;
    height: 2px;
    overflow: hidden;
    pointer-events: none;
}

.nbr-bottombar__slot {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding-inline: var(--space-1);
}

.nbr-bottom-tooltip-wrap {
    display: flex;
    width: 100%;
}

.nbr-bottom-item {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    color: var(--text-secondary);
}

.nbr-bottom-item.is-active {
    color: var(--accent-text);
}

.nbr-bottom-item__icon {
    width: 16px;
    height: 16px;
    flex: none;
}

.nbr-bottom-item__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 14px;
}

.nbr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nbr-topbar,
    .nbr-bottombar {
        background-color: var(--panel-surface);
        backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nbr-bar--animated,
    .nbr-bar--animated.is-hidden {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nbr-topbar.is-hidden,
    .nbr-bottombar.is-hidden {
        transform: none;
    }
}
</style>
