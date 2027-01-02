<script setup lang="ts">
/**
 * 内嵌在每轮回答正上方的轻量思考块（同名 .md）：
 * - 发出第 0 秒即展示呼吸读秒，首片思考到达立即原地展开 3–4 行顶部渐隐滚动视口（自动跟底、用户上滚即暂停并钉住不折）；
 * - 反闪退：思考内容至少完整停留 600ms 后才平滑折为单行 `已思考 X.Xs ⌄`（收折动画期间锁住当前视图形态，零高度跳闪）；
 * - 展开全文复用 `Collapsible` + `MarkdownDisplay`，纯左缩进无 `border-left`，与下方回答同屏共生。
 */
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {Collapsible} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

/** 思考视口最短停留时间，防止 Gemini 等摘要突发模型在 0.8s 吐字时一闪而逝。 */
const MIN_DWELL_MS = 600;
/** 距底不超过该像素仍视为贴底跟随。 */
const BOTTOM_THRESHOLD = 12;

const props = withDefaults(defineProps<{
    thinking: string | null;
    thinkingMs: number | null;
    streaming: boolean;
    outputReady: boolean;
    startedAt?: number | null;
}>(), {
    startedAt: null,
});

const text = usePluginText<typeof zhCN>("nbook.markdown");

const thinkingBody = computed(() => props.thinking?.trim() ?? "");
const hasThinking = computed(() => thinkingBody.value !== "");
const isThinkingPhase = computed(() => props.streaming && !props.outputReady);
const visible = computed(() => isThinkingPhase.value || hasThinking.value);

// ── 实时读秒 ──

const liveSeconds = ref(0);
let clockTimer: ReturnType<typeof setInterval> | null = null;

function stopClock(): void {
    if (clockTimer !== null) {
        clearInterval(clockTimer);
        clockTimer = null;
    }
}

watch(
    [isThinkingPhase, () => props.startedAt],
    ([active, started]) => {
        stopClock();
        if (!active) return;
        const origin = started ?? performance.now();
        const tick = (): void => {
            liveSeconds.value = Math.max(0.1, +((performance.now() - origin) / 1000).toFixed(1));
        };
        tick();
        clockTimer = setInterval(tick, 100);
    },
    {immediate: true},
);

// ── 实时视口 + 600ms 反闪退 + 用户钉住态 ──

const manualOpen = ref(false);
const pinnedOpen = ref(false);
const dwelling = ref(false);
const liveScrollerRef = useTemplateRef<HTMLElement>("liveScroller");
const liveFadeTop = ref(false);
const liveFollowing = ref(true);
let lastScrollTop = 0;
let shownLiveSince: number | null = null;
let dwellTimer: ReturnType<typeof setTimeout> | null = null;

function clearDwell(): void {
    if (dwellTimer !== null) {
        clearTimeout(dwellTimer);
        dwellTimer = null;
    }
}

watch(
    [isThinkingPhase, hasThinking],
    ([active, has]) => {
        if (!has) {
            clearDwell();
            dwelling.value = false;
            shownLiveSince = null;
            if (!manualOpen.value) pinnedOpen.value = false;
            liveFollowing.value = true;
            liveFadeTop.value = false;
            return;
        }
        if (active) {
            clearDwell();
            dwelling.value = false;
            if (shownLiveSince === null) shownLiveSince = performance.now();
            return;
        }
        if (shownLiveSince !== null) {
            const elapsed = performance.now() - shownLiveSince;
            const remain = Math.max(0, MIN_DWELL_MS - elapsed);
            shownLiveSince = null;
            if (remain > 0 && !manualOpen.value && !pinnedOpen.value) {
                dwelling.value = true;
                clearDwell();
                dwellTimer = setTimeout(() => {
                    dwelling.value = false;
                    dwellTimer = null;
                }, remain);
            }
        }
    },
    {immediate: true, flush: "sync"},
);

const liveViewportActive = computed(() =>
    hasThinking.value && !manualOpen.value && (isThinkingPhase.value || dwelling.value || pinnedOpen.value),
);

const panelOpen = computed(() => hasThinking.value && (manualOpen.value || liveViewportActive.value));

/** 在 Collapsible 关闭动画期间锁住最后展示的视图形态，防止自动收折瞬间抢先挂载全文 MarkdownDisplay 引起高度跳闪。 */
const shownMode = ref<"live" | "full">("live");
watch(
    [panelOpen, manualOpen],
    ([open, manual]) => {
        if (open) shownMode.value = manual ? "full" : "live";
    },
    {immediate: true, flush: "sync"},
);

function updateLiveFadeTop(): void {
    const el = liveScrollerRef.value;
    liveFadeTop.value = el !== null && el.scrollTop > 2;
}

function scrollLiveToBottom(): void {
    const el = liveScrollerRef.value;
    if (el === null) return;
    el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    lastScrollTop = el.scrollTop;
    updateLiveFadeTop();
}

/** 实时视口为动态挂载节点，直接通过原生 @scroll 追踪上滚：离开底部超过阈值即暂停自动跟底并钉住展开态，滚回底部恢复跟底。 */
function onLiveScroll(): void {
    const el = liveScrollerRef.value;
    if (el === null) return;
    const top = el.scrollTop;
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const distance = maxTop - top;
    updateLiveFadeTop();
    if (distance <= BOTTOM_THRESHOLD) {
        liveFollowing.value = true;
    } else if (top !== lastScrollTop) {
        liveFollowing.value = false;
        if (liveViewportActive.value) pinnedOpen.value = true;
    }
    lastScrollTop = top;
}

watch(thinkingBody, () => {
    if (liveViewportActive.value && liveFollowing.value) {
        void nextTick(scrollLiveToBottom);
    }
}, {flush: "post"});

watch(liveViewportActive, (open) => {
    if (open) {
        liveFollowing.value = true;
        void nextTick(scrollLiveToBottom);
    } else {
        liveFadeTop.value = false;
        lastScrollTop = 0;
    }
});

const labelText = computed(() => {
    if (isThinkingPhase.value) {
        return text("ai.thinking.running", {seconds: liveSeconds.value.toFixed(1)});
    }
    if (props.thinkingMs !== null && props.thinkingMs > 0) {
        return text("ai.thinking.doneSeconds", {seconds: Math.max(0.1, props.thinkingMs / 1000).toFixed(1)});
    }
    return text("ai.thinking.donePlain");
});

function toggleOpen(): void {
    if (!hasThinking.value) return;
    clearDwell();
    dwelling.value = false;
    if (panelOpen.value && (manualOpen.value || !isThinkingPhase.value)) {
        manualOpen.value = false;
        pinnedOpen.value = false;
    } else {
        manualOpen.value = true;
        pinnedOpen.value = true;
    }
}

function expandFromViewport(): void {
    clearDwell();
    dwelling.value = false;
    manualOpen.value = true;
    pinnedOpen.value = true;
}

onBeforeUnmount(() => {
    stopClock();
    clearDwell();
});
</script>

<template>
    <div v-if="visible" class="markdown-ai-thinking" :data-streaming="isThinkingPhase ? '' : undefined" data-inline-ai-thinking>
        <button
            type="button"
            class="markdown-ai-thinking__trigger nb-ui-focus-ring"
            :class="{'is-open': panelOpen, 'is-interactive': hasThinking}"
            :disabled="!hasThinking"
            :aria-expanded="hasThinking ? panelOpen : undefined"
            data-inline-ai-thinking-toggle
            @click="toggleOpen"
        >
            <span v-if="isThinkingPhase" class="markdown-ai-thinking__dot" aria-hidden="true" />
            <span v-else class="i-lucide-sparkles markdown-ai-thinking__icon" aria-hidden="true" />
            <span class="markdown-ai-thinking__label">{{ labelText }}</span>
            <span v-if="hasThinking" class="i-lucide-chevron-down markdown-ai-thinking__chevron" aria-hidden="true" />
        </button>

        <Collapsible :open="panelOpen">
            <div v-if="shownMode === 'live' && hasThinking" class="markdown-ai-thinking__live-shell">
                <div
                    ref="liveScroller"
                    class="markdown-ai-thinking__live-viewport"
                    :data-fade-top="liveFadeTop ? '' : undefined"
                    role="button"
                    tabindex="0"
                    :aria-label="text('ai.thinking.expandFull')"
                    data-inline-ai-thinking-live
                    @scroll.passive="onLiveScroll"
                    @click="expandFromViewport"
                    @keydown.enter.prevent="expandFromViewport"
                    @keydown.space.prevent="expandFromViewport"
                >
                    <p class="markdown-ai-thinking__live-text">{{ thinkingBody }}</p>
                </div>
            </div>
            <div v-else-if="hasThinking" class="markdown-ai-thinking__full" data-inline-ai-thinking-full>
                <MarkdownDisplay :text="thinkingBody" :streaming="isThinkingPhase" />
            </div>
        </Collapsible>
    </div>
</template>

<style scoped>
.markdown-ai-thinking {
    display: flex;
    min-width: 0;
    flex-direction: column;
}

.markdown-ai-thinking__trigger {
    display: inline-flex;
    align-self: flex-start;
    align-items: center;
    gap: 5px;
    height: 22px;
    margin-inline-start: -6px;
    padding: 0 6px;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: default;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-thinking__trigger.is-interactive {
    cursor: pointer;
}

.markdown-ai-thinking__trigger.is-interactive:hover {
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-secondary);
}

.markdown-ai-thinking__dot {
    flex-shrink: 0;
    width: 5px;
    height: 5px;
    margin-inline: 3.5px;
    border-radius: var(--radius-pill);
    background: var(--status-info);
    box-shadow: 0 0 0 2px var(--status-info-bg);
    animation: markdown-ai-thinking-pulse calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-thinking__icon {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: color-mix(in srgb, var(--status-danger) 72%, var(--text-muted));
    opacity: 0.8;
}

.markdown-ai-thinking__label {
    font-weight: var(--weight-medium);
}

.markdown-ai-thinking__chevron {
    flex-shrink: 0;
    width: 10px;
    height: 10px;
    opacity: 0.58;
    transition:
        transform var(--motion-base) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.markdown-ai-thinking__trigger.is-open .markdown-ai-thinking__chevron {
    opacity: 0.92;
    transform: rotate(180deg);
}

/* 零 border-left：纯 16px 左缩进与上方图标文字基线齐平，无任何左侧竖线或装饰色条 */
.markdown-ai-thinking__live-shell {
    padding: 2px 0 4px 16px;
}

.markdown-ai-thinking__live-viewport {
    max-height: 76px;
    overflow-y: auto;
    overflow-anchor: none;
    cursor: pointer;
    scrollbar-width: none;
}

.markdown-ai-thinking__live-viewport[data-fade-top] {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 26%, var(--text-main) 100%);
    mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 26%, var(--text-main) 100%);
}

.markdown-ai-thinking__live-viewport::-webkit-scrollbar {
    display: none;
}

.markdown-ai-thinking__live-text {
    margin: 0;
    color: color-mix(in srgb, var(--text-secondary) 78%, var(--text-muted));
    font-size: var(--text-xs);
    line-height: 1.56;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.markdown-ai-thinking__full {
    max-height: 220px;
    overflow-y: auto;
    padding: 3px 4px 6px 16px;
    color: color-mix(in srgb, var(--text-secondary) 76%, var(--text-muted));
    scrollbar-color: color-mix(in srgb, var(--text-main) 16%, transparent) transparent;
    scrollbar-width: thin;
    --markdown-font-size: var(--text-xs);
    --markdown-line-height: 1.62;
    --markdown-block-gap: 4px;
}

.markdown-ai-thinking__full :deep([data-markdown-display]),
.markdown-ai-thinking__full :deep(p),
.markdown-ai-thinking__full :deep(li) {
    color: color-mix(in srgb, var(--text-secondary) 76%, var(--text-muted));
}

@keyframes markdown-ai-thinking-pulse {
    0%, 100% {
        opacity: 1;
    }

    50% {
        opacity: 0.44;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-thinking__dot {
        animation: none;
    }

    .markdown-ai-thinking__trigger,
    .markdown-ai-thinking__chevron {
        transition: none;
    }
}
</style>
