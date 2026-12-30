<script setup lang="ts">
/**
 * 名单里一个联系人下面的一层（同名 .md，docs/specs/bots/delegates.md“名单的三层”）：主聊天与全部副聊天、每场派出去的活、人设与记忆。
 * 纯受控：哪一层展开着、聊天与活都由宿主给，这里只画、只发 `MessagesTreeAction`；正在改名的那一行与要删的那一场是本地状态。
 */
import {computed, nextTick, ref, watch} from "vue";
import {AlertDialog, Button, Collapsible, DropdownMenu, IconButton, Input, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {formatListTime} from "../../format";
import type {AgentLocale, AgentWorkView, MessagesChat, MessagesChatTree, MessagesTreeAction} from "../../types";
import {provideAgentText} from "../text";

const props = withDefaults(defineProps<{
    /** 联系人的名字：读屏名与删除确认里写它。 */
    name: string;
    tree: MessagesChatTree;
    /** 聊天区开着的会话。 */
    selectedSession: string | null;
    now: number;
    locale?: AgentLocale;
    /** 要标出来的那一件活；它露出来时滚进可见处。 */
    highlightWork?: {readonly sessionId: string; readonly workId: string} | null;
}>(), {locale: undefined, highlightWork: null});

const emit = defineEmits<{action: [action: MessagesTreeAction]}>();

const {t, locale} = provideAgentText(() => props.locale);

const timeOf = (chat: MessagesChat): string => (chat.at === null ? "" : formatListTime(chat.at, props.now, locale.value));
const unreadCount = (chat: MessagesChat): number => chat.unread ?? 0;
/** 读屏名：名字后面接它此刻最要紧的一样；看得见的那一点与图标不单独念。 */
function chatLabel(chat: MessagesChat): string {
    const parts = [chat.title];
    if (chat.unavailable !== null) parts.push(chat.unavailable);
    else if (chat.activity !== "idle") parts.push(t(`messages.tree.${chat.activity}`));
    if (unreadCount(chat) > 0) parts.push(chat.main ? t("messages.tree.unreadCount", {count: unreadCount(chat)}) : t("messages.tree.unread"));
    return parts.join(locale.value === "en-US" ? ", " : "，");
}

const rootRef = ref<HTMLElement | null>(null);
const rowOf = (sessionId: string): HTMLElement | null => rootRef.value?.querySelector<HTMLElement>(`[data-chat="${CSS.escape(sessionId)}"]`) ?? null;

const isHighlight = (chat: MessagesChat, work: AgentWorkView): boolean => props.highlightWork?.sessionId === chat.sessionId && props.highlightWork.workId === work.id;
/**
 * 要标出的那一行挂上时滚进可见处（模板 ref，不去猜要等几拍）：它外面的两层可能正在展开，高度还在长，等祖先的动画都停了再滚，
 * 不然滚到的是展开前的位置。动画被打断（又收起了）也算停，行已经不在就不滚。
 */
async function revealHighlight(row: unknown): Promise<void> {
    if (!(row instanceof HTMLElement)) return;
    await nextTick();
    const moving: Promise<unknown>[] = [];
    for (let element = row.parentElement; element !== null; element = element.parentElement) {
        moving.push(...(element.getAnimations?.() ?? []).map((animation) => animation.finished));
    }
    await Promise.allSettled(moving);
    if (row.isConnected) row.scrollIntoView({block: "nearest"});
}

// ─── 改名 ────────────────────────────────────────────────────────────────

const renaming = ref<{readonly sessionId: string; readonly before: string} | null>(null);
const draft = ref("");
function startRename(chat: MessagesChat): void {
    renaming.value = {sessionId: chat.sessionId, before: chat.title};
    draft.value = chat.title;
    void nextTick(() => {
        const input = rootRef.value?.querySelector<HTMLInputElement>("[data-chat-rename] input, input[data-chat-rename]");
        input?.focus();
        input?.select();
    });
}
/** `back`：键盘结束的把焦点放回这一行；点到别处结束的不抢。 */
function endRename(save: boolean, back: boolean): void {
    const current = renaming.value;
    if (current === null) return;
    renaming.value = null;
    const title = draft.value.trim();
    if (save && title !== "" && title !== current.before) emit("action", {type: "chat.rename", sessionId: current.sessionId, title});
    if (back) void nextTick(() => rowOf(current.sessionId)?.focus());
}
function onRenameKeydown(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    event.stopPropagation();
    endRename(event.key === "Enter", true);
}

// ─── 删除 ────────────────────────────────────────────────────────────────

/** 关上之后标题还要留到退场播完，所以开关与目标分开记。 */
const removing = ref<MessagesChat | null>(null);
const removeOpen = ref(false);
const removePoints = computed(() => [t("messages.tree.removeStops"), t("messages.tree.removeAsks"), t("messages.tree.removeKeeps", {name: props.name}), t("messages.tree.removeForever")]);
function askRemove(chat: MessagesChat): void {
    removing.value = chat;
    removeOpen.value = true;
}
const runRemove = (): Promise<string | null> => new Promise((settled) => {
    if (removing.value === null) settled(null);
    else emit("action", {type: "chat.remove", sessionId: removing.value.sessionId, settled});
});

const menuItems = computed((): DropdownMenuItemData[] => [
    {id: "rename", label: t("messages.tree.rename"), iconClass: "i-lucide-pencil"},
    {id: "remove", label: t("messages.tree.remove"), iconClass: "i-lucide-trash-2", tone: "danger"},
]);
/** 读不懂的一场改不了名，仍能删（docs/specs/bots/chats.md 输出 9）。 */
const itemsOf = (chat: MessagesChat): DropdownMenuItemData[] => (chat.unavailable === null ? menuItems.value : menuItems.value.filter((item) => "id" in item && item.id === "remove"));
function onMenu(id: string, chat: MessagesChat): void {
    if (id === "rename") startRename(chat);
    else askRemove(chat);
}

const stoppable = (work: AgentWorkView): boolean => work.state === "run" || work.state === "wait";
</script>

<template>
    <div ref="rootRef" class="acv-tree" role="group" :aria-label="t('messages.tree.label', {name: props.name})" data-chat-tree>
        <p v-if="props.tree.state.kind === 'loading'" class="acv-tree__note" data-chat-tree-loading>{{ t("messages.loading") }}</p>
        <div v-else-if="props.tree.state.kind === 'failed'" class="acv-tree__note acv-tree__note--failed" role="alert" data-chat-tree-failed>
            <span>{{ props.tree.state.message }}</span>
            <Button size="sm" variant="secondary" @click="emit('action', {type: 'tree.retry'})">{{ t("messages.retry") }}</Button>
        </div>
        <ul v-if="props.tree.chats.length > 0" class="acv-tree__list">
            <li v-for="chat in props.tree.chats" :key="chat.sessionId" class="acv-tree__chat-wrap">
                <div class="acv-tree__line" :class="{'is-current': chat.sessionId === props.selectedSession, 'is-waiting': chat.activity === 'waiting' && chat.unavailable === null, 'has-menu': !chat.main, 'has-works': (chat.works?.length ?? 0) > 0}">
                    <div v-if="renaming?.sessionId === chat.sessionId" class="acv-tree__rename" @keydown="onRenameKeydown" @focusout="endRename(true, false)">
                        <Input v-model="draft" size="sm" :maxlength="200" :aria-label="t('messages.tree.renameLabel')" data-chat-rename />
                    </div>
                    <template v-else>
                        <button
                            type="button"
                            class="acv-tree__row nb-ui-focus-ring-inset"
                            :class="{'is-unavailable': chat.unavailable !== null}"
                            :aria-label="chatLabel(chat)"
                            :aria-current="chat.sessionId === props.selectedSession ? 'true' : undefined"
                            :title="chat.unavailable ?? undefined"
                            :data-chat="chat.sessionId"
                            :data-chat-main="chat.main ? '' : undefined"
                            :data-chat-activity="chat.activity"
                            :data-chat-unread="unreadCount(chat) > 0 ? '' : undefined"
                            @click="emit('action', {type: 'chat.open', sessionId: chat.sessionId})"
                        >
                            <span :class="chat.main ? 'i-lucide-house' : 'i-lucide-message-square'" class="acv-tree__icon" aria-hidden="true" />
                            <span class="acv-tree__title">{{ chat.title }}</span>
                            <span v-if="chat.unavailable !== null" class="i-lucide-circle-alert acv-tree__state acv-tree__state--fail" aria-hidden="true" />
                            <span v-else-if="chat.activity === 'running'" class="acv-tree__spin" aria-hidden="true" />
                            <span v-if="chat.main && unreadCount(chat) > 0" class="acv-tree__count" aria-hidden="true">{{ unreadCount(chat) > 99 ? "99+" : unreadCount(chat) }}</span>
                            <span v-else-if="unreadCount(chat) > 0" class="acv-tree__dot" aria-hidden="true" />
                            <span class="acv-tree__time" aria-hidden="true">{{ timeOf(chat) }}</span>
                        </button>
                        <span v-if="!chat.main" class="acv-tree__menu">
                            <DropdownMenu :items="itemsOf(chat)" align="end" @select="(id: string) => onMenu(id, chat)">
                                <IconButton class="acv-tree__more-btn" icon-class="i-lucide-ellipsis" size="xs" :title="t('messages.more')" :aria-label="t('messages.tree.chatMore', {title: chat.title})" :data-chat-more="chat.sessionId" />
                            </DropdownMenu>
                        </span>
                        <button
                            v-if="(chat.works?.length ?? 0) > 0"
                            type="button"
                            class="acv-tree__chevron nb-ui-focus-ring-inset"
                            :class="{'is-open': chat.open}"
                            :aria-label="chat.open ? t('messages.tree.collapseWorks', {title: chat.title}) : t('messages.tree.expandWorks', {title: chat.title, count: chat.works!.length})"
                            :aria-expanded="chat.open"
                            :data-chat-toggle="chat.sessionId"
                            @click="emit('action', {type: 'chat.toggle', sessionId: chat.sessionId, open: !chat.open})"
                        >
                            <span class="i-lucide-chevron-right acv-tree__chevron-ico" aria-hidden="true" />
                        </button>
                    </template>
                </div>
                <Collapsible v-if="(chat.works?.length ?? 0) > 0" :open="chat.open">
                    <ul class="acv-tree__works" :aria-label="t('messages.tree.works', {title: chat.title})" :data-chat-works="chat.sessionId">
                        <li v-for="work in chat.works" :key="work.id" class="acv-tree__line acv-tree__line--work" :class="{'can-stop': stoppable(work), 'is-waiting': work.state === 'wait', 'is-highlight': isHighlight(chat, work)}">
                            <button :ref="isHighlight(chat, work) ? (revealHighlight as never) : undefined" type="button" class="acv-tree__row acv-tree__row--work nb-ui-focus-ring-inset" :title="work.title" :data-tree-work="work.id" :data-work-state="work.state" :data-work-highlight="isHighlight(chat, work) ? '' : undefined" @click="emit('action', {type: 'work.show', sessionId: chat.sessionId, id: work.id})">
                                <span class="acv-tree__work-slot" aria-hidden="true">
                                    <span v-if="work.state === 'run'" class="acv-tree__spin" />
                                    <span v-else-if="work.state === 'wait'" class="acv-tree__work-dot" data-tone="wait" />
                                    <span v-else class="acv-tree__work-dot" :data-tone="work.state" />
                                </span>
                                <span class="sr-only">{{ t(`work.states.${work.state}`) }}</span>
                                <span class="acv-tree__title">{{ work.title }}</span>
                                <span class="acv-tree__time">{{ work.time }}</span>
                            </button>
                            <span v-if="stoppable(work)" class="acv-tree__stop">
                                <Tooltip :text="t('work.stop')" side="right">
                                    <button
                                        type="button"
                                        class="acv-tree__stop-btn nb-ui-focus-ring-inset"
                                        :aria-label="t('messages.tree.stop', {title: work.title})"
                                        :data-tree-stop="work.id"
                                        @click="emit('action', {type: 'work.stop', sessionId: chat.sessionId, id: work.id})"
                                    >
                                        <span class="i-lucide-square" aria-hidden="true" />
                                    </button>
                                </Tooltip>
                            </span>
                        </li>
                    </ul>
                </Collapsible>
            </li>
        </ul>
        <p v-if="props.tree.problem !== null" class="acv-tree__note acv-tree__note--failed" role="alert" data-chat-tree-problem>{{ props.tree.problem }}</p>
        <template v-if="props.tree.files !== null">
            <button type="button" class="acv-tree__row acv-tree__row--quiet nb-ui-focus-ring-inset" :aria-expanded="props.tree.files.open" :title="props.tree.files.attention ?? undefined" data-tree-files-toggle @click="emit('action', {type: 'files.toggle', open: !props.tree.files.open})">
                <span class="i-lucide-notebook-text acv-tree__icon" aria-hidden="true" />
                <span class="acv-tree__title">{{ t("messages.tree.files") }}</span>
                <span v-if="props.tree.files.attention !== null" class="acv-tree__dot acv-tree__dot--warning" data-tree-files-attention aria-hidden="true" />
                <span v-if="props.tree.files.attention !== null" class="sr-only">{{ props.tree.files.attention }}</span>
                <span class="i-lucide-chevron-right acv-tree__icon acv-tree__turn" :class="{'is-open': props.tree.files.open}" aria-hidden="true" />
            </button>
            <Collapsible :open="props.tree.files.open">
                <div class="acv-tree__files-sub">
                    <button type="button" class="acv-tree__row acv-tree__row--work nb-ui-focus-ring-inset" data-tree-file="persona" @click="emit('action', {type: 'files.open', file: 'persona'})">
                        <span class="i-lucide-file-text acv-tree__icon" aria-hidden="true" />
                        <span class="acv-tree__title">{{ t("messages.tree.persona") }}</span>
                    </button>
                    <button type="button" class="acv-tree__row acv-tree__row--work nb-ui-focus-ring-inset" :aria-expanded="props.tree.files.memory.open" data-tree-file="memory" @click="emit('action', {type: 'memory.toggle', open: !props.tree.files.memory.open})">
                        <span :class="props.tree.files.memory.open ? 'i-lucide-folder-open' : 'i-lucide-folder'" class="acv-tree__icon" aria-hidden="true" />
                        <span class="acv-tree__title">{{ t("messages.tree.memory") }}</span>
                        <span class="i-lucide-chevron-right acv-tree__icon acv-tree__turn" :class="{'is-open': props.tree.files.memory.open}" aria-hidden="true" />
                    </button>
                    <Collapsible :open="props.tree.files.memory.open">
                        <p v-if="props.tree.files.memory.state.kind === 'loading'" class="acv-tree__note acv-tree__note--memory" data-tree-memory-loading>{{ t("messages.loading") }}</p>
                        <p v-else-if="props.tree.files.memory.state.kind === 'failed'" class="acv-tree__note acv-tree__note--memory acv-tree__note--failed" role="alert" data-tree-memory-failed>
                            <span>{{ props.tree.files.memory.state.message }}</span>
                            <Button size="sm" variant="secondary" @click="emit('action', {type: 'memory.retry'})">{{ t("messages.retry") }}</Button>
                        </p>
                        <template v-else>
                            <p v-if="props.tree.files.memory.state.files.length === 0" class="acv-tree__note acv-tree__note--memory" data-tree-memory-empty>{{ t("messages.tree.memoryEmpty") }}</p>
                            <button v-for="path in props.tree.files.memory.state.files" :key="path" type="button" class="acv-tree__row acv-tree__row--memory nb-ui-focus-ring-inset" :title="path" :data-tree-memory="path" @click="emit('action', {type: 'memory.open', path})">
                                <span class="i-lucide-file-text acv-tree__icon" aria-hidden="true" />
                                <span class="acv-tree__title">{{ path }}</span>
                            </button>
                        </template>
                        <button type="button" class="acv-tree__row acv-tree__row--memory acv-tree__row--quiet nb-ui-focus-ring-inset" data-tree-memory-reveal @click="emit('action', {type: 'files.open', file: 'memory'})">
                            <span class="i-lucide-folder-tree acv-tree__icon" aria-hidden="true" />
                            <span class="acv-tree__title">{{ t("messages.tree.memoryReveal") }}</span>
                        </button>
                    </Collapsible>
                </div>
            </Collapsible>
        </template>
        <AlertDialog
            :open="removeOpen"
            :title="t('messages.tree.removeTitle', {title: removing?.title ?? ''})"
            :confirm-label="t('messages.tree.removeConfirm')"
            :run="runRemove"
            @update:open="(open: boolean) => (removeOpen = open)"
        >
            <template #description>
                <ul class="acv-tree__points" data-chat-remove-points>
                    <li v-for="point in removePoints" :key="point">{{ point }}</li>
                </ul>
            </template>
        </AlertDialog>
    </div>
</template>

<style scoped>
.acv-tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 2px 0 6px 45px;
    font-size: var(--text-xs);
}

.acv-tree__list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.acv-tree__chat-wrap {
    margin-bottom: 1px;
}

.acv-tree__works {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0;
    padding: 2px 0 4px 16px;
    list-style: none;
}

.acv-tree__files-sub {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding-left: 16px;
}

/* 第 2 层聊天行与第 3 层活行：整行是按钮，右端的操作与它并列。 */
.acv-tree__line {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: calc(var(--radius-control) - 3px);
    transition: background-color var(--motion-base) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
}

.acv-tree__line--work {
    border-radius: calc(var(--radius-control) - 4px);
}

.acv-tree__line:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* 选中与等用户的画法同上一层的行（AgentSessionRow）：一张微微抬起的暖纸、一层暖琥珀的底；细边只有上一层有，展开时两行挨着不会叠成两个框。 */
.acv-tree__line.is-waiting {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
}

.acv-tree__line.is-waiting:hover {
    background: color-mix(in srgb, var(--status-warning) 14%, transparent);
}

.acv-tree__line.is-current {
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.acv-tree__line.is-current.is-waiting {
    background: color-mix(in srgb, var(--status-warning) 9%, var(--surface-elevated, var(--panel-surface)));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--status-warning) 30%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

/* 从别处点“在会话里看”过来的那一件。 */
.acv-tree__line.is-highlight {
    background: var(--accent-bg);
}

.acv-tree__row {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    height: 30px;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: none;
    color: var(--text-secondary);
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

/* 只有带派出去的活的行才在右端留出折叠箭头位；没有箭头的副聊天让时间与悬停 `…` 按钮直接齐右，与上一层的时间同一条线。 */
.acv-tree__line.has-works > .acv-tree__row {
    padding-inline-end: 31px;
}

.acv-tree__line.is-current .acv-tree__row {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.acv-tree__line.is-current .acv-tree__icon {
    color: var(--accent-text);
}

.acv-tree__row--work {
    height: 28px;
    padding: 0 10px 0 6px;
    border-radius: calc(var(--radius-control) - 4px);
}

.acv-tree__row--memory {
    height: 26px;
    padding: 0 6px 0 18px;
    border-radius: calc(var(--radius-control) - 4px);
}

.acv-tree__row--quiet {
    flex: none;
    color: var(--text-muted);
}

.acv-tree__row--quiet:hover,
.acv-tree__files-sub .acv-tree__row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.acv-tree__row.is-unavailable {
    color: var(--text-muted);
}

.acv-tree__icon,
.acv-tree__state {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-tree__work-slot {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
}

.acv-tree__work-dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--text-muted);
}

.acv-tree__work-dot[data-tone="wait"] {
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 18%, transparent);
}

.acv-tree__work-dot[data-tone="done"] {
    background: var(--status-success);
}

.acv-tree__work-dot[data-tone="fail"] {
    background: var(--status-danger);
}

.acv-tree__work-dot[data-tone="stop"] {
    background: var(--text-muted);
}

/* 与徽章外的运行圈同色：琥珀色只留给等用户的。 */
.acv-tree__spin {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    border: 1.5px solid color-mix(in srgb, var(--status-info) 24%, transparent);
    border-top-color: var(--status-info);
    border-radius: 50%;
    animation: acv-tree-spin calc(var(--motion-base) * 5) var(--ease-loop) infinite;
}

@keyframes acv-tree-spin {
    to {
        transform: rotate(360deg);
    }
}

.acv-tree__state--fail {
    color: var(--status-danger);
}

@media (prefers-reduced-motion: reduce) {
    .acv-tree__spin {
        animation: none;
    }
}

.acv-tree__title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 一行右端的固定槽：时间与“更多”、停掉在同一处交叉淡换，换的时候名字不跟着挪。 */
.acv-tree__time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: normal;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-tree__line.has-menu .acv-tree__time {
    min-width: 24px;
    text-align: end;
}

/* 与上一层行尾的未读数同一种字，不另垫一块底色。 */
.acv-tree__count {
    flex-shrink: 0;
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
}

.acv-tree__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
}

.acv-tree__dot--warning {
    background: var(--status-warning-accent, var(--status-warning));
}

.acv-tree__chevron {
    position: absolute;
    top: 3px;
    right: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-tree__chevron:hover {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

.acv-tree__chevron-ico {
    width: 12px;
    height: 12px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-tree__chevron.is-open .acv-tree__chevron-ico,
.acv-tree__turn.is-open {
    transform: rotate(90deg);
}

.acv-tree__turn {
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-tree__menu,
.acv-tree__stop {
    position: absolute;
    top: 50%;
    right: 5px;
    display: inline-flex;
    opacity: 0;
    pointer-events: none;
    transform: translateY(-50%) scale(0.92);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

/* 有派出去的活的副聊天把 `…` 放在折叠箭头左侧，不与箭头重叠；没有活的副聊天直接齐右，与上一层的时间同一条线。 */
.acv-tree__line.has-works .acv-tree__menu {
    right: 31px;
}

.acv-tree__more-btn {
    border-radius: var(--radius-tag);
    color: var(--text-muted);
}

.acv-tree__more-btn:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.acv-tree__stop-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 20px;
    padding: 0;
    border: var(--border-w) solid color-mix(in srgb, var(--status-danger) 30%, transparent);
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: var(--status-danger);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-tree__stop-btn:hover {
    border-color: var(--status-danger);
    background: var(--status-danger);
    color: var(--text-inverse);
}

.acv-tree__stop-btn > span {
    width: 10px;
    height: 10px;
}

.acv-tree__line:hover .acv-tree__menu,
.acv-tree__line:focus-within .acv-tree__menu,
.acv-tree__menu:has([data-state="open"]),
.acv-tree__line:hover .acv-tree__stop,
.acv-tree__line:focus-within .acv-tree__stop {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(-50%) scale(1);
}

.acv-tree__line.has-menu:hover .acv-tree__time,
.acv-tree__line.has-menu:focus-within .acv-tree__time,
.acv-tree__line.has-menu:has(.acv-tree__menu [data-state="open"]) .acv-tree__time,
.acv-tree__line.can-stop:hover .acv-tree__time,
.acv-tree__line.can-stop:focus-within .acv-tree__time {
    opacity: 0;
}

@media (hover: none) {
    .acv-tree__menu,
    .acv-tree__stop {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(-50%) scale(1);
    }

    .acv-tree__line.has-menu .acv-tree__time,
    .acv-tree__line.can-stop .acv-tree__time {
        opacity: 0;
    }
}

.acv-tree__rename {
    flex: 1;
    min-width: 0;
    padding: 0 4px;
}

.acv-tree__note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: 4px 8px;
    color: var(--text-muted);
}

.acv-tree__note--memory {
    padding-inline-start: 18px;
}

.acv-tree__note--failed {
    color: var(--status-danger);
}

.acv-tree__points {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding-inline-start: 1.2em;
    list-style: disc;
}
</style>
