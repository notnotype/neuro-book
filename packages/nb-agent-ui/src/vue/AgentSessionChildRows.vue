<script setup lang="ts">
/**
 * 会话面板里挂在父会话下的子会话（见同名 `.md`）。递归：子会话还有子会话时再往里缩一层。展开记录在面板那里，这里只发 `toggle`。
 */
import {Collapsible} from "@notnotype/nb-ui/components";

import type {SessionNode} from "../session-nesting";
import AgentSessionBadge from "./AgentSessionBadge.vue";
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
}>();

const emit = defineEmits<{select: [id: string]; toggle: [id: string]}>();

const {t} = useAgentText();

const countOf = (node: SessionNode): number => node.item.childCount ?? node.children.length;
</script>

<template>
    <div :id="props.listId" class="acv-children" role="group" :aria-label="t('panel.childrenOf', {title: props.label})" data-panel-children-list>
        <div v-for="node in props.nodes" :key="node.item.id">
            <div class="acv-children__row" :class="{'is-current': node.item.id === props.selectedId, 'is-dimmed': node.item.dimmed === true, 'is-waiting': node.item.status === 'waiting'}" :data-row-status="node.item.status">
                <button type="button" class="acv-children__open nb-ui-focus-ring-inset" :aria-current="node.item.id === props.selectedId ? 'true' : undefined" :title="node.item.title || undefined" data-panel-child @click="emit('select', node.item.id)">
                    <AgentSessionBadge :icon="node.item.icon" :status="node.item.status" :status-label="node.item.status === 'waiting' ? t('panel.state.waiting') : null" size="xs" :title="node.item.iconTitle" />
                    <span class="acv-children__title">{{ node.item.title || t("header.untitled") }}</span>
                    <span class="acv-children__note">{{ node.item.description }}</span>
                    <span v-if="node.item.dimmed === true" class="sr-only">{{ t("panel.ancestor") }}</span>
                    <span v-if="node.item.status !== 'idle' && node.item.status !== 'waiting'" class="acv-children__state" :data-state="node.item.status">{{ t(`panel.state.${node.item.status}`) }}</span>
                </button>
                <button
                    v-if="node.children.length > 0"
                    type="button"
                    class="acv-children__kids nb-ui-focus-ring-inset"
                    :class="{'is-open': props.expanded[node.item.id] === true}"
                    :title="t('panel.children', {count: countOf(node)})"
                    :aria-expanded="props.expanded[node.item.id] === true"
                    :aria-controls="props.expanded[node.item.id] === true ? `${props.idPrefix}-children-${node.item.id}` : undefined"
                    data-panel-children
                    @click="emit('toggle', node.item.id)"
                >
                    <span aria-hidden="true">{{ countOf(node) }}</span><span class="i-lucide-chevron-down acv-children__turn" aria-hidden="true" />
                    <span class="sr-only">{{ t("panel.children", {count: countOf(node)}) }}</span>
                </button>
            </div>
            <Collapsible v-if="node.children.length > 0" :open="props.expanded[node.item.id] === true">
                <AgentSessionChildRows
                    :list-id="`${props.idPrefix}-children-${node.item.id}`"
                    :id-prefix="props.idPrefix"
                    :nodes="node.children"
                    :selected-id="props.selectedId"
                    :expanded="props.expanded"
                    :label="node.item.title || t('header.untitled')"
                    @select="emit('select', $event)"
                    @toggle="emit('toggle', $event)"
                />
            </Collapsible>
        </div>
    </div>
</template>

<style scoped>
/* 小徽章的左缘对齐父会话的标题（行左边 14px 未读格、28px 徽章、11px 间隔）；归属靠缩进，不画竖线。 */
.acv-children {
    --acv-children-indent: 47px;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 1px 0 4px var(--acv-children-indent);
}

.acv-children .acv-children {
    --acv-children-indent: 24px;
    padding-bottom: 0;
}

.acv-children__row {
    display: flex;
    align-items: center;
    border-radius: 8px;
    transition: background-color var(--motion-base) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
}

.acv-children__row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.acv-children__row.is-waiting {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 20%, transparent);
}

.acv-children__row.is-current {
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.acv-children__open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 9px;
    min-width: 0;
    height: 32px;
    padding: 0 8px 0 6px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-align: start;
    cursor: pointer;
}

.is-current .acv-children__open {
    color: var(--text-main);
}

.is-dimmed .acv-children__open {
    color: var(--text-muted);
}

.acv-children__title {
    flex-shrink: 1;
    min-width: 2em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-children__note {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-children__state {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-children__state[data-state="running"] {
    color: var(--status-info);
}

.acv-children__state[data-state="error"] {
    color: var(--status-danger);
}

.acv-children__kids {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 20px;
    margin-right: 5px;
    padding: 0 5px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-children__kids:hover,
.acv-children__kids.is-open {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

.acv-children__turn {
    width: 11px;
    height: 11px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-children__kids.is-open .acv-children__turn {
    transform: rotate(180deg);
}
</style>
