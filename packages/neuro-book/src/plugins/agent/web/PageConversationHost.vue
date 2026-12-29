<script setup lang="ts">
/**
 * 编辑区整页对话（`position === "page"`，docs/specs/agent/conversation.md 输出 79）：在还没有模型且没有打开会话时，
 * 或从已开会话的故障眉区点“接上模型”时，与右栏、写作浮窗、书房看板娘统一盖上同一套 `ContactCover` + `ModelDoor` + `ConnectPanel`，
 * 底层 `ConversationHost` 保持挂载并置为 `inert` 淡出，避免整页同时冒出空欢迎页与输入框两处重复的引导按钮。
 */
import {computed, nextTick, ref, watch} from "vue";
import type {Component} from "vue";

import type {ViewHead} from "nbook/plugins/workbench/shared/contracts";

import type {SessionOwnerProvider} from "../shared/contracts";
import ContactCover from "./components/ContactCover.vue";
import type {ContactCoverState} from "./components/ContactCover.vue";
import {contactKey} from "./contact-opener";
import ConversationHost from "./ConversationHost.vue";
import {noModelDoorOf, type ModelConnect} from "./model-gate";
import type {SessionHost} from "./session-host";

const props = withDefaults(defineProps<{
    conversation: Omit<InstanceType<typeof ConversationHost>["$props"], "head">;
    conversationView?: Component;
    head?: ViewHead | null;
    host: SessionHost;
    providers: readonly {readonly plugin: string; readonly provider: SessionOwnerProvider}[];
    hasModel: boolean | null;
    modelConnect: ModelConnect;
    connectPosition: string;
}>(), {
    conversationView: () => ConversationHost,
});

const firstContact = computed(() => {
    for (const {plugin, provider} of props.providers) {
        const first = provider.contacts.value[0];
        if (first !== undefined) return {key: contactKey({plugin, id: first.id}), name: first.name, avatar: first.avatar};
    }
    return null;
});

const cover = computed((): ContactCoverState | null => {
    if (props.modelConnect.panelAt(props.connectPosition) !== null) return noModelDoorOf(firstContact.value);
    if (props.hasModel === false && props.host.sessionId.value === null) return noModelDoorOf(firstContact.value);
    return null;
});

const conversationRef = ref<InstanceType<typeof ConversationHost> | null>(null);
let openedConnectHere = false;

function openConnect(): void {
    openedConnectHere = true;
    props.modelConnect.open(props.connectPosition);
}

function leaveConnect(): void {
    openedConnectHere = false;
    props.modelConnect.leave();
}

watch(cover, (now, was) => {
    if (was !== null && now === null && openedConnectHere) {
        openedConnectHere = false;
        void nextTick(() => conversationRef.value?.focusComposer());
    }
});

defineExpose({
    focusComposer: (): void => conversationRef.value?.focusComposer(),
    composerReady: (): boolean => cover.value === null && conversationRef.value !== null,
    insertIntoComposer: (text: string): boolean => cover.value === null && (conversationRef.value?.insertIntoComposer(text) ?? false),
});
</script>

<template>
    <div class="relative flex h-full min-h-0 w-full flex-col bg-[var(--panel-surface)]" data-page-conversation-host>
        <div
            class="page-conversation-host__conversation flex h-full min-h-0 w-full flex-col"
            :class="{'page-conversation-host__conversation--covered': cover !== null}"
            :inert="cover !== null"
        >
            <component :is="props.conversationView" ref="conversationRef" v-bind="props.conversation" :head="props.head ?? null" />
        </div>
        <Transition name="contact-cover-fade">
            <ContactCover
                v-if="cover !== null"
                :cover="cover"
                :connect-panel="props.modelConnect.panelAt(props.connectPosition)"
                @connect="openConnect"
                @leave-connect="leaveConnect"
            />
        </Transition>
    </div>
</template>

<style scoped>
.page-conversation-host__conversation {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.page-conversation-host__conversation--covered {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}
</style>
