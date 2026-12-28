<script setup lang="ts">
/**
 * 委托单（同名 .md，docs/specs/bots/delegates.md）：一个联系人全部聊天派出去的活，按“需要你、进行中、已关闭”分组；点一件钻进去看经过、
 * 在确认卡里拍板、停掉、再试与追问。纯受控：活、经过与事项都由宿主给，确认卡是停靠区（`AgentDock`）的同一套向导，这里不另画一种。
 */
import {computed, nextTick, ref, watch} from "vue";
import {Button, IconButton, Textarea, Tooltip} from "@notnotype/nb-ui/components";

import type {AgentDelegatesAction, AgentDelegatesView, AgentDelegateView, AgentLocale, AgentWorkState} from "../../types";
import {provideAgentView} from "../host";
import type {AgentViewRenderers} from "../host";
import type {ViewAction} from "../view-action";
import AgentDock from "../wizard/AgentDock.vue";

const props = withDefaults(defineProps<{
    view: AgentDelegatesView;
    /** 确认卡里画 Markdown 与表单用的组件；不给时用包里的缺省。 */
    renderers?: AgentViewRenderers;
    locale?: AgentLocale;
}>(), {renderers: undefined, locale: undefined});
const emit = defineEmits<{action: [action: AgentDelegatesAction]}>();

const {t} = provideAgentView({locale: () => props.locale, renderers: () => props.renderers ?? {}});

const ICON: Readonly<Record<AgentWorkState, string>> = {
    wait: "i-lucide-hand",
    run: "i-lucide-loader-circle animate-spin",
    fail: "i-lucide-circle-alert",
    stop: "i-lucide-circle-pause",
    done: "i-lucide-circle-check",
};
/** 没成的要用户决定接不接着做，归在进行中，不藏进已关闭。 */
const GROUPS = [{key: "wait", states: ["wait"]}, {key: "active", states: ["run", "fail"]}, {key: "closed", states: ["stop", "done"]}] as const satisfies readonly {key: string; states: readonly AgentWorkState[]}[];
const groups = computed(() => GROUPS
    .map((group) => ({key: group.key, works: props.view.works.filter((work) => (group.states as readonly AgentWorkState[]).includes(work.state))}))
    .filter((group) => group.works.length > 0));

const detail = computed(() => props.view.detail);
const current = computed((): AgentDelegateView | null => (detail.value === null ? null : props.view.works.find((work) => work.id === detail.value?.id) ?? null));

// ─── 钻进去与返回 ────────────────────────────────────────────────────────

const rootRef = ref<HTMLElement | null>(null);
/** 进场方向：钻进去从右边来，返回从左边来。 */
const direction = ref<"in" | "back">("in");
let returnTo: string | null = null;
watch(() => detail.value?.id ?? null, (next, previous) => {
    direction.value = next === null ? "back" : "in";
    if (next !== previous) reply.value = "";
}, {flush: "pre"});
function show(id: string): void {
    returnTo = id;
    emit("action", {type: "work.show", id});
}
/** 换完一面放焦点：进去到返回按钮，回来到原来那一行。焦点不在这里（别处换的）时不抢。 */
let ownsFocus = false;
function onBeforeLeave(): void {
    ownsFocus = rootRef.value?.contains(document.activeElement) === true;
}
function onEnter(): void {
    if (!ownsFocus) return;
    ownsFocus = false;
    const root = rootRef.value;
    const row = returnTo === null ? null : root?.querySelector<HTMLElement>(`[data-delegate="${CSS.escape(returnTo)}"]`);
    void nextTick(() => (detail.value === null ? row : root?.querySelector<HTMLElement>("[data-delegate-back]"))?.focus({preventScroll: true}));
}

// ─── 确认卡 ──────────────────────────────────────────────────────────────

const dockRef = ref<InstanceType<typeof AgentDock> | null>(null);
/** 答完一张时焦点在的向导没了：换到卡的容器上；最后一张答完时交给追问框。 */
watch(() => detail.value?.asks, (_, before) => {
    if (before === undefined || rootRef.value?.querySelector("[data-delegate-asks]")?.contains(document.activeElement) !== true) return;
    void nextTick(() => {
        // 最后一张答完时卡还在淡出，焦点还在它里面：等它拿掉焦点就掉到页面上了，这时就挪走。
        if (detail.value === null || detail.value.asks.length === 0) rootRef.value?.querySelector<HTMLElement>("[data-delegate-reply]")?.focus({preventScroll: true});
        else if (rootRef.value?.contains(document.activeElement) !== true) dockRef.value?.focusRoot();
    });
}, {flush: "pre"});
function onDock(action: ViewAction): void {
    if (action.type === "input.submit") emit("action", action);
    else if (action.type === "session.select") emit("action", {type: "work.openSession", id: action.sessionId});
}

// ─── 追问 ────────────────────────────────────────────────────────────────

const reply = ref("");
const sendable = computed(() => reply.value.trim() !== "" && detail.value?.busy === false);
let sent: string | null = null;
function send(): void {
    if (!sendable.value) return;
    sent = reply.value;
    emit("action", {type: "work.followUp", text: reply.value.trim()});
}
// 发出去了清掉；没成时原话留着（原因写在 `problem` 里）。途中又改过的不动。
watch(() => detail.value?.busy, (busy, before) => {
    if (busy !== false || before !== true || sent === null) return;
    if (detail.value?.problem === null && reply.value === sent) reply.value = "";
    sent = null;
});
function onReplyKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
}
</script>

<template>
    <section ref="rootRef" class="acv-delegates" :aria-label="t('delegates.label')" data-agent-delegates :data-delegates-view="detail === null ? 'list' : 'item'">
        <Transition :name="direction === 'in' ? 'acv-delegates-in' : 'acv-delegates-back'" mode="out-in" @before-leave="onBeforeLeave" @enter="onEnter">
            <div v-if="detail === null" key="list" class="acv-delegates__page">
                <p v-if="props.view.state.kind === 'loading'" class="acv-delegates__empty" data-delegates-loading>{{ t("delegates.loading") }}</p>
                <div v-else-if="props.view.state.kind === 'failed'" class="acv-delegates__empty" role="alert" data-delegates-failed>
                    <span>{{ props.view.state.message }}</span>
                    <Button size="sm" variant="secondary" @click="emit('action', {type: 'delegates.retry'})">{{ t("delegates.retry") }}</Button>
                </div>
                <p v-else-if="groups.length === 0" class="acv-delegates__empty" data-delegates-empty>{{ t("delegates.empty") }}</p>
                <section v-for="group in groups" :key="group.key" class="acv-delegates__group" :aria-label="t(`delegates.groups.${group.key}`)" :data-delegates-group="group.key">
                    <h3 class="acv-delegates__heading">
                        <span>{{ t(`delegates.groups.${group.key}`) }}</span>
                        <span class="acv-delegates__number">{{ group.works.length }}</span>
                    </h3>
                    <div class="acv-delegates__list">
                        <button v-for="work in group.works" :key="work.id" type="button" class="acv-delegates__row nb-ui-focus-ring-inset" :data-delegate="work.id" :data-work-state="work.state" @click="show(work.id)">
                            <span class="acv-delegates__badge" :data-tone="work.state" aria-hidden="true">
                                <span :class="ICON[work.state]" class="acv-delegates__icon" :data-tone="work.state" />
                            </span>
                            <span class="sr-only">{{ t(`work.states.${work.state}`) }}</span>
                            <span class="acv-delegates__body">
                                <span class="acv-delegates__title">{{ work.title }}</span>
                                <span class="acv-delegates__line">
                                    <span v-if="work.line !== ''" class="acv-delegates__said" :data-tone="work.state">{{ work.line }}</span>
                                    <span class="acv-delegates__chat">{{ work.chat.title }}</span>
                                </span>
                            </span>
                            <span class="acv-delegates__end">
                                <span v-if="work.state === 'wait'" class="acv-delegates__handle" data-delegate-handle>{{ t("delegates.handle") }}</span>
                                <span class="acv-delegates__time">{{ work.time }}</span>
                                <span class="i-lucide-chevron-right acv-delegates__chev" aria-hidden="true" />
                            </span>
                        </button>
                    </div>
                </section>
            </div>
            <div v-else :key="detail.id" class="acv-delegates__page acv-delegates__page--item" data-delegate-detail>
                <header class="acv-delegates__head">
                    <div class="acv-delegates__head-top">
                        <nav class="acv-delegates__crumb" :aria-label="t('delegates.breadcrumb')" data-delegate-breadcrumb>
                            <ol class="acv-delegates__crumb-list">
                                <li class="acv-delegates__crumb-item">
                                    <button
                                        type="button"
                                        class="acv-delegates__back nb-ui-focus-ring"
                                        :aria-label="t('delegates.back')"
                                        :title="t('delegates.back')"
                                        data-delegate-back
                                        @click="emit('action', {type: 'work.show', id: null})"
                                    >
                                        <span class="i-lucide-chevron-left acv-delegates__back-ico" aria-hidden="true" />
                                        <span>{{ t("delegates.label") }}</span>
                                    </button>
                                </li>
                                <li class="acv-delegates__crumb-sep" aria-hidden="true">/</li>
                                <li class="acv-delegates__crumb-item acv-delegates__crumb-item--current" aria-current="page">
                                    <h3 class="acv-delegates__name">{{ current?.title ?? "" }}</h3>
                                </li>
                            </ol>
                        </nav>
                        <div class="acv-delegates__actions">
                            <Button v-if="detail.actions.stop" size="sm" variant="secondary" icon-class="i-lucide-square" :loading="detail.busy" data-delegate-stop @click="emit('action', {type: 'work.stop', id: detail.id})">{{ t("work.stop") }}</Button>
                            <Button v-if="detail.actions.again !== null" size="sm" variant="secondary" icon-class="i-lucide-rotate-ccw" :loading="detail.busy" data-delegate-again @click="emit('action', {type: 'work.again', id: detail.id})">{{ t(detail.actions.again === "retry" ? "work.retry" : "work.continue") }}</Button>
                            <Tooltip v-if="detail.actions.viewInSessions" :text="t('work.viewInSessions')" side="bottom">
                                <IconButton size="sm" icon-class="i-lucide-list-tree" :aria-label="t('work.viewInSessions')" data-delegate-view-in-sessions @click="emit('action', {type: 'work.viewInSessions', id: detail.id})" />
                            </Tooltip>
                            <Tooltip v-if="detail.actions.openSession" :text="t('work.openSession')" side="bottom">
                                <IconButton size="sm" icon-class="i-lucide-maximize-2" :aria-label="t('work.openSession')" data-delegate-open-session @click="emit('action', {type: 'work.openSession', id: detail.id})" />
                            </Tooltip>
                        </div>
                    </div>
                    <p v-if="current !== null" class="acv-delegates__line acv-delegates__head-meta">
                        <span class="acv-delegates__status" :data-tone="current.state" data-delegate-status>
                            <span :class="ICON[current.state]" class="acv-delegates__icon acv-delegates__icon--small" :data-tone="current.state" aria-hidden="true" />
                            {{ t(`work.states.${current.state}`) }}
                        </span>
                        <span v-if="current.time !== ''" class="acv-delegates__time">{{ current.time }}</span>
                        <button type="button" class="acv-delegates__from nb-ui-focus-ring" :aria-label="t('delegates.openChat', {title: current.chat.title})" data-delegate-chat @click="emit('action', {type: 'delegates.openChat', sessionId: current.chat.sessionId})">{{ t("delegates.from", {title: current.chat.title}) }}</button>
                    </p>
                </header>
                <div class="acv-delegates__flow">
                    <p v-if="detail.steps === null" class="acv-delegates__note" data-delegate-steps-loading>{{ t("work.stepsLoading") }}</p>
                    <p v-else-if="detail.steps.length === 0 && detail.result === null" class="acv-delegates__note">{{ t("work.stepsEmpty") }}</p>
                    <ol v-else class="acv-delegates__steps" :aria-label="t('work.steps')" data-delegate-steps>
                        <li v-for="step in detail.steps" :key="step.id" class="acv-delegates__step" :class="[`acv-delegates__step--${step.kind}`, {'is-now': step.now, 'is-failed': step.failed}]" :data-step-now="step.now ? '' : undefined">{{ step.text }}</li>
                    </ol>
                    <p v-if="detail.result !== null" class="acv-delegates__result" :class="{'is-failed': current?.state === 'fail'}" data-delegate-result>{{ detail.result }}</p>
                    <Transition name="acv-delegates-card">
                        <div v-if="detail.asks.length > 0" class="acv-delegates__asks" :aria-label="t('delegates.asks')" role="group" data-delegate-asks>
                            <AgentDock :key="detail.id" ref="dockRef" :items="detail.asks" @action="onDock" />
                        </div>
                    </Transition>
                </div>
                <footer class="acv-delegates__foot">
                    <p v-if="detail.problem !== null" class="acv-delegates__problem" role="alert" data-delegate-problem>{{ detail.problem }}</p>
                    <div class="acv-delegates__reply">
                        <Textarea v-model="reply" class="acv-delegates__input" variant="bare" :rows="1" autosize :min-rows="1" :max-rows="6" :aria-label="t('delegates.followUp')" :placeholder="t('delegates.followUpPlaceholder')" data-delegate-reply @keydown="onReplyKeydown" />
                        <IconButton size="sm" variant="primary" icon-class="i-lucide-arrow-up" :aria-label="t('delegates.send')" :title="t('delegates.send')" :disabled="!sendable" data-delegate-send @click="send" />
                    </div>
                </footer>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
.acv-delegates {
    --radius-panel: 16px;
    --radius-menu: 14px;
    --radius-control: 12px;
    --radius-button-md: 12px;
    --radius-button-sm: 10px;
    --radius-window: 16px;
    container-type: inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

/* 一面一页：清单整页滚，看一件时只滚经过，头与追问框不动。正文居中封顶 740px，宽屏不拉成千像素孤岛（r6-final / house-style）。 */
.acv-delegates__page {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    max-width: 740px;
    min-height: 0;
    margin-inline: auto;
    padding: 14px 24px 22px;
    overflow-y: auto;
    scrollbar-width: thin;
}

.acv-delegates__page--item {
    gap: 12px;
    overflow: hidden;
}

.acv-delegates__group {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.acv-delegates__heading {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0;
    padding: 0 10px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
}

.acv-delegates__number {
    padding: 0 6px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--bg-hover) 52%, var(--panel-surface));
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
    line-height: 17px;
}

:root[data-nb-appearance="dark"] .acv-delegates__number {
    background: color-mix(in srgb, var(--bg-hover) 56%, var(--panel-surface));
}

.acv-delegates__time {
    font-variant-numeric: tabular-nums;
}

/* 暖宣纸轻分组容器：紧凑圆角托底 + 仅行间内缩发丝线，悬停发丝线淡出、整行亮出柔和暖色，无满屏灰横线。 */
.acv-delegates__list {
    display: flex;
    flex-direction: column;
    padding: 3px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 32%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .acv-delegates__list {
    background: color-mix(in srgb, var(--bg-hover) 22%, var(--panel-surface));
}

.acv-delegates__row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 10px;
    border: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-delegates__row + .acv-delegates__row::before {
    content: "";
    position: absolute;
    top: 0;
    right: 10px;
    left: 44px;
    height: 1px;
    background: var(--divider);
    opacity: 0.72;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-delegates__row:hover::before,
.acv-delegates__row:hover + .acv-delegates__row::before {
    opacity: 0;
}

.acv-delegates__row:hover {
    background: color-mix(in srgb, var(--bg-hover) 62%, var(--panel-surface));
}

.acv-delegates__row[data-work-state="wait"]:hover {
    background: color-mix(in srgb, var(--status-warning) 8%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .acv-delegates__row:hover {
    background: color-mix(in srgb, var(--bg-hover) 56%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .acv-delegates__row[data-work-state="wait"]:hover {
    background: color-mix(in srgb, var(--status-warning) 13%, var(--panel-surface));
}

.acv-delegates__badge {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--bg-hover) 48%, var(--panel-surface));
}

.acv-delegates__badge[data-tone="wait"] {
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
}

.acv-delegates__badge[data-tone="run"] {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

.acv-delegates__badge[data-tone="done"] {
    background: color-mix(in srgb, var(--status-success) 11%, transparent);
}

.acv-delegates__badge[data-tone="fail"] {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
}

.acv-delegates__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-delegates__icon--small {
    width: 12px;
    height: 12px;
}

.acv-delegates__icon[data-tone="wait"],
.acv-delegates__said[data-tone="wait"],
.acv-delegates__status[data-tone="wait"] {
    color: var(--status-warning);
}

.acv-delegates__icon[data-tone="run"],
.acv-delegates__status[data-tone="run"] {
    color: var(--accent-text);
}

.acv-delegates__icon[data-tone="done"],
.acv-delegates__status[data-tone="done"] {
    color: var(--status-success);
}

.acv-delegates__icon[data-tone="fail"],
.acv-delegates__said[data-tone="fail"],
.acv-delegates__status[data-tone="fail"] {
    color: var(--status-danger);
}

.acv-delegates__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
}

.acv-delegates__title {
    overflow: hidden;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 0.5px);
    font-weight: 560;
    line-height: 1.32;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-delegates__row[data-work-state="done"] .acv-delegates__title,
.acv-delegates__row[data-work-state="stop"] .acv-delegates__title {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.acv-delegates__row[data-work-state="done"]:hover .acv-delegates__title,
.acv-delegates__row[data-work-state="stop"]:hover .acv-delegates__title {
    color: var(--text-main);
}

.acv-delegates__said,
.acv-delegates__chat {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-delegates__line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.35;
}

.acv-delegates__said {
    flex: 0 1 auto;
    min-width: 0;
    color: var(--text-secondary);
}

.acv-delegates__chat {
    flex: 0 0 auto;
    max-width: 180px;
    padding: 0 6px;
    border-radius: var(--radius-tag, 6px);
    background: color-mix(in srgb, var(--bg-hover) 50%, var(--panel-surface));
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

:root[data-nb-appearance="dark"] .acv-delegates__chat {
    background: color-mix(in srgb, var(--bg-hover) 52%, var(--panel-surface));
}

.acv-delegates__end {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 10px;
}

.acv-delegates__time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-delegates__chev {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    opacity: 0.48;
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.acv-delegates__row:hover .acv-delegates__chev {
    opacity: 0.92;
    transform: translateX(1px);
}

/* 整行就是按钮，这一格只把要做的事说出来。 */
.acv-delegates__handle {
    flex-shrink: 0;
    padding: 1px 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--status-warning) 28%, transparent);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--status-warning);
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-medium);
    line-height: 17px;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-delegates__row:hover .acv-delegates__handle {
    border-color: color-mix(in srgb, var(--status-warning) 44%, transparent);
    background: color-mix(in srgb, var(--status-warning) 20%, transparent);
}

.acv-delegates__head {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 12px;
    border-bottom: var(--border-w) solid var(--divider);
}

.acv-delegates__head-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
}

.acv-delegates__crumb {
    flex: 1 1 auto;
    min-width: 0;
}

.acv-delegates__crumb-list {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.acv-delegates__crumb-item {
    display: inline-flex;
    align-items: center;
    min-width: 0;
}

.acv-delegates__crumb-item--current {
    flex: 1 1 auto;
    min-width: 0;
}

.acv-delegates__back {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 26px;
    margin-inline-start: -5px;
    padding: 0 7px 0 4px;
    border: 0;
    border-radius: var(--radius-tag, 6px);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: calc(var(--text-sm) - 1px);
    font-weight: var(--weight-medium);
    line-height: 1;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-delegates__back:hover {
    background: color-mix(in srgb, var(--bg-hover) 62%, var(--panel-surface));
    color: var(--text-main);
}

:root[data-nb-appearance="dark"] .acv-delegates__back:hover {
    background: color-mix(in srgb, var(--bg-hover) 56%, var(--panel-surface));
}

.acv-delegates__back-ico {
    width: 14px;
    height: 14px;
    opacity: 0.78;
}

.acv-delegates__crumb-sep {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    opacity: 0.55;
    user-select: none;
}

.acv-delegates__name {
    margin: 0;
    color: var(--text-main);
    font-size: calc(var(--text-sm) + 1px);
    font-weight: 650;
    line-height: 1.35;
    overflow-wrap: anywhere;
}

.acv-delegates__actions {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

.acv-delegates__head-meta {
    flex-wrap: wrap;
}

.acv-delegates__status {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--panel-surface));
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-medium);
    line-height: 19px;
}

.acv-delegates__status[data-tone="wait"] {
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
}

.acv-delegates__status[data-tone="run"] {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

.acv-delegates__status[data-tone="done"] {
    background: color-mix(in srgb, var(--status-success) 11%, transparent);
}

.acv-delegates__status[data-tone="fail"] {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
}

.acv-delegates__from {
    min-width: 0;
    min-height: 24px;
    padding: 0 7px;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-tag, 6px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-delegates__from:hover {
    background: color-mix(in srgb, var(--bg-hover) 58%, var(--panel-surface));
    color: var(--text-main);
}

.acv-delegates__flow {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding-inline: 4px;
    overflow-y: auto;
    scrollbar-width: thin;
}

.acv-delegates__steps {
    display: flex;
    flex-direction: column;
    gap: 9px;
    margin: 0;
    padding: 2px 0 2px 18px;
    color: var(--text-secondary);
    font-size: calc(var(--text-sm) - 1px);
    line-height: 1.6;
    list-style: none;
}

.acv-delegates__step {
    position: relative;
    overflow-wrap: anywhere;
}

.acv-delegates__step::before {
    position: absolute;
    top: 0.62em;
    left: -16px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--border-strong);
    content: "";
}

.acv-delegates__step + .acv-delegates__step::after {
    position: absolute;
    top: -10px;
    bottom: calc(100% - 0.62em);
    left: -13.5px;
    width: 1px;
    background: var(--divider);
    content: "";
}

.acv-delegates__step.is-now,
.acv-delegates__step--you,
.acv-delegates__step--reply {
    color: var(--text-main);
}

.acv-delegates__step.is-now::before {
    background: var(--accent-main);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 16%, transparent);
}

.acv-delegates__step.is-failed,
.acv-delegates__result.is-failed,
.acv-delegates__problem {
    color: var(--status-danger);
}

.acv-delegates__result {
    margin: 0;
    padding: 12px 14px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 42%, var(--panel-surface));
    font-size: calc(var(--text-sm) - 1px);
    line-height: 1.65;
    overflow-wrap: anywhere;
}

:root[data-nb-appearance="dark"] .acv-delegates__result {
    background: color-mix(in srgb, var(--bg-hover) 28%, var(--panel-surface));
}

/* 确认卡是经过流里的一张，不限高：长内容随经过一起滚。 */
.acv-delegates__asks {
    --acv-dock-max-height: none;
    --acv-dock-max-width: 100%;
    --acv-dock-margin: 0;
    --acv-dock-px: 0px;
    flex-shrink: 0;
}

.acv-delegates__foot {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: var(--space-2);
}

.acv-delegates__reply {
    display: flex;
    align-items: flex-end;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    transition: border-color var(--motion-fast) var(--ease-layout);
}

.acv-delegates__reply:focus-within {
    border-color: var(--accent-main);
}

.acv-delegates__input {
    flex: 1;
    min-width: 0;
    padding-block: 4px;
}

.acv-delegates__problem,
.acv-delegates__note {
    margin: 0;
    font-size: var(--text-xs);
}

.acv-delegates__note {
    color: var(--text-muted);
}

.acv-delegates__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin: auto;
    color: var(--text-muted);
}

/* 钻进去从右推进来，返回从左；离场只淡出。减弱动效时位移令牌为 0，只剩淡入淡出。 */
.acv-delegates-in-enter-active,
.acv-delegates-back-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.acv-delegates-in-leave-active,
.acv-delegates-back-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.acv-delegates-in-enter-from {
    opacity: 0;
    transform: translateX(12px);
}

.acv-delegates-back-enter-from {
    opacity: 0;
    transform: translateX(-12px);
}

.acv-delegates-in-leave-to,
.acv-delegates-back-leave-to {
    opacity: 0;
}

.acv-delegates-card-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.acv-delegates-card-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.acv-delegates-card-enter-from {
    opacity: 0;
    transform: translateY(8px);
}

.acv-delegates-card-leave-to {
    opacity: 0;
}

@container (max-width: 460px) {
    .acv-delegates__page {
        padding: var(--space-3);
    }

    .acv-delegates__head-top {
        flex-wrap: wrap;
    }

    .acv-delegates__row .acv-delegates__time {
        display: none;
    }
}
</style>
