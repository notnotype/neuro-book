/**
 * 写作台编辑器的按键扩展（行为合同：`docs/specs/site/novels.md` 输出 26b）。
 *
 * 粗体、斜体、删除线、行内代码的快捷键（`Ctrl/⌘+B`、`I`、`Shift+S`、`E`）与标题级别（`Ctrl/⌘+Alt+0` 到 `3`）Tiptap 的标记与节点
 * 扩展自带，这里不重复；这个扩展补的是它们没有的：`Ctrl/⌘+K`（链接卡）、`Ctrl/⌘+Alt+M`（批注卡），以及斜杠菜单与卡片
 * 打开时的上下键、Enter、Tab、Escape。
 *
 * 为什么是扩展加注册表：这些按键必须赶在编辑器自己的 Enter（拆段）之前处理，所以扩展在宿主建编辑器时就放进扩展表，
 * 优先级高于缺省；而卡片与菜单的状态在工具条那一侧、编辑器建好之后才有，所以按键只经注册表转给它（`setStudioKeyHandlers`）。
 * 没人注册时这些按键什么都不做，不吞。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {Plugin, PluginKey} from "@tiptap/pm/state";

import {isImeKeydown} from "./editor-model";

export interface StudioKeyHandlers {
    /** `Ctrl/⌘+Alt+M`：新建或打开批注卡。 */
    comment(): void;
    /** `Ctrl/⌘+K`：打开链接卡。 */
    link(): void;
    /** 在编辑器自己处理之前看一眼按键，返回 true 表示已处理（斜杠菜单的上下与确认、卡片的 Escape）。 */
    intercept(event: KeyboardEvent): boolean;
}

const registry = new WeakMap<Editor, StudioKeyHandlers>();

/** 登记这个编辑器的按键处理；每个编辑器只有一份，后登记的顶替先登记的。 */
export function setStudioKeyHandlers(editor: Editor, handlers: StudioKeyHandlers): void {
    registry.set(editor, handlers);
}

/**
 * 撤销登记，但只撤自己登记的那一份。同一个编辑器可能先后（甚至同时）被两个工具条实例接管：壳在桌面与手机之间切换时，
 * 新实例的登记与旧实例的清理谁先谁后取决于 Vue 的补丁顺序；无条件撤销会把刚登记的新实例也撤掉，Ctrl+K 与斜杠菜单的键从此失灵。
 */
export function clearStudioKeyHandlers(editor: Editor, handlers: StudioKeyHandlers): void {
    if (registry.get(editor) === handlers) registry.delete(editor);
}

export const StudioEditorKeys = Extension.create({
    name: "studioEditorKeys",
    // 高于缺省的 100：比核心语法的 Enter 先看到按键。
    priority: 1000,
    addKeyboardShortcuts() {
        const editor = this.editor;
        const call = (run: (handlers: StudioKeyHandlers) => void): boolean => {
            const handlers = registry.get(editor);
            if (handlers === undefined) return false;
            run(handlers);
            return true;
        };
        return {
            "Mod-k": () => call((handlers) => handlers.link()),
            "Mod-Alt-m": () => call((handlers) => handlers.comment()),
        };
    },
    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                key: new PluginKey("studioEditorKeys"),
                props: {
                    handleKeyDown: (view, event) => {
                        // 组字中的按键归输入法（Enter 确认候选词、Escape 取消）。
                        if (view.composing || isImeKeydown(event)) return false;
                        return registry.get(editor)?.intercept(event) ?? false;
                    },
                },
            }),
        ];
    },
});
