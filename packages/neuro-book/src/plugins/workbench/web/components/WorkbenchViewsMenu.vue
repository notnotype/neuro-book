<script setup lang="ts">
/** 右栏顶头的“更多”（同名 .md）：右栏里除了对话与本章剧情之外的视图，能搜、能钉、能搬家。只发事件，切换与菜单由宿主做。 */
import {Popover} from "@notnotype/nb-ui/components";
import type {PopoverReference} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";

import {entryTitle} from "../../shared/entry-count";
import type {AuxiliaryHeaderEntry} from "../auxiliary-header";

defineOptions({name: "WorkbenchViewsMenu"});

const props = defineProps<{
    open: boolean;
    /** “更多”按钮：关掉后焦点回到它。 */
    anchor: HTMLElement | null;
    /** 顶头：浮层不越出它的左右边。 */
    boundary: HTMLElement | null;
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {
        readonly menu: string;
        readonly search: string;
        readonly clear: string;
        readonly builtin: string;
        readonly plugins: string;
        readonly empty: string;
        readonly pin: string;
        readonly unpin: string;
        readonly rowMenu: (name: string) => string;
        readonly waiting: (name: string, count: number) => string;
    };
    /** 一行的菜单（搬家）开着：它在浮层外面，点它不关浮层。 */
    menuOpen?: boolean;
}>();

const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "select", id: string): void;
    (event: "pin", id: string, on: boolean): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
}>();

const WIDTH = 264;
const EDGE = 10;
const PLACEHOLDER_ICON = "i-lucide-circle-help";

/** 左边对着“更多”，右边不越出顶头。每次定位时现量：拖右栏宽度时跟着走。 */
const reference = computed((): PopoverReference | null => {
    const {anchor, boundary} = props;
    if (anchor === null || boundary === null) return null;
    return {
        contextElement: anchor,
        getBoundingClientRect: () => {
            const at = anchor.getBoundingClientRect();
            const within = boundary.getBoundingClientRect();
            const left = Math.max(within.left + EDGE, Math.min(at.left, within.right - WIDTH - EDGE));
            return new DOMRect(left, at.top, at.width, at.height);
        },
    };
});

const query = ref("");
const input = useTemplateRef<HTMLInputElement>("input");
const list = useTemplateRef<HTMLElement>("list");

watch(() => props.open, (open) => {
    if (open) query.value = "";
});

const matched = computed(() => {
    const wanted = query.value.trim().toLocaleLowerCase();
    return wanted === "" ? props.entries : props.entries.filter((entry) => [entry.label, entry.detail ?? "", entry.tooltip].some((text) => text.toLocaleLowerCase().includes(wanted)));
});
const groups = computed(() => [
    {id: "builtin", label: props.labels.builtin, entries: matched.value.filter((entry) => !entry.external)},
    {id: "plugins", label: props.labels.plugins, entries: matched.value.filter((entry) => entry.external)},
].filter((group) => group.entries.length > 0));

const nameOf = (entry: AuxiliaryHeaderEntry): string => (entry.waiting > 0 ? props.labels.waiting(entry.label, entry.waiting) : entryTitle(entry.label, entry.count));

function pick(id: string): void {
    emit("select", id);
    emit("update:open", false);
}

function clear(): void {
    query.value = "";
    void nextTick(() => input.value?.focus());
}

/** 一行的菜单：右键在指针处，行尾按钮与菜单键在行尾下面。 */
function onRowContextMenu(event: MouseEvent, id: string): void {
    event.preventDefault();
    if (event.button === 0 && event.clientX === 0 && event.clientY === 0) openRowMenu(event, id);
    else emit("context-menu", id, {x: event.clientX, y: event.clientY});
}
function openRowMenu(event: Event, id: string): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    emit("context-menu", id, {x: rect.right - 24, y: rect.bottom});
}

const rows = (): HTMLElement[] => [...(list.value?.querySelectorAll<HTMLElement>("[data-view-row]") ?? [])];

/** 上下方向键在搜索框与各行之间走；左右在一行的三个按钮之间走。 */
function onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement) || event.isComposing) return;
    const all = rows();
    const row = target.closest<HTMLElement>("[data-view-row-frame]");
    const at = row === null ? -1 : all.findIndex((candidate) => row.contains(candidate));
    let next: HTMLElement | null | undefined;
    if (event.key === "ArrowDown") next = all[Math.min(at + 1, all.length - 1)];
    else if (event.key === "ArrowUp") next = at <= 0 ? input.value : all[at - 1];
    else if (event.key === "Home" && row !== null) next = all[0];
    else if (event.key === "End" && row !== null) next = all.at(-1);
    else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && row !== null) {
        const buttons = [...row.querySelectorAll<HTMLElement>("button")];
        next = buttons[buttons.indexOf(target) + (event.key === "ArrowRight" ? 1 : -1)];
    } else if (event.key === "Enter" && target === input.value) {
        event.preventDefault();
        const first = groups.value[0]?.entries[0];
        if (first !== undefined) pick(first.id);
        return;
    } else return;
    event.preventDefault();
    next?.focus();
}

/** 一行的菜单刚关掉的那一次按键、点击还会传到这里：同一个事件里不跟着关。 */
let menuJustOpen = false;
watch(() => props.menuOpen === true, (open) => {
    if (open) menuJustOpen = true;
    else setTimeout(() => (menuJustOpen = props.menuOpen === true), 0);
}, {immediate: true, flush: "sync"});

function onOpenChange(open: boolean): void {
    if (!open && menuJustOpen) return;
    emit("update:open", open);
}
</script>

<template>
    <Popover
        :open="open"
        :anchor="anchor"
        :reference="reference"
        side="bottom"
        align="start"
        :side-offset="6"
        :label="labels.menu"
        content-class="workbench-views-menu"
        data-auxiliary-menu
        @update:open="onOpenChange"
    >
        <div class="workbench-views-menu__box" @keydown="onKeydown">
            <div class="workbench-views-menu__top">
                <div class="workbench-views-menu__search">
                    <span class="workbench-views-menu__search-icon i-lucide-search" aria-hidden="true"></span>
                    <input ref="input" v-model="query" type="text" :placeholder="labels.search" :aria-label="labels.search" autocomplete="off" spellcheck="false" data-auxiliary-search>
                    <button v-if="query !== ''" type="button" class="workbench-views-menu__clear nb-ui-focus-ring" :aria-label="labels.clear" @click="clear"><span class="i-lucide-x" aria-hidden="true"></span></button>
                </div>
            </div>
            <div class="workbench-views-menu__body">
                <div ref="list" class="workbench-views-menu__list">
                    <div v-if="groups.length === 0" class="workbench-views-menu__empty" role="status">
                        <span>{{ labels.empty }}</span>
                        <button v-if="query !== ''" type="button" class="workbench-views-menu__reset nb-ui-focus-ring" @click="clear">{{ labels.clear }}</button>
                    </div>
                    <section v-for="group in groups" :key="group.id" role="group" :aria-label="group.label" :data-view-group="group.id">
                        <div class="workbench-views-menu__group" aria-hidden="true">{{ group.label }}</div>
                        <div
                            v-for="entry in group.entries"
                            :key="entry.id"
                            class="workbench-views-menu__row"
                            :class="{'workbench-views-menu__row--on': entry.pressed}"
                            data-view-row-frame
                            @contextmenu="onRowContextMenu($event, entry.id)"
                        >
                            <button type="button" class="workbench-views-menu__pick nb-ui-focus-ring-inset" :aria-current="entry.pressed ? 'true' : undefined" :aria-label="nameOf(entry)" :data-view-row="entry.id" @click="pick(entry.id)">
                                <span class="workbench-views-menu__icon" :class="entry.icon ?? PLACEHOLDER_ICON" aria-hidden="true"></span>
                                <span class="workbench-views-menu__text">
                                    <span class="workbench-views-menu__name">
                                        <span class="workbench-views-menu__label">{{ entry.label }}</span>
                                        <span v-if="entry.waiting > 0" class="workbench-views-menu__dot" data-view-waiting></span>
                                        <span v-else-if="(entry.count ?? 0) > 0" class="workbench-views-menu__dot workbench-views-menu__dot--soft" data-view-unread></span>
                                    </span>
                                    <span v-if="entry.detail !== null" class="workbench-views-menu__detail">{{ entry.detail }}</span>
                                </span>
                            </button>
                            <button type="button" class="workbench-views-menu__act nb-ui-focus-ring" :aria-label="labels.rowMenu(entry.label)" :title="labels.rowMenu(entry.label)" aria-haspopup="menu" :data-view-menu="entry.id" @click="openRowMenu($event, entry.id)"><span class="i-lucide-ellipsis" aria-hidden="true"></span></button>
                            <button type="button" class="workbench-views-menu__act nb-ui-focus-ring" :class="{'workbench-views-menu__act--pinned': entry.pinned}" :aria-label="`${entry.pinned ? labels.unpin : labels.pin} ${entry.label}`" :title="entry.pinned ? labels.unpin : labels.pin" :aria-pressed="entry.pinned" :data-view-pin="entry.id" @click="emit('pin', entry.id, !entry.pinned)"><span class="i-lucide-pin" aria-hidden="true"></span></button>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    </Popover>
</template>

<!-- 浮层送到页面根上，外框的类不带本组件的作用域。 -->
<style>
.workbench-views-menu {
    width: 264px;
    height: min(372px, calc(var(--reka-popover-content-available-height) - 30px));
    min-height: 200px;
    padding: 0;
    border-radius: var(--radius-dialog);
    overflow: hidden;
}
</style>

<style scoped>
.workbench-views-menu__box {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.workbench-views-menu__top {
    flex: none;
    padding: 10px 10px 6px;
}

.workbench-views-menu__search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 6px 0 9px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.workbench-views-menu__search:focus-within {
    background: var(--panel-surface);
    box-shadow: inset 0 0 0 1.5px var(--accent-main);
}

.workbench-views-menu__search-icon {
    flex: none;
    width: 13px;
    height: 13px;
}

.workbench-views-menu__search input {
    width: 100%;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
}

.workbench-views-menu__search input::placeholder {
    color: var(--text-muted);
}

.workbench-views-menu__clear {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
}

.workbench-views-menu__clear:hover {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
    color: var(--text-main);
}

.workbench-views-menu__body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
}

.workbench-views-menu__list {
    padding: 2px 6px 8px;
}

.workbench-views-menu__group {
    padding: 8px 8px 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: 600;
}

.workbench-views-menu__row {
    display: flex;
    align-items: center;
    height: 42px;
    padding-inline-end: 8px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.workbench-views-menu__row:hover {
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
}

.workbench-views-menu__row--on,
.workbench-views-menu__row--on:hover {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.workbench-views-menu__pick {
    display: grid;
    flex: 1 1 0;
    grid-template-columns: 20px minmax(0, 1fr);
    align-items: center;
    gap: 9px;
    min-width: 0;
    height: 100%;
    padding-inline-start: 8px;
    border-radius: var(--radius-control);
    text-align: start;
}

.workbench-views-menu__icon {
    justify-self: center;
    width: 15px;
    height: 15px;
    color: var(--text-secondary);
}

.workbench-views-menu__row--on .workbench-views-menu__icon {
    color: var(--accent-main);
}

.workbench-views-menu__text {
    display: grid;
    min-width: 0;
}

.workbench-views-menu__name {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: 18px;
}

.workbench-views-menu__row--on .workbench-views-menu__name {
    font-weight: 600;
}

.workbench-views-menu__label,
.workbench-views-menu__detail {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-views-menu__detail {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 15px;
}

.workbench-views-menu__dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning-accent, var(--status-warning));
}

.workbench-views-menu__dot--soft {
    background: color-mix(in srgb, var(--accent-main) 70%, transparent);
}

/* 位置一直留着，名字不因为按钮出来而重新截断。 */
.workbench-views-menu__act {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-sm);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.workbench-views-menu__row:hover .workbench-views-menu__act,
.workbench-views-menu__row:focus-within .workbench-views-menu__act,
.workbench-views-menu__act--pinned {
    opacity: 1;
}

.workbench-views-menu__act:hover {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
    color: var(--text-main);
}

.workbench-views-menu__act--pinned {
    color: var(--accent-main);
}

.workbench-views-menu__empty {
    display: grid;
    justify-items: center;
    gap: 10px;
    padding: 36px 12px;
    color: var(--text-muted);
    font-size: 12.5px;
}

.workbench-views-menu__reset {
    height: 28px;
    padding-inline: 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-main);
}

@media (hover: none) {
    .workbench-views-menu__act {
        opacity: 1;
    }
}
</style>
