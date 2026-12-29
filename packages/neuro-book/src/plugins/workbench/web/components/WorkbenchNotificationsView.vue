<script setup lang="ts">
/** “通知”视图（同名 .md）：本窗口的通知中心；可见性由这里上报给中心。 */
import {hasNotificationDetail} from "@notnotype/nb-ui/notifications";
import {Button, CopyButton, IconButton, ModalDialog} from "@notnotype/nb-ui/components";
import {useText, useUiText} from "@notnotype/nb-ui/text-port";
import {computed, ref, TransitionGroup, useId} from "vue";

import {fullTime, shortTime} from "nbook/shared/short-time";
import {useForegroundVisibility} from "nbook/ui/foreground-visibility";

import {workbenchText} from "../../shared/text";
import type {NotificationTone} from "../../shared/contracts";
import type {ViewContext} from "../contracts";
import type {CenterEntry, NotificationCenter} from "../notifications";

defineOptions({name: "WorkbenchNotificationsView"});

const props = defineProps<{
    context: ViewContext;
    center: NotificationCenter;
}>();

const port = useText();
const uiText = useUiText();

/** 中性的不画图标，那一格空着、照样占位，标题与别的行对齐（workbench.notifications 输出 19）。 */
const TONE_ICON: Readonly<Record<NotificationTone, string>> = {
    info: "i-lucide-info",
    success: "i-lucide-circle-check",
    warning: "i-lucide-triangle-alert",
    error: "i-lucide-circle-x",
    neutral: "",
};

// 输出 15、16：视图有效可见、并且页面在前台才算可见；卸载时报不可见，去书架页以后通知照常弹出。
useForegroundVisibility(props.context.visible, (visible) => props.center.setVisible(visible));

/** 每行文字的 id 前缀：行里的按钮用 `aria-describedby` 指向它，同名的“详情”“移除”读屏分得出是哪一条。 */
const idPrefix = useId();
const textId = (entry: CenterEntry): string => `${idPrefix}-${entry.id}`;

const entries = computed(() => props.center.entries.value);

/** 时间列只在列表重画时更新，不另开计时器。 */
function timeOf(entry: CenterEntry): string {
    return shortTime(entry.at, Date.now(), port.locale.value, port.t(workbenchText("time.yesterday")));
}

function titleOf(entry: CenterEntry): string {
    return entry.title === undefined ? "" : port.t(entry.title);
}

function whole(entry: CenterEntry): string {
    const title = titleOf(entry);
    const message = port.t(entry.message);
    return title === "" ? message : port.t(workbenchText("items.titled", {title, text: message}));
}

const detail = ref<{readonly title: string; readonly text: string; readonly truncated: boolean} | null>(null);
const detailOpen = ref(false);
const detailLines = computed(() => (detail.value?.text ?? "").split(/\r\n|\r|\n/u));
function hangingIndent(line: string): {paddingLeft: string; textIndent: string} {
    let indent = 0;
    for (const char of line) {
        if (char === " ") indent += 1;
        else if (char === "\t") indent += 4;
        else break;
    }
    const width = `${String(indent + 2)}ch`;
    return {paddingLeft: width, textIndent: `-${width}`};
}

function openDetail(entry: CenterEntry): void {
    if (entry.detail === undefined) return;
    const title = titleOf(entry);
    detail.value = {
        title: title === "" ? port.t(workbenchText("notificationCenter.detailOnly")) : port.t(workbenchText("notificationCenter.detailTitle", {title})),
        text: entry.detail,
        truncated: entry.detailTruncated === true,
    };
    detailOpen.value = true;
}
</script>

<template>
    <div class="notifications-view" data-notifications-view>
        <div v-if="entries.length === 0" class="notifications-view__empty">
            <span class="notifications-view__empty-icon i-lucide-bell" aria-hidden="true"></span>
            <p class="notifications-view__empty-text">{{ port.t(workbenchText("notificationCenter.empty")) }}</p>
        </div>
        <TransitionGroup v-else tag="ul" name="notifications-motion" class="notifications-view__list" v-bind="{role: 'list', 'aria-label': port.t(workbenchText('views.notifications.title'))}">
            <li
                v-for="entry in entries"
                :key="entry.id"
                class="notifications-view__row"
                :data-tone="entry.tone"
                :data-unread="entry.unread || undefined"
                :data-notification-entry="entry.id"
            >
                <span class="notifications-view__dot" :title="entry.unread ? port.t(workbenchText('notificationCenter.unread')) : undefined">
                    <span v-if="entry.unread" class="sr-only">{{ port.t(workbenchText("notificationCenter.unread")) }}</span>
                </span>
                <span class="notifications-view__icon"><span v-if="TONE_ICON[entry.tone] !== ''" :class="TONE_ICON[entry.tone]" aria-hidden="true"></span></span>
                <span :id="textId(entry)" class="notifications-view__text" :title="whole(entry)">
                    <span v-if="titleOf(entry) !== ''" class="notifications-view__title">{{ titleOf(entry) }}</span>
                    <span class="notifications-view__message">{{ port.t(entry.message) }}</span>
                </span>
                <span class="notifications-view__time" :title="port.t(workbenchText('notificationCenter.sentAt', {time: fullTime(entry.at, port.locale.value)}))">{{ timeOf(entry) }}</span>
                <span class="notifications-view__actions">
                    <Button v-if="entry.action !== undefined" size="xs" variant="accent" focus-ring="inset" :aria-describedby="textId(entry)" data-notification-action @click="center.run(entry.id)">{{ port.t(entry.action.label) }}</Button>
                    <Button v-if="hasNotificationDetail(entry.detail)" size="xs" variant="ghost" focus-ring="inset" :aria-describedby="textId(entry)" data-notification-detail @click="openDetail(entry)">{{ port.t(workbenchText("notificationCenter.detail")) }}</Button>
                </span>
                <IconButton class="notifications-view__remove" size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="port.t(workbenchText('notificationCenter.remove'))" :title="port.t(workbenchText('notificationCenter.remove'))" :aria-describedby="textId(entry)" data-notification-remove @click="center.remove(entry.id)" />
            </li>
        </TransitionGroup>
        <!-- 挡页面：只看，查看单条通知的脱敏诊断原文与复制 -->
        <ModalDialog
            v-if="detail !== null"
            v-model:open="detailOpen"
            size="md"
            :title="detail.title"
            initial-focus="[data-detail-dialog-body]"
            @closed="detail = null"
        >
            <div data-detail-dialog-body tabindex="-1" class="outline-none">
                <pre class="notifications-view__detail-text" data-detail-dialog-text><span v-for="(line, index) in detailLines" :key="index" class="notifications-view__detail-line" :style="hangingIndent(line)">{{ line }}</span></pre>
                <p v-if="detail.truncated" class="notifications-view__detail-note" data-detail-dialog-truncated>{{ uiText("detailDialog.truncated") }}</p>
            </div>
            <template #footer="{cancel}">
                <CopyButton :text="detail.text" :label="uiText('detailDialog.copy')" />
                <Button variant="secondary" @click="cancel">{{ uiText("detailDialog.close") }}</Button>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.notifications-view {
    /* 窄时换排法看的是视图自己的宽度，不是窗口宽度。 */
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: auto;
    padding: 6px 10px 8px;
    background: var(--panel-surface);
}

/* 空的时候说明居中（docs/specs/workbench/notifications.md 输出 14）。 */
.notifications-view__empty {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    color: var(--text-secondary);
    text-align: center;
}

.notifications-view__empty-icon {
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.notifications-view__empty-text {
    margin: 0;
    font-size: var(--text-xs);
}

/* 整个列表共用几列：长短不一的标题不推动后面的列。 */
.notifications-view__list {
    position: relative;
    display: grid;
    /* 行的左右内边距 10px 算在首尾两列里：子网格的内边距从这两列里扣，不加进去时点会贴到图标上。 */
    grid-template-columns: 16px 18px minmax(0, 1fr) minmax(3.5em, max-content) max-content 34px;
    column-gap: 8px;
    row-gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.notifications-view__row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    min-height: 36px;
    padding-inline: 10px;
    border-radius: var(--radius-button-md);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.notifications-view__row:hover {
    background: var(--bg-hover);
}

/* 没看过的点：看过后在原处淡去，列宽不变。 */
.notifications-view__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: transparent;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

[data-unread] .notifications-view__dot {
    background: var(--accent-main);
}

.notifications-view__icon {
    display: grid;
    place-items: center;
    height: 18px;
    color: var(--text-muted);
}

.notifications-view__icon > span {
    width: 14px;
    height: 14px;
}

[data-tone="info"] .notifications-view__icon { color: var(--status-info); }
[data-tone="success"] .notifications-view__icon { color: var(--status-success); }
[data-tone="warning"] .notifications-view__icon { color: var(--status-warning); }
[data-tone="error"] .notifications-view__icon { color: var(--status-danger); }

.notifications-view__text {
    display: flex;
    align-items: baseline;
    gap: 7px;
    overflow: hidden;
    min-width: 0;
    white-space: nowrap;
}

/* 标题先占位、正文先截断；标题自己太长时至多占六成。 */
.notifications-view__title {
    flex: 0 0 auto;
    overflow: hidden;
    max-width: 60%;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
}

[data-unread] .notifications-view__title {
    font-weight: var(--weight-strong);
}

.notifications-view__message {
    overflow: hidden;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
}

.notifications-view__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: end;
    white-space: nowrap;
}

.notifications-view__actions {
    display: flex;
    gap: 2px;
}

/* 移除是收拾用的，平时退后一档；触屏没有悬停，所以不藏起来。 */
.notifications-view__remove {
    opacity: 0.6;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.notifications-view__row:hover .notifications-view__remove,
.notifications-view__remove:focus-visible {
    opacity: 1;
}

/* 来一条淡入；移除的立刻离开，其余滑过来补位。 */
.notifications-view .notifications-motion-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.notifications-view .notifications-motion-enter-from {
    opacity: 0;
}

.notifications-view .notifications-motion-leave-active {
    display: none;
}

.notifications-view .notifications-motion-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

/* 视图不到 500px 宽：正文移到标题下面，行高固定两行。 */
@container (max-width: 500px) {
    .notifications-view__row {
        min-height: 48px;
    }

    .notifications-view__text {
        flex-direction: column;
        align-items: stretch;
        gap: 0;
    }

    .notifications-view__title {
        max-width: none;
    }
}

.notifications-view__detail-text {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.65;
    color: var(--text-main);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 4;
    user-select: text;
}

.notifications-view__detail-line {
    display: block;
    min-height: 1lh;
}

.notifications-view__detail-note {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
