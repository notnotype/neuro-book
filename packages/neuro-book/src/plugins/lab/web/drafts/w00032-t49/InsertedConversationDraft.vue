<script setup lang="ts">
/**
 * w00032 t49 第 1 轮的场景：真实的轮次组件（AgentConversationTurn）按对话视图的内容列排好，在轮与轮之间、或一轮被拆开的
 * 两组之间插入候选的那一行（InsertedEntryDraft）。只是静态稿：拆组是手工按样本切的，产品里由分轮规则来切。
 */
import {AgentConversationTurn} from "@notnotype/nb-agent-ui/lab";
import type {MessageView} from "@notnotype/nb-agent-ui";
import {computed} from "vue";

import {conversationContext} from "../../fixtures/nb-agent-ui/data";
import {labAgentRegistry, labAgentServices, provideLabAgentHost} from "../../fixtures/nb-agent-ui/host";
import InsertedEntryDraft from "./InsertedEntryDraft.vue";
import {bare, englishEntries, firstTurn, nextTurn, note, receipt, secondAfter, secondBefore, secondTurn, stats, type DraftEntry} from "./samples";

const props = defineProps<{
    variant: "line" | "card";
    /** between：两轮之间插了两条；split：运行中进来的回执把一轮拆成两组；empty：空对话里只有它；several：连着几条（含长的、空正文的）；english：英文标题与正文。 */
    scenario: "between" | "split" | "empty" | "several" | "english";
    /** 预先展开长的那条。 */
    openLong?: boolean;
}>();

provideLabAgentHost();
const registry = labAgentRegistry();
const services = labAgentServices();
const ctx = conversationContext();

type Item = {readonly kind: "turn"; readonly key: string; readonly messages: MessageView[]} | {readonly kind: "entries"; readonly key: string; readonly entries: DraftEntry[]};

const items = computed((): Item[] => {
    switch (props.scenario) {
        case "between":
            return [{kind: "turn", key: "t1", messages: firstTurn}, {kind: "turn", key: "t2", messages: secondTurn}, {kind: "entries", key: "e", entries: [note, stats]}, {kind: "turn", key: "t3", messages: nextTurn}];
        case "split":
            return [{kind: "turn", key: "t1", messages: firstTurn}, {kind: "turn", key: "t2a", messages: secondBefore}, {kind: "entries", key: "e", entries: [receipt]}, {kind: "turn", key: "t2b", messages: secondAfter}];
        case "empty":
            return [{kind: "entries", key: "e", entries: [stats]}];
        case "several":
            return [{kind: "turn", key: "t2", messages: secondTurn}, {kind: "entries", key: "e", entries: [note, stats, bare]}, {kind: "turn", key: "t3", messages: nextTurn}];
        case "english":
            return [{kind: "entries", key: "e", entries: englishEntries}];
    }
});
const lastTurn = computed(() => items.value.map((item) => item.key).filter((_key, index) => items.value[index]!.kind === "turn").at(-1));
</script>

<template>
    <div class="icd">
        <div class="icd__content">
            <template v-for="(item, index) in items" :key="item.key">
                <AgentConversationTurn
                    v-if="item.kind === 'turn'"
                    :messages="item.messages"
                    :ctx="ctx"
                    :services="services"
                    :registry="registry"
                    :latest="item.key === lastTurn"
                    :first="index === 0"
                />
                <div v-else class="icd__entries">
                    <InsertedEntryDraft
                        v-for="entry in item.entries"
                        :key="entry.id"
                        :entry="entry"
                        :variant="props.variant"
                        :services="services"
                        :english="props.scenario === 'english'"
                        :initially-open="props.openLong === true && entry.id === 'e-stats'"
                    />
                </div>
            </template>
        </div>
    </div>
</template>

<style scoped>
/* 照对话视图的消息区：内边距与内容列封顶同 AgentConversationView 的 .acv-stream 与 .acv-stream__content。 */
.icd {
    padding: 20px 12px 12px;
}

.icd__content > * {
    max-width: 800px;
    margin-inline: auto;
}

/* 与轮次同样的下边距；连着几条收紧成一组。 */
.icd__entries {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-bottom: 24px;
}
</style>
