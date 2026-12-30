/**
 * “会话”容器里两个名单的搜索与按钮放在哪（docs/specs/agent/conversation.md 输出 82）：面板头只写这个视图的标题时放进它的右端；
 * 几个视图叠成标签时头里没有位置，交回 null，名单在自己顶上画一行。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

export function listToolsTarget(context: ViewContext): ComputedRef<HTMLElement | null> {
    const head = viewHeadOf(context);
    return computed(() => {
        const end = head?.slots.value?.end;
        return end instanceof HTMLElement ? end : null;
    });
}
