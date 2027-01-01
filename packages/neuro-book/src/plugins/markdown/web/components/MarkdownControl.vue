<script setup lang="ts">
/** Markdown 富文本控件（同名 .md）：一个 Tiptap 编辑器实例，按编辑器控件合同（`nbook/plugins/editor/web/control.ts`）绑定文档。 */
import {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import type {Node as PMNode} from "@tiptap/pm/model";
import {EditorState, Selection, TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import type {EditorProps} from "@tiptap/pm/view";
import {motionMs} from "@notnotype/nb-ui/composables";
import {computed, inject, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import "@notnotype/nb-markdown/markdown.css";

import {chapterDraftCovers, clearFind, closeInlineDraft, createMarkdownEditorExtensions, findState, FRONTMATTER_REQUEST, inlineDrafts, landChapterDraft, listComments, markdownEditingActions, MarkdownProperties, markShownComment, paintChapterDraft, REFRESH_REFERENCE_LINKS, releaseSelection, setFind, setParagraphFocus, setFrontmatterEol, setFrontmatterHidden} from "@notnotype/nb-markdown/editor";
import type {MarkdownViewHost} from "@notnotype/nb-markdown/editor";
import {markdownViewContext, useMarkdownText} from "@notnotype/nb-markdown/host";
import {STICKER_PREVIEW_MIN_SIZE} from "@notnotype/nb-markdown";
import type {StickerPreview} from "@notnotype/nb-markdown";
import ImagePreviewDialog from "nbook/ui/media/ImagePreviewDialog.vue";
import {codecFor, frontmatterOf, isWholeFrontmatter} from "@notnotype/nb-markdown/language";
import type {MarkdownCodec, MarkdownLanguage, SourceMap} from "@notnotype/nb-markdown/language";

import {editorEdgeTakenKey, editorImmersiveKey, editorMenusKey, editorToolbarSlotKey, editorZenKey, markdownEditorOptionsKey, markdownLineCharsWriterKey} from "nbook/plugins/editor/shared/contracts";
import type {EditorControlHandle, EditorEditing, EditorZen, EditorOutline, TextEditorBinding, ViewStateSlot} from "nbook/plugins/editor/shared/contracts";
import type {EditorControlEmits} from "nbook/plugins/editor/web/control";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {describeRawHitInProse} from "nbook/shared/prose-spans";
import {LINE_CHARS_IDE, LINE_CHARS_WRITING} from "nbook/shared/line-chars";
import type {LineChars} from "nbook/shared/line-chars";

import {NBOOK_IMAGE_MISSING, nbookChips} from "../host";
import {markdownMediaKey} from "../media";
import {markdownPropertiesDescribeKey} from "../properties-catalog";
import {createViewImages} from "../view-images";
import {classifyTarget, isFileTarget} from "../../shared/targets";
import {MARGIN_GAP, MARGIN_WIDTH} from "./menus/comments/margin-layout";
import {languageFor} from "../language-registry";
import {usePropertiesOpen} from "../properties-open";
import MarkdownFindBar from "./find/MarkdownFindBar.vue";
import MeasureHandles from "./MeasureHandles.vue";
import MarkdownMenus from "./menus/MarkdownMenus.vue";
import MarkdownToolbar from "./menus/MarkdownToolbar.vue";
import AnnotationCardLayer from "./annotations/AnnotationCardLayer.vue";
import AnnotationNoteLayer from "./annotations/AnnotationNoteLayer.vue";
import {MarkdownAnnotations} from "../parts/annotations/paint";
import {freshTabState, useAnnotations} from "../parts/annotations/useAnnotations";
import type {AnnotationTabState} from "../parts/annotations/useAnnotations";
import "../parts/annotations/annotations.css";
import {markdownAssetsKey} from "../parts/asset-urls";
import {focusEditorFromBlankArea, selectBeside, useMarkdownPlaceholder} from "../parts/placeholder";
import {markdownReportKey} from "../parts/report";
import {markdownStickersKey} from "../parts/stickers";
import {glowBoxes} from "../parts/reveal-glow";
import type {GlowBox} from "../parts/reveal-glow";
import {useParagraphLamp} from "../parts/paragraph-lamp";
import {useZenPage} from "../parts/zen-page";
import {syntaxCatalogKey} from "../syntax-catalog";

// `locale`：控件合同的一员。本控件不按它取文字：引用小块的悬停提示与图片的说明经窗口注入的翻译端口（下面的 `context`），
// 编辑器区传的 `locale` 就是那个端口的语言。
const props = defineProps<{binding: TextEditorBinding | null; host: ViewStateSlot; readonly: boolean; visible: boolean; label: string; placeholder?: string; locale?: DisplayLocale}>();
const emit = defineEmits<EditorControlEmits>();

/** 编辑器区给的菜单；Lab 与组件测试不经插件挂控件时没有，就没有工具栏与菜单。 */
const menus = inject(editorMenusKey, null);
/** 工具栏并入面包屑那一行时传送到这里；传送出去后它不在控件里，这个控件不可见时要自己不画。 */
const toolbarSlot = inject(editorToolbarSlotKey, null);
const immersiveState = inject(editorImmersiveKey, null);
/** 右缘被场景里别的东西占着时页边先不画。 */
const edgeTaken = inject(editorEdgeTakenKey, null);
const immersive = computed(() => immersiveState?.value === true);
/** 禅模式里稿纸的设定；不在禅模式里、或没有注入时是 null。 */
const zen: Readonly<Ref<EditorZen | null>> = inject(editorZenKey, null) ?? ref(null);
/** 纸面排版（设置“Markdown 正文”）；没有注入时（Lab）用样式里的缺省。 */
const paperOptions = inject(markdownEditorOptionsKey, null);
/** 变量只写在本控件的根上：更外层的 `--markdown-font-size` 会被对话里的 Markdown 展示器继承。字体留空不写，走皮肤与界面字体。 */
const paperStyle = computed(() => {
    const options = paperOptions?.value;
    if (options === undefined) return undefined;
    return {
        "--markdown-font-size": `${String(options.fontSize)}px`,
        "--markdown-line-height": String(options.lineHeight),
        ...(options.fontFamily === "" ? {} : {"--markdown-user-font": options.fontFamily}),
    };
});
const showProperties = computed(() => paperOptions?.value.showProperties ?? true);
const writeLineChars = inject(markdownLineCharsWriterKey, null);
/** 没有设置可写时（Lab、组件测试）把手改出来的值只记在这里。 */
const ownChars = ref<LineChars | null>(null);
/** 松手后到设置生效前的值。 */
const draggedChars = ref<LineChars | null>(null);
/** 还没落定的写设置次数：有的话 `draggedChars` 不能摘。 */
let writing = 0;
/** 版心宽过渡在走时的帧号，0 表示没在走。 */
let gliding = 0;
const draggingMeasure = ref(false);
/** 平时（禅模式外）用的字数；没设过时按场合取缺省。 */
const settingChars = computed<LineChars>(() => ownChars.value ?? paperOptions?.value.lineWidth ?? (immersive.value ? LINE_CHARS_WRITING : LINE_CHARS_IDE));
/** 写在根上的每行字数；null 是禅模式里跟着档位走。 */
const measureChars = computed<LineChars | null>(() => draggedChars.value ?? (zen.value === null ? settingChars.value : zen.value.chars));
/** 禅模式三档的版心是几个字号宽（定稿的比例）。 */
const ZEN_MEASURE = {narrow: 29.4, standard: 34, wide: 40} as const;
const zenStyle = computed(() => (zen.value === null ? undefined : {"--zen-lead": `${String(zen.value.lead)}px`, "--zen-measure": typeof measureChars.value === "number" ? measureChars.value : ZEN_MEASURE[zen.value.paper]}));
/** 正文一个字（含字距）多宽、稿纸两边留白共多宽、编辑区此刻放得下几个字（量不出时为 null）。把手与“每行字数”弹层都用这一份。 */
const measureUnit = shallowRef<{readonly char: number; readonly padding: number; readonly fits: number | null}>({char: 0, padding: 0, fits: null});
/** 段首空两格；没有注入时（Lab）跟设置的缺省一样开着。 */
const firstLineIndent = computed(() => paperOptions?.value.firstLineIndent ?? true);
const toolbarTarget = computed(() => (menus?.toolbarPlacement.value === "merged" ? (toolbarSlot?.value as HTMLElement | null | undefined) ?? null : null));
const catalog = inject(syntaxCatalogKey, null);
if (catalog === null) throw new Error("MarkdownControl 要由 nbook.markdown 交出的组件挂上：缺少方言目录（syntaxCatalogKey）");

watch(() => [zen.value === null, zen.value?.paper, zen.value?.chars] as const, () => {
    if (!draggingMeasure.value) draggedChars.value = null;
});

/** 停止输入这么久才把正文交给文档；保存、切换与离开之前会立即结算。 */
const COMMIT_DELAY_MS = 150;

/** 光标停下这么久才记到标签上（随会话记录保存，输出 30）；换文档与失焦时立即记。 */
const CURSOR_REMEMBER_MS = 1000;

/**
 * 每个标签一份，存在绑定的槽里：编辑状态（含撤销历史与选区）、原文对照（编解码器写回用，随每次被接受的写出累积）、
 * 确认过的修订、`source`（上次换入或上次交出被接受的正文，交出时作为合并的起点）、`held`（这个视图的输入没有进入正文：未裁决或
 * 写不出，别处的修改不重载它）与滚动位置。
 */
interface MarkdownViewState {
    state: EditorState;
    map: SourceMap;
    confirmed: number;
    source: string;
    held: boolean;
    scroll: number;
    /** 作者最后真正输入的位置；这个标签里还没打过字时是 null。只在内存里。 */
    written: number | null;
}

const text = useMarkdownText();

/** 属性的图标、显示名与类型（输出 59 到 61）：插件入口按贡献点建好，没有注入（Lab、组件测试）时面板照旧。 */
const describeProperty = inject(markdownPropertiesDescribeKey, undefined);

/** 插图能力（输出 54 到 58）：没有提供时（Lab、不带编辑器区的场景）粘贴照原来的粘贴、插图卡片只能插网址。 */
const media = inject(markdownMediaKey, null);
const report = inject(markdownReportKey, null);

/**
 * 打开链接（输出 53）：作品里的文件、用户资产与挂载方案里的文件在编辑器区打开；外部网址在新标签页打开（用临时的 `<a>`：`window.open` 打开
 * `mailto:` 会留下空白标签页）；文件内的片段（`#标题`）与别的方案不处理。“外部”只有 `http`、`https`、`mailto`（`classifyTarget`
 * 的缺省规则），所以写在文件里的 `javascript:` 一类不会被执行。没有编辑器区（`menus` 为 null）时没有这个能力。
 */
function openLink(href: string): void {
    const target = href.trim();
    if (target === "" || target.startsWith("#")) return;
    const classified = classifyTarget(target, bound?.address.value ?? null);
    if (classified.kind === "external") {
        const anchor = document.createElement("a");
        anchor.href = target;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.click();
        return;
    }
    if (isFileTarget(classified.kind) && classified.address !== null) menus?.execute("nbook.editor.open", {address: classified.address, mode: "permanent"});
}

/**
 * 单击正文里表情的图打开的大图（docs/specs/agent/stickers.md 输出 46）。对话框关上时保留 `stickerPreview`，关闭动画期间图不消失；
 * 焦点由 Dialog 还给打开前的正文。
 */
const stickerPreview = shallowRef<StickerPreview | null>(null);
const stickerPreviewOpen = ref(false);
function previewSticker(sticker: StickerPreview): void {
    stickerPreview.value = sticker;
    stickerPreviewOpen.value = true;
}

/**
 * 方言外观（引用小块、图片）要的宿主信息：地址按函数取，换文档不重建扩展；`context` 带着注入的翻译端口，节点视图挂的图片
 * 跟着端口换语言。引用小块的悬停提示是算装饰时取的字符串，不跟着端口，换语言时由下面的 `watch` 重算。
 */
const viewHost: MarkdownViewHost = {
    base: () => bound?.address.value ?? null,
    context: markdownViewContext(text),
    assets: inject(markdownAssetsKey, null),
    stickers: inject(markdownStickersKey, null) ?? undefined,
    previewSticker,
    report: (message, error) => report?.("markdown.view.failed", message, error),
    chips: nbookChips,
    imageMissing: NBOOK_IMAGE_MISSING,
    ...(menus === null ? {} : {openLink}),
    ...(media === null ? {} : {images: createViewImages(media, () => bound?.address.value ?? null, (key, params) => menus?.notify(key, params))}),
};

/**
 * 扩展里放的宿主：读“当前这次挂载”的 `viewHost`。编辑器实例存在标签的实例槽里，控件卸载（拆分、移动标签）后在新位置重挂
 * 时复用它，扩展不重建，所以扩展里不能直接放某一次挂载的 `viewHost`（它的 `base()` 读的 `bound` 在那次卸载后是 null）。
 * 事件发生时才读：粘贴、点链接与点表情的处理都在事件里取 `host.images`、`host.openLink`、`host.previewSticker`。
 */
interface HostTarget {
    current: MarkdownViewHost | null;
    placeholder: () => string;
}
const indirectHost = (target: HostTarget): MarkdownViewHost => ({
    base: () => target.current?.base() ?? null,
    get context(): MarkdownViewHost["context"] {
        return target.current?.context;
    },
    get assets(): MarkdownViewHost["assets"] {
        return target.current?.assets ?? null;
    },
    get chips(): MarkdownViewHost["chips"] {
        return target.current?.chips ?? nbookChips;
    },
    get imageMissing(): MarkdownViewHost["imageMissing"] {
        return target.current?.imageMissing;
    },
    get openLink(): MarkdownViewHost["openLink"] {
        return target.current?.openLink;
    },
    get images(): MarkdownViewHost["images"] {
        return target.current?.images;
    },
    get stickers(): MarkdownViewHost["stickers"] {
        return target.current?.stickers;
    },
    get previewSticker(): MarkdownViewHost["previewSticker"] {
        return target.current?.previewSticker;
    },
    get report(): MarkdownViewHost["report"] {
        return target.current?.report;
    },
});

/** 编辑器挂在这里：稿纸（`.markdown-control`）里排在属性面板之后。 */
const root = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
let editor: Editor | null = null;
/** 菜单层要的实例：响应式，随挂载与卸载变。这个文件里的逻辑直接用 `editor`。 */
const currentEditor = shallowRef<Editor | null>(null);
const menuLayer = useTemplateRef<InstanceType<typeof MarkdownMenus>>("menuLayer");
const findBar = useTemplateRef<InstanceType<typeof MarkdownFindBar>>("findBar");
/** 这个实例建好时取定的语言（docs/specs/workspace/markdown-syntaxes.md 输出 7）：与 `editor` 同时设上、同时清空。 */
let language: MarkdownLanguage | null = null;
let hostTarget: HostTarget | null = null;
let bound: TextEditorBinding | null = null;
let detach: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let cursorTimer: ReturnType<typeof setTimeout> | null = null;
/** 别处的修改压着没换进来，到点再看（`follow`）。 */
let followTimer: ReturnType<typeof setTimeout> | null = null;
/** 程序换内容时不当成用户输入。 */
let loading = false;
const paper = ref<HTMLElement | null>(null);
/**
 * 选区或文档变了几次。编辑动作（docs/specs/workbench/markdown-editing.md）的`active`、`enabled` 依赖它，换文档时也加一，放进
 * computed 里读会跟着变；没人读就不算（`enabled` 要在事务副本上试跑命令）。
 */
const editingVersion = ref(0);
const lampBox = ref<HTMLElement | null>(null);
const zenPage = useZenPage({zen, editor: () => editor, scroller, paper, visible: () => props.visible});

const stateOf = (binding: TextEditorBinding): MarkdownViewState | null => binding.slot.state as MarkdownViewState | null;

/**
 * 编解码器按编辑器自己的 schema 建（每个编辑器实例一份 schema），缓存在 `codecFor` 里。schema 从编辑状态的文档上取：标签关闭时
 * 编辑器区先释放实例，Tiptap 销毁后 `editor.schema` 不再可用，而卸载前的结算还要写出这个视图的输入。
 */
const codec = (current: Editor): MarkdownCodec => {
    if (language === null) throw new Error("MarkdownControl：编辑器实例没有记下语言");
    return codecFor(current.state.doc.type.schema, language);
};

/** 写不出的那一块给人看的样子：第几块（顶层块，从 1 起）与开头几个字（组顶部的提示用）。 */
const EXCERPT_LENGTH = 16;
const blockAt = (doc: EditorState["doc"], from: number, to: number): {index: number; excerpt: string} => {
    let index = 0;
    doc.forEach((_node, offset, at) => {
        if (offset <= from) index = at;
    });
    const text = doc.textBetween(from, Math.min(to, doc.content.size), " ", " ").replace(/\s+/gu, " ").trim();
    return {index: index + 1, excerpt: text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text};
};

/**
 * 程序做的、不算用户输入的改动（重载、写法回填）：不进撤销历史，不让自动链接插件给内容加链接。`undoable` 是替用户做的一步：单独进撤销
 * 历史，前后打的字都不并进来。
 */
const quietly = (current: Editor, change: (tr: Transaction) => void, undoable = false): void => {
    const tr = undoable ? closeHistory(current.state.tr) : current.state.tr;
    change(tr);
    if (!tr.docChanged) return;
    loading = true;
    try {
        current.view.dispatch((undoable ? tr : tr.setMeta("addToHistory", false)).setMeta("preventAutolink", true));
        if (undoable) current.view.dispatch(closeHistory(current.state.tr));
    } finally {
        loading = false;
    }
};

/** 标签的实例槽里存的编辑器实例。 */
interface KeptEditor {
    readonly editor: Editor;
    readonly language: MarkdownLanguage;
    /** 扩展里的宿主读它：每次挂载换成这次的 `viewHost`，卸载时清空。 */
    readonly target: HostTarget;
    /** 这个标签页的正文标记随手开关。 */
    marks: AnnotationTabState;
}

// `nb-markdown`：正文的样子与展示器共用（nb-markdown 的 `display/markdown.css`）。
const attributes = (): Record<string, string> => ({"aria-label": props.label, "class": "markdown-control__prose nb-markdown", "data-editor-prose": ""});

/**
 * 稿面里（正文与属性面板）输入法正在组字。组字结束的事件之后 ProseMirror 还要约 20 毫秒才把上屏的字读进文档，等它读完才变假：等着上屏的
 * 保存一见它变假就会结算。
 */
const composing = ref(false);
const COMPOSE_SETTLE_MS = 30;
let composeTimer: ReturnType<typeof setTimeout> | null = null;
const endComposing = (after: number | null): void => {
    if (composeTimer !== null) clearTimeout(composeTimer);
    composeTimer = null;
    if (after === null) composing.value = false;
    else if (composing.value) composeTimer = setTimeout(() => endComposing(null), after);
};
const startComposing = (): void => {
    if (composeTimer !== null) clearTimeout(composeTimer);
    composeTimer = null;
    composing.value = true;
};
const isComposing = (): boolean => composing.value || editor?.view.composing === true;

/**
 * 组字时按下别处（这份稿面、另一屏、别的面板），稿面不自己滚：焦点换走时浏览器先结束组字、把写字的那一行滚回视野，ProseMirror 读入上屏的字时
 * 也会滚，用户正看着的地方就跳走了，按下的那一点还可能换成别的内容。浏览器那次滚动在组字结束的事件之前，按下时的位置记着，事件里放回去；
 * ProseMirror 的由 `handleScrollToSelection` 拦下。只在组字还没收尾时拦：按下的如果是大纲、查找这类会跳到某处的按钮，它的跳转照常。
 * 抬起后多等一会儿：ProseMirror 读入上屏的字可能比抬起晚。
 */
const POINTER_SETTLE_MS = 60;
let pressedAt: number | null = null;
let pressTimer: ReturnType<typeof setTimeout> | null = null;
const onPress = (): void => {
    if (!isComposing()) return;
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = null;
    pressedAt = scroller.value?.scrollTop ?? null;
};
const onRelease = (): void => {
    if (pressedAt === null || pressTimer !== null) return;
    pressTimer = setTimeout(() => {
        pressTimer = null;
        pressedAt = null;
    }, POINTER_SETTLE_MS);
};
const onComposed = (): void => {
    if (pressedAt !== null && scroller.value !== null) scroller.value.scrollTop = pressedAt;
    else zenPage.composed();
    endComposing(COMPOSE_SETTLE_MS);
};
const editorProps = (): EditorProps => ({attributes: attributes(), handleScrollToSelection: () => pressedAt !== null && isComposing()});

/**
 * 编辑器里的正文交给文档（docs/specs/workspace/markdown-dialect.md 输出 1–3）：没编辑的块写原文，编辑过的块重新写出并读回校验。
 * 写不出时这次输入不交，文档记下这个视图写不出（editor 输出 61）；被接受时把写出的写法回填进编辑器。
 */
const commitNow = (): void => {
    // 结算（保存、换文档、失焦之前）：属性面板里还没写回的输入也是这个视图的输入（输出 49），先写回成一次编辑，再按正文的规则交出。
    properties.value?.flush();
    commitBody();
};

/** 试写一遍 Markdown：供行内 AI 收下前校验，写不出来就不落盘，免得整章进入 unrepresentable 无法保存。 */
const canWriteMarkdown = (doc: PMNode): boolean => {
    const binding = bound;
    const current = editor;
    if (binding === null || current === null || language === null) return true;
    const view = stateOf(binding);
    if (view === null) return true;
    return codec(current).write(doc, view.map).ok;
};

/**
 * 只交出编辑器里已有的编辑，不碰属性面板手里的输入。停手的计时到点走这里：面板自己的写回也会起这个计时，到点时用户可能已经在面板的
 * 另一个输入里打字，那一半的字不能当成写回（面板按回车、失焦写回，输出 42）。
 */
const commitBody = (): void => {
    const buffered = timer !== null;
    if (timer !== null) {
        clearTimeout(timer);
        timer = null;
    }
    const binding = bound;
    // 只读时编辑区本来就不接受输入；只读之前敲下的输入仍要交出（例如订阅刚结束、要抢救）。
    const current = editor;
    if (binding === null || current === null) return;
    const view = stateOf(binding);
    if (view === null) return;
    // 没有待交的输入、又还没跟上别处的修订：重载要到下一轮才跑，这时编辑器与文档不同不是输入，交出去就是假冲突（同一文档的几个控件在
    // 同一次结算里先后被调，隐藏的控件也在其中）。
    if (!buffered && !view.held && view.confirmed !== binding.revision.value) return;
    const written = codec(current).write(current.state.doc, view.map);
    if (!written.ok) {
        view.held = true;
        binding.block({reason: written.reason, from: written.from, to: written.to, ...blockAt(current.state.doc, written.from, written.to), fallback: written.fallback()});
        return;
    }
    if (written.text === binding.text.value && !view.held) return;
    const result = binding.commit(view.confirmed, written.text, view.source);
    if (result.status === "accepted" || result.status === "merged") {
        if (result.status === "accepted") view.confirmed = result.revision;
        view.source = written.text;
        view.held = false;
        // 组字途中被要求交出（例如标签要关）：回填与重载都会重画这一块、打断组字，留到上屏之后的下一次交出再做。
        if (isComposing()) {
            timer = setTimeout(commitWhenSettled, COMMIT_DELAY_MS);
            return;
        }
        // 回填改了文档，ProseMirror 会随之清掉接着打字要用的格式（stored marks）；停手的交出常落在用户刚按下快捷键切换格式、
        // 还没打下一个字的时候，不带过去就丢了这次切换。回填只改属性、不动选区，原样带过去仍对得上光标。带过去的是回填前的
        // mark（还没记下写法），接着打的字是新内容，按缺省写法写出，下一次交出时再回填。
        const stored = current.state.storedMarks;
        quietly(current, (tr) => {
            written.accept(tr);
            if (stored !== null) tr.setStoredMarks(stored);
        });
        view.state = current.state;
        // 并进来的别处的修改换到编辑器里。先回填再换：编辑过的块与正文一致了，换的时候就不会动到光标所在的块。
        if (result.status === "merged") reload(binding, view);
    } else if (result.status === "conflict") {
        view.held = true;
    }
};

/** 菜单层要在正文里认出一段字时，按这个编辑器的写法读它。 */
const readMarkdown = (current: Editor, markdown: string): PMNode => codec(current).read(markdown).doc;

/** 按文档的正文新建编辑状态：新的撤销历史，原文对照取这次读入的。 */
const load = (binding: TextEditorBinding): MarkdownViewState | null => {
    if (editor === null) return null;
    const read = codec(editor).read(binding.text.value);
    editor.view.updateState(EditorState.create({doc: read.doc, plugins: editor.state.plugins}));
    setFrontmatterEol(editor, read.map.eol);
    setFrontmatterHidden(editor, !showProperties.value);
    // 标签记着上次的光标：放回去，正文变短时夹到末尾（输出 30）。
    const cursor = binding.cursor;
    if (cursor !== null && "offset" in cursor) {
        const doc = editor.state.doc;
        loading = true;
        try {
            editor.view.dispatch(editor.state.tr.setSelection(Selection.near(doc.resolve(Math.min(cursor.offset, doc.content.size)))));
        } finally {
            loading = false;
        }
    }
    const view: MarkdownViewState = {state: editor.state, map: read.map, confirmed: binding.revision.value, source: binding.text.value, held: false, scroll: 0, written: null};
    binding.slot.state = view;
    return view;
};

/**
 * 正文被别处改了（另一组的输入、磁盘的新内容、裁决）：只把不同的那一段换掉，这次替换不进撤销历史（输出 12），本组已有
 * 的撤销步骤映射过这次替换后仍可用。原文对照换成按新正文读入的（`codec.reload`）。
 */
const reload = (binding: TextEditorBinding, view: MarkdownViewState): void => {
    const current = editor;
    if (current === null) return;
    let map = view.map;
    // 换别的段不该丢掉用户刚切换、还没打字的格式（理由同 `commitBody` 的回填）。
    const stored = current.state.storedMarks;
    // 作者收下了画在纸上的整章新稿：写文件的是服务端，对作者来说却是他自己的一步，要能一次撤回。
    const landing = menuLayer.value?.draftLanding(current.state, binding.text.value) ?? null;
    quietly(current, (tr) => {
        map = codec(current).reload(tr, binding.text.value);
        if (landing !== null) landChapterDraft(tr);
        // 接在后面的，光标到文末接着写；点了以后又打了字的、换掉中间一段的，光标留在原处。
        if (landing === "end") tr.setSelection(Selection.atEnd(tr.doc));
        else if (stored !== null) tr.setStoredMarks(stored);
    }, landing !== null);
    if (landing !== null) menuLayer.value?.draftLanded();
    view.map = map;
    setFrontmatterEol(current, map.eol);
    setFrontmatterHidden(current, !showProperties.value);
    view.state = current.state;
    view.confirmed = binding.revision.value;
    view.source = binding.text.value;
    view.held = false;
};

/**
 * 按文档的正文更新这个视图。手里还有没交出的输入、或正在组字时先压着：现在换会盖掉这些字；它们交出时会与别处的修改合并。未裁决、写不出
 * 期间不更新（输出 61）。
 */
const follow = (): void => {
    if (followTimer !== null) clearTimeout(followTimer);
    followTimer = null;
    const binding = bound;
    const view = binding === null ? null : stateOf(binding);
    if (binding === null || view === null) return;
    if (view.held && (binding.unresolved() || binding.blocked())) return;
    if (!view.held && view.confirmed === binding.revision.value) return;
    if (!view.held && (timer !== null || isComposing() || properties.value?.pending === true)) {
        followTimer = setTimeout(follow, COMMIT_DELAY_MS);
        return;
    }
    reload(binding, view);
};

/**
 * 视野顶端是第几个顶层块（docs/specs/workbench/editor.md 输出 74），从 1 起；第一块的顶边还在视野里（顶端露着属性面板或
 * 留白）时为 0。各块自上而下排列，按它们的位置二分找，长章节滚动时不逐块量。
 */
const topBlock = (current: Editor, box: HTMLElement): number => {
    if (box.scrollTop <= 0) return 0;
    const offsets: number[] = [];
    current.state.doc.forEach((_node, offset) => offsets.push(offset));
    const rectOf = (index: number): DOMRect | null => {
        const dom = current.view.nodeDOM(offsets[index] ?? 0);
        return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
    };
    const edge = box.getBoundingClientRect().top;
    let low = 0;
    let high = offsets.length - 1;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const rect = rectOf(middle);
        if (rect !== null && rect.bottom > edge + 1) high = middle;
        else low = middle + 1;
    }
    return low === 0 && (rectOf(0)?.top ?? 0) >= edge ? 0 : low + 1;
};

/** 把第 `top` 个顶层块滚到视野顶端（`topBlock` 的反向）；正文变短、没有那么多块时取最后一块。 */
const revealBlock = (current: Editor, box: HTMLElement, top: number): void => {
    if (top === 0) {
        box.scrollTop = 0;
        return;
    }
    const index = Math.min(top, current.state.doc.childCount) - 1;
    let offset = 0;
    for (let before = 0; before < index; before += 1) offset += current.state.doc.child(before).nodeSize;
    const dom = current.view.nodeDOM(offset);
    if (dom instanceof HTMLElement) box.scrollTop += dom.getBoundingClientRect().top - box.getBoundingClientRect().top;
};

/**
 * 把光标滚到视野中间（已经看得见就不动）。不用编辑器的 `scrollIntoView`：ProseMirror 只在页面选区落在编辑器里时才滚，刚建好、
 * 还没聚焦的视图上它什么也不做。
 */
const revealCursor = (current: Editor, box: HTMLElement): void => {
    const caret = current.view.coordsAtPos(current.state.selection.head);
    const area = box.getBoundingClientRect();
    if (caret.top < area.top || caret.bottom > area.bottom) box.scrollTop += caret.top - area.top - box.clientHeight / 2;
};

const onScroll = (): void => {
    const box = scroller.value;
    // 隐藏着（没有高度）时量不出位置。
    if (bound !== null && editor !== null && box !== null && box.clientHeight > 0) bound.rememberTop(topBlock(editor, box));
    zenPage.scrolled();
};

/** 正文标记（docs/specs/workbench/prose-marks.md）：随手开关的状态随标签的实例槽保留，挂上时取回。 */
const marksState = shallowRef<AnnotationTabState>(freshTabState());
const cardLayer = ref<InstanceType<typeof AnnotationCardLayer> | null>(null);
const noteLayer = ref<InstanceType<typeof AnnotationNoteLayer> | null>(null);
const commentCount = computed(() => {
    void editingVersion.value;
    return editor === null ? 0 : listComments(editor.state.doc).length;
});
const annotations = useAnnotations({measure: {chars: () => settingChars.value, fits: () => measureUnit.value.fits, set: (chars) => void writeChars(chars)}, notes: () => noteLayer.value, state: marksState, readonly: () => props.readonly, visible: () => props.visible, suspended: () => zen.value?.marksHidden === true, comments: () => commentCount.value, viewport: () => {
    const box = scroller.value;
    if (editor === null || box === null || box.clientHeight === 0) return null;
    const top = topBlock(editor, box);
    let offset = 0;
    for (let index = 0; index < top - 1; index += 1) offset += editor.state.doc.child(index).nodeSize;
    return offset;
}, onTheWay: (point) => cardLayer.value?.onTheWay(point) ?? false});
/** 批注画不画：设置里关着、禅模式里收起全部标记时都不画。 */
const commentsShown = computed(() => (annotations?.commentsShown.value ?? true) && zen.value?.marksHidden !== true);
/** 小卡片开着时 Escape 只收它。 */
const onCardEscape = (event: KeyboardEvent): void => {
    if (annotations === null || annotations.hover.shown.value === null || event.isComposing) return;
    annotations.hover.close();
    event.preventDefault();
    event.stopPropagation();
};

const enter = (binding: TextEditorBinding): void => {
    if (editor === null) return;
    bound = binding;
    let view = stateOf(binding);
    // 同一个编辑器实例（存在标签的实例槽里）的编辑状态才能直接换回；其余情况按正文新建。
    const fresh = view === null || view.state.schema !== editor.schema;
    if (fresh) {
        view = load(binding);
    } else if (view !== null) {
        editor.view.updateState(view.state);
        setFrontmatterEol(editor, view.map.eol);
        setFrontmatterHidden(editor, !showProperties.value);
        if (!view.held && !binding.blocked() && view.confirmed !== binding.revision.value) reload(binding, view);
        // 留着的编辑状态里，引用小块是按当时的地址算的：文件可能改过名。
        editor.view.dispatch(editor.state.tr.setMeta(REFRESH_REFERENCE_LINKS, true).setMeta("addToHistory", false));
    }
    zenPage.written.value = view?.written ?? null;
    editor.setEditable(!props.readonly);
    if (scroller.value !== null) scroller.value.scrollTop = view?.scroll ?? 0;
    // 按记下的位置新建的视图：有视野顶端就回到那一块（输出 74），否则滚到记下的光标（输出 30）。绑定可能在外层还没显示出来
    // 时就到了（`v-show` 与这次换绑定在同一轮更新里），量位置要等这一轮 DOM 更新完。
    if (fresh && (binding.top !== null || binding.cursor !== null)) {
        void nextTick(() => {
            if (bound !== binding || editor === null || scroller.value === null) return;
            if (binding.top !== null) revealBlock(editor, scroller.value, binding.top);
            else revealCursor(editor, scroller.value);
        });
    }
    // 第二个参数：停手的计时还没到，或输入法在组字，或属性面板里有还没写回的输入，手里就有没交出的输入（自动保存的“停手后”据此顺延）。
    detach = binding.attach(commitNow, () => timer !== null || isComposing() || properties.value?.pending === true, composing);
    refreshOutline(true);
    annotations?.attach(editor, binding.token, binding.address.value);
    // 换编辑状态走 `updateState`，不产生事务。
    editingVersion.value += 1;
};

/** 把光标记到当前绑定的标签上。 */
const rememberCursor = (): void => {
    if (cursorTimer !== null) {
        clearTimeout(cursorTimer);
        cursorTimer = null;
    }
    if (bound !== null && editor !== null) bound.remember({offset: editor.state.selection.head});
};

const leave = (binding: TextEditorBinding): void => {
    if (bound === binding) {
        commitNow();
        rememberCursor();
    }
    const view = stateOf(binding);
    if (view !== null && editor !== null && bound === binding) {
        // 注音卡片开着时画的选区高亮、批注卡片开着时标出的那条批注不随状态存下：卡片随换文档关上（`MarkdownMenus`），换回来时不该还亮着。
        // 控件卸载（拆分、移动标签）时批注层来不及清：编辑器卸载后它已经读不了 `editor.view`，所以在这里一并清。
        releaseSelection(editor);
        markShownComment(editor, null);
        // 没定的 AI 改稿只是画在正文上的，不随编辑状态存：菜单层另存一份，换回来按原文找到那里再接上。
        menuLayer.value?.parkDraft();
        closeInlineDraft(editor, inlineDrafts(editor.state).map((draft) => draft.id));
        paintChapterDraft(editor, null);
        findBar.value?.hide(false);
        clearFind(editor);
        glow.value = null;
        annotations?.detach();
        view.state = editor.state;
        view.scroll = scroller.value?.scrollTop ?? 0;
        view.written = zenPage.written.value;
    }
    detach?.();
    detach = null;
    if (bound === binding) {
        bound = null;
        // 组字途中的交出会再起停手计时，它是给这份文档的，不能留给下一份。
        if (timer !== null) clearTimeout(timer);
        if (followTimer !== null) clearTimeout(followTimer);
        timer = null;
        followTimer = null;
        endComposing(null);
    }
    refreshOutline(true);
};

watch(() => props.binding, (next, previous) => {
    if (previous !== undefined && previous !== null) leave(previous);
    if (next !== null) enter(next);
}, {flush: "sync"});

// 正文被别处改了，或自己的未裁决输入被裁决了、写不出被“采用当前正文”解除了：按文档的正文更新。
watch(() => [props.binding?.revision.value, props.binding?.unresolved(), props.binding?.blocked()] as const, () => {
    if (props.binding === bound) follow();
});

// 变成只读（例如文件被外部删除）之前敲下、还在延迟里的输入照常由计时器交出：文档在已删除时仍接受输入回执。
watch(() => props.readonly, (readonly) => editor?.setEditable(!readonly));

/** 选区跨了几段：正在挑一大段字，不压暗、不照灯、不画视平线。 */
const severalParagraphs = computed(() => {
    void editingVersion.value;
    if (editor === null) return false;
    const {$from, $to} = editor.state.selection;
    return $from.index(0) !== $to.index(0);
});
const paragraphFocus = computed(() => (zen.value?.focusParagraph !== true ? undefined : severalParagraphs.value ? "several" : zenPage.browsing.value ? "browsing" : "on"));
const {lamp, lit} = useParagraphLamp({on: () => paragraphFocus.value === "on", version: editingVersion, box: lampBox, paper, prose: () => editor?.view.dom ?? null});

// “只亮当前段”的标记记在编辑器实例上，换文档不丢；实例换了（重挂）时补一次。
watch([currentEditor, () => zen.value?.focusParagraph === true] as const, ([current, focus]) => {
    if (current !== null) setParagraphFocus(current, focus);
});

// 换语言：引用小块的悬停提示重算一次。留在槽里的别的文档的编辑状态不用管，换回来时 `enter` 会重算。
watch(() => text.locale.value, () => {
    editor?.view.dispatch(editor.state.tr.setMeta(REFRESH_REFERENCE_LINKS, true).setMeta("addToHistory", false));
});

/**
 * 大纲（面包屑用，docs/specs/workbench/editor.md 输出 60）：跟着当前绑定。正文变了重算、`version` 加一；光标动了只换
 * `current`。标题的位置只在这里记，面包屑拿到的是 id，跳转时按 `binding` 与 `version` 核对，对不上不跳。
 */
const outline = shallowRef<EditorOutline | null>(null);
let outlineVersion = 0;
let headingPositions: ReadonlyMap<string, number> = new Map();
const currentHeading = (): string | null => {
    if (editor === null) return null;
    const at = editor.state.selection.from;
    let current: string | null = null;
    for (const [id, position] of headingPositions) if (position <= at) current = id;
    return current;
};
const refreshOutline = (contentChanged: boolean): void => {
    const binding = bound;
    if (binding === null || editor === null) {
        outline.value = null;
        headingPositions = new Map();
        return;
    }
    const previous = outline.value;
    if (!contentChanged && previous !== null && previous.binding === binding.token) {
        const current = currentHeading();
        if (current !== previous.current) outline.value = {...previous, current};
        return;
    }
    outlineVersion += 1;
    const items: Array<{id: string; level: number; text: string}> = [];
    const positions = new Map<string, number>();
    editor.state.doc.descendants((node, position) => {
        if (node.type.name !== "heading") return true;
        const id = `h${String(items.length)}`;
        items.push({id, level: Number(node.attrs.level), text: node.textContent});
        positions.set(id, position);
        return false;
    });
    headingPositions = positions;
    outline.value = {binding: binding.token, version: outlineVersion, items, current: currentHeading()};
};
const revealHeading = (binding: string, version: number, id: string): "ok" | "stale" => {
    const position = headingPositions.get(id);
    if (editor === null || outline.value?.binding !== binding || outline.value.version !== version || position === undefined) return "stale";
    editor.chain().focus().setTextSelection(position + 1).scrollIntoView().run();
    return "ok";
};

const effectivePlaceholder = useMarkdownPlaceholder({override: () => props.placeholder, address: () => props.binding?.address.value ?? null, visible: () => props.visible, editor: currentEditor, version: editingVersion});
/** 按下就收小卡片；直接按在滚动容器上（不在稿纸里）是在拖滚动条或点空桌面。 */
const onScrollerPointerDown = (event: PointerEvent): void => {
    annotations?.hover.mute();
    if (event.target === scroller.value) zenPage.browse();
};
const onScrollerMouseDown = (event: MouseEvent): void => focusEditorFromBlankArea(event, {editor, readonly: props.readonly, scroller: scroller.value, paper: paper.value, proseHost: root.value});
const editing: EditorEditing = {
    run: (action, args = {}) => {
        const implementation = markdownEditingActions[action];
        return editor !== null && !props.readonly && implementation !== undefined && implementation.enabled(editor, args) && implementation.run(editor, args);
    },
    active: (action) => {
        void editingVersion.value;
        return editor !== null && markdownEditingActions[action]?.active?.(editor) === true;
    },
    enabled: (action, args = {}) => {
        void editingVersion.value;
        return editor !== null && !props.readonly && markdownEditingActions[action]?.enabled(editor, args) === true;
    },
    hasSelection: computed(() => {
        void editingVersion.value;
        return editor !== null && !editor.state.selection.empty;
    }),
};

/**
 * 文档的 frontmatter 原文（在文档的属性上，随编辑、撤销与重载变）：有就在正文上方画属性面板。属性里不是完整的一段时（不该发生：
 * 面板与新建都只放完整的）不画面板，写回按编解码器的关卡写不出（editor 输出 61）。
 */
const frontmatter = computed(() => {
    void editingVersion.value;
    return editor === null ? null : frontmatterOf(editor.state.doc);
});

/**
 * 属性面板（docs/specs/workbench/markdown-editing.md 输出 39–51）：面板只认 frontmatter 的原文，交回的新原文在这里作为一次编辑提交
 * （进撤销历史，之后照正文的输入交出）。展开状态按文件地址记（`markdown.properties-open`）；面板按绑定换实例，空值选过的类型这类
 * 面板自己记的不串到别的文档。
 */
const properties = useTemplateRef<InstanceType<typeof MarkdownProperties>>("properties");
const propertiesOpen = usePropertiesOpen();
const propertiesShown = computed(() => {
    const address = props.binding?.address.value;
    return address !== undefined && propertiesOpen.isOpen(address);
});
const setPropertiesOpen = (open: boolean): void => {
    const address = props.binding?.address.value;
    if (address !== undefined) propertiesOpen.set(address, open);
};
// 面板收掉之前先交出正填着的那一格（`pre`：此时面板还在）。
watch(showProperties, (show) => {
    if (!show) properties.value?.flush();
    if (editor !== null) {
        setFrontmatterHidden(editor, !show);
        editingVersion.value += 1;
    }
}, {flush: "pre"});
const commitFrontmatter = (raw: string): void => {
    if (editor === null) return;
    editor.view.dispatch(editor.state.tr.setDocAttribute("frontmatter", raw));
};
/**
 * 面板交回焦点：回到正文刚才的选区（Tiptap 的 `focus()` 不带位置时不动选区）。刚打 `---` 新建、还没有属性就在新属性名上
 * 退格：撤回那次输入规则，正文里还原成 `---`（输出 48）；不是刚由输入规则新建的（例如用命令建的），`undoInputRule` 什么也不做。
 */
const leaveProperties = (reason?: "backspace"): void => {
    if (editor === null) return;
    if (reason === "backspace") editor.commands.undoInputRule();
    editor.commands.focus();
};
/** 新建了 frontmatter，或“添加属性”：展开并记下，面板挂上（或已在）之后把焦点放到新属性的名字上。 */
const requestNewProperty = (): void => {
    setPropertiesOpen(true);
    void nextTick(() => properties.value?.focusNewName());
};
/** 正文第一块的开头按上方向键：进面板的最后一个输入（输出 50）。在 ProseMirror 之后收到（冒泡）：它自己处理了的不管。 */
const onBodyKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "ArrowUp" || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const current = editor;
    if (current === null || properties.value === null || !current.state.selection.empty) return;
    if (current.state.selection.from !== Selection.atStart(current.state.doc).from) return;
    event.preventDefault();
    properties.value.focusLast();
};

/**
 * 批注页边（docs/specs/workbench/markdown-editing.md 输出 33）：开关开着、控件够宽才画。宽度量 `.markdown-control-root`（已是
 * `container-type: inline-size`，不含滚动条：页边的卡片把短文档撑出滚动条时宽度不会因此少一截而来回闪）；出现与消失用两个阈值
 * （迟滞），临界宽度附近不闪。阈值是稿纸的版心加页边加两侧最小留白：版心取 `--markdown-measure`，页边宽与空见 `MarkdownCommentMargin`。
 */
const MARGIN_SPACE = MARGIN_WIDTH + MARGIN_GAP;
const MARGIN_SIDE_MIN = 32;
/** 写作景右下角有收着的搭子（约 50px，离边 14px）：页边右边至少留出它的地方，卡片滚到底也不和它叠着。 */
const MARGIN_SIDE_IMMERSIVE = 144;
const MARGIN_HIDE_SLACK = 32;
/** 铺满档的版心没有像素上限：正文至少还有这么宽，页边才画出来。 */
const FULL_MEASURE_MIN = 560;
const shell = ref<HTMLElement | null>(null);

/**
 * 排版变了（桌面里 Ctrl+滚轮连改字号）正文高度跟着变，滚动位置是像素，不处理视野会漂到别处：改之前记下视野顶端那一块与它
 * 离滚动容器顶边的距离，样式生效后把滚动位置补回去。`pre` 的监听先于组件重画，此时 DOM 还是旧样式；没滚动过（在顶端）不处理。
 */
watch(() => paperOptions?.value, async () => {
    const box = scroller.value;
    const body = root.value?.querySelector(".markdown-control__prose");
    if (box === null || body === null || body === undefined || box.scrollTop === 0) return;
    const top = box.getBoundingClientRect().top;
    const anchor = [...body.children].find((block) => block.getBoundingClientRect().bottom > top + 1);
    if (anchor === undefined) return;
    const offset = anchor.getBoundingClientRect().top - top;
    await nextTick();
    if (!anchor.isConnected) return;
    box.scrollTop += anchor.getBoundingClientRect().top - box.getBoundingClientRect().top - offset;
}, {flush: "pre"});
/** 正文之后、与文字同宽、不占高度：文末的续写入口与拍标画进这里（`menus/MarkdownMenus.md`）。 */
const foot = ref<HTMLElement | null>(null);
/** 属性面板与正文之前、不占高度：撤回标记画在它上面的留白里。 */
const head = ref<HTMLElement | null>(null);
const wide = ref(false);
let measure = 720;
let shellObserver: ResizeObserver | null = null;
function updateWide(width: number): void {
    // 版心正跟着指针或过渡走：走完了再决定页边。
    if (draggingMeasure.value || gliding !== 0) return;
    // 版心在写作景里跟着字号算（`calc()`），变量本身读不出数，量排好的稿纸。
    const limit = paper.value === null ? Number.NaN : measureChars.value === "full" ? FULL_MEASURE_MIN : Number.parseFloat(getComputedStyle(paper.value).maxWidth);
    const appear = (Number.isFinite(limit) ? limit : measure) + MARGIN_SPACE + (immersive.value ? MARGIN_SIDE_IMMERSIVE : MARGIN_SIDE_MIN);
    wide.value = wide.value ? width >= appear - MARGIN_HIDE_SLACK : width >= appear;
}
/** 工具条只在控件一直显示着时展开、收起；换标签时它跟着正文直接到位（同编辑组的面包屑，`EditorGroup` 的 `chromeMotion`）。 */
const toolbarSettled = ref(false);
watch(() => props.visible, (visible) => {
    if (!visible) {
        toolbarSettled.value = false;
        return;
    }
    void nextTick(() => {
        toolbarSettled.value = props.visible;
    });
}, {immediate: true});
const toolbarMotion = computed(() => props.visible && toolbarSettled.value);
/** 右岛或展开的搭子占着右缘时批注退回浮层，收起以后页边照原来的开关回来。 */
const marginDrawn = computed(() => menus !== null && commentsShown.value && props.visible && menus.commentMargin.value && wide.value && edgeTaken?.value !== true);
// 换行宽不改控件宽度，观察器不会响，自己重算一次。进出禅模式时各处的 DOM 正在一起变，当场去量会让浏览器多排一遍版，等到下一帧。
let widthFrame = 0;
watch([measureChars, () => zen.value?.paper], () => {
    cancelAnimationFrame(widthFrame);
    widthFrame = requestAnimationFrame(() => {
        if (shell.value !== null) updateWide(shell.value.clientWidth);
    });
}, {flush: "post"});
onBeforeUnmount(() => cancelAnimationFrame(widthFrame));
watch(shell, (element) => {
    shellObserver?.disconnect();
    shellObserver = null;
    if (element === null || typeof ResizeObserver !== "function") return;
    const parsed = Number.parseFloat(getComputedStyle(element).getPropertyValue("--markdown-measure"));
    if (Number.isFinite(parsed)) measure = parsed;
    shellObserver = new ResizeObserver((entries) => updateWide(entries[0]?.contentRect.width ?? element.clientWidth));
    shellObserver.observe(element);
    updateWide(element.clientWidth);
}, {flush: "post"});
onBeforeUnmount(() => shellObserver?.disconnect());

/*
 * 拖版心的把手（`MeasureHandles.md`）：拖着时只改稿纸，松手才写设置；正在看的那一行钉在原来高度。批注页边的有无在拖动中不变，
 * 否则版心越宽页边越快收起，中线跟着跳。
 */
function refreshMeasureUnit(): void {
    const box = scroller.value;
    const sheetBox = paper.value;
    const body = root.value?.querySelector<HTMLElement>(".markdown-control__prose");
    if (box === null || sheetBox === null || body === null || body === undefined) return;
    const text = getComputedStyle(body);
    const sheetStyle = getComputedStyle(sheetBox);
    const boxStyle = getComputedStyle(box);
    const char = Number.parseFloat(text.fontSize) + (Number.parseFloat(text.letterSpacing) || 0);
    const padding = (Number.parseFloat(sheetStyle.paddingInlineStart) || 0) + (Number.parseFloat(sheetStyle.paddingInlineEnd) || 0);
    const room = box.clientWidth - (Number.parseFloat(boxStyle.paddingInlineStart) || 0) - (Number.parseFloat(boxStyle.paddingInlineEnd) || 0) - padding;
    const fits = box.clientWidth > 0 && char > 0 ? Math.floor(room / char) : null;
    const last = measureUnit.value;
    if (last.char !== char || last.padding !== padding || last.fits !== fits) measureUnit.value = {char, padding, fits};
}
// 编辑区的内容宽一变（窗口、侧栏、页边与薄纸让位）观察器就响；字体、版心与场合换了而宽度不变时另行重量。
let scrollerObserver: ResizeObserver | null = null;
watch(scroller, (box) => {
    scrollerObserver?.disconnect();
    scrollerObserver = null;
    if (box === null || typeof ResizeObserver !== "function") return;
    scrollerObserver = new ResizeObserver(refreshMeasureUnit);
    scrollerObserver.observe(box);
}, {flush: "post"});
onBeforeUnmount(() => scrollerObserver?.disconnect());
watch([paperStyle, immersive, measureChars, () => zen.value?.paper, () => props.visible], refreshMeasureUnit, {flush: "post"});

/*
 * 版心宽的过渡：改宽度的几条路（松手收到整字、Esc、双击回缺省、弹层与设置页、禅模式换档）都走这一条。补间直接写稿纸的
 * `max-width`，每帧把正在看的那一行放回原处；行下小字与块按钮由各自的尺寸观察器在同一帧里跟上。
 */
let glidePending = false;
function stopGlide(): void {
    cancelAnimationFrame(gliding);
    gliding = 0;
}
function landWidth(): void {
    gliding = 0;
    paper.value?.style.removeProperty("max-width");
    zenPage.repin();
    zenPage.unpin();
    if (shell.value !== null) updateWide(shell.value.clientWidth);
}
/** 在改版心之前叫：记下现在的宽与正在看的那一行，DOM 更新以后从这里滑过去。 */
function scheduleGlide(): void {
    if (glidePending || paper.value === null) return;
    const from = paper.value.getBoundingClientRect().width;
    stopGlide();
    zenPage.pin();
    glidePending = true;
    void nextTick(() => {
        glidePending = false;
        const sheetBox = paper.value;
        if (sheetBox === null || draggingMeasure.value) return;
        sheetBox.style.removeProperty("max-width");
        const to = sheetBox.getBoundingClientRect().width;
        const duration = props.visible ? motionMs(sheetBox, "--motion-move") : 0;
        if (duration <= 0 || Math.abs(to - from) < 0.5) return landWidth();
        // 时间按帧累计、每帧最多算 32 毫秒：改值后的头几帧常很慢（设置页开着时尤其），按时钟算会一两帧就走完，看着还是跳。
        let elapsed = 0;
        let previous: number | null = null;
        const step = (now: number): void => {
            elapsed += previous === null ? 16 : Math.min(now - previous, 32);
            previous = now;
            const progress = Math.min(1, elapsed / duration);
            sheetBox.style.maxWidth = `${String(from + (to - from) * (1 - (1 - progress) ** 3))}px`;
            zenPage.repin();
            if (progress < 1) gliding = requestAnimationFrame(step);
            else landWidth();
        };
        sheetBox.style.maxWidth = `${String(from)}px`;
        zenPage.repin();
        gliding = requestAnimationFrame(step);
    });
}
onBeforeUnmount(stopGlide);
// 进出禅模式、换场合（写作景与 IDE）时整个版面一起换，不在这里过渡。
watch(() => [zen.value !== null, immersive.value, zen.value?.paper, measureChars.value] as const, ([inZen, immersed], [wasZen, wasImmersed]) => {
    if (inZen === wasZen && immersed === wasImmersed && !draggingMeasure.value && props.visible) scheduleGlide();
});
function onMeasureStart(): void {
    stopGlide();
    refreshMeasureUnit();
    draggingMeasure.value = true;
    zenPage.pin();
}
/*
 * 版心直接写在稿纸的 `max-width` 上，不改根上的 CSS 变量：根上的自定义属性一变，整篇正文都要重算样式，三万字的一章一次 70 到
 * 100 毫秒，直接改稿纸约 12 毫秒。松手时再换回变量。
 */
function onMeasurePreview(width: number, done: (cost: number) => void): void {
    const started = performance.now();
    if (paper.value !== null) paper.value.style.maxWidth = `${String(width + measureUnit.value.padding + 0.5)}px`;
    zenPage.repin();
    done(performance.now() - started);
}
async function writeChars(chars: LineChars | "default"): Promise<void> {
    const shown = chars === "default" ? null : chars;
    if (zen.value !== null) {
        zen.value.setWidth({chars: shown});
        return;
    }
    if (writeLineChars === null) {
        ownChars.value = shown;
        draggedChars.value = null;
        return;
    }
    draggedChars.value = shown;
    writing += 1;
    await writeLineChars(chars);
    writing -= 1;
    if (writing === 0 && !draggingMeasure.value) draggedChars.value = null;
}
function onMeasureEnd(chars: number | null): void {
    draggingMeasure.value = false;
    // 稿纸上还留着拖到的宽：从这里滑到整字上（或取消时滑回原来的宽）。
    // 先改值再叫过渡：`nextTick` 只等已经排上的那次 DOM 更新。
    if (chars === null) {
        if (writing === 0) draggedChars.value = null;
    } else void writeChars(chars);
    scheduleGlide();
}
function onMeasureReset(): void {
    if (zen.value !== null) {
        zen.value.setWidth({paper: "standard", chars: null});
        return;
    }
    void writeChars("default");
}
/** 在把手上单击（没拖）：和点在页边一样。 */
function onMeasureTap(side: "left" | "right", y: number, extend: boolean): void {
    const host = root.value;
    if (editor === null || host === null) return;
    const column = host.getBoundingClientRect();
    selectBeside(editor, host, side === "left" ? column.left : column.right, y, extend);
}

const HIT_REVEAL_AT = 0.35;
const HIT_REVEAL_EDGE = 24;
const FIND_FILLER = "\u{FFFC}";

function textblockStringOf(block: EditorState["doc"]): string {
    let out = "";
    block.forEach((child) => {
        if (child.isText) out += child.text ?? "";
        else if (child.isLeaf) out += FIND_FILLER.repeat(child.nodeSize);
        else out += FIND_FILLER + textblockStringOf(child) + FIND_FILLER;
    });
    return out;
}

function scrollPosToComfort(current: Editor, box: HTMLElement | null, pos: number): void {
    if (box === null || box.clientHeight <= 0) return;
    const area = box.getBoundingClientRect();
    const caret = current.view.coordsAtPos(Math.max(0, Math.min(pos, current.state.doc.content.size)));
    if (caret.top >= area.top + HIT_REVEAL_EDGE && caret.bottom <= area.bottom - HIT_REVEAL_EDGE) return;
    box.scrollTop += caret.top - area.top - area.height * HIT_REVEAL_AT;
}

/** 跳到原文时的柔光（`parts/reveal-glow.ts`）；`id` 让同一处再跳一次时重新亮。换文档、改了正文就撤，位置不再作数。 */
const glow = shallowRef<{readonly id: number; readonly boxes: readonly GlowBox[]} | null>(null);
let glowed = 0;

const handle: EditorControlHandle = {
    editing,
    // 没有菜单层（Lab、组件测试不经插件挂控件）就没有页边，也不交出批注条数（编辑区标题的“批注 N”据此出现）。
    ...(menus === null ? {} : {comments: {count: commentCount}}),
    outline,
    revealHeading,
    ...(annotations === null ? {} : {titleTool: annotations.titleTool}),
    // 不滚动：Tiptap 缺省聚焦后滚到光标，会把切回、重新打开时恢复好的视野拉走（输出 10、74）。
    // Tiptap 的 `focus` 下一帧才真的聚焦，这中间敲的字会丢，所以先直接聚焦视图。
    focus: () => {
        editor?.view.focus();
        editor?.commands.focus(null, {scrollIntoView: false});
    },
    insertText: (text) => {
        if (editor === null || bound === null || props.readonly) return;
        const chain = editor.chain();
        text.split("\n").forEach((line, index) => {
            if (index > 0) chain.splitBlock();
            if (line !== "") chain.command(({tr}) => {
                tr.insertText(line);
                return true;
            });
        });
        chain.run();
    },
    undo: () => editor?.commands.undo(),
    redo: () => editor?.commands.redo(),
    writing: {known: computed(() => zenPage.written.value !== null), reveal: () => void zenPage.returnToWriting()},
    find: ({replace}) => void findBar.value?.show(replace),
    flushPendingChange: commitNow,
    rememberCursor,
    revealEnd: () => {
        editor?.view.focus();
        editor?.commands.focus("end");
    },
    revealRange: (from, to) => {
        if (editor === null) return;
        const doc = editor.state.doc;
        const clamp = (position: number): number => Math.max(0, Math.min(position, doc.content.size));
        // 位置是块的边界（写不出的那几块的起止）：选中其中的全部文字与行内节点。
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(doc.resolve(clamp(from)), doc.resolve(clamp(to)))).scrollIntoView());
        editor.view.focus();
    },
    revealHit: ({rawStart, rawEnd, matchedText, matchCase, glow: glowing}) => {
        if (editor === null || bound === null) return;
        const doc = editor.state.doc;
        const rawText = bound.text.value;
        const described = describeRawHitInProse(rawText, rawStart, Math.max(rawStart, rawEnd), matchedText, matchCase ?? false);
        const fold = (value: string): string => ((matchCase ?? false) ? value : [...value].map((ch) => {
            const lower = ch.toLowerCase();
            return lower.length === ch.length ? lower : ch;
        }).join(""));

        let chosenFrom = -1;
        let chosenTo = -1;
        if (described.needle !== "" && !described.needle.includes(FIND_FILLER)) {
            const foldedNeedle = fold(described.needle);
            const candidates: Array<{readonly from: number; readonly to: number; readonly cumulative: number}> = [];
            let cumulative = 0;
            doc.descendants((node, pos) => {
                if (!node.isTextblock) return true;
                const rawBlock = textblockStringOf(node);
                const hay = fold(rawBlock);
                for (let at = hay.indexOf(foldedNeedle); at !== -1; at = hay.indexOf(foldedNeedle, at + foldedNeedle.length)) {
                    const from = pos + 1 + at;
                    candidates.push({from, to: from + described.needle.length, cumulative: cumulative + at});
                }
                cumulative += rawBlock.replaceAll(FIND_FILLER, "").length + 1;
                return false;
            });
            const exact = candidates[described.occurrenceIndex];
            const picked = exact ?? candidates.reduce<typeof candidates[number] | undefined>((best, item) => (
                best === undefined || Math.abs(item.cumulative - described.cumulativeVisibleOffset) < Math.abs(best.cumulative - described.cumulativeVisibleOffset) ? item : best
            ), undefined);
            if (picked !== undefined) {
                chosenFrom = picked.from;
                chosenTo = picked.to;
            }
        }

        if (chosenFrom < 0) {
            let remaining = described.cumulativeVisibleOffset;
            let fallbackPos = Selection.atStart(doc).from;
            doc.descendants((node, pos) => {
                if (!node.isTextblock) return true;
                const rawBlock = textblockStringOf(node);
                const visibleLen = rawBlock.replaceAll(FIND_FILLER, "").length;
                if (remaining <= visibleLen) {
                    let seen = 0;
                    let local = 0;
                    while (local < rawBlock.length && seen < remaining) {
                        if (rawBlock[local] !== FIND_FILLER) seen += 1;
                        local += 1;
                    }
                    fallbackPos = Math.min(doc.content.size, pos + 1 + local);
                    remaining = -1;
                    return false;
                }
                remaining -= visibleLen + 1;
                fallbackPos = Math.min(doc.content.size, pos + 1 + rawBlock.length);
                return false;
            });
            if (remaining >= 0 && doc.content.size > 0) fallbackPos = Selection.atEnd(doc).to;
            chosenFrom = Math.max(0, Math.min(fallbackPos, doc.content.size));
            chosenTo = chosenFrom;
        }

        if (glowing === true) {
            // 光标收在这一处的开头，不建立选区：有选区就会弹出选中文字的菜单。
            editor.view.dispatch(editor.state.tr.setSelection(Selection.near(doc.resolve(chosenFrom))).setMeta("addToHistory", false));
            scrollPosToComfort(editor, scroller.value, chosenFrom);
            glowed += 1;
            glow.value = chosenFrom === chosenTo || head.value === null ? null : {id: glowed, boxes: glowBoxes(editor, chosenFrom, chosenTo, head.value)};
            editor.view.focus();
            return;
        }
        const selection = chosenFrom === chosenTo
            ? Selection.near(doc.resolve(chosenFrom))
            : TextSelection.create(doc, Math.max(0, Math.min(chosenFrom, doc.content.size)), Math.max(0, Math.min(chosenTo, doc.content.size)));
        editor.view.dispatch(editor.state.tr.setSelection(selection).setMeta("addToHistory", false));
        const highlightQuery = matchedText ?? described.needle;
        if (highlightQuery !== "" && !highlightQuery.includes(FIND_FILLER)) {
            setFind(editor, {query: highlightQuery, matchCase: matchCase ?? false}, selection.from);
        }
        scrollPosToComfort(editor, scroller.value, selection.from);
        editor.view.focus();
        editor.commands.focus(null, {scrollIntoView: false});
    },
};

/**
 * 停手的结算：输入法还在组字时不交（交出被接受后的写法回填会重画这一块，打断组字），组字结束后的下一次停手再交。失焦、换文档
 * 与保存之前的结算照常立即进行。
 */
const commitWhenSettled = (): void => {
    if (isComposing()) {
        timer = setTimeout(commitWhenSettled, COMMIT_DELAY_MS);
        return;
    }
    commitBody();
};

const onUpdate = ({transaction}: {transaction: Transaction}): void => {
    zenPage.changed(transaction, !loading);
    // 程序换的内容（按文档的正文重载）也改大纲。
    if (transaction.docChanged) {
        refreshOutline(true);
        glow.value = null;
    }
    if (loading || !transaction.docChanged) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(commitWhenSettled, COMMIT_DELAY_MS);
};
const onSelection = (): void => {
    refreshOutline(false);
    if (loading) return;
    zenPage.selectionChanged();
    if (cursorTimer !== null) clearTimeout(cursorTimer);
    cursorTimer = setTimeout(rememberCursor, CURSOR_REMEMBER_MS);
};
const onTransaction = ({transaction}: {transaction: Transaction}): void => {
    if (transaction.docChanged || transaction.selectionSet || transaction.storedMarksSet) editingVersion.value += 1;
    if (editor !== null) annotations?.transaction(transaction, chapterDraftCovers(editor.state));
    if (transaction.getMeta(FRONTMATTER_REQUEST) === true) requestNewProperty();
};
const onCompositionEnd = (): void => annotations?.compositionEnd();
const onFocus = (): void => emit("focus", true);
/** 焦点从查找框去了别处：替换过的字照正文失焦那样交出并算离开；回到正文的不算。 */
const onFindLeave = (to: Element | null): void => {
    if (to !== null && root.value?.contains(to) === true) return;
    commitNow();
    emit("leave");
};
/** 查找框开着或已有无框查找装饰（全书查找跳章，editor.md 输出 81、82）时，焦点在正文里也能用 F3 跳、用 Esc 收起或清高亮；别的处理先接了 Esc（菜单、卡片）就不管。 */
const onFindKeys = (event: KeyboardEvent): void => {
    const bar = findBar.value;
    // Mac 的 ⌘H 是系统的“隐藏窗口”，替换另有这一个键。
    if (bar !== null && event.metaKey && event.altKey && event.code === "KeyF") {
        event.preventDefault();
        event.stopPropagation();
        void bar.show(true);
        return;
    }
    const activeFind = editor !== null && findState(editor).query !== "";
    // 焦点在正文里时不看 `defaultPrevented`：ProseMirror 对每个 Escape 都 `preventDefault`。正文上别的处理（斜杠菜单）接了就停住冒泡。
    const inProse = editor !== null && event.target instanceof Node && editor.view.dom.contains(event.target);
    if (bar === null || (!bar.open && !activeFind) || event.isComposing || (event.defaultPrevented && !inProse) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "F3") {
        bar.step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && !event.shiftKey) {
        if (bar.open) bar.hide(root.value?.contains(document.activeElement) === true);
        else if (editor !== null) clearFind(editor);
    } else {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
};
const onBlur = (): void => {
    commitNow();
    rememberCursor();
    emit("focus", false);
    // 焦点进自己的菜单与输入框也走到这里，从事件上分不出来：一律算离开（Spec 输出 63 写明）。
    emit("leave");
};

onMounted(() => {
    if (root.value === null) return;
    // 标签的实例槽里已有编辑器（控件卸载过）：挂到新的位置接着用，撤销历史还在。实例的寿命归槽：`unmount` 之后
    // Tiptap 的 `isDestroyed` 也为真，不能用它判断实例还能不能用。
    const kept = props.host.state as KeptEditor | null;
    if (kept !== null) {
        editor = kept.editor;
        language = kept.language;
        hostTarget = kept.target;
        marksState.value = kept.marks;
        hostTarget.current = viewHost;
        hostTarget.placeholder = () => effectivePlaceholder.value;
        editor.mount(root.value);
        editor.setOptions({editorProps: editorProps()});
    } else {
        const current = languageFor(catalog);
        const target: HostTarget = {current: viewHost, placeholder: () => effectivePlaceholder.value};
        const created = new Editor({
            element: root.value,
            extensions: [...createMarkdownEditorExtensions({language: current, placeholder: () => target.placeholder(), host: indirectHost(target), commentMarkerLabel: menus === null ? null : menus.label("commentMarker")}), MarkdownAnnotations],
            editable: !props.readonly,
            editorProps: editorProps(),
        });
        // 标记为原始对象：槽被包进响应式（测试工具把属性深度代理）时，编辑器实例不能被代理，否则它内部的原生对象（MutationObserver）方法调用失败。
        props.host.state = markRaw({editor: created, language: current, target, marks: marksState.value} satisfies KeptEditor);
        props.host.dispose = () => created.destroy();
        editor = created;
        language = current;
        hostTarget = target;
    }
    // 事件处理器属于这一次挂载的组件，卸载时摘掉；实例本身留在槽里。
    editor.on("update", onUpdate);
    editor.on("selectionUpdate", onSelection);
    editor.on("transaction", onTransaction);
    editor.on("focus", onFocus);
    editor.on("blur", onBlur);
    currentEditor.value = editor;
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    if (props.binding !== null) enter(props.binding);
    editingVersion.value += 1;
    emit("ready", handle);
});

watch(marksState, (marks) => {
    if (props.host.state !== null) (props.host.state as KeptEditor).marks = marks;
});
watch(() => props.binding?.address.value, (address, previous) => {
    // 改名、移动文件：绑定没换，地址换了，按地址取的词表要重来。
    if (editor !== null && bound !== null && address !== undefined && previous !== undefined && bound === props.binding) annotations?.attach(editor, bound.token, address);
});
watch(() => props.label, () => editor?.setOptions({editorProps: editorProps()}));

onBeforeUnmount(() => {
    window.removeEventListener("pointerdown", onPress, true);
    window.removeEventListener("pointerup", onRelease, true);
    window.removeEventListener("pointercancel", onRelease, true);
    if (pressTimer !== null) clearTimeout(pressTimer);
    if (props.binding !== null) leave(props.binding);
    if (editor !== null) {
        editor.off("update", onUpdate);
        editor.off("selectionUpdate", onSelection);
        editor.off("transaction", onTransaction);
        editor.off("focus", onFocus);
        editor.off("blur", onBlur);
        // 只从 DOM 上拿下：实例由标签的实例槽保留，标签关闭或换编辑器时编辑器区释放它。
        editor.unmount();
    }
    // Vue 先卸载旧控件、再挂新的，所以这里 `current` 正常还是我们的；防御一下：已经不是我们的（别的挂载先接手了）就不清。
    // 这只管宿主的指向：重叠挂载时上面的 `editor.unmount()` 仍会销毁新挂载刚建好的视图，所以先挂后卸的顺序本来就不受支持。
    if (hostTarget !== null && hostTarget.current === viewHost) Object.assign(hostTarget, {current: null, placeholder: () => ""});
    hostTarget = null;
    editor = null;
    currentEditor.value = null;
    language = null;
    refreshOutline(true);
    emit("ready", null);
});
</script>

<template>
    <div ref="shell" @keydown="onFindKeys" @keydown.esc.capture="onCardEscape" class="markdown-control-root relative flex h-full w-full flex-col" :style="[paperStyle, typeof measureChars === 'number' ? {'--markdown-line-chars': measureChars} : undefined, zenStyle]" :data-comment-margin="marginDrawn ? '' : undefined" :data-manuscript-paper="immersive ? '' : undefined" :data-line-width="measureChars === null ? undefined : measureChars === 'full' ? 'full' : 'chars'" :data-first-line-indent="firstLineIndent ? '' : undefined" :data-zen="zen === null ? undefined : zen.paper" :data-zen-center="zen?.centerLine ? '' : undefined" :data-paragraph-focus="paragraphFocus" :data-sight="zen?.centerLine && !zenPage.browsing.value && !severalParagraphs ? '' : undefined" :data-marks-hidden="zen?.marksHidden ? '' : undefined" :data-comments-hidden="commentsShown ? undefined : ''">
        <Teleport :to="toolbarTarget" :disabled="toolbarTarget === null">
            <Transition name="nb-ui-expand" :css="toolbarMotion">
                <MarkdownToolbar v-if="menus !== null && menus.toolbarVisible.value && !immersive && (toolbarTarget === null || props.visible)" :editing="editing" :menus="menus" :readonly="props.readonly" @prompt="(action) => menuLayer?.prompt(action)" @refocus="currentEditor?.commands.focus()" />
            </Transition>
        </Teleport>
        <!-- 不占高度：查找框排在工具栏下面、盖在正文上。 -->
        <div class="relative h-0 w-full shrink-0">
            <MarkdownFindBar ref="findBar" :editor="currentEditor" :scroller="scroller" :readonly="props.readonly" @leave="onFindLeave" />
        </div>
        <div class="markdown-control__margin markdown-control__margin--left" aria-hidden="true" data-markdown-margin="left"></div>
        <div class="markdown-control__margin markdown-control__margin--right" aria-hidden="true" data-markdown-margin="right"></div>
        <div ref="scroller" class="markdown-control__scroller relative min-h-0 w-full flex-1 overflow-auto" :style="marginDrawn ? {paddingInlineEnd: `${MARGIN_WIDTH + MARGIN_GAP}px`} : undefined" data-editor-control="markdown" @mousedown="onScrollerMouseDown" @pointerdown="onScrollerPointerDown" @pointermove.passive="annotations?.hover.move($event)" @pointerleave="annotations?.hover.out()" @wheel.passive="zenPage.browse()" @touchmove.passive="zenPage.browse()" @compositionstart.capture="startComposing" @compositionstart="annotations?.hover.mute()" @compositionend.capture="onComposed" @focusout="endComposing(COMPOSE_SETTLE_MS)" @scroll.passive="onScroll">
            <div ref="paper" class="markdown-control">
                <div v-if="zen !== null" class="markdown-control__fade markdown-control__fade--top" aria-hidden="true"><span class="markdown-control__sight"></span></div>
                <div v-if="zen !== null" ref="lampBox" class="markdown-control__lamp" :data-on="lit ? '' : undefined" aria-hidden="true"><span :style="{transform: `translateY(${lamp.top}px)`, height: `${lamp.height}px`}"></span></div>
                <MeasureHandles v-if="props.visible" :scroller="scroller" :char="measureUnit.char" :fits="measureUnit.fits" :quiet="zen !== null" @start="onMeasureStart" @preview="onMeasurePreview" @end="onMeasureEnd" @reset="onMeasureReset" @tap="onMeasureTap" />
                <div ref="head" class="markdown-control__anchor"></div>
                <MarkdownProperties v-if="showProperties && frontmatter !== null && isWholeFrontmatter(frontmatter)" :key="props.binding?.token" ref="properties" class="markdown-control__properties" :raw="frontmatter" :open="propertiesShown" :readonly="props.readonly" :describe="describeProperty" @commit="commitFrontmatter" @update:open="setPropertiesOpen" @leave="leaveProperties" />
                <AnnotationNoteLayer v-if="annotations !== null" ref="noteLayer" :editor="currentEditor" :scroller="scroller" :version="annotations.noteVersion.value" @pick="annotations.hover.pick($event)" />
                <div v-if="glow !== null" :key="glow.id" class="markdown-control__glow" aria-hidden="true" data-reveal-glow @animationend="glow = null">
                    <span v-for="(box, index) in glow.boxes" :key="index" :style="{top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px`}"></span>
                </div>
                <div ref="root" @keydown="onBodyKeydown" @compositionend="onCompositionEnd"></div>
                <div ref="foot" class="markdown-control__anchor"></div>
                <div v-if="zen !== null" class="markdown-control__fade markdown-control__fade--bottom" aria-hidden="true"></div>
            </div>
        </div>
        <AnnotationCardLayer v-if="annotations !== null" ref="cardLayer" :hover="annotations.hover" :editor="currentEditor" :scroller="scroller" :place="annotations.cardPlace.value" @execute="annotations.execute" />
        <MarkdownMenus v-if="menus !== null" ref="menuLayer" :editor="currentEditor" :scroller="scroller" :editing="editing" :menus="menus" :readonly="props.readonly" :binding="props.visible ? props.binding?.token ?? null : null" :margin-drawn="marginDrawn" :comments-shown="commentsShown" :base="viewHost.base" :read="readMarkdown" :address="props.visible ? props.binding?.address.value ?? null : null" :media="media" :immersive="immersive" :zen="zen !== null" :foot="foot" :head="head" :validate-markdown="canWriteMarkdown" />
        <Transition name="markdown-control-return">
            <button v-if="menus !== null && zenPage.away.value" type="button" class="markdown-control__return nb-ui-focus-ring" :title="menus.label('returnToWriting')" :aria-label="menus.label('returnToWriting')" data-return-to-writing @mousedown.prevent @click="zenPage.returnToWriting()">
                <span class="i-lucide-corner-down-left" aria-hidden="true"></span>
                <span class="markdown-control__return-label">{{ menus.label("returnToWriting") }}</span>
                <kbd class="markdown-control__return-label">{{ menus.keyLabel("Alt+B") }}</kbd>
            </button>
        </Transition>
        <ImagePreviewDialog
            v-if="stickerPreview !== null"
            v-model:open="stickerPreviewOpen"
            :src="stickerPreview.url"
            :alt="stickerPreview.packTitle === undefined ? stickerPreview.name : text.t('sticker.previewTitle', {name: stickerPreview.name, pack: stickerPreview.packTitle})"
            :copy-text="stickerPreview.raw"
            :copy-label="text.t('sticker.copy')"
            :min-size="STICKER_PREVIEW_MIN_SIZE"
        />
    </div>
</template>

<style scoped>
/*
 * 纸面（docs/specs/workbench/editor.md 输出 32）：界面字体，版心、留白、字号、行距与段距是这个控件自己的变量，以后做成
 * 偏好（例如宋体与更宽的版心）时只换这几个值。版心含左右留白。
 */
.markdown-control-root {
    --markdown-measure: 720px;
    --markdown-padding-top: 64px;
    --markdown-padding-bottom: 120px;
    --markdown-padding-inline: 48px;
    --markdown-font-size: 17px;
    --markdown-line-height: 1.8;
    --markdown-block-gap: 0.8em;
    /* 正文列表条与条之间。 */
    --markdown-list-gap: 0.25em;
    /* 一个字占多宽：字号加正文的字距（`.markdown-control__prose` 缺省 0.01em，写作景为 0）。版心按它乘字数。 */
    --markdown-char: calc(var(--markdown-font-size) * 1.01);
}

/* 段首空两格时段落靠缩进分开，段距收窄，整章读起来成篇；禅模式沿用同一套行距与段距。 */
.markdown-control-root[data-first-line-indent] {
    --markdown-block-gap: 0.5em;
}

/*
 * 沉浸的稿纸（写作景，`editorImmersiveKey`）：缺省换成宋体，一行 34 字（别处 36，见 `settingChars`），字距不加（禅模式定稿）。行距就是设置的数，设置页的样张照它画。
 * 字体、字号、行距仍以设置为准：用户填了字体就用用户的，版心跟着字号走。强调与引文的楷体由 `nb-markdown` 给，两处相同。
 */
.markdown-control-root[data-manuscript-paper] {
    --markdown-char: var(--markdown-font-size);
    --markdown-paper-font: var(--font-display);
    --markdown-paper-tracking: normal;
}

/* 每行几个字（设置“正文行宽”、稿纸两边的把手）：版心跟着字号走。写在写作景后面，两处同样生效。0.5px 给字距的小数留余量。 */
.markdown-control-root[data-line-width="chars"] {
    --markdown-measure: calc(var(--markdown-char) * var(--markdown-line-chars) + var(--markdown-padding-inline) * 2 + 0.5px);
}

.markdown-control-root[data-line-width="full"] {
    --markdown-measure: 100%;
}

/*
 * 正文两侧的场景图（docs/specs/theme/skins.md 输出 5）：和滚动容器同级，所以不随正文滚；工具栏传送到外面，所以从工具栏以下开始。
 * 一侧不足 120px 不画，靠容器查询：拆分后每组各自判断。变量名见 src/ui/theme/skin-vars.ts。
 */
.markdown-control-root {
    container-type: inline-size;
}

/*
 * 开关批注页边时稿纸平移：滚动容器的右内边距过渡，稿纸（宽度被版心上限卡住，居中）跟着挪，中途不会重新折行。页边的卡片在这段
 * 时间里每帧重排，跟着稿纸走（`MarkdownCommentMargin`）。
 */
.markdown-control__scroller {
    transition: padding-inline-end var(--motion-layout) var(--ease-layout);
}

/* 右边开着没拖动过的浮窗时稿纸让开它（外壳根的 `--workbench-float-reserve`）；至少给稿纸留 480px，再窄就由窗盖在上面。 */
.markdown-control-root[data-manuscript-paper] .markdown-control__scroller {
    padding-inline-end: min(var(--workbench-float-reserve, 0px), max(0px, 100% - 480px));
}

.markdown-control__margin {
    display: none;
}

:global([data-nb-skin-scene] .markdown-control__margin) {
    position: absolute;
    top: 0;
    bottom: 0;
    display: block;
    width: calc((100% - var(--markdown-measure)) / 2);
    background-image: var(--skin-scene);
    background-repeat: no-repeat;
    pointer-events: none;
}

:global([data-nb-skin-scene] .markdown-control__margin--left) {
    left: 0;
    background-position: var(--skin-margin-left-position, 0 0);
    background-size: var(--skin-margin-left-size, 0 0);
    mask-image: linear-gradient(to right, #000 55%, transparent);
}

:global([data-nb-skin-scene] .markdown-control__margin--right) {
    right: 0;
    background-position: var(--skin-margin-right-position, 0 0);
    background-size: var(--skin-margin-right-size, 0 0);
    mask-image: linear-gradient(to left, #000 55%, transparent);
}

@container (max-width: 959px) {
    :global([data-nb-skin-scene] .markdown-control__margin) {
        display: none;
    }
}

/* 页边画出来时版心左移、右边是批注卡片：场景图会压在正文与卡片底下，不画（正文底下始终是干净的面，theme/skins.md 输出 5）。 */
:global([data-nb-skin-scene] .markdown-control-root[data-comment-margin] .markdown-control__margin) {
    display: none;
}

/* 页边画出来时批注末尾的小符号不画（docs/specs/workbench/markdown-editing.md 输出 38）：页边就是总览。 */
:global(.markdown-control-root[data-comment-margin] .nb-comment-marker) {
    display: none;
}

@media (prefers-contrast: more), (forced-colors: active) {
    :global([data-nb-skin-scene] .markdown-control__margin) {
        display: none;
    }
}

.markdown-control {
    box-sizing: border-box;
    max-width: var(--markdown-measure);
    margin-inline: auto;
    /* `--markdown-tail`：退出禅模式时章末那一行要留在原处，底下临时垫的高度（`parts/zen-page.ts`）；`--markdown-dock-tail`：底部行内框打开时让末段也能滚到框上方。 */
    padding: var(--markdown-padding-top) var(--markdown-padding-inline) calc(max(var(--markdown-padding-bottom), var(--markdown-dock-tail, 0px)) + var(--markdown-tail, 0px));
}

/*
 * 禅模式（docs/specs/ui/workbench-shell.md）：窗口里只剩一张通高的纸铺在桌面上。纸从窗口顶开始，顶上多留平时标题栏与标签条占的高度
 * （`--zen-lead`），所以同一个滚动位置上每一行都在原处。标准档的一行与写作景的标准行宽同样是 34 字，进出不重新折行；宽窄两档按定稿的比例。
 */
.markdown-control-root[data-zen] {
    --markdown-find-top: 56px;
    --markdown-find-end: 20px;
    --markdown-find-width: 296px;
    --zen-desk-color: var(--zen-desk, var(--bg-main));
    --zen-paper-color: var(--zen-paper, var(--panel-surface));
    background: var(--zen-desk-color);
}

/* 变量写在滚动容器上：左右留白随稿面宽度收窄，容器查询管不到容器自己。 */
.markdown-control-root[data-zen] .markdown-control__scroller {
    --markdown-padding-top: calc(var(--zen-lead, 84px) + 64px);
    --markdown-padding-bottom: 36vh;
    --markdown-padding-inline: 116px;
    --markdown-measure: calc(var(--markdown-font-size) * var(--zen-measure) + var(--markdown-padding-inline) * 2);
    scrollbar-color: transparent transparent;
}

.markdown-control-root[data-zen][data-line-width="full"] .markdown-control__scroller {
    --markdown-measure: 100%;
}

.markdown-control-root[data-zen] .markdown-control__scroller:hover {
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
}

/* 居中时第一行、最后一行也要够得着视平线（`SIGHT_LINE`）。 */
.markdown-control-root[data-zen-center] .markdown-control__scroller {
    --markdown-padding-top: max(calc(var(--zen-lead, 84px) + 64px), calc(58vh - var(--markdown-font-size)));
    --markdown-padding-bottom: 44vh;
}

@container (max-width: 1239px) {
    .markdown-control-root[data-zen] .markdown-control__scroller {
        --markdown-padding-inline: 96px;
    }
}

@container (max-width: 760px) {
    .markdown-control-root[data-zen] .markdown-control__scroller {
        --markdown-padding-inline: 48px;
    }
}

@container (max-width: 480px) {
    .markdown-control-root[data-zen] .markdown-control__scroller {
        --markdown-padding-inline: 24px;
    }
}

.markdown-control-root[data-zen] .markdown-control {
    min-height: 100%;
    background: var(--zen-paper-color);
    box-shadow: var(--zen-sheet-shadow, var(--elevation-raised));
    /* 柔光垫在字下面、纸上面。 */
    isolation: isolate;
}

.markdown-control-root[data-zen] :deep(.markdown-control__prose) {
    color: var(--zen-ink, var(--text-main));
}

/* 视平线的小针，在字的左边留白里；位置同 `parts/zen-page.ts` 的 `SIGHT_LINE`。 */
.markdown-control__sight {
    position: absolute;
    top: 58vh;
    left: calc(var(--markdown-padding-inline) - 22px);
    width: 6px;
    height: 1px;
    border-radius: 1px;
    background: var(--zen-sight, var(--border-accent));
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.markdown-control-root[data-sight] .markdown-control__sight {
    opacity: 1;
}

.markdown-control__lamp {
    position: relative;
    z-index: -1;
    height: 0;
    pointer-events: none;
}

.markdown-control__lamp > span {
    position: absolute;
    top: 0;
    inset-inline: -104px;
    background: radial-gradient(ellipse 50% 50% at 50% 50%, var(--zen-lamp, transparent), transparent);
    opacity: 0;
    transition:
        transform var(--motion-move) var(--ease-layout),
        height var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.markdown-control__lamp[data-on] > span {
    opacity: 0.85;
}

/* 文字到顶、到底时淡进纸里，不在窗口边上齐刷刷切断。贴着视口走，不占高度。 */
.markdown-control__fade {
    position: sticky;
    z-index: 1;
    height: 0;
    margin-inline: calc(var(--markdown-padding-inline) * -1);
    pointer-events: none;
}

.markdown-control__fade--top {
    top: 0;
    margin-top: calc(var(--markdown-padding-top) * -1);
    margin-bottom: var(--markdown-padding-top);
}

/* 占满底部留白再收回同样的高度：滚到章末时停在纸底，不压着最后几行。 */
.markdown-control__fade--bottom {
    bottom: 0;
    height: calc(var(--markdown-padding-bottom) + var(--markdown-tail, 0px));
    margin-bottom: calc((var(--markdown-padding-bottom) + var(--markdown-tail, 0px)) * -1);
}

.markdown-control__fade::before {
    position: absolute;
    inset-inline: 0;
    content: "";
}

.markdown-control__fade--top::before {
    top: 0;
    height: 52px;
    background: linear-gradient(to bottom, var(--zen-paper-color), transparent);
}

.markdown-control__fade--bottom::before {
    bottom: 0;
    height: 68px;
    background: linear-gradient(to top, var(--zen-paper-color), transparent);
}

/* 只亮当前段：前后各一段半亮，别的退到能认出字的程度；翻看时整页提亮。改稿的输入框排在正文里，不跟着暗。 */
.markdown-control-root[data-paragraph-focus] :deep(.markdown-control__prose > *) {
    transition: opacity var(--motion-move) var(--ease-layout);
}

.markdown-control-root[data-paragraph-focus="on"] :deep(.markdown-control__prose > :not(.nb-paragraph-here, .nb-paragraph-near, [data-inline-draft-host])) {
    opacity: var(--zen-dim-far, 34%);
}

.markdown-control-root[data-paragraph-focus="on"] :deep(.markdown-control__prose > .nb-paragraph-near) {
    opacity: var(--zen-dim-near, 54%);
}

.markdown-control-root[data-paragraph-focus="browsing"] :deep(.markdown-control__prose > :not(.nb-paragraph-here, [data-inline-draft-host])) {
    opacity: var(--zen-dim-browse, 74%);
}

/* 收起批注：批注的线与小符号不画，字与位置不动。注音是正文的一部分，照画。 */
.markdown-control-root[data-comments-hidden] :deep(.nb-markdown :is(comment, .nb-comment-block)) {
    background: none;
    text-decoration-line: none;
}

.markdown-control-root[data-comments-hidden] :deep(.nb-comment-marker) {
    display: none;
}

/* 右下角的桌面上，不压稿纸；桌面不够宽时只剩图标，落在纸的右边留白里。 */
.markdown-control__return {
    position: absolute;
    right: 20px;
    bottom: 18px;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 34px;
    padding-inline: 12px;
    border: 0;
    border-radius: 10px;
    background: var(--bg-panel);
    box-shadow: var(--elevation-note, var(--elevation-menu));
    color: var(--accent-text);
    font-family: var(--font-ui);
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-control__return kbd {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 11px;
    font-weight: var(--weight-normal);
}

.markdown-control__return:hover {
    background: var(--bg-hover);
}

@container (max-width: 1239px) {
    .markdown-control__return {
        right: 24px;
        width: 34px;
        justify-content: center;
        padding: 0;
    }

    .markdown-control__return-label {
        display: none;
    }
}

@container (max-width: 760px) {
    .markdown-control__return {
        right: 7px;
    }
}

.markdown-control-return-enter-active,
.markdown-control-return-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.markdown-control-return-enter-from,
.markdown-control-return-leave-to {
    opacity: 0;
    transform: translateY(8px);
}

/* 属性面板与正文第一块之间比段距宽一些：面板是关于这一章的资料，不是正文（第 2 轮评审稿）。 */
.markdown-control__properties {
    margin: 0 0 28px;
}

/* 跳到原文时亮一下再淡掉；不接指针，盖在字上所以很淡。减弱动效时不渐变，亮满同样长的时间再撤。 */
.markdown-control__glow {
    position: relative;
    z-index: 1;
    height: 0;
    animation: markdown-control-glow 2s var(--ease-layout) both;
    pointer-events: none;
}

.markdown-control__glow > span {
    position: absolute;
    border-radius: 6px;
    background: color-mix(in srgb, var(--accent-main) 16%, transparent);
    box-shadow: 0 0 10px 4px color-mix(in srgb, var(--accent-main) 16%, transparent);
}

@keyframes markdown-control-glow {
    0% {
        opacity: 0;
    }

    10%,
    45% {
        opacity: 1;
    }

    100% {
        opacity: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-control__glow {
        animation-name: markdown-control-glow-still;
    }
}

@keyframes markdown-control-glow-still {
    from,
    to {
        opacity: 1;
    }
}

.markdown-control__anchor {
    position: relative;
    height: 0;
}

.markdown-control :deep(.markdown-control__prose) {
    font-family: var(--markdown-user-font, var(--font-prose, var(--markdown-paper-font, inherit)));
    min-height: 60vh;
    outline: none;
    color: var(--text-main);
    font-size: var(--markdown-font-size);
    line-height: var(--markdown-line-height);
    letter-spacing: var(--markdown-paper-tracking, 0.01em);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/*
 * 段首空两格：哪些段落算正文由 `nb-markdown` 挂的记号定。`text-indent` 会被继承，段里的 inline-block（批注小符号、引用小块、表情）
 * 会跟着把自己的内容推开，所以子元素归零。空段占位文字是 `::before`，不归零：它要和缩进后的光标对齐。
 */
.markdown-control-root[data-first-line-indent] .markdown-control :deep(p.nb-prose-indent) {
    text-indent: 2em;
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(p.nb-prose-indent > *) {
    text-indent: 0;
}

/* 改稿里从中间拆出来的一段，段首一样空两格；只看新稿时接排的几段没有自己的行，第一段的空格补在前面。 */
.markdown-control-root[data-first-line-indent] .markdown-control :deep(p.nb-prose-indent .nb-inline-draft-indent) {
    width: 2em;
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(p.nb-prose-indent.nb-inline-draft-joined:not(.nb-inline-draft-joined + .nb-inline-draft-joined)::before) {
    display: inline-block;
    width: 2em;
    content: "";
}

/*
 * 正文列表跟着缩进：序号与圆点的左边对齐段首两字处，这一条的文字（含折行、套在里面的列表）从同一列起。浏览器自带的记号右边对齐文字、
 * 左边随宽窄走，钉不住，所以关掉自己画。列宽至少 1.5em（套一层进一格），两位数起按位数放宽。内边距加在列表上，列表盒子仍贴版心，
 * 块按钮与页边的位置不变。套在里面的列表起点就是上一层的文字列，不再另缩。
 */
.markdown-control-root[data-first-line-indent] .markdown-control :deep(.nb-prose-list) {
    padding-left: 2em;
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(.nb-prose-list :is(ul, ol)) {
    padding-left: 0;
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(:is(ul, ol):is(.nb-prose-list, .nb-prose-list *)) {
    list-style: none;
}

/* 位数只由有序列表自己带：套在里面的圆点列表不能继承外层的列宽。 */
.markdown-control-root[data-first-line-indent] .markdown-control :deep(ul) {
    --nb-list-digits: 1;
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(:is(ul:not([data-type="taskList"]), ol):is(.nb-prose-list, .nb-prose-list *) > li) {
    position: relative;
    padding-left: max(1.5em, calc(var(--nb-list-digits, 1) * 0.6em + 0.55em));
}

.markdown-control-root[data-first-line-indent] .markdown-control :deep(ol:is(.nb-prose-list, .nb-prose-list *) > li::before) {
    position: absolute;
    top: 0;
    left: 0;
    content: attr(data-nb-list-number) ".";
    font-variant-numeric: tabular-nums;
    user-select: none;
}

/* 圆点用边框画：强制配色下背景色会被抹掉，边框还在。 */
.markdown-control-root[data-first-line-indent] .markdown-control :deep(ul:not([data-type="taskList"]):is(.nb-prose-list, .nb-prose-list *) > li::before) {
    position: absolute;
    top: calc(0.5lh - 0.175em);
    left: 0;
    border: 0.175em solid currentColor;
    border-radius: 50%;
    content: "";
}

/*
 * 列表项之间只隔一点（不看缩进开关）：比段落之间紧，几条短句仍读成一组；又不能是零，行下的小字写在这一条最后一行的下面，
 * 下一条会贴上它。间距不跟小字开没开走，
 * 否则拨动小字时正文会跳（docs/specs/workbench/prose-marks.md 的“行下的小字”）。
 */
.markdown-control :deep(.nb-prose-list li + li),
.markdown-control :deep(.nb-prose-list li > :is(ul, ol)) {
    margin-top: var(--markdown-list-gap);
}

.markdown-control :deep(p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    color: color-mix(in srgb, var(--text-muted) 68%, transparent);
    font-style: normal;
    pointer-events: none;
    user-select: none;
}

@media (prefers-contrast: more) {
    .markdown-control :deep(p.is-editor-empty:first-child::before) { color: var(--text-muted); }
}

/* 可写时点注音小字打开修改（`menus/MarkdownMenus.md`）。 */
.markdown-control :deep(.ProseMirror[contenteditable="true"] .nb-ruby-text) {
    cursor: pointer;
}
</style>
