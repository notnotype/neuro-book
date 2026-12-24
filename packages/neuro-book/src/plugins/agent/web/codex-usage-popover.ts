/** 把额度弹层接成输入框工具栏的弹层组件（nb-agent-ui 的 `ToolbarPopoverProps`）。 */

import type {ToolbarPopoverProps} from "@notnotype/nb-agent-ui";
import {defineComponent, h, markRaw} from "vue";
import type {Component, PropType} from "vue";

import type {CodexStatus} from "./codex-status";

/** `popover` 是 `CodexUsagePopover.vue`：本文件由 `bun test` 导入，不直接引 `.vue`。 */
export function codexUsagePopover(popover: Component, codex: CodexStatus, formatTime: (at: number) => string): Component<ToolbarPopoverProps> {
    return markRaw(defineComponent({
        name: "CodexUsageToolbarPopover",
        inheritAttrs: false,
        props: {close: {type: Function as PropType<ToolbarPopoverProps["close"]>, required: true}},
        setup: (props) => () => h(popover, {
            overview: codex.overview.value,
            loading: codex.loading.value,
            formatTime,
            onRefresh: () => void codex.load(),
            // Esc 时焦点回输入框；焦点离开弹层时已在别处，不抢。
            onClose: (reason: "escape" | "blur") => props.close({restoreFocus: reason === "escape"}),
        }),
    }));
}
