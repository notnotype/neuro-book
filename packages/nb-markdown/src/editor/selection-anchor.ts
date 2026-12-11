/** 跟着选区走的浮层锚点：给 nb-ui 的 `AnchoredPopover`、`SuggestionMenu`、`Popover` 这类收虚拟锚点的组件。 */

import type {PopoverReference} from "@notnotype/nb-ui/components";
import {posToDOMRect} from "@tiptap/core";
import type {Editor} from "@tiptap/core";

/**
 * 当前选区（折叠时是光标）的矩形，每次定位时现量，选区变化与正文滚动都跟得上。`contextElement` 是正文的滚动容器，定位库按它
 * 知道该听哪些滚动；`adjust` 在量到之后改矩形（避开盖住正文底部的工具条、软键盘），同样每次定位时调。
 */
export function createSelectionAnchor(editor: Editor, contextElement: Element | null = null, adjust?: (rect: DOMRect) => DOMRect): PopoverReference {
    return {
        getBoundingClientRect: () => {
            const {from, to} = editor.state.selection;
            const rect = posToDOMRect(editor.view, from, to);
            return adjust === undefined ? rect : adjust(rect);
        },
        ...(contextElement === null ? {} : {contextElement}),
    };
}
