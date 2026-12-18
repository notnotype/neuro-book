<script setup lang="ts">
import "@notnotype/nb-markdown/markdown.css";

import {computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {
    createMarkdownEditorExtensions,
    isAllowedHref,
    MARKDOWN_HOST_TRANSACTION,
    markdownEditingActions,
} from "@notnotype/nb-markdown/editor";
import {markdownViewContext} from "@notnotype/nb-markdown/host";
import {codecFor, coreSyntax, createMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {MarkdownCodec, MarkdownLanguage, SourceMap} from "@notnotype/nb-markdown/language";
import {Button, Input, Textarea} from "@notnotype/nb-ui/components";
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";

import {useCosmosText} from "../../text";

export type MemoryEditorMode = "wysiwyg" | "source";

const props = withDefaults(defineProps<{
    modelValue: string;
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
}>(), {
    placeholder: "",
    ariaLabel: "",
    disabled: false,
});

const emit = defineEmits<{
    "update:modelValue": [value: string];
    save: [];
}>();

const text = useCosmosText();
const viewContext = markdownViewContext();

const mode = ref<MemoryEditorMode>("wysiwyg");
const mountEl = ref<HTMLElement | null>(null);
const editorRef = shallowRef<Editor | null>(null);
const selectionTick = ref(0);
const writeError = ref(false);
const linkBarOpen = ref(false);
const linkHrefInput = ref("");

let language: MarkdownLanguage | null = null;
let codec: MarkdownCodec | null = null;
let sourceMap: SourceMap | null = null;
let lastText = props.modelValue;
let quiet = false;
let composing = false;
let dirtyDoc = false;
let writeTimer = 0;

const ALLOWED_LINK_PROTOCOLS: ReadonlyArray<string> = ["http", "https", "mailto"];

function getLanguage(): MarkdownLanguage {
    language ??= createMarkdownLanguage([coreSyntax], {frontmatter: false});
    return language;
}

function quietly(change: (tr: Transaction) => void): void {
    const editor = editorRef.value;
    if (editor === null) return;
    quiet = true;
    try {
        const tr = editor.state.tr;
        change(tr);
        tr.setMeta("addToHistory", false);
        tr.setMeta(MARKDOWN_HOST_TRANSACTION, true);
        if (tr.steps.length > 0) editor.view.dispatch(tr);
    } finally {
        quiet = false;
    }
}

function flushWysiwyg(force = false): void {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    const editor = editorRef.value;
    if (editor === null || codec === null || sourceMap === null) return;
    if (composing && !force) return;
    if (!dirtyDoc) return;
    const written = codec.write(editor.state.doc, sourceMap);
    if (!written.ok) {
        writeError.value = true;
        return;
    }
    writeError.value = false;
    dirtyDoc = false;
    if (written.text !== lastText) {
        lastText = written.text;
        emit("update:modelValue", written.text);
    }
    quietly((tr) => written.accept(tr));
}

function scheduleFlush(): void {
    if (composing) return;
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => flushWysiwyg(false), 180);
}

function reloadEditor(nextText: string): void {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    dirtyDoc = false;
    writeError.value = false;
    lastText = nextText;
    const editor = editorRef.value;
    if (editor === null || codec === null) return;
    quietly((tr) => {
        sourceMap = codec!.reload(tr, nextText);
    });
    selectionTick.value += 1;
}

function destroyEditor(): void {
    window.clearTimeout(writeTimer);
    writeTimer = 0;
    const editor = editorRef.value;
    editorRef.value = null;
    if (editor !== null) {
        editor.destroy();
    }
}

function mountEditor(): void {
    if (mountEl.value === null || editorRef.value !== null) return;
    const lang = getLanguage();
    const extensions = createMarkdownEditorExtensions({
        language: lang,
        placeholder: props.placeholder || text.t("settings.profile.editorPlaceholder"),
        host: {
            base: () => null,
            assets: null,
            chips: defaultChipEnv,
            context: viewContext,
            openLink: (href) => {
                if (isAllowedHref(href, ALLOWED_LINK_PROTOCOLS)) {
                    const opened = window.open(href, "_blank", "noopener,noreferrer");
                    if (opened !== null) opened.opener = null;
                }
            },
        },
        commentMarkerLabel: null,
        imagePaste: false,
        imageInput: false,
        stickers: false,
        frontmatter: false,
        linkProtocols: ALLOWED_LINK_PROTOCOLS,
    });

    const instance = new Editor({
        element: mountEl.value,
        extensions,
        editable: !props.disabled,
        editorProps: {
            attributes: {
                "aria-label": props.ariaLabel || text.t("settings.profile.editorTitle"),
                "data-cosmos-md-prosemirror": "",
            },
            handleDOMEvents: {
                compositionstart: () => {
                    composing = true;
                    return false;
                },
                compositionend: () => {
                    composing = false;
                    queueMicrotask(() => {
                        if (dirtyDoc) scheduleFlush();
                    });
                    return false;
                },
            },
        },
        onUpdate: () => {
            if (quiet) return;
            dirtyDoc = true;
            scheduleFlush();
            selectionTick.value += 1;
        },
        onSelectionUpdate: () => {
            selectionTick.value += 1;
        },
        onBlur: () => {
            composing = false;
            flushWysiwyg(true);
        },
    });

    const rawInstance = markRaw(instance);
    codec = codecFor(rawInstance.schema, lang);
    const loaded = codec.read(props.modelValue);
    sourceMap = loaded.map;
    lastText = props.modelValue;
    const state = EditorState.create({
        doc: loaded.doc,
        plugins: rawInstance.state.plugins,
    });
    quiet = true;
    try {
        rawInstance.view.updateState(state);
    } finally {
        quiet = false;
    }
    editorRef.value = rawInstance;
    selectionTick.value += 1;
}

onMounted(() => {
    if (mode.value === "wysiwyg") {
        mountEditor();
    }
});

onBeforeUnmount(() => {
    flushWysiwyg(true);
    destroyEditor();
});

watch(
    () => props.modelValue,
    (next) => {
        if (next === lastText) return;
        lastText = next;
        if (mode.value === "wysiwyg") {
            reloadEditor(next);
        }
    },
);

watch(
    () => props.disabled,
    (disabled) => {
        editorRef.value?.setEditable(!disabled, false);
    },
);

async function setMode(next: MemoryEditorMode): Promise<void> {
    if (mode.value === next) return;
    if (mode.value === "wysiwyg") {
        flushWysiwyg(true);
        destroyEditor();
    }
    linkBarOpen.value = false;
    mode.value = next;
    if (next === "wysiwyg") {
        await nextTick();
        mountEditor();
    }
}

function onSourceInput(value: string): void {
    lastText = value;
    emit("update:modelValue", value);
}

function onKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (mode.value === "wysiwyg") flushWysiwyg(true);
        emit("save");
    }
}

function runAction(actionId: string, args: Record<string, unknown> = {}): void {
    const editor = editorRef.value;
    if (editor === null || props.disabled) return;
    const action = markdownEditingActions[actionId];
    if (action === undefined) return;
    action.run(editor, args);
    dirtyDoc = true;
    flushWysiwyg(true);
    selectionTick.value += 1;
}

function isActionActive(actionId: string): boolean {
    void selectionTick.value;
    const editor = editorRef.value;
    if (editor === null) return false;
    const action = markdownEditingActions[actionId];
    return action?.active?.(editor) === true;
}

function isHeadingActive(level: 1 | 2 | 3): boolean {
    void selectionTick.value;
    const editor = editorRef.value;
    return editor !== null && editor.isActive("heading", {level});
}

function toggleHeading(level: 1 | 2 | 3): void {
    const editor = editorRef.value;
    if (editor === null || props.disabled) return;
    editor.chain().focus().toggleHeading({level}).run();
    dirtyDoc = true;
    flushWysiwyg(true);
    selectionTick.value += 1;
}

function toggleLinkBar(): void {
    const editor = editorRef.value;
    if (editor === null || props.disabled) return;
    if (linkBarOpen.value) {
        linkBarOpen.value = false;
        return;
    }
    const existing = editor.getAttributes("link").href;
    linkHrefInput.value = typeof existing === "string" ? existing : "https://";
    linkBarOpen.value = true;
}

function applyLink(): void {
    const editor = editorRef.value;
    if (editor === null) return;
    const href = linkHrefInput.value.trim();
    if (href === "") {
        editor.chain().focus().unsetLink().run();
    } else if (isAllowedHref(href, ALLOWED_LINK_PROTOCOLS)) {
        editor.chain().focus().setLink({href}).run();
    } else {
        return;
    }
    linkBarOpen.value = false;
    dirtyDoc = true;
    flushWysiwyg(true);
    selectionTick.value += 1;
}

function removeLink(): void {
    const editor = editorRef.value;
    if (editor === null) return;
    editor.chain().focus().unsetLink().run();
    linkBarOpen.value = false;
    dirtyDoc = true;
    flushWysiwyg(true);
    selectionTick.value += 1;
}

const canUndo = computed(() => {
    void selectionTick.value;
    return editorRef.value?.can().undo() === true;
});

const canRedo = computed(() => {
    void selectionTick.value;
    return editorRef.value?.can().redo() === true;
});

defineExpose({
    flush: () => flushWysiwyg(true),
    setMode,
});
</script>

<template>
    <div class="flex flex-col gap-2.5" data-cosmos-memory-rich-editor @keydown="onKeydown">
        <!-- 顶部极简纸墨格式工具栏 + WYSIWYG / 源码双模切换 -->
        <div class="cosmos-md-toolbar justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1" role="toolbar" :aria-label="text.t('settings.profile.toolbarLabel')">
                <template v-if="mode === 'wysiwyg'">
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isHeadingActive(1)"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolH1')"
                        data-cosmos-md-tool="h1"
                        @click="toggleHeading(1)"
                    >H1</button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isHeadingActive(2)"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolH2')"
                        data-cosmos-md-tool="h2"
                        @click="toggleHeading(2)"
                    >H2</button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isHeadingActive(3)"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolH3')"
                        data-cosmos-md-tool="h3"
                        @click="toggleHeading(3)"
                    >H3</button>

                    <span class="mx-1 h-4 w-px" style="background: var(--cosmos-line);" aria-hidden="true" />

                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('bold')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolBold')"
                        data-cosmos-md-tool="bold"
                        @click="runAction('bold')"
                    ><span class="i-lucide-bold size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('italic')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolItalic')"
                        data-cosmos-md-tool="italic"
                        @click="runAction('italic')"
                    ><span class="i-lucide-italic size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('code')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolCode')"
                        data-cosmos-md-tool="code"
                        @click="runAction('code')"
                    ><span class="i-lucide-code size-3.5" aria-hidden="true" /></button>

                    <span class="mx-1 h-4 w-px" style="background: var(--cosmos-line);" aria-hidden="true" />

                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('bullet-list')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolBulletList')"
                        data-cosmos-md-tool="bullet-list"
                        @click="runAction('bullet-list')"
                    ><span class="i-lucide-list size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('ordered-list')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolOrderedList')"
                        data-cosmos-md-tool="ordered-list"
                        @click="runAction('ordered-list')"
                    ><span class="i-lucide-list-ordered size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('blockquote')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolQuote')"
                        data-cosmos-md-tool="blockquote"
                        @click="runAction('blockquote')"
                    ><span class="i-lucide-quote size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="isActionActive('code-block')"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolCodeBlock')"
                        data-cosmos-md-tool="code-block"
                        @click="runAction('code-block')"
                    ><span class="i-lucide-square-code size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :data-active="linkBarOpen || editorRef?.isActive('link') === true"
                        :disabled="props.disabled"
                        :title="text.t('settings.profile.toolLink')"
                        data-cosmos-md-tool="link"
                        @click="toggleLinkBar"
                    ><span class="i-lucide-link size-3.5" aria-hidden="true" /></button>

                    <span class="mx-1 h-4 w-px" style="background: var(--cosmos-line);" aria-hidden="true" />

                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :disabled="props.disabled || !canUndo"
                        :title="text.t('settings.profile.toolUndo')"
                        data-cosmos-md-tool="undo"
                        @click="runAction('undo')"
                    ><span class="i-lucide-undo-2 size-3.5" aria-hidden="true" /></button>
                    <button
                        type="button"
                        class="cosmos-md-tool-btn"
                        :disabled="props.disabled || !canRedo"
                        :title="text.t('settings.profile.toolRedo')"
                        data-cosmos-md-tool="redo"
                        @click="runAction('redo')"
                    ><span class="i-lucide-redo-2 size-3.5" aria-hidden="true" /></button>
                </template>
                <span v-else class="px-2 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                    {{ text.t("settings.profile.sourceModeHint") }}
                </span>
            </div>

            <div class="cosmos-seg-tray shrink-0 !p-[3px]" style="background: var(--bg-main);" role="group" :aria-label="text.t('settings.profile.modeSwitchLabel')">
                <button
                    type="button"
                    class="cosmos-seg-option !h-[28px] !px-2.5"
                    :data-active="mode === 'wysiwyg'"
                    data-cosmos-md-mode="wysiwyg"
                    @click="void setMode('wysiwyg')"
                >
                    {{ text.t("settings.profile.modeWysiwyg") }}
                </button>
                <button
                    type="button"
                    class="cosmos-seg-option !h-[28px] !px-2.5"
                    :data-active="mode === 'source'"
                    data-cosmos-md-mode="source"
                    @click="void setMode('source')"
                >
                    {{ text.t("settings.profile.modeSource") }}
                </button>
            </div>
        </div>

        <!-- 链接编辑内联条 -->
        <form
            v-if="mode === 'wysiwyg' && linkBarOpen"
            class="cosmos-settings-well flex flex-wrap items-center gap-2 !py-2"
            data-cosmos-md-link-bar
            @submit.prevent="applyLink"
        >
            <Input
                v-model="linkHrefInput"
                class="min-w-[220px] flex-1"
                placeholder="https://example.com"
                :aria-label="text.t('settings.profile.toolLink')"
            />
            <Button size="xs" variant="primary" type="submit">{{ text.t("settings.profile.applyLink") }}</Button>
            <Button size="xs" variant="subtle" type="button" @click="removeLink">{{ text.t("settings.profile.removeLink") }}</Button>
        </form>

        <p v-if="writeError" role="alert" class="cosmos-settings-well text-[length:var(--text-xs)]" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">
            {{ text.t("settings.profile.writeError") }}
        </p>

        <!-- 所见即所得视图（Tiptap + @notnotype/nb-markdown 公开导出） -->
        <div
            v-if="mode === 'wysiwyg'"
            ref="mountEl"
            class="cosmos-md-surface cosmos-scroll nb-markdown"
            data-cosmos-profile-wysiwyg
        />

        <!-- Markdown 源码视图 -->
        <Textarea
            v-else
            :model-value="props.modelValue"
            :rows="15"
            :disabled="props.disabled"
            class="font-[family-name:var(--font-mono)] text-[length:var(--cosmos-body-sm)] leading-relaxed"
            :aria-label="props.ariaLabel || text.t('settings.profile.editorTitle')"
            data-cosmos-profile-editor
            @update:model-value="onSourceInput"
        />
    </div>
</template>
