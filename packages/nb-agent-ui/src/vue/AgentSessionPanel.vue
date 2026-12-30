<script lang="ts">
/** 挂载过几个面板：拼组元素 id 的前缀。 */
let panelCount = 0;
</script>

<script setup lang="ts">
/**
 * 会话面板（docs/specs/agent/conversation.md 输出 2、3）：同一个组件放在点标题弹出的下拉和左栏视图里。纯受控：搜索、范围、过滤都发给宿主，
 * 宿主把筛好的行给回来，按最近活动排、不按日分组（t03 决定 12）；时间列按 `now` 写，宿主要定期更新它。
 */
import {computed, ref, watch} from "vue";
import {Collapsible, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {formatRowTime, isToday} from "../format";
import {autoExpanded, nestSessions} from "../session-nesting";
import type {SessionNode} from "../session-nesting";
import type {AgentLocale, AgentSessionListItem, AgentViewAction, SessionPanelFilter} from "../types";
import AgentListSearch from "./AgentListSearch.vue";
import AgentListSection from "./AgentListSection.vue";
import AgentPanelFilter from "./AgentPanelFilter.vue";
import AgentSessionChildRows from "./AgentSessionChildRows.vue";
import AgentSessionRow from "./AgentSessionRow.vue";
import type {AgentSessionRowCrew} from "./AgentSessionRow.vue";
import {provideAgentText} from "./text";

const props = withDefaults(defineProps<{
    items: readonly AgentSessionListItem[];
    selectedId: string | null;
    now: number;
    query?: string;
    /** 有作品时能在当前作品与全部之间切（过滤菜单最上面一组）；没打开作品时不给，就没有这一组。 */
    scope?: {value: "project" | "all"} | null;
    /** 过滤菜单的 Profile 一组。 */
    profiles?: readonly SessionPanelFilter[];
    showArchived?: boolean;
    loading?: boolean;
    error?: string | null;
    locale?: AgentLocale;
    /**
     * 哪些会话的子会话展开着（true）或被收起（false），没有的跟随自动规则。受控：宿主持有，面板关掉再打开还在；不给时面板自己记。
     */
    expanded?: Readonly<Record<string, boolean>>;
    /** 要展开到能看见的会话（例如刚派出的子会话）：它们的祖先自动展开一次。 */
    expandFor?: readonly string[];
    /** 嵌在会话枢纽里（同名 .md）：不画搜索行，自己不滚，画成可收起的一段。 */
    embedded?: boolean;
    /** 嵌着、只看这一段：段标题不画。 */
    solo?: boolean;
    /** 只看这一段时，过滤与新建送到哪里。 */
    toolsTarget?: HTMLElement | null;
    /** 行菜单里有“删除…”：宿主收到 `session.delete` 后自己问一次再删。 */
    deletable?: boolean;
}>(), {
    embedded: false,
    solo: false,
    toolsTarget: null,
    query: "",
    scope: null,
    profiles: () => [],
    showArchived: false,
    loading: false,
    error: null,
    locale: undefined,
    expanded: undefined,
    expandFor: () => [],
});

const emit = defineEmits<{
    action: [action: AgentViewAction];
    "update:query": [query: string];
    "update:scope": [scope: "project" | "all"];
    "toggle-profile": [id: string];
    "update:show-archived": [show: boolean];
    "update:expanded": [expanded: Record<string, boolean>];
}>();

/** 嵌着时这一段展开着没有。 */
const sectionOpen = defineModel<boolean>("sectionOpen", {default: true});
const sectioned = computed(() => props.embedded && !props.solo);

const {t, locale} = provideAgentText(() => props.locale);

/** 子会话挂在父会话下（宿主让父会话的时间取自身与后代中最新的，所以跟着最新的子代理排到前面）。 */
const rows = computed(() => nestSessions(props.items));

// ─── 子会话的展开 ───────────────────────────────────────────────────────

const local = ref<Record<string, boolean>>({});
const record = computed(() => props.expanded ?? local.value);

function setRecord(next: Record<string, boolean>): void {
    local.value = next;
    emit("update:expanded", next);
}

function toggle(id: string): void {
    setRecord({...record.value, [id]: record.value[id] !== true});
}

/**
 * 选中会话的祖先、要露出的会话的祖先、有子代理在等你处理的：这些输入变了时展开一次，之后用户手动的优先。所以只动“新进入这个集合”的会话；
 * 挂载时（面板关掉再打开）只补记录里没有的，用户收起过的不改回来。
 */
const autoKey = computed(() => [...autoExpanded(props.items, props.selectedId, props.expandFor)].sort().join(" "));
watch(autoKey, (key, before) => {
    if (key === "") return;
    const previous = new Set(before === undefined || before === "" ? [] : before.split(" "));
    const next = {...record.value};
    let changed = false;
    for (const id of key.split(" ")) {
        const fresh = before !== undefined && !previous.has(id);
        if (next[id] === true || (!fresh && next[id] !== undefined)) continue;
        next[id] = true;
        changed = true;
    }
    if (changed) setRecord(next);
}, {immediate: true});

/**
 * 组元素的 id 带上这个面板的前缀：下拉与左栏里的面板同时展开同一个父会话时不重复。用模块里的计数而不是 `useId()`：
 * 后者只在同一个 Vue 应用里唯一，两个面板可能挂在不同的应用里。
 */
const idPrefix = `acv-panel-${String((panelCount += 1))}`;
const listId = (id: string) => `${idPrefix}-children-${id}`;

const countOf = (node: SessionNode): number => node.item.childCount ?? node.children.length;

/** 自己不在等、收着的子会话在等：展开了就由那一行自己亮。个数与提醒按全部子会话算，子会话被筛掉、没有可展开的行时也亮。 */
const childLit = ({item, children}: SessionNode): boolean => item.childWaiting === true && (children.length === 0 || record.value[item.id] !== true);

function crewOf(node: SessionNode): AgentSessionRowCrew | null {
    if (node.children.length === 0) return null;
    const open = record.value[node.item.id] === true;
    return {
        open,
        label: t("panel.children", {count: countOf(node)}),
        attrs: {"data-panel-children": ""},
        ...(open ? {controls: listId(node.item.id)} : {}),
    };
}

/** 从哪一行起不是今天：那一行前面空一点，不写日期标题。 */
const firstEarlier = computed(() => rows.value.findIndex(({item}) => !isToday(item.updatedAt, props.now)));

/**
 * 选了的过滤条件（conversation 输出 3）。只显示成过滤按钮上的条数：有没有选，面板都不多占一行，下面的列表不动。
 * 作品范围也在这个菜单里：选了“全部作品”算一个条件，清除时回到当前作品。
 */
const activeFilters = computed(() => [
    ...(props.scope?.value === "all" ? ["scope:project"] : []),
    ...props.profiles.filter((profile) => profile.active).map((profile) => `profile:${profile.id}`),
    ...(props.showArchived ? ["archived"] : []),
]);

const scopeItems = computed<DropdownMenuItemData[]>(() => (props.scope === null ? [] : [
    {id: "scope:project", label: t("panel.scopeProject"), type: "radio", group: "scope", checked: props.scope.value === "project"},
    {id: "scope:all", label: t("panel.scopeAll"), type: "radio", group: "scope", checked: props.scope.value === "all"},
    {id: "separator-scope", label: "", separator: true},
]));

const filterItems = computed<DropdownMenuItemData[]>(() => [
    ...scopeItems.value,
    ...props.profiles.map((profile) => ({id: `profile:${profile.id}`, label: profile.label, ...(profile.icon === undefined ? {} : {iconClass: profile.icon}), type: "checkbox" as const, checked: profile.active})),
    ...(props.profiles.length === 0 ? [] : [{id: "separator", label: "", separator: true}]),
    {id: "archived", label: t("panel.showArchived"), type: "checkbox" as const, checked: props.showArchived},
    ...(activeFilters.value.length === 0 ? [] : [{id: "separator-clear", label: "", separator: true}, {id: "clear", label: t("panel.clearFilters")}]),
]);
function onFilter(id: string): void {
    if (id === "clear") {
        for (const filter of activeFilters.value) onFilter(filter);
        return;
    }
    if (id === "scope:project" || id === "scope:all") {
        const scope = id === "scope:all" ? "all" : "project";
        if (props.scope !== null && props.scope.value !== scope) emit("update:scope", scope);
    } else if (id === "archived") emit("update:show-archived", !props.showArchived);
    else if (id.startsWith("profile:")) emit("toggle-profile", id.slice("profile:".length));
}

function rowMenu(item: AgentSessionListItem): DropdownMenuItemData[] {
    return [
        {id: "rename", label: t("panel.rename"), iconClass: "i-lucide-pencil"},
        item.archived === true
            ? {id: "restore", label: t("panel.restore"), iconClass: "i-lucide-archive-restore"}
            : {id: "archive", label: t("panel.archive"), iconClass: "i-lucide-archive"},
        ...(props.deletable || item.deletable === true ? [{id: "separator-delete", label: "", separator: true}, {id: "delete", label: t("panel.delete"), iconClass: "i-lucide-trash-2", tone: "danger" as const}] : []),
    ];
}

function onRowMenu(item: AgentSessionListItem, id: string): void {
    if (id === "rename") emit("action", {type: "session.rename", sessionId: item.id, title: item.title});
    else if (id === "archive") emit("action", {type: "session.archive", sessionId: item.id});
    else if (id === "restore") emit("action", {type: "session.restore", sessionId: item.id});
    else if (id === "delete") emit("action", {type: "session.delete", sessionId: item.id});
}
</script>

<template>
    <div class="acv-panel" :class="{'is-embedded': props.embedded}" data-agent-session-panel>
        <div v-if="!props.embedded" class="acv-panel__search">
            <AgentListSearch :model-value="props.query" :placeholder="t('panel.searchHint')" :label="t('panel.search')" data-panel-search @update:model-value="emit('update:query', $event)">
                <template #suffix>
                    <AgentPanelFilter :items="filterItems" :active="activeFilters.length" @select="onFilter" />
                </template>
            </AgentListSearch>
            <IconButton icon-class="i-lucide-square-pen" size="sm" :title="t('panel.create')" :aria-label="t('panel.create')" data-panel-create @click="emit('action', {type: 'session.create'})" />
        </div>
        <component :is="sectioned ? AgentListSection : 'div'" v-bind="sectioned ? {title: t('hub.plain'), count: rows.length, open: sectionOpen, 'onUpdate:open': (open: boolean) => (sectionOpen = open)} : {class: 'acv-panel__list'}">
            <template v-if="sectioned" #tools>
                <AgentPanelFilter :items="filterItems" :active="activeFilters.length" @select="onFilter" />
                <IconButton icon-class="i-lucide-square-pen" size="xs" :title="t('panel.create')" :aria-label="t('panel.create')" data-panel-create @click="emit('action', {type: 'session.create'})" />
            </template>
            <p v-if="props.error !== null" class="acv-panel__empty" role="alert">{{ props.error }}</p>
            <p v-if="props.error === null && props.items.length === 0" class="acv-panel__empty">{{ props.loading ? t("panel.loading") : t("panel.empty") }}</p>
            <template v-for="(node, index) in rows" :key="node.item.id">
                <AgentSessionRow
                    class="acv-panel__row"
                    :class="{'acv-panel__row--earlier': index > 0 && index === firstEarlier}"
                    :title="node.item.title || t('header.untitled')"
                    :time="formatRowTime(node.item.updatedAt, props.now, locale)"
                    :icon="node.item.icon"
                    :icon-title="node.item.iconTitle"
                    :status="childLit(node) ? 'waiting' : node.item.status"
                    strong
                    :host="node.item.host ?? null"
                    :summary="node.item.description"
                    :unread="node.item.unread"
                    :current="node.item.id === props.selectedId"
                    :archived="node.item.archived"
                    :dimmed="node.item.dimmed"
                    :crew="crewOf(node)"
                    data-panel-row
                    :data-session="node.item.id"
                    @click="emit('action', {type: 'session.select', sessionId: node.item.id})"
                    @toggle-crew="toggle(node.item.id)"
                >
                    <template #note>
                        <span v-if="childLit(node)" class="sr-only">{{ t("panel.childWaiting") }}</span>
                        <span v-if="node.item.dimmed === true" class="sr-only">{{ t("panel.ancestor") }}</span>
                    </template>
                    <template #ops>
                        <DropdownMenu :items="rowMenu(node.item)" align="end" @select="onRowMenu(node.item, $event)">
                            <IconButton icon-class="i-lucide-ellipsis" size="xs" :title="t('panel.more')" :aria-label="t('panel.more')" data-panel-more />
                        </DropdownMenu>
                    </template>
                </AgentSessionRow>
                <Collapsible v-if="node.children.length > 0" :open="record[node.item.id] === true">
                    <AgentSessionChildRows
                        :list-id="listId(node.item.id)"
                        :id-prefix="idPrefix"
                        :nodes="node.children"
                        :selected-id="props.selectedId"
                        :expanded="record"
                        :label="node.item.title || t('header.untitled')"
                        :now="props.now"
                        :level="1"
                        @select="emit('action', {type: 'session.select', sessionId: $event})"
                        @toggle="toggle"
                    />
                </Collapsible>
            </template>
        </component>
        <Teleport v-if="props.embedded && props.solo && props.toolsTarget !== null" :to="props.toolsTarget">
            <AgentPanelFilter :items="filterItems" :active="activeFilters.length" @select="onFilter" />
            <IconButton icon-class="i-lucide-square-pen" size="xs" :title="t('panel.create')" :aria-label="t('panel.create')" data-panel-create @click="emit('action', {type: 'session.create'})" />
        </Teleport>
    </div>
</template>

<style scoped>
.acv-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-size: var(--text-sm);
}

.acv-panel__search {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
}

.acv-panel__list {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow: auto;
    padding: 2px 8px 10px;
}

.acv-panel.is-embedded {
    height: auto;
}

.is-embedded .acv-panel__list {
    flex: none;
    overflow: visible;
    padding: 4px 8px 10px;
}

.acv-panel__row--earlier {
    margin-top: 8px;
}

.acv-panel__empty {
    margin: 0;
    padding: 20px 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: center;
}
</style>
