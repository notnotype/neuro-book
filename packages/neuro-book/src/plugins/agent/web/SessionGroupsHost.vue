<script setup lang="ts">
/**
 * “普通会话”视图（docs/specs/agent/conversation.md 输出 82）：不归哪个 Bot 的会话。归 Bot 的在它上面的“Bot 对话”里，服务端列的时候就没有给，
 * 这里不再筛一遍。选中与新建都落在消息视图里（`opened`）。
 */
import {ref, watch} from "vue";
import type {ShallowRef} from "vue";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

import {listToolsTarget} from "./list-tools-target";
import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";
import SessionPanelHost from "./SessionPanelHost.vue";

const props = defineProps<{
    context: ViewContext;
    host: SessionHost;
    list: SessionListStore;
    pickProfile: () => Promise<string | null | undefined>;
    /** 命令“搜索会话”每来一次加一：视图挂着或挂上时打开并聚焦搜索框。 */
    searchRequest: ShallowRef<number>;
    /** 选了会话或新建了：把消息视图带到前面、焦点给输入框；新建时带新建之前的会话 id（见 SessionPanelHost 的 `opened`）。 */
    opened: (created: {readonly from: string | null} | null) => void;
}>();

const toolsTarget = listToolsTarget(props.context);

// 视图这时才挂上的话挂上时给（`handled` 记着取过的那一次）。
const panel = ref<InstanceType<typeof SessionPanelHost> | null>(null);
let handled = 0;
watch([() => props.searchRequest.value, panel] as const, ([request, mounted]) => {
    if (request === handled || mounted === null) return;
    handled = request;
    mounted.focusSearch();
}, {immediate: true, flush: "post"});
</script>

<template>
    <div class="h-full w-full" data-session-groups>
        <SessionPanelHost ref="panel" :tools-target="toolsTarget" :store="props.list" :host="props.host" :pick-profile="props.pickProfile" @opened="props.opened" />
    </div>
</template>
