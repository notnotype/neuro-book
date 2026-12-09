<script setup lang="ts">
/**
 * 听书迷你播放条（位置与样式预留组件，不接入 TTS 引擎）。
 * 停靠在手机底栏正上方或桌面舞台底部中央，绝对定位不推动正文；
 * 按设计语言“停靠的面不用浮层的阴影档”，采用轻量底影与发丝描边。
 * 语速、定时关闭、音色与跟读粒度留给未来的完整播放面板，本组件不渲染。
 */
import {IconButton, Tooltip} from "@notnotype/nb-ui/components";

const props = withDefaults(
    defineProps<{
        readonly visible: boolean;
        readonly playing: boolean;
        readonly statusLabel: string;
        readonly isMobile: boolean;
        readonly bottomBarOpen: boolean;
        readonly animated?: boolean;
    }>(),
    {
        animated: true,
    },
);

const emit = defineEmits<{
    (event: "toggle-play"): void;
    (event: "prev-sentence"): void;
    (event: "next-sentence"): void;
    (event: "expand"): void;
    (event: "stop"): void;
}>();
</script>

<template>
    <aside
        class="nr2-listen-bar select-none"
        :class="{
            'nr2-listen-bar--mobile': isMobile,
            'nr2-listen-bar--above-bottom': isMobile && bottomBarOpen,
            'nr2-listen-bar--animated': animated,
            'is-hidden': !visible,
        }"
        aria-label="听书播放条"
        :aria-hidden="!visible || undefined"
        :inert="!visible || undefined"
        data-reader-listen-bar
        :data-listen-playing="String(playing)"
    >
        <div class="nr2-listen-bar__info">
            <span class="i-lucide-headphones nr2-listen-bar__icon" aria-hidden="true" />
            <span class="nr2-listen-bar__label nr2-truncate tabular-nums">{{ statusLabel }}</span>
        </div>

        <div class="nr2-listen-bar__actions">
            <Tooltip text="上一句" side="top">
                <span class="nr2-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-skip-back"
                        size="sm"
                        aria-label="上一句"
                        data-listen-action="prev"
                        @click="emit('prev-sentence')"
                    />
                </span>
            </Tooltip>
            <Tooltip :text="playing ? '暂停' : '播放'" side="top">
                <span class="nr2-listen-wrap">
                    <IconButton
                        :icon-class="playing ? 'i-lucide-pause' : 'i-lucide-play'"
                        variant="accent"
                        size="sm"
                        :aria-label="playing ? '暂停' : '播放'"
                        data-listen-action="toggle-play"
                        @click="emit('toggle-play')"
                    />
                </span>
            </Tooltip>
            <Tooltip text="下一句" side="top">
                <span class="nr2-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-skip-forward"
                        size="sm"
                        aria-label="下一句"
                        data-listen-action="next"
                        @click="emit('next-sentence')"
                    />
                </span>
            </Tooltip>
            <Tooltip text="展开播放面板" side="top">
                <span class="nr2-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-chevron-up"
                        size="sm"
                        aria-label="展开播放面板"
                        data-listen-action="expand"
                        @click="emit('expand')"
                    />
                </span>
            </Tooltip>
            <Tooltip text="停止" side="top">
                <span class="nr2-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-square"
                        size="sm"
                        aria-label="停止"
                        data-listen-action="stop"
                        @click="emit('stop')"
                    />
                </span>
            </Tooltip>
        </div>
    </aside>
</template>

<style scoped>
.nr2-listen-bar {
    position: absolute;
    left: 50%;
    bottom: 20px;
    z-index: 18;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    width: min(420px, calc(100% - 32px));
    height: 44px;
    padding: 0 var(--space-4) 0 var(--space-5);
    background-color: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    transform: translate(-50%, 0);
    opacity: 1;
}

.nr2-listen-bar--mobile {
    left: var(--space-5);
    right: var(--space-5);
    bottom: calc(12px + env(safe-area-inset-bottom));
    width: auto;
    transform: translateY(0);
}

.nr2-listen-bar--above-bottom {
    bottom: calc(64px + env(safe-area-inset-bottom));
}

.nr2-listen-bar--animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout),
        bottom var(--motion-move) var(--ease-layout);
}

.nr2-listen-bar--animated.is-hidden {
    transition:
        transform var(--motion-base) var(--ease-dialog-leave),
        opacity var(--motion-base) var(--ease-dialog-leave);
}

.nr2-listen-bar.is-hidden {
    transform: translate(-50%, 16px);
    opacity: 0;
    pointer-events: none;
}

.nr2-listen-bar--mobile.is-hidden {
    transform: translateY(16px);
}

.nr2-listen-bar__info {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 0;
}

.nr2-listen-bar__icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-text);
}

.nr2-listen-bar__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-main);
}

.nr2-listen-bar__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex: none;
}

.nr2-listen-wrap {
    display: inline-flex;
}

.nr2-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nr2-listen-bar {
        background-color: var(--panel-surface);
        backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nr2-listen-bar--animated,
    .nr2-listen-bar--animated.is-hidden {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nr2-listen-bar.is-hidden {
        transform: translate(-50%, 0);
    }

    .nr2-listen-bar--mobile.is-hidden {
        transform: none;
    }
}
</style>
