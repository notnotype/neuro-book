/** 换掉整章的稿收下以后、新的正文读进来之前，先不让字进编辑器：那几个字没有地方放（docs/specs/workbench/inline-ai.md 的“整章的稿”）。 */

import type {Editor} from "@tiptap/core";

/** 正文一直没来也不能一直不让写。 */
const HOLD_MS = 3000;

/** 到正文换了、或调用返回的函数为止，不收键入；带修饰键的快捷键照旧。 */
export function holdTyping(editor: Editor): () => void {
    const {dom} = editor.view;
    const stop = (event: Event): void => {
        if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey || (event.key.length > 1 && !["Enter", "Backspace", "Delete", "Tab"].includes(event.key)))) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    const release = (): void => {
        clearTimeout(timer);
        for (const type of ["keydown", "beforeinput", "paste", "drop"]) dom.removeEventListener(type, stop, true);
        editor.off("update", release);
        editor.off("destroy", release);
    };
    const timer = setTimeout(release, HOLD_MS);
    for (const type of ["keydown", "beforeinput", "paste", "drop"]) dom.addEventListener(type, stop, true);
    editor.on("update", release);
    editor.on("destroy", release);
    return release;
}
