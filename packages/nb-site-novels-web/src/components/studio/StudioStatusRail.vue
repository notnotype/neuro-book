<script setup lang="ts">
import {Badge, Button, Spinner} from "@notnotype/nb-ui/components";
import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import {computed} from "vue";

import {useNovelsText} from "../../text";
import type {StudioRailState} from "./studio-model";

const props = defineProps<{
    state: StudioRailState;
    /** 没有章节（或章节还没加载出来）时只显示一句空话，七个状态都不适用。 */
    hasDraft: boolean;
    compact: boolean;
    /** 目录收起的专注态：状态轨与稿面同步从 720 加宽到 760。 */
    focus: boolean;
    volumeTitle: string;
    /** 已发布 / 草稿 / 有未发布改动 加版本号，页面按章节状态拼好。 */
    statusText: string;
    wordCount: number;
    codePointCount: number;
    showLimit: boolean;
    overLimit: boolean;
    commentCount: number;
    /** 最近一次保存的时刻（HH:mm）；空则只说“已保存”。 */
    savedLabel: string;
    /** `error` 状态下给作者看的原因；空则用通用的“保存失败”。 */
    message: string;
    /** `error` 是否能重试（批注标签格式错误只能改稿，不能重试）。 */
    retryable: boolean;
    /** 编辑器报告的一句提示（图片被拦），占右侧槽位几秒。 */
    notice: string;
    readonlyReason: string;
}>();

const emit = defineEmits<{
    (event: "load-remote"): void;
    (event: "overwrite-remote"): void;
    (event: "retry"): void;
    (event: "dismiss"): void;
    (event: "open-settings"): void;
}>();

const t = useNovelsText();

const danger = computed(
    () => props.state === "readonly" || props.state === "conflict" || props.state === "error" || props.state === "unwritable",
);
const btnSize = computed(() => (props.compact ? "touch" : "xs"));
const mode = computed<"readonly" | "conflict" | "empty" | "normal">(() => {
    if (props.state === "readonly") return "readonly";
    if (props.state === "conflict") return "conflict";
    return props.hasDraft ? "normal" : "empty";
});
const limitText = computed(
    () => `${props.codePointCount.toLocaleString("zh-CN")} / ${NOVELS_LIMITS.chapterContentMax.toLocaleString("zh-CN")}`,
);
/** 贴图提示只在没有更要紧的事时占槽位：保存失败与写不出的文字和“重试”不能被它盖住。 */
const showNotice = computed(() => props.notice !== "" && (props.state === "saved" || props.state === "dirty"));
/** 右侧槽位当前显示什么；槽位自己原位淡入淡出。 */
const slotKey = computed(() => (showNotice.value ? "notice" : props.state));
const dotClass = computed(() => {
    if (props.state === "dirty" || props.state === "saving") return "ssr__dot--warning";
    return "ssr__dot--neutral";
});
</script>

<template>
    <div
        class="ssr"
        :class="{'ssr--danger': danger, 'ssr--compact': compact, 'ssr--focus': focus}"
        :role="danger ? 'alert' : 'status'"
        aria-live="polite"
        :data-state="state"
        data-studio-status-rail
    >
        <Transition name="ssr-fade" mode="out-in">
            <div v-if="mode === 'readonly'" key="readonly" class="ssr__row">
                <div class="ssr__left">
                    <span class="i-lucide-lock ssr__icon ssr__icon--danger" aria-hidden="true" />
                    <span class="ssr__strong">{{ t("studio.rail.readonly") }}</span>
                    <span class="ssr__muted">{{ readonlyReason }}</span>
                </div>
                <div class="ssr__right">
                    <Button variant="ghost" :size="btnSize" focus-ring="inset" @click="emit('open-settings')">
                        {{ t("studio.rail.openSettings") }}
                    </Button>
                </div>
            </div>

            <div v-else-if="mode === 'conflict'" key="conflict" class="ssr__row">
                <div class="ssr__left">
                    <span class="i-lucide-circle-alert ssr__icon ssr__icon--danger" aria-hidden="true" />
                    <span class="ssr__strong">{{ compact ? t("studio.rail.conflictShort") : t("studio.rail.conflict") }}</span>
                </div>
                <div class="ssr__right">
                    <Button
                        variant="secondary"
                        :size="btnSize"
                        focus-ring="inset"
                        :aria-label="t('studio.loadRemoteDraft')"
                        data-studio-load-remote
                        data-conflict-reload
                        @click="emit('load-remote')"
                    >
                        {{ compact ? t("studio.rail.loadShort") : t("studio.rail.load") }}
                    </Button>
                    <Button
                        variant="danger"
                        :size="btnSize"
                        focus-ring="inset"
                        :aria-label="t('studio.overwriteRemoteDraft')"
                        data-studio-overwrite-remote
                        @click="emit('overwrite-remote')"
                    >
                        {{ compact ? t("studio.rail.overwriteShort") : t("studio.rail.overwrite") }}
                    </Button>
                </div>
            </div>

            <div v-else-if="mode === 'empty'" key="empty" class="ssr__row">
                <div class="ssr__left">
                    <span class="ssr__muted">{{ t("studio.rail.noChapter") }}</span>
                </div>
            </div>

            <div v-else key="normal" class="ssr__row">
                <div class="ssr__left">
                    <span class="ssr__dot" :class="dotClass" aria-hidden="true" />
                    <template v-if="!compact">
                        <span class="ssr__meta">{{ volumeTitle }}</span>
                        <span class="ssr__sep" aria-hidden="true">·</span>
                    </template>
                    <span class="ssr__meta">{{ statusText }}</span>
                    <span class="ssr__sep" aria-hidden="true">·</span>
                    <span class="ssr__meta ssr__num">
                        <span data-studio-word-count>{{ wordCount.toLocaleString("zh-CN") }}</span>
                        {{ t("studio.rail.wordUnit") }}
                    </span>
                    <Badge
                        v-if="showLimit"
                        :tone="overLimit ? 'danger' : 'warning'"
                        variant="soft"
                        size="sm"
                        class="ssr__num"
                        data-studio-limit-badge
                    >
                        {{ limitText }}
                    </Badge>
                    <span
                        v-if="commentCount > 0"
                        class="ssr__chip ssr__num"
                        :title="t('studio.rail.comments', {count: commentCount})"
                        :aria-label="t('studio.rail.comments', {count: commentCount})"
                    >
                        <span class="i-lucide-lock ssr__chip-icon" aria-hidden="true" />
                        <span data-studio-note-count>{{ commentCount }}</span>
                    </span>
                </div>

                <div class="ssr__right ssr__slot" data-studio-save-stamp>
                    <Transition name="ssr-fade" mode="out-in">
                        <span v-if="showNotice" :key="slotKey" class="ssr__danger-text" data-studio-paste-notice>{{ notice }}</span>
                        <span v-else-if="state === 'saving'" :key="slotKey" class="ssr__item">
                            <Spinner size="sm" :label="t('studio.rail.saving')" />
                            <span class="ssr__meta">{{ t("studio.rail.saving") }}</span>
                        </span>
                        <span v-else-if="state === 'dirty'" :key="slotKey" class="ssr__item">
                            <span class="ssr__dot ssr__dot--warning" aria-hidden="true" />
                            <span class="ssr__meta">{{ t("studio.rail.dirty") }}</span>
                        </span>
                        <span v-else-if="state === 'error'" :key="slotKey" class="ssr__item">
                            <span class="i-lucide-circle-alert ssr__icon ssr__icon--danger" aria-hidden="true" />
                            <span class="ssr__danger-text ssr__message" :title="message">{{ message || t("studio.rail.error") }}</span>
                            <Button
                                v-if="retryable"
                                variant="ghost"
                                :size="btnSize"
                                focus-ring="inset"
                                data-studio-save-retry
                                @click="emit('retry')"
                            >
                                {{ t("common.retry") }}
                            </Button>
                            <Button v-else variant="ghost" :size="btnSize" focus-ring="inset" data-studio-rail-dismiss @click="emit('dismiss')">
                                {{ t("studio.rail.dismiss") }}
                            </Button>
                        </span>
                        <span v-else-if="state === 'unwritable'" :key="slotKey" class="ssr__item">
                            <span class="i-lucide-triangle-alert ssr__icon ssr__icon--danger" aria-hidden="true" />
                            <span class="ssr__danger-text">{{ t("studio.rail.unwritable") }}</span>
                        </span>
                        <span v-else :key="slotKey" class="ssr__muted ssr__num">
                            {{ savedLabel ? t("studio.rail.saved", {time: savedLabel}) : t("common.saved") }}
                        </span>
                    </Transition>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
/* 常驻定高：桌面 44px，手机 52px；七个状态在原位切换，纵向位移为 0。直接落在页面底色上，只在需要处理时才有底。 */
.ssr {
    display: flex;
    align-items: center;
    height: 44px;
    flex-shrink: 0;
    padding: 0 var(--space-6);
    user-select: none;
}

.ssr__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    width: min(720px, 100%);
    min-width: 0;
    margin-inline: auto;
    padding: var(--space-2) 0;
    transition: width var(--motion-layout) var(--ease-layout);
}

.ssr--focus .ssr__row {
    width: min(760px, 100%);
}

/* 危险态的底色画在伪元素上，向两侧外扩：不改行的内边距，左侧文字在状态切换时不横移。 */
.ssr__row {
    position: relative;
    isolation: isolate;
}

.ssr__row::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline: calc(var(--space-4) * -1);
    z-index: -1;
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--status-danger-bg) 62%, var(--page-surface, var(--bg-panel)));
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ssr--danger .ssr__row::before {
    opacity: 1;
}

.ssr__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    overflow: hidden;
}

.ssr__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    flex-shrink: 0;
}

.ssr__slot {
    min-width: 128px;
}

.ssr__item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.ssr__icon {
    font-size: var(--text-sm);
    flex-shrink: 0;
}

.ssr__icon--danger {
    color: var(--status-danger);
}

.ssr__strong {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
}

.ssr__meta {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.ssr__muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ssr__danger-text {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--status-danger);
    white-space: nowrap;
}

.ssr__message {
    max-width: 22ch;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ssr__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
    flex-shrink: 0;
}

.ssr__num {
    font-variant-numeric: tabular-nums;
}

.ssr__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ssr__dot--warning {
    background-color: var(--status-warning);
}

.ssr__dot--neutral {
    background-color: var(--text-muted);
    opacity: 0.6;
}

.ssr__chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.ssr__chip-icon {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ssr--compact {
    height: 52px;
    padding: 0 var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    background-color: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 48%, var(--bg-main));
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ssr--compact.ssr--danger {
    background-color: color-mix(in srgb, var(--status-danger-bg) 56%, var(--page-surface, var(--bg-panel)));
}

.ssr--compact .ssr__row {
    width: 100%;
    gap: var(--space-2);
    padding: 0;
}

.ssr--compact .ssr__row::before {
    display: none;
}

.ssr--compact .ssr__left {
    gap: var(--space-2);
}

.ssr--compact .ssr__slot {
    min-width: auto;
}

.ssr-fade-enter-active,
.ssr-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ssr-fade-enter-from,
.ssr-fade-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .ssr__row,
    .ssr__row::before,
    .ssr__dot,
    .ssr--compact,
    .ssr-fade-enter-active,
    .ssr-fade-leave-active {
        transition-duration: 0.01ms;
    }
}
</style>
