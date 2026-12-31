/**
 * 空白文档首行占位与留白点击聚焦（`MarkdownControl` 用）：
 * - 调用方未显式覆写 `placeholder` 时，按文档类型与本章细纲状态给出柔和占位文案，随语言与细纲变化自动刷新装饰（不进撤销历史）；
 * - 点击稿纸留白或滚动容器空白处时直接聚焦编辑器，排除原生滚动条区域以免干扰拖拽。
 */

import type {Editor} from "@tiptap/core";
import {Selection, TextSelection} from "@tiptap/pm/state";
import type {EditorView} from "@tiptap/pm/view";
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

const clampTo = (value: number, from: number, to: number): number => Math.min(to - 1, Math.max(from + 1, value));

/**
 * 页边的一个点在正文里对着哪个位置：横纵坐标收进指针这一行所在的文字块自己的盒子（引用、提示块、表格里的文字比整列窄，按整列收会
 * 落到块外）；表格按单元格认行，取这一行横向最近的那一格。这一行没有文字块（段间的空当）时按整列收。
 */
function positionBeside(view: EditorView, column: DOMRect, x: number, y: number): number | null {
    let best: {readonly rect: DOMRect; readonly distance: number} | null = null;
    const consider = (element: HTMLElement): void => {
        const row = (element.closest("td, th") ?? element).getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        if (rect.height === 0 || y < row.top || y > row.bottom) return;
        const distance = Math.max(rect.left - x, x - rect.right, 0);
        if (best === null || distance < best.distance) best = {rect, distance};
    };
    view.state.doc.forEach((node, offset) => {
        const element = view.nodeDOM(offset);
        if (!(element instanceof HTMLElement)) return;
        const outer = element.getBoundingClientRect();
        if (y < outer.top || y > outer.bottom) return;
        if (node.isTextblock) consider(element);
        else node.descendants((child, pos) => {
            if (!child.isTextblock) return true;
            const inner = view.nodeDOM(offset + 1 + pos);
            if (inner instanceof HTMLElement) consider(inner);
            return false;
        });
    });
    const found = best as {readonly rect: DOMRect} | null;
    const rect = found?.rect ?? column;
    return view.posAtCoords({left: clampTo(x, rect.left, rect.right), top: found === null ? y : clampTo(y, rect.top, rect.bottom)})?.pos ?? null;
}

/**
 * 点在正文旁边：光标放到这一行离指针近的那一头并聚焦；`extend` 为真（Shift）时从原来的选区起点扩到那里。交回选区起点，拖选从它
 * 接着扩；指针不在正文的高度范围里时什么都不做，交回 null。
 */
export function selectBeside(editor: Editor, proseHost: HTMLElement | null, x: number, y: number, extend: boolean): number | null {
    const column = proseHost?.getBoundingClientRect();
    if (column === undefined || column.height === 0 || y < column.top || y > column.bottom) return null;
    const head = positionBeside(editor.view, column, x, y);
    if (head === null) return null;
    const {doc, selection} = editor.state;
    const anchor = extend ? selection.anchor : head;
    select(editor, extend ? TextSelection.between(doc.resolve(anchor), doc.resolve(head)) : Selection.near(doc.resolve(head)));
    editor.view.focus();
    return anchor;
}

function select(editor: Editor, selection: Selection): void {
    if (!editor.state.selection.eq(selection)) editor.view.dispatch(editor.state.tr.setSelection(selection));
}

/**
 * 点稿纸留白或滚动容器空白处时聚焦编辑器，不干扰内部交互元件与原生滚动条。点在正文旁边的页边：光标放到指针这一行离它最近的
 * 那一头，Shift 扩选，按住拖就从那里选字；点在正文上方、下方：放到整篇开头、末尾。
 */
export function focusEditorFromBlankArea(event: MouseEvent, targets: {readonly editor: Editor | null; readonly readonly: boolean; readonly scroller: HTMLElement | null; readonly paper: HTMLElement | null; readonly proseHost: HTMLElement | null}): void {
    const {editor, readonly, scroller, paper, proseHost} = targets;
    if (event.button !== 0 || readonly || editor === null || editor.isDestroyed) return;
    if (event.target !== scroller && event.target !== paper) return;
    if (event.target === scroller && scroller !== null) {
        const rect = scroller.getBoundingClientRect();
        if (event.clientX >= rect.left + scroller.clientWidth || event.clientY >= rect.top + scroller.clientHeight) return;
    }
    event.preventDefault();
    const anchor = selectBeside(editor, proseHost, event.clientX, event.clientY, event.shiftKey);
    if (anchor === null) {
        const top = proseHost?.getBoundingClientRect().top;
        const doc = editor.state.doc;
        select(editor, top !== undefined && event.clientY < top ? Selection.atStart(doc) : Selection.atEnd(doc));
        editor.view.focus();
        return;
    }
    // 上面已经 `preventDefault`，浏览器不会替我们拖选。
    const drag = (move: MouseEvent): void => {
        if (move.buttons === 0 || editor.isDestroyed) return stop();
        const column = proseHost?.getBoundingClientRect();
        const head = column === undefined ? null : positionBeside(editor.view, column, move.clientX, move.clientY);
        if (head !== null) select(editor, TextSelection.between(editor.state.doc.resolve(anchor), editor.state.doc.resolve(head)));
    };
    const stop = (): void => {
        window.removeEventListener("mousemove", drag);
        window.removeEventListener("mouseup", stop);
    };
    window.addEventListener("mousemove", drag);
    window.addEventListener("mouseup", stop);
}
