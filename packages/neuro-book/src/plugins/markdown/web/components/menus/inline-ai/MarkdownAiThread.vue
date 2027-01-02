<script setup lang="ts">
/**
 * 统一多轮轻对话流（同名 .md）：
 * - 透明同宣纸底（彻底消除通栏灰条与重复标题栏），共享 14px/10px 网格；
 * - 严格遵守全站「双气泡同在左侧」铁律：用户消息泡左对齐（PromptTextView）→ 内联 MarkdownAiThinking → 直接落于宣纸面的 MarkdownDisplay 回答或改稿回执；
 * - `useStreamScroll` 智能跟底，滚离顶部时启用 18px 顶部柔渐隐遮罩。
 */
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {PromptTextView} from "@notnotype/nb-markdown/prompt";
import {Tooltip} from "@notnotype/nb-ui/components";
import {useStreamScroll} from "@notnotype/nb-ui/composables";
import {nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import type {InlineSaid} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiThinking from "./MarkdownAiThinking.vue";

const props = withDefaults(defineProps<{
    items: readonly InlineSaid[];
    runStartedAt?: number | null;
    compact?: boolean;
}>(), {
    runStartedAt: null,
    compact: false,
});

const text = usePluginText<typeof zhCN>("nbook.markdown");

const scrollerRef = useTemplateRef<HTMLElement>("scroller");
const contentRef = useTemplateRef<HTMLElement>("content");
const fadeTop = ref(false);

const stream = useStreamScroll({
    scroller: scrollerRef,
    content: contentRef,
    onNearTop: () => undefined,
});

function updateFadeTop(): void {
    const el = scrollerRef.value;
    fadeTop.value = el !== null && el.scrollTop > 2;
}

onMounted(async () => {
    await nextTick();
    stream.scrollToLatest();
    updateFadeTop();
});

// 新发出轮次时主动回到最底，确保最新提问与思考立即可见。
watch(() => props.items.length, (now, before) => {
    if (now > (before ?? 0)) {
        void nextTick(() => {
            stream.scrollToLatest();
            updateFadeTop();
        });
    }
});

// 流式输出内容增长且仍处于跟随态时顺滑贴底。
watch(
    () => {
        const last = props.items.at(-1);
        return last === undefined ? "" : `${last.id}:${last.reply?.length ?? 0}:${last.thinking?.length ?? 0}`;
    },
    () => {
        if (stream.following.value) {
            void nextTick(() => {
                stream.scrollToLatest();
                updateFadeTop();
            });
        }
    },
    {flush: "post"},
);

const copiedId = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
    if (copiedTimer !== null) clearTimeout(copiedTimer);
});

const askedOf = (item: InlineSaid): string =>
    item.text.trim()
    || text(item.task === "chat" ? "ai.mode.chat.label" : item.task === "continue" || item.task === "bridge" || item.task === "beat" ? "ai.byPlanInsert" : "ai.talk.plain");

const quoteOf = (item: InlineSaid): string =>
    item.places.filter(({quote}) => quote.trim() !== "").map(({quote}) => `“${quote}”`).join(" ");

const editedPlacesOf = (item: InlineSaid): readonly InlineSaid["places"][number][] =>
    item.places.filter((place) => place.text !== null && place.text.trim() !== "");

const editedTextOf = (item: InlineSaid): string =>
    editedPlacesOf(item).map((place) => place.text!.trim()).join("\n\n");

const replyTextOf = (item: InlineSaid): string => item.reply?.trim() ?? "";

const isOutputReady = (item: InlineSaid): boolean =>
    item.state !== "writing" || replyTextOf(item) !== "" || editedPlacesOf(item).length > 0;

const taskLabelOf = (task: InlineSaid["task"]): string => {
    if (task === "beat") return text("ai.mode.continue.label");
    return text(`ai.mode.${task}.label`);
};

const statusNoteOf = (item: InlineSaid): string => {
    if (item.state === "stopped") return text("ai.talk.stopped");
    if (item.state === "failed") return text("ai.talk.failed");
    return "";
};

const receiptPreviewOf = (item: InlineSaid): string => {
    const first = editedPlacesOf(item)[0]?.text?.replace(/\s+/gu, " ").trim() ?? "";
    const chars = [...first];
    return chars.length <= 42 ? first : `${chars.slice(0, 41).join("")}…`;
};

async function copyText(id: string, body: string): Promise<void> {
    if (body === "") return;
    try {
        await navigator.clipboard?.writeText(body);
    } catch {
        // 剪贴板不可用时静默降级。
    }
    copiedId.value = id;
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
        copiedId.value = null;
        copiedTimer = null;
    }, 1200);
}
</script>

<template>
    <section
        class="markdown-ai-thread"
        :class="{'is-compact': props.compact}"
        :aria-label="text('ai.thread.label')"
        data-inline-ai-thread
    >
        <div
            ref="scroller"
            class="markdown-ai-thread__scroll"
            :data-fade-top="fadeTop ? '' : undefined"
            @scroll.passive="updateFadeTop"
        >
            <ol ref="content" class="markdown-ai-thread__list">
                <li
                    v-for="item in props.items"
                    :key="item.id"
                    class="markdown-ai-thread__turn"
                    :data-state="item.state"
                    data-inline-ai-turn
                >
                    <!-- 用户消息泡：严格左对齐（全站双气泡同在左侧铁律） -->
                    <div class="markdown-ai-thread__user-group">
                        <div class="markdown-ai-thread__user-bubble" data-inline-ai-turn-prompt>
                            <PromptTextView :text="askedOf(item)" />
                        </div>
                        <p v-if="quoteOf(item) !== ''" class="markdown-ai-thread__quote">{{ quoteOf(item) }}</p>
                    </div>

                    <!-- 内联思考块：紧贴回答正上方，原地展开绝不隐藏回答 -->
                    <MarkdownAiThinking
                        :thinking="item.thinking"
                        :thinking-ms="item.thinkingMs"
                        :streaming="item.state === 'writing'"
                        :output-ready="isOutputReady(item)"
                        :started-at="item.state === 'writing' ? props.runStartedAt : null"
                    />

                    <!-- 助手回答：直接落于宣纸面，零盒中盒、零重复标题条 -->
                    <div
                        v-if="replyTextOf(item) !== ''"
                        class="markdown-ai-thread__answer"
                        data-inline-ai-reply
                    >
                        <MarkdownDisplay
                            :text="replyTextOf(item)"
                            :streaming="item.state === 'writing' && editedPlacesOf(item).length === 0"
                        />
                        <div
                            v-if="item.state !== 'writing'"
                            class="markdown-ai-thread__answer-actions"
                            :data-has-flow="item.state !== 'done' || editedPlacesOf(item).length > 0 ? '' : undefined"
                        >
                            <span v-if="item.state !== 'done'" class="markdown-ai-thread__status" :data-state="item.state">
                                {{ statusNoteOf(item) }}
                            </span>
                            <Tooltip :text="copiedId === item.id ? text('ai.lost.copied') : text('ai.history.copy')" side="top">
                                <button
                                    type="button"
                                    class="markdown-ai-thread__copy-btn nb-ui-focus-ring"
                                    :class="{'is-copied': copiedId === item.id}"
                                    :aria-label="copiedId === item.id ? text('ai.lost.copied') : text('ai.history.copy')"
                                    data-inline-ai-turn-copy
                                    @click="void copyText(item.id, replyTextOf(item))"
                                >
                                    <span :class="copiedId === item.id ? 'i-lucide-check' : 'i-lucide-copy'" class="markdown-ai-thread__copy-icon" aria-hidden="true" />
                                </button>
                            </Tooltip>
                        </div>
                    </div>

                    <!-- 正文改稿轮回执：精炼紧凑，不与正文对照冲突 -->
                    <div
                        v-if="editedPlacesOf(item).length > 0"
                        class="markdown-ai-thread__receipt"
                        data-inline-ai-turn-receipt
                    >
                        <span class="i-lucide-file-pen-line markdown-ai-thread__receipt-icon" aria-hidden="true" />
                        <span class="markdown-ai-thread__receipt-meta">
                            {{ text("ai.thread.editedSummary", {count: editedPlacesOf(item).length, task: taskLabelOf(item.task)}) }}
                        </span>
                        <span v-if="receiptPreviewOf(item) !== ''" class="markdown-ai-thread__receipt-preview">
                            {{ receiptPreviewOf(item) }}
                        </span>
                        <Tooltip :text="copiedId === `${item.id}:edit` ? text('ai.lost.copied') : text('ai.history.copy')" side="top">
                            <button
                                type="button"
                                class="markdown-ai-thread__copy-btn is-always nb-ui-focus-ring"
                                :class="{'is-copied': copiedId === `${item.id}:edit`}"
                                :aria-label="copiedId === `${item.id}:edit` ? text('ai.lost.copied') : text('ai.history.copy')"
                                data-inline-ai-turn-copy
                                @click="void copyText(`${item.id}:edit`, editedTextOf(item))"
                            >
                                <span :class="copiedId === `${item.id}:edit` ? 'i-lucide-check' : 'i-lucide-copy'" class="markdown-ai-thread__copy-icon" aria-hidden="true" />
                            </button>
                        </Tooltip>
                    </div>

                    <!-- 异常结束且无内容时的一行轻提示 -->
                    <p
                        v-else-if="replyTextOf(item) === '' && item.state !== 'writing' && statusNoteOf(item) !== ''"
                        class="markdown-ai-thread__empty-status"
                        :data-state="item.state"
                    >
                        {{ statusNoteOf(item) }}
                    </p>
                </li>
            </ol>
        </div>
    </section>
</template>

<style scoped>
.markdown-ai-thread {
    display: flex;
    min-height: 0;
    flex-direction: column;
    background: transparent;
}

.markdown-ai-thread__scroll {
    max-height: clamp(180px, 42vh, 340px);
    overflow-y: auto;
    overflow-anchor: none;
    scrollbar-color: color-mix(in srgb, var(--text-main) 16%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-thread.is-compact .markdown-ai-thread__scroll {
    max-height: 200px;
}

.markdown-ai-thread__scroll[data-fade-top] {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 18px, var(--text-main) 100%);
    mask-image: linear-gradient(to bottom, transparent 0%, var(--text-main) 18px, var(--text-main) 100%);
}

.markdown-ai-thread__list {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin: 0;
    padding: 8px 10px 22px 14px;
    list-style: none;
}

.markdown-ai-thread__turn {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 5px;
}

/* 用户消息泡：严格左对齐，轻暖亚麻柔泡，不突兀发蓝 */
.markdown-ai-thread__user-group {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
}

.markdown-ai-thread__user-bubble {
    width: fit-content;
    max-width: 92%;
    padding: 5px 10px;
    border: 1px solid color-mix(in srgb, var(--border-color) 52%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 76%, var(--bg-panel));
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 1.55;
    overflow-wrap: anywhere;
}

:root[data-nb-appearance="dark"] .markdown-ai-thread__user-bubble {
    border-color: color-mix(in srgb, var(--text-main) 10%, transparent);
    background: color-mix(in srgb, var(--text-main) 6.5%, var(--bg-input));
}

.markdown-ai-thread__quote {
    margin: 0;
    padding-inline-start: 2px;
    color: var(--text-muted);
    font-family: var(--font-emphasis);
    font-size: var(--text-xs);
    line-height: 1.5;
    overflow-wrap: anywhere;
}

/* 助手回答：直接落于宣纸面，零嵌套重盒、零重复头栏 */
.markdown-ai-thread__answer {
    position: relative;
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
    color: var(--text-main);
    --markdown-font-size: var(--text-sm);
    --markdown-line-height: 1.66;
    --markdown-block-gap: 6px;
}

/* 复制钮落于回答底缘外侧的轮间距沟槽中，静息零额外空行，悬停时绝不遮挡末行正文 */
.markdown-ai-thread__answer-actions {
    position: absolute;
    top: calc(100% + 1px);
    right: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.markdown-ai-thread__answer-actions[data-has-flow] {
    position: static;
    margin-top: 2px;
}

.markdown-ai-thread__copy-btn {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    opacity: 0;
    cursor: pointer;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-thread__turn:hover .markdown-ai-thread__copy-btn,
.markdown-ai-thread__copy-btn:focus-visible,
.markdown-ai-thread__copy-btn.is-copied,
.markdown-ai-thread__copy-btn.is-always {
    opacity: 1;
}

@media (hover: none) {
    .markdown-ai-thread__copy-btn {
        opacity: 1;
    }
}

.markdown-ai-thread__copy-btn:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.markdown-ai-thread__copy-btn.is-copied {
    color: var(--status-success);
}

.markdown-ai-thread__copy-icon {
    width: 12px;
    height: 12px;
}

/* 正文改稿轮回执 */
.markdown-ai-thread__receipt {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.45;
}

.markdown-ai-thread__receipt-icon {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: color-mix(in srgb, var(--status-danger) 78%, var(--text-main));
}

.markdown-ai-thread__receipt-meta {
    flex-shrink: 0;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.markdown-ai-thread__receipt-preview {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-emphasis);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-thread__status,
.markdown-ai-thread__empty-status {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 1.5;
}

.markdown-ai-thread__status[data-state="failed"],
.markdown-ai-thread__empty-status[data-state="failed"] {
    color: var(--status-danger);
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-thread__copy-btn {
        transition: none;
    }
}
</style>
