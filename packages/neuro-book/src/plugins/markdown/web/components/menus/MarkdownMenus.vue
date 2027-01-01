<script setup lang="ts">
/** Markdown 控件的菜单层（同名 .md）：工具栏之外的浮动菜单与它们共用的输入弹层。 */
import {blockAt, holdCaret, holdSelection, insertSlashBlock, linksTouching, releaseSelection, removeSlashBlock, selectedRubyText, selectRubyAt, sharedHref} from "@notnotype/nb-markdown/editor";
import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import {relativeTarget} from "@notnotype/nb-markdown";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {TextSelection} from "@tiptap/pm/state";
import type {EditorState} from "@tiptap/pm/state";
import {computed, inject, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import type {EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineBeat} from "nbook/plugins/inline-ai/shared/contracts";
import type {StickerPickerItem} from "nbook/plugins/stickers/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import {nbookTargets} from "../../host";
import type {MarkdownMedia} from "../../media";
import {markdownInlineAiKey} from "../../parts/inline-ai";
import {markdownStickerPickerKey} from "../../parts/stickers";

import MarkdownCommentLayer from "./comments/MarkdownCommentLayer.vue";
import MarkdownBlockGutter from "./MarkdownBlockGutter.vue";
import MarkdownContextMenu from "./MarkdownContextMenu.vue";
import MarkdownImageCard from "./MarkdownImageCard.vue";
import MarkdownSelectionMenu from "./MarkdownSelectionMenu.vue";
import MarkdownSlashMenu from "./MarkdownSlashMenu.vue";
import MarkdownStickerCard from "./MarkdownStickerCard.vue";
import MarkdownStickerMenu from "./MarkdownStickerMenu.vue";
import MarkdownTextPrompt from "./MarkdownTextPrompt.vue";
import {useInlineChapter} from "./inline-ai/chapter";
import {HANDOFF_COMMAND, INLINE_AI_KEY} from "./inline-ai/entries";
import MarkdownAiBeats from "./inline-ai/MarkdownAiBeats.vue";
import MarkdownAiChapter from "./inline-ai/MarkdownAiChapter.vue";
import MarkdownAiContinue from "./inline-ai/MarkdownAiContinue.vue";
import MarkdownAiSafety from "./inline-ai/MarkdownAiSafety.vue";
import MarkdownInlineAi from "./inline-ai/MarkdownInlineAi.vue";
import {useAiSafety} from "./inline-ai/safety";
import {altOfName, altOfUrl} from "./image-card-text";
import {linkRequest} from "./link-input";
import {catchUpSelection} from "./dom-selection";
import {cautionFor} from "./inline-ai/caution";
import {useSelectionMenu} from "./selection-menu";
import {selectionAnchor} from "./selection-anchor";

const props = withDefaults(defineProps<{
    editor: Editor | null;
    scroller: HTMLElement | null;
    editing: EditorEditing;
    menus: EditorMenus;
    readonly: boolean;
    binding: string | null;
    /** 批注页边此刻画得出来（输出 33）：`MarkdownControl` 按开关与宽度算好。 */
    marginDrawn: boolean;
    /** 正文上画着批注，缺省画；收起时悬停、点击都不出卡片。 */
    commentsShown?: boolean;
    /** 此刻正在编辑的文件的地址：链接与图片写成相对它的地址（输出 57）。按函数取，换文档不重建。 */
    base: () => string | null;
    /** 同一个地址，响应式的：正文里的 AI 按它读这一章的剧情。控件藏着时为 null。 */
    address: string | null;
    /** 写作景的稿纸：只有它有文末的续写入口与左边的拍标，别处的 Markdown 不是在写正文。 */
    immersive?: boolean;
    /** 在禅模式里：纸面上平时不出块按钮。 */
    zen?: boolean;
    /** 正文最后一段下面、与文字同宽、不占高度的元素：续写入口与拍标画进这里，跟着正文滚。 */
    foot?: HTMLElement | null;
    /** 正文之前、与文字同宽、不占高度的元素：撤回标记画在它上面的留白里。 */
    head?: HTMLElement | null;
    /** 插图能力（输出 54、58）：null 是宿主没有提供，插图卡片只能插入网址的图片。 */
    media: MarkdownMedia | null;
    /** 试写一遍 Markdown 的校验器（供行内改稿收下前兜底）；缺省时按标准方言校验。 */
    validateMarkdown?: (doc: PMNode) => boolean;
}>(), {commentsShown: true});

const text = usePluginText<typeof zhCN>("nbook.markdown");

/** 要输入一段文字的卡片：注音、双语、链接共用 `MarkdownTextPrompt`；插图卡片另有自己的组件。 */
type PromptKind = "ruby" | "bilingual" | "link";
const prompting = ref<PromptKind | null>(null);
const imageOpen = ref(false);
/** 表情选择器（输出 62）：没装表情包插件时为 null，没有按钮、斜杠项与 `:` 补全。 */
const picker = inject(markdownStickerPickerKey, null);
const stickerOpen = ref(false);
/** 卡片与选择器开着：选区菜单不显示，批注浮层不弹。 */
const cardOpen = computed(() => prompting.value !== null || imageOpen.value || stickerOpen.value);
/** 正文里的 AI（docs/specs/workbench/inline-ai.md）：没装那个插件、作者选了“纯手搓”时没有任何入口。 */
const inlineAi = inject(markdownInlineAiKey, null);
const aiLayer = useTemplateRef<InstanceType<typeof MarkdownInlineAi>>("aiLayer");
const selectionMenu = useTemplateRef<InstanceType<typeof MarkdownSelectionMenu>>("selectionMenu");
const aiActive = ref(false);
const aiUndoable = ref(false);
/** 整章的稿占着稿纸底部。 */
const chapterLayer = useTemplateRef<InstanceType<typeof MarkdownAiChapter>>("chapterLayer");
const chapterActive = ref(false);
/** 整章的稿的框让开以后，在稿面最底下留的那一条有多高。 */
const chapterInset = ref(0);
const slashOpen = ref(false);
const aiEnabled = computed(() => inlineAi !== null && props.binding !== null && !props.readonly && inlineAi.assist.value !== "manual");
/** 不能用时不必读这一章的剧情。 */
const chapter = useInlineChapter(inlineAi, computed(() => (aiEnabled.value ? props.address : null)));
const beats = computed(() => chapter.value?.beats.value ?? []);
const unwritten = computed(() => beats.value.filter((beat) => !beat.written));
const deep = computed(() => inlineAi?.assist.value === "deep");
const slashAi = computed(() => (aiEnabled.value ? {beats: unwritten.value, shortcut: props.menus.keyLabel(INLINE_AI_KEY)} : null));
/** 写作助手落盘的改动能从纸顶撤回。它是退路，不是 AI 的入口：纯手搓时助手一样可能改过稿，所以不看辅助程度。 */
const {change: safetyChange, reverted: safetyReverted, busy: safetyBusy, problem: safetyProblem, toggle: toggleSafety} = useAiSafety({
    history: () => inlineAi?.history.value ?? null,
    editor: () => props.editor,
    address: computed(() => (props.immersive === true && !props.readonly ? props.address : null)),
});
/**
 * 文末带子上摆的拍；不画时为 null。只有深度共创画。稿纸底下同时只有一样：正在改稿、有整章的稿等着定、起稿菜单开着、撤回条还在时，带子让开。
 */
const footBeat = computed(() => (deep.value && aiEnabled.value && props.immersive === true && !aiActive.value && !chapterActive.value && !slashOpen.value && !aiUndoable.value ? unwritten.value[0] ?? null : null));
const aiEntries = computed(() => (inlineAi === null || inlineAi.assist.value === "manual" ? null : {shortcut: props.menus.keyLabel(INLINE_AI_KEY), handoff: props.menus.has(HANDOFF_COMMAND)}));
/** 光标在链接里的卡片：有没有“去掉链接”、碰到的几条地址是否不同（不同时不预填、不能确认）。 */
const linkMixed = ref(false);
const commentLayer = useTemplateRef<InstanceType<typeof MarkdownCommentLayer>>("commentLayer");
/** 批注卡片在“写”：选区菜单不显示（同注音卡片开着）。 */
const commentWriting = ref(false);
const {visible: menuOpen, resume: resumeMenu, dismiss: dismissMenu, recheck: recheckMenu} = useSelectionMenu(props, () => cardOpen.value || commentWriting.value);
/** 文末带子上那一拍要留意的事：那一拍真的讲到在场的人还不知道的事才有。 */
const footCaution = computed(() => cautionFor(chapter.value?.knowing.value ?? [], footBeat.value));
/** 右键菜单开着：批注浮层不弹（点在批注文字上时光标会移进去）。 */
const contextOpen = ref(false);
/** 卡片里预填的文字与有没有“移除注音”：按打开那一刻的选区算（输出 9）。 */
const promptInitial = ref("");
const promptRemovable = ref(false);
/** 每打开一次加一：卡片开着时换到另一段注音，读音相同也要清掉写了一半的字。 */
const promptSession = ref(0);
const imageSession = ref(0);

/** 卡片开着时焦点在卡片里，浏览器不画正文的选区：选区画成高亮；链接与插图卡片没有选区时在光标处画一条竖线（输出 52、54）。 */
function hold(editor: Editor, caret: boolean): void {
    if (!holdSelection(editor) && caret) holdCaret(editor);
}

function openPrompt(action: PromptKind | "image" | "sticker"): void {
    const editor = props.editor;
    if (editor === null) return;
    if (action === "image") {
        openImage();
        return;
    }
    if (action === "sticker") {
        openSticker();
        return;
    }
    if (imageOpen.value) imageOpen.value = false;
    if (stickerOpen.value) stickerOpen.value = false;
    const hasRuby = action === "ruby" && props.editing.active("ruby");
    let initial = hasRuby ? selectedRubyText(editor) ?? "" : "";
    let removable = hasRuby;
    linkMixed.value = false;
    if (action === "link") {
        // 光标在链接里、或选区碰到链接：预填地址，多一个“去掉链接”；碰到的几条地址不同时不预填、不能确认。
        const touched = linksTouching(editor);
        const href = sharedHref(touched);
        initial = href ?? "";
        removable = touched.length > 0;
        linkMixed.value = touched.length > 0 && href === null;
    }
    promptInitial.value = initial;
    promptRemovable.value = removable;
    promptSession.value += 1;
    // 卡片开着时又点了一段注音的小字：卡片留着，高亮换到新的选区。新选区是空的（双语只要光标）时 `holdSelection` 不画，
    // 所以先撤掉旧的。
    if (prompting.value !== null) {
        releaseSelection(editor);
        hold(editor, action === "link");
    }
    prompting.value = action;
}

function openImage(): void {
    const editor = props.editor;
    if (editor === null || props.readonly || !props.editing.enabled("image")) return;
    if (prompting.value !== null) prompting.value = null;
    if (stickerOpen.value) stickerOpen.value = false;
    imageSession.value += 1;
    if (imageOpen.value) releaseSelection(editor);
    imageOpen.value = true;
    hold(editor, true);
}

/** 表情选择器（输出 62）：锚在光标（同插图卡片），选区画成高亮、没有选区时光标处画竖线，与别的卡片互斥。 */
function openSticker(): void {
    const editor = props.editor;
    if (editor === null || picker === null || props.readonly || !props.editing.enabled("sticker")) return;
    if (prompting.value !== null) prompting.value = null;
    if (imageOpen.value) imageOpen.value = false;
    if (stickerOpen.value) releaseSelection(editor);
    stickerOpen.value = true;
    hold(editor, true);
}

watch(prompting, (now, before) => {
    const editor = props.editor;
    if (editor === null) return;
    if (now !== null && before === null) hold(editor, now === "link");
    else if (now === null) releaseSelection(editor);
}, {flush: "sync"});
watch(imageOpen, (now) => {
    const editor = props.editor;
    if (editor === null) return;
    if (now) hold(editor, true);
    else releaseSelection(editor);
}, {flush: "sync"});
watch(stickerOpen, (now) => {
    const editor = props.editor;
    if (editor === null || now) return;
    releaseSelection(editor);
}, {flush: "sync"});

/**
 * 点注音小字：选中这段注音，打开修改（输出 9）。按下就处理、不让浏览器再处理这次按下：小字里放不下光标。带修饰键的按下
 * （Shift 扩展选区、macOS 上 Ctrl 加点是右键）照常交给浏览器与编辑器。
 */
function onPointerDown(event: PointerEvent): void {
    const editor = props.editor;
    if (editor === null || props.readonly || event.button !== 0) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !selectRubyAt(editor, event.target)) return;
    event.preventDefault();
    openPrompt("ruby");
}
/**
 * Ctrl+K（macOS 上 ⌘K）开链接卡片（输出 52）：只在焦点在正文里时（属性面板的输入框里不算）；只读、输入法组字中、此刻不能加链接
 * （代码块里）时不响应，浏览器自己的 Ctrl+K（地址栏搜索）也不拦。
 */
function onKeyDown(event: KeyboardEvent): void {
    const editor = props.editor;
    if (editor === null || props.readonly || event.isComposing) return;
    if (!(event.target instanceof Node) || !editor.view.dom.contains(event.target)) return;
    // Alt+F10 走进选区菜单（富文本编辑器通用的键）。
    if (event.key === "F10" && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && menuOpen.value) {
        event.preventDefault();
        selectionMenu.value?.focus();
        return;
    }
    // 改写与续写（Ctrl+J）：开着时再按是回到输入框（焦点已在改写框里时由它自己接）。开不了（代码块里、已在审阅）时不拦。
    if (aiEntries.value !== null && props.menus.keyMatches(INLINE_AI_KEY, event)) {
        catchUpSelection(editor);
        if (aiLayer.value?.open({task: editor.state.selection.empty ? "continue" : "rewrite"}) === true) event.preventDefault();
        return;
    }
    if (!props.menus.matches("link", event)) return;
    catchUpSelection(editor);
    if (!props.editing.enabled("link")) return;
    event.preventDefault();
    openPrompt("link");
}
let detach: (() => void) | null = null;
watch(() => props.scroller, (scroller) => {
    detach?.();
    detach = null;
    if (scroller === null) return;
    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("keydown", onKeyDown);
    detach = () => {
        scroller.removeEventListener("pointerdown", onPointerDown);
        scroller.removeEventListener("keydown", onKeyDown);
    };
}, {immediate: true});
onBeforeUnmount(() => detach?.());
/** `+` 刚插入、还只有 `/` 的那一块：斜杠菜单放弃时删掉（输出 15）。选了一项时 `/` 已经被删掉，这里按内容判断，不会误删。 */
let insertedBlock: number | null = null;
function onInserted(pos: number): void {
    insertedBlock = pos;
}
function onSlashClosed(): void {
    if (insertedBlock !== null && props.editor !== null) removeSlashBlock(props.editor, insertedBlock);
    insertedBlock = null;
}

/** 起稿时替作者空出来的那一段：稿子没写进来就收掉它，不留一个空行。 */
let blankBlock: number | null = null;
function removeBlank(): void {
    const {editor} = props;
    const pos = blankBlock;
    blankBlock = null;
    if (editor === null || pos === null) return;
    const node = editor.state.doc.nodeAt(pos);
    if (node === null || node.type.name !== "paragraph" || node.content.size > 0 || editor.state.doc.childCount < 2) return;
    editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize).setMeta("addToHistory", false));
}
function startDraft(beat: InlineBeat | null): void {
    blankBlock = insertedBlock;
    if (aiLayer.value?.open(beat === null ? {task: "continue", start: true} : {task: "beat", beat, start: true}) !== true) removeBlank();
}
/** 光标放到全文末尾；最后一块放不了字（表格、图、代码）时在后面空出一段。 */
function caretToEnd(editor: Editor): void {
    const {doc, schema} = editor.state;
    const last = doc.lastChild;
    const tr = editor.state.tr.setMeta("addToHistory", false);
    if (last === null || !last.isTextblock || last.type.spec.code === true) {
        blankBlock = doc.content.size;
        tr.insert(doc.content.size, schema.nodes.paragraph!.create());
    }
    editor.view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)));
}
function continueAtEnd(beat: InlineBeat): void {
    const {editor} = props;
    if (editor === null) return;
    caretToEnd(editor);
    if (aiLayer.value?.open({task: "beat", beat, start: true}) !== true) removeBlank();
}
/** 按批注改写：选中它批注的文字，意见填进要求里（草稿扩成整句并关联批注，收下时同一步标已处理）；发不发、改不改要求由作者决定。 */
function rewriteFromComment(info: CommentInfo): void {
    const {editor} = props;
    const first = info.segments[0];
    if (editor === null || first === undefined) return;
    const {doc, tr} = editor.state;
    editor.view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(first.from), doc.resolve(info.segments.at(-1)!.to))));
    aiLayer.value?.open({task: "rewrite", instruction: info.body.trim(), comment: info});
}
/** 在文末另起一段打 `/`，等于替作者打开起稿菜单；放弃时这一段收掉（同块按钮的 `+`）。 */
function pickBeat(): void {
    const {editor} = props;
    if (editor === null) return;
    const {doc} = editor.state;
    const target = doc.lastChild === null ? null : blockAt(doc, doc.content.size - 1);
    if (target === null) return;
    editor.commands.focus(null, {scrollIntoView: false});
    onInserted(insertSlashBlock(editor, target, "after"));
    editor.commands.scrollIntoView();
}
const anchor = computed(() => (props.editor === null ? null : selectionAnchor(props.editor, props.scroller)));
/** 输入卡片各自的文字：标题（输入框的读屏名称）、移除的动作与它的图标。 */
const PROMPTS: Readonly<Record<PromptKind, {readonly label: string; readonly remove: "ruby-remove" | "link-remove"; readonly removeIcon?: string}>> = {
    ruby: {label: "promptRuby", remove: "ruby-remove"},
    bilingual: {label: "promptBilingual", remove: "ruby-remove"},
    link: {label: "promptLink", remove: "link-remove", removeIcon: "i-lucide-unlink"},
};
const promptSpec = computed(() => (prompting.value === null ? null : PROMPTS[prompting.value]));
const promptLabel = computed(() => (promptSpec.value === null ? "" : props.menus.label(promptSpec.value.label)));
const promptRemoveLabel = computed(() => (promptSpec.value === null || !promptRemovable.value ? undefined : props.menus.title(promptSpec.value.remove)));
const linkAccepts = (text: string): boolean => linkRequest(text, props.base()) !== null;

// 换文档、变只读：弹层的选区已经不是打开时那份（Spec 的“时序与寿命”）；`+` 插入的位置也作废。
watch(() => [props.binding, props.readonly] as const, () => {
    prompting.value = null;
    imageOpen.value = false;
    stickerOpen.value = false;
    insertedBlock = null;
}, {flush: "sync"});

function submit(text: string): void {
    const action = prompting.value;
    prompting.value = null;
    if (action === null) return;
    if (action !== "link") {
        props.menus.run(action, {text});
        return;
    }
    const request = linkRequest(text, props.base());
    if (request === null) return;
    props.menus.run("link", {href: request.href, label: request.label});
    props.editor?.commands.focus();
}
function cancel(): void {
    prompting.value = null;
    props.editor?.commands.focus();
}
function remove(): void {
    const spec = promptSpec.value;
    prompting.value = null;
    if (spec === null) return;
    props.menus.run(spec.remove);
    if (spec.remove === "link-remove") props.editor?.commands.focus();
}

/** 插图卡片选定了一张图：作品里的图写成相对当前文件的地址，说明取文件名（输出 54、57）；网址的图原样。 */
function insertImage(image: {readonly address: string | null; readonly url: string | null; readonly name: string}): void {
    imageOpen.value = false;
    const src = image.url ?? (image.address === null ? null : relativeTarget(props.base(), image.address, nbookTargets) ?? image.address);
    if (src === null) return;
    const alt = image.url === null ? altOfName(image.name) : altOfUrl(image.url);
    props.menus.run("image", {src, alt});
    props.editor?.commands.focus();
}
function cancelImage(): void {
    imageOpen.value = false;
    props.editor?.commands.focus();
}

/**
 * 选择器里选了表情：插在光标处、记进最近用过（输出 41、43）。用控件的编辑动作（与命令 `nbook.edit.sticker` 同一个实现）而不经命令
 * 服务：要同步知道插进去没有，按住 Shift 连着插时光标已在表情后面，竖线马上跟着挪过去。
 */
function pickSticker(item: StickerPickerItem, keepOpen: boolean): void {
    const editor = props.editor;
    if (editor === null || picker === null) return;
    releaseSelection(editor);
    if (props.editing.run("sticker", {text: item.raw})) picker.used(item);
    if (keepOpen) {
        hold(editor, true);
        return;
    }
    stickerOpen.value = false;
    editor.commands.focus();
}
/** 选择器关上：Esc 时焦点回正文；焦点离开面板（点了别的控件、Tab 出去）时焦点已在别处，不抢回来。 */
function closeSticker(reason: "escape" | "blur"): void {
    stickerOpen.value = false;
    if (reason === "escape") props.editor?.commands.focus();
}

defineExpose({
    /** 工具栏的“⋯”里点了注音、双语、链接或图片。 */
    prompt: openPrompt,
    /** 控件要换到别的文档了：没定的改稿先存起来。要在收掉编辑状态之前调。 */
    parkDraft: () => aiLayer.value?.park(),
    /** 正文要换成 `source` 了：是不是把画着的整章新稿写了进去，在这里收下的还是别处。见 `chapter-paper.ts`。 */
    draftLanding: (state: EditorState, source: string) => chapterLayer.value?.landing(state, source) ?? null,
    draftLanded: () => chapterLayer.value?.landed(),
});
</script>

<template>
    <MarkdownSlashMenu
        :editor="props.editor"
        :scroller="props.scroller"
        :editing="props.editing"
        :menus="props.menus"
        :readonly="props.readonly"
        :binding="props.binding"
        :ai="slashAi"
        @prompt="openPrompt"
        @draft="startDraft"
        @open="(open) => { slashOpen = open; }"
        @closed="onSlashClosed"
    />
    <MarkdownStickerMenu
        v-if="picker !== null"
        :editor="props.editor"
        :scroller="props.scroller"
        :readonly="props.readonly"
        :binding="props.binding"
        :picker="picker"
    />
    <MarkdownBlockGutter
        :editor="props.editor"
        :scroller="props.scroller"
        :editing="props.editing"
        :menus="props.menus"
        :readonly="props.readonly"
        :binding="props.binding"
        :quiet="props.zen === true"
        @inserted="onInserted"
        @comment="(block) => (block === null ? commentLayer?.beginAdd() : commentLayer?.beginAddBlock(block))"
    />
    <MarkdownContextMenu
        :editor="props.editor"
        :scroller="props.scroller"
        :editing="props.editing"
        :menus="props.menus"
        :readonly="props.readonly"
        :binding="props.binding"
        @comment="commentLayer?.beginAdd()"
        @open="(open) => { contextOpen = open; }"
    />
    <MarkdownCommentLayer
        ref="commentLayer"
        :editor="props.editor"
        :scroller="props.scroller"
        :editing="props.editing"
        :menus="props.menus"
        :readonly="props.readonly"
        :binding="props.binding"
        :blocked="cardOpen || contextOpen || aiActive"
        :margin-drawn="props.marginDrawn"
        :hidden="!props.commentsShown"
        :rewrite-label="aiEnabled ? text('ai.fromComment') : null"
        @writing="(writing) => { commentWriting = writing; }"
        @added="dismissMenu"
        @rewrite="rewriteFromComment"
    />
    <MarkdownTextPrompt
        :open="prompting !== null"
        :session="promptSession"
        :anchor="anchor"
        :label="promptLabel"
        :confirm-label="props.menus.label('promptConfirm')"
        :initial="promptInitial"
        :remove-label="promptRemoveLabel"
        :remove-icon="promptSpec?.removeIcon"
        :wide="prompting === 'link'"
        :locked="prompting === 'link' && linkMixed"
        :accepts="prompting === 'link' ? linkAccepts : undefined"
        @submit="submit"
        @cancel="cancel"
        @remove="remove"
        @dismiss="prompting = null"
    />
    <MarkdownImageCard
        :open="imageOpen"
        :session="imageSession"
        :anchor="anchor"
        :menus="props.menus"
        :media="props.media"
        :current="props.base()"
        @insert="insertImage"
        @cancel="cancelImage"
        @dismiss="imageOpen = false"
    />
    <MarkdownStickerCard
        v-if="picker !== null"
        :open="stickerOpen"
        :anchor="anchor"
        :picker="picker"
        @pick="pickSticker"
        @close="closeSticker"
    />
    <MarkdownInlineAi
        ref="aiLayer"
        :editor="props.editor"
        :scroller="props.scroller"
        :menus="props.menus"
        :service="inlineAi"
        :enabled="aiEnabled"
        :binding="props.binding"
        :chapter="chapter"
        :address="props.address"
        :menu-open="menuOpen"
        :inset="chapterInset"
        :chapter-active="chapterActive"
        :validate="props.validateMarkdown"
        @active="(active) => { aiActive = active; }"
        @undoable="(undoable) => { aiUndoable = undoable; }"
        @done="(wrote) => { if (wrote) blankBlock = null; else removeBlank(); }"
        @resume="resumeMenu"
    >
        <template #menu="{room}">
            <MarkdownSelectionMenu
                ref="selectionMenu"
                :editing="props.editing"
                :menus="props.menus"
                :readonly="props.readonly"
                :ai="aiEntries"
                :room="room"
                @ai="(action) => aiLayer?.act(action)"
                @prompt="(action) => (action === 'comment' ? commentLayer?.beginAdd() : openPrompt(action))"
                @refocus="props.editor?.view.focus()"
                @left="recheckMenu"
            />
        </template>
    </MarkdownInlineAi>
    <MarkdownAiChapter
        v-if="inlineAi !== null"
        ref="chapterLayer"
        :editor="props.editor"
        :scroller="props.scroller"
        :menus="props.menus"
        :service="inlineAi"
        :address="aiEnabled ? props.address : null"
        :binding="props.binding"
        :aside="aiActive || aiUndoable"
        @active="(active) => { chapterActive = active; }"
        @inset="(height) => { chapterInset = height; }"
    />
    <Teleport v-if="props.head != null && safetyChange !== null" :to="props.head">
        <div class="markdown-ai-head">
            <MarkdownAiSafety :change="safetyChange" :reverted="safetyReverted" :busy="safetyBusy" :problem="safetyProblem" @toggle="toggleSafety" />
        </div>
    </Teleport>
    <Teleport v-if="props.foot != null" :to="props.foot">
        <Transition name="markdown-ai-foot">
            <div v-if="footBeat !== null" class="markdown-ai-foot">
                <MarkdownAiContinue :beat="footBeat" :caution="footCaution" @beat="continueAtEnd(footBeat)" @pick="pickBeat" />
            </div>
        </Transition>
        <MarkdownAiBeats v-if="deep && aiEnabled && props.immersive === true && props.editor !== null && props.scroller !== null" :editor="props.editor" :beats="beats" :origin="props.foot" :scroller="props.scroller" />
    </Teleport>
</template>

<style scoped>
.markdown-ai-head {
    position: absolute;
    right: 0;
    bottom: 18px;
}

.markdown-ai-foot {
    position: absolute;
    top: 24px;
    right: 0;
    left: 0;
    display: flex;
    justify-content: center;
    container-type: inline-size;
}

/* 离场不做动画：让位给的那一样（改写框、菜单）当即出现，两样不能叠着。 */
.markdown-ai-foot-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.markdown-ai-foot-enter-from {
    opacity: 0;
}
</style>
