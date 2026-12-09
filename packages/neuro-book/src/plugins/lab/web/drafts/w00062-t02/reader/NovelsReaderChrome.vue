<script setup lang="ts">
/**
 * 可复用阅读器工具栏（桌面悬浮顶栏 + 手机沉浸式悬浮上下双栏）。
 * - 全部悬浮定位在正文上方，显隐不推动正文；
 * - 隐藏态同时写入 `aria-hidden` 与 `inert`，屏蔽读屏与键盘焦点；
 * - 手机底栏固定等分 5 个入口：目录、进度、外观、设置（Aa）、听书（最右固定预留槽）；
 * - 全部交互按钮消费 nb-ui `Button` 与 `IconButton`，不手写原生控件外观。
 */
import {Button, IconButton, Progress, Tooltip} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {themeModeIcon, themeModeLabel, type ListenBarMode, type ReaderThemeMode} from "./reader-core";

const props = withDefaults(
    defineProps<{
        readonly isMobile: boolean;
        readonly topVisible: boolean;
        readonly bottomVisible: boolean;
        readonly animated?: boolean;
        readonly bookTitle: string;
        readonly chapterTitle: string;
        readonly commentCount: number;
        readonly showScrollProgress?: boolean;
        readonly scrollProgress?: number;
        readonly theme: ReaderThemeMode;
        readonly listenMode: ListenBarMode;
        readonly listenOpen: boolean;
        readonly tocOpen?: boolean;
        readonly progressOpen?: boolean;
        readonly commentsOpen?: boolean;
        readonly settingsOpen?: boolean;
    }>(),
    {
        animated: true,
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

const currentThemeIcon = computed(() => themeModeIcon(props.theme));
const currentThemeTooltip = computed(() => `外观：${themeModeLabel(props.theme)}，点击切换`);
const listenDisabled = computed(() => props.listenMode === "reserved");
const listenTooltip = computed(() => (listenDisabled.value ? "听书即将上线" : props.listenOpen ? "收起听书条" : "打开听书条"));
</script>

<template>
    <!-- 顶栏（桌面常驻可切；手机沉浸悬浮于正文上方） -->
    <header
        class="nr2-topbar select-none"
        :class="{
            'nr2-topbar--mobile': isMobile,
            'nr2-bar--animated': animated,
            'is-hidden': !topVisible,
        }"
        :aria-hidden="!topVisible || undefined"
        :inert="!topVisible || undefined"
        data-reader-topbar
        :data-bar-visible="String(topVisible)"
    >
        <div class="nr2-topbar__left">
            <span class="nr2-touch-slot">
                <IconButton
                    v-if="isMobile"
                    icon-class="i-lucide-arrow-left"
                    size="lg"
                    aria-label="返回"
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
                <span class="nr2-topbar__sep" aria-hidden="true">/</span>
                <span class="nr2-topbar__chapter nr2-truncate" data-reader-topbar-title>{{ chapterTitle }}</span>
            </template>
        </div>

        <span v-if="isMobile" class="nr2-topbar__mobile-title nr2-truncate" data-reader-topbar-title>
            {{ chapterTitle }}
        </span>

        <div class="nr2-topbar__right">
            <template v-if="isMobile">
                <span class="nr2-touch-slot">
                    <Button
                        variant="ghost"
                        size="md"
                        icon-class="i-lucide-message-square"
                        :aria-expanded="commentsOpen"
                        aria-label="评论"
                        focus-ring="inset"
                        data-reader-action="comments"
                        @click="emit('toggle-comments')"
                    >
                        <span class="nr2-count tabular-nums">{{ commentCount }}</span>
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
                    目录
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
                        进度
                    </Button>
                </slot>

                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-message-square"
                    :aria-expanded="commentsOpen"
                    data-reader-action="comments"
                    @click="emit('toggle-comments')"
                >
                    评论
                    <span class="nr2-count tabular-nums">{{ commentCount }}</span>
                </Button>

                <Tooltip :text="currentThemeTooltip" side="bottom">
                    <span class="nr2-icon-wrap">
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
                    <span class="nr2-icon-wrap" data-reader-listen-slot :data-listen-mode="listenMode">
                        <IconButton
                            icon-class="i-lucide-headphones"
                            size="sm"
                            :variant="listenOpen && !listenDisabled ? 'accent' : 'default'"
                            :disabled="listenDisabled"
                            :aria-label="listenDisabled ? '听书，即将上线' : '听书'"
                            :aria-pressed="!listenDisabled ? listenOpen : undefined"
                            data-reader-action="listen"
                            @click="emit('toggle-listen')"
                        />
                    </span>
                </Tooltip>
            </template>
        </div>

        <div v-if="!isMobile && showScrollProgress" class="nr2-topbar__progress" aria-hidden="true">
            <Progress size="sm" :model-value="scrollProgress" />
        </div>
    </header>

    <!-- 手机沉浸式悬浮底栏（固定 5 槽：目录 / 进度 / 外观 / Aa / 听书） -->
    <nav
        v-if="isMobile"
        class="nr2-bottombar select-none"
        :class="{
            'nr2-bar--animated': animated,
            'is-hidden': !bottomVisible,
        }"
        aria-label="阅读工具栏"
        :aria-hidden="!bottomVisible || undefined"
        :inert="!bottomVisible || undefined"
        data-reader-bottombar
        :data-bar-visible="String(bottomVisible)"
    >
        <div class="nr2-bottombar__slot" data-bottom-slot="toc">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="tocOpen"
                data-reader-action="toc"
                @click="emit('toggle-toc')"
            >
                <span class="nr2-bottom-item" :class="{'is-active': tocOpen}">
                    <span class="i-lucide-list nr2-bottom-item__icon" aria-hidden="true" />
                    <span class="nr2-bottom-item__label">目录</span>
                </span>
            </Button>
        </div>

        <div class="nr2-bottombar__slot" data-bottom-slot="progress">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="progressOpen"
                data-reader-action="progress"
                @click="emit('toggle-progress')"
            >
                <span class="nr2-bottom-item" :class="{'is-active': progressOpen}">
                    <span class="i-lucide-sliders-horizontal nr2-bottom-item__icon" aria-hidden="true" />
                    <span class="nr2-bottom-item__label">进度</span>
                </span>
            </Button>
        </div>

        <div class="nr2-bottombar__slot" data-bottom-slot="theme">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-label="currentThemeTooltip"
                data-reader-action="theme"
                @click="emit('cycle-theme')"
            >
                <span class="nr2-bottom-item">
                    <span :class="currentThemeIcon" class="nr2-bottom-item__icon" aria-hidden="true" />
                    <span class="nr2-bottom-item__label">外观</span>
                </span>
            </Button>
        </div>

        <div class="nr2-bottombar__slot" data-bottom-slot="settings">
            <Button
                variant="ghost"
                size="lg"
                block
                focus-ring="inset"
                :aria-expanded="settingsOpen"
                aria-label="阅读设置"
                data-reader-action="settings"
                @click="emit('toggle-settings')"
            >
                <span class="nr2-bottom-item" :class="{'is-active': settingsOpen}">
                    <span class="i-lucide-type nr2-bottom-item__icon" aria-hidden="true" />
                    <span class="nr2-bottom-item__label">Aa</span>
                </span>
            </Button>
        </div>

        <div class="nr2-bottombar__slot" data-bottom-slot="listen" data-reader-listen-slot :data-listen-mode="listenMode">
            <Tooltip :text="listenTooltip" side="top">
                <span class="nr2-bottom-tooltip-wrap">
                    <Button
                        variant="ghost"
                        size="lg"
                        block
                        focus-ring="inset"
                        :disabled="listenDisabled"
                        :aria-label="listenDisabled ? '听书，即将上线' : '听书'"
                        :aria-pressed="!listenDisabled ? listenOpen : undefined"
                        data-reader-action="listen"
                        @click="emit('toggle-listen')"
                    >
                        <span class="nr2-bottom-item" :class="{'is-active': listenOpen && !listenDisabled}">
                            <span class="i-lucide-headphones nr2-bottom-item__icon" aria-hidden="true" />
                            <span class="nr2-bottom-item__label">听书</span>
                        </span>
                    </Button>
                </span>
            </Tooltip>
        </div>
    </nav>
</template>

<style scoped>
.nr2-topbar {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 20;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    height: var(--nr2-bar-h, 48px);
    padding: 0 var(--space-6);
    background-color: color-mix(in srgb, var(--bg-main) 88%, transparent);
    backdrop-filter: var(--overlay-blur);
    border-bottom: var(--border-w) solid var(--divider);
    transform: translateY(0);
    opacity: 1;
}

.nr2-topbar--mobile {
    height: calc(52px + env(safe-area-inset-top));
    padding: env(safe-area-inset-top) calc(var(--space-2) + env(safe-area-inset-right)) 0 calc(var(--space-2) + env(safe-area-inset-left));
    background-color: color-mix(in srgb, var(--page-surface) 90%, transparent);
}

.nr2-bottombar {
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

.nr2-bar--animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nr2-bar--animated.is-hidden {
    transition:
        transform var(--motion-base) var(--ease-dialog-leave),
        opacity var(--motion-base) var(--ease-dialog-leave);
}

.nr2-topbar.is-hidden {
    transform: translateY(-100%);
    opacity: 0;
    pointer-events: none;
}

.nr2-bottombar.is-hidden {
    transform: translateY(100%);
    opacity: 0;
    pointer-events: none;
}

.nr2-topbar__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 0;
}

.nr2-topbar--mobile .nr2-topbar__left {
    flex: 0 0 auto;
}

.nr2-topbar__sep {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr2-topbar__chapter {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.nr2-topbar__mobile-title {
    flex: 1 1 0;
    min-width: 0;
    text-align: center;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.nr2-topbar__right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: none;
}

.nr2-touch-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.nr2-topbar--mobile .nr2-touch-slot {
    min-width: 44px;
    min-height: 44px;
}

.nr2-icon-wrap {
    display: inline-flex;
}

.nr2-count {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr2-topbar__progress {
    position: absolute;
    inset: auto 0 0 0;
    display: flex;
    align-items: center;
    height: 2px;
    overflow: hidden;
    pointer-events: none;
}

.nr2-bottombar__slot {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding-inline: var(--space-1);
}

.nr2-bottom-tooltip-wrap {
    display: flex;
    width: 100%;
}

.nr2-bottom-item {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    color: var(--text-secondary);
}

.nr2-bottom-item.is-active {
    color: var(--accent-text);
}

.nr2-bottom-item__icon {
    width: 16px;
    height: 16px;
    flex: none;
}

.nr2-bottom-item__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 14px;
}

.nr2-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nr2-topbar,
    .nr2-bottombar {
        background-color: var(--panel-surface);
        backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nr2-bar--animated,
    .nr2-bar--animated.is-hidden {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nr2-topbar.is-hidden,
    .nr2-bottombar.is-hidden {
        transform: none;
    }
}
</style>
