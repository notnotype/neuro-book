<script setup lang="ts">
/**
 * 会话列表（docs/specs/ui/agent-conversation-view.md“会话列表”）。挂在对话视图之外，宿主决定放在左栏、下拉还是弹窗里：
 * 数据都经属性给，文字经翻译端口取（与视图同一条规则，见 `text.ts`），发出的 action 与视图同一套，宿主可以交给同一个
 * 处理函数。不持有状态：选中由 `selectedId` 受控，放在下拉里时由宿主收到 action 后关下拉。
 */
import {Button, EmptyState, IconButton, Spinner} from "@notnotype/nb-ui/components";

import {formatListTime, isToday} from "../format";
import type {AgentLocale, AgentSessionListItem, AgentSessionListState, AgentViewAction} from "../types";
import AgentSessionRow from "./AgentSessionRow.vue";
import {provideAgentText} from "./text";

type LabelKey = "title" | "create" | "loading" | "empty" | "error" | "retry" | "untitled";

const props = withDefaults(defineProps<{
    items: readonly AgentSessionListItem[];
    selectedId: string | null;
    state?: AgentSessionListState;
    /** error 时的说明；缺省用包内文字。 */
    errorMessage?: string;
    /** 宿主给的当前时间；时间列按它写，宿主要定期更新（例如每分钟），否则过了午夜“今天”的行不会变成“昨天”。 */
    now: number;
    /** 没有宿主注入翻译端口时的界面语言，缺省 zh-CN；有注入时以端口为准。时间列也按生效的语言写。 */
    locale?: AgentLocale;
    /** 是否显示标题行（标题与新建按钮）；放进宿主自有新建入口的下拉时传 false。 */
    header?: boolean;
    /** 覆盖包内文字：宿主把会话叫成别的（例如“对话”）时给整句，英文也由宿主给。 */
    labels?: Partial<Record<LabelKey, string>>;
}>(), {state: "ready", errorMessage: undefined, locale: undefined, header: true, labels: () => ({})});

const emit = defineEmits<{action: [action: AgentViewAction]}>();

const DEFAULT_KEYS = {
    title: "sessions.title", create: "sessions.create", loading: "sessions.loading", empty: "sessions.empty",
    error: "sessions.error", retry: "sessions.retry", untitled: "header.untitled",
} as const;

const {t, locale} = provideAgentText(() => props.locale);

function label(key: LabelKey): string {
    return props.labels[key] ?? t(DEFAULT_KEYS[key]);
}
</script>

<template>
    <div class="acv-sessions">
        <div v-if="props.header" class="acv-sessions__head">
            <span class="acv-sessions__title">{{ label("title") }}</span>
            <IconButton size="sm" icon-class="i-lucide-square-pen" :aria-label="label('create')" :title="label('create')" data-session-create @click="emit('action', {type: 'session.create'})" />
        </div>
        <!-- 加载中、出错与空列表同一版式：居中的圆底图标加一句话，换状态时这块不跳。 -->
        <EmptyState v-if="props.state === 'loading'" :title="label('loading')" role="status">
            <template #icon><span aria-hidden="true"><Spinner size="md" /></span></template>
        </EmptyState>
        <EmptyState v-else-if="props.state === 'error'" icon-class="i-lucide-circle-alert acv-sessions__error-icon" :title="props.errorMessage ?? label('error')" role="alert">
            <template #action>
                <Button size="sm" variant="secondary" data-session-retry @click="emit('action', {type: 'sessions.refresh'})">{{ label("retry") }}</Button>
            </template>
        </EmptyState>
        <EmptyState v-else-if="props.items.length === 0" icon-class="i-lucide-messages-square" :title="label('empty')" />
        <div v-else class="acv-sessions__scroll nb-ui-scrollbar-thin overflow-y-auto">
            <!-- list-style: none 时 Safari 会丢掉列表语义，role 写明。 -->
            <ul role="list" class="acv-sessions__list">
                <li v-for="item in props.items" :key="item.id">
                    <!-- 有提醒的不收成一行：提醒要看得到。 -->
                    <AgentSessionRow
                        :title="item.title === '' ? label('untitled') : item.title"
                        :time="formatListTime(item.updatedAt, props.now, locale)"
                        :icon="item.icon"
                        :icon-title="item.iconTitle"
                        :status="item.status"
                        :summary="item.description || item.iconTitle"
                        :unread="item.unread"
                        :current="item.id === props.selectedId"
                        :archived="item.archived"
                        :compact="item.note === undefined && !isToday(item.updatedAt, props.now)"
                        :data-session="item.id"
                        @click="emit('action', {type: 'session.select', sessionId: item.id})"
                    >
                        <template #note>
                            <span v-if="item.note" class="acv-sessions__note" :title="item.note.text">
                                <span :class="item.note.icon ?? 'i-lucide-circle-alert'" class="acv-sessions__note-icon" aria-hidden="true" /><span class="acv-sessions__note-text">{{ item.note.text }}</span>
                            </span>
                        </template>
                    </AgentSessionRow>
                </li>
            </ul>
        </div>
    </div>
</template>

<style scoped>
.acv-sessions {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.acv-sessions__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 8px 6px 12px;
}

.acv-sessions__title {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.acv-sessions :deep(.acv-sessions__error-icon) {
    color: var(--status-danger);
}

.acv-sessions__scroll {
    flex: 1;
    min-height: 0;
}

.acv-sessions__list {
    list-style: none;
    margin: 0;
    padding: 0 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.acv-sessions__note {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--status-warning);
}

.acv-sessions__note-icon {
    flex-shrink: 0;
}

.acv-sessions__note-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
