<script setup lang="ts">
import "@notnotype/nb-markdown/markdown.css";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {createMarkdownEditorExtensions, imageFilesOf, listComments, MARKDOWN_HOST_TRANSACTION} from "@notnotype/nb-markdown/editor";
import {codecFor} from "@notnotype/nb-markdown/language";
import type {MarkdownCodec, SourceMap} from "@notnotype/nb-markdown/language";
import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import type {EditorView} from "@tiptap/pm/view";
import {markRaw, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {useNovelsText} from "../../text";
import {StudioEditorKeys} from "./editor-keys";
import {sanitizePastedHtml, SITE_LINK_PROTOCOLS, siteMarkdownLanguage} from "./editor-language";
import {countCodePoints, RELOAD_TRANSACTION_META, trackComposition, WORD_COUNT_DEBOUNCE_MS, WRITE_DEBOUNCE_MS} from "./editor-model";
import type {StudioEditorFlushResult, StudioEditorStats} from "./editor-model";

const props = withDefaults(
    defineProps<{
        /** 章节正文（Markdown）。页面换成与编辑器上一次交出的不同的文字时，编辑器整篇重读（不进撤销栈）。 */
        readonly modelValue: string;
        /** 只读：作品已下架等。 */
        readonly readonly?: boolean;
    }>(),
    {readonly: false},
);

const emit = defineEmits<{
    /** 作者停手后（组字结束后）交出新稿；写不出 Markdown 时不触发。 */
    (event: "update:modelValue", text: string): void;
    /** 字数、码点数、批注数、是否超限、是否写不出：任何一项变了就整体重发。 */
    (event: "stats", stats: StudioEditorStats): void;
    /** 一句给作者看的提示（图片被拦），由页面放进状态轨。 */
    (event: "notice", message: string): void;
}>();

const t = useNovelsText();
const mount = ref<HTMLElement | null>(null);
const unwritable = ref(false);

let editor: Editor | null = null;
/** 交给工具条与浮层用的编辑器实例（`defineExpose` 的 `editor`）：挂载后有值，卸载时清空。 */
const editorRef = shallowRef<Editor | null>(null);
let codec: MarkdownCodec | null = null;
let map: SourceMap | null = null;
/** 编辑器最近一次交出的、或页面最近一次给进来的文字：与它相同的写出和 `modelValue` 都不再重复处理。 */
let lastText = props.modelValue;
/** 为真时的事务是宿主自己做的（读入、回填写法），不算作者的编辑。 */
let quiet = false;
/**
 * 输入法组字中。只看自己挂在可编辑区上的 `compositionstart`/`compositionend`，不看 ProseMirror 的 `view.composing`：后者同样只靠
 * `compositionend` 复位，取消组字却不发 `compositionend` 的浏览器会让两者一起卡住。兜底见 `trackComposition` 与失焦。
 */
let composing = false;
let pendingWriteAfterCompose = false;
/** 有作者的改动还没交出（含写不出的）：`flush` 没有可写的就直接算已是最新，只读时也一样。 */
let dirty = false;
/** `settled()` 等着组字结束的人。 */
let settleWaiters: (() => void)[] = [];
let writeTimer = 0;
let wordsTimer = 0;
/** `wordCount` 算的是哪一份文字：同一份不重算。 */
let countedText: string | null = null;
let stats: StudioEditorStats = {wordCount: 0, codePointCount: 0, commentCount: 0, overLimit: false, unwritable: false};

/** 页面挂上后至少收到一次，哪怕全是初值。 */
let reported = false;

function publish(next: Partial<StudioEditorStats>): void {
    const merged = {...stats, ...next};
    if (reported && merged.wordCount === stats.wordCount && merged.codePointCount === stats.codePointCount && merged.commentCount === stats.commentCount && merged.overLimit === stats.overLimit && merged.unwritable === stats.unwritable) return;
    stats = merged;
    reported = true;
    emit("stats", stats);
}

function setUnwritable(value: boolean): void {
    unwritable.value = value;
    publish({unwritable: value});
}

/** 码点数、是否超限与批注数在每次写出时数一遍；字数先沿用上一次的，停手后再补（`WORD_COUNT_DEBOUNCE_MS`）。 */
function refreshStats(text: string, immediateWords: boolean): void {
    const codePointCount = countCodePoints(text);
    publish({
        codePointCount,
        overLimit: codePointCount > NOVELS_LIMITS.chapterContentMax,
        commentCount: editor === null ? 0 : listComments(editor.state.doc).length,
    });
    window.clearTimeout(wordsTimer);
    wordsTimer = 0;
    if (countedText === text) return;
    const count = (): void => {
        wordsTimer = 0;
        countedText = lastText;
        publish({wordCount: countWords(lastText, BUILTIN_DIALECT_TABLE)});
    };
    if (immediateWords) count();
    else wordsTimer = window.setTimeout(count, WORD_COUNT_DEBOUNCE_MS);
}

/** 宿主自己改文档（读入、回填写法）：不进撤销栈，也不当作作者的编辑。 */
function quietly(change: (tr: Transaction) => void, extraMeta?: string): void {
    if (editor === null) return;
    quiet = true;
    try {
        const tr = editor.state.tr;
        change(tr);
        tr.setMeta("addToHistory", false);
        tr.setMeta(MARKDOWN_HOST_TRANSACTION, true);
        if (extraMeta !== undefined) tr.setMeta(extraMeta, true);
        if (tr.steps.length > 0) editor.view.dispatch(tr);
    } finally {
        quiet = false;
    }
}

/**
 * 把编辑器的文档写成 Markdown 交给页面，返回结果见 `StudioEditorFlushResult`。`force` 用于之后没有机会再补写的时刻（失焦、卸载、
 * 切到只读）：这时组字状态已经没有意义，直接用当前文档写出。
 *
 * 不变量：`codec.write` 失败时不交出任何文字（更不交出上一版当作新稿）；失败后作者再改、写得出了就自然恢复。
 */
function flushNow(force: boolean): StudioEditorFlushResult {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    if (editor === null || codec === null || map === null) return "flushed";
    if (composing && !force) {
        pendingWriteAfterCompose = true;
        return "composing";
    }
    if (!dirty) return "flushed";
    pendingWriteAfterCompose = false;
    const written = codec.write(editor.state.doc, map);
    if (!written.ok) {
        setUnwritable(true);
        return "unwritable";
    }
    setUnwritable(false);
    dirty = false;
    if (written.text !== lastText) {
        lastText = written.text;
        emit("update:modelValue", written.text);
    }
    // 写出被接受：把重新写出的块实际用的写法回填到节点上，没改过的块下次仍写回原字节。
    quietly((tr) => written.accept(tr));
    refreshStats(written.text, false);
    return "flushed";
}

function scheduleWrite(): void {
    if (props.readonly) return;
    if (composing) {
        pendingWriteAfterCompose = true;
        return;
    }
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => flushNow(false), WRITE_DEBOUNCE_MS);
}

function releaseSettled(): void {
    const waiters = settleWaiters;
    settleWaiters = [];
    for (const release of waiters) release();
}

/** 组字结束（`compositionend`、失焦、兜底）：补上组字期间顺延的写出，放行 `settled()` 的等待者。 */
function endComposition(): void {
    composing = false;
    // 组字结束的事件先于编辑器处理最后一次输入：等一个微任务，补上组字期间顺延的写出。
    queueMicrotask(() => {
        if (pendingWriteAfterCompose) scheduleWrite();
        releaseSettled();
    });
}

/** 页面换了整篇（载入远端草稿等）：只换不同的那一段，不进撤销栈。 */
function reload(text: string): void {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    pendingWriteAfterCompose = false;
    dirty = false;
    lastText = text;
    setUnwritable(false);
    if (editor === null || codec === null) return;
    quietly((tr) => {
        map = codec!.reload(tr, text);
    }, RELOAD_TRANSACTION_META);
    refreshStats(text, true);
}

watch(
    () => props.modelValue,
    (value) => {
        if (value !== lastText) reload(value);
    },
);

watch(
    () => props.readonly,
    (readonly) => {
        // 变成只读之后 `scheduleWrite` 不再排写出：还没交出的改动趁现在交出。
        if (readonly && dirty) flushNow(true);
        editor?.setEditable(!readonly, false);
    },
);

function notify(key: "studio.editor.pasteImageIgnored" | "studio.editor.pasteImageRemoved"): void {
    emit("notice", t(key));
}

/** 站点没有图片：只有图的粘贴整个拦下；带文字的粘贴放行，`<img>` 在 `transformPastedHTML` 里去掉。 */
function handlePaste(_view: EditorView, event: ClipboardEvent): boolean {
    if (props.readonly) return true;
    const data = event.clipboardData;
    if (data === null) return false;
    // 只有图（截图、从文件管理器复制文件）的判据与应用上传图片时同一个。
    if (imageFilesOf(data) !== null) {
        event.preventDefault();
        notify("studio.editor.pasteImageIgnored");
        return true;
    }
    if (/<img\b/iu.test(data.getData("text/html"))) notify("studio.editor.pasteImageRemoved");
    return false;
}

/** 拖进来的文件：任何文件都拦下默认动作（不拦的话浏览器会离开页面去打开它，未交出的输入随之丢失）；图片再提示作者。 */
function hasFiles(data: DataTransfer | null): data is DataTransfer {
    return data !== null && (data.files.length > 0 || Array.from(data.types ?? []).includes("Files"));
}

function handleDrop(_view: EditorView, event: DragEvent): boolean {
    const data = event.dataTransfer;
    if (!hasFiles(data)) return false;
    event.preventDefault();
    if (Array.from(data.files).some((file) => file.type.startsWith("image/"))) notify("studio.editor.pasteImageIgnored");
    return true;
}

/** ProseMirror 只在可编辑时处理拖放；只读（和落在稿面之外的空白）时同样要拦下文件的默认动作。 */
function blockFileDrop(event: DragEvent): void {
    if (hasFiles(event.dataTransfer)) event.preventDefault();
}

onMounted(() => {
    if (mount.value === null) return;
    const language = siteMarkdownLanguage();
    const created = new Editor({
        element: mount.value,
        extensions: [
            ...createMarkdownEditorExtensions({
                language,
                placeholder: t("studio.editor.placeholder"),
                host: {base: () => null, assets: null, chips: defaultChipEnv},
                commentMarkerLabel: t("studio.editor.commentMarker"),
                // 站点不收图片与表情，章节没有 frontmatter（`---` 是场景分隔），链接只认三种协议（输出 26a）。
                imagePaste: false,
                imageInput: false,
                stickers: false,
                frontmatter: false,
                linkProtocols: SITE_LINK_PROTOCOLS,
            }),
            StudioEditorKeys,
        ],
        // 节点视图在读入文档时建，宿主要先放好：先以空文档建编辑器，再换成读入的文档。
        content: "",
        editable: !props.readonly,
        editorProps: {
            attributes: {"class": "nb-markdown se-prose", "aria-label": t("studio.editor.ariaLabel"), "data-studio-editor-body": ""},
            transformPastedHTML: sanitizePastedHtml,
            handlePaste,
            handleDrop,
        },
    });
    // 编辑器内部有原生对象（MutationObserver）：不能被 Vue 代理。
    editor = markRaw(created);
    editorRef.value = editor;
    codec = codecFor(created.schema, language);
    // 读入的文档就是编辑器的文档（同一个 schema）：原文对照登记在这些节点上，没改过的块写回原字节。
    const read = codec.read(props.modelValue);
    map = read.map;
    created.view.updateState(EditorState.create({doc: read.doc, plugins: created.state.plugins}));
    created.on("transaction", ({transaction}) => {
        if (quiet || !transaction.docChanged) return;
        dirty = true;
        scheduleWrite();
    });
    // 组字的判断与控制器共用（`trackComposition`）；编辑器随组件销毁，监听不必撤。
    const compositionTracker = trackComposition(created.view.dom, {
        onStart: () => {
            composing = true;
        },
        onEnd: endComposition,
    });
    created.on("blur", () => {
        // 失焦时浏览器已结束组字（有的不补发 `compositionend`）：不再等它。
        compositionTracker.endIfActive();
        flushNow(true);
    });
    mount.value.addEventListener("drop", blockFileDrop as EventListener);
    refreshStats(lastText, true);
});

onBeforeUnmount(() => {
    // 离开前把还没写出的补交出去：页面此刻仍在，能收到。此后没有机会补写，组字中也直接写；写不出的只能放弃（`stats.unwritable` 已报过）。
    flushNow(true);
    releaseSettled();
    window.clearTimeout(writeTimer);
    window.clearTimeout(wordsTimer);
    editorRef.value = null;
    editor?.destroy();
    editor = null;
});

defineExpose({
    /** 编辑器实例（挂载前与卸载后为 null）：工具条与浮层吃它。含原生对象，不要放进响应式。 */
    editor: editorRef,
    focus: (): void => {
        editor?.commands.focus();
    },
    reload,
    flush: (): StudioEditorFlushResult => flushNow(false),
    settled: (): Promise<void> => (composing ? new Promise<void>((resolve) => settleWaiters.push(resolve)) : Promise.resolve()),
    isComposing: (): boolean => composing,
});
</script>

<template>
    <div class="se" :class="{'se--unwritable': unwritable}" :style="{'--se-bilingual-empty': JSON.stringify(t('studio.editor.bilingualEmpty'))}" data-studio-editor>
        <div ref="mount" class="se-mount" />
    </div>
</template>

<style scoped>
/* 稿面排版：字体与行距沿用原来的正文文本框（`--font-display`），呼应阅读器的素笺版刻。 */
.se {
    position: relative;
    border-radius: var(--radius-inline);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

/* 写不出的提示只画颜色，不动盒模型：内边距一变，正文折行与光标位置跟着跳（输出 26d：状态切换不推动稿面）。
   左侧的细条画在稿面外沿的留白里（伪元素绝对定位，不占流）。 */
.se::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(var(--space-3) * -1);
    width: calc(var(--border-w) * 2);
    background-color: var(--status-danger);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.se--unwritable {
    background-color: color-mix(in srgb, var(--status-danger-bg) 38%, transparent);
}

.se--unwritable::before {
    opacity: 1;
}

.se-mount :deep(.se-prose) {
    min-height: 300px;
    outline: none;
    font-family: var(--font-display);
    font-size: 16.5px;
    font-weight: var(--weight-normal);
    line-height: 1.92;
    color: var(--page-ink, var(--text-main));
    --markdown-font-size: 16.5px;
    --markdown-line-height: 1.92;
    --markdown-block-gap: 1em;
    overflow-wrap: break-word;
    line-break: strict;
}

.se-mount :deep(.se-prose p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    color: var(--text-muted);
    pointer-events: none;
}

.se-mount :deep(.se-prose strong),
.se-mount :deep(.se-prose b) {
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

/* 中文不做机械斜体剪切，强调切换楷体字面。 */
.se-mount :deep(.se-prose em),
.se-mount :deep(.se-prose i) {
    font-style: normal;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink, var(--text-main)) 90%, var(--accent-main));
}

.se-mount :deep(.se-prose del),
.se-mount :deep(.se-prose s) {
    color: var(--text-muted);
}

.se-mount :deep(.se-prose h1),
.se-mount :deep(.se-prose h2),
.se-mount :deep(.se-prose h3) {
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
    line-height: 1.4;
    color: var(--page-ink, var(--text-main));
}

.se-mount :deep(.se-prose h1),
.se-mount :deep(.se-prose h2) {
    font-size: var(--text-xl);
}

.se-mount :deep(.se-prose h3) {
    font-size: 17px;
}

.se-mount :deep(.se-prose sub),
.se-mount :deep(.se-prose sup) {
    font-size: var(--text-2xs);
}

.se-mount :deep(.se-prose code),
.se-mount :deep(.se-prose code *),
.se-mount :deep(.se-prose pre),
.se-mount :deep(.se-prose pre *),
.se-mount :deep(.se-prose .nb-html-block),
.se-mount :deep(.se-prose .nb-raw-inline-html) {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    border-radius: var(--radius-inline);
}

.se-mount :deep(.se-prose .nb-comment-marker[data-count]::after) {
    font-weight: var(--weight-medium);
}

.se-mount :deep(.se-prose pre) {
    padding: var(--space-4) var(--space-5);
    border: var(--border-w) solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-main) 55%, var(--page-surface, var(--bg-panel)));
}

/* 引文：左上直角书钩加渐隐淡墨丝。 */
.se-mount :deep(.se-prose blockquote) {
    position: relative;
    margin: 0;
    padding: var(--space-3) var(--space-5) var(--space-3) var(--space-7);
    border: 0;
    background-color: transparent;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink, var(--text-main)) 84%, var(--page-surface, var(--bg-panel)));
}

.se-mount :deep(.se-prose blockquote::before) {
    content: "";
    position: absolute;
    top: var(--space-4);
    left: var(--space-2);
    width: 9px;
    height: 9px;
    border-top: calc(var(--border-w) * 2) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 36%, transparent);
    border-left: calc(var(--border-w) * 2) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 36%, transparent);
    pointer-events: none;
}

.se-mount :deep(.se-prose blockquote::after) {
    content: "";
    position: absolute;
    top: calc(var(--space-4) + 12px);
    bottom: var(--space-3);
    left: var(--space-2);
    width: var(--border-w);
    background-image: linear-gradient(to bottom, color-mix(in srgb, var(--page-ink, var(--text-main)) 24%, transparent), transparent);
    pointer-events: none;
}

/* 提示块：素笺通眉栏线，不铺整块饱和底色、不贴左侧粗色条。 */
.se-mount :deep(.se-prose .nb-callout) {
    --se-callout-tone: color-mix(in srgb, var(--status-info) 70%, var(--page-ink, var(--text-main)));
    --se-callout-rule: color-mix(in srgb, var(--status-info) 38%, var(--divider));
    border: 0;
    border-top: var(--border-w) solid var(--se-callout-rule);
    border-bottom: var(--border-w) solid var(--se-callout-rule);
    border-radius: initial;
    background-color: transparent;
    padding: var(--space-4) var(--space-2);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-3);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.se-mount :deep(.se-prose .nb-callout--tip) {
    --se-callout-tone: color-mix(in srgb, var(--status-success) 68%, var(--page-ink, var(--text-main)));
    --se-callout-rule: color-mix(in srgb, var(--status-success) 40%, var(--divider));
    border-bottom-style: dashed;
}

.se-mount :deep(.se-prose .nb-callout--important) {
    --se-callout-tone: var(--accent-text);
    --se-callout-rule: color-mix(in srgb, var(--accent-main) 40%, var(--divider));
}

.se-mount :deep(.se-prose .nb-callout--warning) {
    --se-callout-tone: color-mix(in srgb, var(--status-warning) 72%, var(--page-ink, var(--text-main)));
    --se-callout-rule: color-mix(in srgb, var(--status-warning) 44%, var(--divider));
    border-bottom-style: double;
    border-bottom-width: calc(var(--border-w) * 3);
}

.se-mount :deep(.se-prose .nb-callout--caution) {
    --se-callout-tone: color-mix(in srgb, var(--status-danger) 74%, var(--page-ink, var(--text-main)));
    --se-callout-rule: color-mix(in srgb, var(--status-danger) 48%, var(--divider));
    border-bottom-style: double;
    border-bottom-width: calc(var(--border-w) * 3);
}

.se-mount :deep(.se-prose .nb-callout__title) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--se-callout-tone);
    margin-bottom: var(--space-2);
}

/* 双语对照：原文上方的弱色译文与极淡边界。 */
.se-mount :deep(.se-prose .nb-bilingual-block) {
    padding: var(--space-3) var(--space-4);
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-2);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.se-mount :deep(.se-prose .nb-bilingual-block::before) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
    margin-bottom: var(--space-2);
}

/* 译文还没填：用目录里的文字提示（`content` 取不到目录，由根上的自定义属性带进来）。 */
.se-mount :deep(.se-prose .nb-bilingual-block[data-bilingual-text=""]::before) {
    content: var(--se-bilingual-empty);
    color: var(--text-muted);
}

.se-mount :deep(.se-prose align) {
    padding-block: var(--space-1);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-2);
    border-radius: var(--radius-inline);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.se-mount :deep(.se-prose [data-dialect-active="true"]) {
    outline-color: color-mix(in srgb, var(--accent-main) 46%, transparent);
}

/* 分隔线：居中淡墨细丝。 */
.se-mount :deep(.se-prose hr) {
    border: 0;
    height: var(--space-5);
    width: min(14em, 64%);
    margin: var(--space-4) auto;
    background-image:
        linear-gradient(135deg, transparent 42%, color-mix(in srgb, var(--page-ink, var(--text-main)) 42%, transparent) 42%, color-mix(in srgb, var(--page-ink, var(--text-main)) 42%, transparent) 58%, transparent 58%),
        linear-gradient(to right, transparent, color-mix(in srgb, var(--page-ink, var(--text-main)) 22%, transparent) 78%, transparent),
        linear-gradient(to left, transparent, color-mix(in srgb, var(--page-ink, var(--text-main)) 22%, transparent) 78%, transparent);
    background-size: 7px 7px, calc(50% - 14px) var(--border-w), calc(50% - 14px) var(--border-w);
    background-position: center, left center, right center;
    background-repeat: no-repeat;
}

.se-mount :deep(.se-prose mark),
.se-mount :deep(.se-prose .nb-comment-current) {
    border-radius: var(--radius-inline);
}

.se-mount :deep(.se-prose a) {
    color: var(--accent-text);
    text-decoration: underline;
    text-underline-offset: 0.22em;
    text-decoration-color: color-mix(in srgb, var(--accent-main) 42%, transparent);
}

.se-mount :deep(.se-prose .nb-ruby-text) {
    cursor: pointer;
    font-size: var(--text-2xs);
}

@media (prefers-reduced-motion: reduce) {
    .se,
    .se::before,
    .se-mount :deep(.se-prose .nb-callout),
    .se-mount :deep(.se-prose .nb-bilingual-block),
    .se-mount :deep(.se-prose align) {
        transition-duration: 0.01ms;
    }
}
</style>
