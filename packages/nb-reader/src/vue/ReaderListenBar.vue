<script setup lang="ts">
/**
 * 听书迷你条（位置与样式预留，不接朗读引擎）。
 * 停靠在手机底栏正上方或桌面舞台底部中央，绝对定位不推动正文；
 * 按设计语言“停靠的面不用浮层的阴影档”，用轻量底影与发丝描边。
 * 语速、定时关闭、音色与跟读粒度留给以后的完整播放面板，本部件不画。
 * 产品里听书入口是灰显的（`ReaderChrome` 的 `listenMode="reserved"`），这条只在演示模式里切得出来。
 */
import {IconButton, Tooltip} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useReaderText} from "./text";

const props = withDefaults(
    defineProps<{
        readonly visible: boolean;
        readonly playing: boolean;
        /** 条上写的状态文字，由宿主按语言备好。 */
        readonly statusLabel: string;
        readonly isMobile: boolean;
        /** 手机底栏是否展开：展开时迷你条停靠在它上面。 */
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

const {t} = useReaderText();
// 手机上按手指点：触控档 44px；桌面指针点，沿用紧凑的 sm。
const buttonSize = computed(() => (props.isMobile ? "touch" : "sm"));
</script>

<template>
    <aside
        class="nbr-listen-bar"
        :class="{
            'nbr-listen-bar--mobile': isMobile,
            'nbr-listen-bar--above-bottom': isMobile && bottomBarOpen,
            'nbr-listen-bar--animated': animated,
            'is-hidden': !visible,
        }"
        :aria-label="t('listenBar.label')"
        :aria-hidden="!visible || undefined"
        :inert="!visible || undefined"
        data-reader-listen-bar
        :data-listen-playing="String(playing)"
    >
        <div class="nbr-listen-bar__info">
            <span class="i-lucide-headphones nbr-listen-bar__icon" aria-hidden="true" />
            <span class="nbr-listen-bar__label nbr-truncate">{{ statusLabel }}</span>
        </div>

        <div class="nbr-listen-bar__actions">
            <Tooltip :text="t('listenBar.prevSentence')" side="top">
                <span class="nbr-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-skip-back"
                        :size="buttonSize"
                        :aria-label="t('listenBar.prevSentence')"
                        data-listen-action="prev"
                        @click="emit('prev-sentence')"
                    />
                </span>
            </Tooltip>
            <Tooltip :text="playing ? t('listenBar.pause') : t('listenBar.play')" side="top">
                <span class="nbr-listen-wrap">
                    <IconButton
                        :icon-class="playing ? 'i-lucide-pause' : 'i-lucide-play'"
                        variant="accent"
                        :size="buttonSize"
                        :aria-label="playing ? t('listenBar.pause') : t('listenBar.play')"
                        data-listen-action="toggle-play"
                        @click="emit('toggle-play')"
                    />
                </span>
            </Tooltip>
            <Tooltip :text="t('listenBar.nextSentence')" side="top">
                <span class="nbr-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-skip-forward"
                        :size="buttonSize"
                        :aria-label="t('listenBar.nextSentence')"
                        data-listen-action="next"
                        @click="emit('next-sentence')"
                    />
                </span>
            </Tooltip>
            <Tooltip :text="t('listenBar.expand')" side="top">
                <span class="nbr-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-chevron-up"
                        :size="buttonSize"
                        :aria-label="t('listenBar.expand')"
                        data-listen-action="expand"
                        @click="emit('expand')"
                    />
                </span>
            </Tooltip>
            <Tooltip :text="t('listenBar.stop')" side="top">
                <span class="nbr-listen-wrap">
                    <IconButton
                        icon-class="i-lucide-square"
                        :size="buttonSize"
                        :aria-label="t('listenBar.stop')"
                        data-listen-action="stop"
                        @click="emit('stop')"
                    />
                </span>
            </Tooltip>
        </div>
    </aside>
</template>

<style scoped>
.nbr-listen-bar {
    /* 手机底栏展开时迷你条上抬，只用 transform 做（不动 bottom，避免触发布局）；56px 是底栏高度（60px）与迷你条自身下边距（12px）之差，再加 8px 间隙。 */
    --nbr-lift: 0px;
    user-select: none;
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
    transform: translate(-50%, var(--nbr-lift));
    opacity: 1;
}

.nbr-listen-bar--mobile {
    left: var(--space-5);
    right: var(--space-5);
    bottom: calc(12px + env(safe-area-inset-bottom));
    /* 触控档按钮 44px，条高放到 52px：边框之内上下各留 3px。 */
    height: 52px;
    width: auto;
    transform: translateY(var(--nbr-lift));
}

.nbr-listen-bar--above-bottom {
    --nbr-lift: -56px;
}

.nbr-listen-bar--animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nbr-listen-bar--animated.is-hidden {
    transition:
        transform var(--motion-base) var(--ease-dialog-leave),
        opacity var(--motion-base) var(--ease-dialog-leave);
}

.nbr-listen-bar.is-hidden {
    transform: translate(-50%, calc(var(--nbr-lift) + 16px));
    opacity: 0;
    pointer-events: none;
}

.nbr-listen-bar--mobile.is-hidden {
    transform: translateY(calc(var(--nbr-lift) + 16px));
}

.nbr-listen-bar__info {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 0;
}

.nbr-listen-bar__icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-text);
}

.nbr-listen-bar__label {
    font-variant-numeric: tabular-nums;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-main);
}

.nbr-listen-bar__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex: none;
}

.nbr-listen-wrap {
    display: inline-flex;
}

.nbr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nbr-listen-bar {
        background-color: var(--panel-surface);
        backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nbr-listen-bar--animated,
    .nbr-listen-bar--animated.is-hidden {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nbr-listen-bar.is-hidden {
        transform: translate(-50%, var(--nbr-lift));
    }

    .nbr-listen-bar--mobile.is-hidden {
        transform: translateY(var(--nbr-lift));
    }
}
</style>
