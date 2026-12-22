<script setup lang="ts">
/**
 * 输入框上面“派出去的活”那一条（同名 .md，docs/specs/agent/conversation.md 输出 83）：汇总、清单、看一件。纯受控：活与经过都由宿主写好，
 * 这里只画、只发 `work.*` 动作；停靠区由外面经 `dock` 插槽放进来。
 */
import {computed, nextTick, ref, watch} from "vue";
import {Button, IconButton, Tooltip} from "@notnotype/nb-ui/components";

import type {AgentLocale, AgentViewAction, AgentWorkState, AgentWorkTrayView, AgentWorkView} from "../../types";
import {provideAgentText} from "../text";

type WorkAction = Extract<AgentViewAction, {type: `work.${string}`}>;

const props = withDefaults(defineProps<{tray: AgentWorkTrayView; locale?: AgentLocale}>(), {locale: undefined});
const emit = defineEmits<{action: [action: WorkAction]}>();
defineSlots<{dock?: () => unknown}>();

const {t} = provideAgentText(() => props.locale);

const ICON: Readonly<Record<AgentWorkState, string>> = {
    wait: "i-lucide-hand",
    run: "i-lucide-loader-circle animate-spin",
    fail: "i-lucide-circle-alert",
    stop: "i-lucide-circle-pause",
    done: "i-lucide-circle-check",
};

const counts = computed(() => {
    const counted: Record<AgentWorkState, number> = {wait: 0, run: 0, fail: 0, stop: 0, done: 0};
    for (const work of props.tray.works) counted[work.state] += 1;
    return counted;
});
/** 都不在等、不在做：写“N 件都完了”和“收走”。 */
const settled = computed(() => counts.value.wait === 0 && counts.value.run === 0);
const parts = computed(() => (["wait", "run", "fail"] as const).filter((state) => counts.value[state] > 0).map((state) => ({state, text: t(`work.${state}`, {n: counts.value[state]})})));

const view = computed((): "summary" | "list" | "item" => (props.tray.detail !== null ? "item" : props.tray.open ? "list" : "summary"));
const current = computed((): AgentWorkView | null => (props.tray.detail === null ? null : props.tray.works.find((work) => work.id === props.tray.detail?.id) ?? null));
/** 看一件时停靠区让开（审批卡高，会把经过挤出卡外）；看的正是等你的那件时留着，来这里就是为了答它。 */
const showDock = computed(() => view.value !== "item" || current.value?.state === "wait");

/** 做完的多于 2 件时收起来；组件自己记，换会话时宿主重建组件。 */
const doneOpen = ref(false);
const unfinished = computed(() => props.tray.works.filter((work) => work.state !== "done"));
const done = computed(() => props.tray.works.filter((work) => work.state === "done"));
const doneFolded = computed(() => done.value.length > 2 && !doneOpen.value);

// ─── 焦点 ────────────────────────────────────────────────────────────────

const rootRef = ref<HTMLElement | null>(null);
/** 从清单点进去的那一件：返回时焦点回到它的行。 */
let returnTo: string | null = null;
/**
 * 换了一面之后焦点要去的那一面。清单与“看一件”是 out-in 的过渡：旧的一面退场完新的才挂上，
 * 下一拍可能还找不到新的一面，就留着等过渡的 after-enter 再放；“看一件”要等经过读到才挂上时同理。
 */
let focusPending: "item" | "list" | null = null;
watch(view, async (next, previous) => {
    focusPending = next === "item" ? "item" : previous === "item" && next === "list" ? "list" : null;
    await nextTick();
    placeFocus();
});

function placeFocus(): void {
    const root = rootRef.value;
    if (root === null || focusPending === null) return;
    if (focusPending === "item") {
        const back = root.querySelector<HTMLElement>("[data-work-item] [data-work-back]");
        if (back === null) return;
        back.focus();
    } else {
        if (root.querySelector("[data-work-list]") === null) return;
        const row = returnTo === null ? null : root.querySelector<HTMLElement>(`[data-work-row="${CSS.escape(returnTo)}"]`);
        (row ?? root.querySelector<HTMLElement>("[data-work-summary]"))?.focus();
    }
    focusPending = null;
}

function show(id: string): void {
    returnTo = id;
    emit("action", {type: "work.show", id});
}
</script>

<template>
    <section ref="rootRef" class="acv-work" :aria-label="t('work.label')" data-work-tray :data-work-tray-state="view">
        <div v-if="!props.tray.dismissed" class="acv-work__summary-row">
            <button
                type="button"
                class="acv-work__summary nb-ui-focus-ring-inset"
                :aria-expanded="props.tray.open"
                :aria-label="props.tray.open ? t('work.collapse') : t('work.expand')"
                data-work-summary
                @click="emit('action', {type: 'work.toggle', open: !props.tray.open})"
            >
                <template v-if="settled">
                    <span class="i-lucide-circle-check acv-work__icon acv-work__icon--done" aria-hidden="true" />
                    <span class="acv-work__part">{{ t("work.allDone", {n: props.tray.works.length}) }}</span>
                </template>
                <span v-for="part in parts" :key="part.state" class="acv-work__part" :data-work-count="part.state">
                    <span :class="[ICON[part.state], `acv-work__icon acv-work__icon--${part.state}`]" aria-hidden="true" />
                    {{ part.text }}
                </span>
                <span class="acv-work__fill" aria-hidden="true" />
                <span class="i-lucide-chevron-down acv-work__chevron" :class="{'is-open': props.tray.open}" aria-hidden="true" />
            </button>
            <Button v-if="settled" size="sm" variant="ghost" data-work-dismiss @click="emit('action', {type: 'work.dismiss'})">{{ t("work.dismiss") }}</Button>
        </div>
        <slot v-if="showDock" name="dock" />
        <Transition name="acv-work-swap" mode="out-in" @after-enter="placeFocus">
            <div v-if="view === 'list'" key="list" class="acv-work__list" data-work-list>
                <button
                    v-for="work in [...unfinished, ...(doneFolded ? [] : done)]"
                    :key="work.id"
                    type="button"
                    class="acv-work__row nb-ui-focus-ring-inset"
                    :data-work-row="work.id"
                    :data-work-state="work.state"
                    @click="show(work.id)"
                >
                    <span :class="[ICON[work.state], `acv-work__icon acv-work__icon--${work.state}`]" aria-hidden="true" />
                    <span class="acv-work__body">
                        <span class="acv-work__title">{{ work.title }}</span>
                        <span v-if="work.line !== ''" class="acv-work__line" :class="`acv-work__line--${work.state}`">{{ work.line }}</span>
                    </span>
                    <span class="acv-work__time">{{ work.time }}</span>
                    <span class="sr-only">{{ t(`work.states.${work.state}`) }}</span>
                </button>
                <button v-if="doneFolded" type="button" class="acv-work__more nb-ui-focus-ring-inset" data-work-done-more @click="doneOpen = true">
                    {{ t("work.doneMore", {n: done.length}) }}
                    <span class="i-lucide-chevron-down" aria-hidden="true" />
                </button>
            </div>
            <div v-else-if="view === 'item' && props.tray.detail !== null" key="item" class="acv-work__item" data-work-item>
                <header class="acv-work__item-head">
                    <IconButton size="sm" icon-class="i-lucide-arrow-left" :aria-label="t('work.back')" :title="t('work.back')" data-work-back @click="emit('action', {type: 'work.show', id: null})" />
                    <span class="acv-work__body">
                        <span class="acv-work__title acv-work__title--strong">{{ current?.title ?? "" }}</span>
                        <span v-if="current !== null" class="acv-work__line" :class="`acv-work__line--${current.state}`">
                            <span :class="[ICON[current.state], `acv-work__icon acv-work__icon--small acv-work__icon--${current.state}`]" aria-hidden="true" />
                            {{ t(`work.states.${current.state}`) }}<template v-if="current.time !== ''">，{{ current.time }}</template>
                        </span>
                    </span>
                    <Tooltip v-if="props.tray.detail.actions.viewInSessions" :text="t('work.viewInSessions')" side="top">
                        <IconButton size="sm" icon-class="i-lucide-list-tree" :aria-label="t('work.viewInSessions')" data-work-view-in-sessions @click="emit('action', {type: 'work.viewInSessions', id: props.tray.detail.id})" />
                    </Tooltip>
                    <Tooltip v-if="props.tray.detail.actions.openSession" :text="t('work.openSession')" side="top">
                        <IconButton size="sm" icon-class="i-lucide-maximize-2" :aria-label="t('work.openSession')" data-work-open-session @click="emit('action', {type: 'work.openSession', id: props.tray.detail.id})" />
                    </Tooltip>
                </header>
                <p v-if="props.tray.detail.steps === null" class="acv-work__note" data-work-steps-loading>{{ t("work.stepsLoading") }}</p>
                <p v-else-if="props.tray.detail.steps.length === 0 && props.tray.detail.result === null" class="acv-work__note">{{ t("work.stepsEmpty") }}</p>
                <ol v-else class="acv-work__steps" :aria-label="t('work.steps')" data-work-steps>
                    <li
                        v-for="step in props.tray.detail.steps"
                        :key="step.id"
                        class="acv-work__step"
                        :class="[`acv-work__step--${step.kind}`, {'is-now': step.now, 'is-failed': step.failed}]"
                        :data-step-kind="step.kind"
                        :data-step-now="step.now ? '' : undefined"
                        :data-step-failed="step.failed ? '' : undefined"
                    >
                        {{ step.text }}
                    </li>
                </ol>
                <p v-if="props.tray.detail.result !== null" class="acv-work__result" :class="{'is-failed': current?.state === 'fail'}" data-work-result>{{ props.tray.detail.result }}</p>
                <p v-if="props.tray.detail.problem !== null" class="acv-work__problem" role="alert" data-work-problem>{{ props.tray.detail.problem }}</p>
                <div v-if="props.tray.detail.actions.stop || props.tray.detail.actions.again !== null" class="acv-work__actions">
                    <Button v-if="props.tray.detail.actions.stop" size="sm" variant="secondary" icon-class="i-lucide-square" :loading="props.tray.detail.busy" data-work-stop @click="emit('action', {type: 'work.stop', id: props.tray.detail.id})">{{ t("work.stop") }}</Button>
                    <Button v-if="props.tray.detail.actions.again !== null" size="sm" variant="secondary" icon-class="i-lucide-rotate-ccw" :loading="props.tray.detail.busy" data-work-again @click="emit('action', {type: 'work.again', id: props.tray.detail.id})">{{ t(props.tray.detail.actions.again === "retry" ? "work.retry" : "work.continue") }}</Button>
                </div>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
/* 贴着输入框的一张卡：左右与输入框对齐，限高相对视图根（尺寸容器），里面自己滚。 */
.acv-work {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    max-height: 50cqh;
    margin: 0 12px 6px;
    overflow-y: auto;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    font-size: var(--text-xs);
    scrollbar-width: thin;
}

/* 卡里的停靠区不再画自己的外边距与阴影：它是这张卡的一段。 */
.acv-work :deep(.acv-dock) {
    margin: 0;
}

.acv-work :deep(.acv-dock__bar) {
    box-shadow: none;
}

.acv-work__summary-row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding-inline-end: var(--space-1);
}

.acv-work__summary {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    height: 36px;
    padding: 0 var(--space-2) 0 var(--space-3);
    border-radius: var(--radius-panel);
    color: var(--text-secondary);
    text-align: start;
}

.acv-work__summary:hover {
    background: var(--bg-hover);
}

.acv-work__part {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-1);
}

.acv-work__part[data-work-count="wait"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.acv-work__fill {
    flex: 1;
}

.acv-work__chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.acv-work__chevron.is-open {
    transform: rotate(180deg);
}

.acv-work__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.acv-work__icon--small {
    width: 12px;
    height: 12px;
}

.acv-work__icon--wait {
    color: var(--status-warning);
}

.acv-work__icon--run {
    color: var(--accent-text);
}

.acv-work__icon--fail {
    color: var(--status-danger);
}

.acv-work__icon--stop,
.acv-work__icon--done {
    color: var(--text-muted);
}

.acv-work__list,
.acv-work__item {
    display: flex;
    flex-direction: column;
    padding: var(--space-1) 0 var(--space-2);
}

.acv-work__row {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-2) var(--space-3);
    text-align: start;
}

.acv-work__row:hover {
    background: var(--bg-hover);
}

.acv-work__row > .acv-work__icon {
    margin-top: 2px;
}

.acv-work__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.acv-work__title {
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-work__title--strong {
    font-weight: var(--weight-medium);
}

.acv-work__line {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-work__line--wait {
    color: var(--status-warning);
}

.acv-work__line--fail {
    color: var(--status-danger);
}

.acv-work__time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.acv-work__more {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    align-self: flex-start;
    margin-inline-start: calc(var(--space-3) + 14px + var(--space-2));
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
}

.acv-work__more:hover {
    background: var(--bg-hover);
}

.acv-work__item-head {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2) var(--space-2);
}

.acv-work__steps {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0 var(--space-3) 0 calc(var(--space-3) + var(--space-4));
    color: var(--text-secondary);
    font-size: var(--text-sm);
    list-style: none;
}

.acv-work__step {
    position: relative;
}

/* 一条一个点：在做的是强调色，失败的淡危险色。 */
.acv-work__step::before {
    position: absolute;
    top: 0.6em;
    left: calc(-1 * var(--space-4));
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--border-strong);
    content: "";
}

.acv-work__step.is-now {
    color: var(--text-main);
}

.acv-work__step.is-now::before {
    background: var(--accent-main);
}

.acv-work__step.is-failed {
    color: color-mix(in srgb, var(--status-danger) 80%, var(--text-secondary));
}

.acv-work__step--you,
.acv-work__step--reply {
    color: var(--text-main);
}

.acv-work__result {
    margin: var(--space-2) var(--space-3) 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.acv-work__result.is-failed {
    color: var(--status-danger);
}

.acv-work__problem {
    margin: var(--space-2) var(--space-3) 0;
    color: var(--status-danger);
}

.acv-work__note {
    margin: 0;
    padding: var(--space-1) var(--space-3) var(--space-2);
    color: var(--text-muted);
}

.acv-work__actions {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) 0;
}

.acv-work-swap-enter-active,
.acv-work-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-work-swap-enter-from,
.acv-work-swap-leave-to {
    opacity: 0;
}
</style>
