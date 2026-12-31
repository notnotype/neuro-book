/** 选区菜单什么时候在（docs/specs/workbench/markdown-editing.md 输出 6 到 8）。菜单怎么画归 `MarkdownSelectionMenu.vue`。 */

import type {Editor} from "@tiptap/core";
import {NodeSelection} from "@tiptap/pm/state";
import {computed, onBeforeUnmount, ref, watch} from "vue";
import type {ComputedRef} from "vue";

import type {EditorEditing} from "nbook/plugins/editor/shared/contracts";

export interface SelectionMenuSource {
    readonly editor: Editor | null;
    readonly scroller: HTMLElement | null;
    readonly editing: EditorEditing;
    readonly readonly: boolean;
    /** 换文档时变：恢复出来的选区不算刚选的（输出 7）。 */
    readonly binding: string | null;
}

/** 单独按下的修饰键：真实键盘按 Alt+F10 时先来一个 Alt。 */
const MODIFIERS: ReadonlySet<string> = new Set(["Alt", "Control", "Meta", "Shift"]);

/** 在 `setup` 里调用。`suspended`：别的弹层（注音的输入框、写批注）开着时不显示。 */
export function useSelectionMenu(props: SelectionMenuSource, suspended: () => boolean): {readonly visible: ComputedRef<boolean>; readonly resume: () => void; readonly dismiss: () => void; readonly recheck: () => void} {
    /**
     * 这些状态只由指针、键盘与编辑器事件推进，不写 ProseMirror 插件视图：换文档时 `plugins` 数组换了，插件视图会全部重建
     * （`MarkdownControl.md`）。`settled` 是“用户选完了”：按下指针或按键时为假，松开时为真，所以拖选中不出现。
     */
    const settled = ref(false);
    const dismissed = ref(false);
    const composing = ref(false);
    const focused = ref(false);
    const selectionTick = ref(0);

    const onPointerDown = (event: Event): void => {
        settled.value = false;
        // 点批注的小符号是要看批注：它不动选区，菜单不能跟着又出来。
        dismissed.value = event.target instanceof Element && event.target.closest("[data-comment-marker]") !== null;
    };
    const onPointerUp = (): void => {
        settled.value = true;
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            // 菜单开着时这次 Escape 只收它：不再往外冒，禅模式不会跟着退出。
            if (visible.value) event.stopPropagation();
            dismissed.value = true;
            return;
        }
        // Ctrl、⌘ 的组合键不是打字：加粗以后菜单接着用，Ctrl+J 时菜单要留到改写框接手，先收了就只能另起一块。真的删掉了字时选区已空，自会收起。
        // Alt+F10 是进菜单，同样留着；只按下修饰键不算打字。
        if (MODIFIERS.has(event.key) || event.ctrlKey || event.metaKey || (event.altKey && event.key === "F10")) return;
        settled.value = false;
    };
    const onKeyUp = (): void => {
        settled.value = true;
    };
    const onCompositionStart = (): void => {
        composing.value = true;
    };
    const onCompositionEnd = (): void => {
        composing.value = false;
    };
    // 文档变化本身不收起：点菜单里的粗体也改文档，选区还在，菜单要留着接着用。打字时选区已经没了，由“选区非空”这一条收起。
    const onTransaction = ({transaction}: {transaction: {selectionSet: boolean}}): void => {
        selectionTick.value += 1;
        if (transaction.selectionSet) dismissed.value = false;
    };
    const onFocus = (): void => {
        focused.value = true;
    };
    const onBlur = (): void => {
        focused.value = false;
    };

    function attach(editor: Editor, scroller: HTMLElement): () => void {
        scroller.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("pointerup", onPointerUp, true);
        scroller.addEventListener("keydown", onKeyDown, true);
        scroller.addEventListener("keyup", onKeyUp, true);
        scroller.addEventListener("compositionstart", onCompositionStart, true);
        scroller.addEventListener("compositionend", onCompositionEnd, true);
        editor.on("transaction", onTransaction);
        editor.on("focus", onFocus);
        editor.on("blur", onBlur);
        focused.value = editor.isFocused;
        return () => {
            scroller.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("pointerup", onPointerUp, true);
            scroller.removeEventListener("keydown", onKeyDown, true);
            scroller.removeEventListener("keyup", onKeyUp, true);
            scroller.removeEventListener("compositionstart", onCompositionStart, true);
            scroller.removeEventListener("compositionend", onCompositionEnd, true);
            editor.off("transaction", onTransaction);
            editor.off("focus", onFocus);
            editor.off("blur", onBlur);
        };
    }

    let detach: (() => void) | null = null;
    watch(() => [props.editor, props.scroller] as const, ([editor, scroller]) => {
        detach?.();
        detach = editor !== null && scroller !== null ? attach(editor, scroller) : null;
    }, {immediate: true});
    onBeforeUnmount(() => detach?.());

    // 换文档：恢复出来的选区不算刚选的。
    watch(() => props.binding, () => {
        settled.value = false;
        dismissed.value = false;
        selectionTick.value += 1;
    });

    const visible = computed(() => {
        void selectionTick.value;
        const editor = props.editor;
        if (editor === null || props.readonly || suspended()) return false;
        if (!settled.value || dismissed.value || composing.value) return false;
        // 焦点在菜单自己的色板、下拉上时也算（它们传送到 body；按钮按下不夺焦，键盘走进来的焦点在这一行自己身上）。
        const inMenu = document.activeElement?.closest("[data-markdown-menu-layer]") != null;
        if (!focused.value && !inMenu) return false;
        // 节点选区是块菜单选中的一整块，不是用户选的文字。
        const {selection} = editor.state;
        return !selection.empty && !(selection instanceof NodeSelection) && props.editing.enabled("bold");
    });

    return {
        visible,
        /** 从改写框退回来：选区还是原来那段，不用重新选一遍菜单就在。 */
        resume: () => {
            settled.value = true;
            dismissed.value = false;
        },
        /** 这段选区的事办完了（批注存下了）：收起，重新选才再出来。 */
        dismiss: () => {
            dismissed.value = true;
        },
        /** 焦点在菜单里挪动了：浏览器先移走再落下，等它落下再看还在不在菜单里。 */
        recheck: () => {
            queueMicrotask(() => {
                selectionTick.value += 1;
            });
        },
    };
}
