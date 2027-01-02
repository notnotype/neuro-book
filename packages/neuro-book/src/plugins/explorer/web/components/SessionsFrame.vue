<script setup lang="ts">
/** 会话视图在树之外的部分（同名 .md）。 */
import {Button, Input, Spinner} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {SessionsViewState} from "../sessions/view-state";
import {useExplorerText} from "../text";
import "nbook/ui/sidebar/sidebar-paper.css";

const props = defineProps<{state: SessionsViewState | null}>();
const emit = defineEmits<{
    (event: "search", query: string): void;
    (event: "retry"): void;
    (event: "new-conversation"): void;
    (event: "view-all"): void;
}>();

const text = useExplorerText();

const all = computed(() => props.state?.scope === "all");
/** 没有会话可列时画哪一种；有会话时为 null。 */
const surface = computed((): "loading" | "error" | "open" | "all" | "search" | null => {
    const state = props.state;
    if (state === null || state.count > 0) return null;
    if (state.scope === "open") return "open";
    if (state.status === "loading") return "loading";
    if (state.status === "failed") return "error";
    // 还没发出首批（没有来源）时按空态画。
    return state.query.trim() === "" ? "all" : "search";
});
const footer = computed((): "loading" | "error" | "progress" | "done" => {
    const state = props.state;
    if (state?.status === "loading") return "loading";
    if (state?.status === "failed") return "error";
    return state?.hasMore === true ? "progress" : "done";
});
const failure = computed(() => text(props.state?.context === "more" ? "sessions.moreFailed" : props.state?.context === "search" ? "sessions.searchFailed" : "sessions.loadFailed"));
const loading = computed(() => text(props.state?.context === "more" ? "sessions.loadingMore" : props.state?.context === "search" ? "sessions.searching" : "sessions.loading"));

/** 播报：没取成说一次，之后取成了说一句恢复。 */
const alert = ref("");
const status = ref("");
watch(() => (all.value ? props.state?.status : undefined), (now, before) => {
    if (now === "loading") {
        // 再取一次又失败时要重新说：文字没变的话读屏听不到。
        alert.value = alert.value === "" ? "" : " ";
    } else if (now === "failed") {
        alert.value = failure.value;
        status.value = "";
    } else if (now === "ready" && alert.value !== "") {
        alert.value = "";
        status.value = text("sessions.recovered");
    } else if (before === "ready") {
        status.value = "";
    }
});

const search = ref<HTMLElement | null>(null);
/** “重试”按下后自己就不在了：焦点交给搜索框，不掉到页面上。 */
const retry = (): void => {
    search.value?.querySelector("input")?.focus();
    emit("retry");
};
const clearSearch = (): void => {
    emit("search", "");
    search.value?.querySelector("input")?.focus();
};
</script>

<template>
    <slot v-if="state === null"></slot>
    <div v-else class="flex min-h-0 min-w-0 flex-col">
        <span class="sr-only" role="alert">{{ alert }}</span>
        <span class="sr-only" role="status">{{ status }}</span>
        <div v-if="all" ref="search" class="shrink-0 px-2 pb-1.5 pt-0.5" data-session-search @keydown.esc="state.query === '' || (emit('search', ''), $event.preventDefault())">
            <Input
                :model-value="state.query"
                type="search"
                size="sm"
                icon-class="i-lucide-search"
                :placeholder="text('sessions.search')"
                :aria-label="text('sessions.search')"
                clearable
                :clear-label="text('sessions.clearSearch')"
                @update:model-value="(value: string) => emit('search', value)"
            />
        </div>
        <!-- 没有开着的对话是常态：一行提示条，不占一大块。 -->
        <div v-if="surface === 'open'" class="sessions-strip" data-session-empty="open">
            <p class="sessions-strip__text">{{ text("sessions.noneOpen") }}</p>
            <template v-if="state.available">
                <button type="button" class="sessions-strip__action nb-ui-focus-ring-inset" data-session-action="new" @click="emit('new-conversation')">{{ text("sessions.newConversation") }}</button>
                <button type="button" class="sessions-strip__action nb-ui-focus-ring-inset" data-session-action="view-all" @click="emit('view-all')">{{ text("sessions.viewAll") }}</button>
            </template>
        </div>
        <Transition v-else name="sessions-swap" mode="out-in">
            <div v-if="surface !== null" :key="surface" class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto px-3 py-2 text-center text-xs text-[var(--text-secondary)]" :data-session-empty="surface === 'all' || surface === 'search' ? surface : undefined" :data-session-error="surface === 'error' ? state.context : undefined">
                <Spinner v-if="surface === 'loading'" size="sm" :label="loading" show-label />
                <template v-else-if="surface === 'error'">
                    <p class="m-0">{{ failure }}</p>
                    <Button size="xs" variant="accent" data-session-action="retry" @click="retry">{{ text("sessions.retry") }}</Button>
                </template>
                <template v-else>
                    <p class="m-0">{{ text(surface === "search" ? "sessions.noMatch" : "sessions.none") }}</p>
                    <div v-if="state.available" class="flex flex-wrap items-center justify-center gap-1">
                        <Button v-if="surface === 'search'" size="xs" variant="subtle" data-session-action="clear-search" @click="clearSearch">{{ text("sessions.clearSearch") }}</Button>
                        <Button v-else size="xs" variant="subtle" data-session-action="new" @click="emit('new-conversation')">{{ text("sessions.newConversation") }}</Button>
                    </div>
                </template>
            </div>
            <div v-else key="list" class="grid min-h-0 flex-1" :class="all ? 'grid-rows-[minmax(0,1fr)_auto]' : 'grid-rows-[minmax(0,1fr)]'">
                <slot></slot>
                <div v-if="all" class="flex h-7 items-center justify-center overflow-hidden border-t-[length:var(--border-w)] border-[var(--divider)] px-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]" :data-session-footer="footer" :data-session-error="footer === 'error' ? 'more' : undefined">
                    <Transition name="sessions-swap" mode="out-in">
                        <Spinner v-if="footer === 'loading'" key="loading" size="sm" :label="loading" show-label />
                        <span v-else-if="footer === 'error'" key="error" class="flex min-w-0 items-center">
                            <span class="truncate">{{ failure }}</span>
                            <Button size="xs" variant="accent" focus-ring="inset" data-session-action="retry" @click="retry">{{ text("sessions.retry") }}</Button>
                        </span>
                        <span v-else-if="footer === 'progress'" key="progress" class="truncate">{{ text("sessions.progress", {loaded: state.count, total: state.total}) }}</span>
                        <span v-else key="done" class="truncate">{{ text("sessions.all", {total: state.total}) }}</span>
                    </Transition>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.sessions-strip {
    display: flex;
    height: 40px;
    flex: none;
    align-items: center;
    margin-inline: 8px;
    padding: 0 6px 0 12px;
    border-radius: 10px;
    background: var(--side-tile);
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.sessions-strip__text {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    margin: 0;
    text-overflow: ellipsis;
}

.sessions-strip__action {
    height: 26px;
    flex: none;
    padding-inline: 6px;
    border-radius: var(--radius-control);
    color: var(--accent-text);
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.sessions-strip__action:hover {
    background: var(--accent-bg);
}

.sessions-swap-enter-active,
.sessions-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sessions-swap-enter-from,
.sessions-swap-leave-to {
    opacity: 0;
}
</style>
