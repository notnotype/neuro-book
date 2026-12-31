<script setup lang="ts">
/** 章内查找与替换（同名 .md）：稿面右上角的一条，命中画在正文里。 */
import type {Editor, EditorEvents} from "@tiptap/core";
import {clearFind, findState, moveFind, placeCaretAtFound, replaceAllFound, replaceFound, selectFound, setFind} from "@notnotype/nb-markdown/editor";
import type {FindState} from "@notnotype/nb-markdown/editor";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";

const props = defineProps<{
    editor: Editor | null;
    /** 正文的滚动容器：命中不在视野里时滚它。 */
    scroller: HTMLElement | null;
    readonly: boolean;
}>();
/** `leave`：焦点从查找框去了正文以外的地方。替换过的字要照正文失焦那样交出、保存。 */
const emit = defineEmits<{(event: "leave", to: Element | null): void}>();

/** 选中的字拿来当查找的文字时最多取这么长；更长的多半是选了一段要改，不是要找它。 */
const SEED_MAX = 200;
/** 命中滚到离视野顶端这么远（占视野的比例），上下文都看得见。 */
const REVEAL_AT = 0.35;
const EDGE = 24;

const text = usePluginText<typeof zhCN>("nbook.markdown");
const open = ref(false);
const replacing = ref(false);
const query = ref("");
const replacement = ref("");
const matchCase = ref(false);
const found = shallowRef<FindState | null>(null);
/** 刚替换了几处；再找、再打字、撤销时清掉。 */
const replaced = ref<number | null>(null);
/**
 * 替换过以后，查找框里的 Ctrl+Z 撤的是正文里的替换：这里记还能撤几步，每次替换在撤销历史里自成一步。撤完是 0，再按什么也不做；
 * 交给输入框的话，它会把作者填好的字撤没。作者又在框里打了字才变回 null，那时撤的是框里的字。
 */
let undoable: number | null = null;
/** 正在派发的改动是不是这里做的。别处的改动进了撤销历史以后，顶上那一步不再是这里的替换。 */
let ours = false;

const bar = useTemplateRef<HTMLElement>("bar");
const total = computed(() => found.value?.matches.length ?? 0);
const status = computed(() => {
    if (replaced.value !== null && replaced.value > 0) return text("find.replaced", {count: replaced.value});
    if (query.value === "") return "";
    return total.value === 0 ? text("find.none") : text("find.position", {at: (found.value?.current ?? 0) + 1, total: total.value});
});
const missing = computed(() => query.value !== "" && total.value === 0 && replaced.value === null);

const refresh = (): void => {
    found.value = props.editor === null ? null : findState(props.editor);
};
const onTransaction = ({transaction}: EditorEvents["transaction"]): void => {
    if (transaction.docChanged && transaction.getMeta("addToHistory") !== false && !ours && undoable !== null) undoable = 0;
    refresh();
};
function byUs<T>(change: () => T): T {
    ours = true;
    try {
        return change();
    } finally {
        ours = false;
    }
}
watch(() => props.editor, (editor, previous) => {
    undoable = null;
    previous?.off("transaction", onTransaction);
    editor?.on("transaction", onTransaction);
}, {immediate: true});
onBeforeUnmount(() => props.editor?.off("transaction", onTransaction));

/** 编辑器没有焦点时 ProseMirror 不滚动，自己滚；查找框盖着的那一条不算看得见。 */
function reveal(): void {
    const {editor, scroller} = props;
    if (editor === null || scroller === null) return;
    placeCaretAtFound(editor);
    const state = findState(editor);
    const match = state.matches[state.current];
    if (match === undefined) return;
    const area = scroller.getBoundingClientRect();
    const at = editor.view.coordsAtPos(match.from);
    const top = Math.max(area.top, bar.value?.getBoundingClientRect().bottom ?? 0) + EDGE;
    if (at.top >= top && at.bottom <= area.bottom - EDGE) return;
    scroller.scrollTop += at.top - area.top - area.height * REVEAL_AT;
}

function search(origin?: number): void {
    if (props.editor === null) return;
    replaced.value = null;
    setFind(props.editor, {query: query.value, matchCase: matchCase.value}, origin);
    reveal();
}
// 监听输入而不是 v-model 之后再看：打开时预填的那一次自己带着起点找。
const onQuery = (value: string): void => {
    undoable = null;
    query.value = value;
    search();
};
const onReplacement = (value: string): void => {
    undoable = null;
    replacement.value = value;
};
const toggleCase = (): void => {
    matchCase.value = !matchCase.value;
    search();
};

function step(by: 1 | -1): void {
    if (props.editor === null) return;
    replaced.value = null;
    if (moveFind(props.editor, by)) reveal();
}
function focusField(name: "query" | "replacement"): void {
    const field = bar.value?.querySelector<HTMLInputElement>(`[data-markdown-find-field="${name}"] input, input[data-markdown-find-field="${name}"]`);
    field?.focus({preventScroll: true});
    field?.select();
}

/** 换完可能一处都不剩，点着的按钮随之置灰、焦点掉到页面根，Esc 与 Ctrl+Z 就没人接了：先把焦点放到替换框。 */
function replaceOne(): void {
    const {editor} = props;
    if (editor === null || !byUs(() => replaceFound(editor, replacement.value))) return;
    undoable = (undoable ?? 0) + 1;
    replaced.value = 0;
    if (total.value === 0) focusField("replacement");
    reveal();
}
function replaceAll(): void {
    const {editor} = props;
    if (editor === null) return;
    const count = byUs(() => replaceAllFound(editor, replacement.value));
    if (count === 0) return;
    undoable = (undoable ?? 0) + 1;
    replaced.value = count;
    focusField("replacement");
}

/** 撤销这里最近的一次替换；没有可撤的就什么也不做。 */
function undoReplace(): void {
    const {editor} = props;
    if (editor === null || undoable === null || undoable === 0) return;
    undoable -= 1;
    replaced.value = null;
    byUs(() => editor.commands.undo());
    reveal();
}

/** 打开，或已经开着时把焦点放回来。正文里选着字就找它。 */
async function show(withReplace: boolean): Promise<void> {
    const {editor} = props;
    if (editor === null) return;
    const {from, to, empty} = editor.state.selection;
    const picked = empty || bar.value?.contains(document.activeElement) === true ? "" : editor.state.doc.textBetween(from, to, "\n", "\n");
    const seeded = picked !== "" && picked.length <= SEED_MAX && !picked.includes("\n");
    if (seeded) query.value = picked;
    if (!open.value || seeded) search(from);
    open.value = true;
    if (withReplace) replacing.value = !props.readonly;
    await nextTick();
    focusField(withReplace && !props.readonly && query.value !== "" ? "replacement" : "query");
}

/** 收起。`back`：焦点回到正文，选中正看着的那一处。 */
function hide(back: boolean): void {
    const {editor} = props;
    if (!open.value) return;
    open.value = false;
    replaced.value = null;
    undoable = null;
    if (editor === null) return;
    if (back) selectFound(editor);
    clearFind(editor);
    if (back) editor.view.focus();
}

/** 组字中的回车与 Esc 归输入法。处理过的不再往外冒：编辑组与场景也听这些键。 */
function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const field = event.target instanceof HTMLInputElement ? event.target.closest("[data-markdown-find-field]")?.getAttribute("data-markdown-find-field") ?? null : null;
    const mod = event.ctrlKey || event.metaKey;
    const handled = (action: () => void): void => {
        event.preventDefault();
        event.stopPropagation();
        action();
    };
    if (event.key === "Escape") handled(() => hide(true));
    else if (event.key === "Enter" && field === "query") handled(() => step(event.shiftKey ? -1 : 1));
    else if (event.key === "Enter" && field === "replacement") handled(mod && event.altKey ? replaceAll : replaceOne);
    else if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z" && undoable !== null) handled(undoReplace);
}

function onFocusOut(event: FocusEvent): void {
    const to = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (to === null || bar.value?.contains(to) !== true) emit("leave", to);
}

watch(() => props.readonly, (readonly) => {
    if (readonly) replacing.value = false;
});

defineExpose({show, hide, step, open});
</script>

<template>
    <Transition name="markdown-find">
        <div v-if="open" ref="bar" class="markdown-find" role="search" :aria-label="text('find.region')" data-markdown-find @keydown="onKeydown" @focusout="onFocusOut">
            <div class="markdown-find__row">
                <IconButton
                    v-if="!props.readonly"
                    size="xs"
                    focus-ring="inset"
                    icon-class="i-lucide-chevron-right"
                    class="markdown-find__toggle"
                    :aria-expanded="replacing"
                    :title="text(replacing ? 'find.hideReplace' : 'find.showReplace')"
                    data-markdown-find-toggle
                    @click="replacing = !replacing"
                />
                <Input :model-value="query" size="sm" class="min-w-0 flex-1" autocomplete="off" :placeholder="text('find.query')" :aria-label="text('find.query')" data-markdown-find-field="query" @update:model-value="onQuery">
                    <template #suffix>
                        <span class="markdown-find__status" :class="{'markdown-find__status--none': missing}" role="status" data-markdown-find-status>{{ status }}</span>
                        <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-case-sensitive" class="markdown-find__case" :aria-pressed="matchCase" :title="text('find.matchCase')" data-markdown-find-case @click="toggleCase" />
                    </template>
                </Input>
                <IconButton size="xs" icon-class="i-lucide-arrow-up" :disabled="total === 0" :title="text('find.previous')" data-markdown-find-previous @click="step(-1)" />
                <IconButton size="xs" icon-class="i-lucide-arrow-down" :disabled="total === 0" :title="text('find.next')" data-markdown-find-next @click="step(1)" />
                <IconButton size="xs" icon-class="i-lucide-x" :title="text('find.close')" data-markdown-find-close @click="hide(true)" />
            </div>
            <Transition name="markdown-find-replace">
                <div v-if="replacing" class="markdown-find__more">
                    <div class="markdown-find__row markdown-find__row--replace">
                        <Input :model-value="replacement" size="sm" class="min-w-0 flex-1" autocomplete="off" :placeholder="text('find.replacement')" :aria-label="text('find.replacement')" data-markdown-find-field="replacement" @update:model-value="onReplacement" />
                        <Button size="sm" :disabled="total === 0" data-markdown-find-replace @click="replaceOne">{{ text("find.replace") }}</Button>
                        <Button size="sm" :disabled="total === 0" data-markdown-find-replace-all @click="replaceAll">{{ text("find.replaceAll") }}</Button>
                    </div>
                </div>
            </Transition>
        </div>
    </Transition>
</template>

<style scoped>
/* 不透明的一块，盖在稿面右上角，不推正文；右边开着轻浮窗时和稿纸一样让开它。禅模式里要落到顶条下面，位置由稿面的两个变量给。 */
.markdown-find {
    position: absolute;
    top: var(--markdown-find-top, 8px);
    right: calc(var(--markdown-find-end, 12px) + min(var(--workbench-float-reserve, 0px), max(0px, 100% - 400px)));
    z-index: 3;
    box-sizing: border-box;
    width: min(var(--markdown-find-width, 376px), calc(100% - 24px));
    padding: 6px;
    border: var(--border-w) solid var(--panel-outline);
    border-radius: calc(var(--radius-control) + 6px);
    background: var(--bg-panel);
    box-shadow: var(--elevation-menu, var(--elevation-popover));
    color: var(--text-main);
}

.markdown-find__row {
    display: flex;
    align-items: center;
    gap: 4px;
}

/* 和上面的查找框对齐：空出展开按钮那一格。 */
.markdown-find__row--replace {
    padding: 6px 0 0 28px;
}

.markdown-find__toggle :deep(span) {
    transition: transform var(--motion-fast) var(--ease-layout);
}

.markdown-find__toggle[aria-expanded="true"] :deep(span) {
    transform: rotate(90deg);
}

.markdown-find__status {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.markdown-find__status--none {
    color: var(--status-danger);
}

.markdown-find__case {
    margin-inline: 4px -6px;
}

.markdown-find__case[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.markdown-find__more {
    display: grid;
    grid-template-rows: 1fr;
    margin: 0 -4px -4px;
    padding: 0 4px 4px;
}

.markdown-find__more > * {
    min-height: 0;
}

.markdown-find-enter-active,
.markdown-find-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.markdown-find-enter-from,
.markdown-find-leave-to {
    opacity: 0;
    transform: translateY(-6px);
}

.markdown-find-replace-enter-active,
.markdown-find-replace-leave-active {
    overflow: hidden;
    transition: grid-template-rows var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.markdown-find-replace-enter-from,
.markdown-find-replace-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}

/* 编辑组很窄：替换的两个按钮换到下一行，输入框不被挤没。 */
@container (max-width: 340px) {
    .markdown-find__row {
        flex-wrap: wrap;
    }

    .markdown-find__row--replace {
        padding-left: 0;
    }
}
</style>
