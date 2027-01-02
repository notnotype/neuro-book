<script setup lang="ts">
/** 资源管理器视图的界面（同名 .md）。 */
import {AlertDialog, Button, ContextMenu, IconButton, ModalDialog, Checkbox, Input, Popover} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, ref, shallowRef, watch} from "vue";

import type {DropAction, DropOver} from "../actions/drop";
import type {CollisionChoice} from "../actions/paste-plan";
import type {BatchAction, Dialog as ExplorerDialog, KeyOutcome, Notice, OperationReport, Unknown} from "../controller";
import {nameErrorText} from "../feedback-text";
import type {MenuEntry} from "../menu";
import {useRootLabel} from "../root-label";
import {useExplorerText} from "../text";
import type {FieldProblem} from "nbook/shared/store/problem";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import FailureDetail from "nbook/ui/failure/FailureDetail.vue";
import SidebarFind from "nbook/ui/sidebar/SidebarFind.vue";
import SidebarModes from "nbook/ui/sidebar/SidebarModes.vue";
import type {Modifiers, MotionNote, TreeKey} from "@notnotype/nb-tree";
import type {Row} from "../tree/rows";
import ExplorerFeedback from "./ExplorerFeedback.vue";
import ExplorerTree from "./ExplorerTree.vue";
import FileMatches from "./FileMatches.vue";
import SessionsFrame from "./SessionsFrame.vue";
import type {FileFindState} from "../file-find";
import type {SessionScope} from "../sessions/session-list";
import type {SessionsViewState} from "../sessions/view-state";

const props = defineProps<{
    /** 四个视图里的哪一个；不分视图时不给。 */
    view?: "files" | "sessions" | "agent" | "reference" | null;
    /** 树的可访问名称；不给时是“文件”。 */
    label?: string;
    /** 按名称找文件的状态；只有文件视图给。 */
    find?: FileFindState | null;
    /** 面板头给的位置：文件视图只有右端，会话视图有标题与标题后面那一格。没有时（Lab、并成标签条）不画头上的东西。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 会话视图的状态；别的视图不给。 */
    sessions?: SessionsViewState | null;
    rows: ReadonlyArray<Row>;
    selected: ReadonlyArray<string>;
    focus: string | null;
    ready: boolean;
    notice: Notice | null;
    problem: FieldProblem | null;
    handleKey: (key: TreeKey, page: number) => KeyOutcome;
    /** 项目根显示的作品名（书名，没有时是目录原名）；没有绑定项目时不给。 */
    projectTitle?: string | null;
    editing?: {readonly id: string; readonly name: string; readonly error: string | null; readonly busy: boolean} | null;
    /** 打开着的右键菜单：位置与菜单项。 */
    menu?: {readonly x: number; readonly y: number; readonly entries: ReadonlyArray<MenuEntry>} | null;
    dialog?: ExplorerDialog | null;
    report?: OperationReport | null;
    running?: {readonly action: BatchAction; readonly count: number} | null;
    unknown?: Unknown | null;
    startDrag?: (id: string) => boolean;
    previewDrop?: (over: DropOver | null) => DropAction;
    drag?: {readonly sources: ReadonlyArray<string>; readonly action: DropAction} | null;
    /** 最近一次提交的结构变化预告，交给树放动画。 */
    motion?: MotionNote | null;
    /** 每次变化都把焦点放回树上（编辑与确认结束后）。 */
    focusRequest?: number;
    /** 要滚进视野的行（跟随当前对话），`seq` 变了才滚；只滚动，不动焦点与选择。 */
    scrollRequest?: {readonly id: string; readonly seq: number} | null;
    /** 设置的缩进参考线档位；默认 `hover`。 */
    indentGuides?: "none" | "hover" | "always";
    /** 设置“隐藏 Markdown 扩展名”；默认 false。 */
    hideMarkdownExtension?: boolean;
}>();

const port = useText();
const text = useExplorerText();
const rootLabel = useRootLabel();

const emit = defineEmits<{
    (event: "find-toggle", open: boolean): void;
    (event: "find-query", query: string): void;
    (event: "find-open", address: string, keep: boolean): void;
    (event: "session-scope", scope: SessionScope): void;
    (event: "session-search", query: string): void;
    (event: "session-retry"): void;
    (event: "session-end", distance: number): void;
    (event: "new-conversation"): void;
    (event: "view-all"): void;
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    (event: "retry", address: string): void;
    (event: "reconnect", scheme: string): void;
    (event: "open-project"): void;
    (event: "dismiss-notice"): void;
    (event: "dismiss-report"): void;
    (event: "cancel-running"): void;
    (event: "prefs-retry"): void;
    (event: "prefs-discard"): void;
    (event: "focus-change", focused: boolean): void;
    (event: "edit-input", name: string): void;
    (event: "edit-commit"): void;
    (event: "edit-cancel"): void;
    (event: "menu-command", key: string): void;
    (event: "menu-close"): void;
    (event: "delete-confirm"): void;
    (event: "display-commit", title: string, icon: string): void;
    (event: "dialog-close"): void;
    (event: "collision", choice: CollisionChoice, all: boolean): void;
    (event: "dirty-copy", choice: "save" | "disk" | "cancel"): void;
    (event: "recheck"): void;
    (event: "abandon"): void;
    (event: "drag-hover", over: DropOver | null): void;
    (event: "drag-drop", over: DropOver | null): void;
    (event: "drag-cancel"): void;
    (event: "drag-expand", id: string): void;
}>();

const tree = ref<InstanceType<typeof ExplorerTree> | null>(null);
const focusTree = (): void => {
    void nextTick(() => tree.value?.focus());
};
watch(() => props.focusRequest, focusTree);

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const elementOf = (slot: object | null | undefined): HTMLElement | null => (slot instanceof HTMLElement ? slot : null);
const headEnd = computed(() => elementOf(props.headSlots?.end));
const headTitle = computed(() => elementOf(props.headSlots?.title));
const headAfter = computed(() => elementOf(props.headSlots?.afterTitle));

/* ---------- 按名称找文件 ---------- */

const findBox = ref<InstanceType<typeof SidebarFind> | null>(null);
const findButton = ref<{$el: HTMLElement} | null>(null);
/** 有字时结果替换树；只打开了框、还没输入时树照旧。 */
const showMatches = computed(() => props.find?.open === true && (props.find.matches !== null || props.find.failed));
function openFind(): void {
    emit("find-toggle", true);
    void nextTick(() => findBox.value?.focus());
}
function closeFind(): void {
    emit("find-toggle", false);
    findButton.value?.$el.focus({preventScroll: true});
}
function openFirstMatch(): void {
    const first = props.find?.matches?.[0];
    if (first !== undefined) emit("find-open", first.address, true);
}
/** 树上按“/”打开查找；内联输入框里的“/”照常输入。 */
function onViewKeydown(event: KeyboardEvent): void {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || props.find == null || headEnd.value === null) return;
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    openFind();
}
const scopes = computed(() => [{value: "open", label: text("sessions.scopeOpen")}, {value: "all", label: text("sessions.scopeAll")}]);

const roots = computed(() => props.rows.flatMap((row) => (row.kind === "root" ? [row] : [])));
const unbound = computed(() => roots.value.some((root) => root.status.kind === "unbound"));
const ended = computed(() => roots.value.flatMap((root) => (root.status.kind === "ended" ? [{scheme: root.scheme, reason: root.status.reason}] : [])));

const problemText = computed(() => {
    const problem = props.problem;
    if (problem === null) return "";
    const key = problem.kind === "unread" ? "view.prefsUnread" : problem.kind === "protected" ? "view.prefsProtected" : "view.prefsUnsaved";
    return text(key);
});

const menuItems = computed((): ContextMenuItem[] => (props.menu?.entries ?? []).map((entry) => (entry.kind === "separator"
    ? {separator: true}
    : {
        label: entry.label,
        disabled: entry.disabled,
        tone: entry.danger ? "danger" : "neutral",
        ...(entry.shortcut === null ? {} : {shortcut: entry.shortcut}),
        ...(entry.reason === null ? {} : {title: entry.reason}),
        ...(entry.checked === null ? {} : {type: "checkbox" as const, checked: entry.checked}),
        action: () => emit("menu-command", entry.key),
    })));

const deleteDialog = computed(() => (props.dialog?.kind === "delete" ? props.dialog : null));
const displayDialog = computed(() => (props.dialog?.kind === "display" ? props.dialog : null));
const dirtyCopyDialog = computed(() => (props.dialog?.kind === "dirty-copy" ? props.dialog : null));
const displayTitle = ref("");
const displayIcon = ref("");
const viewRoot = ref<HTMLElement | null>(null);
/**
 * 展示名小浮层贴着的元素：被改的那一行。打开那一刻行已经画在页面上（命令从行上发起）；树是虚拟列表，行不在窗口里时
 * 退回贴整个视图，浮层不会因为找不到锚点而打不开。关闭后保留，让浮层播完退场动画。
 */
const displayAnchor = shallowRef<HTMLElement | null>(null);
// 只在换了要改的那一项（或视图刚挂上）时重新取值：提交中控制器会换一个带 busy 的新对象，输入不该跟着被还原。
watch([() => displayDialog.value?.address, viewRoot], () => {
    const dialog = displayDialog.value;
    if (dialog === null) return;
    displayTitle.value = dialog.title;
    displayIcon.value = dialog.icon;
    const row = props.rows.find((candidate) => candidate.kind === "entry" && candidate.address === dialog.address);
    const element = row === undefined ? null : [...viewRoot.value?.querySelectorAll<HTMLElement>("[data-explorer-row]") ?? []].find((candidate) => candidate.dataset.explorerRow === row.id) ?? null;
    displayAnchor.value = element ?? viewRoot.value;
}, {immediate: true});
/** 点外面或 Escape 关浮层 = 放弃这次修改；提交中不关，结果出来控制器自己收。 */
const onDisplayOpen = (open: boolean): void => {
    if (!open && displayDialog.value?.busy !== true) emit("dialog-close");
};
const commitDisplay = (): void => {
    if (displayDialog.value?.busy === true) return;
    emit("display-commit", displayTitle.value, displayIcon.value);
};

const collisionDialog = computed(() => (props.dialog?.kind === "collision" ? props.dialog : null));
const collisionName = ref("");
const collisionAll = ref(false);
// 每次问一项都换成它的候选名；“对其余都这样”只在本次粘贴里有效，换一项时保留勾选。
watch(() => collisionDialog.value?.source, () => {
    if (collisionDialog.value !== null) collisionName.value = collisionDialog.value.candidate;
}, {immediate: true});
watch(() => collisionDialog.value === null, (closed) => {
    if (closed) collisionAll.value = false;
});
const collisionError = computed(() => (collisionDialog.value?.error == null ? "" : nameErrorText(port, collisionDialog.value.error)));

/**
 * 菜单关闭：Escape 与 Tab 让焦点回到树上；外部点击时焦点已随用户落到被点的地方，不抢回。选了一项时，那一项可能已经打开
 * 浮层（展示名）并把焦点放了进去，抢回树上浮层会以为焦点出去而自己关掉；所以等一个宏任务（浮层挂上、取焦点都在渲染之后），
 * 焦点还在菜单上或已经丢了才回树。内联输入、确认框这类随后才取焦点的，照样从树上把焦点拿走。
 */
const closeMenu = (reason: ContextMenuCloseReason): void => {
    emit("menu-close");
    if (reason === "outside") return;
    if (reason !== "select") {
        focusTree();
        return;
    }
    setTimeout(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || !active.isConnected || active.closest("[role='menu']") !== null) tree.value?.focus();
    }, 0);
};

defineExpose({focusTree});
</script>

<template>
    <div ref="viewRoot" class="grid h-full min-h-0 w-full grid-rows-[auto_minmax(0,1fr)_fit-content(40%)] text-sm" :data-explorer-view="view ?? ''" :data-session-scope="sessions?.scope" @keydown="onViewKeydown">
        <Teleport v-if="find != null && headEnd !== null" :to="headEnd">
            <IconButton ref="findButton" size="xs" icon-class="i-lucide-list-filter" :aria-pressed="find.open" :aria-label="text('find.label')" :title="text('find.button')" class="nbook-toggle explorer-tool" data-explorer-find @click="find.open ? closeFind() : openFind()" />
            <SidebarFind
                ref="findBox"
                :model-value="find.query"
                :open="find.open"
                :label="text('find.label')"
                :placeholder="text('find.placeholder')"
                :close-label="text('find.close')"
                data-explorer-find-input
                @update:model-value="(value) => emit('find-query', value)"
                @close="closeFind"
                @submit="openFirstMatch"
            />
        </Teleport>
        <template v-if="sessions != null && headTitle !== null && headAfter !== null">
            <Teleport :to="headTitle"><span class="explorer-title">{{ label }}</span></Teleport>
            <Teleport :to="headAfter"><SidebarModes :label="text('sessions.scopes')" :options="scopes" :model-value="sessions.scope" data-session-scopes @update:model-value="(value) => emit('session-scope', value as SessionScope)" /></Teleport>
        </template>
        <div class="min-w-0">
            <div v-if="unbound" class="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)]" data-explorer-unbound>
                <span>{{ text("tree.noProject") }}</span>
                <button type="button" class="nb-ui-focus-ring rounded px-1.5 py-0.5 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]" @click="emit('open-project')">{{ text("view.openProject") }}</button>
            </div>
            <div v-for="root in ended" :key="root.scheme" class="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)]" :data-explorer-ended="root.scheme" role="status">
                <span class="min-w-0 break-words">{{ text("view.ended", {root: rootLabel(root.scheme, projectTitle)}) }}</span>
                <button type="button" class="nb-ui-focus-ring rounded px-1.5 py-0.5 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]" @click="emit('reconnect', root.scheme)">{{ text("view.reconnect") }}</button>
                <FailureDetail :key="root.reason" :detail="root.reason" align="start" />
            </div>
            <div v-if="problem !== null" class="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)]" data-explorer-problem role="status">
                <span class="min-w-0 break-words">{{ problemText }}</span>
                <button v-if="problem.kind !== 'protected'" type="button" class="nb-ui-focus-ring rounded px-1.5 py-0.5 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]" @click="emit('prefs-retry')">{{ text(problem.kind === "unread" ? "view.reload" : "view.retry") }}</button>
                <FailureDetail :key="problem.code" :detail="problem.code" align="start" />
                <button v-if="problem.kind === 'unsaved'" type="button" class="nb-ui-focus-ring rounded px-1.5 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]" @click="emit('prefs-discard')">{{ text("view.discard") }}</button>
            </div>
        </div>
        <FileMatches v-if="ready && showMatches" :state="find!" @open="(address: string, keep: boolean) => emit('find-open', address, keep)" />
        <SessionsFrame
            v-else-if="ready"
            :state="sessions ?? null"
            @search="(query) => emit('session-search', query)"
            @retry="emit('session-retry')"
            @new-conversation="emit('new-conversation')"
            @view-all="emit('view-all')"
        >
        <ExplorerTree
            ref="tree"
            :rows="rows"
            :selected="selected"
            :focus="focus"
            :label="label ?? text('tree.label')"
            :now="sessions?.now"
            @end-distance="(distance: number) => emit('session-end', distance)"
            :handle-key="handleKey"
            :project-title="projectTitle ?? null"
            :indent-guides="indentGuides ?? 'hover'"
            :hide-markdown-extension="hideMarkdownExtension === true"
            :editing="editing ?? null"
            :scroll-request="scrollRequest ?? null"
            :start-drag="startDrag"
            :preview-drop="previewDrop"
            :drag="drag ?? null"
            :motion="motion ?? null"
            @row-press="(id, modifiers, part) => emit('row-press', id, modifiers, part)"
            @row-activate="(id) => emit('row-activate', id)"
            @row-context="(id, x, y) => emit('row-context', id, x, y)"
            @retry="(address) => emit('retry', address)"
            @focus-change="(focused) => emit('focus-change', focused)"
            @edit-input="(name) => emit('edit-input', name)"
            @edit-commit="emit('edit-commit')"
            @edit-cancel="emit('edit-cancel')"
            @drag-hover="(over) => emit('drag-hover', over)"
            @drag-drop="(over) => emit('drag-drop', over)"
            @drag-cancel="emit('drag-cancel')"
            @drag-expand="(id) => emit('drag-expand', id)"
        />
        </SessionsFrame>
        <div v-else role="status" aria-busy="true" class="px-3 py-2 text-xs text-[var(--text-muted)]" data-explorer-loading>{{ text("tree.loading") }}</div>
        <ExplorerFeedback
            :notice="notice"
            :report="report ?? null"
            :running="running ?? null"
            :unknown="unknown ?? null"
            @dismiss="emit('dismiss-notice')"
            @dismiss-report="emit('dismiss-report')"
            @cancel="emit('cancel-running')"
            @recheck="emit('recheck')"
            @abandon="emit('abandon')"
        />
        <ContextMenu :open="menu != null" :x="menu?.x ?? 0" :y="menu?.y ?? 0" :items="menuItems" @request-close="closeMenu" />
        <AlertDialog
            :open="deleteDialog !== null"
            :title="text('dialog.delete.title', {count: deleteDialog?.items.length ?? 0})"
            :confirm-label="text('dialog.delete.confirm')"
            :cancel-label="text('common.cancel')"
            tone="danger"
            @confirm="emit('delete-confirm')"
            @cancel="emit('dialog-close')"
            @closed="focusTree"
        >
            <template #description>
                <p>{{ text("dialog.delete.description") }}</p>
                <ul class="mt-2 max-h-[40vh] overflow-y-auto break-words text-xs" data-explorer-delete-items>
                    <li v-for="item in deleteDialog?.items ?? []" :key="item.address">{{ item.address }}</li>
                </ul>
                <template v-if="(deleteDialog?.unsaved.length ?? 0) > 0">
                    <p class="mt-3 text-[var(--status-danger)]">{{ text("dialog.delete.unsaved") }}</p>
                    <ul class="mt-1 max-h-[20vh] overflow-y-auto break-words text-xs" data-explorer-delete-unsaved>
                        <li v-for="address in deleteDialog?.unsaved ?? []" :key="address">{{ address }}</li>
                    </ul>
                </template>
            </template>
        </AlertDialog>
        <!-- 复制含未保存文档的文件：取消、用磁盘版本（第三个出口）、先保存（确认）；写不出的视图没有“先保存”，“用磁盘版本”顶上确认 -->
        <AlertDialog
            :open="dirtyCopyDialog !== null"
            :title="text('dialog.dirtyCopy.title')"
            :cancel-label="text('common.cancel')"
            :confirm-label="text(dirtyCopyDialog?.saveable === false ? 'dialog.dirtyCopy.disk' : 'dialog.dirtyCopy.save')"
            :alternate-label="dirtyCopyDialog?.saveable === false ? undefined : text('dialog.dirtyCopy.disk')"
            tone="neutral"
            data-explorer-dirty-copy-dialog
            @cancel="emit('dirty-copy', 'cancel')"
            @alternate="emit('dirty-copy', 'disk')"
            @confirm="emit('dirty-copy', dirtyCopyDialog?.saveable === false ? 'disk' : 'save')"
        >
            <template #description>
                <div class="flex flex-col gap-2" data-explorer-dirty-copy>
                    <p>{{ text(dirtyCopyDialog?.saveable === false ? "dialog.dirtyCopy.unrepresentable" : "dialog.dirtyCopy.body") }}</p>
                    <ul class="max-h-[30vh] overflow-y-auto break-words text-xs">
                        <li v-for="address in dirtyCopyDialog?.documents ?? []" :key="address">{{ address }}</li>
                    </ul>
                </div>
            </template>
        </AlertDialog>
        <Popover
            :open="displayDialog !== null && displayAnchor !== null"
            :anchor="displayAnchor"
            side="bottom"
            align="start"
            content-class="w-[18rem]"
            :label="text('dialog.display.title', {name: displayDialog?.name ?? ''})"
            @update:open="onDisplayOpen"
        >
            <form class="flex flex-col gap-3 text-sm" data-explorer-display @submit.prevent="commitDisplay">
                <label class="flex flex-col gap-1">
                    <span class="text-xs text-[var(--text-secondary)]">{{ text("dialog.display.name") }}</span>
                    <Input v-model="displayTitle" size="sm" :disabled="displayDialog?.busy === true" data-explorer-display-title />
                </label>
                <label class="flex flex-col gap-1">
                    <span class="text-xs text-[var(--text-secondary)]">{{ text("dialog.display.icon") }}</span>
                    <Input v-model="displayIcon" size="sm" :disabled="displayDialog?.busy === true" data-explorer-display-icon />
                </label>
                <p class="text-xs text-[var(--text-muted)]">{{ text("dialog.display.hint") }}</p>
                <div class="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" :disabled="displayDialog?.busy === true" data-explorer-display-cancel @click="emit('dialog-close')">{{ text("common.cancel") }}</Button>
                    <Button variant="primary" size="sm" type="submit" :loading="displayDialog?.busy === true" data-explorer-display-save>{{ text("dialog.display.save") }}</Button>
                </div>
            </form>
        </Popover>
        <!-- 挡页面：阻断，复制或移动在这一项上暂停等答复，答完才接着做；关闭就是取消剩余，没有要保存的东西，所以 dirty 为 false -->
        <ModalDialog
            :open="collisionDialog !== null"
            :title="text('dialog.collision.title')"
            :cancel-label="text('dialog.collision.cancel')"
            size="sm"
            :close-on-overlay="false"
            :dirty="false"
            @request-close="emit('dialog-close')"
        >
            <form class="flex flex-col gap-3 text-sm" data-explorer-collision @submit.prevent="emit('collision', {kind: 'rename', name: collisionName}, collisionAll)">
                <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                    <dt class="text-[var(--text-secondary)]">{{ text("dialog.collision.source") }}</dt>
                    <dd class="break-words" data-explorer-collision-source>{{ collisionDialog?.source }}</dd>
                    <dt class="text-[var(--text-secondary)]">{{ text("dialog.collision.target") }}</dt>
                    <dd class="break-words" data-explorer-collision-target>{{ collisionDialog?.target }}</dd>
                </dl>
                <label class="flex flex-col gap-1">
                    <span class="text-xs text-[var(--text-secondary)]">{{ text("dialog.collision.name") }}</span>
                    <Input
                        v-model="collisionName"
                        size="sm"
                        :aria-invalid="collisionError ? 'true' : undefined"
                        :aria-describedby="collisionError ? 'explorer-collision-error' : undefined"
                        data-explorer-collision-name
                    />
                </label>
                <p v-if="collisionError" id="explorer-collision-error" role="alert" class="text-xs text-[var(--status-danger)]">{{ collisionError }}</p>
                <Checkbox v-model="collisionAll" :label="text('dialog.collision.all')" data-explorer-collision-all />
            </form>
            <template #footer>
                <div class="flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" size="sm" data-explorer-collision-cancel @click="emit('collision', {kind: 'cancel'}, false)">{{ text("dialog.collision.cancel") }}</Button>
                    <Button variant="secondary" size="sm" data-explorer-collision-skip @click="emit('collision', {kind: 'skip'}, collisionAll)">{{ text("dialog.collision.skip") }}</Button>
                    <Button variant="primary" size="sm" data-explorer-collision-rename @click="emit('collision', {kind: 'rename', name: collisionName}, collisionAll)">{{ text("dialog.collision.rename") }}</Button>
                </div>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
/* 与别的分节头同一档：宋体加粗，压得住下面的根与行。 */
.explorer-title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.explorer-tool:not([aria-pressed="true"], :hover) {
    color: var(--text-muted);
}
</style>
