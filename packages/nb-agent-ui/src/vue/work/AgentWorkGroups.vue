<script setup lang="ts">
/**
 * “会话”视图里按 bot 分组的派出去的活（同名 .md，docs/specs/agent/conversation.md 输出 82）。纯受控：组、活、展开与否都由宿主给，
 * 这里只记哪几组的“还有 N 件做完的”点开了。
 */
import {computed, nextTick, ref, watch} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import type {AgentLocale, AgentWorkGroup, AgentWorkState, AgentWorkView} from "../../types";
import {provideAgentText} from "../text";

const props = withDefaults(defineProps<{
    groups: readonly AgentWorkGroup[];
    highlight?: {readonly groupKey: string; readonly workId: string} | null;
    locale?: AgentLocale;
}>(), {highlight: null, locale: undefined});
const emit = defineEmits<{
    "toggle-group": [key: string, expanded: boolean];
    "show-work": [key: string, workId: string];
    "stop-work": [key: string, workId: string];
    "retry-group": [key: string];
}>();

const {t} = provideAgentText(() => props.locale);

const ICON: Readonly<Record<AgentWorkState, string>> = {
    wait: "i-lucide-hand",
    run: "i-lucide-loader-circle animate-spin",
    fail: "i-lucide-circle-alert",
    stop: "i-lucide-circle-pause",
    done: "i-lucide-circle-check",
};
/** 做完的多于这么多件时只露 `DONE_SHOWN` 件。 */
const DONE_FOLD = 4;
const DONE_SHOWN = 3;

const doneOpen = ref<ReadonlySet<string>>(new Set());
const brokenAvatars = ref<ReadonlySet<string>>(new Set());

function rowsOf(group: AgentWorkGroup): {readonly shown: readonly AgentWorkView[]; readonly hidden: number} {
    const unfinished = group.works.filter((work) => work.state !== "done");
    const done = group.works.filter((work) => work.state === "done");
    const highlighted = props.highlight?.groupKey === group.key ? props.highlight.workId : null;
    if (done.length <= DONE_FOLD || doneOpen.value.has(group.key) || done.slice(DONE_SHOWN).some((work) => work.id === highlighted)) return {shown: [...unfinished, ...done], hidden: 0};
    return {shown: [...unfinished, ...done.slice(0, DONE_SHOWN)], hidden: done.length - DONE_SHOWN};
}
const unfinishedOf = (group: AgentWorkGroup): number => group.works.filter((work) => work.state !== "done").length;
const initial = (name: string): string => Array.from(name.trim())[0] ?? "?";

const rootRef = ref<HTMLElement | null>(null);
const rows = computed(() => props.groups.map((group) => ({group, ...rowsOf(group)})));

// 要标的那一行：所在的组收着时先展开，挂上后滚进可见处。
watch(() => [props.highlight?.groupKey, props.highlight?.workId] as const, async ([key, workId]) => {
    if (key === undefined || workId === undefined) return;
    const group = props.groups.find((entry) => entry.key === key);
    if (group !== undefined && !group.expanded) emit("toggle-group", key, true);
    await nextTick();
    await nextTick();
    rootRef.value?.querySelector<HTMLElement>(`[data-work-row="${CSS.escape(workId)}"]`)?.scrollIntoView({block: "nearest"});
}, {immediate: true});
</script>

<template>
    <div v-if="props.groups.length > 0" ref="rootRef" class="acv-groups" data-work-groups>
        <section v-for="{group, shown, hidden} in rows" :key="group.key" class="acv-groups__group" :data-work-group-key="group.key">
            <button type="button" class="acv-groups__head nb-ui-focus-ring-inset" :aria-expanded="group.expanded" data-work-group @click="emit('toggle-group', group.key, !group.expanded)">
                <img v-if="group.avatar !== undefined && !brokenAvatars.has(group.avatar)" :src="group.avatar" alt="" class="acv-groups__avatar" @error="brokenAvatars = new Set([...brokenAvatars, group.avatar])">
                <span v-else class="acv-groups__avatar acv-groups__avatar--initial" aria-hidden="true">{{ initial(group.name) }}</span>
                <span class="acv-groups__name">{{ group.name }}</span>
                <span v-if="!group.expanded && unfinishedOf(group) > 0" class="acv-groups__count" data-work-group-count>{{ t("work.unfinished", {n: unfinishedOf(group)}) }}</span>
                <span class="acv-groups__fill" aria-hidden="true" />
                <span class="i-lucide-chevron-down acv-groups__chevron" :class="{'is-open': group.expanded}" aria-hidden="true" />
            </button>
            <div v-if="group.expanded" class="acv-groups__body">
                <p v-if="group.state.kind === 'loading'" class="acv-groups__note">{{ t("messages.loading") }}</p>
                <div v-else-if="group.state.kind === 'failed'" class="acv-groups__failed" role="alert" :data-work-group-failed="group.key">
                    <span>{{ group.state.message }}</span>
                    <Button size="sm" :data-work-group-retry="group.key" @click="emit('retry-group', group.key)">{{ t("messages.retry") }}</Button>
                </div>
                <div v-for="work in shown" :key="work.id" class="acv-groups__item" :class="{'is-highlight': props.highlight?.groupKey === group.key && props.highlight.workId === work.id}">
                    <button
                        type="button"
                        class="acv-groups__row nb-ui-focus-ring-inset"
                        :data-work-row="work.id"
                        :data-work-state="work.state"
                        :data-work-highlight="props.highlight?.groupKey === group.key && props.highlight.workId === work.id ? '' : undefined"
                        @click="emit('show-work', group.key, work.id)"
                    >
                        <span :class="[ICON[work.state], `acv-groups__icon acv-groups__icon--${work.state}`]" aria-hidden="true" />
                        <span class="acv-groups__text">
                            <span class="acv-groups__title">{{ work.title }}</span>
                            <span v-if="work.line !== ''" class="acv-groups__line" :class="`acv-groups__line--${work.state}`">{{ work.line }}</span>
                        </span>
                        <span class="acv-groups__time">{{ work.time }}</span>
                        <span class="sr-only">{{ t(`work.states.${work.state}`) }}</span>
                    </button>
                    <button v-if="work.state === 'run'" type="button" class="acv-groups__stop nb-ui-focus-ring" :aria-label="t('work.stop')" :title="t('work.stop')" data-work-row-stop @click="emit('stop-work', group.key, work.id)">
                        <span class="i-lucide-square" aria-hidden="true" />
                    </button>
                </div>
                <button v-if="hidden > 0" type="button" class="acv-groups__more nb-ui-focus-ring-inset" data-work-done-more @click="doneOpen = new Set([...doneOpen, group.key])">
                    {{ t("work.doneHidden", {n: hidden}) }}
                </button>
            </div>
        </section>
    </div>
</template>

<style scoped>
.acv-groups {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-bottom: 4px;
    font-size: var(--text-xs);
}

.acv-groups__head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px;
    border-radius: var(--radius-control);
    text-align: start;
}

.acv-groups__head:hover {
    background: var(--bg-hover);
}

.acv-groups__avatar {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    object-fit: cover;
}

.acv-groups__avatar--initial {
    display: grid;
    place-items: center;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
}

.acv-groups__name {
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-groups__count {
    flex-shrink: 0;
    color: var(--text-muted);
}

.acv-groups__fill {
    flex: 1;
}

.acv-groups__chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transform: rotate(-90deg);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.acv-groups__chevron.is-open {
    transform: none;
}

.acv-groups__body {
    display: flex;
    flex-direction: column;
}

.acv-groups__item {
    position: relative;
    display: flex;
    align-items: stretch;
    border-radius: var(--radius-control);
}

.acv-groups__item:hover,
.acv-groups__item:focus-within {
    background: var(--bg-hover);
}

.acv-groups__item.is-highlight {
    background: var(--accent-bg);
}

.acv-groups__row {
    display: flex;
    flex: 1;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
    padding: 6px 8px 6px 16px;
    text-align: start;
}

.acv-groups__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
}

.acv-groups__icon--wait {
    color: var(--status-warning);
}

.acv-groups__icon--run {
    color: var(--accent-text);
}

.acv-groups__icon--fail {
    color: var(--status-danger);
}

.acv-groups__icon--stop,
.acv-groups__icon--done {
    color: var(--text-muted);
}

.acv-groups__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.acv-groups__title,
.acv-groups__line {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-groups__title {
    color: var(--text-main);
    font-size: var(--text-sm);
}

.acv-groups__line {
    color: var(--text-muted);
}

.acv-groups__line--wait {
    color: var(--status-warning);
}

.acv-groups__line--fail {
    color: var(--status-danger);
}

.acv-groups__time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 在做的行悬停或聚焦时露出“停掉”，占时间的位置。 */
.acv-groups__stop {
    position: absolute;
    top: 6px;
    right: 6px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-secondary);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-groups__item:hover .acv-groups__stop,
.acv-groups__item:focus-within .acv-groups__stop {
    opacity: 1;
}

@media (hover: none) {
    .acv-groups__stop {
        opacity: 1;
    }
}

.acv-groups__more {
    align-self: flex-start;
    margin-left: 38px;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
}

.acv-groups__more:hover {
    background: var(--bg-hover);
}

.acv-groups__note {
    margin: 0;
    padding: 4px 16px;
    color: var(--text-muted);
}

.acv-groups__failed {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 16px;
    color: var(--status-danger);
}
</style>
