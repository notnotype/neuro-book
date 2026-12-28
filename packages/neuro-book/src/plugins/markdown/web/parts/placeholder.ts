/**
 * 空白文档首行占位与留白点击聚焦（`MarkdownControl` 用）：
 * - 调用方未显式覆写 `placeholder` 时，按文档类型与本章细纲状态给出柔和占位文案，随语言与细纲变化自动刷新装饰（不进撤销历史）；
 * - 点击稿纸留白或滚动容器空白处时直接聚焦编辑器，排除原生滚动条区域以免干扰拖拽。
 */

import type {Editor} from "@tiptap/core";
import {Selection} from "@tiptap/pm/state";
import {computed, inject, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../locales/zh-CN.json";
import {useInlineChapter} from "../components/menus/inline-ai/chapter";
import {markdownInlineAiKey} from "./inline-ai";

const CHAPTER_ADDRESS_PREFIX = "project://manuscripts.binder/";

export function isChapterAddress(address: string | null | undefined): boolean {
    return typeof address === "string" && address.startsWith(CHAPTER_ADDRESS_PREFIX);
}

export function useMarkdownPlaceholder(options: {
    readonly override: () => string | undefined;
    readonly address: () => string | null;
    readonly visible: () => boolean;
    readonly editor: ShallowRef<Editor | null>;
    readonly version: Readonly<Ref<number>>;
}): ComputedRef<string> {
    const pluginText = usePluginText<typeof zhCN>("nbook.markdown");
    const inlineAi = inject(markdownInlineAiKey, null);
    const isChapter = computed(() => isChapterAddress(options.address()));
    const isEmpty = computed(() => {
        void options.version.value;
        const current = options.editor.value;
        return options.address() !== null && current !== null && !current.isDestroyed && current.isEmpty;
    });
    // 仅在可见的空白章节且调用方未覆写时订阅本章细纲，对非空正文与普通文档零额外订阅成本。
    const outlineAddress = computed(() => (options.override() === undefined && options.visible() && isChapter.value && isEmpty.value ? options.address() : null));
    const chapter = useInlineChapter(inlineAi, outlineAddress);
    const hasOutline = computed(() => (chapter.value?.beats.value.length ?? 0) > 0);
    const resolved = computed(() => {
        const custom = options.override();
        if (custom !== undefined) return custom;
        if (isChapter.value) {
            return pluginText(hasOutline.value ? "editor.placeholderChapterWithOutline" : "editor.placeholderChapter");
        }
        return pluginText("editor.placeholder");
    });
    watch(resolved, () => {
        const current = options.editor.value;
        if (current !== null && !current.isDestroyed) current.view.dispatch(current.state.tr.setMeta("addToHistory", false));
    });
    return resolved;
}

/** 点击稿纸留白或滚动容器空白处时把光标放进正文首尾并聚焦，不干扰内部交互元件与原生滚动条。 */
export function focusEditorFromBlankArea(event: MouseEvent, targets: {readonly editor: Editor | null; readonly readonly: boolean; readonly scroller: HTMLElement | null; readonly paper: HTMLElement | null; readonly proseHost: HTMLElement | null}): void {
    const {editor, readonly, scroller, paper, proseHost} = targets;
    if (event.button !== 0 || readonly || editor === null || editor.isDestroyed) return;
    if (event.target !== scroller && event.target !== paper) return;
    if (event.target === scroller && scroller !== null) {
        const rect = scroller.getBoundingClientRect();
        if (event.clientX >= rect.left + scroller.clientWidth || event.clientY >= rect.top + scroller.clientHeight) return;
    }
    event.preventDefault();
    const doc = editor.state.doc;
    const proseTop = proseHost?.getBoundingClientRect().top;
    const target = proseTop !== undefined && event.clientY < proseTop ? Selection.atStart(doc) : Selection.atEnd(doc);
    if (editor.state.selection.from !== target.from || editor.state.selection.to !== target.to) {
        editor.view.dispatch(editor.state.tr.setSelection(target));
    }
    editor.view.focus();
}
