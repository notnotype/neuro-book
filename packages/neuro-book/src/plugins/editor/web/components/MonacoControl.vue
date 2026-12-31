<script setup lang="ts">
/** 源码编辑器控件（同名 .md）：一个 Monaco 编辑器实例，按编辑器控件合同（`control.ts`）绑定文档。 */
import {inject, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type * as Monaco from "monaco-editor/esm/vs/editor/editor.api.js";

import type {DisplayLocale} from "nbook/shared/localized-text";

import {editorText} from "../../shared/text";
import type {EditorControlHandle, TextEditorBinding, ViewStateSlot} from "../area";
import {editorLanguagesKey} from "../code/languages";
import {loadMonaco, modelUri} from "../code/load-monaco";
import {codeEditorOptionsKey, DEFAULT_CODE_EDITOR_OPTIONS} from "../code/options";
import type {CodeEditorOptions} from "../code/options";
import type {MonacoApi} from "../code/load-monaco";
import {MONACO_THEME} from "../code/monaco-theme";
import {followMonacoTheme} from "../code/theme-follow";
import type {EditorControlEmits} from "../control";
import {mergeSource} from "../code/source-merge";
import CodeContextMenu from "./CodeContextMenu.vue";

// `host`：撤销栈在模型里、模型在视图状态槽里，重挂只重建编辑器实例，不需要把实例留在标签的实例槽。
// `locale`：控件合同的一员；源码编辑器自己不显示要翻译的文字。
const props = defineProps<{binding: TextEditorBinding | null; host: ViewStateSlot; readonly: boolean; visible: boolean; label: string; locale?: DisplayLocale}>();
const emit = defineEmits<EditorControlEmits>();

/**
 * 每“文档 × 组”一份，存在绑定的槽里：模型（含撤销栈）、视图状态、确认过的修订与“有未裁决输入”标记，以及换入模型时的
 * 原文与模型给出的文本；`sent` 是上次换入或上次交出被接受的正文，交出时作为合并的起点。Monaco 的模型把换行统一成一种、把 BOM 单独存放：交给文档的正文按行三方合并回原文
 * （`source-merge.ts`），没改的行连同自己的换行符原样保留，BOM 也不丢（workspace/files.md 的字节往返）。
 */
interface CodeViewState {
    readonly model: Monaco.editor.ITextModel;
    /** 这个模型上次按哪份缩进设置应用过；设置没变时进入不再推测，切走再切回缩进不变。 */
    indentation: string | null;
    view: Monaco.editor.ICodeEditorViewState | null;
    confirmed: number;
    held: boolean;
    source: string;
    base: string;
    sent: string;
}

/** 贡献点登记的语言（编辑器区提供）；Lab 这类没有提供的场合只有 Monaco 自带的纯文本与 JSON。 */
const languages = inject(editorLanguagesKey, null);

/** 编辑器区交来的排版选项（随配置变化）；没有交时（Lab）用缺省值。 */
const codeOptions = inject(codeEditorOptionsKey, null);
const options = (): CodeEditorOptions => codeOptions?.value ?? DEFAULT_CODE_EDITOR_OPTIONS;

/** 排版选项里属于编辑器实例的部分：变化时 `updateOptions`，编辑器不重建。字体留空时取主题的等宽字体。 */
const editorOptionsOf = (value: CodeEditorOptions): Monaco.editor.IEditorOptions => ({
    fontFamily: value.fontFamily.trim() === "" ? getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || undefined : value.fontFamily,
    fontSize: value.fontSize,
    lineHeight: value.lineHeight,
    lineNumbers: value.lineNumbers,
    minimap: {enabled: value.minimap},
    wordWrap: value.wordWrap ? "on" : "off",
});

/**
 * 缩进是模型的选项，不随编辑器实例：推测打开时按内容推测，推测不出时用 Tab 宽度与空格；关掉时一律用 Tab 宽度与空格
 * （同 VS Code 的 editor.detectIndentation）。
 */
const applyIndentation = (state: CodeViewState): void => {
    const {tabSize, detectIndentation} = options();
    const key = `${String(detectIndentation)}:${String(tabSize)}`;
    if (state.indentation === key) return;
    state.indentation = key;
    if (detectIndentation) state.model.detectIndentation(true, tabSize);
    else state.model.updateOptions({tabSize, indentSize: tabSize, insertSpaces: true});
};

const root = ref<HTMLElement | null>(null);
const failed = ref<string | null>(null);
let monaco: MonacoApi | null = null;
let editor: Monaco.editor.IStandaloneCodeEditor | null = null;
/** 建好的编辑器与 API，给模板里的右键菜单用；上面两个变量是同一份，脚本里用它们。 */
const instance = shallowRef<{readonly monaco: MonacoApi; readonly editor: Monaco.editor.IStandaloneCodeEditor} | null>(null);
let bound: TextEditorBinding | null = null;
let detach: (() => void) | null = null;
/** 程序改模型（换成文档的正文）时不当成用户输入交出去。 */
let applying = false;
let unmounted = false;
let unfollowTheme: (() => void) | null = null;
let cursorTimer: ReturnType<typeof setTimeout> | null = null;
/** 目录里点一拍时，原文亮这么久（docs/specs/workbench/editor.md 输出 81）。 */
const REVEAL_GLOW_MS = 2000;
let endGlow: () => void = () => undefined;
/** 输入法正在组字：Monaco 把候选前的拼音直接写进模型并交出，“停手后”的自动保存据此顺延（输出 63）。 */
const composing = ref(false);

/** 光标停下这么久才记到标签上（随会话记录保存，输出 30）；换文档与失焦时立即记。 */
const CURSOR_REMEMBER_MS = 1000;

const stateOf = (binding: TextEditorBinding): CodeViewState | null => binding.slot.state as CodeViewState | null;

/** 标签记着的语言，已登记时才用；不在了回退到识别，不改写记录（输出 44）。 */
const wantedLanguage = (binding: TextEditorBinding): string | null => {
    const wanted = binding.language.value;
    return wanted !== null && languages?.has(wanted) === true ? wanted : null;
};

/** 模型的文本带上 BOM（`getValue` 默认去掉它）。 */
const valueOf = (model: Monaco.editor.ITextModel): string => model.getValue(undefined, true);

/** 模型的当前内容对应的正文：没改的行取原文的字节。 */
const textOf = (state: CodeViewState): string => mergeSource(state.source, state.base, valueOf(state.model));

const commit = (binding: TextEditorBinding, state: CodeViewState): void => {
    if (props.readonly) return;
    const text = textOf(state);
    const result = binding.commit(state.confirmed, text, state.sent);
    if (result.status === "accepted") {
        state.confirmed = result.revision;
        state.sent = text;
        state.held = false;
    } else if (result.status === "merged") {
        state.sent = text;
        state.held = false;
        // 并进来的别处的修改在下一轮换入（`follow`）：这里可能正在 Monaco 的内容变化回调里，不能当场改模型。
        void Promise.resolve().then(follow);
    } else if (result.status === "conflict") {
        state.held = true;
    }
};

/** 换成文档的正文：`setValue` 清掉这个模型的撤销栈，外部内容不进用户的撤销历史（输出 12）；光标与滚动位置它也会清，换完放回去。 */
const adopt = (binding: TextEditorBinding, state: CodeViewState): void => {
    if (textOf(state) !== binding.text.value) {
        const view = editor !== null && editor.getModel() === state.model ? editor.saveViewState() : null;
        applying = true;
        try {
            state.model.setValue(binding.text.value);
            if (view !== null) editor?.restoreViewState(view);
        } finally {
            applying = false;
        }
    }
    state.source = binding.text.value;
    state.base = valueOf(state.model);
    state.sent = binding.text.value;
    state.confirmed = binding.revision.value;
    state.held = false;
};

/** 按文档的正文更新当前视图；正在组字时先压着，换模型会打断组字、丢掉还没上屏的字，组字结束时再来。 */
const follow = (): void => {
    const binding = bound;
    const state = binding === null ? null : stateOf(binding);
    if (binding === null || state === null || composing.value) return;
    if (state.held && binding.unresolved()) return;
    if (!state.held && state.confirmed === binding.revision.value) return;
    adopt(binding, state);
};

const enter = (binding: TextEditorBinding): void => {
    if (monaco === null || editor === null) return;
    let state = stateOf(binding);
    const fresh = state === null;
    // 后来才交付声明的语言也在建模型之前登记进去。
    languages?.install(monaco);
    const wanted = wantedLanguage(binding);
    if (state === null) {
        const model = monaco.editor.createModel(binding.text.value, wanted ?? undefined, modelUri(monaco, binding.address.value));
        // 括号按分隔符着色（输出 65）。按嵌套层数分色用的是 Monaco 的三个固定主题色，不随产品主题变；独立版里这是模型的
        // 选项，编辑器选项 `bracketPairColorization` 管不到。
        model.updateOptions({bracketColorizationOptions: {enabled: false, independentColorPoolPerBracketType: false}});
        state = {model, indentation: null, view: null, confirmed: binding.revision.value, held: false, source: binding.text.value, base: valueOf(model), sent: binding.text.value};
        binding.slot.state = state;
        binding.slot.dispose = () => model.dispose();
    } else {
        if (!state.held && state.confirmed !== binding.revision.value) adopt(binding, state);
        if (wanted !== null && state.model.getLanguageId() !== wanted) monaco.editor.setModelLanguage(state.model, wanted);
    }
    applyIndentation(state);
    editor.setModel(state.model);
    if (state.view !== null) editor.restoreViewState(state.view);
    // 第一次为这份文档建模型、标签记着上次的光标：放回去（输出 30）。Monaco 按模型校正位置，正文变短时自己夹到末尾，滚动用
    // 校正后的位置。记着视野顶端时回到那一行（输出 74），否则滚到光标。
    const cursor = binding.cursor;
    if (fresh && cursor !== null && "line" in cursor) {
        editor.setPosition({lineNumber: cursor.line, column: cursor.column});
        const placed = editor.getPosition();
        if (placed !== null && binding.top === null) editor.revealPositionInCenter(placed);
    }
    if (fresh && binding.top !== null) editor.setScrollTop(editor.getTopForLineNumber(Math.min(binding.top, state.model.getLineCount())), monaco.editor.ScrollType.Immediate);
    readPosition();
    language.value = state.model.getLanguageId();
    editor.updateOptions({readOnly: props.readonly});
    bound = binding;
    // 每次输入立即交出，没有缓冲；结算只需补交与文档不同的内容（例如回执冲突后）。还没跟上别处的修订时不算：下面的 watch 要到下一轮
    // 才换正文，这时本地与文档不同不是输入，交出去就是假冲突（同一文档的几个控件在同一次结算里先后被调）。
    detach = binding.attach(() => {
        const current = stateOf(binding);
        if (current !== null && !current.held && current.confirmed === binding.revision.value && textOf(current) !== binding.text.value) commit(binding, current);
    }, () => composing.value, composing);
};

/** 把光标记到当前绑定的标签上。 */
const rememberCursor = (): void => {
    if (cursorTimer !== null) {
        clearTimeout(cursorTimer);
        cursorTimer = null;
    }
    const at = editor?.getModel() === null ? null : editor?.getPosition() ?? null;
    if (bound !== null && at !== null) bound.remember({line: at.lineNumber, column: at.column});
};

const leave = (binding: TextEditorBinding): void => {
    const state = stateOf(binding);
    if (bound === binding) rememberCursor();
    if (state !== null && editor !== null && editor.getModel() === state.model) state.view = editor.saveViewState();
    detach?.();
    detach = null;
    composing.value = false;
    if (bound === binding) bound = null;
    editor?.setModel(null);
    position.value = null;
    language.value = null;
};

watch(() => props.binding, (next, previous) => {
    if (previous !== undefined && previous !== null) leave(previous);
    if (next !== null) enter(next);
}, {flush: "sync"});

// 正文被别处改了，或自己的未裁决输入被裁决了：按文档的正文重设。
watch(() => [props.binding?.revision.value, props.binding?.unresolved()] as const, () => {
    if (props.binding === bound) follow();
});

// 换语言（输出 45）：标签记下的语言变了，换这个模型的语言；绑定不变。
watch(() => (props.binding === null ? null : wantedLanguage(props.binding)), (wanted) => {
    const binding = props.binding;
    const state = binding === null ? null : stateOf(binding);
    if (monaco === null || binding !== bound || state === null || wanted === null || state.model.getLanguageId() === wanted) return;
    monaco.editor.setModelLanguage(state.model, wanted);
    language.value = state.model.getLanguageId();
});

watch(() => props.readonly, (readonly) => editor?.updateOptions({readOnly: readonly}));
// 排版设置变了：编辑器实例的选项就地更新；缩进用到当前模型，停放的模型在下次进入时补上（`applyIndentation`）。
watch(options, (value) => {
    editor?.updateOptions(editorOptionsOf(value));
    const state = bound === null ? null : stateOf(bound);
    if (state !== null) applyIndentation(state);
});
watch(() => props.visible, (visible) => {
    if (visible) editor?.layout();
});

/** 选区活动端的位置（输出 28）：换文档、卸载时为 null。 */
const position = shallowRef<{readonly line: number; readonly column: number} | null>(null);
const readPosition = (): void => {
    const selection = editor?.getModel() === null ? null : editor?.getSelection() ?? null;
    position.value = selection === null ? null : {line: selection.positionLineNumber, column: selection.positionColumn};
};

/** 视图此刻的语言（输出 45 的状态栏条目显示它）；换文档、卸载时为 null。 */
const language = shallowRef<string | null>(null);

/** 将原始文件文本（可能带 BOM 或 CRLF）中的 UTF-16 偏移换算为 Monaco 模型的行列位置（越界自动夹紧）。 */
function rawOffsetToModelPosition(rawText: string, rawOffset: number, model: Monaco.editor.ITextModel): Monaco.IPosition {
    const startAt = rawText.charCodeAt(0) === 0xfeff ? 1 : 0;
    const clamped = Math.max(startAt, Math.min(rawOffset, rawText.length));
    let lineNumber = 1;
    let column = 1;
    let index = startAt;
    while (index < clamped) {
        const code = rawText.charCodeAt(index);
        if (code === 0x0a) {
            lineNumber += 1;
            column = 1;
            index += 1;
        } else if (code === 0x0d) {
            lineNumber += 1;
            column = 1;
            index += rawText.charCodeAt(index + 1) === 0x0a ? 2 : 1;
        } else {
            column += 1;
            index += 1;
        }
    }
    return model.validatePosition({lineNumber, column});
}

const handle: EditorControlHandle = {
    position,
    language,
    focus: () => editor?.focus(),
    insertText: (text) => editor?.trigger("nbook", "type", {text}),
    undo: () => editor?.trigger("nbook", "undo", null),
    redo: () => editor?.trigger("nbook", "redo", null),
    find: ({replace}) => {
        editor?.focus();
        editor?.trigger("nbook", replace ? "editor.action.startFindReplaceAction" : "actions.find", null);
    },
    flushPendingChange: () => undefined,
    rememberCursor,
    navigation: {
        getLineCount: () => editor?.getModel()?.getLineCount() ?? null,
        revealLine: (line) => {
            const model = editor?.getModel();
            if (editor === null || model === null || model === undefined) return {ok: false, reason: editorText("refusal.notReady")};
            if (line < 1 || line > model.getLineCount()) return {ok: false, reason: editorText("refusal.lineOutOfRange", {line})};
            editor.setPosition({lineNumber: line, column: 1});
            editor.revealLineInCenter(line);
            editor.focus();
            return {ok: true, value: {line}};
        },
    },
    revealEnd: () => {
        const model = editor?.getModel();
        if (editor === null || model === null || model === undefined) return;
        const line = model.getLineCount();
        editor.setPosition({lineNumber: line, column: model.getLineMaxColumn(line)});
        editor.revealLineInCenter(line);
        editor.focus();
    },
    revealHit: ({rawStart, rawEnd, glow}) => {
        const model = editor?.getModel();
        if (editor === null || model === null || model === undefined) return;
        const rawText = bound?.text.value ?? valueOf(model);
        const start = rawOffsetToModelPosition(rawText, rawStart, model);
        const end = rawOffsetToModelPosition(rawText, Math.max(rawStart, rawEnd), model);
        const range = {startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column};
        if (glow === true) {
            // 光标收在开头，不选中；亮的那一层用 Monaco 自己标行的样式，到时撤掉。
            editor.setPosition(start);
            endGlow();
            const lit = editor.createDecorationsCollection([{range, options: {className: "rangeHighlight"}}]);
            const timer = setTimeout(() => endGlow(), REVEAL_GLOW_MS);
            endGlow = () => {
                clearTimeout(timer);
                lit.clear();
                endGlow = () => undefined;
            };
        } else {
            editor.setSelection(range);
        }
        editor.revealRangeInCenter(range);
        editor.focus();
    },
};

onMounted(async () => {
    try {
        monaco = await loadMonaco();
    } catch (error) {
        failed.value = error instanceof Error ? error.message : String(error);
        return;
    }
    if (unmounted || root.value === null) return;
    unfollowTheme = followMonacoTheme(monaco);
    languages?.install(monaco);
    editor = monaco.editor.create(root.value, {
        model: null,
        automaticLayout: true,
        ...editorOptionsOf(options()),
        scrollBeyondLastLine: false,
        // 自带的右键菜单换成应用的（`CodeContextMenu`，输出 64）。
        contextmenu: false,
        theme: MONACO_THEME,
        ariaLabel: props.label,
    });
    instance.value = {monaco, editor};
    editor.onDidChangeModelContent(() => {
        const binding = bound;
        if (applying || binding === null) return;
        const state = stateOf(binding);
        if (state !== null) commit(binding, state);
    });
    editor.onDidChangeCursorSelection(() => {
        readPosition();
        if (bound === null) return;
        if (cursorTimer !== null) clearTimeout(cursorTimer);
        cursorTimer = setTimeout(rememberCursor, CURSOR_REMEMBER_MS);
    });
    editor.onDidScrollChange((event) => {
        // 换模型途中（`bound` 还没定或已清掉）与隐藏着时量到的不是用户看到的位置。
        if (!event.scrollTopChanged || bound === null || editor === null || (root.value?.clientHeight ?? 0) === 0) return;
        const first = editor.getVisibleRanges()[0]?.startLineNumber;
        // `getVisibleRanges` 从第一个整行可见的行算起；顶端还露着一截时，视野顶端是它的上一行。1 像素以内的残边不算（富文本
        // 按块量时同样）：算上的话重开后那一整行冒出来。
        if (first !== undefined) bound.rememberTop(editor.getTopForLineNumber(first) - event.scrollTop > 1 ? Math.max(1, first - 1) : first);
    });
    editor.onDidFocusEditorText(() => emit("focus", true));
    editor.onDidBlurEditorText(() => {
        rememberCursor();
        emit("focus", false);
    });
    editor.onDidCompositionStart(() => {
        composing.value = true;
    });
    editor.onDidCompositionEnd(() => {
        composing.value = false;
        follow();
    });
    // 部件一级的失焦：焦点进查找框时文字区失焦、部件没有，不算离开视图。
    editor.onDidBlurEditorWidget(() => emit("leave"));
    if (props.binding !== null) enter(props.binding);
    emit("ready", handle);
});

watch(() => props.label, (label) => editor?.updateOptions({ariaLabel: label}));

onBeforeUnmount(() => {
    unmounted = true;
    endGlow();
    if (props.binding !== null) leave(props.binding);
    unfollowTheme?.();
    // 模型归视图状态槽，由编辑器区在标签关闭或淘汰时释放；这里只释放编辑器实例。
    instance.value = null;
    editor?.dispose();
    editor = null;
    emit("ready", null);
});
</script>

<template>
    <div class="relative h-full w-full" data-editor-control="code">
        <div ref="root" class="h-full w-full" data-editor-monaco></div>
        <CodeContextMenu :monaco="instance?.monaco ?? null" :editor="instance?.editor ?? null" :host="root" :readonly="readonly" :binding="binding?.token ?? null" :visible="visible" />
        <p v-if="failed !== null" class="absolute inset-0 p-6 text-sm text-[var(--status-danger)]" role="alert">{{ failed }}</p>
    </div>
</template>
