<script setup lang="ts">
/**
 * 名单里一个联系人下面的一层（同名 .md，docs/specs/bots/delegates.md“名单的三层”）：全部副聊天、每场派出去的活、人设与记忆。主聊天就是联系人
 * 那一行，这里不再列，只把它派出去的活直接排在最前面。
 * 纯受控：哪一层展开着、聊天与活都由宿主给，这里只画、只发 `MessagesTreeAction`；正在改名的那一行与要删的那一场是本地状态。
 */
import {computed, nextTick, ref, watch} from "vue";
import {AlertDialog, Button, Collapsible, DropdownMenu, IconButton, Input} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {formatRowTime} from "../../format";
import type {AgentLocale, AgentWorkView, MessagesChat, MessagesChatTree, MessagesTreeAction} from "../../types";
import AgentSessionRow from "../AgentSessionRow.vue";
import type {AgentSessionRowCrew} from "../AgentSessionRow.vue";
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

const timeOf = (chat: MessagesChat): string => (chat.at === null ? "" : formatRowTime(chat.at, props.now, locale.value));
const unreadCount = (chat: MessagesChat): number => chat.unread ?? 0;
/** 读屏名：名字后面接它此刻最要紧的一样；看得见的那一点与图标不单独念。 */
function chatLabel(chat: MessagesChat): string {
    const parts = [chat.title];
    if (chat.unavailable !== null) parts.push(chat.unavailable);
    else if (chat.activity !== "idle") parts.push(t(`messages.tree.${chat.activity}`));
    if (unreadCount(chat) > 0) parts.push(t("messages.tree.unread"));
    if (chat.host !== undefined) parts.push(chat.host.label);
    return parts.join(locale.value === "en-US" ? ", " : "，");
}

/** 展开着、下面看得到在等的那一件时由那一件自己亮，一次等待只亮一行。 */
const litOf = (chat: MessagesChat): boolean => chat.activity === "waiting" && chat.unavailable === null && !(chat.open && (chat.works ?? []).some((work) => work.state === "wait"));

const main = computed(() => props.tree.chats.find((chat) => chat.main) ?? null);
const sides = computed(() => props.tree.chats.filter((chat) => !chat.main));
const stoppable = (work: AgentWorkView): boolean => work.state === "run" || work.state === "wait";
/** 主聊天派出去的：在做、等用户、没成的一直列着；做完与停掉的没有要管的，收在一行后面。 */
const settled = (work: AgentWorkView): boolean => work.state === "done" || work.state === "stop";
const mainActive = computed(() => (main.value?.works ?? []).filter((work) => !settled(work)));
const mainDone = computed(() => (main.value?.works ?? []).filter(settled));

function crewOf(chat: MessagesChat): AgentSessionRowCrew | null {
    const count = chat.works?.length ?? 0;
    if (count === 0) return null;
    return {open: chat.open, label: chat.open ? t("messages.tree.collapseWorks", {title: chat.title}) : t("messages.tree.expandWorks", {title: chat.title, count}), attrs: {"data-chat-toggle": chat.sessionId}};
}
const WORK_STATUS = {run: "running", wait: "waiting", fail: "error", stop: "idle", done: "idle"} as const;
const empty = computed(() => props.tree.state.kind === "ready" && sides.value.length === 0 && (main.value?.works?.length ?? 0) === 0 && props.tree.files === null);

const rootRef = ref<HTMLElement | null>(null);
const rowOf = (sessionId: string): HTMLElement | null => rootRef.value?.querySelector<HTMLElement>(`[data-chat="${CSS.escape(sessionId)}"]`) ?? null;

const isHighlight = (chat: MessagesChat, work: AgentWorkView): boolean => props.highlightWork?.sessionId === chat.sessionId && props.highlightWork.workId === work.id;
/**
 * 要标出的那一行挂上时滚进可见处（模板 ref，不去猜要等几拍）：它外面的两层可能正在展开，高度还在长，等祖先的动画都停了再滚，
 * 不然滚到的是展开前的位置。动画被打断（又收起了）也算停，行已经不在就不滚。
 */
async function revealHighlight(mounted: unknown): Promise<void> {
    const row = (mounted as {$el?: unknown} | null)?.$el;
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
</script>

<template>
    <div ref="rootRef" class="acv-tree" role="group" :aria-label="t('messages.tree.label', {name: props.name})" data-chat-tree>
        <p v-if="props.tree.state.kind === 'loading'" class="acv-tree__note" data-chat-tree-loading>{{ t("messages.loading") }}</p>
        <div v-else-if="props.tree.state.kind === 'failed'" class="acv-tree__note acv-tree__note--failed" role="alert" data-chat-tree-failed>
            <span>{{ props.tree.state.message }}</span>
            <Button size="sm" variant="secondary" @click="emit('action', {type: 'tree.retry'})">{{ t("messages.retry") }}</Button>
        </div>
        <ul v-if="main !== null && mainActive.length > 0" class="acv-tree__list" :aria-label="t('messages.tree.works', {title: props.name})">
            <li v-for="work in mainActive" :key="work.id">
                <AgentSessionRow
                    :ref="isHighlight(main, work) ? (revealHighlight as never) : undefined"
                    :title="work.title"
                    :time="work.time"
                    icon="i-lucide-split"
                    :level="1"
                    :status="WORK_STATUS[work.state]"
                    :lit="work.state === 'wait'"
                    :highlight="isHighlight(main, work)"
                    :data-tree-work="work.id"
                    :data-work-state="work.state"
                    :data-work-highlight="isHighlight(main, work) ? '' : undefined"
                    @click="emit('action', {type: 'work.show', sessionId: main.sessionId, id: work.id})"
                >
                    <template #note><span class="sr-only">{{ t(`work.states.${work.state}`) }}</span></template>
                    <template v-if="stoppable(work)" #ops>
                        <IconButton icon-class="i-lucide-square" size="xs" :title="t('work.stop')" :aria-label="t('messages.tree.stop', {title: work.title})" :data-tree-stop="work.id" @click="emit('action', {type: 'work.stop', sessionId: main.sessionId, id: work.id})" />
                    </template>
                </AgentSessionRow>
            </li>
        </ul>
        <ul v-if="sides.length > 0" class="acv-tree__list">
            <li v-for="chat in sides" :key="chat.sessionId">
                <div v-if="renaming?.sessionId === chat.sessionId" class="acv-tree__rename" @keydown="onRenameKeydown" @focusout="endRename(true, false)">
                    <Input v-model="draft" size="sm" :maxlength="200" :aria-label="t('messages.tree.renameLabel')" data-chat-rename />
                </div>
                <AgentSessionRow
                    v-else
                    :title="chat.title"
                    :time="timeOf(chat)"
                    icon="i-lucide-message-circle"
                    :level="1"
                    :host="chat.host ?? null"
                    :status="chat.unavailable !== null ? 'error' : chat.activity"
                    :lit="litOf(chat)"
                    :summary="chat.unavailable ?? ''"
                    :unread="unreadCount(chat) > 0"
                    :unread-label="t('messages.tree.unread')"
                    :current="chat.sessionId === props.selectedSession"
                    :dimmed="chat.unavailable !== null"
                    :crew="crewOf(chat)"
                    :aria-label="chatLabel(chat)"
                    :data-chat="chat.sessionId"
                    :data-chat-activity="chat.activity"
                    :data-chat-unread="unreadCount(chat) > 0 ? '' : undefined"
                    @click="emit('action', {type: 'chat.open', sessionId: chat.sessionId})"
                    @toggle-crew="emit('action', {type: 'chat.toggle', sessionId: chat.sessionId, open: !chat.open})"
                >
                    <template #ops>
                        <DropdownMenu :items="itemsOf(chat)" align="end" @select="(id: string) => onMenu(id, chat)">
                            <IconButton icon-class="i-lucide-ellipsis" size="xs" :title="t('messages.more')" :aria-label="t('messages.tree.chatMore', {title: chat.title})" :data-chat-more="chat.sessionId" />
                        </DropdownMenu>
                    </template>
                </AgentSessionRow>
                <Collapsible v-if="(chat.works?.length ?? 0) > 0" :open="chat.open">
                    <ul class="acv-tree__list" :aria-label="t('messages.tree.works', {title: chat.title})" :data-chat-works="chat.sessionId">
                        <li v-for="work in chat.works" :key="work.id">
                            <AgentSessionRow
                                :ref="isHighlight(chat, work) ? (revealHighlight as never) : undefined"
                                :title="work.title"
                                :time="work.time"
                                icon="i-lucide-split"
                                :level="2"
                                :status="WORK_STATUS[work.state]"
                                :lit="work.state === 'wait'"
                                :highlight="isHighlight(chat, work)"
                                :data-tree-work="work.id"
                                :data-work-state="work.state"
                                :data-work-highlight="isHighlight(chat, work) ? '' : undefined"
                                @click="emit('action', {type: 'work.show', sessionId: chat.sessionId, id: work.id})"
                            >
                                <template #note><span class="sr-only">{{ t(`work.states.${work.state}`) }}</span></template>
                                <template v-if="stoppable(work)" #ops>
                                    <IconButton icon-class="i-lucide-square" size="xs" :title="t('work.stop')" :aria-label="t('messages.tree.stop', {title: work.title})" :data-tree-stop="work.id" @click="emit('action', {type: 'work.stop', sessionId: chat.sessionId, id: work.id})" />
                                </template>
                            </AgentSessionRow>
                        </li>
                    </ul>
                </Collapsible>
            </li>
        </ul>
        <template v-if="main !== null && mainDone.length > 0">
            <button type="button" class="acv-tree__row acv-tree__row--quiet nb-ui-focus-ring-inset" :aria-label="main.open ? t('messages.tree.collapseWorks', {title: props.name}) : t('messages.tree.expandWorks', {title: props.name, count: mainDone.length})" :aria-expanded="main.open" :data-chat-toggle="main.sessionId" @click="emit('action', {type: 'chat.toggle', sessionId: main.sessionId, open: !main.open})">
                <span class="i-lucide-chevron-right acv-tree__turn" :class="{'is-open': main.open}" aria-hidden="true" />
                <span class="acv-tree__title">{{ t("messages.tree.finished", {count: mainDone.length}) }}</span>
            </button>
            <Collapsible :open="main.open">
                <ul class="acv-tree__list" :aria-label="t('messages.tree.works', {title: props.name})" :data-chat-works="main.sessionId">
                    <li v-for="work in mainDone" :key="work.id">
                        <AgentSessionRow
                            :ref="isHighlight(main, work) ? (revealHighlight as never) : undefined"
                            :title="work.title"
                            :time="work.time"
                            icon="i-lucide-split"
                            :level="1"
                            :status="WORK_STATUS[work.state]"
                            :highlight="isHighlight(main, work)"
                            :data-tree-work="work.id"
                            :data-work-state="work.state"
                            :data-work-highlight="isHighlight(main, work) ? '' : undefined"
                            @click="emit('action', {type: 'work.show', sessionId: main.sessionId, id: work.id})"
                        >
                            <template #note><span class="sr-only">{{ t(`work.states.${work.state}`) }}</span></template>
                        </AgentSessionRow>
                    </li>
                </ul>
            </Collapsible>
        </template>
        <p v-if="empty" class="acv-tree__note" data-chat-tree-empty>{{ t("messages.tree.empty") }}</p>
        <p v-if="props.tree.problem !== null" class="acv-tree__note acv-tree__note--failed" role="alert" data-chat-tree-problem>{{ props.tree.problem }}</p>
        <template v-if="props.tree.files !== null">
            <button type="button" class="acv-tree__row acv-tree__row--quiet nb-ui-focus-ring-inset" :aria-expanded="props.tree.files.open" :title="props.tree.files.attention ?? undefined" data-tree-files-toggle @click="emit('action', {type: 'files.toggle', open: !props.tree.files.open})">
                <span class="i-lucide-notebook-text acv-tree__icon" aria-hidden="true" />
                <span class="acv-tree__title">{{ t("messages.tree.files") }}</span>
                <span v-if="props.tree.files.attention !== null" class="acv-tree__dot acv-tree__dot--warning" data-tree-files-attention aria-hidden="true" />
                <span v-if="props.tree.files.attention !== null" class="sr-only">{{ props.tree.files.attention }}</span>
                <span class="i-lucide-chevron-right acv-tree__turn" :class="{'is-open': props.tree.files.open}" aria-hidden="true" />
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
                        <span class="i-lucide-chevron-right acv-tree__turn" :class="{'is-open': props.tree.files.memory.open}" aria-hidden="true" />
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
    font-size: var(--text-sm);
}

.acv-tree__list {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 人设与记忆、做完的活：比会话行淡一档的开关，文字与第 1 层的标题对齐。 */
.acv-tree__row {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    height: 28px;
    padding: 0 8px 0 43px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-secondary);
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-tree__row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    color: var(--text-main);
}

.acv-tree__row--quiet {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-tree__row--work {
    padding-inline-start: 63px;
}

.acv-tree__row--memory {
    padding-inline-start: 83px;
}

.acv-tree__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-tree__turn {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    margin-inline: 1px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-tree__turn.is-open {
    transform: rotate(90deg);
}

.acv-tree__title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-tree__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
}

.acv-tree__rename {
    display: flex;
    align-items: center;
    height: 28px;
    padding: 0 6px 0 60px;
}

.acv-tree__note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
    margin: 0;
    padding: 4px 8px 4px 67px;
    color: var(--text-muted);
    font-size: var(--text-xs);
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
