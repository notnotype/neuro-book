<script setup lang="ts">
/** 资源管理器的一行：根或资源，以及新建与改名的内联输入（同名 .md）。 */
import {Input, Tooltip} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onMounted, ref, watch} from "vue";

import {fileIconOf} from "../icons/file-icons";
import {reasonText} from "../feedback-text";
import {useRootLabel} from "../root-label";
import {useExplorerText} from "../text";
import {displayLabel} from "../tree/rows";
import type {Problem, Row} from "../tree/rows";
import FileIcon from "nbook/ui/file-icons/FileIcon.vue";
import {levelX, rowIndent} from "@notnotype/nb-tree";
import "nbook/ui/sidebar/sidebar-paper.css";

const props = defineProps<{
    row: Row;
    domId: string;
    selected: boolean;
    active: boolean;
    height: number;
    /** 项目根显示的作品名（书名，没有时是目录原名）；没有绑定项目时不给，显示“项目”。 */
    projectTitle?: string | null;
    /** 内联输入（新建与改名）：名字、已换成文字的错误、是否在提交。 */
    edit?: {readonly name: string; readonly error: string | null; readonly busy: boolean} | null;
    /** 设置“隐藏 Markdown 扩展名”；默认 false。 */
    hideMarkdownExtension?: boolean;
    /** 要加深的那一层缩进参考线（层号同 `depth`）；默认 null。 */
    guideActive?: number | null;
    /** 根行在全部根里的位置（从 1 开始）与根的个数。 */
    rootPosition?: {readonly index: number; readonly count: number} | null;
    /** 会话行的相对时间按它算；默认不写时间。 */
    now?: number;
    /** 主稿本那张纸上的一行：首行、末行各收圆角，首行右边写有几章；默认不在纸上。 */
    paper?: {readonly first: boolean; readonly last: boolean; readonly chapters: number | null} | null;
}>();

const text = useExplorerText();
const port = useText();
const rootLabel = useRootLabel();

const emit = defineEmits<{
    (event: "press", mouse: MouseEvent, part: "twisty" | "row"): void;
    (event: "activate"): void;
    (event: "context", mouse: MouseEvent): void;
    (event: "retry"): void;
    (event: "edit-input", name: string): void;
    (event: "edit-commit"): void;
    (event: "edit-cancel"): void;
}>();

const inputBox = ref<HTMLElement | null>(null);
const errorId = computed(() => `${props.domId}-error`);

/** 输入行挂上时把焦点放进输入框；改名时选中扩展名之前的部分。 */
const focusInput = async (): Promise<void> => {
    await nextTick();
    const input = inputBox.value?.querySelector("input");
    if (input === null || input === undefined) return;
    input.focus();
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
};
onMounted(() => {
    if (props.edit != null) void focusInput();
});
// 改名时同一行从资源行换成输入框：组件不重建，按 `edit` 出现再放焦点。
watch(() => props.edit != null, (editing, before) => {
    if (editing && before === false) void focusInput();
});

const onEditKeydown = (event: KeyboardEvent): void => {
    // 输入法组字中的 Enter 是确认候选，不是提交。
    if (event.isComposing) return;
    if (event.key === "Enter") {
        event.preventDefault();
        emit("edit-commit");
    } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        emit("edit-cancel");
    }
};

/** 缩进与参考线的位置同共用树的几何（`@notnotype/nb-tree` 的 `rowIndent`、`levelX`）：落点按横向位置选层也按它算。 */
const guideLeft = (level: number): string => `${String(levelX(level))}px`;

const indent = computed(() => `${String(rowIndent(props.row.depth))}px`);

/** 第 0 层是根（分节标题），它的子项不画线；从第 1 层画到本行的上一层。 */
const guides = computed(() => Array.from({length: Math.max(0, props.row.depth - 1)}, (_, at) => at + 1));

const label = computed(() => {
    const row = props.row;
    if (row.kind === "root") return rootLabel(row.scheme, props.projectTitle);
    if (row.kind === "entry") return row.named === undefined ? displayLabel(row, props.hideMarkdownExtension === true) : text(`tree.${row.named}`);
    if (row.kind === "session-group") return text("tree.childSessions");
    if (row.kind === "empty") return text("tree.emptyRoot", {root: rootLabel(row.scheme, null)});
    return "";
});

const icon = computed(() => {
    const row = props.row;
    if (row.kind === "edit") return row.entry === "directory" ? "folder" : "file";
    if (row.kind !== "entry") return null;
    return fileIconOf({kind: row.type, name: row.name, folder: row.folder, expanded: row.expanded, node: row.node, body: row.body});
});

const session = computed(() => (props.row.kind === "entry" ? props.row.session ?? null : null));

/** 名字按搜索词分段，命中的几段标出（不分大小写，同服务端的匹配）。 */
const segments = computed((): ReadonlyArray<{readonly text: string; readonly hit: boolean}> => {
    const whole = label.value;
    const needle = session.value?.match.toLowerCase() ?? "";
    if (needle === "") return [{text: whole, hit: false}];
    const found: Array<{text: string; hit: boolean}> = [];
    let from = 0;
    for (let at = whole.toLowerCase().indexOf(needle); at >= 0; at = whole.toLowerCase().indexOf(needle, from)) {
        if (at > from) found.push({text: whole.slice(from, at), hit: false});
        found.push({text: whole.slice(at, at + needle.length), hit: true});
        from = at + needle.length;
    }
    if (from < whole.length) found.push({text: whole.slice(from), hit: false});
    return found;
});

const MINUTE = 60_000;
/** 离现在多久：不到一分钟写“刚刚”，之后按分、时、天、周、月取整。 */
const age = computed((): string | null => {
    const updatedAt = session.value?.updatedAt ?? null;
    if (updatedAt === null || props.now === undefined) return null;
    const minutes = Math.floor(Math.max(0, props.now - updatedAt) / MINUTE);
    if (minutes < 1) return text("tree.justNow");
    const days = Math.floor(minutes / (24 * 60));
    const [value, unit]: [number, Intl.RelativeTimeFormatUnit] = minutes < 60 ? [minutes, "minute"] : days < 1 ? [Math.floor(minutes / 60), "hour"] : days < 14 ? [days, "day"] : days < 60 ? [Math.floor(days / 7), "week"] : [Math.floor(days / 30), "month"];
    return new Intl.RelativeTimeFormat(port.locale.value, {numeric: "auto"}).format(-value, unit);
});

const expandable = computed(() => props.row.expandable);

const expanded = computed(() => props.row.expanded);

const problem = computed((): Problem | null => (props.row.kind === "root" || props.row.kind === "entry" ? props.row.problem : null));

/** 读取失败与清单问题的说明：悬停提示与可访问描述共用。 */
const problemText = computed(() => {
    const found = problem.value;
    if (found === null) return null;
    if (found.kind === "loading") return text("tree.loading");
    if (found.kind === "error") return text("tree.readFailedRetry", {reason: reasonText(port, found.code)});
    return text(found.code === "unreadable" ? "tree.manifestUnreadable" : "tree.manifestInvalid", {reason: found.detail ?? ""});
});

/** 行尾的状态图标：图标与它的文字（悬停提示、可访问描述）。 */
const marks = computed((): ReadonlyArray<{readonly icon: string; readonly text: string}> => {
    const row = props.row;
    const found: Array<{icon: string; text: string}> = [];
    const add = (icon: string, key: "tree.marks.missing" | "tree.marks.unlisted" | "tree.marks.noBody" | "tree.marks.needsPlot" | "tree.marks.cutMark" | "tree.marks.readOnly"): void => {
        found.push({icon, text: text(key)});
    };
    // 只读的锁画在根上，根下的条目不逐个画；挂载点那一层调淡的条目（`session.jsonl`）自己画。
    if (row.kind === "root" && row.readOnly) add("i-lucide-lock", "tree.marks.readOnly");
    if (row.kind !== "entry") return found;
    if (row.dim) add("i-lucide-lock", "tree.marks.readOnly");
    if (row.type === "missing") add("i-lucide-ban", "tree.marks.missing");
    if (row.listed === false) add("i-lucide-circle-dashed", "tree.marks.unlisted");
    if (row.node && !row.body) add("i-lucide-file-minus", "tree.marks.noBody");
    if (row.binder) add("i-lucide-puzzle", "tree.marks.needsPlot");
    if (row.cut) add("i-lucide-scissors", "tree.marks.cutMark");
    return found;
});

/** 根没有绑定项目时的说明仍是文字：它是分节标题的一部分，不是某个资源的状态。 */
const rootNote = computed(() => (props.row.kind === "root" && props.row.status.kind === "unbound" ? text("tree.noProject") : null));

const position = computed(() => (props.row.kind === "entry" || props.row.kind === "session-group" ? {posinset: props.row.position, setsize: props.row.siblings} : props.row.kind === "root" ? {posinset: props.rootPosition?.index ?? 1, setsize: props.rootPosition?.count ?? 1} : null));

/** 悬停提示与可访问描述里的地址：根是方案的地址（`sessions://`），根名本身不显示它。 */
const address = computed(() => (props.row.kind === "entry" || props.row.kind === "root" ? props.row.address : undefined));

/** 可访问描述：路径，再加状态与标记的文字。 */
const description = computed(() => {
    const empty = props.row.kind === "root" && props.row.empty ? text("tree.emptyRoot", {root: rootLabel(props.row.scheme, null)}) : null;
    const current = props.row.kind === "entry" && props.row.current ? text("tree.marks.current") : null;
    const open = session.value?.open === true && current === null ? text("tree.marks.open") : null;
    const parts = [address.value, problemText.value, empty, current, open, age.value, ...marks.value.map((mark) => mark.text)].filter((part): part is string => part != null && part !== "");
    return parts.length === 0 ? undefined : parts.join("；");
});

/** 输入框的可访问名称：说明在给什么起名字，当前值另由输入框自己读出。 */
const inputLabel = computed(() => {
    const row = props.row;
    if (row.kind === "edit") return text(row.entry === "directory" ? "tree.newFolderName" : "tree.newFileName");
    return row.kind === "entry" ? text("tree.renameLabel", {name: row.name}) : undefined;
});
</script>

<template>
    <div
        v-if="row.kind === 'edit' || (row.kind === 'entry' && edit != null)"
        :id="domId"
        :role="row.kind === 'edit' ? 'none' : 'treeitem'"
        class="explorer-edit flex w-full min-w-0 items-center gap-1 pr-2 text-sm"
        :style="{height: `${height}px`, paddingLeft: indent}"
        :data-explorer-edit="row.id"
        :aria-level="row.depth + 1"
        :aria-selected="row.kind === 'entry' ? selected : undefined"
        :aria-setsize="row.kind === 'entry' ? position?.setsize : undefined"
        :aria-posinset="row.kind === 'entry' ? position?.posinset : undefined"
        :aria-expanded="row.kind === 'entry' && expandable ? expanded : undefined"
        :aria-description="description"
    >
        <span v-for="level in guides" :key="level" class="explorer-guide" data-tree-guide :data-guide-active="level === guideActive ? '' : undefined" :style="{left: guideLeft(level)}" aria-hidden="true"></span>
        <span class="h-4 w-4 shrink-0" aria-hidden="true"></span>
        <FileIcon v-if="icon" :icon="icon" />
        <div ref="inputBox" class="explorer-edit__box relative min-w-0 flex-1" @keydown="onEditKeydown" @focusout="emit('edit-commit')" @click.stop @dblclick.stop>
            <Input
                size="sm"
                :model-value="edit?.name ?? ''"
                :readonly="edit?.busy === true"
                :aria-label="inputLabel"
                :aria-invalid="edit?.error ? 'true' : undefined"
                :aria-describedby="edit?.error ? errorId : undefined"
                data-explorer-input
                @update:model-value="(value: string) => emit('edit-input', value)"
            />
            <span
                v-if="edit?.error"
                :id="errorId"
                role="alert"
                class="explorer-edit__error pointer-events-none absolute inset-x-0 top-full z-10 truncate px-1.5 py-0.5 text-xs"
                data-explorer-input-error
            >{{ edit.error }}</span>
        </div>
    </div>
    <div
        v-else-if="row.kind === 'empty'"
        :id="domId"
        role="none"
        aria-hidden="true"
        class="explorer-row flex w-full min-w-0 select-none items-center pr-2 text-xs text-[var(--text-muted)]"
        :style="{height: `${height}px`, paddingLeft: `calc(${indent} + 1.25rem)`}"
        :data-explorer-empty="row.scheme"
    >{{ label }}</div>
    <div
        v-else
        :id="domId"
        role="treeitem"
        class="explorer-row flex w-full min-w-0 cursor-default select-none items-center gap-1.5 rounded-[var(--radius-control)] pr-2 transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
        :class="[
            row.kind === 'root' ? 'explorer-row--root' : row.kind === 'session-group' ? 'explorer-row--dim text-sm' : 'text-sm',
            row.kind === 'entry' && (row.type === 'missing' || row.cut) ? 'opacity-60' : '',
            // 调淡只换文字颜色，不整行半透明：锁与名字要保持可读的对比度。
            row.kind === 'entry' && row.dim ? 'explorer-row--dim' : '',
        ]"
        :data-explorer-group="row.kind === 'root' ? row.group : undefined"
        :data-explorer-group-start="row.kind === 'root' && row.groupStart ? '' : undefined"
        :data-explorer-readonly="(row.kind === 'root' && row.readOnly) || (row.kind === 'entry' && row.dim) ? '' : undefined"
        :data-explorer-current="row.kind === 'entry' && row.current ? '' : undefined"
        :data-explorer-open="session?.open === true && !(row.kind === 'entry' && row.current) ? '' : undefined"
        :data-explorer-cut="row.kind === 'entry' && row.cut ? '' : undefined"
        :data-explorer-problem="problem?.kind"
        :data-paper="paper == null ? undefined : paper.first && paper.last ? 'only' : paper.first ? 'first' : paper.last ? 'last' : 'middle'"
        :style="{height: `${height}px`, paddingLeft: indent}"
        :data-explorer-row="row.id"
        :data-explorer-session-group="row.kind === 'session-group' ? '' : undefined"
        :data-active="active ? 'true' : undefined"
        :aria-level="row.depth + 1"
        :aria-setsize="position?.setsize"
        :aria-posinset="position?.posinset"
        :aria-selected="row.kind === 'session-group' ? undefined : selected"
        :aria-expanded="expandable ? expanded : undefined"
        :aria-busy="problem?.kind === 'loading' ? 'true' : undefined"
        :aria-description="description"
        :title="address"
        @click="emit('press', $event, 'row')"
        @dblclick="emit('activate')"
        @contextmenu.prevent="emit('context', $event)"
    >
        <span v-for="level in guides" :key="level" class="explorer-guide" data-tree-guide :data-guide-active="level === guideActive ? '' : undefined" :style="{left: guideLeft(level)}" aria-hidden="true"></span>
        <span
            class="flex h-4 w-4 shrink-0 items-center justify-center rounded"
            :class="expandable ? 'hover:bg-[var(--bg-subtle)]' : ''"
            data-explorer-twisty
            data-tree-twisty
            @click.stop="expandable ? emit('press', $event, 'twisty') : emit('press', $event, 'row')"
        >
            <span v-if="problem?.kind === 'loading'" class="i-lucide-loader-circle h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" data-explorer-loading></span>
            <span v-else-if="expandable" class="i-lucide-chevron-right h-3.5 w-3.5 text-[var(--text-muted)] transition-transform [transition-duration:var(--motion-move)] [transition-timing-function:var(--ease-layout)]" :class="expanded ? 'rotate-90' : ''"></span>
        </span>
        <span v-if="session !== null" class="i-lucide-message-square h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true"></span>
        <span v-else-if="row.kind === 'session-group'" class="i-lucide-messages-square h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
        <FileIcon v-else-if="icon" :icon="icon" />
        <span
            class="min-w-0 shrink truncate"
            :class="problem?.kind === 'error' ? 'text-[var(--status-danger)]' : problem?.kind === 'manifest' ? 'text-[var(--status-warning)]' : ''"
            data-explorer-label
        ><template v-for="(part, index) in segments" :key="index"><mark v-if="part.hit" class="explorer-row__hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
        <span v-if="row.kind === 'entry' && row.subtitle" class="min-w-0 shrink-[2] truncate text-xs text-[var(--text-muted)]" data-explorer-subtitle>{{ row.subtitle }}</span>
        <span v-if="rootNote" class="shrink-0 truncate text-xs font-normal" data-explorer-mark>{{ rootNote }}</span>
        <span class="ml-auto flex shrink-0 items-center gap-1 pl-1">
            <span v-if="paper?.chapters != null" class="text-[length:var(--text-xs)] font-normal tabular-nums text-[var(--text-muted)]" data-explorer-binder-count>{{ text("tree.binderChapters", {count: paper.chapters}) }}</span>
            <span v-if="age !== null" class="text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]" data-explorer-meta>{{ age }}</span>
            <!-- 当前对话的会话、Profile：强调色圆点，悬停与读屏是“当前对话”。 -->
            <Tooltip v-if="row.kind === 'entry' && row.current" :text="text('tree.marks.current')">
                <span class="explorer-row__current h-1.5 w-1.5 rounded-full" role="img" :aria-label="text('tree.marks.current')"></span>
            </Tooltip>
            <!-- “全部”里开着但不是当前的会话：淡色圆点。 -->
            <Tooltip v-else-if="session?.open === true" :text="text('tree.marks.open')">
                <span class="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]" role="img" :aria-label="text('tree.marks.open')"></span>
            </Tooltip>
            <Tooltip v-for="mark in marks" :key="mark.icon" :text="mark.text">
                <span :class="mark.icon" class="h-3.5 w-3.5 text-[var(--text-muted)]" :aria-label="mark.text" role="img" :data-explorer-mark="mark.text"></span>
            </Tooltip>
            <Tooltip v-if="problem?.kind === 'error'" :text="problemText ?? ''">
                <button
                    type="button"
                    tabindex="-1"
                    class="flex h-4 w-4 items-center justify-center rounded text-[var(--status-danger)] hover:bg-[var(--bg-subtle)]"
                    :aria-label="problemText ?? undefined"
                    data-explorer-retry
                    @click.stop="emit('retry')"
                    @dblclick.stop
                ><span class="i-lucide-circle-alert h-3.5 w-3.5"></span></button>
            </Tooltip>
            <Tooltip v-else-if="problem?.kind === 'manifest'" :text="problemText ?? ''">
                <span class="i-lucide-triangle-alert h-3.5 w-3.5 text-[var(--status-warning)]" role="img" :aria-label="problemText ?? undefined" data-explorer-manifest-problem></span>
            </Tooltip>
        </span>
    </div>
</template>

<style scoped>
/*
 * 选中不描边，按树有没有焦点分两种（docs/specs/workbench/files-explorer.md 的“行的样子”）：焦点在树里是强调色浅底与强调色
 * 文字，焦点在别处（编辑区、对话框）是比悬停深一档的灰底。看的是 `:focus-within`：内联输入框也在树里，编辑时仍算树有焦点。
 */
.explorer-row {
    color: var(--text-secondary);
}

.explorer-row:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

/*
 * 主稿本是一张浮起的纸：每一行各画自己那一截（`::before`），描边与投影只露在纸的外沿，行与行相接处裁掉。行自己的悬停、选中底色仍画在纸上，
 * 左右各缩进一点，看得出是纸里的一行。
 */
.explorer-row[data-paper] {
    isolation: isolate;
    background: none;
    color: var(--text-main);
}

.explorer-row[data-paper]::before,
.explorer-row[data-paper]::after {
    position: absolute;
    z-index: -1;
    border: 0;
    content: "";
    pointer-events: none;
}

.explorer-row[data-paper]::before {
    z-index: -2;
    background: var(--bg-panel);
    box-shadow: var(--side-lift);
    clip-path: inset(0 -24px);
    inset: 0;
}

.explorer-row[data-paper="first"]::before {
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    clip-path: inset(-24px -24px 0);
}

.explorer-row[data-paper="last"]::before {
    border-radius: 0 0 var(--radius-panel) var(--radius-panel);
    clip-path: inset(0 -24px -24px);
}

.explorer-row[data-paper="only"]::before {
    border-radius: var(--radius-panel);
    clip-path: inset(-24px);
}

.explorer-row[data-paper]::after {
    border-radius: var(--radius-control);
    background: transparent;
    inset: 1px 4px;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.explorer-row[data-paper]:hover::after {
    background: var(--side-hover);
}

.explorer-row[data-paper]:is([data-paper="first"], [data-paper="only"]) {
    font-weight: var(--weight-medium);
}

/* 纸里的章文件比纸名小一号，读起来是“这叠稿子里的”。 */
.explorer-row[data-paper]:is([data-paper="middle"], [data-paper="last"]) {
    font-size: var(--text-xs);
}

.explorer-row[data-explorer-current] {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.explorer-row[aria-selected="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.explorer-row[data-paper][aria-selected="true"] {
    background: none;
}

.explorer-row[data-paper][aria-selected="true"]::after {
    background: var(--accent-bg);
}

/* 失焦的选中在悬停色上再混一档文字色：任何主题里都比悬停深一档，亮色更暗、暗色更亮。 */
[data-tree]:not(:focus-within) .explorer-row[aria-selected="true"] {
    background: color-mix(in srgb, var(--text-main) 8%, var(--bg-hover));
    color: var(--text-main);
}

[data-tree]:not(:focus-within) .explorer-row[data-paper][aria-selected="true"] {
    background: none;
}

[data-tree]:not(:focus-within) .explorer-row[data-paper][aria-selected="true"]::after {
    background: color-mix(in srgb, var(--text-main) 8%, var(--bg-hover));
}

/* 内联输入：这一行铺选中底色，输入框收在行里，没有表单控件的外扩光环；报错贴在输入框下沿。 */
.explorer-edit {
    border-radius: var(--radius-control);
    background: var(--accent-bg);
}

.explorer-edit__box :deep(input[data-explorer-input]) {
    height: 22px;
    min-height: 0;
    padding-inline: 6px;
    border-radius: 6px;
    border-color: var(--focus-outline);
    font-size: var(--text-sm);
    box-shadow: none;
}

.explorer-edit__box :deep(input[data-explorer-input][aria-invalid="true"]) {
    border-color: var(--status-danger);
}

.explorer-edit__error {
    margin-top: -1px;
    border: 1px solid var(--status-danger);
    border-radius: 0 0 6px 6px;
    background: color-mix(in srgb, var(--status-danger) 12%, var(--bg-panel));
    color: var(--status-danger);
}

/*
 * 键盘焦点所在的行画内嵌焦点线，只在树是键盘带来的焦点时画：用鼠标点了一行，树也拿到焦点，但不该多出一圈线。
 */
[data-tree]:focus-visible .explorer-row[data-active="true"] {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
}

/* 当前对话的会话、Profile 的圆点。 */
.explorer-row__hit {
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
    color: inherit;
}

.explorer-row__current {
    background: var(--accent-main);
}

/* 挂载点那一层除重点子目录以外的条目（`session.jsonl`）：只换文字颜色，锁不跟着淡。 */
.explorer-row--dim {
    color: var(--text-muted);
}

/* 根是分节头底下的一级小标题：小一号、中等字重，比分节头低一级，没有图标。 */
.explorer-row--root {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

/*
 * 根的分组（作品、Agent、参考资料）之间一条淡分隔线，不加组标题：画在每组第一个根的上沿，行高不变（虚拟列表按固定行高排）。
 * 行自己由 ExplorerTree 绝对定位，是线的定位上下文。
 */
.explorer-row[data-explorer-group-start]::before {
    position: absolute;
    top: 0;
    right: var(--space-2);
    left: var(--space-2);
    border-top: var(--border-w) solid var(--divider);
    content: "";
    pointer-events: none;
}

/* 缩进参考线：显示与否由共用树根上的 `data-guides` 决定（`VirtualTree` 给 `--tree-guide-opacity`）。 */
.explorer-guide {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    pointer-events: none;
    background: color-mix(in srgb, var(--text-main) 18%, transparent);
    opacity: var(--tree-guide-opacity, 0);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.explorer-guide[data-guide-active] {
    background: color-mix(in srgb, var(--text-main) 45%, transparent);
}
</style>
