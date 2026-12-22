<script setup lang="ts">
/**
 * 名单加号的浮层内容（同名 .md，docs/specs/bots/view.md 输出 10）。纯受控：预设、在建哪一个、哪一个出了问题都由宿主给。
 */
import {computed} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";

import type {AgentLocale, MessagesAddBot} from "../../types";
import {provideAgentText} from "../text";

const props = withDefaults(defineProps<{state: MessagesAddBot; locale?: AgentLocale}>(), {locale: undefined});
const emit = defineEmits<{create: [presetId: string]; retry: []}>();

const {t} = provideAgentText(() => props.locale);

const loading = computed(() => props.state.presets.kind === "loading");
const loadingShown = useDelayedVisibility(loading);
const items = computed(() => (props.state.presets.kind === "ready" ? props.state.presets.items : []));
const initial = (name: string): string => Array.from(name.trim())[0] ?? "?";
</script>

<template>
    <div class="acv-add-bot__body" data-add-bot>
        <Transition name="acv-add-bot-swap" mode="out-in">
            <p v-if="props.state.presets.kind === 'loading'" key="loading" class="acv-add-bot__note" :class="{'is-hidden': !loadingShown}" data-add-bot-loading>{{ t("messages.addBotLoading") }}</p>
            <div v-else-if="props.state.presets.kind === 'failed'" key="failed" class="acv-add-bot__failed" role="alert" data-add-bot-failed>
                <span>{{ props.state.presets.message }}</span>
                <Button size="sm" data-add-bot-retry @click="emit('retry')">{{ t("messages.retry") }}</Button>
            </div>
            <p v-else-if="items.length === 0" key="empty" class="acv-add-bot__note" data-add-bot-empty>{{ t("messages.addBotEmpty") }}</p>
            <ul v-else key="list" class="acv-add-bot__list">
                <li v-for="item in items" :key="item.id">
                    <button
                        type="button"
                        class="acv-add-bot__row nb-ui-focus-ring-inset"
                        :disabled="props.state.creating !== null && props.state.creating !== item.id"
                        :aria-busy="props.state.creating === item.id ? 'true' : undefined"
                        :data-add-bot-preset="item.id"
                        @click="props.state.creating === null && emit('create', item.id)"
                    >
                        <span class="acv-add-bot__glyph" aria-hidden="true">{{ initial(item.name) }}</span>
                        <span class="acv-add-bot__name">{{ item.name }}</span>
                        <Transition name="acv-add-bot-swap">
                            <span v-if="props.state.creating === item.id" class="i-lucide-loader-circle acv-add-bot__spin" aria-hidden="true" />
                        </Transition>
                        <span v-if="props.state.creating === item.id" class="sr-only" role="status">{{ t("messages.addBotCreating", {name: item.name}) }}</span>
                    </button>
                    <Transition name="nb-ui-expand">
                        <div v-if="props.state.problem?.presetId === item.id" class="nb-ui-expand">
                            <p class="acv-add-bot__problem" role="alert" data-add-bot-problem>{{ props.state.problem.message }}</p>
                        </div>
                    </Transition>
                </li>
            </ul>
        </Transition>
    </div>
</template>

<style scoped>
.acv-add-bot__body {
    width: 240px;
    font-size: var(--text-sm);
}

.acv-add-bot__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

.acv-add-bot__row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 40px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.acv-add-bot__row:hover:not(:disabled) {
    background: var(--bg-hover);
}

.acv-add-bot__row:active:not(:disabled) {
    background: var(--overlay-item-active);
}

.acv-add-bot__row:disabled {
    cursor: default;
    opacity: 0.5;
}

.acv-add-bot__glyph {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.acv-add-bot__name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-add-bot__spin {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    animation: acv-add-bot-spin 1s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
    .acv-add-bot__spin {
        animation: none;
    }
}

@keyframes acv-add-bot-spin {
    to {
        transform: rotate(360deg);
    }
}

.acv-add-bot__note {
    margin: 0;
    padding: 8px;
    color: var(--text-muted);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-add-bot__note.is-hidden {
    opacity: 0;
}

.acv-add-bot__failed {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    color: var(--text-secondary);
}

.acv-add-bot__problem {
    margin: 0;
    padding: 0 8px 6px 44px;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.acv-add-bot-swap-enter-active,
.acv-add-bot-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-add-bot-swap-enter-from,
.acv-add-bot-swap-leave-to {
    opacity: 0;
}
</style>
