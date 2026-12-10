<script setup lang="ts">
/**
 * 小说站作者工作台“写作”视图原型（w00062 t05 第 1 轮）。
 * 接入真实 @notnotype/nb-markdown/editor（TipTap 3 + ProseMirror + codecFor），
 * 仅开启服务端净化器接受的 6 种方言与核心语法，并提供工具栏候选 A（固定工具条）
 * 与候选 B（选区浮动菜单 + 斜杠块插入菜单）的同稿面对照切换。
 */
import "@notnotype/nb-markdown/markdown.css";

import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {
    activeSlash,
    blockAt,
    commentsAt,
    commentsAtPos,
    commentsEndingAt,
    createMarkdownEditorExtensions,
    dismissSlash,
    findComment,
    gotoComment,
    holdCaret,
    holdSelection,
    insertSlashBlock,
    linksTouching,
    listComments,
    markdownEditingActions,
    markShownComment,
    refOf,
    releaseSelection,
    removeSlashQuery,
    selectedRubyText,
    selectRubyAt,
    sharedHref,
} from "@notnotype/nb-markdown/editor";
import type {CommentInfo, CommentRef, SlashMatch} from "@notnotype/nb-markdown/editor";
import {codecFor} from "@notnotype/nb-markdown/language";
import type {MarkdownCodec, SourceMap} from "@notnotype/nb-markdown/language";
import {
    AlertDialog,
    Badge,
    Button,
    Drawer,
    DropdownMenu,
    IconButton,
    Input,
    Select,
    Separator,
    Skeleton,
    Spinner,
    suggestionMenuOptions,
    Tabs,
    Textarea,
    Tooltip,
} from "@notnotype/nb-ui/components";
import type {SuggestionMenuGroup, TabsItem} from "@notnotype/nb-ui/components";
import {Editor, getMarkRange} from "@tiptap/core";
import {EditorState, NodeSelection, Selection, TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import type {EditorView} from "@tiptap/pm/view";
import {computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch} from "vue";

import {
    createCommentLineAnchor,
    createNodeTopAnchor,
    createPosAnchor,
    createSelectionAnchor,
    getNovelsMarkdownLanguage,
    resolveThemePalettes,
    sanitizePastedHtml,
} from "./editor-helpers";
import type {VirtualAnchor} from "./editor-helpers";
import {
    AUTHOR_NOTE_MAX,
    AUTOSAVE_DEBOUNCE_MS,
    CHAPTER_CONTENT_MAX,
    CHAPTER_KIND_OPTIONS,
    countCodePoints,
    filterSlashCommands,
    groupChaptersByVolume,
    formatStamp,
    isSiteAllowedHref,
    MOCK_SAVE_DURATION_MS,
    NEAR_LIMIT_THRESHOLD,
    normalizeAlignOption,
    normalizeCalloutKind,
    READONLY_REASON,
    SLASH_GROUP_LABELS,
    WORK_OVERFLOW_ITEMS,
    WRITE_DEBOUNCE_MS,
} from "./model";
import type {
    CatalogPreset,
    ShellVariant,
    ActiveDialectBlock,
    AlignOption,
    CalloutKind,
    ChapterKind,
    ContentPreset,
    DemoOverlayState,
    PaletteSwatch,
    SaveState,
    StudioChapter,
    ToolbarMode,
} from "./model";
import {buildLongChapterMd, CHAPTER_ONE_RICH_MD, createInitialChapters, createManyChapters, REMOTE_CONFLICT_MD} from "./samples";
import StudioEditorChapterTree from "./StudioEditorChapterTree.vue";
import StudioEditorFixedToolbar from "./StudioEditorFixedToolbar.vue";
import type {EditorToolbarSnapshot} from "./StudioEditorFixedToolbar.vue";
import StudioEditorOverlays from "./StudioEditorOverlays.vue";
import StudioEditorR2Header from "./StudioEditorR2Header.vue";

const props = withDefaults(defineProps<{
    /** 工作台外壳版本：r1 保留第 1 轮骨架供评审板对照，r2 为第 2 轮案头纸笺外壳与移动端适配；默认 "r1"。 */
    shell?: ShellVariant;
    /** 目录样本预设：minimal 为 1 卷 2 章，many 为 3 卷 24 章；默认 "minimal"。 */
    catalogPreset?: CatalogPreset;
    /** 工具栏候选形态：fixed 为候选 A，floating 为候选 B；默认 "fixed"。 */
    initialToolbarMode?: ToolbarMode;
    initialSaveState?: SaveState;
    initialContentPreset?: ContentPreset;
    initialChapterKind?: ChapterKind;
    initialFocusMode?: boolean;
    initialLoading?: boolean;
    initialReadonly?: boolean;
    initialMobileTreeOpen?: boolean;
    initialDemoState?: DemoOverlayState;
    /** 仅用于 Lab 场景演示软键盘弹出时底条上抬高度（px）；真实运行时由 visualViewport 驱动。默认 0。 */
    simulatedKeyboardInsetPx?: number;
    autosaveDelayMs?: number;
}>(), {
    shell: "r1",
    catalogPreset: "minimal",
    initialToolbarMode: "fixed",
    initialSaveState: "saved",
    initialContentPreset: "rich",
    initialChapterKind: "body",
    initialFocusMode: false,
    initialLoading: false,
    initialReadonly: false,
    initialMobileTreeOpen: false,
    initialDemoState: "none",
    simulatedKeyboardInsetPx: 0,
    autosaveDelayMs: AUTOSAVE_DEBOUNCE_MS,
});

const emit = defineEmits<{
    (event: "navigate", target: string): void;
    (event: "save", payload: {chapterId: string; title: string; kind: ChapterKind; contentMd: string; authorNote: string; force: boolean}): void;
    (event: "publish", payload: {chapterId: string}): void;
    (event: "update:content", contentMd: string): void;
}>();

const readonlyDescId = `nse-ro-${useId()}`;
const slashMenuId = `nse-slash-${useId()}`;

const shellRef = ref<HTMLElement | null>(null);
const scrollerRef = ref<HTMLElement | null>(null);
const editorMountRef = ref<HTMLElement | null>(null);
const overlaysRef = useTemplateRef<InstanceType<typeof StudioEditorOverlays>>("overlaysRef");

// 容器尺寸通过 ResizeObserver 测量，保证 Lab 内固定 390px 画布与真机行为一致。
const shellWidth = ref(1440);
const isR2 = computed(() => props.shell === "r2");
const compact = computed(() => shellWidth.value <= 720);
const drawerMode = computed(() => shellWidth.value <= 860);
const touchUi = computed(() => isR2.value && compact.value);
const keyboardLiftPx = ref(0);
const effectiveKeyboardLiftPx = computed(() => {
    if (!compact.value) return 0;
    return Math.max(keyboardLiftPx.value, isR2.value ? simulatedKeyboardInset.value : 0);
});
// 窄屏底条上抬时缩小浮层安全区，避免锚定浮层被 53px 高底部横滑工具条盖住。
const overlayBottomReservePx = computed(() => {
    if (!compact.value || toolbarMode.value !== "fixed") return 0;
    return (isR2.value ? 12 : 0) + effectiveKeyboardLiftPx.value;
});

const toolbarMode = ref<ToolbarMode>(props.initialToolbarMode);
const saveState = ref<SaveState>(props.initialSaveState);
const contentPreset = ref<ContentPreset>(props.initialContentPreset);
const focusMode = ref(props.initialFocusMode);
const loading = ref(props.initialLoading);
const readonly = ref(props.initialReadonly);
const mobileTreeOpen = ref(props.initialMobileTreeOpen);
const volumeExpanded = ref(true);
const expandedVolumes = ref<Record<string, boolean>>({});
const loadRemoteConfirmOpen = ref(false);
const lastNotice = ref("");
const simulatedKeyboardInset = ref(props.simulatedKeyboardInsetPx);
const pasteNotice = ref("");

const chapters = ref<StudioChapter[]>(props.catalogPreset === "many" ? createManyChapters() : createInitialChapters());
const volumeGroups = computed(() => groupChaptersByVolume(chapters.value));
const activeChapterId = ref<string>(chapters.value[0]!.id);
const activeChapter = computed<StudioChapter>(
    () => chapters.value.find((item) => item.id === activeChapterId.value) ?? chapters.value[0]!,
);

function presetMarkdown(preset: ContentPreset): string {
    if (preset === "empty") return "";
    if (preset === "near-limit") return buildLongChapterMd(84_200);
    if (preset === "over-limit") return buildLongChapterMd(101_400);
    return CHAPTER_ONE_RICH_MD;
}

activeChapter.value.kind = props.initialChapterKind;
activeChapter.value.contentMd = presetMarkdown(props.initialContentPreset);

const contentMd = ref(activeChapter.value.contentMd);
const wordCount = computed(() => countWords(contentMd.value, BUILTIN_DIALECT_TABLE));
const codePointCount = computed(() => countCodePoints(contentMd.value));
const showLimitHint = computed(() => codePointCount.value >= NEAR_LIMIT_THRESHOLD);
const overLimit = computed(() => codePointCount.value > CHAPTER_CONTENT_MAX);
const authorNoteLength = computed(() => countCodePoints(activeChapter.value.authorNote));
const unpublishedCount = computed(() => chapters.value.filter((item) => item.status !== "published" || item.hasUnpublishedChanges).length);

const navTabs = computed<TabsItem[]>(() => [
    {value: "write", label: "写作"},
    {value: "toc", label: "目录总表", count: chapters.value.length},
    {value: "settings", label: "作品设置"},
]);

const textColors = ref<PaletteSwatch[]>([]);
const highlightColors = ref<PaletteSwatch[]>([]);

const EMPTY_SNAPSHOT: EditorToolbarSnapshot = {
    canUndo: false,
    canRedo: false,
    headingId: "paragraph",
    bold: false,
    italic: false,
    strike: false,
    code: false,
    highlight: false,
    superscript: false,
    subscript: false,
    bulletList: false,
    orderedList: false,
    taskList: false,
    quote: false,
    callout: false,
    bilingual: false,
    codeBlock: false,
    align: "left",
    link: false,
    ruby: false,
    canComment: false,
    canRuby: false,
    canLink: false,
    inComment: false,
    textColor: null,
    highlightColor: null,
};

const snapshot = ref<EditorToolbarSnapshot>(EMPTY_SNAPSHOT);
const docTick = ref(0);
const commentCount = ref(0);
const editorFocused = ref(false);
const composing = ref(false);

let editor: Editor | null = null;

/** 浮层关闭后把焦点还给编辑器；模板里读不到闭包变量 `editor` 的类型，包成函数。 */
function focusEditor(): void {
    editor?.commands.focus();
}

let codec: MarkdownCodec | null = null;
let sourceMap: SourceMap | null = null;
let lastText = contentMd.value;
let quiet = false;
let pendingWriteAfterCompose = false;
let pendingDemoTimer = 0;
let writeTimer = 0;
let autosaveTimer = 0;
let mockSaveTimer = 0;
let pasteNoticeTimer = 0;
let resizeObserver: ResizeObserver | null = null;
let highlightedDialectEl: Element | null = null;
let commentCycleIndex = 0;

// 斜杠菜单状态（候选 B）
const slashMatch = shallowRef<SlashMatch | null>(null);
const slashActiveId = ref<string | null>(null);
const slashGroups = computed<SuggestionMenuGroup[]>(() => {
    const matched = filterSlashCommands(slashMatch.value?.query ?? "");
    const buckets: Record<"basic" | "lists" | "blocks", typeof matched> = {basic: [], lists: [], blocks: []};
    for (const item of matched) buckets[item.group].push(item);
    return (["basic", "lists", "blocks"] as const)
        .filter((groupId) => buckets[groupId].length > 0)
        .map((groupId) => ({
            id: groupId,
            label: SLASH_GROUP_LABELS[groupId],
            items: buckets[groupId].map((item) => ({
                id: item.id,
                label: item.label,
                iconClass: item.iconClass,
                hint: item.hint,
            })),
        }));
});
const slashFlatOptions = computed(() => suggestionMenuOptions(slashGroups.value));
const slashOpen = computed(
    () =>
        (toolbarMode.value === "floating" || isR2.value) &&
        slashMatch.value !== null &&
        !composing.value &&
        !readonly.value &&
        !loading.value &&
        slashFlatOptions.value.length > 0,
);
const slashAnchor = computed<VirtualAnchor | null>(() => {
    if (!slashOpen.value || editor === null || slashMatch.value === null) return null;
    const from = slashMatch.value.from;
    return createPosAnchor(editor, scrollerRef.value, () => from, overlayBottomReservePx.value);
});
const slashSide = computed<"auto" | "top" | "bottom">(() => {
    if (!touchUi.value || scrollerRef.value === null || slashAnchor.value === null) return "auto";
    const container = scrollerRef.value.getBoundingClientRect();
    const rect = slashAnchor.value.getBoundingClientRect();
    const safeBottom = container.bottom - effectiveKeyboardLiftPx.value;
    const below = safeBottom - rect.bottom;
    const above = rect.top - container.top;
    return below >= 220 || below >= above ? "bottom" : "top";
});

watch(
    slashFlatOptions,
    (list) => {
        if (!list.some((item) => item.id === slashActiveId.value)) {
            slashActiveId.value = list[0]?.id ?? null;
        }
    },
    {immediate: true},
);

// 注音小卡状态
const rubyOpen = ref(false);
const rubyInitial = ref("");
const rubyCanRemove = ref(false);
const rubyAnchor = shallowRef<VirtualAnchor | null>(null);

// 链接小卡状态
const linkOpen = ref(false);
const linkNeedLabel = ref(false);
const linkInitialLabel = ref("");
const linkInitialHref = ref("");
const linkCanRemove = ref(false);
const linkAnchor = shallowRef<VirtualAnchor | null>(null);

// 批注卡片状态
interface CommentOverlayState {
    readonly mode: "view" | "write";
    readonly isNew: boolean;
    readonly pos: number;
    readonly ending: boolean;
    readonly ref: CommentRef | null;
    readonly quote: string;
    readonly initialBody: string;
    readonly cursorIndex: number;
}
const commentState = shallowRef<CommentOverlayState | null>(null);
const commentItems = computed<CommentInfo[]>(() => {
    void docTick.value;
    const state = commentState.value;
    if (editor === null || state === null) return [];
    if (state.mode === "write") {
        if (state.ref === null) return [];
        const found = findComment(editor.state.doc, state.ref);
        return found === null ? [] : [found];
    }
    return state.ending ? commentsEndingAt(editor.state.doc, state.pos) : commentsAtPos(editor.state.doc, state.pos);
});
const commentOpen = computed(() => {
    const state = commentState.value;
    if (state === null || loading.value) return false;
    return state.mode === "write" ? true : commentItems.value.length > 0;
});
const commentAnchor = shallowRef<VirtualAnchor | null>(null);
const commentQuote = computed(() => {
    const state = commentState.value;
    if (state === null) return "";
    if (state.mode === "write") return state.quote;
    return (commentItems.value[state.cursorIndex] ?? commentItems.value[0])?.quote ?? state.quote;
});

let lastDocRef: Editor["state"]["doc"] | null = null;
let lastShownCommentKey = "";

function applyShownComment(instance: Editor, target: CommentRef | null): void {
    const nextKey = target === null ? "" : JSON.stringify(target);
    if (nextKey === lastShownCommentKey) return;
    lastShownCommentKey = nextKey;
    markShownComment(instance, target);
}

watch(
    [commentOpen, commentItems, () => commentState.value?.cursorIndex],
    () => {
        if (editor === null) return;
        const state = commentState.value;
        if (!commentOpen.value || state === null) {
            applyShownComment(editor, null);
            return;
        }
        if (state.mode === "write") {
            applyShownComment(editor, state.ref);
            return;
        }
        const active = commentItems.value[state.cursorIndex] ?? commentItems.value[0] ?? null;
        applyShownComment(editor, active === null ? null : refOf(active));
    },
);

const anyModalCardOpen = computed(() => rubyOpen.value || linkOpen.value || commentOpen.value);

// 候选 B 选区浮动菜单
const hasInlineSelection = ref(false);
const selectionOpen = computed(
    () =>
        toolbarMode.value === "floating" &&
        hasInlineSelection.value &&
        !composing.value &&
        !readonly.value &&
        !loading.value &&
        !slashOpen.value &&
        !anyModalCardOpen.value,
);
const selectionAnchor = computed<VirtualAnchor | null>(() => {
    if (!selectionOpen.value || editor === null) return null;
    return createSelectionAnchor(editor, scrollerRef.value, overlayBottomReservePx.value);
});

// 方言块编辑微条（callout / bilingual / align）
const dialectBlock = shallowRef<ActiveDialectBlock | null>(null);
const dialectFocusRequest = ref(0);
const dialectVisiblePinned = ref(false);
const visibleDialectBlock = computed<ActiveDialectBlock | null>(() => {
    if (
        readonly.value ||
        loading.value ||
        composing.value ||
        selectionOpen.value ||
        slashOpen.value ||
        anyModalCardOpen.value ||
        (!editorFocused.value && !dialectVisiblePinned.value)
    ) {
        return null;
    }
    return dialectBlock.value;
});
watch(visibleDialectBlock, (block) => {
    syncHighlightedDialectDom(block);
});
const dialectAnchor = computed<VirtualAnchor | null>(() => {
    const block = visibleDialectBlock.value;
    if (block === null || editor === null) return null;
    const pos = block.pos;
    return createNodeTopAnchor(editor, scrollerRef.value, () => pos, overlayBottomReservePx.value);
});

const statusMode = computed<"readonly" | "conflict" | "normal">(() => {
    if (readonly.value) return "readonly";
    if (saveState.value === "conflict") return "conflict";
    return "normal";
});

const statusIsAlert = computed(
    () => readonly.value || saveState.value === "conflict" || saveState.value === "error" || saveState.value === "unwritable" || pasteNotice.value !== "",
);

const rootOverlayWidth = computed(() => Math.max(240, shellWidth.value - 16));

const floatingPlusVisible = computed(() => toolbarMode.value === "floating" && compact.value && !readonly.value && !loading.value);

function clearTimers(): void {
    window.clearTimeout(writeTimer);
    window.clearTimeout(autosaveTimer);
    window.clearTimeout(mockSaveTimer);
    window.clearTimeout(pendingDemoTimer);
    window.clearTimeout(pasteNoticeTimer);
    writeTimer = 0;
    autosaveTimer = 0;
    mockSaveTimer = 0;
    pendingDemoTimer = 0;
    pasteNoticeTimer = 0;
}

function showTemporaryPasteNotice(message: string): void {
    pasteNotice.value = message;
    window.clearTimeout(pasteNoticeTimer);
    pasteNoticeTimer = window.setTimeout(() => {
        pasteNotice.value = "";
    }, 3200);
}

function quietly(change: (tr: Transaction) => void): void {
    if (editor === null) return;
    quiet = true;
    try {
        const tr = editor.state.tr;
        change(tr);
        tr.setMeta("addToHistory", false);
        if (tr.steps.length > 0) editor.view.dispatch(tr);
    } finally {
        quiet = false;
    }
}

function scheduleAutosave(): void {
    if (readonly.value || saveState.value === "conflict" || saveState.value === "unwritable") return;
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
        autosaveTimer = 0;
        performSave(false);
    }, props.autosaveDelayMs);
}

function markDirty(): void {
    if (readonly.value) return;
    if (saveState.value !== "conflict" && saveState.value !== "unwritable") {
        saveState.value = "dirty";
    }
    scheduleAutosave();
}

function flushWrite(): boolean {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    if (editor === null || codec === null || sourceMap === null || readonly.value) return true;
    if (editor.view.composing || composing.value) {
        pendingWriteAfterCompose = true;
        return false;
    }
    pendingWriteAfterCompose = false;
    const written = codec.write(editor.state.doc, sourceMap);
    if (!written.ok) {
        saveState.value = "unwritable";
        window.clearTimeout(autosaveTimer);
        autosaveTimer = 0;
        return false;
    }
    if (saveState.value === "unwritable") {
        saveState.value = "dirty";
    }
    if (written.text !== lastText) {
        lastText = written.text;
        contentMd.value = written.text;
        activeChapter.value.contentMd = written.text;
        emit("update:content", written.text);
    }
    // 将重排块的规范写法回填到节点元数据（不进撤销历史、不触发二次写出）。
    quietly((tr) => written.accept(tr));
    return true;
}

function scheduleWrite(): void {
    if (readonly.value) return;
    if (editor?.view.composing || composing.value) {
        pendingWriteAfterCompose = true;
        return;
    }
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => {
        writeTimer = 0;
        if (flushWrite()) markDirty();
    }, WRITE_DEBOUNCE_MS);
    if (saveState.value === "saved" || saveState.value === "error") {
        saveState.value = "dirty";
    }
}

function performSave(force: boolean): void {
    if (readonly.value || loading.value) return;
    if (saveState.value === "conflict" && !force) return;
    if (!flushWrite()) return;
    if (overLimit.value) {
        saveState.value = "error";
        lastNotice.value = "正文超出 100,000 字符上限";
        return;
    }
    window.clearTimeout(autosaveTimer);
    window.clearTimeout(mockSaveTimer);
    autosaveTimer = 0;
    saveState.value = "saving";
    const chapter = activeChapter.value;
    emit("save", {
        chapterId: chapter.id,
        title: chapter.title,
        kind: chapter.kind,
        contentMd: contentMd.value,
        authorNote: chapter.authorNote,
        force,
    });
    mockSaveTimer = window.setTimeout(() => {
        mockSaveTimer = 0;
        if (saveState.value !== "saving") return;
        if (force) chapter.draftVersion += 1;
        if (chapter.status === "published") chapter.hasUnpublishedChanges = true;
        chapter.updatedLabel = formatStamp(new Date());
        saveState.value = "saved";
        lastNotice.value = force ? `已覆盖远端 · v${chapter.draftVersion}` : `已保存 ${chapter.updatedLabel}`;
    }, MOCK_SAVE_DURATION_MS);
}

function loadMarkdownIntoEditor(markdown: string, mode: "reset" | "reload"): void {
    lastText = markdown;
    contentMd.value = markdown;
    activeChapter.value.contentMd = markdown;
    if (editor === null || codec === null) return;
    closeAllCards(false);
    if (mode === "reset" || sourceMap === null) {
        const result = codec.read(markdown);
        sourceMap = result.map;
        quiet = true;
        try {
            lastShownCommentKey = "";
            editor.view.updateState(EditorState.create({doc: result.doc, plugins: editor.state.plugins}));
        } finally {
            quiet = false;
        }
    } else {
        quietly((tr) => {
            sourceMap = codec!.reload(tr, markdown);
        });
    }
    syncEditorUi();
}

function findActiveDialectBlock(instance: Editor): ActiveDialectBlock | null {
    const {selection} = instance.state;
    const {$from} = selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth);
        const name = node.type.name;
        if (name === "callout") {
            return {
                kind: "callout",
                pos: $from.before(depth),
                calloutType: normalizeCalloutKind(node.attrs.type),
                calloutTitle: typeof node.attrs.title === "string" ? node.attrs.title : "",
            };
        }
        if (name === "markdownBilingual") {
            return {
                kind: "bilingual",
                pos: $from.before(depth),
                bilingualText: typeof node.attrs.text === "string" ? node.attrs.text : "",
            };
        }
        if (name === "markdownAlign") {
            return {
                kind: "align",
                pos: $from.before(depth),
                alignValue: normalizeAlignOption(node.attrs.align),
            };
        }
    }
    return null;
}

function syncHighlightedDialectDom(block: ActiveDialectBlock | null): void {
    const nextEl = block !== null && editor !== null && !readonly.value ? editor.view.nodeDOM(block.pos) : null;
    const resolved = nextEl instanceof Element ? nextEl : null;
    if (highlightedDialectEl === resolved) return;
    highlightedDialectEl?.removeAttribute("data-dialect-active");
    highlightedDialectEl = resolved;
    highlightedDialectEl?.setAttribute("data-dialect-active", "true");
}

function readHeadingId(instance: Editor): string {
    if (instance.isActive("heading", {level: 1})) return "heading-1";
    if (instance.isActive("heading", {level: 2})) return "heading-2";
    if (instance.isActive("heading", {level: 3})) return "heading-3";
    return "paragraph";
}

function syncEditorUi(): void {
    const instance = editor;
    if (instance === null) return;
    if (instance.state.doc !== lastDocRef) {
        lastDocRef = instance.state.doc;
        docTick.value += 1;
        commentCount.value = listComments(instance.state.doc).length;
    }
    const {selection} = instance.state;
    const inCodeBlock = instance.isActive("codeBlock");
    const nonEmptyText = !selection.empty && !(selection instanceof NodeSelection) && instance.state.doc.textBetween(selection.from, selection.to, "", "").trim() !== "";
    hasInlineSelection.value = nonEmptyText && !inCodeBlock;

    const textColorAttr = instance.getAttributes("markdownTextColor").color;
    const highlightAttr = instance.getAttributes("markdownHighlight").color;
    const alignAttr = instance.isActive("markdownAlign") ? normalizeAlignOption(instance.getAttributes("markdownAlign").align) : "left";

    snapshot.value = {
        canUndo: markdownEditingActions.undo!.enabled(instance, {}),
        canRedo: markdownEditingActions.redo!.enabled(instance, {}),
        headingId: readHeadingId(instance),
        bold: markdownEditingActions.bold!.active?.(instance) ?? false,
        italic: markdownEditingActions.italic!.active?.(instance) ?? false,
        strike: markdownEditingActions.strike!.active?.(instance) ?? false,
        code: markdownEditingActions.code!.active?.(instance) ?? false,
        highlight: instance.isActive("markdownHighlight"),
        superscript: markdownEditingActions.superscript!.active?.(instance) ?? false,
        subscript: markdownEditingActions.subscript!.active?.(instance) ?? false,
        bulletList: markdownEditingActions["bullet-list"]!.active?.(instance) ?? false,
        orderedList: markdownEditingActions["ordered-list"]!.active?.(instance) ?? false,
        taskList: markdownEditingActions["task-list"]!.active?.(instance) ?? false,
        quote: markdownEditingActions.quote!.active?.(instance) ?? false,
        callout: markdownEditingActions.callout!.active?.(instance) ?? false,
        bilingual: markdownEditingActions.bilingual!.active?.(instance) ?? false,
        codeBlock: inCodeBlock,
        align: alignAttr,
        link: markdownEditingActions.link!.active?.(instance) ?? false,
        ruby: markdownEditingActions.ruby!.active?.(instance) ?? false,
        canComment: markdownEditingActions.comment!.enabled(instance, {}),
        canRuby: markdownEditingActions.ruby!.enabled(instance, {}),
        canLink: markdownEditingActions.link!.enabled(instance, {}),
        inComment: commentsAt(instance.state).length > 0,
        textColor: typeof textColorAttr === "string" && textColorAttr !== "" ? textColorAttr : null,
        highlightColor: typeof highlightAttr === "string" && highlightAttr !== "" ? highlightAttr : null,
    };

    // 候选 B 的斜杠触发限定在段首（match.from === $from.start()），避免正文输入斜杠误弹。
    const rawSlash = activeSlash(instance);
    if (rawSlash !== null && selection.$from.parent.type.name === "paragraph" && rawSlash.from === selection.$from.start()) {
        slashMatch.value = rawSlash;
    } else {
        slashMatch.value = null;
    }

    dialectBlock.value = selection.empty ? findActiveDialectBlock(instance) : null;
}

function closeAllCards(restoreFocus: boolean): void {
    const hadOverlay = rubyOpen.value || linkOpen.value || commentState.value !== null;
    rubyOpen.value = false;
    linkOpen.value = false;
    commentState.value = null;
    dialectVisiblePinned.value = false;
    if (editor !== null && hadOverlay) {
        releaseSelection(editor);
        applyShownComment(editor, null);
        if (restoreFocus && !readonly.value) editor.commands.focus();
    }
}

function openRubyCard(): void {
    const instance = editor;
    if (instance === null || readonly.value) return;
    closeAllCards(false);
    const {selection} = instance.state;
    const rubyType = instance.schema.marks.markdownRuby;
    if (selection.empty && rubyType !== undefined) {
        const range = getMarkRange(selection.$from, rubyType);
        if (range === undefined) return;
        instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, range.from, range.to)));
    }
    if (instance.state.selection.empty) return;
    const existing = selectedRubyText(instance);
    rubyInitial.value = existing ?? "";
    rubyCanRemove.value = markdownEditingActions["ruby-remove"]!.enabled(instance, {});
    rubyAnchor.value = createSelectionAnchor(instance, scrollerRef.value, overlayBottomReservePx.value);
    holdSelection(instance);
    rubyOpen.value = true;
}

function handleRubySave(text: string): void {
    const instance = editor;
    if (instance === null) return;
    releaseSelection(instance);
    markdownEditingActions.ruby!.run(instance, {text});
    rubyOpen.value = false;
    syncEditorUi();
}

function handleRubyRemove(): void {
    const instance = editor;
    if (instance === null) return;
    releaseSelection(instance);
    markdownEditingActions["ruby-remove"]!.run(instance, {});
    rubyOpen.value = false;
    syncEditorUi();
}

function openLinkCard(): void {
    const instance = editor;
    if (instance === null || readonly.value) return;
    if (!markdownEditingActions.link!.enabled(instance, {})) return;
    closeAllCards(false);
    const touching = linksTouching(instance);
    const {selection} = instance.state;
    linkCanRemove.value = touching.length > 0;
    linkInitialHref.value = sharedHref(touching) ?? "";
    linkNeedLabel.value = touching.length === 0 && selection.empty;
    linkInitialLabel.value = "";
    linkAnchor.value = createSelectionAnchor(instance, scrollerRef.value, overlayBottomReservePx.value);
    if (selection.empty) holdCaret(instance);
    else holdSelection(instance);
    linkOpen.value = true;
}

function handleLinkSave(payload: {href: string; label: string}): void {
    const instance = editor;
    if (instance === null || !isSiteAllowedHref(payload.href)) return;
    releaseSelection(instance);
    markdownEditingActions.link!.run(instance, {href: payload.href, label: payload.label || payload.href});
    linkOpen.value = false;
    syncEditorUi();
}

function handleLinkRemove(): void {
    const instance = editor;
    if (instance === null) return;
    releaseSelection(instance);
    markdownEditingActions["link-remove"]!.run(instance, {});
    linkOpen.value = false;
    syncEditorUi();
}

function openCommentViewAt(pos: number, ending: boolean): void {
    const instance = editor;
    if (instance === null) return;
    const list = ending ? commentsEndingAt(instance.state.doc, pos) : commentsAtPos(instance.state.doc, pos);
    if (list.length === 0) return;
    const current = commentState.value;
    if (current !== null && current.mode === "view" && current.ending === ending && current.pos === pos) {
        closeAllCards(false);
        return;
    }
    closeAllCards(false);
    const linePos = ending ? Math.max(0, pos - 1) : pos;
    const first = list[0]!;
    commentAnchor.value = createCommentLineAnchor(
        instance,
        scrollerRef.value,
        () => linePos,
        () => list.flatMap((item) => item.segments),
        overlayBottomReservePx.value,
    );
    commentState.value = {
        mode: "view",
        isNew: false,
        pos,
        ending,
        ref: refOf(first),
        quote: first.quote,
        initialBody: first.body,
        cursorIndex: 0,
    };
}

function openCommentAction(): void {
    const instance = editor;
    if (instance === null) return;
    const existing = commentsAt(instance.state);
    if (existing.length > 0 && instance.state.selection.empty) {
        const target = existing[0]!;
        if (readonly.value) {
            openCommentViewAt(target.start, false);
            return;
        }
        closeAllCards(false);
        commentAnchor.value = createCommentLineAnchor(
            instance,
            scrollerRef.value,
            () => target.start,
            () => target.segments,
            overlayBottomReservePx.value,
        );
        commentState.value = {
            mode: "write",
            isNew: false,
            pos: target.start,
            ending: false,
            ref: refOf(target),
            quote: target.quote,
            initialBody: target.body,
            cursorIndex: 0,
        };
        return;
    }
    if (readonly.value || !markdownEditingActions.comment!.enabled(instance, {})) return;
    closeAllCards(false);
    const {from, to} = instance.state.selection;
    const quote = instance.state.doc.textBetween(from, to, " ", " ").trim().slice(0, 40);
    commentAnchor.value = createSelectionAnchor(instance, scrollerRef.value, overlayBottomReservePx.value);
    holdSelection(instance);
    commentState.value = {
        mode: "write",
        isNew: true,
        pos: from,
        ending: false,
        ref: null,
        quote,
        initialBody: "",
        cursorIndex: 0,
    };
}

function handleCommentStep(delta: -1 | 1): void {
    const state = commentState.value;
    const total = commentItems.value.length;
    if (state === null || total <= 1) return;
    const nextIndex = (state.cursorIndex + delta + total) % total;
    const target = commentItems.value[nextIndex]!;
    commentState.value = {...state, cursorIndex: nextIndex, ref: refOf(target), quote: target.quote, initialBody: target.body};
}

function handleCommentStartEdit(): void {
    const state = commentState.value;
    if (state === null || readonly.value) return;
    const target = commentItems.value[state.cursorIndex] ?? commentItems.value[0];
    if (target === undefined) return;
    commentState.value = {
        ...state,
        mode: "write",
        isNew: false,
        ref: refOf(target),
        quote: target.quote,
        initialBody: target.body,
    };
}

function handleCommentSave(body: string): void {
    const instance = editor;
    const state = commentState.value;
    if (instance === null || state === null || readonly.value) return;
    releaseSelection(instance);
    if (state.isNew || state.ref === null) {
        const ok = markdownEditingActions.comment!.run(instance, {text: body});
        if (!ok) return;
        commentState.value = null;
        applyShownComment(instance, null);
    } else {
        const ok = markdownEditingActions["comment-edit"]!.run(instance, {...state.ref, text: body});
        if (!ok) return;
        const updated = commentsAtPos(instance.state.doc, Math.max(0, state.ending ? state.pos - 1 : state.pos));
        if (updated.length > 0) {
            commentState.value = {
                mode: "view",
                isNew: false,
                pos: state.pos,
                ending: state.ending,
                ref: refOf(updated[0]!),
                quote: updated[0]!.quote,
                initialBody: updated[0]!.body,
                cursorIndex: 0,
            };
        } else {
            commentState.value = null;
        }
    }
    syncEditorUi();
}

function handleCommentDelete(): void {
    const instance = editor;
    const state = commentState.value;
    if (instance === null || state === null || readonly.value) return;
    const target = commentItems.value[state.cursorIndex] ?? commentItems.value[0];
    if (target === undefined) return;
    markdownEditingActions["comment-delete"]!.run(instance, {...refOf(target)});
    commentState.value = null;
    applyShownComment(instance, null);
    syncEditorUi();
    instance.commands.focus();
}

function jumpToNextComment(): void {
    const instance = editor;
    if (instance === null) return;
    const all = listComments(instance.state.doc);
    if (all.length === 0) return;
    const target = all[commentCycleIndex % all.length]!;
    commentCycleIndex = (commentCycleIndex + 1) % all.length;
    gotoComment(instance, refOf(target));
    nextTick(() => {
        openCommentViewAt(target.end, true);
    });
}

function runAction(id: string): void {
    const instance = editor;
    if (instance === null || readonly.value || loading.value) return;
    if (id === "comment") {
        openCommentAction();
        return;
    }
    if (id === "link") {
        openLinkCard();
        return;
    }
    if (id === "ruby") {
        openRubyCard();
        return;
    }
    if (id === "bilingual") {
        if (instance.isActive("markdownBilingual")) {
            instance.chain().focus().unsetMarkdownBilingual().run();
        } else {
            markdownEditingActions.bilingual!.run(instance, {text: ""});
            nextTick(() => {
                syncEditorUi();
                dialectFocusRequest.value += 1;
            });
        }
        syncEditorUi();
        return;
    }
    if (id === "highlight-toggle") {
        if (instance.isActive("markdownHighlight")) {
            instance.chain().focus().unsetMark("markdownHighlight").run();
        } else {
            instance.chain().focus().setMark("markdownHighlight", {color: null}).run();
        }
        syncEditorUi();
        return;
    }
    if (id.startsWith("align:")) {
        const value = id.slice("align:".length) as AlignOption;
        handleAlignChange(value);
        return;
    }
    const action = markdownEditingActions[id];
    if (action !== undefined) {
        action.run(instance, {});
        syncEditorUi();
    }
}

function handleAlignChange(value: AlignOption): void {
    if (editor === null || readonly.value) return;
    markdownEditingActions.align!.run(editor, {value});
    syncEditorUi();
}

function handlePickTextColor(color: string | null): void {
    if (editor === null || readonly.value) return;
    markdownEditingActions["text-color"]!.run(editor, {color});
    syncEditorUi();
}

function handlePickHighlightColor(color: string | null): void {
    if (editor === null || readonly.value) return;
    markdownEditingActions.highlight!.run(editor, {color});
    syncEditorUi();
}

function handleSlashSelect(id: string): void {
    if (editor === null || readonly.value) return;
    removeSlashQuery(editor);
    slashMatch.value = null;
    runAction(id);
}

function handleMobileQuickInsert(): void {
    const instance = editor;
    if (instance === null || readonly.value) return;
    const target = blockAt(instance.state.doc, instance.state.selection.from);
    if (target === null) {
        instance.chain().focus("end").insertContent("/").run();
    } else if (target.node.type.name === "paragraph" && target.node.textContent === "") {
        instance.chain().focus().insertContent("/").run();
    } else {
        insertSlashBlock(instance, target, "after");
        instance.commands.focus();
    }
    syncEditorUi();
}

function handleUpdateCallout(payload: {type: CalloutKind; title: string}): void {
    const instance = editor;
    const block = dialectBlock.value;
    if (instance === null || block === null || block.kind !== "callout") return;
    const node = instance.state.doc.nodeAt(block.pos);
    if (node === null || node.type.name !== "callout") return;
    const tr = instance.state.tr.setNodeMarkup(block.pos, undefined, {
        ...node.attrs,
        type: payload.type,
        title: payload.title.trim() === "" ? null : payload.title,
    });
    instance.view.dispatch(tr);
    syncEditorUi();
}

function handleUpdateBilingual(text: string): void {
    const instance = editor;
    const block = dialectBlock.value;
    if (instance === null || block === null || block.kind !== "bilingual") return;
    const node = instance.state.doc.nodeAt(block.pos);
    if (node === null || node.type.name !== "markdownBilingual") return;
    const tr = instance.state.tr.setNodeMarkup(block.pos, undefined, {...node.attrs, text});
    instance.view.dispatch(tr);
    syncEditorUi();
}

function handleUnwrapDialect(): void {
    const instance = editor;
    const block = dialectBlock.value;
    if (instance === null || block === null) return;
    if (block.kind === "bilingual") {
        instance.chain().focus().unsetMarkdownBilingual().run();
    } else if (block.kind === "callout") {
        markdownEditingActions.callout!.run(instance, {});
    } else if (block.kind === "align") {
        markdownEditingActions.align!.run(instance, {value: "left"});
    }
    syncEditorUi();
}

function handleEditorKeyDown(_view: EditorView, event: KeyboardEvent): boolean {
    if (event.isComposing || composing.value) return false;
    const mod = event.ctrlKey || event.metaKey;

    if (slashOpen.value) {
        const list = slashFlatOptions.value;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const currentIdx = list.findIndex((item) => item.id === slashActiveId.value);
            const step = event.key === "ArrowDown" ? 1 : -1;
            const next = list[(currentIdx + step + list.length) % list.length];
            if (next !== undefined) slashActiveId.value = next.id;
            return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
            const chosen = slashActiveId.value ?? list[0]?.id;
            if (chosen !== undefined) {
                event.preventDefault();
                handleSlashSelect(chosen);
                return true;
            }
        }
        if (event.key === "Escape") {
            event.preventDefault();
            if (editor !== null) dismissSlash(editor);
            slashMatch.value = null;
            return true;
        }
    }

    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        performSave(false);
        return true;
    }
    if (mod && !event.altKey && !event.shiftKey && event.key === "\\") {
        event.preventDefault();
        event.stopPropagation();
        toggleTree();
        return true;
    }
    if (mod && event.altKey && !event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        openCommentAction();
        return true;
    }
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openLinkCard();
        return true;
    }
    if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        runAction("strike");
        return true;
    }
    if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "e") {
        event.preventDefault();
        runAction("code");
        return true;
    }
    if (mod && event.altKey && !event.shiftKey && ["0", "1", "2", "3"].includes(event.key)) {
        event.preventDefault();
        runAction(event.key === "0" ? "paragraph" : `heading-${event.key}`);
        return true;
    }
    if (event.key === "Escape" && anyModalCardOpen.value) {
        event.preventDefault();
        closeAllCards(true);
        return true;
    }
    return false;
}

function handleEditorPaste(_view: EditorView, event: ClipboardEvent): boolean {
    if (readonly.value) return true;
    const data = event.clipboardData;
    if (data === null) return false;
    const hasImageFile = Array.from(data.files).some((file) => file.type.startsWith("image/"));
    const html = data.getData("text/html");
    const plain = data.getData("text/plain");
    // 站点不支持图片：拦截纯图片粘贴，防止进入 Image 节点或触发无效上传。
    if (hasImageFile && html.trim() === "" && plain.trim() === "") {
        event.preventDefault();
        showTemporaryPasteNotice("站点暂不支持图片，已忽略粘贴");
        lastNotice.value = "已拦截纯图片粘贴";
        return true;
    }
    if (/<img\b/iu.test(html)) {
        showTemporaryPasteNotice("已移除粘贴内容中的图片");
    }
    return false;
}

function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.isComposing || composing.value) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
        event.preventDefault();
        performSave(false);
    } else if (key === "\\") {
        event.preventDefault();
        toggleTree();
    }
}

function handleDocumentPointerDown(event: PointerEvent): void {
    const target = event.target as Node | null;
    if (dialectVisiblePinned.value && !overlaysRef.value?.contains(target) && !(editor?.view.dom.contains(target) ?? false)) {
        dialectVisiblePinned.value = false;
    }
    if (!anyModalCardOpen.value) return;
    if (overlaysRef.value?.contains(target)) return;
    if (target instanceof Element && target.closest("[data-comment-marker], [data-editor-comment-trigger]")) return;
    closeAllCards(false);
}

function handleScrollerClick(event: MouseEvent): void {
    const instance = editor;
    if (instance === null) return;
    const target = event.target as Element | null;
    if (target === null) return;
    const marker = target.closest("[data-comment-marker]");
    if (marker !== null && instance.view.dom.contains(marker)) {
        event.preventDefault();
        const pos = instance.view.posAtDOM(marker, 0);
        openCommentViewAt(pos, true);
        return;
    }
    if (!readonly.value && selectRubyAt(instance, target)) {
        event.preventDefault();
        openRubyCard();
        return;
    }
    const commentEl = target.closest("comment, .nb-comment-block");
    if (commentEl !== null && instance.view.dom.contains(commentEl) && (event.ctrlKey || event.metaKey)) {
        if (target.closest("a[href]") !== null) return;
        event.preventDefault();
        const coordsPos = instance.view.posAtCoords({left: event.clientX, top: event.clientY})?.pos;
        const pos = coordsPos !== undefined && commentsAtPos(instance.state.doc, coordsPos).length > 0
            ? coordsPos
            : instance.view.posAtDOM(commentEl, 0);
        openCommentViewAt(pos, false);
    }
}

function toggleTree(): void {
    if (drawerMode.value) {
        mobileTreeOpen.value = !mobileTreeOpen.value;
    } else {
        focusMode.value = !focusMode.value;
    }
}

function handleToggleVolume(volumeTitle: string): void {
    expandedVolumes.value = {
        ...expandedVolumes.value,
        [volumeTitle]: expandedVolumes.value[volumeTitle] === false,
    };
}

function handleSelectChapter(chapterId: string): void {
    if (chapterId === activeChapterId.value) {
        mobileTreeOpen.value = false;
        return;
    }
    flushWrite();
    activeChapterId.value = chapterId;
    saveState.value = "saved";
    mobileTreeOpen.value = false;
    loadMarkdownIntoEditor(activeChapter.value.contentMd, "reset");
}

function handleTitleInput(value: string): void {
    if (readonly.value) return;
    activeChapter.value.title = value;
    markDirty();
}

function handleKindChange(value: string): void {
    if (readonly.value) return;
    activeChapter.value.kind = value as ChapterKind;
    markDirty();
}

function handleAuthorNoteInput(value: string): void {
    if (readonly.value) return;
    activeChapter.value.authorNote = value;
    markDirty();
}

function handleTabChange(value: string): void {
    if (value === "write") return;
    lastNotice.value = `切换视图：${value}`;
    emit("navigate", value);
}

function handleOverflowSelect(id: string): void {
    lastNotice.value = `触发菜单：${id}`;
    emit("navigate", id);
}

function handlePublish(): void {
    if (readonly.value || loading.value) return;
    if (!flushWrite()) return;
    const chapter = activeChapter.value;
    chapter.status = "published";
    chapter.hasUnpublishedChanges = false;
    chapter.draftVersion += 1;
    chapter.publishedWordCount = wordCount.value;
    chapter.updatedLabel = formatStamp(new Date());
    saveState.value = "saved";
    lastNotice.value = `已发布 · v${chapter.draftVersion}`;
    emit("publish", {chapterId: chapter.id});
}

function handleConfirmLoadRemote(): void {
    const chapter = activeChapter.value;
    chapter.draftVersion += 1;
    chapter.updatedLabel = "12-05 08:16";
    saveState.value = "saved";
    loadMarkdownIntoEditor(REMOTE_CONFLICT_MD, "reload");
    lastNotice.value = "已载入远端草稿";
}

function handleOverwriteRemote(): void {
    performSave(true);
}

function findTextOffsetInDoc(needle: string): {readonly from: number; readonly to: number} | null {
    if (editor === null) return null;
    let found: {from: number; to: number} | null = null;
    editor.state.doc.descendants((node, pos) => {
        if (found !== null || !node.isText || node.text === undefined) return;
        const idx = node.text.indexOf(needle);
        if (idx !== -1) {
            found = {from: pos + idx, to: pos + idx + needle.length};
        }
    });
    return found;
}

function findFirstNodeInsidePos(typeName: string): number | null {
    if (editor === null) return null;
    let found: number | null = null;
    editor.state.doc.descendants((node, pos) => {
        if (found !== null) return false;
        if (node.type.name === typeName) {
            const inside = Selection.findFrom(editor!.state.doc.resolve(pos + 1), 1, true);
            found = inside?.from ?? pos + 1;
            return false;
        }
        return undefined;
    });
    return found;
}

function triggerDemoState(state: DemoOverlayState): void {
    const instance = editor;
    if (instance === null || state === "none" || loading.value) return;
    closeAllCards(false);
    if (state === "selection") {
        toolbarMode.value = "floating";
        const range = findTextOffsetInDoc("第七盏灯的灯芯");
        if (range !== null) {
            instance.chain().focus().setTextSelection(range).run();
            syncEditorUi();
        }
        return;
    }
    if (state === "slash") {
        if (!isR2.value) toolbarMode.value = "floating";
        const firstPara = instance.state.doc.childCount > 1 ? instance.state.doc.child(0).nodeSize + instance.state.doc.child(1).nodeSize : instance.state.doc.content.size;
        const paragraph = instance.state.schema.nodes.paragraph!.create(null, instance.state.schema.text("/"));
        quietly((tr) => {
            tr.insert(firstPara, paragraph);
            tr.setSelection(TextSelection.create(tr.doc, firstPara + 2));
        });
        instance.commands.focus();
        syncEditorUi();
        return;
    }
    if (state === "comment") {
        const all = listComments(instance.state.doc);
        if (all.length > 0) {
            openCommentViewAt(all[0]!.end, true);
        }
        return;
    }
    if (state === "callout" || state === "bilingual" || state === "align") {
        const nodeType = state === "bilingual" ? "markdownBilingual" : state === "align" ? "markdownAlign" : "callout";
        const pos = findFirstNodeInsidePos(nodeType);
        if (pos !== null) {
            dialectVisiblePinned.value = true;
            instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, pos)));
            syncEditorUi();
        }
        return;
    }
    if (state === "ruby") {
        const range = findTextOffsetInDoc("桑皮纸");
        if (range !== null) {
            instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, range.from, range.to)));
            openRubyCard();
        }
        return;
    }
    if (state === "link") {
        const range = findTextOffsetInDoc("碑阴补记");
        if (range !== null) {
            instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, range.from + 1)));
            openLinkCard();
        }
    }
}

function handleVisualViewportChange(): void {
    const vv = window.visualViewport;
    if (vv === null || !compact.value) {
        keyboardLiftPx.value = 0;
        return;
    }
    // 仅当 visualViewport 小于 layout viewport（真机覆盖式软键盘）时用 translateY 上抬底条；
    // 当宿主自身高度缩短（如 resize-content / setViewportSize）时 flex 列已经自动让底条贴在底边。
    const delta = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    keyboardLiftPx.value = delta > 80 ? delta : 0;
}

function refreshPalettes(): void {
    if (shellRef.value === null) return;
    const resolved = resolveThemePalettes(shellRef.value);
    textColors.value = resolved.text;
    highlightColors.value = resolved.highlight;
}

onMounted(() => {
    if (shellRef.value !== null) {
        shellWidth.value = Math.round(shellRef.value.getBoundingClientRect().width) || 1440;
        resizeObserver = new ResizeObserver((entries) => {
            const width = entries[0]?.contentRect.width;
            if (typeof width === "number" && width > 0) shellWidth.value = Math.round(width);
        });
        resizeObserver.observe(shellRef.value);
        refreshPalettes();
    }

    if (editorMountRef.value !== null) {
        const language = getNovelsMarkdownLanguage();
        const created = new Editor({
            element: editorMountRef.value,
            extensions: createMarkdownEditorExtensions({
                language,
                placeholder: toolbarMode.value === "floating" ? "开始写正文，输入 / 插入块…" : "开始写这一章…",
                host: {base: () => null, assets: null, chips: defaultChipEnv},
                commentMarkerLabel: "私有批注",
            }),
            content: "",
            editable: !readonly.value,
            editorProps: {
                attributes: {
                    class: "nb-markdown nse-prose",
                    "aria-label": "章节正文",
                    "data-studio-editor-body": "",
                },
                handleKeyDown: handleEditorKeyDown,
                transformPastedHTML: sanitizePastedHtml,
                handlePaste: handleEditorPaste,
            },
        });
        // TipTap 实例内含原生 DOM 观察器，禁止被 Vue 响应式代理。
        editor = markRaw(created);
        codec = codecFor(created.schema, language);
        const read = codec.read(contentMd.value);
        sourceMap = read.map;
        quiet = true;
        try {
            created.view.updateState(EditorState.create({doc: read.doc, plugins: created.state.plugins}));
        } finally {
            quiet = false;
        }

        created.on("transaction", ({transaction}) => {
            if (!composing.value && !created.view.composing) {
                syncEditorUi();
            }
            if (!quiet && transaction.docChanged) {
                scheduleWrite();
            }
        });
        created.on("focus", () => {
            editorFocused.value = true;
            syncEditorUi();
        });
        created.on("blur", () => {
            editorFocused.value = false;
            flushWrite();
        });

        created.view.dom.addEventListener("compositionstart", () => {
            composing.value = true;
        });
        created.view.dom.addEventListener("compositionend", () => {
            composing.value = false;
            queueMicrotask(() => {
                syncEditorUi();
                if (pendingWriteAfterCompose) {
                    scheduleWrite();
                }
            });
        });

        syncEditorUi();

        if (props.initialDemoState !== "none") {
            pendingDemoTimer = window.setTimeout(() => {
                triggerDemoState(props.initialDemoState);
            }, 120);
        }
    }

    window.addEventListener("keydown", handleWindowKeyDown);
    document.addEventListener("pointerdown", handleDocumentPointerDown, true);
    window.visualViewport?.addEventListener("resize", handleVisualViewportChange);
    window.visualViewport?.addEventListener("scroll", handleVisualViewportChange);
});

watch(readonly, (next) => {
    editor?.setEditable(!next, false);
    if (next) {
        closeAllCards(false);
        slashMatch.value = null;
        window.clearTimeout(autosaveTimer);
        autosaveTimer = 0;
    }
    syncEditorUi();
});

watch(loading, (next) => {
    if (next) {
        closeAllCards(false);
        slashMatch.value = null;
    }
});

watch(toolbarMode, () => {
    if (editor === null) return;
    const ext = editor.extensionManager.extensions.find((item) => item.name === "placeholder");
    if (ext !== undefined) {
        (ext.options as {placeholder: string}).placeholder = toolbarMode.value === "floating" ? "开始写正文，输入 / 插入块…" : "开始写这一章…";
        editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
    }
    syncEditorUi();
});

onBeforeUnmount(() => {
    clearTimers();
    resizeObserver?.disconnect();
    resizeObserver = null;
    highlightedDialectEl?.removeAttribute("data-dialect-active");
    highlightedDialectEl = null;
    window.removeEventListener("keydown", handleWindowKeyDown);
    document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
    window.visualViewport?.removeEventListener("resize", handleVisualViewportChange);
    window.visualViewport?.removeEventListener("scroll", handleVisualViewportChange);
    editor?.destroy();
    editor = null;
    codec = null;
    sourceMap = null;
});

function setToolbarMode(mode: ToolbarMode): void {
    toolbarMode.value = mode;
}

function setSaveState(next: SaveState): void {
    window.clearTimeout(autosaveTimer);
    window.clearTimeout(mockSaveTimer);
    saveState.value = next;
}

function applyContentPreset(preset: ContentPreset): void {
    contentPreset.value = preset;
    saveState.value = "saved";
    loadMarkdownIntoEditor(presetMarkdown(preset), "reset");
}

function setFocusMode(next: boolean): void {
    focusMode.value = next;
}

function setLoading(next: boolean): void {
    loading.value = next;
}

function setReadonly(next: boolean): void {
    readonly.value = next;
}

function setSimulatedKeyboardInset(px: number): void {
    simulatedKeyboardInset.value = Math.max(0, Math.round(px));
}

function triggerSaveNow(): void {
    performSave(false);
}

defineExpose({
    toolbarMode,
    saveState,
    contentPreset,
    focusMode,
    loading,
    readonly,
    wordCount,
    codePointCount,
    commentCount,
    lastNotice,
    contentMd,
    setToolbarMode,
    setSaveState,
    applyContentPreset,
    setFocusMode,
    setLoading,
    setSimulatedKeyboardInset,
    setReadonly,
    triggerDemoState,
    triggerSaveNow,
});
</script>

<template>
    <div
        ref="shellRef"
        class="nse-shell"
        :class="{
            'nse-shell--r2': isR2,
            'nse-shell--compact': compact,
            'nse-shell--drawer': drawerMode,
            'nse-shell--focus': focusMode && !drawerMode,
        }"
        :style="{'--nse-overlay-cap': `${rootOverlayWidth}px`}"
        data-studio-editor-root
        :data-shell="shell"
        :data-toolbar-mode="toolbarMode"
        :data-save-state="saveState"
        :data-readonly="readonly ? 'true' : undefined"
    >
        <!-- 只读态共享无障碍描述，供被禁用控件外层 Tooltip 宿主关联 -->
        <span :id="readonlyDescId" class="nse-sr-only">{{ READONLY_REASON }}</span>

        <StudioEditorR2Header
            v-if="isR2"
            work-title="青灯录"
            :chapter-count="chapters.length"
            :draft-version="activeChapter.draftVersion"
            :save-state="saveState"
            :readonly="readonly"
            :loading="loading"
            :over-limit="overLimit"
            :compact="compact"
            :drawer-mode="drawerMode"
            :focus-mode="focusMode"
            :mobile-tree-open="mobileTreeOpen"
            :readonly-desc-id="readonlyDescId"
            :nav-tabs="navTabs"
            @navigate="emit('navigate', $event)"
            @toggle-tree="toggleTree"
            @save="performSave(false)"
            @publish="handlePublish"
            @tab-change="handleTabChange"
            @overflow-select="handleOverflowSelect"
        />

        <!-- 第 1 轮顶栏三段骨架（缺省 shell="r1"，保留评审板对照） -->
        <header v-else class="nse-header" aria-label="作品工作台顶栏">
            <div class="nse-header__left">
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-arrow-left"
                    class="nse-back-btn"
                    @click="emit('navigate', 'studio-home')"
                >
                    创作中心
                </Button>
                <span class="nse-slash" aria-hidden="true">/</span>
                <span class="nse-work-title">青灯录</span>
                <Tooltip :text="drawerMode ? '章节目录' : focusMode ? '展开目录树（Ctrl+\\）' : '折叠目录树（Ctrl+\\）'">
                    <IconButton
                        :icon-class="drawerMode ? 'i-lucide-panel-left-open' : focusMode ? 'i-lucide-panel-left-open' : 'i-lucide-panel-left-close'"
                        size="sm"
                        :aria-label="drawerMode ? '打开章节目录' : focusMode ? '展开目录树' : '折叠目录树'"
                        :aria-expanded="drawerMode ? mobileTreeOpen : !focusMode"
                        data-studio-toggle-tree
                        @click="toggleTree"
                    />
                </Tooltip>
                <span v-if="compact" class="nse-avatar nse-avatar--mobile" aria-label="作者 林">林</span>
            </div>

            <nav class="nse-header__center" aria-label="工作台视图">
                <Tabs
                    model-value="write"
                    :items="navTabs"
                    :baseline="false"
                    aria-label="作品视图切换"
                    @update:model-value="handleTabChange"
                />
            </nav>

            <div class="nse-header__right">
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-history"
                    data-studio-history
                    @click="emit('navigate', 'history')"
                >
                    <span>历史</span>
                    <Badge tone="neutral" variant="soft" size="sm" class="nse-ver-badge">
                        v{{ activeChapter.draftVersion }}
                    </Badge>
                </Button>
                <Tooltip :text="readonly ? READONLY_REASON : '保存草稿（Ctrl+S）'">
                    <span class="nse-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <Button
                            variant="secondary"
                            size="sm"
                            :loading="saveState === 'saving'"
                            :disabled="readonly || loading || saveState === 'unwritable'"
                            data-studio-save-btn
                            @click="performSave(false)"
                        >
                            保存草稿
                        </Button>
                    </span>
                </Tooltip>
                <Tooltip :text="readonly ? READONLY_REASON : '发布本章'">
                    <span class="nse-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="readonly || loading || saveState === 'unwritable' || overLimit"
                            data-studio-publish-btn
                            @click="handlePublish"
                        >
                            发布本章
                        </Button>
                    </span>
                </Tooltip>
                <DropdownMenu :items="WORK_OVERFLOW_ITEMS" align="end" @select="handleOverflowSelect">
                    <IconButton icon-class="i-lucide-ellipsis" size="sm" aria-label="更多作品操作" />
                </DropdownMenu>
                <span v-if="!compact" class="nse-avatar" aria-label="作者 林">林</span>
            </div>
        </header>

        <!-- 主体：左目录树 + 右编辑列 -->
        <div class="nse-body">
            <aside
                v-if="!drawerMode"
                class="nse-tree"
                :class="{'nse-tree--collapsed': focusMode}"
                :aria-hidden="focusMode"
                :inert="focusMode"
                aria-label="作品目录树"
                data-studio-tree
            >
                <div v-if="isR2" class="nse-tree__inner nse-tree__inner--r2">
                    <StudioEditorChapterTree
                        :volumes="volumeGroups"
                        :active-chapter-id="activeChapterId"
                        :active-word-count="wordCount"
                        :total-chapters="chapters.length"
                        :readonly="readonly"
                        :readonly-desc-id="readonlyDescId"
                        mode="sidebar"
                        :expanded-volumes="expandedVolumes"
                        @select="handleSelectChapter"
                        @toggle-volume="handleToggleVolume"
                        @navigate="emit('navigate', $event)"
                    />
                </div>
                <div v-else class="nse-tree__inner">
                    <div class="nse-tree__head">
                        <span class="nse-tree__summary">共 {{ chapters.length }} 章 · {{ unpublishedCount }} 未发布</span>
                        <div class="nse-tree__head-actions">
                            <Tooltip :text="readonly ? READONLY_REASON : '新建章节'">
                                <span class="nse-tip-host">
                                    <IconButton
                                        icon-class="i-lucide-plus"
                                        size="xs"
                                        :disabled="readonly"
                                        aria-label="新建章节"
                                        @click="emit('navigate', 'new-chapter')"
                                    />
                                </span>
                            </Tooltip>
                            <Tooltip :text="readonly ? READONLY_REASON : '导入章节'">
                                <span class="nse-tip-host">
                                    <IconButton
                                        icon-class="i-lucide-upload"
                                        size="xs"
                                        :disabled="readonly"
                                        aria-label="导入章节"
                                        @click="emit('navigate', 'import')"
                                    />
                                </span>
                            </Tooltip>
                        </div>
                    </div>

                    <Separator />

                    <div class="nse-tree__list nb-ui-scrollbar-thin">
                        <Button
                            variant="ghost"
                            size="sm"
                            block
                            class="nse-volume-row"
                            :aria-expanded="volumeExpanded"
                            @click="volumeExpanded = !volumeExpanded"
                        >
                            <span class="nse-volume-row__left">
                                <span
                                    class="i-lucide-chevron-down nse-volume-chevron"
                                    :class="{'nse-volume-chevron--closed': !volumeExpanded}"
                                    aria-hidden="true"
                                />
                                <span>卷一</span>
                            </span>
                            <span class="nse-tree-num">{{ chapters.length }}</span>
                        </Button>

                        <div v-if="volumeExpanded" class="nse-chapter-list" role="list">
                            <div v-for="item in chapters" :key="item.id" role="listitem">
                                <Button
                                    :variant="item.id === activeChapterId ? 'accent' : 'ghost'"
                                    size="sm"
                                    block
                                    class="nse-chapter-row"
                                    :class="{'nse-chapter-row--active': item.id === activeChapterId}"
                                    :aria-current="item.id === activeChapterId ? 'page' : undefined"
                                    :data-chapter-item="item.id"
                                    @click="handleSelectChapter(item.id)"
                                >
                                    <span class="nse-chapter-row__left">
                                        <span
                                            class="nse-dot"
                                            :class="item.status === 'published' ? 'nse-dot--success' : 'nse-dot--warning'"
                                            aria-hidden="true"
                                        />
                                        <span class="nse-chapter-row__title">{{ item.title || "未命名章节" }}</span>
                                    </span>
                                    <span class="nse-tree-num">
                                        {{ (item.id === activeChapterId ? wordCount : item.publishedWordCount).toLocaleString("zh-CN") }}
                                    </span>
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div class="nse-tree__foot">
                        <Button
                            variant="secondary"
                            size="sm"
                            block
                            icon-class="i-lucide-table-2"
                            class="nse-manage-btn"
                            @click="emit('navigate', 'toc')"
                        >
                            管理全部卷章
                        </Button>
                    </div>
                </div>
            </aside>

            <!-- 第 2 轮窄屏目录抽屉：44px 触控行、分卷折叠、底栏新建与导入 -->
            <Drawer v-if="isR2" v-model:open="mobileTreeOpen" direction="left" title="青灯录">
                <StudioEditorChapterTree
                    :volumes="volumeGroups"
                    :active-chapter-id="activeChapterId"
                    :active-word-count="wordCount"
                    :total-chapters="chapters.length"
                    :readonly="readonly"
                    :readonly-desc-id="readonlyDescId"
                    mode="drawer"
                    :expanded-volumes="expandedVolumes"
                    @select="handleSelectChapter"
                    @toggle-volume="handleToggleVolume"
                    @navigate="mobileTreeOpen = false; emit('navigate', $event)"
                />
                <template #footer>
                    <div class="nse-r2-drawer-foot">
                        <Button
                            variant="secondary"
                            size="touch"
                            block
                            icon-class="i-lucide-plus"
                            :disabled="readonly"
                            data-drawer-new-chapter
                            @click="mobileTreeOpen = false; emit('navigate', 'new-chapter')"
                        >
                            新建章节
                        </Button>
                        <Button
                            variant="ghost"
                            size="touch"
                            icon-class="i-lucide-upload"
                            :disabled="readonly"
                            data-drawer-import-chapter
                            @click="mobileTreeOpen = false; emit('navigate', 'import')"
                        >
                            导入
                        </Button>
                    </div>
                </template>
            </Drawer>

            <!-- 第 1 轮窄屏目录抽屉 -->
            <Drawer v-else v-model:open="mobileTreeOpen" direction="left" title="青灯录 · 目录">
                <div class="nse-drawer-tree">
                    <div class="nse-tree__head">
                        <span class="nse-tree__summary">共 {{ chapters.length }} 章 · {{ unpublishedCount }} 未发布</span>
                    </div>
                    <Separator />
                    <div class="nse-chapter-list" role="list">
                        <div v-for="item in chapters" :key="item.id" role="listitem">
                            <Button
                                :variant="item.id === activeChapterId ? 'accent' : 'ghost'"
                                size="touch"
                                block
                                class="nse-chapter-row"
                                :class="{'nse-chapter-row--active': item.id === activeChapterId}"
                                @click="handleSelectChapter(item.id)"
                            >
                                <span class="nse-chapter-row__left">
                                    <span
                                        class="nse-dot"
                                        :class="item.status === 'published' ? 'nse-dot--success' : 'nse-dot--warning'"
                                        aria-hidden="true"
                                    />
                                    <span class="nse-chapter-row__title">{{ item.title || "未命名章节" }}</span>
                                </span>
                                <span class="nse-tree-num">
                                    {{ (item.id === activeChapterId ? wordCount : item.publishedWordCount).toLocaleString("zh-CN") }}
                                </span>
                            </Button>
                        </div>
                    </div>
                </div>
            </Drawer>

            <!-- 右侧编辑主列 -->
            <main class="nse-editor-col" aria-label="章节编辑器">
                <!-- 常驻 44px 状态轨：正常 / 冲突 / 只读原位切换，0px 纵向位移 -->
                <div
                    class="nse-status-rail"
                    :class="{'nse-status-rail--danger': statusIsAlert}"
                    :role="statusIsAlert ? 'alert' : 'status'"
                    aria-live="polite"
                    data-studio-status-rail
                >
                    <Transition name="nse-fade" mode="out-in">
                        <div v-if="statusMode === 'readonly'" key="readonly" class="nse-status-rail__row">
                            <div class="nse-status-rail__left">
                                <span class="i-lucide-lock nse-rail-icon nse-rail-icon--danger" aria-hidden="true" />
                                <span class="nse-rail-strong">只读</span>
                                <span class="nse-rail-muted">{{ READONLY_REASON }}</span>
                            </div>
                            <div class="nse-status-rail__right">
                                <Button variant="ghost" :size="touchUi ? 'touch' : 'xs'" focus-ring="inset" @click="emit('navigate', 'settings')">
                                    作品设置
                                </Button>
                            </div>
                        </div>

                        <div v-else-if="statusMode === 'conflict'" key="conflict" class="nse-status-rail__row">
                            <div class="nse-status-rail__left">
                                <span class="i-lucide-circle-alert nse-rail-icon nse-rail-icon--danger" aria-hidden="true" />
                                <span class="nse-rail-strong">{{ touchUi ? "远端已更新" : "远端草稿已被更新" }}</span>
                            </div>
                            <div class="nse-status-rail__right nse-conflict-actions">
                                <Button
                                    variant="secondary"
                                    :size="touchUi ? 'touch' : 'xs'"
                                    focus-ring="inset"
                                    aria-label="载入远端草稿"
                                    data-conflict-load
                                    @click="loadRemoteConfirmOpen = true"
                                >
                                    {{ touchUi ? "载入" : "载入远端草稿" }}
                                </Button>
                                <Button
                                    variant="danger"
                                    :size="touchUi ? 'touch' : 'xs'"
                                    focus-ring="inset"
                                    aria-label="覆盖远端草稿"
                                    data-conflict-overwrite
                                    @click="handleOverwriteRemote"
                                >
                                    {{ touchUi ? "覆盖" : "覆盖远端" }}
                                </Button>
                            </div>
                        </div>

                        <div v-else key="normal" class="nse-status-rail__row">
                            <div class="nse-status-rail__left">
                                <span
                                    class="nse-dot"
                                    :class="saveState === 'dirty' || saveState === 'saving' ? 'nse-dot--warning' : activeChapter.status === 'published' ? 'nse-dot--success' : 'nse-dot--neutral'"
                                    aria-hidden="true"
                                />
                                <span v-if="!compact" class="nse-rail-meta">{{ activeChapter.volumeTitle }}</span>
                                <span v-if="!compact" class="nse-rail-dot" aria-hidden="true">·</span>
                                <span class="nse-rail-meta">
                                    {{ activeChapter.status === "published" ? `已发布 v${activeChapter.draftVersion}` : `草稿 v${activeChapter.draftVersion}` }}
                                </span>
                                <span class="nse-rail-dot" aria-hidden="true">·</span>
                                <span class="nse-rail-meta nse-num" data-studio-word-count>
                                    {{ wordCount.toLocaleString("zh-CN") }} 字
                                </span>
                                <Badge
                                    v-if="showLimitHint"
                                    :tone="overLimit ? 'danger' : 'warning'"
                                    variant="soft"
                                    size="sm"
                                    class="nse-num"
                                    data-studio-limit-badge
                                >
                                    {{ codePointCount.toLocaleString("zh-CN") }} / {{ CHAPTER_CONTENT_MAX.toLocaleString("zh-CN") }}
                                </Badge>
                                <Tooltip v-if="commentCount > 0" text="私有批注">
                                    <Button
                                        variant="ghost"
                                        :size="touchUi ? 'touch' : 'xs'"
                                        focus-ring="inset"
                                        icon-class="i-lucide-lock"
                                        class="nse-comment-chip nse-num"
                                        :aria-label="`私有批注 ${commentCount} 处`"
                                        data-editor-comment-trigger
                                        @click="jumpToNextComment"
                                    >
                                        {{ commentCount }}
                                    </Button>
                                </Tooltip>
                            </div>

                            <div class="nse-status-rail__right nse-save-slot" data-studio-save-stamp>
                                <span v-if="pasteNotice" class="nse-rail-danger-text" data-studio-paste-notice>
                                    {{ pasteNotice }}
                                </span>
                                <template v-else-if="saveState === 'saving'">
                                    <Spinner size="sm" label="保存中" />
                                    <span class="nse-rail-meta">保存中</span>
                                </template>
                                <template v-else-if="saveState === 'dirty'">
                                    <span class="nse-dot nse-dot--warning" aria-hidden="true" />
                                    <span class="nse-rail-meta">未保存</span>
                                </template>
                                <template v-else-if="saveState === 'error'">
                                    <span class="i-lucide-circle-alert nse-rail-icon nse-rail-icon--danger" aria-hidden="true" />
                                    <span class="nse-rail-danger-text">保存失败</span>
                                    <Button variant="ghost" :size="touchUi ? 'touch' : 'xs'" focus-ring="inset" data-save-retry @click="performSave(false)">
                                        重试
                                    </Button>
                                </template>
                                <template v-else-if="saveState === 'unwritable'">
                                    <span class="i-lucide-triangle-alert nse-rail-icon nse-rail-icon--danger" aria-hidden="true" />
                                    <span class="nse-rail-danger-text">当前内容无法写回</span>
                                </template>
                                <span v-else class="nse-rail-muted nse-num">
                                    已保存 {{ activeChapter.updatedLabel }}
                                </span>
                            </div>
                        </div>
                    </Transition>
                </div>

                <!-- 候选 A 桌面固定工具条：位于状态轨下方，平滑展开/收起 -->
                <div
                    v-if="!compact"
                    class="nse-toolbar-collapse"
                    :class="{'nse-toolbar-collapse--open': toolbarMode === 'fixed'}"
                    :aria-hidden="toolbarMode !== 'fixed'"
                    :inert="toolbarMode !== 'fixed'"
                >
                    <div class="nse-toolbar-collapse__inner">
                        <StudioEditorFixedToolbar
                            :snapshot="snapshot"
                            :readonly="readonly"
                            :loading="loading"
                            :compact="false"
                            :focus-mode="focusMode && !drawerMode"
                            :elevated="isR2"
                            :readonly-desc-id="readonlyDescId"
                            :text-colors="textColors"
                            :highlight-colors="highlightColors"
                            @action="runAction"
                            @align="handleAlignChange"
                            @pick-text-color="handlePickTextColor"
                            @pick-highlight-color="handlePickHighlightColor"
                        />
                    </div>
                </div>

                <!-- 单一滚动区：暖桌衬托素笺纸面 -->
                <div
                    ref="scrollerRef"
                    class="nse-paper-scroll nb-ui-scrollbar-thin nb-ui-scrollbar-stable"
                    :style="effectiveKeyboardLiftPx > 0 ? {paddingBottom: `${effectiveKeyboardLiftPx + 72}px`, scrollPaddingBottom: `${effectiveKeyboardLiftPx + 72}px`} : undefined"
                    @click="handleScrollerClick"
                >
                    <article
                        class="nse-paper"
                        :class="{'nse-paper--focus': focusMode && !drawerMode}"
                        :aria-busy="loading"
                        data-studio-paper
                    >
                        <!-- 加载态骨架（同稿面等宽占位，不卸载 TipTap 挂载点以保留实例与状态） -->
                        <div v-if="loading" class="nse-skeleton" role="status" aria-live="polite" data-studio-skeleton>
                            <span class="nse-sr-only">正在加载章节草稿</span>
                            <div class="nse-skeleton__head">
                                <Skeleton width="84px" height="28px" />
                                <Skeleton width="46%" height="32px" />
                            </div>
                            <Separator />
                            <div class="nse-skeleton__body">
                                <Skeleton width="92%" height="18px" />
                                <Skeleton width="100%" height="18px" />
                                <Skeleton width="76%" height="18px" />
                                <Skeleton shape="block" height="84px" />
                                <Skeleton width="96%" height="18px" />
                                <Skeleton width="88%" height="18px" />
                                <Skeleton width="64%" height="18px" />
                            </div>
                        </div>

                        <div class="nse-paper__content" :class="{'nse-paper__content--hidden': loading}">
                            <div class="nse-title-row">
                                <div class="nse-kind-slot">
                                    <Select
                                        :model-value="activeChapter.kind"
                                        :options="CHAPTER_KIND_OPTIONS"
                                        size="sm"
                                        :readonly="readonly"
                                        aria-label="章节类型"
                                        data-studio-chapter-kind
                                        @update:model-value="handleKindChange"
                                    />
                                </div>
                                <div class="nse-title-slot">
                                    <Input
                                        :model-value="activeChapter.title"
                                        variant="inline"
                                        :maxlength="80"
                                        :readonly="readonly"
                                        placeholder="输入章节标题"
                                        aria-label="章节标题"
                                        data-studio-chapter-title
                                        @update:model-value="handleTitleInput"
                                    />
                                </div>
                            </div>

                            <Separator />

                            <!-- 真实 TipTap 富文本编辑区 -->
                            <div
                                class="nse-editor-wrap"
                                :class="{
                                    'nse-editor-wrap--focused': editorFocused && !readonly,
                                    'nse-editor-wrap--unwritable': saveState === 'unwritable',
                                }"
                            >
                                <div ref="editorMountRef" class="nse-editor-mount" />
                            </div>

                            <!-- 章末作者的话 -->
                            <section class="nse-author-note" aria-label="作者的话">
                                <div class="nse-author-note__head">
                                    <span class="nse-author-note__label">作者的话</span>
                                    <span class="nse-author-note__count nse-num" data-studio-note-count>
                                        {{ authorNoteLength }} / {{ AUTHOR_NOTE_MAX }}
                                    </span>
                                </div>
                                <Textarea
                                    :model-value="activeChapter.authorNote"
                                    autosize
                                    :min-rows="2"
                                    :max-rows="6"
                                    :maxlength="AUTHOR_NOTE_MAX"
                                    :readonly="readonly"
                                    size="sm"
                                    placeholder="写给读者的章末附言…"
                                    aria-label="作者的话"
                                    data-studio-author-note
                                    @update:model-value="handleAuthorNoteInput"
                                />
                            </section>
                        </div>
                    </article>

                    <!-- 候选 B 窄屏快捷块插入入口（叠加停靠，不占文档流） -->
                    <div v-if="floatingPlusVisible" class="nse-fab-slot">
                        <Tooltip text="插入块（/）" side="left">
                            <IconButton
                                icon-class="i-lucide-plus"
                                variant="secondary"
                                size="touch"
                                class="nse-fab-btn"
                                aria-label="插入块"
                                data-mobile-slash-trigger
                                @mousedown.prevent
                                @click="handleMobileQuickInsert"
                            />
                        </Tooltip>
                    </div>
                </div>

                <!-- 候选 A 窄屏固定工具条：吸在编辑区底部并随 visualViewport 上移 -->
                <div
                    v-if="compact && toolbarMode === 'fixed'"
                    class="nse-mobile-dock"
                    :style="effectiveKeyboardLiftPx > 0 ? {transform: `translateY(-${effectiveKeyboardLiftPx}px)`} : undefined"
                    data-mobile-toolbar-dock
                    :data-keyboard-lift="effectiveKeyboardLiftPx"
                >
                    <StudioEditorFixedToolbar
                        :snapshot="snapshot"
                        :readonly="readonly"
                        :loading="loading"
                        :compact="true"
                        :focus-mode="false"
                        :collision-boundary="isR2 ? scrollerRef : null"
                        :readonly-desc-id="readonlyDescId"
                        :text-colors="textColors"
                        :highlight-colors="highlightColors"
                        @action="runAction"
                        @align="handleAlignChange"
                        @pick-text-color="handlePickTextColor"
                        @pick-highlight-color="handlePickHighlightColor"
                    />
                </div>
                <div
                    v-if="isR2 && compact && simulatedKeyboardInset > 0 && keyboardLiftPx === 0"
                    class="nse-keyboard-stage"
                    :style="{height: `${simulatedKeyboardInset}px`}"
                    aria-hidden="true"
                    data-simulated-keyboard
                >
                    <span class="nse-keyboard-stage__label">系统软键盘区</span>
                </div>
            </main>
        </div>

        <!-- 非模态锚定浮层集合 -->
        <StudioEditorOverlays
            ref="overlaysRef"
            :compact="compact"
            :touch-mode="touchUi"
            :slash-side="slashSide"
            :overlay-cap-px="rootOverlayWidth"
            :readonly="readonly"
            :snapshot="snapshot"
            :text-colors="textColors"
            :highlight-colors="highlightColors"
            :selection-open="selectionOpen"
            :selection-anchor="selectionAnchor"
            :slash-menu-id="slashMenuId"
            :slash-groups="slashGroups"
            :slash-active-id="slashActiveId"
            :slash-anchor="slashAnchor"
            :dialect-block="visibleDialectBlock"
            :dialect-anchor="dialectAnchor"
            :dialect-focus-request="dialectFocusRequest"
            :ruby-open="rubyOpen"
            :ruby-anchor="rubyAnchor"
            :ruby-initial="rubyInitial"
            :ruby-can-remove="rubyCanRemove"
            :comment-open="commentOpen"
            :comment-anchor="commentAnchor"
            :comment-mode="commentState?.mode ?? 'view'"
            :comment-items="commentItems"
            :comment-cursor-index="commentState?.cursorIndex ?? 0"
            :comment-is-new="commentState?.isNew ?? false"
            :comment-initial-body="commentState?.initialBody ?? ''"
            :comment-quote="commentQuote"
            :link-open="linkOpen"
            :link-anchor="linkAnchor"
            :link-need-label="linkNeedLabel"
            :link-initial-label="linkInitialLabel"
            :link-initial-href="linkInitialHref"
            :link-can-remove="linkCanRemove"
            @action="runAction"
            @pick-text-color="handlePickTextColor"
            @pick-highlight-color="handlePickHighlightColor"
            @slash-select="handleSlashSelect"
            @slash-highlight="slashActiveId = $event"
            @update-callout="handleUpdateCallout"
            @update-bilingual="handleUpdateBilingual"
            @update-align="handleAlignChange"
            @unwrap-dialect="handleUnwrapDialect"
            @dialect-focus="dialectVisiblePinned = $event"
            @focus-editor="focusEditor"
            @ruby-save="handleRubySave"
            @ruby-remove="handleRubyRemove"
            @ruby-close="closeAllCards(true)"
            @comment-step="handleCommentStep"
            @comment-start-edit="handleCommentStartEdit"
            @comment-save="handleCommentSave"
            @comment-delete="handleCommentDelete"
            @comment-close="closeAllCards(true)"
            @link-save="handleLinkSave"
            @link-remove="handleLinkRemove"
            @link-close="closeAllCards(true)"
        />

        <!-- 载入远端草稿确认框：覆盖不可恢复的本地输入 -->
        <AlertDialog
            v-model:open="loadRemoteConfirmOpen"
            title="载入远端草稿？"
            description="本地未保存的改动将被远端最新版本替换。"
            confirm-label="载入远端草稿"
            tone="danger"
            @confirm="handleConfirmLoadRemote"
        />
    </div>
</template>

<style scoped>
/* 严格遵循主题 token：无字面颜色、无字面圆角、无等宽字体、字重仅 --weight-normal / --weight-medium */
.nse-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    container-name: nse-shell;
    container-type: inline-size;
    overflow: hidden;
}

.nse-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.nse-num {
    font-variant-numeric: tabular-nums;
}

.nse-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

/* ---- 顶栏 ---- */
.nse-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-4);
    min-height: 52px;
    padding: var(--space-2) var(--space-6);
    background-color: var(--bg-panel);
    border-bottom: var(--border-w) solid var(--divider);
    flex-shrink: 0;
    user-select: none;
}

.nse-header__left {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.nse-header__center {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.nse-header__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 0;
}

.nse-back-btn {
    color: var(--text-secondary);
}

.nse-slash {
    color: var(--divider);
    font-size: var(--text-sm);
    flex-shrink: 0;
}

.nse-work-title {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-ver-badge {
    margin-left: var(--space-1);
}

.nse-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-pill);
    background-color: color-mix(in srgb, var(--accent-main) 14%, var(--bg-panel));
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    flex-shrink: 0;
}

.nse-avatar--mobile {
    margin-left: auto;
}

/* ---- 窄屏顶栏折排，与现有工作台一致 ---- */
.nse-shell--compact .nse-header {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5) 0;
}

.nse-shell--compact .nse-header__left {
    width: 100%;
}

.nse-shell--compact .nse-header__right {
    order: 2;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: var(--space-2);
}

.nse-shell--compact .nse-header__center {
    order: 3;
    justify-content: center;
}

/* ---- 主体分栏 ---- */
.nse-body {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
}

.nse-tree {
    width: 260px;
    flex-shrink: 0;
    background-color: var(--bg-sidebar);
    border-right: var(--border-w) solid var(--divider);
    opacity: 1;
    overflow: hidden;
    transition:
        width var(--motion-layout) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout),
        border-right-color var(--motion-fast) var(--ease-layout);
    user-select: none;
}

.nse-tree--collapsed {
    width: 0;
    opacity: 0;
    border-right-color: transparent;
}

.nse-tree__inner {
    width: 260px;
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.nse-tree__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 44px;
    padding: var(--space-2) var(--space-5);
    flex-shrink: 0;
}

.nse-tree__summary {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.nse-tree__head-actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
}

.nse-tree__list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4) var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.nse-volume-row,
.nse-chapter-row {
    justify-content: space-between;
    font-weight: var(--weight-normal);
}

.nse-volume-row__left,
.nse-chapter-row__left {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.nse-volume-chevron {
    font-size: var(--text-xs);
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.nse-volume-chevron--closed {
    transform: rotate(-90deg);
}

.nse-chapter-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding-left: var(--space-2);
}


.nse-chapter-row__title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-tree-num {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nse-chapter-row--active .nse-tree-num {
    color: var(--accent-text);
}

.nse-tree__foot {
    padding: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
    flex-shrink: 0;
}

.nse-manage-btn {
    justify-content: center;
}

.nse-drawer-tree {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

/* ---- 状态点 ---- */
.nse-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
}

.nse-dot--success {
    background-color: var(--status-success);
}

.nse-dot--warning {
    background-color: var(--status-warning);
}

.nse-dot--neutral {
    background-color: var(--text-muted);
}

/* ---- 右侧编辑列 ---- */
.nse-editor-col {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

/* 常驻定高 44px 状态轨，所有状态在原位切换，0px 纵向位移 */
.nse-status-rail {
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0 var(--space-6);
    background-color: color-mix(in srgb, var(--bg-panel) 65%, var(--bg-main));
    border-bottom: var(--border-w) solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-layout);
    user-select: none;
}

.nse-status-rail--danger {
    background-color: color-mix(in srgb, var(--status-danger-bg) 52%, var(--bg-panel));
}

.nse-status-rail__row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-width: 0;
}

.nse-status-rail__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding: 6px;
    margin: -6px;
    overflow: hidden;
}

.nse-status-rail__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    flex-shrink: 0;
}

.nse-save-slot {
    min-width: 128px;
}

.nse-conflict-actions {
    gap: var(--space-2);
}

.nse-rail-icon {
    font-size: var(--text-sm);
    flex-shrink: 0;
}

.nse-rail-icon--danger {
    color: var(--status-danger);
}

.nse-rail-strong {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
}

.nse-rail-meta {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.nse-rail-muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-rail-danger-text {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--status-danger);
    white-space: nowrap;
}

.nse-rail-dot {
    color: var(--text-muted);
    font-size: var(--text-xs);
    flex-shrink: 0;
}

.nse-comment-chip {
    color: var(--text-secondary);
}

.nse-shell--compact .nse-status-rail {
    padding: 0 var(--space-5);
}

.nse-shell--compact .nse-save-slot {
    min-width: auto;
}

/* 候选 A 桌面工具条折叠过渡：收起时平滑归零，不跳变 */
.nse-toolbar-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    flex-shrink: 0;
    transition:
        grid-template-rows var(--motion-move) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.nse-toolbar-collapse--open {
    grid-template-rows: 1fr;
    opacity: 1;
}

.nse-toolbar-collapse__inner {
    min-height: 0;
    overflow: hidden;
}

.nse-toolbar-collapse--open .nse-toolbar-collapse__inner {
    overflow: visible;
}

.nse-mobile-dock {
    flex-shrink: 0;
    transition: transform var(--motion-fast) var(--ease-layout);
}

/* ---- 纸面滚动区与稿面 ---- */
.nse-paper-scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: var(--space-7) var(--space-6) 56px;
    scroll-padding-block: var(--space-7);
}

.nse-shell--compact .nse-paper-scroll {
    padding: var(--space-5) var(--space-4) var(--space-8);
}

.nse-paper {
    width: min(720px, 100%);
    margin-inline: auto;
    background-color: var(--page-surface, var(--bg-panel));
    border: var(--border-w) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: var(--radius-control);
    box-shadow: var(--page-lift, var(--shell-card-shadow));
    padding: 40px 56px 48px;
    transition: width var(--motion-layout) var(--ease-layout);
}

.nse-paper--focus {
    width: min(760px, 100%);
}

.nse-shell--compact .nse-paper {
    padding: 20px 18px 28px;
}

.nse-paper__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    opacity: 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nse-paper__content--hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
}

/* 加载骨架 */
.nse-skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    min-height: 460px;
}

.nse-skeleton__head {
    display: flex;
    align-items: center;
    gap: var(--space-5);
}

.nse-skeleton__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding-top: var(--space-2);
}

/* 章节标题行 */
.nse-title-row {
    display: flex;
    align-items: center;
    gap: var(--space-5);
}

.nse-kind-slot {
    width: 84px;
    flex-shrink: 0;
}

.nse-title-slot {
    flex: 1;
    min-width: 0;
    padding-inline: var(--space-4);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.35;
    color: var(--page-ink, var(--text-main));
}

/* 富文本稿面排版（呼应 nb-reader 素笺版刻，并保留轻编辑态边界提示） */
.nse-editor-wrap {
    border-radius: var(--radius-inline);
    transition: box-shadow var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.nse-editor-wrap--unwritable {
    background-color: color-mix(in srgb, var(--status-danger-bg) 38%, transparent);
    box-shadow: inset calc(var(--border-w) * 2) 0 0 var(--status-danger);
    padding-inline: var(--space-4);
}

.nse-editor-mount :deep(.nse-prose) {
    min-height: 360px;
    outline: none;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: var(--weight-normal);
    line-height: 1.9;
    color: var(--page-ink, var(--text-main));
    --markdown-font-size: 17px;
    --markdown-line-height: 1.9;
    --markdown-block-gap: 1em;
    overflow-wrap: break-word;
    line-break: strict;
}

.nse-editor-mount :deep(.nse-prose p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    color: var(--text-muted);
    pointer-events: none;
}

.nse-editor-mount :deep(.nse-prose strong),
.nse-editor-mount :deep(.nse-prose b) {
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

/* 中文不做机械斜体剪切，强调切换楷体字面 */
.nse-editor-mount :deep(.nse-prose em),
.nse-editor-mount :deep(.nse-prose i) {
    font-style: normal;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink, var(--text-main)) 90%, var(--accent-main));
}

.nse-editor-mount :deep(.nse-prose del),
.nse-editor-mount :deep(.nse-prose s) {
    color: var(--text-muted);
}

.nse-editor-mount :deep(.nse-prose h1),
.nse-editor-mount :deep(.nse-prose h2),
.nse-editor-mount :deep(.nse-prose h3) {
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
    line-height: 1.4;
    color: var(--page-ink, var(--text-main));
}

.nse-editor-mount :deep(.nse-prose h1),
.nse-editor-mount :deep(.nse-prose h2) {
    font-size: var(--text-xl);
}

.nse-editor-mount :deep(.nse-prose h3) {
    font-size: 17px;
}

/* 遵循不用等宽字体与字号 4+1 档的原型约束 */
.nse-editor-mount :deep(.nse-prose sub),
.nse-editor-mount :deep(.nse-prose sup) {
    font-size: var(--text-2xs);
}

.nse-editor-mount :deep(.nse-prose code),
.nse-editor-mount :deep(.nse-prose code *),
.nse-editor-mount :deep(.nse-prose pre),
.nse-editor-mount :deep(.nse-prose pre *),
.nse-editor-mount :deep(.nse-prose .nb-html-block),
.nse-editor-mount :deep(.nse-prose .nb-raw-inline-html) {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    border-radius: var(--radius-inline);
}

.nse-editor-mount :deep(.nse-prose .nb-comment-marker[data-count]::after) {
    font-weight: var(--weight-medium);
}

.nse-editor-mount :deep(.nse-prose pre) {
    padding: var(--space-4) var(--space-5);
    border: var(--border-w) solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-main) 55%, var(--page-surface, var(--bg-panel)));
}

/* 引文：左上直角书钩 + 渐隐淡墨丝 */
.nse-editor-mount :deep(.nse-prose blockquote) {
    position: relative;
    margin: 0;
    padding: var(--space-3) var(--space-5) var(--space-3) var(--space-7);
    border: 0;
    background-color: transparent;
    font-family: var(--font-emphasis, var(--font-display));
    color: color-mix(in srgb, var(--page-ink, var(--text-main)) 84%, var(--page-surface, var(--bg-panel)));
}

.nse-editor-mount :deep(.nse-prose blockquote::before) {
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

.nse-editor-mount :deep(.nse-prose blockquote::after) {
    content: "";
    position: absolute;
    top: calc(var(--space-4) + 12px);
    bottom: var(--space-3);
    left: var(--space-2);
    width: var(--border-w);
    background-image: linear-gradient(
        to bottom,
        color-mix(in srgb, var(--page-ink, var(--text-main)) 24%, transparent),
        transparent
    );
    pointer-events: none;
}

/* 提示块：素笺通眉栏线，不铺整块饱和底色、不贴左侧粗色条 */
.nse-editor-mount :deep(.nse-prose .nb-callout) {
    --nse-co-tone: color-mix(in srgb, var(--status-info) 70%, var(--page-ink, var(--text-main)));
    --nse-co-rule: color-mix(in srgb, var(--status-info) 38%, var(--divider));
    border: 0;
    border-top: var(--border-w) solid var(--nse-co-rule);
    border-bottom: var(--border-w) solid var(--nse-co-rule);
    border-radius: initial;
    background-color: transparent;
    padding: var(--space-4) var(--space-2);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-3);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.nse-editor-mount :deep(.nse-prose .nb-callout--tip) {
    --nse-co-tone: color-mix(in srgb, var(--status-success) 68%, var(--page-ink, var(--text-main)));
    --nse-co-rule: color-mix(in srgb, var(--status-success) 40%, var(--divider));
    border-bottom-style: dashed;
}

.nse-editor-mount :deep(.nse-prose .nb-callout--important) {
    --nse-co-tone: var(--accent-text);
    --nse-co-rule: color-mix(in srgb, var(--accent-main) 40%, var(--divider));
}

.nse-editor-mount :deep(.nse-prose .nb-callout--warning) {
    --nse-co-tone: color-mix(in srgb, var(--status-warning) 72%, var(--page-ink, var(--text-main)));
    --nse-co-rule: color-mix(in srgb, var(--status-warning) 44%, var(--divider));
    border-bottom-style: double;
    border-bottom-width: calc(var(--border-w) * 3);
}

.nse-editor-mount :deep(.nse-prose .nb-callout--caution) {
    --nse-co-tone: color-mix(in srgb, var(--status-danger) 74%, var(--page-ink, var(--text-main)));
    --nse-co-rule: color-mix(in srgb, var(--status-danger) 48%, var(--divider));
    border-bottom-style: double;
    border-bottom-width: calc(var(--border-w) * 3);
}

.nse-editor-mount :deep(.nse-prose .nb-callout__title) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--nse-co-tone);
    margin-bottom: var(--space-2);
}

/* 双语对照：原文上方的弱色译文与极淡边界 */
.nse-editor-mount :deep(.nse-prose .nb-bilingual-block) {
    padding: var(--space-3) var(--space-4);
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-2);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.nse-editor-mount :deep(.nse-prose .nb-bilingual-block::before) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
    margin-bottom: var(--space-2);
}

.nse-editor-mount :deep(.nse-prose .nb-bilingual-block[data-bilingual-text=""]::before) {
    content: "未填译文";
    color: var(--text-muted);
}

/* 对齐块：静止态素净，悬停/聚焦显极淡虚线框提示块域 */
.nse-editor-mount :deep(.nse-prose align) {
    padding-block: var(--space-1);
    outline: var(--border-w) dashed transparent;
    outline-offset: var(--space-2);
    border-radius: var(--radius-inline);
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.nse-editor-mount :deep(.nse-prose [data-dialect-active="true"]) {
    outline-color: color-mix(in srgb, var(--accent-main) 46%, transparent);
}

/* 分隔线：居中淡墨细丝 */
.nse-editor-mount :deep(.nse-prose hr) {
    border: 0;
    height: var(--space-5);
    width: min(14em, 64%);
    margin: var(--space-4) auto;
    background-image:
        linear-gradient(
            135deg,
            transparent 42%,
            color-mix(in srgb, var(--page-ink, var(--text-main)) 42%, transparent) 42%,
            color-mix(in srgb, var(--page-ink, var(--text-main)) 42%, transparent) 58%,
            transparent 58%
        ),
        linear-gradient(to right, transparent, color-mix(in srgb, var(--page-ink, var(--text-main)) 22%, transparent) 78%, transparent),
        linear-gradient(to left, transparent, color-mix(in srgb, var(--page-ink, var(--text-main)) 22%, transparent) 78%, transparent);
    background-size: 7px 7px, calc(50% - 14px) var(--border-w), calc(50% - 14px) var(--border-w);
    background-position: center, left center, right center;
    background-repeat: no-repeat;
}

.nse-editor-mount :deep(.nse-prose mark) {
    border-radius: var(--radius-inline);
}

.nse-editor-mount :deep(.nse-prose a) {
    color: var(--accent-text);
    text-decoration: underline;
    text-underline-offset: 0.22em;
    text-decoration-color: color-mix(in srgb, var(--accent-main) 42%, transparent);
}

.nse-editor-mount :deep(.nse-prose .nb-ruby-text) {
    cursor: pointer;
    font-size: var(--text-2xs);
}

.nse-editor-mount :deep(.nse-prose .nb-comment-current) {
    border-radius: var(--radius-inline);
}

/* 作者的话 */
.nse-author-note {
    margin-top: var(--space-4);
    padding-top: var(--space-6);
    border-top: var(--border-w) dashed var(--page-rule, var(--divider));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nse-author-note__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
}

.nse-author-note__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.nse-author-note__count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

/* 候选 B 窄屏悬浮插入按钮 */
.nse-fab-slot {
    position: sticky;
    bottom: var(--space-4);
    display: flex;
    justify-content: flex-end;
    margin-top: var(--space-4);
    pointer-events: none;
}

.nse-fab-btn {
    pointer-events: auto;
}

/* 状态轨淡入淡出 */
.nse-fade-enter-active,
.nse-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nse-fade-enter-from,
.nse-fade-leave-to {
    opacity: 0;
}

/* ---- 第 2 轮外壳：案头无框承载 + 素白纸笺目录 + 窄屏紧凑衔接 ---- */
.nse-shell--r2 .nse-tree {
    width: 264px;
    background-color: transparent;
    border-right-color: transparent;
}

.nse-shell--r2 .nse-tree--collapsed {
    width: 0;
}

.nse-tree__inner--r2 {
    width: 264px;
}

.nse-shell--r2 .nse-status-rail {
    height: 44px;
    padding: 0 var(--space-6);
    background-color: transparent;
    border-bottom: 0;
}

.nse-shell--r2 .nse-status-rail__row {
    width: min(720px, 100%);
    margin-inline: auto;
    transition: width var(--motion-layout) var(--ease-layout);
}

.nse-shell--r2.nse-shell--focus .nse-status-rail__row {
    width: min(760px, 100%);
}

.nse-shell--r2 .nse-status-rail--danger .nse-status-rail__row {
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--status-danger-bg) 62%, var(--page-surface, var(--bg-panel)));
}

.nse-shell--r2 .nse-paper-scroll {
    padding: var(--space-3) var(--space-6) 64px;
}

.nse-shell--r2 .nse-paper {
    border-radius: var(--radius-panel);
}

.nse-shell--r2.nse-shell--compact .nse-status-rail {
    height: 52px;
    padding: 0 var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    background-color: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 48%, var(--bg-main));
}

.nse-shell--r2.nse-shell--compact .nse-status-rail--danger {
    background-color: color-mix(in srgb, var(--status-danger-bg) 56%, var(--page-surface, var(--bg-panel)));
}

.nse-shell--r2.nse-shell--compact .nse-status-rail--danger .nse-status-rail__row {
    padding: 0;
    background-color: transparent;
}

.nse-shell--r2.nse-shell--compact .nse-status-rail__row {
    width: 100%;
    gap: var(--space-2);
}

.nse-shell--r2.nse-shell--compact .nse-status-rail__left {
    gap: var(--space-2);
    padding: 0;
    margin: 0;
}

.nse-shell--r2.nse-shell--compact .nse-status-rail__right {
    gap: var(--space-1);
}

.nse-shell--r2.nse-shell--compact .nse-paper-scroll {
    padding: var(--space-3) var(--space-3) var(--space-7);
}

.nse-shell--r2.nse-shell--compact .nse-paper {
    border-radius: var(--radius-control);
    padding: 18px 16px 28px;
}

.nse-shell--r2.nse-shell--compact .nse-title-row {
    gap: var(--space-3);
}

.nse-shell--r2.nse-shell--compact .nse-title-slot {
    padding-inline: var(--space-2);
}

.nse-r2-drawer-foot {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.nse-keyboard-stage {
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: color-mix(in srgb, var(--text-main) 8%, var(--bg-main));
    border-top: var(--border-w) solid var(--divider);
    pointer-events: none;
}

.nse-keyboard-stage__label {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .nse-tree,
    .nse-volume-chevron,
    .nse-status-rail,
    .nse-toolbar-collapse,
    .nse-mobile-dock,
    .nse-paper,
    .nse-paper__content,
    .nse-editor-wrap,
    .nse-fade-enter-active,
    .nse-fade-leave-active {
        transition-duration: 0.01ms;
    }
}
</style>
