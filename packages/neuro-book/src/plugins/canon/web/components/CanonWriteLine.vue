<script setup lang="ts">
/**
 * 对话里写设定调用展开后的内容（同名 .md）：这一次写了什么的一句话，成功后列出新建的条目（同一本书里点名字打开条目页），
 * 只改了字段的给修订回执的入口。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {canonWriteApproval} from "../approval";
import {useCanonText} from "../text";
import {writeLineEnv} from "../write-line-env";
import {writtenResult} from "../written-entries";

const props = withDefaults(defineProps<{
    call: ToolCallView;
    /** 包装组件传来的会话编号；这里不用它，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>(), {sessionId: null});

const port = useText();
const text = useCanonText();
const summary = computed(() => {
    const card = canonWriteApproval(props.call.args, {text: (value) => port.t(value)});
    return typeof card?.summary === "string" ? card.summary : "";
});

/** 只有成功的调用有条目与修订可看；被拒、出错的一行只有那句话。 */
const written = computed(() => (props.call.status === "success" ? writtenResult(props.call.args, props.call.result?.details) : null));

/** 被写的书就是窗口绑定的那本才能打开：别的书的条目、修订在这个窗口的世界里找不到。旧的记录里没有 `project` 时也不可点。 */
const openable = computed(() => {
    const project = written.value?.project ?? null;
    return project !== null && writeLineEnv()?.boundProject() === project;
});

</script>

<template>
    <div v-if="summary !== ''" class="canon-write-line" data-canon-write-line>
        <p class="canon-write-line__summary" data-canon-write-summary>{{ summary }}</p>
        <ul v-if="written !== null && written.created.length > 0" class="canon-write-line__entries" data-canon-write-entries :aria-label="text('toolCard.createdEntries')">
            <li v-for="entry in written.created" :key="entry.id" :data-canon-write-entry="entry.id">
                <button v-if="openable" type="button" class="canon-write-line__open nb-ui-focus-ring" data-canon-write-entry-open @click="writeLineEnv()?.openEntry(entry.id)">{{ entry.name }}</button>
                <span v-else class="canon-write-line__name" data-canon-write-entry-plain>{{ entry.name }}</span>
                <span class="canon-write-line__kind">{{ entry.kind }}</span>
            </li>
        </ul>
        <button v-else-if="written !== null && written.revision !== null && openable" type="button" class="canon-write-line__open canon-write-line__receipt nb-ui-focus-ring" data-canon-write-receipt @click="writeLineEnv()?.openReceipt(written.revision)">{{ text("toolCard.receipt") }}</button>
    </div>
</template>

<style scoped>
.canon-write-line {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-1) 0;
}

.canon-write-line__summary {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.canon-write-line__entries {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}

.canon-write-line__entries li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
}

/* 可点的名字：强调色加下划线，与不可点的文字（`--text-main`）一眼分开。 */
.canon-write-line__open {
    padding: 0;
    border: 0;
    border-radius: var(--radius-inline);
    background: none;
    color: var(--accent-text);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
}

.canon-write-line__receipt {
    align-self: flex-start;
    font-size: var(--text-xs);
}

.canon-write-line__name {
    color: var(--text-main);
}

.canon-write-line__kind {
    color: var(--text-secondary);
}
</style>
