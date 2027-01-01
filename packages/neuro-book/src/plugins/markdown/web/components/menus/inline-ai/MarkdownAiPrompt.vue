<script setup lang="ts">
/** 改写框写要求的那一张（同名 .md）。 */
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";

import {INLINE_INSTRUCTION_MAX, INLINE_PLACES_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";
import {INLINE_PRESETS} from "./presets";
import type {InlinePresetId} from "./presets";
import type {InlineTask} from "./session";

const props = withDefaults(defineProps<{
    task: InlineTask;
    /** 按拍写时那一拍的说法，画在输入框上面一行。 */
    beat: string | null;
    failure: InlineFailure | null;
    /** 圈了几处；一句话管它们全部。 */
    places: number;
    /** 又想圈一处，但已经圈满了。 */
    full: boolean;
    /** 选中的文字超过一次能改的字数。 */
    tooLong: boolean;
    /** 换文档回来时接上的：不抢焦点。 */
    quiet: boolean;
    /** 从本章批注载入：占位提示写明可再补充一句管所有处的话。 */
    fromComments?: boolean;
    /** 是否显示右下角的关闭按钮；停靠底部已有框顶小拉手时由拉手（或 Esc）关框，不重复放叉。 */
    closable?: boolean;
    /** 处于接着写时本章若还有未处理批注，显示条数按钮方便随时切回按批注改。 */
    commentCount?: number;
}>(), {closable: true, commentCount: 0});
const emit = defineEmits<{
    (event: "submit"): void;
    (event: "cancel"): void;
    (event: "comments"): void;
    (event: "settings", failure: InlineFailure): void;
}>();
const instruction = defineModel<string>("instruction", {required: true});
/** 预设清单开着；浮层要跟着长高，Escape 也要先收它，所以由外面拿着。 */
const presetsOpen = defineModel<boolean>("presetsOpen", {default: false});

const text = usePluginText<typeof zhCN>("nbook.markdown");
const rewriting = computed(() => props.task === "rewrite");
const placeholder = computed(() => text(
    rewriting.value
        ? (props.fromComments === true ? "ai.placeholderComments" : props.places > 1 ? "ai.placeholderMany" : "ai.placeholder")
        : props.task === "beat"
            ? "ai.placeholderBeat"
            : "ai.placeholderInsert",
));
/** 清单里此刻指着的一条：键盘上下换、回车用。 */
const active = ref(0);

const root = useTemplateRef<HTMLElement>("root");
const list = useTemplateRef<HTMLElement>("list");
watch(presetsOpen, async (open) => {
    if (!open) return;
    active.value = 0;
    await nextTick();
    if (list.value !== null) playContentEnter(list.value);
});
// 打了字就是要用自己写的这句：清单收起，回车发的是它。
watch(instruction, () => void (presetsOpen.value = false));
function focus(): void {
    const input = root.value?.querySelector("textarea") ?? null;
    if (input === null) return;
    // 不让浏览器自己滚：框还在变形，位置由浮层自己管。
    input.focus({preventScroll: true});
    input.setSelectionRange(input.value.length, input.value.length);
}
onMounted(() => {
    if (!props.quiet) focus();
});
/**
 * 把一条预设的话写进输入框，不生成。框里空着、或还是某条预设的原话时整框换掉，否则接在作者的字后面另起一行。
 *
 * 用 `insertText` 写而不是改模型值：它进浏览器自己的撤销栈，Ctrl+Z 能退回。接完超过字数上限的不写。
 */
function fill(id: InlinePresetId): void {
    presetsOpen.value = false;
    const input = root.value?.querySelector("textarea") ?? null;
    if (input === null) return;
    const current = input.value;
    const untouched = current.trim() === "" || INLINE_PRESETS.some((preset) => current === text(`ai.preset.${preset.id}.text`));
    const added = `${untouched || current.endsWith("\n") ? "" : "\n"}${text(`ai.preset.${id}.text`)}`;
    focus();
    if ((untouched ? 0 : current.length) + added.length > INLINE_INSTRUCTION_MAX) return;
    if (untouched) input.select();
    // 没有 `execCommand` 的环境（测试用的 DOM）直接改模型值。
    if (!document.execCommand?.("insertText", false, added)) instruction.value = untouched ? added : current + added;
    void nextTick(focus);
}
defineExpose({focus, fill});

/** 在输入框或“预设”上按键；清单里的每一条是按钮，回车归它自己（等于点它）。 */
function onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (event.isComposing || event.keyCode === 229 || !(target instanceof HTMLElement) || !target.matches("textarea, [data-inline-ai-presets]")) return;
    if (rewriting.value && presetsOpen.value) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            fill(INLINE_PRESETS[active.value]!.id);
        }
        return;
    }
    if (rewriting.value && event.key === "ArrowDown" && instruction.value.trim() === "") {
        event.preventDefault();
        presetsOpen.value = true;
    } else if (event.key === "Enter" && !event.shiftKey && target.matches("textarea")) {
        event.preventDefault();
        // 按住不放的那串回车不算：用回车选预设时手慢一点，不能接着把它发出去。
        if (!props.tooLong && !event.repeat) emit("submit");
    }
}
/** 换一条，清单矮到要滚时跟着露出来。自己算滚动量：`scrollIntoView` 会连浮层与稿面一起滚。 */
function move(by: number): void {
    active.value = (active.value + by + INLINE_PRESETS.length) % INLINE_PRESETS.length;
    const box = list.value;
    const row = box?.querySelectorAll<HTMLElement>("[data-inline-ai-preset]")[active.value];
    if (box === null || row === undefined) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
}
</script>

<template>
    <div ref="root" class="markdown-ai-prompt" role="group" :aria-label="text(rewriting ? 'ai.region' : 'ai.regionInsert')" data-inline-ai-prompt @keydown="onKeydown">
        <p v-if="props.beat !== null" class="markdown-ai-prompt__beat">{{ props.beat }}</p>
        <div class="markdown-ai-prompt__write">
            <span class="markdown-ai-prompt__lead" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
            <Textarea v-model="instruction" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="22px" class="markdown-ai-prompt__input" :placeholder="placeholder" :aria-label="placeholder" :maxlength="INLINE_INSTRUCTION_MAX" :invalid="props.tooLong" />
            <div class="markdown-ai-prompt__tail">
                <button v-if="rewriting" type="button" class="markdown-ai-prompt__presets nb-ui-focus-ring" :aria-expanded="presetsOpen" data-inline-ai-presets @click="presetsOpen = !presetsOpen">
                    <span class="i-lucide-bookmark" aria-hidden="true" />
                    <span>{{ text("ai.presets") }}</span>
                    <span class="markdown-ai-prompt__chevron i-lucide-chevron-down" aria-hidden="true" />
                </button>
                <Button v-else-if="props.commentCount > 0" size="xs" variant="ghost" data-inline-ai-switch-comments @click="emit('comments')">{{ text("ai.places.switchComments", {count: props.commentCount}) }}</Button>
                <Button size="sm" variant="primary" class="markdown-ai-prompt__submit" :disabled="props.tooLong" data-inline-ai-submit @click="emit('submit')">{{ text(rewriting ? "ai.generate" : "ai.generateInsert") }}</Button>
                <IconButton v-if="props.closable" size="sm" icon-class="i-lucide-x" :title="`${text('ai.cancel')} (Esc)`" :aria-label="text('ai.cancel')" class="markdown-ai-prompt__close" data-inline-ai-cancel @click="emit('cancel')" />
            </div>
        </div>
        <div v-if="rewriting && presetsOpen" ref="list" class="markdown-ai-prompt__list" role="group" :aria-label="text('ai.presets')">
            <button
                v-for="(preset, at) in INLINE_PRESETS"
                :key="preset.id"
                type="button"
                class="markdown-ai-prompt__preset nb-ui-focus-ring"
                :data-active="at === active ? '' : undefined"
                :data-inline-ai-preset="preset.id"
                @pointermove="active = at"
                @focus="active = at"
                @click="fill(preset.id)"
            >
                <span class="markdown-ai-prompt__icon" :class="preset.icon" aria-hidden="true" />
                <span class="markdown-ai-prompt__name">{{ text(`ai.preset.${preset.id}.name`) }}</span>
                <span class="markdown-ai-prompt__desc">{{ text(`ai.preset.${preset.id}.text`) }}</span>
            </button>
        </div>
        <MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" />
        <p v-else-if="props.full" class="markdown-ai-prompt__note" role="alert"><span class="i-lucide-circle-alert" aria-hidden="true" /><span>{{ text("ai.places.full", {count: INLINE_PLACES_MAX}) }}</span></p>
        <p v-else-if="props.tooLong" class="markdown-ai-prompt__note" role="alert"><span class="i-lucide-circle-alert" aria-hidden="true" /><span>{{ text("ai.tooLong", {count: INLINE_SELECTION_MAX}) }}</span></p>
    </div>
</template>

<style scoped>
.markdown-ai-prompt {
    /* 输入框里的字从这里起：下面几行与它对齐。 */
    --ai-indent: 37px;

    display: flex;
    min-height: 0;
    flex-direction: column;
    overflow-y: auto;
    scrollbar-width: none;
}

.markdown-ai-prompt > * {
    flex-shrink: 0;
}

.markdown-ai-prompt__beat {
    overflow: hidden;
    margin: 0;
    padding: 9px 14px 0 var(--ai-indent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-prompt__write {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 44px;
    padding: 7px 8px 7px 14px;
}

.markdown-ai-prompt__lead {
    display: grid;
    flex-shrink: 0;
    width: 15px;
    height: 30px;
    color: var(--accent-main);
    font-size: 15px;
    place-items: center;
}

.markdown-ai-prompt__input {
    flex: 1;
    min-width: 0;
    margin-block: 4px;
    font-size: 14px;
}

.markdown-ai-prompt__tail {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 30px;
}

/* 组件库的小号按钮字比定稿小一档。 */
.markdown-ai-prompt__tail .markdown-ai-prompt__submit {
    padding-inline: 11px;
    font-size: 12.5px;
    line-height: 18.75px;
}

.markdown-ai-prompt__tail .markdown-ai-prompt__close {
    color: var(--text-muted);
    font-size: 14px;
}

.markdown-ai-prompt__tail .markdown-ai-prompt__close:hover {
    color: var(--text-main);
}

.markdown-ai-prompt__tail .markdown-ai-prompt__close :deep([class*="i-lucide-"]) {
    width: 14px;
    height: 14px;
}

.markdown-ai-prompt__presets {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    padding: 0 7px 0 8px;
    border-radius: var(--radius-button-sm);
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.markdown-ai-prompt__presets > :first-child {
    width: 13px;
    height: 13px;
}

.markdown-ai-prompt__presets:hover,
.markdown-ai-prompt__presets[aria-expanded="true"] {
    background: color-mix(in srgb, var(--text-main) 8.5%, transparent);
    color: var(--text-main);
}

.markdown-ai-prompt__chevron {
    width: 10px;
    height: 10px;
    opacity: 0.72;
    transition: transform var(--motion-move) var(--ease-layout);
}

.markdown-ai-prompt__presets[aria-expanded="true"] .markdown-ai-prompt__chevron {
    transform: rotate(180deg);
}

/*
 * 清单压不下时只有它在里面滚，上面一行一直在。
 *
 * 三列由清单定、每一行用 subgrid 跟着：图标列对齐输入框左边的图标，名字列对齐框里的字（`--ai-indent`），
 * 名字列宽取最长的那个名字，说明从同一条竖线起。
 */
.markdown-ai-prompt > .markdown-ai-prompt__list {
    position: relative;
    display: grid;
    min-height: 0;
    flex: 0 1 auto;
    align-content: start;
    /* 首列含行的 6px 左内距：subgrid 行的内距占在两端的列里。 */
    grid-template-columns: 21px max-content minmax(0, 1fr);
    column-gap: 8px;
    row-gap: 1px;
    overflow-y: auto;
    padding: 7px 8px 6px;
    background: color-mix(in srgb, var(--bg-subtle) 54%, transparent);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent);
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-prompt__preset {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    height: 30px;
    padding-inline: 6px 8px;
    border-radius: 7px;
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-prompt__preset[data-active] {
    background: color-mix(in srgb, var(--text-main) 8.5%, transparent);
}

.markdown-ai-prompt__icon {
    width: 15px;
    height: 15px;
    color: var(--text-secondary);
}

.markdown-ai-prompt__name {
    color: var(--text-main);
    font-size: 13px;
    font-weight: 600;
    line-height: 19.5px;
    white-space: nowrap;
}

.markdown-ai-prompt__desc {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-prompt__note {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 7px 12px 8px var(--ai-indent);
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-prompt__note > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

/* 窄到一行放不下输入框时，几个按钮落到下一行。 */
@container (max-width: 460px) {
    .markdown-ai-prompt__write {
        flex-wrap: wrap;
        row-gap: 2px;
    }

    .markdown-ai-prompt__input {
        flex-basis: 60%;
    }

    .markdown-ai-prompt__tail {
        flex-basis: 100%;
        justify-content: flex-end;
        padding-inline-start: 22px;
    }

    .markdown-ai-prompt__presets {
        margin-inline-end: auto;
    }
}
</style>
