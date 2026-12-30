<script setup lang="ts">
/**
 * 会话面板里挂在父会话下的子会话（见同名 `.md`）。递归：子会话还有子会话时再往里缩一层。展开记录在面板那里，这里只发 `toggle`。
 */
import {Collapsible} from "@notnotype/nb-ui/components";

import {formatRowTime} from "../format";
import type {SessionNode} from "../session-nesting";
import AgentSessionRow from "./AgentSessionRow.vue";
import type {AgentSessionRowCrew} from "./AgentSessionRow.vue";
import {useAgentText} from "./text";

defineOptions({name: "AgentSessionChildRows"});

const props = defineProps<{
    nodes: readonly SessionNode[];
    selectedId: string | null;
    expanded: Readonly<Record<string, boolean>>;
    /** 组的读屏名称：父会话的标题。 */
    label: string;
    /** 组元素的 id：父会话行的开关用 `aria-controls` 指它。 */
    listId: string;
    /** 面板给的 id 前缀，往里一层的组接着用。 */
    idPrefix: string;
    now: number;
    /** 第几层；父会话直接的子会话是 1。 */
    level: number;
}>();

const emit = defineEmits<{select: [id: string]; toggle: [id: string]}>();

const {t, locale} = useAgentText();

const countOf = (node: SessionNode): number => node.item.childCount ?? node.children.length;
function crewOf(node: SessionNode): AgentSessionRowCrew | null {
    if (node.children.length === 0) return null;
    const open = props.expanded[node.item.id] === true;
    return {open, label: t("panel.children", {count: countOf(node)}), attrs: {"data-panel-children": ""}, ...(open ? {controls: `${props.idPrefix}-children-${node.item.id}`} : {})};
}
</script>

<template>
    <div :id="props.listId" role="group" :aria-label="t('panel.childrenOf', {title: props.label})" data-panel-children-list>
        <template v-for="node in props.nodes" :key="node.item.id">
            <AgentSessionRow
                :title="node.item.title || t('header.untitled')"
                :time="formatRowTime(node.item.updatedAt, props.now, locale)"
                :icon="node.item.icon"
                :icon-title="node.item.iconTitle"
                :host="node.item.host ?? null"
                :level="props.level"
                :status="node.item.status"
                :summary="node.item.description"
                :unread="node.item.unread"
                :current="node.item.id === props.selectedId"
                :dimmed="node.item.dimmed"
                :crew="crewOf(node)"
                data-panel-child
                :data-session="node.item.id"
                @click="emit('select', node.item.id)"
                @toggle-crew="emit('toggle', node.item.id)"
            >
                <template #note><span v-if="node.item.dimmed === true" class="sr-only">{{ t("panel.ancestor") }}</span></template>
            </AgentSessionRow>
            <Collapsible v-if="node.children.length > 0" :open="props.expanded[node.item.id] === true">
                <AgentSessionChildRows
                    :list-id="`${props.idPrefix}-children-${node.item.id}`"
                    :id-prefix="props.idPrefix"
                    :nodes="node.children"
                    :selected-id="props.selectedId"
                    :expanded="props.expanded"
                    :now="props.now"
                    :level="props.level + 1"
                    :label="node.item.title || t('header.untitled')"
                    @select="emit('select', $event)"
                    @toggle="emit('toggle', $event)"
                />
            </Collapsible>
        </template>
    </div>
</template>
