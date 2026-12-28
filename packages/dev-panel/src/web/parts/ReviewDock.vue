<script setup lang="ts">
import {DropdownMenu, type DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {activeQuestionsInOrder, chosenQuestions, groupQuestions, hasLeadingQuestionNumber, isQuestionFilledInDraft, isQuestionOnPage, ownFlag, type AnswerDraft} from "../host/answers.js";
import type {QuestionState} from "../host/types.js";

/**
 * 产物画布底部的轻量审阅条（t29 第 1 批）：进度与跳题、下一题、全页唯一的标注入口、打开核对单、收起。
 * 核对单展开时平滑退让隐藏，避免叠层干扰。契约见同名 .md。
 */
const props = withDefaults(defineProps<{
    questions: QuestionState[];
    draft: AnswerDraft;
    historyCount: number;
    adoption: "none" | "waiting" | "adopted";
    annotateMode: boolean;
    canAnnotate: boolean;
    disabledReason: string | null;
    isOldVersion: boolean;
    latestVersion: number | null;
    viewingVersion?: number | null;
    sheetOpen: boolean;
    hasNextQuestion: boolean;
    justSubmitted?: boolean;
    pending?: boolean;
    slowText?: string;
    pageError?: string | null;
}>(), {
    viewingVersion: null,
    justSubmitted: false,
    pending: false,
    slowText: "",
    pageError: null,
});

const emit = defineEmits<{
    jumpQuestion: [id: string];
    nextQuestion: [];
    toggleAnnotate: [viaKeyboard: boolean];
    openSheet: [view: "form" | "history"];
    switchLatest: [];
}>();

const minimized = ref(false);
const annotateBtnEl = ref<HTMLButtonElement | null>(null);

const activeQuestions = computed(() => activeQuestionsInOrder(props.questions));
const groups = computed(() => groupQuestions(props.questions));
const chosen = computed(() => chosenQuestions(props.questions, props.draft));
const annotationCount = computed(() => props.draft.annotations.length);
const hasDraftNote = computed(() => props.draft.note.trim() !== "" || props.draft.attachments.some((attachment) => attachment.questionId === null));
const changeCount = computed(() => chosen.value.length + annotationCount.value + (hasDraftNote.value ? 1 : 0));

const totalQuestions = computed(() => activeQuestions.value.length);
const doneQuestions = computed(() => activeQuestions.value.filter((state) => isQuestionFilledInDraft(state, props.draft)).length);

/** 页面里没有的待答题（ask 追加）或旧答复作废需要重答且尚未在草稿填写的题数。 */
const fallbackCount = computed(() => groups.value.pending.filter((state) => {
    const needsSheet = !isQuestionOnPage(state.question) || state.stale !== null;
    return needsSheet && !isQuestionFilledInDraft(state, props.draft);
}).length);

const jumpMenuItems = computed<DropdownMenuItemData[]>(() => activeQuestions.value.map((state, index) => {
    const filled = isQuestionFilledInDraft(state, props.draft);
    const onPage = isQuestionOnPage(state.question);
    const cues: string[] = [];
    if (!onPage) cues.push("页外");
    if (state.state === "answered" && !ownFlag(props.draft.editing, state.question.id)) cues.push("已答");
    else if (filled) cues.push("已填");
    else if (state.question.required) cues.push("必答");
    return {
        id: state.question.id,
        label: hasLeadingQuestionNumber(state.question.label) ? state.question.label : `${index + 1}. ${state.question.label}`,
        iconClass: filled ? "i-lucide-check" : onPage ? "i-lucide-circle" : "i-lucide-file-question",
        shortcut: cues.join(" · ") || undefined,
    };
}));

const primaryLabel = computed(() => {
    if (changeCount.value > 0) return `核对提交 · ${changeCount.value}`;
    if (fallbackCount.value > 0) return `要补答 (${fallbackCount.value})`;
    if (groups.value.pending.length > 0) return "核对提交";
    if (props.justSubmitted) return "已提交";
    return props.historyCount > 0 ? `交过 ${props.historyCount} 次` : "核对提交";
});

const readonlyOpenLabel = computed(() => {
    if (props.isOldVersion && props.viewingVersion !== null) return `看 v${props.viewingVersion} 题表`;
    return props.questions.length > 0 ? "查看题目" : "查看详情";
});

const isPrimaryStrong = computed(() => changeCount.value > 0 || fallbackCount.value > 0);
const openSheetTarget = computed<"form" | "history">(() => (groups.value.pending.length === 0 && changeCount.value === 0 && props.historyCount > 0 && !props.justSubmitted ? "history" : "form"));

const minimizedDotClass = computed(() => {
    if (props.pending || changeCount.value > 0) return "is-accent";
    if (fallbackCount.value > 0 || groups.value.pending.length > 0) return "is-warn";
    return "is-ok";
});

const minimizedLabel = computed(() => {
    if (props.pending) return "提交中…";
    if (changeCount.value > 0) return `待交 ${changeCount.value}`;
    if (props.disabledReason !== null) return "只读";
    if (groups.value.pending.length > 0) return `审阅 · ${doneQuestions.value}/${totalQuestions.value}`;
    return "审阅";
});

function onAnnotateClick(event: MouseEvent): void {
    emit("toggleAnnotate", event.detail === 0);
}

defineExpose({
    focusAnnotateButton: (): void => {
        annotateBtnEl.value?.focus();
    },
});
</script>

<template>
    <div
        class="nbdev-dock-host"
        :class="{'is-suppressed': sheetOpen, 'is-minimized-host': minimized}"
        :inert="sheetOpen || undefined"
        data-review-dock="true"
    >
        <!-- 收起态：右下角轻量胶囊 -->
        <button
            v-if="minimized"
            type="button"
            class="nbdev-dock nbdev-dock-pill"
            aria-label="展开审阅条"
            title="展开审阅条"
            data-dock-action="restore"
            @click="minimized = false"
        >
            <span class="nbdev-dock-dot" :class="minimizedDotClass" aria-hidden="true" />
            <span class="nbdev-num text-[length:var(--text-xs)] font-semibold text-[var(--text-main)]">{{ minimizedLabel }}</span>
            <span class="i-lucide-chevron-up size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
        </button>

        <!-- 提交进行中：即使收起了核对单也明确提示在途提交，避免误以为已完成或重复触发 -->
        <div v-else-if="pending" class="nbdev-dock" role="status" aria-label="正在提交答复">
            <span class="nbdev-dock-seg is-static min-w-0 max-w-xs">
                <span class="i-lucide-loader-circle size-3.5 shrink-0 animate-spin text-[var(--accent-main)] motion-reduce:animate-none" aria-hidden="true" />
                <span class="truncate">{{ slowText || "正在提交答复…" }}</span>
            </span>
            <button
                type="button"
                class="nbdev-dock-submit is-quiet"
                data-dock-action="open-sheet"
                @click="emit('openSheet', 'form')"
            >
                查看进度
            </button>
            <button
                type="button"
                class="nbdev-dock-icon"
                aria-label="收起审阅条"
                title="收起审阅条"
                data-dock-action="minimize"
                @click="minimized = true"
            >
                <span class="i-lucide-chevron-down size-3.5" aria-hidden="true" />
            </button>
        </div>

        <!-- 只读态：始终保留打开核对单看题表/详情的入口，哪怕此前从未提交过答复（historyCount === 0） -->
        <div v-else-if="disabledReason" class="nbdev-dock" role="region" aria-label="审阅只读状态">
            <span class="nbdev-dock-seg is-static min-w-0 max-w-xs">
                <span class="nbdev-dock-dot is-warn" aria-hidden="true" />
                <span class="truncate">{{ disabledReason }}</span>
            </span>
            <button
                v-if="isOldVersion && latestVersion !== null"
                type="button"
                class="nbdev-dock-submit is-primary nbdev-num"
                data-dock-action="switch-latest"
                @click="emit('switchLatest')"
            >
                切回 v{{ latestVersion }}
            </button>
            <button
                type="button"
                class="nbdev-dock-submit is-quiet nbdev-num"
                data-dock-action="open-sheet"
                @click="emit('openSheet', 'form')"
            >
                {{ readonlyOpenLabel }}
            </button>
            <button
                v-if="historyCount > 0"
                type="button"
                class="nbdev-dock-seg nbdev-num"
                data-dock-action="open-history"
                @click="emit('openSheet', 'history')"
            >
                <span class="i-lucide-history size-3.5" aria-hidden="true" />
                <span>交过 {{ historyCount }} 次</span>
            </button>
            <button
                type="button"
                class="nbdev-dock-icon"
                aria-label="收起审阅条"
                title="收起审阅条"
                data-dock-action="minimize"
                @click="minimized = true"
            >
                <span class="i-lucide-chevron-down size-3.5" aria-hidden="true" />
            </button>
        </div>

        <!-- 常规审阅态 -->
        <div v-else class="nbdev-dock" role="region" aria-label="审阅进度与提交">
            <template v-if="pageError">
                <button
                    type="button"
                    class="nbdev-dock-seg is-warn"
                    :title="`页面脚本报错：${pageError}。点此在核对单里继续填答`"
                    data-dock-action="page-error-fallback"
                    @click="emit('openSheet', 'form')"
                >
                    <span class="i-lucide-circle-alert size-3.5 shrink-0" aria-hidden="true" />
                    <span class="nbdev-dock-hide-xs">页面控件出错</span>
                    <span class="nbdev-dock-only-xs">去核对单</span>
                </button>
                <span class="nbdev-dock-divider" aria-hidden="true" />
            </template>

            <template v-if="fallbackCount > 0">
                <button
                    type="button"
                    class="nbdev-dock-seg is-warn nbdev-num"
                    title="打开核对单处理页面外或已作废的题目"
                    data-dock-action="open-fallback"
                    @click="emit('openSheet', 'form')"
                >
                    <span class="i-lucide-triangle-alert size-3.5 shrink-0" aria-hidden="true" />
                    <span class="nbdev-dock-hide-xs">{{ fallbackCount }} 项要补答</span>
                    <span class="nbdev-dock-only-xs">补答 {{ fallbackCount }}</span>
                </button>
                <span class="nbdev-dock-divider" aria-hidden="true" />
            </template>

            <DropdownMenu
                v-if="totalQuestions > 0"
                :items="jumpMenuItems"
                side="top"
                align="start"
                @select="(id) => emit('jumpQuestion', id)"
            >
                <button
                    type="button"
                    class="nbdev-dock-seg nbdev-num"
                    title="按题跳转"
                    aria-label="答题进度与按题跳转"
                    data-dock-action="progress"
                >
                    <span class="i-lucide-list-checks size-3.5 shrink-0" aria-hidden="true" />
                    <span>{{ doneQuestions }} / {{ totalQuestions }}</span>
                </button>
            </DropdownMenu>

            <button
                v-if="hasNextQuestion"
                type="button"
                class="nbdev-dock-seg nbdev-dock-hide-mobile"
                title="跳到下一道未答题"
                data-dock-action="next-question"
                @click="emit('nextQuestion')"
            >
                <span>下一题</span>
                <span class="i-lucide-arrow-down size-3.5 shrink-0" aria-hidden="true" />
            </button>

            <span v-if="totalQuestions > 0" class="nbdev-dock-divider" aria-hidden="true" />

            <!-- 全页唯一标注入口 -->
            <button
                v-if="canAnnotate || annotationCount > 0"
                ref="annotateBtnEl"
                type="button"
                class="nbdev-dock-seg"
                :class="{'is-active': annotateMode}"
                :disabled="!canAnnotate"
                :aria-pressed="annotateMode"
                :title="annotateMode ? '退出标注模式（Esc 或 A）' : '框选画布或元素加标注（快捷键 A）'"
                data-dock-action="annotate"
                @click="onAnnotateClick"
            >
                <span class="i-lucide-highlighter size-3.5 shrink-0" aria-hidden="true" />
                <span>{{ annotateMode ? "标注中" : "标注" }}</span>
                <span v-if="annotationCount > 0" class="nbdev-num">{{ annotationCount }}</span>
            </button>

            <button
                type="button"
                class="nbdev-dock-submit nbdev-num"
                :class="isPrimaryStrong ? 'is-primary' : 'is-quiet'"
                data-dock-action="open-sheet"
                @click="emit('openSheet', openSheetTarget)"
            >
                <span v-if="isPrimaryStrong" class="i-lucide-send-horizontal size-3.5 shrink-0" aria-hidden="true" />
                <span>{{ primaryLabel }}</span>
            </button>

            <button
                v-if="historyCount > 0"
                type="button"
                class="nbdev-dock-icon nbdev-dock-hide-mobile relative"
                :aria-label="`以前交过的（${historyCount} 次）`"
                :title="`以前交过的（${historyCount} 次）`"
                data-dock-action="open-history"
                @click="emit('openSheet', 'history')"
            >
                <span class="i-lucide-history size-3.5" aria-hidden="true" />
                <span
                    v-if="adoption === 'waiting' || adoption === 'adopted'"
                    class="nbdev-dock-dot nbdev-dock-corner-dot"
                    :class="adoption === 'adopted' ? 'is-ok' : 'is-warn'"
                    aria-hidden="true"
                />
            </button>

            <button
                type="button"
                class="nbdev-dock-icon"
                aria-label="收起审阅条"
                title="收起审阅条"
                data-dock-action="minimize"
                @click="minimized = true"
            >
                <span class="i-lucide-chevron-down size-3.5" aria-hidden="true" />
            </button>
        </div>
    </div>
</template>

<style scoped>
.nbdev-dock-host {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 16px;
    z-index: 25;
    display: flex;
    justify-content: center;
    padding: 0 16px;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout),
                transform var(--motion-move) var(--ease-layout);
}

.nbdev-dock-host.is-minimized-host {
    justify-content: flex-end;
}

.nbdev-dock-host.is-suppressed {
    opacity: 0;
    transform: translateY(12px);
}

.nbdev-dock-host.is-suppressed .nbdev-dock {
    pointer-events: none;
}

.nbdev-dock {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 46px;
    padding: 4px 6px 4px 8px;
    border-radius: var(--radius-window);
    background: color-mix(in srgb, var(--panel-surface) 90%, transparent);
    backdrop-filter: blur(14px) saturate(135%);
    -webkit-backdrop-filter: blur(14px) saturate(135%);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 20%, transparent),
        0 4px 12px color-mix(in srgb, var(--shadow-color) 10%, transparent),
        0 18px 40px -10px color-mix(in srgb, var(--shadow-color) 22%, transparent);
    max-width: min(100%, 760px);
}

:global(:root[data-nb-appearance="dark"]) .nbdev-dock {
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent),
        0 8px 24px color-mix(in srgb, var(--shadow-color) 44%, transparent),
        0 20px 44px -8px color-mix(in srgb, var(--shadow-color) 56%, transparent);
}

.nbdev-dock-pill {
    height: 38px;
    padding: 4px 12px;
    gap: 7px;
    border-radius: var(--radius-panel);
    cursor: pointer;
    border: 0;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nbdev-dock-pill:hover {
    background: var(--panel-surface);
}

.nbdev-dock-seg {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: transparent;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout);
}

.nbdev-dock-seg.is-static {
    cursor: default;
}

.nbdev-dock-seg:hover:not(:disabled):not(.is-static) {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.nbdev-dock-seg.is-active {
    background: var(--accent-main);
    color: var(--text-inverse);
}

.nbdev-dock-seg.is-active:hover:not(:disabled) {
    background: var(--accent-hover);
    color: var(--text-inverse);
}

.nbdev-dock-seg.is-warn {
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
}

.nbdev-dock-seg.is-warn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--status-warning) 18%, transparent);
}

.nbdev-dock-divider {
    width: 1px;
    height: 18px;
    background: var(--divider);
    margin: 0 2px;
    flex: none;
}

.nbdev-dock-submit {
    height: 34px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--radius-button-md);
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout),
                border-color var(--motion-fast) var(--ease-layout);
}

.nbdev-dock-submit.is-primary {
    background: var(--accent-main);
    color: var(--text-inverse);
}

.nbdev-dock-submit.is-primary:hover {
    background: var(--accent-hover);
}

.nbdev-dock-submit.is-quiet {
    background: var(--bg-subtle);
    color: var(--text-main);
    box-shadow: inset 0 0 0 1px var(--control-outline);
}

.nbdev-dock-submit.is-quiet:hover {
    background: var(--bg-hover);
}

.nbdev-dock-icon {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout),
                color var(--motion-fast) var(--ease-layout);
}

.nbdev-dock-icon:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.nbdev-dock-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex: none;
    display: inline-block;
}

.nbdev-dock-dot.is-ok {
    background: var(--status-success);
}

.nbdev-dock-dot.is-warn {
    background: var(--status-warning);
}

.nbdev-dock-dot.is-accent {
    background: var(--accent-main);
}

.nbdev-dock-corner-dot {
    position: absolute;
    top: 4px;
    right: 4px;
}

.nbdev-dock-only-xs {
    display: none;
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .nbdev-dock {
        background: var(--panel-surface);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nbdev-dock-host {
        transition: opacity var(--motion-fast) linear;
    }
    .nbdev-dock-host.is-suppressed {
        transform: none;
    }
}

@media (max-width: 639px) {
    .nbdev-dock-host {
        bottom: 0;
        padding: 0;
    }

    .nbdev-dock-host.is-minimized-host {
        bottom: 12px;
        padding: 0 12px;
    }

    .nbdev-dock {
        width: 100%;
        max-width: 100%;
        height: 54px;
        border-radius: var(--radius-window) var(--radius-window) 0 0;
        padding: 6px 10px;
        justify-content: space-between;
        gap: 4px;
    }

    .nbdev-dock-pill {
        width: auto;
        height: 40px;
        border-radius: var(--radius-panel);
        padding: 4px 12px;
    }

    .nbdev-dock-seg {
        height: 40px;
        padding: 0 8px;
        font-size: 13px;
    }

    .nbdev-dock-submit {
        height: 40px;
        padding: 0 12px;
        font-size: 13px;
    }

    .nbdev-dock-icon {
        width: 34px;
        height: 34px;
    }

    .nbdev-dock-hide-mobile,
    .nbdev-dock-hide-xs {
        display: none;
    }

    .nbdev-dock-only-xs {
        display: inline;
    }
}
</style>
