<script setup lang="ts">
/** 稿纸底缘的 38px 温润亚麻纸镇收起条（乙·暖陶宣纸，同名 .md）：4 种活态（待命赤陶朱批 / 批注待改 / 生成中收起+微型停下 / 改稿待收）。 */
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
                <span v-if="kind === 'idle'" class="markdown-ai-dock__hint">{{ hintText }}</span>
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
 * 稿纸底缘 38px 温润宣纸镇收起条（乙·暖陶宣纸，零字面颜色、零字面时长、亮暗分档）：
 * 亮态：清朗通透象牙宣纸底（贴近展开轻舱明度，暖而不灰）+ 清亮赤陶朱批浅晕瓷印 + 暖纸柔影；
 * 暗态：温润深陶褐抬升玉匣 + 珊瑚朱浅晕瓷印 + 柔暖微边，稳稳浮于暗稿纸之上。
 */
.markdown-ai-dock {
    --dock-bg: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-panel) 94%, var(--bg-subtle)),
        color-mix(in srgb, var(--bg-sidebar) 62%, var(--bg-panel))
    );
    --dock-fg: var(--text-main);
    --dock-muted: var(--text-muted);
    --dock-divider: color-mix(in srgb, var(--shadow-color) 11%, transparent);
    --dock-bevel-top: color-mix(in srgb, var(--bg-input) 96%, transparent);
    --dock-bevel-bottom: color-mix(in srgb, var(--shadow-color) 6%, transparent);
    --dock-keycap-bg: color-mix(in srgb, var(--bg-subtle) 64%, var(--bg-panel));
    --dock-keycap-border: color-mix(in srgb, var(--shadow-color) 13%, transparent);
    --dock-keycap-fg: var(--text-muted);

    /* 四活态浅晕瓷印（亮态混入纸面底色保清透，待命赤陶朱批呼应正文朱批，批注/生成/待收分别走琥珀/青/翡翠） */
    --dock-signet-bg: color-mix(in srgb, var(--status-danger) 10%, var(--bg-panel));
    --dock-signet-ring: color-mix(in srgb, var(--status-danger) 20%, transparent);
    --dock-signet-fg: color-mix(in srgb, var(--status-danger) 94%, var(--text-main));
    --dock-signet-diff-bg: color-mix(in srgb, var(--status-success) 11%, var(--bg-panel));
    --dock-signet-diff-ring: color-mix(in srgb, var(--status-success) 22%, transparent);
    --dock-signet-annot-bg: color-mix(in srgb, var(--status-warning) 11%, var(--bg-panel));
    --dock-signet-annot-ring: color-mix(in srgb, var(--status-warning) 24%, transparent);
    --dock-signet-run-bg: color-mix(in srgb, var(--status-info) 11%, var(--bg-panel));
    --dock-signet-run-ring: color-mix(in srgb, var(--status-info) 24%, transparent);

    --dock-chip-diff-bg: var(--status-success-bg);
    --dock-chip-diff-fg: var(--status-success);
    --dock-chip-annot-bg: var(--status-warning-bg);
    --dock-chip-annot-fg: var(--status-warning);
    --dock-chip-run-bg: var(--status-info-bg);
    --dock-chip-run-fg: var(--status-info);
    --dock-stop-bg: color-mix(in srgb, var(--status-danger) 12%, var(--bg-panel));
    --dock-stop-hover-bg: color-mix(in srgb, var(--status-danger) 20%, var(--bg-panel));
    --dock-stop-fg: color-mix(in srgb, var(--status-danger) 90%, var(--text-main));

    --dock-shadow:
        0 0 0 1px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        inset 0 1px 0 var(--dock-bevel-top),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 12px 26px -8px color-mix(in srgb, var(--shadow-color) 13%, transparent);
    --dock-shadow-hover:
        0 0 0 1px color-mix(in srgb, var(--status-danger) 28%, color-mix(in srgb, var(--shadow-color) 14%, transparent)),
        inset 0 1px 0 var(--bg-input),
        0 4px 10px -2px color-mix(in srgb, var(--shadow-color) 10%, transparent),
        0 16px 32px -8px color-mix(in srgb, var(--shadow-color) 17%, transparent);

    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    height: 38px;
    padding: 4px 7px 4px 5px;
    border-radius: var(--radius-panel);
    background: var(--dock-bg);
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow: var(--dock-shadow);
    color: var(--dock-fg);
    font-family: var(--font-ui);
    user-select: none;
    will-change: transform;
    transition:
        transform var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-base) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .markdown-ai-dock {
    --dock-bg: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-hover) 92%, var(--status-danger) 8%),
        color-mix(in srgb, var(--bg-input) 94%, var(--status-danger) 6%)
    );
    --dock-divider: color-mix(in srgb, var(--text-main) 14%, transparent);
    --dock-bevel-top: color-mix(in srgb, var(--text-main) 14%, transparent);
    --dock-bevel-bottom: color-mix(in srgb, var(--shadow-color) 42%, transparent);
    --dock-keycap-bg: color-mix(in srgb, var(--bg-main) 46%, transparent);
    --dock-keycap-border: color-mix(in srgb, var(--status-danger) 18%, color-mix(in srgb, var(--text-main) 12%, transparent));
    --dock-keycap-fg: var(--text-secondary);
    --dock-signet-bg: color-mix(in srgb, var(--status-danger) 19%, var(--bg-input));
    --dock-signet-ring: color-mix(in srgb, var(--status-danger) 36%, transparent);
    --dock-signet-fg: color-mix(in srgb, var(--status-danger) 88%, var(--text-main));
    --dock-signet-diff-bg: color-mix(in srgb, var(--status-success) 18%, var(--bg-input));
    --dock-signet-diff-ring: color-mix(in srgb, var(--status-success) 32%, transparent);
    --dock-signet-annot-bg: color-mix(in srgb, var(--status-warning) 19%, var(--bg-input));
    --dock-signet-annot-ring: color-mix(in srgb, var(--status-warning) 34%, transparent);
    --dock-signet-run-bg: color-mix(in srgb, var(--status-info) 19%, var(--bg-input));
    --dock-signet-run-ring: color-mix(in srgb, var(--status-info) 34%, transparent);
    --dock-stop-bg: color-mix(in srgb, var(--status-danger) 20%, transparent);
    --dock-stop-hover-bg: color-mix(in srgb, var(--status-danger) 30%, transparent);
    --dock-stop-fg: color-mix(in srgb, var(--status-danger) 88%, var(--text-main));
    --dock-shadow:
        0 0 0 1px color-mix(in srgb, var(--status-danger) 24%, color-mix(in srgb, var(--text-main) 12%, transparent)),
        inset 0 1px 0 var(--dock-bevel-top),
        inset 0 -1px 0 var(--dock-bevel-bottom),
        0 8px 22px -4px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        0 20px 42px -10px color-mix(in srgb, var(--shadow-color) 62%, transparent);
    --dock-shadow-hover:
        0 0 0 1px color-mix(in srgb, var(--status-danger) 40%, color-mix(in srgb, var(--text-main) 14%, transparent)),
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 18%, transparent),
        0 10px 26px -4px color-mix(in srgb, var(--shadow-color) 58%, transparent),
        0 24px 48px -10px color-mix(in srgb, var(--shadow-color) 68%, transparent);
}

.markdown-ai-dock:hover {
    transform: translateY(-1.5px);
    box-shadow: var(--dock-shadow-hover);
}

.markdown-ai-dock:active {
    transform: translateY(0) scale(0.992);
}

.markdown-ai-dock__main {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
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
    width: 28px;
    height: 28px;
    border-radius: var(--radius-button-md);
    background: var(--dock-signet-bg);
    box-shadow: inset 0 0 0 1px var(--dock-signet-ring);
    color: var(--dock-signet-fg);
}

/* 仅 generating 态开呼吸环，其余三态保持静止，不作无意义常驻装饰。 */
.markdown-ai-dock__signet[data-kind="diff"] {
    background: var(--dock-signet-diff-bg);
    box-shadow: inset 0 0 0 1px var(--dock-signet-diff-ring);
    color: var(--status-success);
}

.markdown-ai-dock__signet[data-kind="annotations"] {
    background: var(--dock-signet-annot-bg);
    box-shadow: inset 0 0 0 1px var(--dock-signet-annot-ring);
    color: var(--status-warning);
}

.markdown-ai-dock__signet[data-kind="generating"] {
    background: var(--dock-signet-run-bg);
    box-shadow: inset 0 0 0 1px var(--dock-signet-run-ring);
    color: var(--status-info);
}

.markdown-ai-dock__signet[data-kind="generating"]::after {
    position: absolute;
    inset: -2px;
    border: 1px solid color-mix(in srgb, var(--status-info) 52%, transparent);
    border-radius: calc(var(--radius-button-md) + 2px);
    content: "";
    pointer-events: none;
    animation: markdown-ai-dock-breathe-fast calc(var(--motion-layout) * 3.5) var(--ease-loop) infinite;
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
        background-color var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.markdown-ai-dock__stop:hover {
    background: var(--dock-stop-hover-bg);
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
    height: 14px;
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
    border: 1px solid var(--dock-keycap-border);
    border-radius: calc(var(--radius-inline) + 2px);
    background: var(--dock-keycap-bg);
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
    background-color: color-mix(in srgb, var(--dock-fg) 8%, transparent);
    color: var(--dock-fg);
    transform: translateY(-1.5px);
}

@container (max-width: 540px) {
    .markdown-ai-dock__hint {
        display: none;
    }
}

@keyframes markdown-ai-dock-breathe-fast {
    0%, 100% {
        opacity: 0.24;
        transform: scale(1);
    }

    50% {
        opacity: 0.82;
        transform: scale(1.06);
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

    .markdown-ai-dock__signet[data-kind="generating"]::after,
    .markdown-ai-dock__dot[data-kind="generating"] {
        animation: none;
    }
}
</style>
