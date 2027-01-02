<script setup lang="ts">
/** 块按钮与块菜单（同名 .md）。 */
import {ContextMenu} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";
import {blockAt, blockTextRange, canConvertTo, insertSlashBlock, selectBlock, selectBlockText, selectWholeBlock} from "@notnotype/nb-markdown/editor";
import type {BlockTarget} from "@notnotype/nb-markdown/editor";
import type {Editor} from "@tiptap/core";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import {EDITING_ACTIONS, EDITOR_BLOCK_POINT} from "nbook/plugins/editor/shared/contracts";
import type {EditingActionId, EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";

import {copyOrCut} from "./clipboard";

const props = defineProps<{editor: Editor | null; scroller: HTMLElement | null; editing: EditorEditing; menus: EditorMenus; readonly: boolean; binding: string | null; /** 纸面上平时不出按钮（禅模式）：指针移到字左边的空白才出。 */ quiet: boolean}>();
const emit = defineEmits<{
    (event: "inserted", pos: number): void;
    /** 块菜单的“批注”：`block` 为 null 是文字块（已经选中它自己的文字），否则是整块批注的块位置。 */
    (event: "comment", block: number | null): void;
}>();

/** 按钮组 22 + 1 + 18 宽、24 高；右缘离正文 14px（决定 9）。 */
const GROUP_WIDTH = 41;
const GROUP_HEIGHT = 24;
const GAP = 14;
/** 布局变了以后逐帧跟着稿纸多久：比外壳最长的一段布局过渡长。 */
const SETTLE_MS = 700;

/** 指针停着的块、光标所在的块与菜单打开时的块：按钮对着谁，按这个顺序（菜单优先，开着时指针和选区都可能变）。 */
const hovered = shallowRef<BlockTarget | null>(null);
const caret = shallowRef<BlockTarget | null>(null);
const menuTarget = shallowRef<BlockTarget | null>(null);
const target = computed(() => menuTarget.value ?? hovered.value ?? (props.quiet ? null : caret.value));
const at = ref({top: 0, left: 0});
const menuOpen = ref(false);
const menuAt = ref({x: 0, y: 0});
/** 拖动中手柄是拖动源：拿掉它 `dragend` 可能收不到，`view.dragging` 就清不掉。 */
let dragging = false;

/** 按钮对着这一块第一行的垂直中间：有文字的量第一个文字位置，原子块量节点的顶。 */
function place(editor: Editor, scroller: HTMLElement, block: BlockTarget): void {
    const scrollerBox = scroller.getBoundingClientRect();
    const proseLeft = editor.view.dom.getBoundingClientRect().left;
    let top: number;
    if (block.kind === "whole") {
        const dom = editor.view.nodeDOM(block.pos);
        top = (dom instanceof Element ? dom.getBoundingClientRect().top : scrollerBox.top) + 4;
    } else {
        const line = editor.view.coordsAtPos(Math.min(block.pos + (block.kind === "list-item" || block.kind === "container" ? 2 : 1), editor.state.doc.content.size));
        if (line.bottom > line.top) {
            top = (line.top + line.bottom) / 2 - GROUP_HEIGHT / 2;
        } else {
            // 折叠的提示块：内容是隐藏的，量出来是全 0，改量块本身。
            const dom = editor.view.nodeDOM(block.pos);
            top = (dom instanceof Element ? dom.getBoundingClientRect().top : scrollerBox.top) + 4;
        }
    }
    at.value = {
        top: top - scrollerBox.top + scroller.scrollTop,
        // 版心窄到没有页边时压进留白，不越出滚动容器。
        left: Math.max(2, proseLeft - scrollerBox.left + scroller.scrollLeft - GAP - GROUP_WIDTH),
    };
}

function placeTarget(): void {
    const editor = props.editor;
    const scroller = props.scroller;
    if (editor !== null && scroller !== null && target.value !== null) place(editor, scroller, target.value);
}
watch(target, placeTarget, {flush: "sync"});

/** 光标所在的块（输出 14）：正文有焦点、没有选中内容时才算；选中内容时是选区菜单的事。 */
function syncCaret(): void {
    const editor = props.editor;
    if (editor === null || props.readonly || !editor.isFocused || !editor.state.selection.empty) {
        caret.value = null;
        return;
    }
    caret.value = blockAt(editor.state.doc, editor.state.selection.from);
}

const onPointerMove = (event: PointerEvent): void => {
    const editor = props.editor;
    if (editor === null || props.readonly || menuOpen.value) return;
    if ((event.target as Element | null)?.closest("[data-markdown-gutter]") != null) return;
    const prose = editor.view.dom.getBoundingClientRect();
    if (props.quiet && event.clientX >= prose.left) {
        leave();
        return;
    }
    // 指针在左侧留白里时也算这一行的块。
    const found = editor.view.posAtCoords({left: Math.min(Math.max(event.clientX, prose.left + 1), prose.right - 1), top: event.clientY});
    const block = found === null ? null : blockAt(editor.state.doc, found.pos);
    // 还是同一块时不换：`pointermove` 很密，换了要重新量位置，量位置会强制布局。
    const current = hovered.value;
    if (block !== null && current !== null && block.pos === current.pos && block.end === current.end) return;
    hovered.value = block;
};
/** 指针离开或指针没动而正文滚动了：指针下面已经不是这一块，回到光标所在的块。 */
const leave = (): void => {
    if (!dragging) hovered.value = null;
};
const onTransaction = ({transaction}: {transaction: {docChanged: boolean; selectionSet: boolean; getMeta: (key: string) => unknown}}): void => {
    // 不进撤销历史的是交出后的写法回填，只改属性，用户正要去点按钮时不动。
    const edited = transaction.docChanged && transaction.getMeta("addToHistory") !== false;
    if (edited) leave();
    if (!transaction.docChanged && !transaction.selectionSet) return;
    syncCaret();
    // 还对着同一块时也要重新量：上面的文字变了，这一块的位置会变。
    placeTarget();
};
const onFocus = (): void => syncCaret();
/** 焦点进了按钮不算离开：点手柄时焦点会落到按钮上，这时拿掉按钮就点不到了。 */
const onBlur = ({event}: {event: FocusEvent}): void => {
    if ((event.relatedTarget as Element | null)?.closest?.("[data-markdown-gutter]") != null) return;
    caret.value = null;
};

function attach(editor: Editor, scroller: HTMLElement): () => void {
    scroller.addEventListener("pointermove", onPointerMove);
    scroller.addEventListener("pointerleave", leave);
    scroller.addEventListener("scroll", leave, {passive: true});
    editor.on("transaction", onTransaction);
    editor.on("focus", onFocus);
    editor.on("blur", onBlur);
    // 版心挪了（拆分、关侧栏、进出禅模式、右边让位）：指针下面多半不是原来那一块了，光标那一块的按钮跟着稿纸走。
    let settling = 0;
    let until = 0;
    let seen = "";
    const settle = (): void => {
        settling = 0;
        const box = editor.view.dom.getBoundingClientRect();
        const now = `${String(box.left)} ${String(box.top + scroller.scrollTop)}`;
        if (now !== seen) {
            seen = now;
            placeTarget();
        }
        if (performance.now() < until) settling = requestAnimationFrame(settle);
    };
    // 外壳换布局时尺寸先变、稿纸随后才停下，有的只挪位置不改尺寸，观察者看不到：之后一小段时间逐帧看它停在哪。
    const follow = (): void => {
        if (!dragging && !menuOpen.value) hovered.value = null;
        placeTarget();
        until = performance.now() + SETTLE_MS;
        if (settling === 0) settling = requestAnimationFrame(settle);
    };
    let sized = false;
    const observer = new ResizeObserver(() => {
        // 开始观察时的那一次不是变化。
        if (sized) follow();
        else placeTarget();
        sized = true;
    });
    observer.observe(scroller);
    // 版心变宽变窄（拖把手、改“每行字数”）时滚动容器不变尺寸：看正文的宽。打字只改高度，不理。
    let proseWidth = 0;
    const measure = new ResizeObserver(() => {
        const width = editor.view.dom.clientWidth;
        if (proseWidth !== 0 && width !== proseWidth) follow();
        proseWidth = width;
    });
    measure.observe(editor.view.dom);
    const onPadding = (event: TransitionEvent): void => {
        if (event.target === scroller && event.propertyName.startsWith("padding")) follow();
    };
    scroller.addEventListener("transitionrun", onPadding);
    syncCaret();
    return () => {
        scroller.removeEventListener("pointermove", onPointerMove);
        scroller.removeEventListener("pointerleave", leave);
        scroller.removeEventListener("scroll", leave);
        editor.off("transaction", onTransaction);
        editor.off("focus", onFocus);
        editor.off("blur", onBlur);
        scroller.removeEventListener("transitionrun", onPadding);
        cancelAnimationFrame(settling);
        observer.disconnect();
        measure.disconnect();
    };
}
let detach: (() => void) | null = null;
watch(() => [props.editor, props.scroller] as const, ([editor, scroller]) => {
    detach?.();
    detach = editor !== null && scroller !== null ? attach(editor, scroller) : null;
}, {immediate: true});
onBeforeUnmount(() => detach?.());
watch(() => [props.binding, props.readonly] as const, async () => {
    menuOpen.value = false;
    menuTarget.value = null;
    hovered.value = null;
    // 控件先换编辑状态，下一轮再读选区。
    await nextTick();
    syncCaret();
    placeTarget();
});

function onPlus(event: MouseEvent): void {
    const editor = props.editor;
    const block = target.value;
    if (editor === null || block === null) return;
    editor.commands.focus();
    emit("inserted", insertSlashBlock(editor, block, event.altKey ? "before" : "after"));
}

function onHandleClick(event: MouseEvent): void {
    const editor = props.editor;
    const block = target.value;
    if (editor === null || block === null) return;
    menuTarget.value = block;
    selectBlock(editor, block);
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuAt.value = {x: box.left, y: box.bottom + 6};
    menuOpen.value = true;
}

/**
 * 拖动用浏览器的拖放：起拖门槛由浏览器定，落点线是 StarterKit 的 dropcursor，放下由 ProseMirror 处理。整块选中后交 `view.dragging`，
 * 它按选区删原位。ProseMirror 只在 `view.dom` 上听 `dragend`，手柄在外面，所以这里自己清：不清的话之后外部拖入会把旧块当成
 * 要移动的内容，插入它并删掉选区（输出 16）。
 */
function onDragStart(event: DragEvent): void {
    const editor = props.editor;
    const block = target.value;
    if (editor === null || block === null || event.dataTransfer === null) return;
    selectWholeBlock(editor, block);
    const slice = editor.state.selection.content();
    const {dom, text} = editor.view.serializeForClipboard(slice);
    event.dataTransfer.clearData();
    event.dataTransfer.setData("text/html", dom.innerHTML);
    event.dataTransfer.setData("text/plain", text);
    event.dataTransfer.effectAllowed = "copyMove";
    const image = editor.view.nodeDOM(block.pos);
    if (image instanceof Element) event.dataTransfer.setDragImage(image, 0, 0);
    editor.view.dragging = {slice, move: true};
    dragging = true;
}
function onDragEnd(): void {
    dragging = false;
    if (props.editor !== null) props.editor.view.dragging = null;
    hovered.value = null;
}

const CONVERT: ReadonlyArray<EditingActionId> = ["paragraph", "heading-1", "heading-2", "heading-3", "bullet-list", "ordered-list", "task-list", "quote", "callout", "code-block"];
/** 块类型的分节：基本｜列表｜块。 */
const CONVERT_BREAKS: ReadonlySet<EditingActionId> = new Set(["bullet-list", "quote"]);

let focusHandedToCard = false;

/** 块菜单的“批注”（输出 28）：文字块选中自己的文字走选区上的“写”，别的块按位置整块批注；空块、包不进批注块的块置灰。 */
function commentable(block: BlockTarget): boolean {
    if (block.kind === "text" || block.kind === "list-item") return blockTextRange(block) !== null;
    return props.editing.enabled("comment-block", {pos: block.pos});
}

function comment(block: BlockTarget): void {
    const editor = props.editor;
    if (editor === null) return;
    if (block.kind === "text" || block.kind === "list-item") {
        if (!selectBlockText(editor, block)) return;
        emit("comment", null);
    } else {
        emit("comment", block.pos);
    }
    // 卡片的输入框已经拿了焦点：菜单关上时不再把焦点还给正文（`onRequestClose`），否则卡片以为用户走开了，把写着的卡片放弃。
    focusHandedToCard = true;
}

function convert(action: EditingActionId): void {
    // 列表项与容器转“正文”是解开，别的类型走工具栏同一条命令。
    const kind = target.value?.kind;
    props.menus.run(action === "paragraph" && (kind === "list-item" || kind === "container") ? "block-unwrap" : action);
}

const items = computed<ContextMenuItem[]>(() => {
    const editor = props.editor;
    if (editor === null || !menuOpen.value) return [];
    const action = (id: EditingActionId): ContextMenuItem => {
        const shortcut = props.menus.shortcut(id);
        return {
            label: props.menus.title(id),
            iconClass: EDITING_ACTIONS[id].icon,
            ...(shortcut === null ? {} : {shortcut}),
            disabled: !props.editing.enabled(id),
            action: () => props.menus.run(id),
        };
    };
    const children = CONVERT.flatMap((id): ContextMenuItem[] => {
        const entry: ContextMenuItem = {
            label: props.menus.title(id),
            iconClass: EDITING_ACTIONS[id].icon,
            type: "checkbox",
            checked: props.editing.active(id),
            disabled: !canConvertTo(editor.state, id),
            action: () => convert(id),
        };
        return CONVERT_BREAKS.has(id) ? [{separator: true}, entry] : [entry];
    });
    const contributed = props.menus.contributed(EDITOR_BLOCK_POINT).flat().map((entry): ContextMenuItem => ({
        label: entry.label,
        ...(entry.icon === null ? {} : {iconClass: entry.icon}),
        disabled: !entry.enabled,
        action: () => props.menus.runContributed(EDITOR_BLOCK_POINT, entry.id),
    }));
    return [
        {label: props.menus.label("convert"), iconClass: "i-lucide-repeat", children},
        {
            label: props.menus.title("comment"),
            iconClass: EDITING_ACTIONS.comment.icon,
            disabled: target.value === null || !commentable(target.value),
            action: () => {
                if (target.value !== null) comment(target.value);
            },
        },
        {separator: true},
        action("block-duplicate"),
        {
            label: props.menus.label("copy"),
            iconClass: "i-lucide-copy",
            action: () => {
                if (target.value !== null) selectWholeBlock(editor, target.value);
                copyOrCut(editor, "copy");
            },
        },
        {separator: true},
        action("block-up"),
        action("block-down"),
        ...(contributed.length > 0 ? [{separator: true}, ...contributed] : []),
        {separator: true},
        {...action("block-delete"), tone: "danger"},
    ];
});

function onRequestClose(reason: string): void {
    if (reason !== "outside" && !focusHandedToCard) props.editor?.commands.focus();
    focusHandedToCard = false;
    menuTarget.value = null;
    hovered.value = null;
}
</script>

<template>
    <Teleport v-if="props.scroller !== null" :to="props.scroller">
        <div
            v-if="target !== null && !props.readonly"
            class="markdown-gutter"
            data-markdown-gutter
            :style="{top: `${at.top}px`, left: `${at.left}px`}"
        >
            <button
                type="button"
                tabindex="-1"
                class="markdown-gutter__button w-[22px]"
                :aria-label="props.menus.label('insertBlock')"
                :title="props.menus.label('insertBlock')"
                @mousedown.prevent
                @click="onPlus"
            >
                <span class="i-lucide-plus h-4 w-4" aria-hidden="true" />
            </button>
            <button
                type="button"
                tabindex="-1"
                draggable="true"
                class="markdown-gutter__button w-[18px] cursor-grab"
                :aria-label="props.menus.label('blockMenu')"
                :title="props.menus.label('blockMenu')"
                @click="onHandleClick"
                @dragstart="onDragStart"
                @dragend="onDragEnd"
            >
                <span class="i-lucide-grip-vertical h-4 w-4" aria-hidden="true" />
            </button>
        </div>
    </Teleport>
    <ContextMenu :open="menuOpen" :x="menuAt.x" :y="menuAt.y" :items="items" @update:open="(next: boolean) => { menuOpen = next; }" @request-close="onRequestClose" />
</template>

<style scoped>
.markdown-gutter {
    position: absolute;
    z-index: 1;
    display: flex;
    gap: 1px;
    align-items: center;
    height: 24px;
}

.markdown-gutter__button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    border-radius: 4px;
    color: color-mix(in srgb, var(--text-main) 35%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-gutter__button:hover {
    background: var(--bg-hover);
    color: var(--text-secondary);
}
</style>
