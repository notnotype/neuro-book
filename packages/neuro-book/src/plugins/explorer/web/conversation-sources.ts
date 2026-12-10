/**
 * `explorer.conversation-source` 的接收方：记下已交付的来源，会话视图只用其中一个（按插件 id 排在前面的）。交付与撤回换掉
 * `current`，读它的 `computed` 跟着重算。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef} from "@vue/reactivity";

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {ExplorerConversationSource} from "../shared/contracts";

export interface ConversationSources {
    readonly current: ComputedRef<ExplorerConversationSource | null>;
    receiver(): ContributionReceiver<unknown, ExplorerConversationSource>;
}

export function createConversationSources(): ConversationSources {
    type Handle = ContributionHandle<unknown, ExplorerConversationSource>;
    const handles = shallowRef<readonly Handle[]>([]);
    return {
        current: computed(() => {
            // 入口开始停止时句柄先失去 `published`、撤回稍后才到，这段时间不再用它。
            const handle = handles.value.find((candidate) => candidate.published);
            return handle === undefined ? null : handle.implementation();
        }),
        receiver: () => ({
            published: (handle) => {
                handles.value = [...handles.value, handle].sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0));
            },
            revoke: (handle) => {
                handles.value = handles.value.filter((candidate) => candidate !== handle);
            },
        }),
    };
}
