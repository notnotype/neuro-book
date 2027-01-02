<script setup lang="ts">
/** 行内轻舱多行完整可读历史抽屉（同名 .md）：完整呈现提问、回复/改稿结果、时间与摘录，支持复制与切会话。 */
import {Button, DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef} from "vue";

import type {InlineSaid, InlineSessionSummary} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = withDefaults(defineProps<{
    /** 已说过的记录，按先后。 */
    said: readonly InlineSaid[];
    /** 正在写、有话排着时不能新建或切会话。 */
    renewable: boolean;
    /** 当前会话标题。 */
    sessionTitle?: string;
    /** 可切换的历史会话列表。 */
    sessions?: readonly InlineSessionSummary[];
    /** 当前会话 id。 */
    activeSessionId?: string | null;
}>(), {sessionTitle: "", sessions: () => [], activeSessionId: null});

const emit = defineEmits<{
    (event: "renew"): void;
    (event: "switchSession", sessionId: string): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

const copiedId = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
    if (copiedTimer !== null) clearTimeout(copiedTimer);
});

const askedOf = (item: InlineSaid): string =>
    item.text.trim() || text(item.task === "chat" ? "ai.mode.chat.label" : item.task === "continue" || item.task === "bridge" || item.task === "beat" ? "ai.byPlanInsert" : "ai.talk.plain");

const quoteOf = (item: InlineSaid): string =>
    item.places.filter(({quote}) => quote !== "").map(({quote}) => `“${quote}”`).join(" ");

const writtenOf = (item: InlineSaid): string => {
    const edited = item.places.flatMap((place) => (place.text !== null && place.text.trim() !== "" ? [place.text] : [])).join("\n\n");
    if (edited !== "") return edited;
    return item.reply?.trim() ?? "";
};

const resultOf = (item: InlineSaid): string => {
    if (item.task === "chat") return item.reply?.trim() || text(item.state === "stopped" ? "ai.talk.stopped" : "ai.talk.failed");
    if (item.reply !== null && item.reply.trim() !== "") return item.reply.trim();
    const written = writtenOf(item);
    if (written !== "") return written;
    return text(item.state === "stopped" ? "ai.talk.stopped" : "ai.talk.failed");
};

const excerptOf = (item: InlineSaid): string => {
    if (item.task === "chat") return quoteOf(item);
    const edited = item.places.flatMap((place) => (place.text !== null && place.text.trim() !== "" ? [place.text] : [])).join("\n\n");
    if (item.reply !== null && item.reply.trim() !== "" && edited !== "") return edited;
    return quoteOf(item);
};

const statusLabelOf = (item: InlineSaid): string => {
    if (item.state === "done") return text("ai.history.statusDone");
    if (item.state === "stopped") return text("ai.history.statusStopped");
    return text("ai.history.statusFailed");
};

const formatTime = (timestamp: number): string => {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
    const date = new Date(timestamp);
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

const sessionMenuItems = computed<DropdownMenuItemData[]>(() =>
    props.sessions.map((item) => ({
        id: item.id,
        label: item.title || text("ai.session.untitled"),
        shortcut: item.turns > 0 ? text("ai.session.turns", {count: item.turns}) : undefined,
        type: "radio",
        group: "inline-said-session",
        checked: item.id === props.activeSessionId,
    })),
);

async function copyItem(item: InlineSaid): Promise<void> {
    const content = writtenOf(item);
    if (content === "") return;
    try {
        await navigator.clipboard?.writeText(content);
    } catch {
        // 剪贴板不可用时静默降级，不中断交互。
    }
    copiedId.value = item.id;
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
        copiedId.value = null;
        copiedTimer = null;
    }, 1200);
}

const list = useTemplateRef<HTMLElement>("list");
onMounted(async () => {
    await nextTick();
    if (list.value !== null) list.value.scrollTop = list.value.scrollHeight;
});
</script>

<template>
    <section class="markdown-ai-said" :aria-label="text('ai.talk.label')" data-inline-ai-said>
        <header class="markdown-ai-said__head">
            <span class="markdown-ai-said__title">
                {{ props.sessionTitle !== "" ? text("ai.history.titleWithSession", {title: props.sessionTitle}) : text("ai.talk.label") }}
            </span>
            <div class="markdown-ai-said__actions">
                <DropdownMenu
                    v-if="sessionMenuItems.length > 1"
                    :items="sessionMenuItems"
                    side="bottom"
                    align="end"
                    :side-offset="6"
                    menu-class="w-[256px]"
                    :disabled="!props.renewable"
                    @select="(id) => emit('switchSession', id)"
                >
                    <Button size="xs" variant="ghost" :disabled="!props.renewable" data-inline-ai-history-switch>
                        {{ text("ai.history.switchSession") }}
                    </Button>
                </DropdownMenu>
                <Button size="xs" variant="ghost" icon-class="i-lucide-plus" :disabled="!props.renewable" data-inline-ai-renew @click="emit('renew')">
                    {{ text("ai.talk.renew") }}
                </Button>
            </div>
        </header>
        <div v-if="props.said.length === 0" class="markdown-ai-said__empty">
            {{ text("ai.history.empty") }}
        </div>
        <ol v-else ref="list" class="markdown-ai-said__list">
            <li v-for="item in props.said" :key="item.id" class="markdown-ai-said__item" data-inline-ai-said-item>
                <div class="markdown-ai-said__top">
                    <p class="markdown-ai-said__prompt">{{ askedOf(item) }}</p>
                    <div class="markdown-ai-said__meta">
                        <span v-if="formatTime(item.createdAt) !== ''" class="markdown-ai-said__time">{{ formatTime(item.createdAt) }}</span>
                        <span v-if="item.state !== 'done'" class="markdown-ai-said__status" :data-state="item.state">{{ statusLabelOf(item) }}</span>
                        <Button
                            v-if="writtenOf(item) !== ''"
                            size="xs"
                            variant="ghost"
                            class="markdown-ai-said__copy"
                            data-inline-ai-said-copy
                            @click="void copyItem(item)"
                        >
                            {{ copiedId === item.id ? text("ai.lost.copied") : text("ai.history.copy") }}
                        </Button>
                    </div>
                </div>
                <p class="markdown-ai-said__result" :data-empty="writtenOf(item) === '' ? '' : undefined">{{ resultOf(item) }}</p>
                <p v-if="excerptOf(item) !== ''" class="markdown-ai-said__excerpt">{{ excerptOf(item) }}</p>
            </li>
        </ol>
    </section>
</template>

<style scoped>
.markdown-ai-said {
    display: flex;
    min-height: 0;
    flex-direction: column;
}

.markdown-ai-said__head {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px 4px 14px;
    background: var(--cabin-drawer-bg, var(--surface-subtle-on-paper));
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.markdown-ai-said__title {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-said__actions {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
}

.markdown-ai-said__empty {
    padding: 6px 12px 10px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.markdown-ai-said__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 2px 10px 10px 14px;
    list-style: none;
}

.markdown-ai-said__item {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 4px;
    padding: 8px 0;
}

.markdown-ai-said__item + .markdown-ai-said__item {
    position: relative;
}

.markdown-ai-said__item + .markdown-ai-said__item::before {
    position: absolute;
    top: 0;
    right: 4px;
    left: 4px;
    height: 1px;
    background: color-mix(in srgb, var(--divider) 65%, transparent);
    content: "";
    pointer-events: none;
}

.markdown-ai-said__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
}

.markdown-ai-said__prompt {
    min-width: 0;
    flex: 1;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.markdown-ai-said__meta {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
}

.markdown-ai-said__time {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-said__status {
    padding: 1px 6px;
    border-radius: calc(var(--radius-tag) - 1px);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
}

.markdown-ai-said__status[data-state="done"] {
    background: var(--status-success-bg);
    color: var(--status-success);
}

.markdown-ai-said__status[data-state="failed"] {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}

.markdown-ai-said__copy {
    height: 20px;
    padding-inline: 6px;
}

.markdown-ai-said__result {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.58;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.markdown-ai-said__result[data-empty] {
    color: var(--text-muted);
}

.markdown-ai-said__excerpt {
    margin: 0;
    padding: 2px 0 2px 8px;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-emphasis);
    font-size: var(--text-xs);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
</style>
