<script setup lang="ts">
/** 稿纸底缘的 40px 松烟墨器物收起条（同名 .md）：4 种活态（待命 / 批注待改 / 生成中收起+微型停下 / 绿笔待收）。 */
import {computed} from "vue";

import {Tooltip} from "@notnotype/nb-ui/components";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = withDefaults(defineProps<{
    /** 本章未处理批注条数。 */
    comments?: number;
    /** 收起且未定完的改稿处数。 */
    pending?: number;
    /** 收起状态下是否正在流式生成。 */
    busy?: boolean;
    /** 生成中正在改第几处（从 1 起）。 */
    activeIndex?: number;
    /** 本轮改稿总处数。 */
    totalPlaces?: number;
    /** 待发队列条数。 */
    queued?: number;
    /** 全局开关快捷键文案。 */
    shortcut: string;
}>(), {comments: 0, pending: 0, busy: false, activeIndex: 1, totalPlaces: 0, queued: 0});

const emit = defineEmits<{
    (event: "open"): void;
    (event: "stop"): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

type DockKind = "idle" | "annotations" | "generating" | "diff";

const kind = computed<DockKind>(() => {
    if (props.busy) return "generating";
    if (props.pending > 0) return "diff";
    if (props.comments > 0) return "annotations";
    return "idle";
});

const commentsCount = computed(() => (props.comments > 99 ? "99+" : String(props.comments)));

const labelText = computed(() => {
    if (kind.value === "generating") {
        return props.totalPlaces > 1
            ? text("ai.dock.generatingAt", {current: Math.min(props.activeIndex, props.totalPlaces), total: props.totalPlaces})
            : text("ai.dock.generating");
    }
    return text("ai.dock.title");
});

const hintText = computed(() => {
    if (kind.value === "generating") return text("ai.dock.hintGenerating");
    if (kind.value === "diff") return text("ai.dock.hintDiff");
    if (kind.value === "annotations") return text("ai.dock.hintAnnotations");
    return text("ai.dock.hintIdle");
});

const chipText = computed(() => {
    if (kind.value === "generating") return props.queued > 0 ? text("ai.dock.queued", {count: props.queued}) : "";
    if (kind.value === "diff") return text("ai.dock.pendingDiff", {count: props.pending});
    if (kind.value === "annotations") return text("ai.dock.pendingAnnotations", {count: commentsCount.value});
    return "";
});

const ariaLabel = computed(() => {
    if (kind.value === "generating") return text("ai.dock.ariaGenerating");
    if (kind.value === "diff") return text("ai.handle.resume", {count: props.pending});
    if (kind.value === "annotations") return text("ai.handle.openComments", {count: props.comments});
    return text("ai.handle.open");
});
</script>

<template>
    <div
        class="markdown-ai-dock"
        :data-kind="kind"
        :data-has-comments="kind === 'annotations' ? '' : undefined"
        :data-pending="kind === 'diff' || kind === 'generating' ? '' : undefined"
        :data-busy="kind === 'generating' ? '' : undefined"
        data-inline-ai-dock-bar
    >
        <button
            type="button"
            class="markdown-ai-dock__main nb-ui-focus-ring"
            :aria-expanded="false"
            :aria-label="ariaLabel"
            :data-kind="kind"
            :data-has-comments="kind === 'annotations' ? '' : undefined"
            :data-pending="kind === 'diff' || kind === 'generating' ? '' : undefined"
            :data-busy="kind === 'generating' ? '' : undefined"
            data-inline-ai-dock
            @mousedown.prevent
            @click="emit('open')"
        >
            <span class="markdown-ai-dock__signet" :data-kind="kind" aria-hidden="true">
                <span class="i-lucide-sparkles markdown-ai-dock__signet-icon" />
            </span>
            <span class="markdown-ai-dock__copy">
                <span class="markdown-ai-dock__label">{{ labelText }}</span>
                <span class="markdown-ai-dock__hint">{{ hintText }}</span>
            </span>
            <span
                v-if="chipText !== ''"
                class="markdown-ai-dock__chip"
                :data-kind="kind"
                :data-inline-ai-dock-count="kind === 'annotations' ? commentsCount : undefined"
            >
                <span class="markdown-ai-dock__dot" :data-kind="kind" aria-hidden="true" />
                <span>{{ chipText }}</span>
            </span>
        </button>

        <Tooltip v-if="kind === 'generating'" :text="text('ai.dock.stopHint')" side="top">
            <button
                type="button"
                class="markdown-ai-dock__stop nb-ui-focus-ring"
                :aria-label="text('ai.stop')"
                data-inline-ai-dock-stop
                @mousedown.prevent
                @click.stop="emit('stop')"
            >
                <span class="i-lucide-square markdown-ai-dock__stop-icon" aria-hidden="true" />
                <span>{{ text("ai.stop") }}</span>
            </button>
        </Tooltip>

        <span class="markdown-ai-dock__divider" aria-hidden="true" />

        <button
            type="button"
            class="markdown-ai-dock__tail nb-ui-focus-ring"
            tabindex="-1"
            :aria-label="ariaLabel"
            @mousedown.prevent
            @click="emit('open')"
        >
            <span v-if="kind !== 'generating' && props.shortcut !== ''" class="markdown-ai-dock__keycap">{{ props.shortcut }}</span>
            <span class="markdown-ai-dock__chevron" aria-hidden="true">
                <span class="i-lucide-chevron-up" />
            </span>
        </button>
    </div>
</template>

<style scoped>
/*
 * R7 甲席松烟墨器物收起条：40px 高度、零字面颜色、亮暗分档。
 * 亮态：深松烟墨漆器底 + 反白字；暗态：微抬温润深石墨渐变底 + 淡暖微边，不融进暗底。
 */
.markdown-ai-dock {
    --dock-bg: color-mix(in srgb, var(--text-main) 93%, var(--accent-main) 7%);
    --dock-fg: var(--text-inverse);
    --dock-muted: color-mix(in srgb, var(--text-inverse) 70%, transparent);
    --dock-divider: color-mix(in srgb, var(--text-inverse) 18%, transparent);
    --dock-bevel-top: color-mix(in srgb, var(--text-inverse) 20%, transparent);
    --dock-bevel-top-hover: color-mix(in srgb, var(--text-inverse) 26%, transparent);
    --dock-bevel-bottom: color-mix(in srgb, var(--shadow-color) 36%, transparent);
    --dock-signet-bevel: color-mix(in srgb, var(--text-inverse) 34%, transparent);
    --dock-keycap-bg: color-mix(in srgb, var(--text-inverse) 10%, transparent);
    --dock-keycap-fg: color-mix(in srgb, var(--text-inverse) 82%, transparent);
    --dock-keycap-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-inverse) 14%, transparent),
        inset 0 -1px 0 color-mix(in srgb, var(--shadow-color) 30%, transparent);
    --dock-signet-fg: var(--text-inverse);
    --dock-chip-diff-bg: color-mix(in srgb, var(--status-success) 28%, transparent);
    --dock-chip-diff-fg: color-mix(in srgb, var(--status-success) 42%, var(--text-inverse));
    --dock-chip-annot-bg: color-mix(in srgb, var(--status-warning-accent) 30%, transparent);
    --dock-chip-annot-fg: color-mix(in srgb, var(--status-warning-accent) 44%, var(--text-inverse));
    --dock-chip-run-bg: color-mix(in srgb, var(--status-info) 26%, transparent);
    --dock-chip-run-fg: color-mix(in srgb, var(--status-info) 40%, var(--text-inverse));
    --dock-stop-bg: color-mix(in srgb, var(--status-danger) 28%, transparent);
    --dock-stop-fg: color-mix(in srgb, var(--status-danger) 38%, var(--text-inverse));
    --dock-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 26%, transparent),
        inset 0 1px 0 var(--dock-bevel-top),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 6px 16px -3px color-mix(in srgb, var(--shadow-color) 24%, transparent),
        0 18px 38px -8px color-mix(in srgb, var(--shadow-color) 28%, transparent);
    --dock-shadow-hover:
        0 0 0 1px color-mix(in srgb, var(--accent-main) 68%, var(--text-main)),
        inset 0 1px 0 var(--dock-bevel-top-hover),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 8px 20px -3px color-mix(in srgb, var(--accent-main) 28%, color-mix(in srgb, var(--shadow-color) 24%, transparent)),
        0 22px 44px -8px color-mix(in srgb, var(--shadow-color) 32%, transparent);

    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    height: 40px;
    padding: 4px 7px 4px 5px;
    border-radius: var(--radius-panel);
    background: var(--dock-bg);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    box-shadow: var(--dock-shadow);
    color: var(--dock-fg);
    font-family: var(--font-ui);
    user-select: none;
    transition:
        transform var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-base) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .markdown-ai-dock {
    --dock-bg: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-hover) 86%, var(--text-main) 14%),
        color-mix(in srgb, var(--bg-input) 92%, var(--text-main) 8%)
    );
    --dock-fg: var(--text-main);
    --dock-muted: var(--text-secondary);
    --dock-divider: color-mix(in srgb, var(--text-main) 18%, transparent);
    --dock-bevel-top: color-mix(in srgb, var(--text-main) 18%, transparent);
    --dock-bevel-top-hover: color-mix(in srgb, var(--text-main) 24%, transparent);
    --dock-bevel-bottom: color-mix(in srgb, var(--shadow-color) 48%, transparent);
    --dock-signet-bevel: color-mix(in srgb, var(--text-main) 30%, transparent);
    --dock-keycap-bg: color-mix(in srgb, var(--bg-main) 54%, var(--bg-input));
    --dock-keycap-fg: var(--text-main);
    --dock-keycap-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 12%, transparent),
        inset 0 -1px 0 color-mix(in srgb, var(--shadow-color) 44%, transparent);
    --dock-signet-fg: var(--text-inverse);
    --dock-chip-diff-bg: color-mix(in srgb, var(--status-success) 18%, transparent);
    --dock-chip-diff-fg: color-mix(in srgb, var(--status-success) 76%, var(--text-main));
    --dock-chip-annot-bg: color-mix(in srgb, var(--status-warning-accent) 18%, transparent);
    --dock-chip-annot-fg: color-mix(in srgb, var(--status-warning-accent) 76%, var(--text-main));
    --dock-chip-run-bg: color-mix(in srgb, var(--status-info) 18%, transparent);
    --dock-chip-run-fg: color-mix(in srgb, var(--status-info) 76%, var(--text-main));
    --dock-stop-bg: color-mix(in srgb, var(--status-danger) 18%, transparent);
    --dock-stop-fg: color-mix(in srgb, var(--status-danger) 76%, var(--text-main));
    --dock-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 24%, var(--border-strong)),
        inset 0 1px 0 var(--dock-bevel-top),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 8px 22px -4px color-mix(in srgb, var(--shadow-color) 56%, transparent),
        0 20px 44px -10px color-mix(in srgb, var(--shadow-color) 66%, transparent);
    --dock-shadow-hover:
        0 0 0 1px color-mix(in srgb, var(--accent-main) 64%, var(--text-main)),
        inset 0 1px 0 var(--dock-bevel-top-hover),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 10px 26px -4px color-mix(in srgb, var(--accent-main) 24%, color-mix(in srgb, var(--shadow-color) 58%, transparent)),
        0 24px 48px -10px color-mix(in srgb, var(--shadow-color) 70%, transparent);
}

.markdown-ai-dock:hover {
    transform: translateY(-2px);
    box-shadow: var(--dock-shadow-hover);
}

.markdown-ai-dock:active {
    transform: translateY(0) scale(0.992);
}

.markdown-ai-dock__main {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 9px;
    height: 100%;
    padding: 0;
    border-radius: var(--radius-button-md);
    color: inherit;
    cursor: pointer;
    text-align: left;
}

.markdown-ai-dock__signet {
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 29px;
    height: 29px;
    border-radius: var(--radius-button-md);
    background: linear-gradient(155deg, color-mix(in srgb, var(--accent-main) 78%, var(--text-inverse)), var(--accent-main));
    box-shadow:
        inset 0 1px 0 var(--dock-signet-bevel),
        0 2px 6px color-mix(in srgb, var(--accent-main) 34%, transparent);
    color: var(--dock-signet-fg);
}

.markdown-ai-dock__signet::after {
    position: absolute;
    inset: -3px;
    border: 1.5px solid color-mix(in srgb, var(--accent-main) 46%, transparent);
    border-radius: var(--radius-menu);
    content: "";
    opacity: 0;
    pointer-events: none;
    animation: markdown-ai-dock-breathe calc(var(--motion-layout) * 7) var(--ease-loop) infinite;
}

.markdown-ai-dock__signet[data-kind="diff"] {
    background: linear-gradient(155deg, color-mix(in srgb, var(--status-success) 76%, var(--text-inverse)), var(--status-success));
    box-shadow:
        inset 0 1px 0 var(--dock-signet-bevel),
        0 2px 6px color-mix(in srgb, var(--status-success) 38%, transparent);
}

.markdown-ai-dock__signet[data-kind="diff"]::after {
    border-color: color-mix(in srgb, var(--status-success) 54%, transparent);
}

.markdown-ai-dock__signet[data-kind="annotations"] {
    background: linear-gradient(155deg, color-mix(in srgb, var(--status-warning-accent) 78%, var(--text-inverse)), var(--status-warning));
    box-shadow:
        inset 0 1px 0 var(--dock-signet-bevel),
        0 2px 6px color-mix(in srgb, var(--status-warning) 36%, transparent);
}

.markdown-ai-dock__signet[data-kind="annotations"]::after {
    border-color: color-mix(in srgb, var(--status-warning-accent) 52%, transparent);
}

.markdown-ai-dock__signet[data-kind="generating"] {
    background: linear-gradient(155deg, color-mix(in srgb, var(--status-info) 78%, var(--text-inverse)), var(--status-info));
    box-shadow:
        inset 0 1px 0 var(--dock-signet-bevel),
        0 2px 8px color-mix(in srgb, var(--status-info) 44%, transparent);
}

.markdown-ai-dock__signet[data-kind="generating"]::after {
    border-color: color-mix(in srgb, var(--status-info) 72%, transparent);
    animation: markdown-ai-dock-breathe-fast calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-dock__signet-icon {
    width: 14px;
    height: 14px;
}

.markdown-ai-dock__copy {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 8px;
    padding-inline-end: 2px;
}

.markdown-ai-dock__label {
    color: var(--dock-fg);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
}

.markdown-ai-dock__hint {
    overflow: hidden;
    color: var(--dock-muted);
    font-size: var(--text-xs);
    line-height: 1;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-dock__chip {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
}

.markdown-ai-dock__chip[data-kind="diff"] {
    background: var(--dock-chip-diff-bg);
    color: var(--dock-chip-diff-fg);
}

.markdown-ai-dock__chip[data-kind="annotations"] {
    background: var(--dock-chip-annot-bg);
    color: var(--dock-chip-annot-fg);
}

.markdown-ai-dock__chip[data-kind="generating"] {
    background: var(--dock-chip-run-bg);
    color: var(--dock-chip-run-fg);
}

.markdown-ai-dock__dot {
    flex-shrink: 0;
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: currentColor;
}

.markdown-ai-dock__dot[data-kind="generating"] {
    animation: markdown-ai-dock-orb calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.markdown-ai-dock__stop {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: var(--dock-stop-bg);
    color: var(--dock-stop-fg);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        filter var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.markdown-ai-dock__stop:hover {
    filter: brightness(1.12);
}

.markdown-ai-dock__stop:active {
    transform: scale(0.96);
}

.markdown-ai-dock__stop-icon {
    width: 8px;
    height: 8px;
}

.markdown-ai-dock__divider {
    flex-shrink: 0;
    width: 1px;
    height: 15px;
    background: var(--dock-divider);
}

.markdown-ai-dock__tail {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    padding: 0 2px 0 1px;
    border-radius: var(--radius-tag);
    color: var(--dock-muted);
    cursor: pointer;
}

.markdown-ai-dock__keycap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 20px;
    padding: 0 6px;
    border: 1px solid var(--dock-divider);
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--dock-keycap-bg);
    box-shadow: var(--dock-keycap-shadow);
    color: var(--dock-keycap-fg);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1;
}

.markdown-ai-dock__chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-tag);
    color: var(--dock-muted);
    font-size: var(--text-sm);
    transition:
        transform var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-dock:hover .markdown-ai-dock__chevron {
    background-color: color-mix(in srgb, var(--dock-fg) 12%, transparent);
    color: var(--dock-fg);
    transform: translateY(-1.5px);
}

@container (max-width: 540px) {
    .markdown-ai-dock__hint {
        display: none;
    }
}

@keyframes markdown-ai-dock-breathe {
    0%, 100% {
        opacity: 0.16;
        transform: scale(1);
    }

    50% {
        opacity: 0.6;
        transform: scale(1.06);
    }
}

@keyframes markdown-ai-dock-breathe-fast {
    0%, 100% {
        opacity: 0.24;
        transform: scale(1);
    }

    50% {
        opacity: 0.86;
        transform: scale(1.08);
    }
}

@keyframes markdown-ai-dock-orb {
    0%, 100% {
        opacity: 1;
    }

    50% {
        opacity: 0.45;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-dock,
    .markdown-ai-dock__chevron,
    .markdown-ai-dock__stop {
        transition: none;
    }

    .markdown-ai-dock:hover,
    .markdown-ai-dock:active,
    .markdown-ai-dock:hover .markdown-ai-dock__chevron {
        transform: none;
    }

    .markdown-ai-dock__signet::after,
    .markdown-ai-dock__dot[data-kind="generating"] {
        animation: none;
    }
}
</style>
