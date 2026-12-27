/** 把额度弹层接成输入框工具栏的弹层组件（nb-agent-ui 的 `ToolbarPopoverProps`）。 */

import type {ToolbarPopoverProps} from "@notnotype/nb-agent-ui";
import {defineComponent, h, markRaw} from "vue";
import type {Component, PropType} from "vue";

import type {ExternalRuntime} from "../shared/external-chats";
import type {CodexStatus} from "./codex-status";

/** `popover` 是 `CodexUsagePopover.vue`：本文件由 `bun test` 导入，不直接引 `.vue`。 */
export function codexUsagePopover(
    popover: Component,
    codex: CodexStatus | (() => CodexStatus),
    formatTime: (at: number) => string,
    runtime: ExternalRuntime | (() => ExternalRuntime) = "codex",
): Component<ToolbarPopoverProps> {
    const statusOf = typeof codex === "function" ? codex : () => codex;
    const runtimeOf = typeof runtime === "function" ? runtime : () => runtime;
    return markRaw(defineComponent({
        name: "CodexUsageToolbarPopover",
        inheritAttrs: false,
        props: {close: {type: Function as PropType<ToolbarPopoverProps["close"]>, required: true}},
        setup: (props) => () => {
            const current = statusOf();
            return h(popover, {
                runtime: runtimeOf(),
                overview: current.overview.value,
                loading: current.loading.value,
                unreachable: current.unreachable.value,
                formatTime,
                onRefresh: () => void current.load(),
                // Esc 时焦点回输入框；焦点离开弹层时已在别处，不抢。
                onClose: (reason: "escape" | "blur") => props.close({restoreFocus: reason === "escape"}),
            });
        },
    }));
}
