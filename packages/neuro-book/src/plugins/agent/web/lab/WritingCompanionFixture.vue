<script setup lang="ts">
/**
 * 写作搭子的 Lab 夹具（同名组件的 .md）：造一个只实现搭子用到的那几样的宿主与归属插件（同组件测试），联系人打开流程用真的；
 * 正文里的对话是一块占位（真对话要整套宿主与服务，在 e2e 里看）。场景：`float` 两个 bot、织女有未读；`waiting` 等你处理；`dock` 停靠；
 * `collapsed` 收起成呼吸胶囊；`none` 没有联系人又没有模型；`failed` 联系人读不到；`english` 英文界面、名字很长；`narrow` 390px 宽
 * （地址栏 `vp=390x844`）。外壳是 `position: fixed`，`transform` 让舞台成为它的定位基准，浮窗就留在舞台里。
 */
import {computed, defineComponent, h, ref, shallowRef} from "vue";

import WritingCompanion from "nbook/plugins/agent/web/components/WritingCompanion.vue";
import type {OwnerContact, OwnerContactsState, SessionOwnerProvider} from "nbook/plugins/agent/shared/contracts";
import type {ActivityItem} from "nbook/plugins/agent/shared/remote";
import {createContactOpener} from "nbook/plugins/agent/web/contact-opener";
import {gatedProvider} from "nbook/plugins/agent/web/owner-providers";
import type {CompanionMode, CompanionPosition, CompanionSize} from "nbook/plugins/workbench/shared/companions";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();

const english = props.scene === "english";
const scene = props.scene;
const contacts: OwnerContact[] = scene === "none" || scene === "failed" ? [] : [
    {id: "lyra", name: english ? "Lyra the Long-Named Assistant" : "星璃", unread: 0, seenSeq: 0, last: {text: "好了", at: 5}, sessionId: "bot-lyra", unavailable: null, pinnedAt: null},
    {id: "vega", name: english ? "Vega" : "织女", unread: scene === "waiting" ? 0 : 3, seenSeq: 0, last: {text: "有新消息", at: 1}, sessionId: "bot-vega", unavailable: null, pinnedAt: null},
    ...(english ? [{id: "nova", name: "Nova from the Research Desk", unread: 120, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null, pinnedAt: null}] : []),
];
const state: OwnerContactsState = scene === "failed" ? {kind: "failed", code: "disconnected"} : {kind: "ready"};
const raw: SessionOwnerProvider = {
    contacts: shallowRef(contacts),
    state: shallowRef(state),
    reload: () => record("retry-contacts"),
    open: async (id) => ({ok: true, sessionId: `bot-${id}`}),
    seen: () => undefined,
};
const providers = [{plugin: "nbook.bots", provider: gatedProvider({published: true, implementation: () => raw})}];
const activity: ActivityItem[] = scene === "waiting" ? [{id: "bot-vega", state: "waiting", root: "bot-vega"}] : [];
const sessionId = ref<string | null>(contacts.length > 0 ? `bot-${contacts[0]!.id}` : null);
const owner = computed(() => (sessionId.value === null ? null : {plugin: "nbook.bots", id: sessionId.value.slice(4)}));
const opened = ref(0);
const host = {
    sessionId,
    owner,
    shownSeq: ref(0),
    opened,
    open: async (id: string) => {
        opened.value += 1;
        sessionId.value = id;
    },
    detach: () => {
        sessionId.value = null;
    },
    act: () => undefined,
};
const hasModel = scene !== "none";
const opener = createContactOpener({host, providers: () => providers, activity: () => activity, hasModel: () => hasModel});

const Conversation = defineComponent({
    props: {escape: {type: Function, default: null}},
    setup(_, {expose}) {
        expose({focusComposer: () => undefined, insertIntoComposer: () => true});
        return () => h("p", {class: "p-4 text-sm text-[var(--text-muted)]"}, "这里是当前 bot 的主对话（Lab 里是占位，真对话见 e2e）。");
    },
});

const mode = ref<CompanionMode>(scene === "dock" ? "dock" : scene === "collapsed" ? "collapsed" : "float");
const position = ref<CompanionPosition | null>(null);
const size = ref<CompanionSize | null>(null);
</script>

<template>
    <!-- 收起时外壳缩在右下角外一点、看不见；真实页面里它相对视口固定，不撑出滚动，这里的替身视口要自己裁。 -->
    <div class="h-full w-full" :class="{'overflow-hidden': scene === 'collapsed'}" style="transform: translateZ(0)">
        <WritingCompanion
            :conversation="({} as never)"
            :conversation-view="Conversation"
            :host="(host as never)"
            :opener="opener"
            :providers="providers"
            :has-model="hasModel"
            :model-connect="{position: () => null, panelAt: () => null, open: () => record('connect'), finish: () => undefined, leave: () => undefined}"
            :reveal="async () => true"
            :report="() => undefined"
            :notify="() => undefined"
            :mode="mode"
            :position="position"
            :size="size"
            :top-inset="0"
            @update:mode="(next: CompanionMode) => (mode = next)"
            @update:position="(next: CompanionPosition) => (position = next)"
            @update:size="(next: CompanionSize) => (size = next)"
        />
    </div>
</template>
