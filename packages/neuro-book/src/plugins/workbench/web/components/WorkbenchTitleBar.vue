<script setup lang="ts">
/** 标题栏（同名 .md）：IDE 模式画品牌标志、书名、应用菜单、命令搜索、布局按钮与条目区，场景模式画 `WorkbenchSceneBar`；菜单会话两种模式共用。只发事件。 */
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {Button, DropdownMenu, IconButton, Menubar, ViewSwitch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, MenubarItemData, MenubarMenuData, ViewSwitchOption} from "@notnotype/nb-ui/components";
import {useElementSize} from "@vueuse/core";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import type {Component} from "vue";

import NeuroBookLockup from "nbook/ui/brand/NeuroBookLockup.vue";
import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";

import type {WorkbenchMode} from "../../shared/scenes";
import {useWorkbenchText} from "../text";
import type {WorkbenchTextKey} from "../../shared/text";
import type {TitlebarBook} from "../contracts";
import type {StripEntry} from "../items/registry";
import {withNativeEditing} from "../titlebar/menu-model";
import type {MenuEntry, MenuGroup} from "../titlebar/menu-model";
import {ITEM_PREFIX, SCENE_ACTION_PREFIX} from "../titlebar/scene-bar";
import type {ShownSceneAction} from "../titlebar/titlebar-source";
import {titlebarLevel} from "../titlebar/yield";
import type {TitlebarWidths} from "../titlebar/yield";
import TitlebarBookButton from "./TitlebarBookButton.vue";
import WorkbenchItemStrip from "./WorkbenchItemStrip.vue";
import WorkbenchSceneBar from "./WorkbenchSceneBar.vue";
import type {SceneBarScene} from "./WorkbenchSceneBar.vue";
import "./panel-metrics.css";

type Part = "sidebar" | "panel" | "auxiliarybar";
type LayoutButton = {readonly pressed: boolean; readonly disabled: boolean};

export type TitleBarSceneItem = SceneBarScene;

defineOptions({name: "WorkbenchTitleBar"});

const props = defineProps<{
    project: string | null;
    /** 左上角那本书：此刻的书名、颜色与书籍信息窗口的状态；没有贡献或还没读到时为 null 或不给，书名用 `project`。 */
    book?: TitlebarBook | null;
    menus: MenuGroup[];
    searchShortcut: string | null;
    layout: Readonly<Record<Part, LayoutButton>>;
    items: StripEntry[];
    /** “回到书架”命令的标题；命令不在目录里（没装书架插件）时为 null 或不给：标志不可点。 */
    shelf?: string | null;
    /** 工作台维度（`"scene"` 场景模式 / `"ide"` 全功能模式）；未给时按传统 IDE 标题栏渲染，不显示双维开关。 */
    mode?: WorkbenchMode;
    /** 从 `workbench.scenes` 目录收集并排好序的场景；放不下的进溢出菜单，不写死数量。 */
    scenes?: ReadonlyArray<TitleBarSceneItem>;
    /** 当前激活的场景 id。 */
    activeSceneId?: string;
    /** 当前场景在右侧的动作（`titlebarActions`），外壳算好按下态、计数与可用性。 */
    sceneActions?: ReadonlyArray<ShownSceneAction>;
    /** 此刻生效的明暗：明暗按钮画相反的那一个；不给时 IDE 模式不画它。 */
    appearance?: "light" | "dark";
    /** 设置窗口此刻开着没有；开关它的命令不在目录里时为 null 或不给，不画齿轮，应用菜单里也没有“软件设置”。 */
    settings?: {readonly open: boolean; readonly shortcut?: string | null} | null;
    /** 账号头像组件（`workbench.account`）；场景模式与 IDE 模式隐藏活动栏时由宿主传入并画在标题栏最右，活动栏可见时宿主传 null，同一屏不重复。 */
    account?: Component | null;
    /** 是否有其它 Bot 正在等你处理：顶栏右端亮一枚安静的状态点，不写 Bot 名。 */
    botWaiting?: boolean;
}>();

const emit = defineEmits<{
    (event: "run", command: string, args: Readonly<Record<string, unknown>>): void;
    (event: "search"): void;
    (event: "toggle-part", part: Part): void;
    /** 点了书名。 */
    (event: "open-book"): void;
    /** 没有打开作品时点了“打开项目…”。 */
    (event: "open-project"): void;
    (event: "run-item", itemId: string): void;
    (event: "back-to-shelf"): void;
    (event: "select-scene", sceneId: string): void;
    (event: "set-mode", mode: WorkbenchMode): void;
    (event: "run-scene-action", actionId: string): void;
    (event: "set-appearance", appearance: "light" | "dark"): void;
    (event: "toggle-settings"): void;
    (event: "focus-waiting-bot"): void;
}>();

/** 布局按钮的名字（目录里 `titlebar.toggle` 下的键）。 */
const TOGGLE_KEYS: Readonly<Record<Part, WorkbenchTextKey>> = {sidebar: "titlebar.toggle.sidebar", panel: "titlebar.toggle.panel", auxiliarybar: "titlebar.toggle.auxiliarybar"};

/**
 * 判定让位时搜索要留的宽度（外壳四输出 30）：两侧先让，搜索留着这么宽；全部收完以后搜索才继续收窄，网格保证它最窄
 * 120px、仍是一条带文字的长条。取值略小于搜索的最宽值（360px）：搜索窄一点仍然够用，两侧不必为了让它撑满而早早收起（2026-11-18 搜索收窄时从 480 改成 320）。
 */
const SEARCH_COMFORT = 320;
/** 条目区收到最少时只剩“更多”，与条目同高的方形按钮。 */
const ITEMS_MORE = 28;
const PART_ICONS: Readonly<Record<Part, string>> = {sidebar: "i-lucide-panel-left", panel: "i-lucide-panel-bottom", auxiliarybar: "i-lucide-panel-right"};
const PARTS: ReadonlyArray<Part> = ["sidebar", "panel", "auxiliarybar"];
const SETTINGS = "settings";
/** 在标志上按下后移动超过这么多像素再松开，不算点击：想拖窗口却按在了标志上（桌面窗口里标志不是拖动区域）。 */
const CLICK_SLOP = 4;
const GROUP_PREFIX = "group:";
/** ☰ 里四组菜单的图标，按组 id；没有登记的组不画。 */
const GROUP_ICONS: Readonly<Record<string, string>> = {file: "i-lucide-folder", edit: "i-lucide-pencil", view: "i-lucide-layout-panel-left", help: "i-lucide-circle-help"};

const text = useWorkbenchText();

const isSceneMode = computed(() => props.mode === "scene");
const hasModeSwitch = computed(() => props.mode !== undefined);
/** 作品名旁边的条目只在场景模式里画，IDE 模式由状态栏说同样的事。 */
const leadingItems = computed(() => props.items.filter((item) => item.alignment === "left"));
const trailingItems = computed(() => props.items.filter((item) => item.alignment === "right"));

const modeOptions = computed<ViewSwitchOption[]>(() => [
    {value: "scene", label: text("titlebar.modes.scene"), title: text("titlebar.modes.sceneTitle"), testId: "mode-scene"},
    {value: "ide", label: text("titlebar.modes.ide"), title: text("titlebar.modes.ideTitle"), testId: "mode-ide"},
]);

const compactModeSwitch = computed(() => width.value > 0 && width.value < 520);

function onModeModelUpdate(value: unknown): void {
    if ((value === "scene" || value === "ide") && value !== props.mode) emit("set-mode", value);
}

const root = ref<HTMLElement | null>(null);
const measureEl = ref<HTMLElement | null>(null);
// 按边框盒量：让位看的是标题栏自己的宽度，含左右内边距。
const {width} = useElementSize(root, undefined, {box: "border-box"});
const {width: measuredWidth} = useElementSize(measureEl, undefined, {box: "border-box"});

/**
 * 逐级让位（外壳四输出 30，`titlebar/yield.ts`）：0 全部展开，往上依次收起横排标志、菜单栏、快捷键提示、布局按钮、项目名。
 * 各部件的宽度从测量层量（语言、项目名、快捷键变了随之变），没量到之前（首帧、测试环境）按全部展开。
 */
const level = ref(0);

function outer(element: Element | null): number {
    if (!(element instanceof HTMLElement)) return 0;
    const style = getComputedStyle(element);
    return element.getBoundingClientRect().width + (Number.parseFloat(style.marginLeft) || 0) + (Number.parseFloat(style.marginRight) || 0);
}

function measuredWidths(): TitlebarWidths | null {
    const bar = root.value;
    const layer = measureEl.value;
    if (bar === null || layer === null) return null;
    const part = (name: string): number => outer(layer.querySelector(`[data-measure="${name}"]`));
    const barStyle = getComputedStyle(bar);
    const startStyle = getComputedStyle(bar.querySelector(".workbench-titlebar__start") ?? bar);
    const gap = Number.parseFloat(startStyle.columnGap) || 0;
    const search = bar.querySelector("[data-titlebar-search]");
    const end = bar.querySelector(".workbench-titlebar__end");
    // 桌面窗口里右栏末尾给窗口按钮留的位（`--nb-window-controls-width`），左栏开头给红绿灯留的位（`--nb-window-controls-start`，
    // macOS）。它们在页面脚本之前由 `<html>` 的属性决定、之后不变，所以不另外 watch。
    const controls = (end === null ? 0 : Number.parseFloat(getComputedStyle(end).paddingRight) || 0) + (Number.parseFloat(startStyle.paddingLeft) || 0);
    const shortcut = props.searchShortcut === null ? 0 : part("shortcut") + (search === null ? 0 : Number.parseFloat(getComputedStyle(search).columnGap) || 0);
    return {
        lockup: part("lockup"),
        mark: part("mark"),
        project: part("project"),
        projectIcon: part("project-icon"),
        divider: part("divider"),
        menubar: part("menubar"),
        menuIcon: part("menu-icon"),
        shortcut,
        layout: part("layout"),
        tools: props.appearance !== undefined ? part("tools") : 0,
        settings: props.settings != null || props.account != null ? part("settings") : 0,
        items: trailingItems.value.length > 0 ? ITEMS_MORE : 0,
        modeSwitch: hasModeSwitch.value ? part("mode-switch") : 0,
        gap,
        chrome: (Number.parseFloat(barStyle.paddingLeft) || 0) + (Number.parseFloat(barStyle.paddingRight) || 0) + 2 * (Number.parseFloat(barStyle.columnGap) || 0) + controls,
        search: SEARCH_COMFORT,
    };
}

watch([width, measuredWidth], () => {
    const widths = width.value > 0 ? measuredWidths() : null;
    if (widths !== null) level.value = titlebarLevel(widths, width.value, level.value);
});

const showLockup = computed(() => level.value < 1);
const showMenubar = computed(() => level.value < 2);
const showShortcut = computed(() => level.value < 3);
const showLayout = computed(() => level.value < 4);
/** 明暗按钮随布局按钮一起收（视图菜单里有“切换明暗”）；设置齿轮留着，窗口变窄时优先收别的。 */
const showAppearance = computed(() => showLayout.value && props.appearance !== undefined);
const appearanceTitle = computed(() => text(props.appearance === "dark" ? "titlebar.appearance.toLight" : "titlebar.appearance.toDark"));
const settingsTitle = computed(() => (props.settings?.shortcut == null ? text("titlebar.appSettings") : `${text("titlebar.appSettings")} (${props.settings.shortcut})`));
const showProjectName = computed(() => level.value < 5);

/** 菜单打开前焦点在原生输入框里：撤销、重做不代替它（外壳四输出 29）。 */
const nativeEditing = ref(false);
const menus = computed(() => (nativeEditing.value ? withNativeEditing(props.menus, text("titlebar.nativeEditing")) : props.menus));
const entries = computed(() => new Map(menus.value.flatMap((group) => group.sections.flat().map((entry) => [entry.id, entry] as const))));

function itemOf(entry: MenuEntry): MenubarItemData {
    return {
        label: entry.label,
        id: entry.id,
        disabled: !entry.enabled,
        ...(entry.reason === null ? {} : {title: entry.reason}),
        ...(entry.shortcut === null ? {} : {shortcut: entry.shortcut}),
        ...(entry.checked === null ? {} : {type: "checkbox" as const, checked: entry.checked}),
    };
}

function dropdownItemOf(entry: MenuEntry): DropdownMenuItemData {
    return {
        label: entry.label,
        id: entry.id,
        disabled: !entry.enabled,
        ...(entry.reason === null ? {} : {title: entry.reason}),
        ...(entry.shortcut === null ? {} : {shortcut: entry.shortcut}),
        ...(entry.checked === null ? {} : {type: "checkbox" as const, checked: entry.checked}),
    };
}

/** 节与节之间放一条分隔线；节本身不会为空（`arrangeMenu` 不给出空节）。 */
function sectioned<T>(sections: ReadonlyArray<ReadonlyArray<MenuEntry>>, map: (entry: MenuEntry) => T, separator: (index: number) => T): T[] {
    return sections.flatMap((section, index) => [...(index === 0 ? [] : [separator(index)]), ...section.map(map)]);
}

const menubar = computed<MenubarMenuData[]>(() => menus.value.map((group) => ({
    id: group.id,
    label: group.label,
    items: sectioned(group.sections, itemOf, (index) => ({label: "", id: `${group.id}-sep-${String(index)}`, separator: true})),
})));

/** 收成 ≡ 后（M1）：一组一行，悬停或方向键展开它的子菜单，同完整菜单栏的分组。 */
const compactItems = computed<DropdownMenuItemData[]>(() => menus.value.map((group) => ({
    label: group.label,
    id: `${GROUP_PREFIX}${group.id}`,
    ...(GROUP_ICONS[group.id] === undefined ? {} : {iconClass: GROUP_ICONS[group.id]}),
    children: sectioned(group.sections, dropdownItemOf, (index) => ({label: "", id: `${group.id}-sep-${String(index)}`, separator: true})),
})));

/** 四组菜单加软件设置：场景模式的 ☰，以及 IDE 模式放不下齿轮时的 ☰。 */
const fullMenuItems = computed<DropdownMenuItemData[]>(() => [
    ...compactItems.value,
    ...(props.settings == null ? [] : [
        {label: "", id: "settings-sep", separator: true},
        {label: text("titlebar.appSettings"), id: SETTINGS, iconClass: "i-lucide-settings", ...(props.settings.shortcut == null ? {} : {shortcut: props.settings.shortcut})},
    ]),
]);

function select(value: string): void {
    if (value === SETTINGS) {
        afterMenuClosed(() => emit("toggle-settings"));
        return;
    }
    if (value.startsWith(SCENE_ACTION_PREFIX)) {
        afterMenuClosed(() => emit("run-scene-action", value.slice(SCENE_ACTION_PREFIX.length)));
        return;
    }
    if (value.startsWith(ITEM_PREFIX)) {
        afterMenuClosed(() => emit("run-item", value.slice(ITEM_PREFIX.length)));
        return;
    }
    const entry = entries.value.get(value);
    if (entry === undefined || !entry.enabled) return;
    afterMenuClosed(() => emit("run", entry.command, entry.args));
}

/**
 * 选中菜单项后命令要等菜单收完、焦点交还之后再执行：菜单关闭时 nb-ui 把焦点还给入口、本组件再把它还给打开前的位置，
 * 两步都发生在退场过渡之后；命令先执行的话（例如打开浮层窗口并把焦点放进正文），这两步会把焦点从窗口里抢走。
 * 兜底：一直等不到焦点交还（入口没拿到焦点）时 `COMMAND_FALLBACK_MS` 之后照样执行，命令不会丢。
 */
const COMMAND_FALLBACK_MS = 1000;
let pendingRun: (() => void) | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function afterMenuClosed(run: () => void): void {
    if (!menuOpen.value && session === null) {
        run();
        return;
    }
    pendingRun = run;
    if (pendingTimer !== null) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(flushPendingRun, COMMAND_FALLBACK_MS);
}

function flushPendingRun(): void {
    if (pendingTimer !== null) clearTimeout(pendingTimer);
    pendingTimer = null;
    const run = pendingRun;
    pendingRun = null;
    run?.();
}

/**
 * 菜单会话（外壳四输出 29、31）：从 F10/Alt 聚焦菜单入口或任一菜单打开起，到菜单关闭、焦点交还为止。记下打开前标题栏之外
 * 的焦点与它是不是原生输入框：输入框自己处理撤销、重做，菜单里的这两项禁用；菜单关闭后焦点落回入口（Escape、选中一项）时
 * 还给打开前的位置，用户点了别处则不还。Alt 单独按下再松开，或 F10，开始一次会话；Alt 与别的键一起按（Alt+方向键这类组合）不算。
 */
interface MenuSession {
    readonly from: HTMLElement | null;
}
let altAlone = false;
let session: MenuSession | null = null;
/** 最近一次落在标题栏（与菜单浮层）之外的焦点：菜单用指针点开时，打开前的焦点已经不在 activeElement 上了。 */
let lastOutsideFocus: HTMLElement | null = null;
const menubarOpen = ref("");
const dropdownOpen = ref(false);
const menuOpen = computed(() => menubarOpen.value !== "" || dropdownOpen.value);

const TEXT_INPUT_TYPES = new Set(["text", "search", "url", "tel", "email", "password", "number", "date", "datetime-local", "month", "week", "time"]);

/** 原生输入框：`input`、`textarea`，编辑器区里的除外（源码编辑器用隐藏的 textarea 收输入，它的撤销归编辑器命令）。 */
function isNativeEditable(element: HTMLElement | null): boolean {
    if (element === null || element.closest("[data-editor-group]") !== null) return false;
    if (element instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(element.type);
    return element instanceof HTMLTextAreaElement;
}

function menuEntry(): HTMLElement | null {
    return root.value?.querySelector<HTMLElement>("[data-titlebar-menu-entry] [role='menuitem'], [data-titlebar-menu-entry][role='menuitem'], button[data-titlebar-menu-entry]") ?? null;
}

function beginSession(): void {
    if (session !== null) return;
    const from = lastOutsideFocus !== null && lastOutsideFocus.isConnected ? lastOutsideFocus : null;
    session = {from};
    nativeEditing.value = isNativeEditable(from);
}

function endSession(restore: boolean): void {
    const ended = session;
    session = null;
    nativeEditing.value = false;
    if (restore && ended !== null && ended.from !== null && ended.from.isConnected) ended.from.focus();
}

function focusMenu(): void {
    const target = menuEntry();
    if (target === null) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !root.value?.contains(active)) lastOutsideFocus = active;
    beginSession();
    target.focus();
}

/** 菜单刚关闭、还在等 nb-ui 把焦点还到入口（浮层退场后才还）：焦点一到入口就交回打开前的位置。 */
let restoreOnEntryFocus = false;

function finishClose(): void {
    if (!restoreOnEntryFocus) return;
    restoreOnEntryFocus = false;
    endSession(true);
    flushPendingRun();
}

/** 焦点去了标题栏与菜单浮层之外（用户点了别处）：记下位置；菜单关着时会话随之结束，不再还焦点。 */
function onFocusIn(event: FocusEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest("[role='menu']") !== null) return;
    if (root.value?.contains(target) === true) {
        if (target.closest("[data-titlebar-menu-entry]") !== null) finishClose();
        return;
    }
    lastOutsideFocus = target;
    restoreOnEntryFocus = false;
    if (session !== null && !menuOpen.value) endSession(false);
    // 焦点已经去了别处（用户点了别处，或还焦点这一步被跳过）：菜单的善后到此为止，命令照常执行。
    if (!menuOpen.value) flushPendingRun();
}

// 菜单打开即开始会话；关闭后焦点落回入口（Escape、选中一项）就还给打开前的位置，点了别处则不还。
watch(menuOpen, (open) => {
    if (open) {
        restoreOnEntryFocus = false;
        beginSession();
        return;
    }
    if (session === null) {
        flushPendingRun();
        return;
    }
    restoreOnEntryFocus = true;
    // 没有退场动画时焦点此刻已经在入口上；有的话等 focusin。
    void nextTick(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && root.value?.contains(active) === true) finishClose();
    });
});

function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Alt") {
        altAlone = !event.repeat && !event.ctrlKey && !event.metaKey && !event.shiftKey;
        return;
    }
    altAlone = false;
    if (event.key === "F10" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        focusMenu();
    }
}

function onKeyup(event: KeyboardEvent): void {
    if (event.key !== "Alt" || !altAlone) return;
    altAlone = false;
    event.preventDefault();
    focusMenu();
}

function onRootKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || session === null || menuOpen.value) return;
    const target = event.target;
    // 只有菜单入口上的 Escape 还焦点：焦点挪到搜索、布局按钮等别的控件后按 Escape，与会话无关。菜单开着时 Escape 归菜单。
    if (!(target instanceof HTMLElement) || target.closest("[data-titlebar-menu-entry]") === null || target.getAttribute("aria-expanded") === "true") return;
    void nextTick(() => endSession(true));
}

let brandPress: {readonly x: number; readonly y: number} | null = null;

function onBrandPointerdown(event: PointerEvent): void {
    brandPress = {x: event.clientX, y: event.clientY};
}

function onBrandClick(event: MouseEvent): void {
    const press = brandPress;
    brandPress = null;
    // 键盘触发的 click 没有按下记录（detail 为 0）：照常执行。
    if (press !== null && event.detail > 0 && Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP) return;
    emit("back-to-shelf");
}

onMounted(() => {
    window.addEventListener("keydown", onKeydown, true);
    window.addEventListener("keyup", onKeyup, true);
    document.addEventListener("focusin", onFocusIn, true);
});
onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKeydown, true);
    window.removeEventListener("keyup", onKeyup, true);
    document.removeEventListener("focusin", onFocusIn, true);
    if (pendingTimer !== null) clearTimeout(pendingTimer);
});
</script>

<template>
    <header
        ref="root"
        class="workbench-titlebar"
        :class="{'workbench-titlebar--scene': isSceneMode}"
        :aria-label="text('titlebar.label')"
        data-workbench-titlebar
        data-desktop-titlebar
        :data-workbench-mode="mode ?? 'ide'"
        :data-titlebar-level="level"
        :data-titlebar-native-editing="nativeEditing ? '' : undefined"
        @keydown="onRootKeydown"
    >
        <WorkbenchSceneBar
            v-if="isSceneMode"
            :width="width"
            :project="project === null ? null : (book?.title ?? project)"
            :book="book"
            :scenes="scenes ?? []"
            :active-scene-id="activeSceneId"
            :actions="sceneActions ?? []"
            :leading="leadingItems"
            :appearance="appearance ?? 'light'"
            :bot-waiting="botWaiting === true"
            :menu-items="fullMenuItems"
            :settings="settings ?? null"
            :account="account ?? null"
            @select-menu="select"
            @open-book="emit('open-book')"
            @open-project="emit('open-project')"
            @menu-open="(open) => { dropdownOpen = open; }"
            @select-scene="(id) => emit('select-scene', id)"
            @set-mode="(next) => emit('set-mode', next)"
            @run-action="(id) => emit('run-scene-action', id)"
            @run-item="(id) => emit('run-item', id)"
            @toggle-appearance="emit('set-appearance', appearance === 'dark' ? 'light' : 'dark')"
            @toggle-settings="emit('toggle-settings')"
            @focus-waiting-bot="emit('focus-waiting-bot')"
        />
        <template v-else>
            <div class="workbench-titlebar__start">
                <div class="workbench-titlebar__group" data-desktop-nodrag>
                    <!--
                        标志：有“回到书架”命令时是回书架的按钮，否则只是图案。两种都包在同一个盒子里，内边距等于原来标志的左右外边距之和，
                        盒子宽度与测量层量的一样，让位的切换点不变。
                    -->
                    <component
                        :is="shelf == null ? 'span' : 'button'"
                        class="workbench-titlebar__brand-box"
                        :class="[showLockup ? 'workbench-titlebar__brand-box--lockup' : 'workbench-titlebar__brand-box--mark', shelf == null ? '' : 'workbench-titlebar__brand-button nb-ui-focus-ring']"
                        v-bind="shelf == null ? {} : {type: 'button', 'aria-label': shelf, title: shelf}"
                        data-titlebar-brand
                        @pointerdown="shelf == null ? undefined : onBrandPointerdown($event)"
                        @click="shelf == null ? undefined : onBrandClick($event)"
                    >
                        <NeuroBookLockup v-if="showLockup" class="workbench-titlebar__brand" />
                        <NeuroBookMark v-else class="workbench-titlebar__mark" />
                    </component>
                    <TitlebarBookButton
                        v-if="project !== null"
                        :title="book?.title ?? project"
                        :color="book?.color ?? null"
                        :open="book?.open === true"
                        :out="book?.out === true"
                        :compact="!showProjectName"
                        data-titlebar-project
                        @press="emit('open-book')"
                    />
                    <Button v-else variant="ghost" size="sm" class="workbench-titlebar__button" :title="text('titlebar.openProject')" :aria-label="text('titlebar.openProject')" data-titlebar-project @click="emit('open-project')">
                        <span class="i-lucide-book-open workbench-titlebar__project-icon h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
                        <span v-if="showProjectName">{{ text('titlebar.openProject') }}</span>
                    </Button>
                    <span class="workbench-titlebar__divider" aria-hidden="true"></span>
                    <Menubar v-if="showMenubar" v-model="menubarOpen" :menus="menubar" size="sm" variant="flat" class="workbench-titlebar__menubar" data-titlebar-menu-entry @select="(item) => select(item.id)" />
                    <DropdownMenu v-else :items="showLayout ? compactItems : fullMenuItems" align="start" @select="select" @update:open="(open: boolean) => { dropdownOpen = open; }">
                        <IconButton size="sm" icon-class="i-lucide-menu" :aria-label="text('titlebar.menuButton')" :title="text('titlebar.menuButton')" class="workbench-titlebar__button" data-titlebar-menu-entry />
                    </DropdownMenu>
                </div>
            </div>

            <div class="workbench-titlebar__center" data-desktop-nodrag>
                <Button
                    variant="secondary"
                    size="sm"
                    class="workbench-titlebar__search"
                    :aria-label="searchShortcut === null ? text('titlebar.search') : text('titlebar.searchWithShortcut', {shortcut: searchShortcut})"
                    data-titlebar-search
                    @click="emit('search')"
                >
                    <span class="i-lucide-search h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
                    <span class="workbench-titlebar__search-label">{{ text('titlebar.search') }}</span>
                    <kbd v-if="showShortcut && searchShortcut !== null" class="workbench-titlebar__kbd">{{ searchShortcut }}</kbd>
                </Button>
            </div>

            <div class="workbench-titlebar__end">
                <div class="workbench-titlebar__group" data-desktop-nodrag>
                    <button
                        v-if="props.botWaiting"
                        type="button"
                        class="workbench-titlebar__waiting-dot nb-ui-focus-ring"
                        :aria-label="text('titlebar.botWaiting')"
                        :title="text('titlebar.botWaiting')"
                        data-titlebar-bot-waiting
                        @click="emit('focus-waiting-bot')"
                    >
                        <span class="workbench-titlebar__waiting-pip" aria-hidden="true"></span>
                    </button>
                    <template v-if="showLayout">
                        <IconButton
                            v-for="part in PARTS"
                            :key="part"
                            size="sm"
                            :icon-class="PART_ICONS[part]"
                            :aria-label="text(TOGGLE_KEYS[part])"
                            :title="text(TOGGLE_KEYS[part])"
                            :aria-pressed="layout[part].pressed"
                            :disabled="layout[part].disabled"
                            class="workbench-titlebar__layout"
                            :data-titlebar-layout="part"
                            @click="emit('toggle-part', part)"
                        />
                    </template>

                    <WorkbenchItemStrip v-if="trailingItems.length > 0" class="workbench-titlebar__items" :entries="trailingItems" :item-height="28" align="end" @run="(id) => emit('run-item', id)" />

                    <!-- 场景 | IDE 双维切换：与场景模式同位，排在布局/条目与明暗/齿轮之间 -->
                    <template v-if="hasModeSwitch">
                        <span v-if="!compactModeSwitch && (showLayout || trailingItems.length > 0 || props.botWaiting)" class="workbench-titlebar__divider" aria-hidden="true"></span>
                        <Button
                            v-if="compactModeSwitch"
                            variant="secondary"
                            size="sm"
                            class="workbench-titlebar__mode-compact"
                            :aria-label="text('titlebar.modes.switchToScene')"
                            :title="text('titlebar.modes.switchToScene')"
                            data-titlebar-mode-switch
                            @click="emit('set-mode', 'scene')"
                        >
                            <span>{{ text('titlebar.modes.scene') }}</span>
                        </Button>
                        <ViewSwitch
                            v-else
                            class="workbench-titlebar__mode-control"
                            size="sm"
                            focus-ring="inset"
                            item-class="h-[28px] px-[10px] rounded-[var(--radius-button-md)] text-[length:13px]"
                            :aria-label="text('titlebar.modes.label')"
                            :model-value="mode ?? 'ide'"
                            :options="modeOptions"
                            data-titlebar-mode-switch
                            @update:model-value="onModeModelUpdate"
                        />
                    </template>

                    <template v-if="showAppearance || settings != null || account != null">
                        <span v-if="!compactModeSwitch && (hasModeSwitch || showLayout || trailingItems.length > 0 || props.botWaiting)" class="workbench-titlebar__divider" aria-hidden="true"></span>
                        <span class="workbench-titlebar__tools">
                            <IconButton v-if="showAppearance" size="sm" :icon-class="appearance === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" :aria-label="appearanceTitle" :title="appearanceTitle" class="workbench-titlebar__tool" data-titlebar-appearance @click="emit('set-appearance', appearance === 'dark' ? 'light' : 'dark')" />
                            <IconButton v-if="settings != null" size="sm" icon-class="i-lucide-settings" :aria-label="text('titlebar.appSettings')" :title="settingsTitle" :aria-pressed="settings.open" class="workbench-titlebar__tool nbook-toggle" data-titlebar-settings v-bind="nbTarget('workbench.titlebar', 'settings')" @click="emit('toggle-settings')" />
                            <span v-if="account != null" class="workbench-titlebar__account" data-titlebar-account>
                                <component :is="account" placement="titlebar" />
                            </span>
                        </span>
                    </template>
                </div>
            </div>
        </template>

        <!--
            测量层：各部件在各种样子下的宽度（逐级让位按它算），不可见、不占位、不进无障碍树与 Tab 顺序。复本只复刻样子：不带角色、
            id 与真元素的类名（样式由下面的选择器套上），按类名、角色或文字找真元素的地方不会碰到它。
        -->
        <div ref="measureEl" class="workbench-titlebar__measure" aria-hidden="true" inert>
            <NeuroBookLockup class="workbench-titlebar__measure-lockup" data-measure="lockup" />
            <NeuroBookMark class="workbench-titlebar__measure-mark" data-measure="mark" />
            <template v-if="project !== null">
                <TitlebarBookButton :title="book?.title ?? project" :color="null" data-measure="project" />
                <TitlebarBookButton :title="book?.title ?? project" :color="null" compact data-measure="project-icon" />
            </template>
            <template v-else>
                <Button variant="ghost" size="sm" class="workbench-titlebar__button" data-measure="project"><span class="i-lucide-book-open h-3.5 w-3.5 shrink-0"></span><span>{{ text('titlebar.openProject') }}</span></Button>
                <Button variant="ghost" size="sm" class="workbench-titlebar__button" data-measure="project-icon"><span class="i-lucide-book-open h-3.5 w-3.5 shrink-0"></span></Button>
            </template>
            <span class="workbench-titlebar__measure-divider" data-measure="divider"></span>
            <!-- 菜单栏的复本：与 nb-ui Menubar 的 sm、flat 触发器同样的间距与内边距，字号与字重同下面的 `.workbench-titlebar__menubar`；那边改了这里要跟着改。 -->
            <span class="inline-flex items-center gap-0.5" data-measure="menubar">
                <span v-for="group in menubar" :key="group.id" class="px-2 py-0.5">{{ group.label }}</span>
            </span>
            <IconButton size="sm" icon-class="i-lucide-menu" aria-label="" class="workbench-titlebar__button" data-measure="menu-icon" />
            <kbd class="workbench-titlebar__kbd" data-measure="shortcut">{{ searchShortcut }}</kbd>
            <span class="workbench-titlebar__measure-group" data-measure="layout"><IconButton v-for="part in PARTS" :key="part" size="sm" :icon-class="PART_ICONS[part]" aria-label="" /></span>
            <span v-if="appearance !== undefined" class="workbench-titlebar__measure-group" data-measure="tools"><IconButton size="sm" icon-class="i-lucide-moon" aria-label="" class="workbench-titlebar__tool" /></span>
            <span v-if="settings != null || account != null" class="workbench-titlebar__measure-group" data-measure="settings">
                <span class="workbench-titlebar__measure-divider"></span>
                <IconButton v-if="settings != null" size="sm" icon-class="i-lucide-settings" aria-label="" class="workbench-titlebar__tool" />
                <span v-if="account != null" class="workbench-titlebar__measure-avatar"></span>
            </span>
            <span v-if="hasModeSwitch" class="workbench-titlebar__measure-group" data-measure="mode-switch">
                <span class="workbench-titlebar__measure-divider"></span>
                <ViewSwitch class="workbench-titlebar__mode-control" size="sm" item-class="h-[28px] px-[10px] rounded-[var(--radius-button-md)] text-[length:13px]" :model-value="mode ?? 'ide'" :options="modeOptions" />
            </span>
        </div>
    </header>
</template>

<style scoped>
.workbench-titlebar {
    display: grid;
    /*
     * 左右两栏等分，搜索才在整条标题栏的正中；左组（标志、项目、菜单）放不进一半时左栏按内容撑开，搜索往右让。
     * 两边都不让挤掉：左右栏最小取内容宽（项目名有上限、会截断，条目区有上限、多的收进“更多”），空间不够时收窄的是
     * 中间的搜索，最宽 360px、最窄 120px；再不够就按 `level` 逐级收起两侧的项（外壳四输出 30）。
     */
    position: relative;
    grid-template-columns: minmax(max-content, 1fr) minmax(120px, 360px) minmax(max-content, 1fr);
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    height: 44px;
    min-width: 0;
    /* 两端与岛的外沿对齐；左边的标志再往里 5px（`__start`），和状态栏的第一个字同一条竖线。 */
    padding-inline: 8px;
    /* 卡片外壳里标题栏落在窗体底上、不画底线（ui/workbench-shell.md 输出 38）：两者都是主题变量，缺省是平铺的样子。 */
    background: var(--shell-chrome-surface, var(--bg-panel));
    border-bottom: var(--border-w) solid var(--shell-chrome-line, var(--divider));
    /* 与底线等高：剩下 42px，28、32 高的控件都落在整像素上。 */
    padding-top: var(--border-w);
    color: var(--shell-chrome-text, var(--text-main));
    font-size: var(--text-sm);
    user-select: none;
}

/* `__group` 是左右两栏里实际装控件的盒子：桌面窗口里整组划一个不可拖动的矩形，栏里剩下的空白照常拖动。 */
.workbench-titlebar__start,
.workbench-titlebar__end,
.workbench-titlebar__group,
.workbench-titlebar__measure-group {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
}

/*
 * 桌面窗口没有系统标题栏时，窗口按钮固定在右上角，右栏末尾给它们留位（变量由宿主在 `<html>` 上给，普通浏览器里是 0）。
 * 留在右栏里而不是标题栏的内边距上：三栏仍然左右等分，两侧够宽时搜索仍在窗口正中。
 */
.workbench-titlebar__end {
    justify-content: flex-end;
    padding-inline-end: var(--nb-window-controls-width, 0px);
}

/* macOS 的红绿灯在窗口左上角，左栏开头给它们留位（变量由宿主在 `<html>` 上给，其它平台是 0）；同样留在栏里，搜索仍在窗口正中。 */
.workbench-titlebar__start {
    padding-inline-start: max(5px, var(--nb-window-controls-start, 0px));
}

.workbench-titlebar__center {
    display: flex;
    justify-content: center;
    min-width: 0;
}

/*
 * 横排标志（标志 + 字标，墨色跟随文字色）；放不下时先换成单独的图形标志。测量层的复本按外边距量：真元素包在 brand-box 里，
 * 盒子的左右内边距之和等于复本的左右外边距之和，两边宽度相同。
 */
.workbench-titlebar__brand,
.workbench-titlebar__measure-lockup {
    flex: 0 0 auto;
    height: 17px;
}

/*
 * 字标的基线比同一行的菜单、项目名文字低约 2px（Windows 上实测：字标底在 25px，文字的基线在 23px 上下）：往上提 1px，
 * 图形仍在 26px 的悬停面里、基本居中。只提图形、不动悬停面，面与邻居的按钮同高。测量层的复本只量宽度，不用提。
 */
.workbench-titlebar__brand {
    position: relative;
    top: -1px;
}

.workbench-titlebar__measure-lockup {
    margin-inline: var(--space-1) var(--space-2);
}

.workbench-titlebar__mark,
.workbench-titlebar__measure-mark {
    flex: 0 0 auto;
    height: 18px;
}

.workbench-titlebar__measure-mark {
    margin-inline: var(--space-1);
}

/* 高度与标题栏里的 IconButton（sm）相同，都取 --control-h-sm：悬停面与邻居一样高。 */
.workbench-titlebar__brand-box {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    height: var(--control-h-sm);
    color: inherit;
}

.workbench-titlebar__brand-box--lockup {
    padding-inline: calc((var(--space-1) + var(--space-2)) / 2);
}

.workbench-titlebar__brand-box--mark {
    padding-inline: var(--space-1);
}

/* 与标题栏里别的按钮同向的反馈（nb-ui IconButton default 的悬停与按下底色），不改标志的墨色。 */
.workbench-titlebar__brand-button {
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.workbench-titlebar__brand-button:hover {
    background: color-mix(in srgb, var(--text-main) 15%, transparent);
}

.workbench-titlebar__brand-button:active {
    background: color-mix(in srgb, var(--text-main) 24%, transparent);
}

@media (forced-colors: active) {
    .workbench-titlebar__brand-button:hover,
    .workbench-titlebar__brand-button:active {
        background: Highlight;
        color: HighlightText;
    }
}

/* 项目切换与菜单之间的短分隔。 */
.workbench-titlebar__divider,
.workbench-titlebar__measure-divider {
    flex: 0 0 auto;
    width: var(--border-w);
    height: 16px;
    margin-inline: var(--space-1);
    background: var(--border-strong);
    opacity: 0.6;
}

.workbench-titlebar__project-icon {
    color: var(--shell-chrome-text-muted, var(--text-muted));
}

.workbench-titlebar__button {
    flex: 0 0 auto;
    height: 28px;
    gap: var(--space-1);
    font-size: inherit;
}

.workbench-titlebar__search {
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
    height: 28px;
    justify-content: flex-start;
    border-radius: var(--radius-button-md);
    background: var(--workbench-wash-hover);
    border-color: transparent;
    box-shadow: none;
    color: var(--shell-chrome-text-muted, var(--text-secondary));
    font-size: inherit;
    font-weight: var(--weight-normal);
}

.workbench-titlebar__search:hover {
    background: var(--workbench-wash-selected);
    border-color: transparent;
    color: var(--text-main);
}

.workbench-titlebar__menubar :deep([role="menuitem"]) {
    color: inherit;
    font-size: inherit;
    font-weight: inherit;
}

.workbench-titlebar__menubar :deep([role="menuitem"]:is(:hover, [data-state="open"])) {
    color: var(--text-main);
}

.workbench-titlebar__search-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-titlebar__kbd {
    flex: 0 0 auto;
    color: var(--shell-chrome-text-muted, var(--text-muted));
    font-family: var(--font-ui);
    font-size: var(--text-xs);
}

/* 明暗、设置与（IDE 活动栏隐藏时回退上来的）账号头像：同场景顶栏的那一组。 */
.workbench-titlebar__tools {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    --account-avatar-cutout: var(--shell-ground, var(--bg-panel));
}

.workbench-titlebar__account {
    display: inline-flex;
    flex: none;
    align-items: center;
    margin-inline-start: 4px;
}

.workbench-titlebar__measure-avatar {
    flex: none;
    width: 28px;
    height: 28px;
    margin-inline-start: 4px;
}

.workbench-titlebar__tool {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-button-md);
    color: inherit;
    font-size: 10.4px;
}

/*
 * 布局按钮：开着时图标里对应的那一格涂实，不铺底色（几块并排的灰底比旁边的模式切换还重，输出 50）。图标是 16px 的 lucide `panel-*`，
 * 涂实的一格叠在它上面，尺寸按图标的 24 格坐标换算：外框从 3 到 21，分隔在 9 与 15。
 */
.workbench-titlebar__layout {
    position: relative;
    color: inherit;
}

.workbench-titlebar__layout[aria-pressed="true"] {
    color: var(--text-main);
}

.workbench-titlebar__layout::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border-radius: 1.5px;
    background: currentColor;
    clip-path: var(--workbench-layout-cell);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-base) ease-out;
}

.workbench-titlebar__layout[aria-pressed="true"]::after {
    opacity: 1;
}

.workbench-titlebar__layout[data-titlebar-layout="sidebar"] {
    --workbench-layout-cell: inset(0 8px 0 0);
}

.workbench-titlebar__layout[data-titlebar-layout="panel"] {
    --workbench-layout-cell: inset(8px 0 0 0);
}

.workbench-titlebar__layout[data-titlebar-layout="auxiliarybar"] {
    --workbench-layout-cell: inset(0 0 0 8px);
}

.workbench-titlebar--scene {
    /* 两侧宽够时等分剩下的，中间场景条在窗口正中、换场景 0px 挪位；右段超出一半（极窄屏或桌面窗口按钮占宽）时按 max-content 保住头像与设置不被裁切或叠字。 */
    grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
}

/* 与场景顶栏的那一枚同一个样子（`scene-bar__modes`）：换模式时它不变形。 */
.workbench-titlebar__mode-control {
    flex: 0 0 auto;
}

.workbench-titlebar__mode-compact {
    flex: 0 0 auto;
    height: 28px;
    padding-inline: var(--space-2);
    border-radius: var(--radius-button-md);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.workbench-titlebar__items {
    flex: 0 1 auto;
    max-width: 320px;
}

.workbench-titlebar__waiting-dot {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.workbench-titlebar__waiting-dot:hover {
    background: var(--workbench-wash-hover);
}

.workbench-titlebar__waiting-pip {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 18%, transparent);
}

/* 测量层：叠在标题栏下面，不可见、不接指针、不撑高度；子元素按内容宽度排开，量得出各自的宽度。 */
.workbench-titlebar__measure {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
    white-space: nowrap;
}
</style>
