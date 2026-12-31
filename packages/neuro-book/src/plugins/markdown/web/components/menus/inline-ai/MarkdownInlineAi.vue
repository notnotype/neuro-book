<script setup lang="ts">
/** 选区菜单与改写框那一块浮层，连同刚采纳后的撤回条（同名 .md）。 */
import type {Editor} from "@tiptap/core";
import {computed, nextTick, onBeforeUnmount, ref, toRef, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService, InlineChapter, InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownFloat from "../float/MarkdownFloat.vue";
import {HANDOFF_COMMAND, INLINE_AI_KEY} from "./entries";
import type {InlineAiAction} from "./entries";
import MarkdownAiPrompt from "./MarkdownAiPrompt.vue";
import MarkdownAiReview from "./MarkdownAiReview.vue";
import MarkdownAiUndo from "./MarkdownAiUndo.vue";
import {INLINE_PRESETS, isInlinePreset} from "./presets";
import type {InlinePresetId} from "./presets";
import {createInlineAiSession} from "./session";
import type {OpenInline} from "./session";

const props = defineProps<{
    editor: Editor | null;
    /** 稿面的滚动容器。 */
    scroller: HTMLElement | null;
    menus: EditorMenus;
    /** 没装那个插件时为 null：只剩选区菜单。 */
    service: InlineAiService | null;
    /** 此刻能不能用：可写、作者没选纯手搓。变成假时这一次作废。 */
    enabled: boolean;
    binding: string | null;
    chapter: InlineChapter | null;
    /** 正在编辑的文件的地址；控件藏着时为 null。 */
    address: string | null;
    /** 选区菜单该不该在。改写框开着时它让位，关上后接着看这一条。 */
    menuOpen: boolean;
}>();
const emit = defineEmits<{
    (event: "active", active: boolean): void;
    /** 撤回条出现、收起。 */
    (event: "undoable", undoable: boolean): void;
    /** 一次改稿收尾了；`wrote` 是写进了正文。 */
    (event: "done", wrote: boolean): void;
    /** 不要这次改写了：选区还在，改写框变回选区菜单。 */
    (event: "resume"): void;
}>();
defineSlots<{menu?: (props: {room: number}) => unknown}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

const session = createInlineAiSession({editor: () => props.editor, service: props.service, chapter: toRef(props, "chapter")});
const {phase, task, beat, instruction, failure, tooLong, view, applied, current, version, versions} = session;
/** 改写框里的预设清单开着没有。 */
const presetsOpen = ref(false);

/**
 * 上下都放不下、稿面被滚开了时，滚之前停在哪：不要了就滚回去；作者自己滚过（滚轮、触摸、拖滚动条、翻页键）就留在他看的地方。
 * 只认这些输入，不比较滚动值：正文变了时浏览器自己也会挪 `scrollTop`。
 */
let origin: number | null = null;
/** 正在把稿写进正文：草稿随写入收掉，收尾时靠它分辨是写了还是不要了。 */
let accepting = false;
const active = computed(() => phase.value !== "idle");
watch(active, (now) => {
    presetsOpen.value = false;
    origin = null;
    emit("active", now);
    if (!now) emit("done", accepting);
}, {flush: "sync"});
watch(() => applied.value !== null, (now) => emit("undoable", now), {flush: "sync"});
const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);
watch(() => (active.value ? props.scroller : null), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const keep = (): void => void (origin = null);
    // 点在内容上不算；点在滚动容器自己身上只有滚动条那一条算。
    const onPointerDown = (event: PointerEvent): void => {
        if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (PAGING_KEYS.has(event.key) && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) keep();
        // 焦点被点回正文时 Escape 也先退改写框。
        else if (event.key === "Escape") onCardKeydown(event);
    };
    scroller.addEventListener("wheel", keep, {passive: true});
    scroller.addEventListener("touchmove", keep, {passive: true});
    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
        scroller.removeEventListener("wheel", keep);
        scroller.removeEventListener("touchmove", keep);
        scroller.removeEventListener("pointerdown", onPointerDown);
        scroller.removeEventListener("keydown", onKeyDown);
    });
}, {flush: "sync"});
const kind = computed(() => (task.value === "rewrite" ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);

// 换文档、变只读、改成纯手搓：这一次作废。控件在存下编辑状态之前已经收掉草稿，这里再收一次不改什么。
watch(() => [props.binding, props.enabled] as const, () => {
    session.close();
    session.dismissUndo();
}, {flush: "sync"});
onBeforeUnmount(() => session.close());

const promptCard = useTemplateRef<InstanceType<typeof MarkdownAiPrompt>>("promptCard");

const mode = computed(() => (active.value ? "card" as const : props.menuOpen ? "menu" as const : null));
const target = computed(() => (view.value === null ? null : {from: view.value.from, to: view.value.to}));
/** 改写框此刻是哪一副样子：变了就从现在的大小变形过去。边写边长、打字折行不在里面，当即到位。 */
const face = computed(() => [phase.value, presetsOpen.value, failure.value, version.value].join());

/**
 * 同步聚焦：退回选区菜单的那一刻菜单要认得出焦点已在正文，两块才是同一块在变形。编辑器自带的 `focus` 命令晚一帧，中间会先收起再出现。
 */
function focusBody(): void {
    props.editor?.view.focus();
}
function onReveal(from: number): void {
    origin = from;
}
/** 不要这份草稿了：正文与滚动位置都回到打开之前。 */
function discard(): void {
    const back = origin;
    session.close();
    if (back !== null && props.scroller !== null) props.scroller.scrollTop = back;
}
function cancel(): void {
    const rewriting = task.value === "rewrite";
    focusBody();
    if (rewriting) emit("resume");
    discard();
}
function accept(): void {
    const inserted = task.value !== "rewrite";
    accepting = true;
    const wrote = session.accept();
    accepting = false;
    if (!wrote) return;
    focusBody();
    // 新稿的末尾可能在视野外：露出来，已经看得见时不动。
    if (inserted && props.editor !== null) props.editor.view.dispatch(props.editor.state.tr.scrollIntoView());
}
function undo(): void {
    session.undo();
    focusBody();
}
/** 只把这一章作为引用放进写作搭子的输入框，说什么、发不发由作者决定。 */
function toCompanion(): void {
    if (props.address !== null) props.menus.execute(HANDOFF_COMMAND, {addresses: [props.address]});
}
/** 点了一条预设：话说全了的直接生成；要补几个字的只填进输入框，光标停在末尾。写不成时话留在框里，原因照常写在下面。 */
function applyPreset(id: InlinePresetId): void {
    presetsOpen.value = false;
    instruction.value = text(`ai.preset.${id}.text`);
    if (INLINE_PRESETS.some((preset) => preset.id === id && preset.completes)) void nextTick(() => promptCard.value?.focus());
    else void session.generate();
}
function openSettings(reason: InlineFailure): void {
    props.menus.execute(OPEN_SETTINGS_COMMAND, {section: reason === "unconfigured" ? ROLES_SECTION : PROVIDERS_SECTION});
}
/** 改写框里的按键：Esc 退一步（正在写时停下，否则不要了），再按一次 Ctrl+J 回到输入框，不让浏览器拿它去开下载记录。 */
function onCardKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        if (presetsOpen.value) {
            presetsOpen.value = false;
            promptCard.value?.focus();
        } else if (phase.value === "streaming") session.stop();
        else cancel();
    } else if (props.menus.keyMatches(INLINE_AI_KEY, event)) promptCard.value?.focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
}

defineExpose({
    /** 开一份草稿；已经开着时把焦点放回输入框，不丢写了一半的要求。开不了返回 false。 */
    open: (request: OpenInline): boolean => {
        if (!props.enabled) return false;
        if (phase.value === "prompt" && request.start !== true) {
            promptCard.value?.focus();
            return true;
        }
        return phase.value === "idle" && session.open(request);
    },
    /** 选区菜单里点了一项。 */
    act: (action: InlineAiAction): void => {
        if (action === "handoff") toCompanion();
        else if (!props.enabled) return;
        else if (!isInlinePreset(action)) session.open({task: "rewrite"});
        else session.open({task: "rewrite", instruction: text(`ai.preset.${action}.text`), start: !INLINE_PRESETS.some((preset) => preset.id === action && preset.completes)});
    },
});
</script>

<template>
    <MarkdownFloat :editor="props.editor" :scroller="props.scroller" :mode="mode" :target="target" :face="face" @reveal="onReveal">
        <template #menu="{room}"><slot name="menu" :room="room" /></template>
        <template #card>
            <div class="markdown-inline-ai__card" @keydown="onCardKeydown">
                <MarkdownAiPrompt
                    v-if="phase === 'prompt'"
                    ref="promptCard"
                    v-model:instruction="instruction"
                    v-model:presets-open="presetsOpen"
                    :task="task"
                    :beat="beat?.text ?? null"
                    :failure="failure"
                    :too-long="tooLong"
                    @submit="session.generate()"
                    @cancel="cancel"
                    @preset="applyPreset"
                    @settings="openSettings"
                />
                <MarkdownAiReview
                    v-else
                    :kind="kind"
                    :streaming="phase === 'streaming'"
                    :request="beat?.text ?? instruction"
                    :lines="view?.lines ?? []"
                    :prose="view?.prose ?? false"
                    :version="version"
                    :versions="versions"
                    :accepted="accepted"
                    :total="view?.hunks.length ?? 0"
                    :length="length"
                    :cut="current?.cut ?? false"
                    :failure="failure"
                    @stop="session.stop()"
                    @accept="accept"
                    @reject="cancel"
                    @again="session.generate()"
                    @refine="session.generate"
                    @step="session.step"
                    @decide="session.decide"
                    @settings="openSettings"
                />
            </div>
        </template>
    </MarkdownFloat>
    <Transition name="markdown-inline-ai-float">
        <div v-if="applied !== null" class="markdown-inline-ai__undo">
            <MarkdownAiUndo :kind="applied === 'rewrite' ? 'rewrite' : 'insert'" :shortcut="props.menus.keyLabel('Mod+Z')" @undo="undo" @close="session.dismissUndo()" @hold="session.holdUndo" />
        </div>
    </Transition>
</template>

<style scoped>
.markdown-inline-ai__card {
    display: flex;
    min-height: 0;
    flex-direction: column;
}

.markdown-inline-ai__undo {
    position: absolute;
    right: 0;
    bottom: 16px;
    left: 0;
    z-index: 2;
    display: flex;
    justify-content: center;
    padding-inline: 12px;
    pointer-events: none;
}

.markdown-inline-ai__undo > * {
    pointer-events: auto;
}

.markdown-inline-ai-float-enter-active,
.markdown-inline-ai-float-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.markdown-inline-ai-float-enter-from,
.markdown-inline-ai-float-leave-to {
    opacity: 0;
    transform: translateY(6px);
}
</style>
