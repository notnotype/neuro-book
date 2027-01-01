<script setup lang="ts">
/** 节拍列表（同名 .md）：可以拖动、点上移下移或按键换次序，末尾记一条。`tail` 插槽画在最后一条节拍下面。 */
import {computed, ref, useTemplateRef, watch} from "vue";

import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useSortable} from "@notnotype/nb-layout/vue";

import {BEAT_TEXT_MAX} from "../../../core/beats/beats";
import type {ChapterItem, ItemMark, KnownName} from "../../beats/chapter-items";
import type {PlotPerson} from "../../beats/chapter-people";
import {isComposing} from "../../beats/composing";
import type {PatchLook} from "../../beats/item-patch";
import {ROW_MOTION} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import ChapterItemRow from "./ChapterItemRow.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterItemList"});

const props = withDefaults(defineProps<{
    items: readonly ChapterItem[];
    names: readonly KnownName[];
    people: ReadonlyMap<string, PlotPerson>;
    /** 每一拍改了设定里的什么。 */
    patches: ReadonlyMap<string, readonly PatchLook[]>;
    /** 每一拍是从草稿的哪几个字来的。 */
    quotes: ReadonlyMap<string, string>;
    chapterLabel: (chapter: string) => string;
    expanded: string | null;
    editing?: {readonly beat: string; readonly text: string} | null;
    blocked?: string | null;
    hasNext?: boolean;
    /** 能挪去的别的章，按卷分组的菜单项。 */
    moveTargets?: readonly DropdownMenuItemData[];
    /** 这一拍能归进哪几场；本章一场都没有时是空的。 */
    sceneMenu?: (beat: string) => readonly DropdownMenuItemData[];
    /** 记一条里写着的字（按章存在外面）。 */
    adding?: string;
    addBusy?: boolean;
    addFailure?: string | null;
    /** 只看这个人的条目：他在场的亮着，别的变淡。 */
    spotlight?: string | null;
    /** 刚改过或新来的那几条：温和亮一下渐隐。 */
    lit?: ReadonlySet<string>;
    /** 不画“记一条”：正在拆，末尾那一格让给冒出来的几条（`tail` 插槽）。 */
    addless?: boolean;
    /** 换次序，`before` 是放到哪一条前面，null 是末尾。写完（成或不成都说过原因）才完成：这段时间列表留着放下的样子。模板里写 `@reorder`。 */
    onReorder?: (beat: string, before: string | null) => void | PromiseLike<unknown>;
}>(), {editing: null, blocked: null, hasNext: true, moveTargets: () => [], sceneMenu: () => () => [], adding: "", addBusy: false, addFailure: null, spotlight: null, lit: () => new Set<string>(), addless: false, onReorder: undefined});

const emit = defineEmits<{
    toggle: [beat: string];
    action: [action: string, beat: string];
    /** 正在改的那句写到哪了。 */
    typing: [text: string];
    save: [beat: string, text: string];
    "cancel-edit": [];
    "open-person": [person: string];
    "open-mark": [mark: ItemMark];
    "update:adding": [text: string];
    add: [];
}>();

/** 一条里面最下面的一块，跟着那一条。 */
defineSlots<{below?: (given: {readonly beat: string}) => unknown; /** 最后一条节拍下面。 */ tail?: () => unknown}>();

const text = usePlotText();
/** 只有一组；`useSortable` 按组认位置。 */
const SECTION = "items";
const list = useTemplateRef<HTMLElement>("list");

const order = computed(() => props.items.map((item) => item.beatId));
/** 按键挪的那一条：滑过去时画在别的上面。 */
const mover = ref<string | null>(null);

// ── 拖动换次序：手里拿着的就是那一条，别的实时让位 ──

const {preview, held, announcement} = useSortable({
    root: list,
    sections: () => [{id: SECTION, keys: order.value}],
    disabled: () => props.blocked !== null || props.editing !== null || props.items.length < 2,
    autoScroll: (root) => [root.closest<HTMLElement>("[data-cheat-scroll]") ?? root],
    label: (beat) => props.items.find((item) => item.beatId === beat)?.text ?? "",
    sectionLabel: () => text("cheat.title"),
    onMove: ({key, to}) => props.onReorder?.(key, order.value.filter((beat) => beat !== key)[to.index] ?? null),
});
/** 画出来的次序，拖着与等写入时是放下以后的样子。先并成一个字符串：预览每一帧都是新数组，次序没变就不重画。 */
const drawn = computed(() => preview.value.flatMap((section) => section.keys).join("\n"));
const shown = computed(() => {
    const byBeat = new Map(props.items.map((item) => [item.beatId, item]));
    return drawn.value.split("\n").flatMap((beat) => byBeat.get(beat) ?? []);
});

function menuOf(item: ChapterItem, at: number): readonly DropdownMenuItemData[] {
    const off = props.blocked;
    const written = item.state === "written" ? text("cheat.writtenStays") : null;
    const write = (id: string, label: string, icon: string, reason: string | null = off): DropdownMenuItemData => ({id, label, iconClass: icon, disabled: reason !== null, ...(reason === null ? {} : {description: reason})});
    return [
        write("edit", text("cheat.editLine"), "i-lucide-pencil"),
        ...(props.quotes.has(item.beatId) ? [{id: "quote", label: text("cheat.menuQuote"), iconClass: "i-lucide-quote"}] : []),
        ...(item.state === "written" ? [{id: "prose", label: text("cheat.menuProse"), iconClass: "i-lucide-arrow-right"}] : []),
        write("note", text("cheat.note.write"), "i-lucide-pen-line"),
        write("more", text("cheat.editMore"), "i-lucide-square-pen"),
        write("key", text(item.keyed ? "cheat.unsetKey" : "cheat.setKey"), item.keyed ? "i-lucide-star-off" : "i-lucide-star"),
        {id: "sep-1", label: "", separator: true},
        {...write("up", text("cheat.moveUp"), "i-lucide-arrow-up"), disabled: off !== null || at === 0, shortcut: "Alt+↑"},
        {...write("down", text("cheat.moveDown"), "i-lucide-arrow-down"), disabled: off !== null || at === props.items.length - 1, shortcut: "Alt+↓"},
        write("next", text("cheat.toNextChapter"), "i-lucide-move-right", off ?? written ?? (props.hasNext ? null : text("cheat.lastChapter"))),
        ...(props.moveTargets.length > 0 && off === null && written === null ? [{id: "move", label: text("cheat.toOtherChapter"), iconClass: "i-lucide-corner-down-right", children: props.moveTargets}] : []),
        {id: "sep-2", label: "", separator: true},
        {id: "net", label: text("cheat.locateNet"), iconClass: "i-lucide-network"},
        {id: "arrange", label: text("cheat.locateArrange"), iconClass: "i-lucide-columns-3"},
        {id: "sep-3", label: "", separator: true},
        {...write("aside", text("cheat.setAside"), "i-lucide-archive", off ?? written), tone: "danger"},
    ];
}

/** 按键或点按钮挪的那一条：行在页面上换了位置，浏览器会丢掉它的焦点，挪完还给它，接着能再按。 */
let moved: {readonly beat: string; readonly at: string} | null = null;
/** 刚对它做了会让它离开这一章的事：它走了以后焦点给接替它位置的那一条，键盘不用从头再走一遍。 */
let leaving: {readonly beat: string; readonly at: number} | null = null;
watch(() => order.value.join("\n"), () => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    const focusIn = (beat: string | undefined, selector: string): void => {
        if (beat === undefined) return;
        const row = list.value?.querySelector(`[data-cheat-beat="${CSS.escape(beat)}"]`);
        (row?.querySelector<HTMLElement>(`${selector}:not(:disabled)`) ?? row?.querySelector<HTMLElement>("[data-cheat-toggle]"))?.focus({preventScroll: true});
    };
    if (moved !== null && lost) focusIn(moved.beat, moved.at);
    moved = null;
    if (leaving === null || order.value.includes(leaving.beat)) return;
    if (lost) focusIn(order.value[Math.min(leaving.at, order.value.length - 1)], "[data-cheat-toggle]");
    leaving = null;
}, {flush: "post"});
/** 上移、下移：换次序写成“放到哪一条前面”。 */
function step(beat: string, by: -1 | 1, from = "[data-cheat-toggle]"): void {
    const at = order.value.indexOf(beat);
    const to = at + by;
    if (props.blocked !== null || at < 0 || to < 0 || to >= order.value.length) return;
    moved = {beat, at: from};
    mover.value = beat;
    void props.onReorder?.(beat, by < 0 ? order.value[to]! : (order.value[to + 1] ?? null));
}
function onAction(action: string, beat: string): void {
    if (action === "up" || action === "down") {
        step(beat, action === "up" ? -1 : 1, `[data-cheat-act="${action}"]`);
        return;
    }
    leaving = {beat, at: order.value.indexOf(beat)};
    emit("action", action, beat);
}
function onKey(event: KeyboardEvent): void {
    const at = event.target as Element;
    const beat = at.closest("[data-cheat-beat]")?.getAttribute("data-cheat-beat");
    if (beat == null || !event.altKey || event.ctrlKey || event.metaKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || at.closest("textarea") !== null) return;
    event.preventDefault();
    event.stopPropagation();
    step(beat, event.key === "ArrowUp" ? -1 : 1);
}

// ── 记一条 ──

const addBox = useTemplateRef<HTMLTextAreaElement>("addBox");
const focused = ref(false);
/** 正在写：加号让开，框铺到纸边，右边是加入与放弃。 */
const writing = computed(() => focused.value || props.adding !== "");
function giveUp(): void {
    emit("update:adding", "");
    addBox.value?.blur();
}
function onAddKey(event: KeyboardEvent): void {
    if (isComposing(event)) return;
    if (event.key === "Enter") {
        event.preventDefault();
        if (props.adding.trim() !== "" && !props.addBusy) emit("add");
    } else if (event.key === "Escape" && props.adding === "") {
        event.stopPropagation();
        addBox.value?.blur();
    }
}
defineExpose({focusAdd: () => addBox.value?.focus({preventScroll: false})});
</script>

<template>
    <div class="cil cp-scope">
        <div ref="list" class="cil-list" :data-cheat-dragging="held === null ? undefined : ''" data-cheat-beats @keydown="onKey">
            <TransitionGroup tag="ol" name="cil-row" class="cil-rows" :css="false" v-bind="ROW_MOTION">
                <ChapterItemRow
                    v-for="(item, at) in shown"
                    :key="item.beatId"
                    :item="item"
                    :names="props.names"
                    :people="props.people"
                    :patches="props.patches.get(item.beatId) ?? []"
                    :quote="props.quotes.get(item.beatId) ?? null"
                    :chapter-label="props.chapterLabel"
                    :expanded="props.expanded === item.beatId"
                    :editing="props.editing?.beat === item.beatId ? props.editing.text : null"
                    :blocked="props.blocked"
                    :first="at === 0"
                    :last="at === shown.length - 1"
                    :data-mover="mover === item.beatId ? '' : undefined"
                    :data-sortable-key="item.beatId"
                    :data-sortable-section="SECTION"
                    :held="held === item.beatId"
                    :lit="props.lit.has(item.beatId)"
                    :spot="props.spotlight === null ? null : item.cast.some((person) => person.id === props.spotlight) ? 'lit' : 'dim'"
                    :menu="menuOf(item, at)"
                    :scenes="props.sceneMenu(item.beatId)"
                    @toggle="emit('toggle', item.beatId)"
                    @menu="(action) => onAction(action, item.beatId)"
                    @save="(words) => emit('save', item.beatId, words)"
                    @typing="(words) => emit('typing', words)"
                    @cancel="emit('cancel-edit')"
                    @open-person="(person) => emit('open-person', person)"
                    @open-mark="(mark) => emit('open-mark', mark)"
                ><slot name="below" :beat="item.beatId" /></ChapterItemRow>
            </TransitionGroup>
            <span class="sr-only" role="status">{{ announcement }}</span>
            <slot name="tail" />
        </div>
        <div v-if="!props.addless" class="cil-add" :data-first="props.items.length === 0 ? '' : undefined" :data-writing="writing ? '' : undefined">
            <span class="cil-add__mark i-lucide-plus" aria-hidden="true" @click="addBox?.focus()" />
            <textarea
                ref="addBox"
                class="cil-add__box"
                rows="1"
                :value="props.adding"
                :maxlength="BEAT_TEXT_MAX"
                :disabled="props.blocked !== null"
                :title="props.blocked ?? undefined"
                :placeholder="text(props.items.length === 0 ? 'cheat.addFirst' : 'cheat.addBeat')"
                :aria-label="text('cheat.addBeat')"
                :aria-invalid="props.addFailure !== null || undefined"
                data-cheat-add-text
                @input="emit('update:adding', ($event.target as HTMLTextAreaElement).value)"
                @keydown="onAddKey"
                @focus="focused = true"
                @blur="focused = false"
            />
            <!-- 按下时框先失焦：这两枚跟着收掉就点不到了，所以按下不抢焦点。 -->
            <Transition name="cp-fade"><span v-if="writing" class="cil-add__acts" @mousedown.prevent><button type="button" class="cil-add__save cp-hit nb-ui-focus-ring" :disabled="props.adding.trim() === '' || props.blocked !== null || props.addBusy" :aria-busy="props.addBusy || undefined" data-cheat-add-save @click="emit('add')">{{ text("cheat.addBeatSave") }}</button><button type="button" class="cil-add__cancel cp-hit nb-ui-focus-ring" :aria-label="text('cheat.addBeatCancel')" :title="text('cheat.addBeatCancel')" data-cheat-add-cancel @click="giveUp"><span class="i-lucide-x" aria-hidden="true" /></button></span></Transition>
            <Transition name="nb-ui-expand"><div v-if="props.addFailure !== null" class="cil-add__failure nb-ui-expand"><div><p role="alert" data-cheat-add-failure>{{ props.addFailure }}</p></div></div></Transition>
            <span v-if="focused && props.adding.length > BEAT_TEXT_MAX * 0.8" class="cil-add__count" data-cheat-add-count>{{ props.adding.length }}/{{ BEAT_TEXT_MAX }}</span>
        </div>
    </div>
</template>

<style scoped>
.cil-list {
    position: relative;
    padding: 4px 0;
}

.cil-rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

.cil-list[data-cheat-dragging] {
    cursor: grabbing;
    user-select: none;
}

/* 两条交错而过时各是一张不透的纸，挪的那条在上面：透着的话两行字叠成一团。 */
.cil-rows > .cil-row-move {
    background-color: var(--bg-panel);
    transition: transform var(--motion-move) var(--ease-layout);
}

.cil-rows > .cil-row-move[data-mover] {
    z-index: 1;
}

.cil-add {
    position: relative;
    display: grid;
    align-items: start;
    padding: 7px 10px 8px 14px;
    gap: 0 8px;
    grid-template-columns: 10px minmax(0, 1fr) auto;
}

.cil-add:not([data-first])::before {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.cil-add__mark {
    width: 13px;
    height: 13px;
    margin: 6.5px -1.5px 0;
    cursor: text;
    color: var(--text-muted);
    transition: opacity var(--motion-fast);
}

.cil-add[data-writing] .cil-add__mark {
    opacity: 0;
}

.cil-add__box {
    display: block;
    min-width: 0;
    width: calc(100% + 12px);
    margin-inline: -6px;
    padding: 3px 6px;
    border: 0;
    border-radius: 7px;
    outline: 1.5px solid transparent;
    background: transparent;
    color: var(--text-main);
    field-sizing: content;
    font: 13.5px/20px var(--font-ui);
    overflow: hidden;
    resize: none;
    transition: outline-color var(--motion-fast), background-color var(--motion-fast), margin-inline-start var(--motion-base) var(--ease-layout), width var(--motion-base) var(--ease-layout), padding-inline-start var(--motion-base) var(--ease-layout);
}

/* 铺到纸边：盖过让开的加号，左边与“加入”右边的空一样宽。 */
.cil-add[data-writing] .cil-add__box {
    width: calc(100% + 24px);
    margin-inline-start: -22px;
    padding-inline-start: 9px;
}

.cil-add__box:hover:not(:focus, :disabled) {
    background: var(--cp-wash);
}

.cil-add__box:focus {
    background: var(--bg-input);
    outline-color: color-mix(in srgb, var(--accent-main) 55%, transparent);
}

.cil-add__box::placeholder {
    color: var(--text-muted);
    font-size: 12.5px;
}

.cil-add__acts {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.cil-add__save {
    position: relative;
    height: 26px;
    padding: 0 10px;
    border-radius: 7px;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: 11.5px;
    font-weight: 500;
    transition: opacity var(--motion-fast);
    white-space: nowrap;
}

.cil-add__save:disabled {
    opacity: 0.45;
}

.cil-add__cancel {
    position: relative;
    display: grid;
    width: 24px;
    height: 26px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 13px;
    place-items: center;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cil-add__cancel:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

/* 按钮淡出时停在原来那一格，不盖到输入框上。 */
.cil-add__acts.cp-fade-leave-active {
    top: 7px;
    right: 10px;
}

.cil-add__failure p {
    padding-top: 4px;
}

.cil-add__failure,
.cil-add__count {
    margin: 0;
    font-size: 11.5px;
    grid-column: 2 / -1;
}

.cil-add__failure {
    color: var(--status-danger);
}

.cil-add__count {
    margin-top: 4px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
    .cil-rows > .cil-row-move,
    .cil-add .cil-add__box {
        transition: none;
    }
}
</style>
