<script setup lang="ts">
/** “后台任务”视图（同名 .md）：按归属分组；分组行来自 `RowsStore`，自己的任务的通知与“看过”来自 `TasksStore`。 */
import {Button, Collapsible, CopyButton, IconButton, ModalDialog} from "@notnotype/nb-ui/components";
import {useDelayedVisibility} from "@notnotype/nb-ui/composables";
import {useText, useUiText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, Transition, TransitionGroup, useId, watch} from "vue";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {fullTime, shortTime} from "nbook/shared/short-time";
import {useForegroundVisibility} from "nbook/ui/foreground-visibility";

import type {GroupOpen, ListedRow, RowGroup, RowState} from "../../shared/contracts";
import {tasksText} from "../../shared/text";
import {groupKey, shownOwnTasks} from "../rows";
import type {RowsStore} from "../rows";
import type {TasksStore} from "../store";

defineOptions({name: "TasksView"});

const props = defineProps<{
    context: ViewContext;
    store: TasksStore;
    rows: RowsStore;
}>();

const port = useText();
const uiText = useUiText();

/** 状态标记的名字：几种标记形状不同，读屏与悬停另有这个词，不只靠颜色分辨。 */
const STATE_LABEL = {
    running: "list.running",
    waiting: "list.waiting",
    succeeded: "outcome.succeeded",
    failed: "outcome.failed",
    cancelled: "outcome.cancelled",
    interrupted: "outcome.interrupted",
} as const satisfies Readonly<Record<RowState, string>>;

/** 定位到的行底色停留多久再淡去。 */
const LOCATED_MS = 1_600;

// 输出 13、28：视图有效可见、并且页面在前台才算看得见；不可见时也不订阅分组行。
useForegroundVisibility(props.context.visible, (visible) => {
    props.store.setViewVisible(visible);
    props.rows.setVisible(visible);
});

/**
 * 每行标题的 id：行里的按钮用 `aria-describedby` 指向标题，同名的“停止”“移除”读屏分得出是哪一件。行键里可能有空格（提供方的行 id
 * 不限字符），`aria-describedby` 按空白拆成几个 id，所以字母、数字、`-`、`_` 以外的字符换成 `_` 加码点。
 */
const idPrefix = useId();
const titleId = (key: string): string => `${idPrefix}-${key.replace(/[^A-Za-z0-9_-]/gu, (char) => `_${char.codePointAt(0)!.toString(16)}_`)}`;

const isLive = (state: RowState): boolean => state === "running" || state === "waiting";

/** 去掉列表符号的 `ul` 在部分读屏里不再读作列表，写明 `role`。`TransitionGroup` 的类型不收这两个属性，运行时照样落在它渲染的元素上。 */
const LIST_ROLE = {role: "list"} as const;

/** 进展一列（输出 10、26）：在跑的写进展；结束的写原因或结果。 */
function statusOf(row: ListedRow): string {
    if (row.state === "running" || row.state === "waiting" || row.state === "failed") return row.message === null ? "" : port.t(row.message);
    if (row.state === "succeeded") return port.t(row.message ?? tasksText("outcome.succeeded"));
    if (row.state === "cancelled") return port.t(row.message ?? tasksText("outcome.cancelled"));
    // 自己的任务中断时一律写“已中断”（输出 10：最后的进展是中断之前的，不是结果）；提供方的行按它给的写。
    return port.t(row.own === null ? (row.message ?? tasksText("outcome.interrupted")) : tasksText("outcome.interrupted"));
}

function timeOf(row: ListedRow): {readonly short: string; readonly full: string} {
    const at = Date.parse(row.endedAt ?? row.startedAt);
    const full = fullTime(at, port.locale.value);
    return {
        short: shortTime(at, Date.now(), port.locale.value, port.t(tasksText("time.yesterday"))),
        full: port.t(tasksText(row.endedAt === null ? "list.startedAt" : "list.endedAt", {time: full})),
    };
}

interface DisplayRow {
    readonly row: ListedRow;
    readonly title: string;
    readonly kind: string | null;
    readonly status: string;
    readonly time: {readonly short: string; readonly full: string};
}

interface DisplayGroup {
    readonly key: string;
    readonly kind: RowGroup["kind"];
    readonly title: string;
    readonly count: number;
    readonly waiting: boolean;
    readonly head: DisplayRow | null;
    readonly open: GroupOpen | null;
    readonly rows: readonly DisplayRow[];
    readonly collapsed: boolean;
}

const display = (row: ListedRow): DisplayRow => ({row, title: port.t(row.title), kind: row.kindLabel === null ? null : port.t(row.kindLabel), status: statusOf(row), time: timeOf(row)});

/** 分好的组，各行要显示的东西一次算好；时间按重算那一刻写，行不变时不更新（不另开计时器）。 */
const groups = computed<readonly DisplayGroup[]>(() => {
    const payload = props.rows.payload.value;
    if (payload === null) return [];
    const collapsed = props.rows.collapsed.value;
    const built = payload.groups.map((group): DisplayGroup => {
        const key = groupKey(group);
        const rows = group.rows.map(display);
        if (group.kind === "session") {
            return {key, kind: "session", title: port.t(group.title), count: group.rows.length, waiting: group.waiting, head: group.head === null ? null : display(group.head), open: group.open, rows, collapsed: collapsed.has(key)};
        }
        const title = group.kind === "project" ? port.t(tasksText("groups.project", {title: port.t(group.title)})) : port.t(tasksText("groups.app"));
        return {key, kind: group.kind, title, count: group.rows.length, waiting: false, head: null, open: null, rows, collapsed: collapsed.has(key)};
    });
    // 项目组：当前项目在前（服务端已排），其余按翻译后的名字排（输出 26）。
    const current = payload.groups.filter((group) => group.kind === "project" && group.current).length;
    const firstProject = built.findIndex((group) => group.kind === "project");
    if (firstProject === -1) return built;
    const projects = built.filter((group) => group.kind === "project");
    const others = projects.slice(current).sort((a, b) => a.title.localeCompare(b.title, port.locale.value));
    return [...built.slice(0, firstProject), ...projects.slice(0, current), ...others, ...built.filter((group) => group.kind === "app")];
});

const more = computed(() => props.rows.payload.value?.more ?? 0);
const elsewhere = computed(() => (props.rows.all.value ? 0 : (props.rows.payload.value?.elsewhere ?? 0)));
const nothingListed = computed(() => props.rows.payload.value !== null && groups.value.length === 0 && more.value === 0);
const empty = computed(() => nothingListed.value && elsewhere.value === 0);
// 范围里什么都没有、别的项目却有在跑的：不写“没有后台任务”，把“其他项目还有 N 件在运行”放在空状态的位置（输出 26）。
const onlyElsewhere = computed(() => nothingListed.value && elsewhere.value > 0);

// 输出 28：此刻画成终态、所在组展开的自己的任务，交给 `TasksStore` 记看过。
const shown = computed(() => shownOwnTasks(props.rows.payload.value, props.rows.collapsed.value));
watch(() => [...shown.value].join("\u0000"), () => props.store.setShown(shown.value), {immediate: true});

const stateLabel = (state: RowState): string => port.t(tasksText(STATE_LABEL[state]));
const percentOf = (row: ListedRow): number | null => (row.progress === null ? null : Math.round(row.progress));

const loading = useDelayedVisibility(() => props.context.visible.value && props.rows.payload.value === null && !props.rows.failed.value);

/**
 * 定位（同名 .md 的“交互”）：组由仓库展开，这里滚到那一行、垫一会儿底色。先后有两处要等：
 * - 行到了，“正在读取”可能还在它的最短停留里，列表没画出来：目标先留在 `pendingLocate`，读取提示收起后再用；
 * - 组刚展开时高度还在长，第一次滚动只到得了此刻的底：展开动画结束后再滚一次。
 * 等待期间来了新的定位或视图卸载，`currentLocate` 就不再是这一个，旧的不再滚。
 */
const rootEl = ref<HTMLElement | null>(null);
const locatedRow = shallowRef<string | null>(null);
let pendingLocate: {readonly row: string} | null = null;
let currentLocate: {readonly row: string} | null = null;
let locatedTimer: ReturnType<typeof setTimeout> | null = null;

const rowElement = (key: string): HTMLElement | undefined => [...(rootEl.value?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find((row) => row.dataset.row === key);
const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** 等这一行外面各层正在放的动画结束；被取消的也算结束。行里转圈、短条这类循环动画不在外层，不会等到。 */
async function outerAnimationsSettled(element: HTMLElement): Promise<void> {
    const running: Animation[] = [];
    for (let node = element.parentElement; node !== null && node !== rootEl.value; node = node.parentElement) running.push(...(node.getAnimations?.() ?? []));
    await Promise.allSettled(running.map((animation) => animation.finished));
}

async function reveal(target: {readonly row: string}): Promise<void> {
    currentLocate = target;
    await nextTick();
    // 组刚展开时，它的行可能晚一帧才挂上。
    if (rowElement(target.row) === undefined) await nextFrame();
    const element = rowElement(target.row);
    if (currentLocate !== target || element === undefined) return;
    element.scrollIntoView({block: "nearest"});
    locatedRow.value = target.row;
    if (locatedTimer !== null) clearTimeout(locatedTimer);
    locatedTimer = setTimeout(() => {
        locatedRow.value = null;
        locatedTimer = null;
    }, LOCATED_MS);
    await nextFrame();
    await outerAnimationsSettled(element);
    if (currentLocate === target && element.isConnected) element.scrollIntoView({block: "nearest"});
}

watch(() => props.rows.located.value, (target) => {
    pendingLocate = target;
});
watch([() => props.rows.located.value, loading], () => {
    if (loading.value || pendingLocate === null) return;
    const target = pendingLocate;
    pendingLocate = null;
    void reveal(target);
});
onBeforeUnmount(() => {
    pendingLocate = null;
    currentLocate = null;
    if (locatedTimer !== null) clearTimeout(locatedTimer);
});
const stopping = (row: ListedRow): boolean => props.rows.stopping.value.has(row.key);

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

async function openDetail(row: ListedRow): Promise<void> {
    if (row.own === null) return;
    const found = await props.store.detail(row.own.id);
    if (found === null) return;
    detail.value = {title: port.t(tasksText("list.detailTitle", {title: port.t(row.title)})), text: found.text, truncated: found.truncated};
    detailOpen.value = true;
}

const stopRow = (row: ListedRow): void => void props.rows.stop(row.key, row.title);
function openRow(row: ListedRow): void {
    if (row.open !== null && row.source.kind === "provider") void props.rows.open(row.open, row.source.plugin, row.title);
}
function openGroup(group: DisplayGroup): void {
    if (group.open !== null) void props.rows.open(group.open.target, group.open.plugin, group.title);
}
const toggleLabel = (group: DisplayGroup): string => port.t(tasksText(group.collapsed ? "groups.expand" : "groups.collapse", {title: group.title}));
</script>

<template>
    <div ref="rootEl" class="tasks-view" data-tasks-view>
        <div v-if="rows.failed.value" class="tasks-view__empty" role="alert" data-tasks-failed>
            <span class="tasks-view__empty-icon tasks-view__empty-icon--failed i-lucide-circle-alert" aria-hidden="true"></span>
            <p class="tasks-view__empty-text">{{ port.t(tasksText("list.loadFailed")) }}</p>
            <Button size="xs" variant="secondary" focus-ring="inset" data-tasks-reload @click="rows.reload()">{{ port.t(tasksText("list.reload")) }}</Button>
        </div>
        <div v-else-if="loading" class="tasks-view__empty" role="status" aria-busy="true" data-tasks-loading>
            <span class="tasks-view__spin i-lucide-loader-circle" aria-hidden="true"></span>
            <p class="tasks-view__empty-text">{{ port.t(tasksText("list.loading")) }}</p>
        </div>
        <div v-else-if="empty" class="tasks-view__empty" data-tasks-empty>
            <span class="tasks-view__empty-icon i-lucide-list-checks" aria-hidden="true"></span>
            <p class="tasks-view__empty-text">{{ port.t(tasksText("list.empty")) }}</p>
        </div>
        <div v-else-if="onlyElsewhere" class="tasks-view__empty">
            <span class="tasks-view__empty-icon i-lucide-folders" aria-hidden="true"></span>
            <p class="tasks-view__empty-text" data-rows-elsewhere>{{ port.t(tasksText("list.elsewhere", {count: elsewhere})) }}</p>
            <Button size="xs" variant="secondary" focus-ring="inset" data-rows-show-all @click="rows.setAll(true)">{{ port.t(tasksText("list.showAll")) }}</Button>
        </div>
        <template v-else>
            <TransitionGroup tag="div" name="tasks-motion" class="tasks-view__groups" v-bind="{role: 'list', 'aria-label': port.t(tasksText('views.list.title'))}">
                <section v-for="group in groups" :key="group.key" class="tasks-group" :data-kind="group.kind" :data-waiting="group.waiting || undefined" :data-group="group.key" role="listitem">
                    <div class="tasks-view__grid tasks-group__head" :data-head-kind="group.kind === 'session' ? 'session' : 'caption'" :data-state="group.waiting ? 'waiting' : group.head?.row.state">
                        <span class="tasks-view__lead">
                            <IconButton size="xs" focus-ring="inset" :icon-class="'i-lucide-chevron-down tasks-group__chevron'" :data-collapsed="group.collapsed || undefined" :aria-expanded="!group.collapsed" :aria-label="toggleLabel(group)" :title="toggleLabel(group)" data-group-toggle @click="rows.toggleGroup(group.key)" />
                        </span>
                        <span class="tasks-view__icon">
                            <template v-if="group.kind === 'session'">
                                <span v-if="group.waiting" class="tasks-view__dot" role="img" :aria-label="stateLabel('waiting')" :title="stateLabel('waiting')"></span>
                                <span v-else-if="group.head !== null" class="i-lucide-loader-circle tasks-view__spin" role="img" :aria-label="stateLabel('running')" :title="stateLabel('running')"></span>
                                <span v-else class="i-lucide-messages-square tasks-group__kind-icon" aria-hidden="true"></span>
                            </template>
                            <span v-else :class="group.kind === 'project' ? 'i-lucide-book-open' : 'i-lucide-app-window'" class="tasks-group__kind-icon" aria-hidden="true"></span>
                        </span>
                        <span :id="titleId(group.key)" class="tasks-group__title" :title="group.title">
                            <span class="tasks-group__name">{{ group.title }}</span>
                            <Transition name="tasks-fade"><span v-if="group.waiting" class="tasks-group__badge">{{ port.t(tasksText("list.waiting")) }}</span></Transition>
                            <span v-if="group.kind !== 'session' || group.collapsed" class="tasks-group__count">{{ group.count }}</span>
                        </span>
                        <span class="tasks-view__status" :title="group.head?.status" data-group-status>{{ group.head?.status }}</span>
                        <span class="tasks-view__progress"></span>
                        <span class="tasks-view__time" :title="group.head?.time.full">{{ group.head?.time.short }}</span>
                        <span class="tasks-view__actions">
                            <Button v-if="group.open !== null" size="xs" variant="accent" focus-ring="inset" :class="group.waiting ? 'text-[var(--status-warning)]' : ''" :aria-describedby="titleId(group.key)" data-group-open @click="openGroup(group)"><span class="tasks-view__go-label">{{ port.t(tasksText("list.open")) }}</span><span class="tasks-view__go i-lucide-arrow-up-right" aria-hidden="true"></span></Button>
                            <Button v-if="group.head?.row.stoppable" class="tasks-view__steady" size="xs" variant="ghost" focus-ring="inset" :disabled="stopping(group.head.row)" :aria-describedby="titleId(group.key)" data-group-stop @click="stopRow(group.head.row)">{{ port.t(tasksText(stopping(group.head.row) ? "list.stopping" : "list.stop")) }}</Button>
                        </span>
                        <span class="tasks-view__remove"></span>
                    </div>
                    <Collapsible :open="!group.collapsed">
                        <TransitionGroup tag="ul" name="tasks-motion" class="tasks-group__rows" v-bind="LIST_ROLE">
                            <li v-for="{row, title, kind, status, time} in group.rows" :key="row.key" class="tasks-view__grid tasks-view__row" :data-state="row.state" :data-row="row.key" :data-located="locatedRow === row.key || undefined">
                                <span class="tasks-view__lead"></span>
                                <span class="tasks-view__icon">
                                    <span v-if="row.state === 'running'" class="i-lucide-loader-circle tasks-view__spin" role="img" :aria-label="stateLabel(row.state)" :title="stateLabel(row.state)"></span>
                                    <span v-else class="tasks-view__dot" role="img" :aria-label="stateLabel(row.state)" :title="stateLabel(row.state)"></span>
                                </span>
                                <span :id="titleId(row.key)" class="tasks-view__title" :title="kind === null ? title : `${kind} ${title}`"><span v-if="kind !== null" class="tasks-view__kind">{{ kind }}</span>{{ title }}</span>
                                <span class="tasks-view__status" :title="status" data-task-status>{{ status }}</span>
                                <span class="tasks-view__progress">
                                    <template v-if="isLive(row.state)">
                                        <span v-if="percentOf(row) !== null" class="tasks-view__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percentOf(row)!" :aria-labelledby="titleId(row.key)"><i class="tasks-view__bar-fill" :style="{transform: `translateX(${percentOf(row)! - 100}%)`}"></i></span>
                                        <span v-else class="tasks-view__bar" role="progressbar" :aria-valuetext="stateLabel(row.state)" :aria-labelledby="titleId(row.key)"><i class="tasks-view__bar-fill nb-ui-indeterminate-runner"></i></span>
                                        <span class="tasks-view__percent" aria-hidden="true">{{ percentOf(row) === null ? "" : `${percentOf(row)}%` }}</span>
                                    </template>
                                </span>
                                <span class="tasks-view__time" :title="time.full">{{ time.short }}</span>
                                <span class="tasks-view__actions">
                                    <template v-if="row.own !== null">
                                        <Button v-if="row.state === 'running' && row.own.cancellable" class="tasks-view__steady" size="xs" variant="ghost" focus-ring="inset" :disabled="row.own.cancelRequested" :aria-describedby="titleId(row.key)" data-task-cancel @click="store.cancel(row.own.id)">{{ port.t(tasksText(row.own.cancelRequested ? "list.cancelling" : "list.cancel")) }}</Button>
                                        <Button v-if="row.own.retryable" size="xs" variant="accent" focus-ring="inset" :aria-describedby="titleId(row.key)" data-task-retry @click="store.retry(row.own.id)">{{ port.t(tasksText("list.retry")) }}</Button>
                                        <Button v-if="row.own.hasDetail" size="xs" variant="ghost" focus-ring="inset" :aria-describedby="titleId(row.key)" data-task-detail @click="openDetail(row)">{{ port.t(tasksText("list.detail")) }}</Button>
                                    </template>
                                    <template v-else>
                                        <Button v-if="row.open !== null" size="xs" variant="accent" focus-ring="inset" :class="row.state === 'waiting' ? 'text-[var(--status-warning)]' : ''" :aria-describedby="titleId(row.key)" data-row-open @click="openRow(row)"><span class="tasks-view__go-label">{{ port.t(tasksText("list.open")) }}</span><span class="tasks-view__go i-lucide-arrow-up-right" aria-hidden="true"></span></Button>
                                        <Button v-if="row.stoppable" class="tasks-view__steady" size="xs" variant="ghost" focus-ring="inset" :disabled="stopping(row)" :aria-describedby="titleId(row.key)" data-row-stop @click="stopRow(row)">{{ port.t(tasksText(stopping(row) ? "list.stopping" : "list.stop")) }}</Button>
                                    </template>
                                </span>
                                <span class="tasks-view__remove">
                                    <IconButton v-if="row.own !== null && row.state !== 'running'" size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="port.t(tasksText('list.remove'))" :title="port.t(tasksText('list.remove'))" :aria-describedby="titleId(row.key)" data-task-remove @click="store.remove(row.own.id)" />
                                </span>
                            </li>
                        </TransitionGroup>
                    </Collapsible>
                </section>
            </TransitionGroup>
            <p v-if="more > 0" class="tasks-view__note" data-rows-more>{{ port.t(tasksText("list.more", {count: more})) }}</p>
            <p v-if="elsewhere > 0" class="tasks-view__note"><span data-rows-elsewhere>{{ port.t(tasksText("list.elsewhere", {count: elsewhere})) }}</span><Button size="xs" variant="accent" focus-ring="inset" data-rows-show-all @click="rows.setAll(true)">{{ port.t(tasksText("list.showAll")) }}</Button></p>
        </template>
        <!-- 挡页面：只看，查看单条任务的脱敏诊断原文与复制 -->
        <ModalDialog
            v-if="detail !== null"
            v-model:open="detailOpen"
            size="md"
            :title="detail.title"
            initial-focus="[data-detail-dialog-body]"
            @closed="detail = null"
        >
            <div data-detail-dialog-body tabindex="-1" class="outline-none">
                <pre class="tasks-view__detail-text" data-detail-dialog-text><span v-for="(line, index) in detailLines" :key="index" class="tasks-view__detail-line" :style="hangingIndent(line)">{{ line }}</span></pre>
                <p v-if="detail.truncated" class="tasks-view__detail-note" data-detail-dialog-truncated>{{ uiText("detailDialog.truncated") }}</p>
            </div>
            <template #footer="{cancel}">
                <CopyButton :text="detail.text" :label="uiText('detailDialog.copy')" />
                <Button variant="secondary" @click="cancel">{{ uiText("detailDialog.close") }}</Button>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.tasks-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    overflow: auto;
    padding: 6px 10px 8px;
    background: var(--panel-surface);
    /* 窄时换排法看的是视图自己的宽度（底部面板可以很窄），不是窗口宽度。 */
    container-type: inline-size;
}

/* 空、读取中与读取失败同一个版式：图标、一句话、能做的事，居中。 */
.tasks-view__empty {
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

.tasks-view__empty-icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.tasks-view__empty-icon--failed {
    color: var(--status-danger);
}

.tasks-view__empty-text {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

/* 块级排列，不用 flex：离开的组与行改成 absolute 时，块级里它停在原处淡出；flex 里会跳到容器顶部。 */
.tasks-view__groups {
    position: relative;
}

.tasks-group + .tasks-group {
    margin-top: var(--space-2);
}

/* 每组一个网格，各组同一套列（进度、时间与按钮定宽），所以组与组之间各列对齐。窄的排法在文件末尾。 */
.tasks-view__grid {
    display: grid;
    grid-template-columns: 20px 18px minmax(8em, 1.32fr) minmax(0, 1.12fr) 96px 4.5em 10em 24px;
    column-gap: 10px;
    align-items: center;
    min-height: 36px;
    padding-inline: var(--space-2);
    border-radius: var(--radius-button-md);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.tasks-view__row:hover,
.tasks-group[data-kind="session"] > .tasks-group__head:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* 从状态栏定位到的那一行：垫一层强调色淡底，停一会儿再淡去。 */
.tasks-view__row[data-located],
.tasks-view__row[data-located]:hover {
    background: var(--accent-bg);
}

/* 会话块：一块浅底的圆角块；块里有等你处理的行时是浅警示色底，画法同工作流列表的选中行。 */
.tasks-group[data-kind="session"] {
    border-radius: var(--radius-button-md);
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
    transition:
        background-color var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-base) var(--ease-layout);
}

.tasks-group[data-kind="session"][data-waiting] {
    background: color-mix(in srgb, var(--status-warning) 7%, transparent);
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--status-warning) 24%, transparent);
}

/* 项目与应用的组头是一行小标题，比行矮一档，靠近它自己的行。 */
.tasks-group__head[data-head-kind="caption"] {
    min-height: 28px;
}

.tasks-group__rows {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
}

.tasks-view__lead {
    display: flex;
    align-items: center;
    justify-content: center;
}

:deep(.tasks-group__chevron) {
    transition: transform var(--motion-move) var(--ease-layout);
}

[data-collapsed] :deep(.tasks-group__chevron) {
    transform: rotate(-90deg);
}

.tasks-view__icon {
    display: grid;
    place-items: center;
}

.tasks-group__kind-icon {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

/*
 * 状态标记与工作流列表同一套：在跑转圈、等你处理是带晕的橙点、完成是绿点、已取消是空心圈；已中断是橙色空心圈，失败是红色菱形。
 * 失败与完成不只差颜色：失败的进展一列只写原因，形状也要分得开。
 */
.tasks-view__dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    box-shadow: inset 0 0 0 1.5px var(--text-muted);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

[data-state="waiting"] .tasks-view__dot {
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 14%, transparent);
}

[data-state="succeeded"] .tasks-view__dot {
    background: var(--status-success);
    box-shadow: none;
}

[data-state="failed"] .tasks-view__dot {
    border-radius: 1.5px;
    background: var(--status-danger);
    box-shadow: none;
    transform: rotate(45deg);
}

[data-state="interrupted"] .tasks-view__dot {
    box-shadow: inset 0 0 0 1.5px var(--status-warning);
}

.tasks-view__spin {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--status-info);
    animation: tasks-view-spin calc(var(--motion-enter) * 3.6) linear infinite;
}

@keyframes tasks-view-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .tasks-view__spin {
        animation: none;
    }
}

.tasks-group__title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
    min-width: 0;
}

.tasks-group__name {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

[data-head-kind="session"] .tasks-group__name {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

[data-head-kind="caption"] .tasks-group__name {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

/* 与底部入口条的角标同一种画法。 */
.tasks-group__badge {
    flex: none;
    height: 16px;
    padding-inline: 5px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    /* 徽标压在浅警示底的会话块上，两层橙底叠起来原色对比度不到 4.5，往正文色混一些。 */
    color: color-mix(in srgb, var(--status-warning) 78%, var(--text-main));
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    line-height: 16px;
    white-space: nowrap;
}

.tasks-group__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.tasks-view__title,
.tasks-view__status {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tasks-view__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.tasks-view__kind {
    margin-inline-end: 7px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
}

.tasks-view__status {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast) var(--ease-layout);
}

[data-state="running"] > .tasks-view__status {
    color: var(--status-info);
    font-weight: var(--weight-medium);
}

[data-state="waiting"] > .tasks-view__status {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

[data-state="failed"] > .tasks-view__status {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

[data-state="cancelled"] > .tasks-view__status {
    color: var(--text-muted);
}

.tasks-view__progress {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.tasks-view__bar {
    flex: 1 1 0;
    overflow: hidden;
    min-width: 0;
    height: 3.5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.tasks-view__bar-fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--status-info);
}

.tasks-view__bar-fill:not(.nb-ui-indeterminate-runner) {
    transition: transform var(--motion-move) var(--ease-layout);
}

[data-state="waiting"] .tasks-view__bar-fill {
    background: var(--status-warning);
}

.tasks-view__percent {
    flex: none;
    width: 2.8em;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: end;
}

.tasks-view__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: end;
    white-space: nowrap;
}

.tasks-view__actions {
    display: flex;
    justify-content: flex-end;
    gap: 2px;
}

.tasks-view__go {
    width: 11px;
    height: 11px;
}

/* “停止”变“正在停止”、“取消”变“正在取消”时宽度不变，旁边的“打开”不被挤动。 */
.tasks-view__steady {
    min-width: 6em;
}

/* 移除是收拾用的，平时退后一档；触屏没有悬停，所以不藏起来。 */
.tasks-view__remove {
    display: flex;
    justify-content: center;
    opacity: 0.6;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.tasks-view__row:hover .tasks-view__remove,
.tasks-view__remove:focus-within {
    opacity: 1;
}

.tasks-view__note {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
    margin: var(--space-1) 0 0;
    padding-inline: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/*
 * 组与行的出现、消失与挪位（提供方清掉一行、会话结束整块消失、换范围）：进来的淡入；离开的脱离排版、原处淡出，其余的从原位滑到新位置。
 * 系统减少动态效果时挪位的 `--motion-move` 是 0，淡入淡出照常。这几条放在最后、带上视图的类：会话块自己的底色过渡选择器更具体，排在前面会把它们盖掉；
 * `TransitionGroup` 拿第一个子元素（常是会话块）判断有没有 transform 过渡，判成没有就整组不做挪位。
 */
.tasks-view .tasks-motion-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.tasks-view .tasks-motion-leave-active {
    position: absolute;
    inset-inline: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.tasks-view .tasks-motion-enter-from,
.tasks-view .tasks-motion-leave-to {
    opacity: 0;
}

.tasks-view .tasks-motion-move {
    transition: transform var(--motion-move) var(--ease-layout), background-color var(--motion-base) var(--ease-layout);
}

/* 组头的“等你处理”徽标：在原处淡入淡出。 */
.tasks-fade-enter-active,
.tasks-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.tasks-fade-enter-from,
.tasks-fade-leave-to {
    opacity: 0;
}

/* 默认布局里底部面板约 650px 宽：进度只留条，把宽度让给标题与进展。 */
@container (max-width: 760px) {
    .tasks-view__grid {
        grid-template-columns: 20px 18px minmax(8em, 1.32fr) minmax(0, 1.12fr) 38px 3.6em 9.4em 24px;
        column-gap: var(--space-2);
    }

    .tasks-view__percent {
        display: none;
    }
}

/*
 * 视图不到 600px 宽（例如 390 宽的窗口）：一行放不下，每件改排两行：第一行缩进、图标、标题、时间、按钮、移除，第二行在标题下面放进展，
 * 进度条在它右边。
 */
@container (max-width: 600px) {
    .tasks-view__grid {
        grid-template-columns: 20px 18px minmax(0, 1fr) minmax(3em, max-content) max-content 24px;
        column-gap: var(--space-2);
        padding-block: var(--space-1);
    }

    .tasks-view__lead { grid-area: 1 / 1; }
    .tasks-view__icon { grid-area: 1 / 2; }
    .tasks-view__title,
    .tasks-group__title { grid-area: 1 / 3; }
    .tasks-view__time { grid-area: 1 / 4; }
    .tasks-view__actions { grid-area: 1 / 5; }
    .tasks-view__remove { grid-area: 1 / 6; }
    .tasks-view__status { grid-area: 2 / 3 / 3 / 4; }
    .tasks-group__head .tasks-view__status { grid-column-end: 7; }
    .tasks-view__progress {
        grid-area: 2 / 4 / 3 / 7;
        justify-self: end;
        width: 116px;
    }

    .tasks-view__percent {
        display: block;
    }

    .tasks-view__status:empty,
    .tasks-view__progress:empty {
        display: none;
    }
}

/* 手机宽：“打开”只画箭头，名字留给读屏，宽度让给标题。 */
@container (max-width: 460px) {
    .tasks-view__go-label {
        position: absolute;
        overflow: hidden;
        width: 1px;
        height: 1px;
        clip-path: inset(50%);
        white-space: nowrap;
    }
}

.tasks-view__detail-text {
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

.tasks-view__detail-line {
    display: block;
    min-height: 1lh;
}

.tasks-view__detail-note {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
