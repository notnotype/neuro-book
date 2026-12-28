<script setup lang="ts">
/** 场景模式的顶栏三段（同名 .md）：折展、作品与故事线｜五景｜场景动作、明暗与“场景 | IDE”；画在 `WorkbenchTitleBar` 里，只发事件。 */
import {Button, DropdownMenu, IconButton, SegmentedControl} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SegmentedControlOption} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {WorkbenchMode} from "../../shared/scenes";
import {useWorkbenchText} from "../text";
import type {StripEntry} from "../items/registry";
import type {ShownSceneAction} from "../titlebar/titlebar-source";
import {ITEM_PREFIX, SCENE_ACTION_PREFIX, sceneBarTier} from "../titlebar/scene-bar";
import type {SceneBarTier} from "../titlebar/scene-bar";

export interface SceneBarScene {
    readonly id: string;
    readonly title: string;
    readonly icon: string;
    readonly description?: string;
}

defineOptions({name: "WorkbenchSceneBar"});

const props = defineProps<{
    /** 标题栏此刻的宽；0 是还没量到，按宽屏画。 */
    width: number;
    project: string | null;
    scenes: ReadonlyArray<SceneBarScene>;
    activeSceneId: string | undefined;
    /** 左岛的显隐；这个场景没有左岛时为 null，按钮留在原位、不可用，换场景时作品名不左右跳。 */
    sidebar: {readonly open: boolean; readonly disabled: boolean} | null;
    /** 当前场景声明的动作，外壳已算好按下态、计数与可用性。 */
    actions: ReadonlyArray<ShownSceneAction>;
    /** 作品名右边的条目（`workbench.titlebar-items` 里 `alignment: "left"` 的），画成胶囊。 */
    leading: ReadonlyArray<StripEntry>;
    appearance: "light" | "dark";
    /** 设置窗口此刻开着没有；没有打开它的命令时为 null，不画。 */
    settings: {readonly open: boolean} | null;
    /** 是否有其它 Bot 正在等你处理：只在为真时于顶栏右端亮一枚安静的状态点（fusion.md 规则 5）。 */
    botWaiting?: boolean;
    /** 作品菜单：打开项目、回到书架与四组应用菜单。 */
    menuItems: DropdownMenuItemData[];
}>();

const emit = defineEmits<{
    /** 选了作品菜单里的一项，或窄屏时收进去的动作、条目（id 带 `SCENE_ACTION_PREFIX`、`ITEM_PREFIX`）。 */
    (event: "select-menu", id: string): void;
    (event: "menu-open", open: boolean): void;
    (event: "select-scene", sceneId: string): void;
    (event: "set-mode", mode: WorkbenchMode): void;
    (event: "toggle-sidebar"): void;
    (event: "run-action", actionId: string): void;
    (event: "run-item", itemId: string): void;
    (event: "toggle-appearance"): void;
    (event: "toggle-settings"): void;
    (event: "focus-waiting-bot"): void;
}>();

/** 横向最多摆几个场景，多的进“更多场景”。 */
const MAX_INLINE: Readonly<Record<SceneBarTier, number>> = {wide: 5, medium: 5, compact: 3, narrow: 0};

const text = useWorkbenchText();
const startEl = ref<HTMLElement | null>(null);
const endEl = ref<HTMLElement | null>(null);
/** 桌面窗口的按钮（或红绿灯）占掉的宽：中间那组居中，一边被占，两边都少这么多。 */
const controls = ref(0);
watch(() => [props.width, startEl.value, endEl.value] as const, ([, start, end]) => {
    if (start === null || end === null) return;
    controls.value = Math.max(Number.parseFloat(getComputedStyle(start).paddingLeft) || 0, Number.parseFloat(getComputedStyle(end).paddingRight) || 0);
}, {flush: "post"});
const tier = computed(() => sceneBarTier(props.width === 0 ? 0 : props.width - 2 * controls.value));

const current = computed(() => props.scenes.find((scene) => scene.id === props.activeSceneId) ?? props.scenes[0] ?? null);
const inline = computed(() => {
    const limit = MAX_INLINE[tier.value];
    if (props.scenes.length <= limit) return props.scenes;
    const head = props.scenes.slice(0, limit);
    const active = current.value;
    return active === null || limit === 0 || head.some((scene) => scene.id === active.id) ? head : [...head.slice(0, limit - 1), active];
});
const sceneOptions = computed<SegmentedControlOption[]>(() => inline.value.map((scene) => ({
    value: scene.id,
    label: scene.title,
    iconClass: scene.icon,
    title: scene.title,
    testId: `scene-${scene.id}`,
})));
const sceneItem = (scene: SceneBarScene, choice: boolean): DropdownMenuItemData => ({
    id: scene.id,
    label: scene.title,
    iconClass: scene.icon,
    ...(choice ? {type: "checkbox" as const, checked: scene.id === current.value?.id} : {}),
    ...(scene.description === undefined ? {} : {title: scene.description}),
});
const overflow = computed(() => props.scenes.filter((scene) => !inline.value.includes(scene)).map((scene) => sceneItem(scene, false)));
const allScenes = computed(() => props.scenes.map((scene) => sceneItem(scene, true)));

const modeOptions = computed<SegmentedControlOption[]>(() => [
    {value: "scene", label: text("titlebar.modes.scene"), title: text("titlebar.modes.sceneTitle"), testId: "mode-scene"},
    {value: "ide", label: text("titlebar.modes.ide"), title: text("titlebar.modes.ideTitle"), testId: "mode-ide"},
]);

/** 条目收进菜单的那几档：一行放不下作品名、胶囊与三段。 */
const showLeading = computed(() => tier.value === "wide" || tier.value === "medium");
const showName = showLeading;
const showActions = computed(() => tier.value !== "narrow");

/** 放不下的胶囊与动作排在作品菜单最前面：它们是这个场景里最常用的，应用菜单在后。 */
const menuItems = computed<DropdownMenuItemData[]>(() => {
    const hidden: DropdownMenuItemData[] = [
        ...(showLeading.value ? [] : props.leading.map((item): DropdownMenuItemData => ({
            id: `${ITEM_PREFIX}${item.id}`,
            label: `${item.title}：${item.text}`,
            disabled: item.command === null || item.disabledReason !== null,
            ...(item.disabledReason === null ? {} : {title: item.disabledReason}),
        }))),
        ...(showActions.value ? [] : props.actions.map((action): DropdownMenuItemData => ({
            id: `${SCENE_ACTION_PREFIX}${action.id}`,
            label: action.badge === null ? action.title : `${action.title} ${String(action.badge)}`,
            disabled: action.disabledReason !== null,
            ...(action.disabledReason === null ? {} : {title: action.disabledReason}),
            ...(action.pressed === null ? {} : {type: "checkbox" as const, checked: action.pressed}),
        }))),
    ];
    return hidden.length === 0 ? props.menuItems : [...hidden, {label: "", id: "scene-bar-sep", separator: true}, ...props.menuItems];
});

const appearanceTitle = computed(() => text(props.appearance === "dark" ? "titlebar.appearance.toLight" : "titlebar.appearance.toDark"));
const actionTitle = (action: ShownSceneAction): string => action.disabledReason ?? (action.badge === null ? action.title : `${action.title} ${String(action.badge)}`);

function onScene(value: unknown): void {
    if (typeof value === "string" && value !== props.activeSceneId) emit("select-scene", value);
}
function onMode(value: unknown): void {
    if (value === "ide") emit("set-mode", value);
}
</script>

<template>
    <div ref="startEl" class="scene-bar__start" :data-scene-tier="tier">
        <div class="scene-bar__group" data-desktop-nodrag>
            <IconButton
                size="sm"
                icon-class="i-lucide-panel-left"
                :aria-label="text('titlebar.toggle.sidebar')"
                :title="sidebar === null ? text('titlebar.noSidebar') : text('titlebar.toggle.sidebar')"
                :aria-pressed="sidebar?.open ?? false"
                :disabled="sidebar === null || sidebar.disabled"
                class="scene-bar__icon nbook-toggle"
                data-titlebar-scene-sidebar
                @click="emit('toggle-sidebar')"
            />
            <!-- 作品菜单也是应用菜单的入口：F10、Alt 聚焦它（`data-titlebar-menu-entry`）。 -->
            <DropdownMenu :items="menuItems" align="start" @select="(id: string) => emit('select-menu', id)" @update:open="(open: boolean) => emit('menu-open', open)">
                <button type="button" class="scene-bar__work nb-ui-focus-ring" :title="project ?? text('titlebar.menuButton')" :aria-label="project === null ? text('titlebar.menuButton') : text('titlebar.projectButton', {name: project})" data-titlebar-project data-titlebar-menu-entry>
                    <span class="scene-bar__emblem" aria-hidden="true"><span class="i-lucide-book-open"></span></span>
                    <span v-if="showName" class="scene-bar__name">{{ project ?? "NeuroBook" }}</span>
                    <span class="scene-bar__chevron i-lucide-chevron-down" aria-hidden="true"></span>
                </button>
            </DropdownMenu>
            <template v-if="showLeading">
                <button
                    v-for="item in leading"
                    :key="item.id"
                    type="button"
                    class="scene-bar__capsule nb-ui-focus-ring"
                    :data-state="item.state"
                    :disabled="item.command === null || item.disabledReason !== null"
                    :title="item.disabledReason ?? item.tooltip ?? item.title"
                    :aria-label="`${item.title}：${item.text}`"
                    :data-titlebar-leading="item.id"
                    @click="emit('run-item', item.id)"
                >
                    <span class="scene-bar__dot" aria-hidden="true"></span>
                    <span class="scene-bar__capsule-text">{{ item.text }}</span>
                </button>
            </template>
        </div>
    </div>

    <div class="scene-bar__center" data-titlebar-scenes data-desktop-nodrag>
        <DropdownMenu v-if="tier === 'narrow' && current !== null" :items="allScenes" align="center" @select="onScene">
            <button type="button" class="scene-bar__scene nb-ui-focus-ring" :aria-label="`${text('titlebar.scenesLabel')}：${current.title}`" data-titlebar-scene-dropdown>
                <span :class="current.icon" class="scene-bar__scene-icon" aria-hidden="true"></span>
                <span>{{ current.title }}</span>
                <span class="scene-bar__chevron i-lucide-chevron-down" aria-hidden="true"></span>
            </button>
        </DropdownMenu>
        <template v-else-if="current !== null">
            <SegmentedControl
                class="scene-bar__scenes"
                size="sm"
                :item-class="`h-[26px] gap-[5px] text-[length:13px] ${tier === 'wide' ? 'px-[11px]' : 'px-[8px]'}`"
                active-item-class="[-webkit-text-stroke:0.35px_currentColor]"
                :aria-label="text('titlebar.scenesLabel')"
                :model-value="current.id"
                :options="sceneOptions"
                data-titlebar-scene-switch
                @update:model-value="onScene"
            >
                <template #option-prefix="{option, selected}">
                    <span :class="[option.iconClass, selected ? 'scene-bar__scene-icon--active' : '']" class="scene-bar__scene-icon" aria-hidden="true"></span>
                </template>
            </SegmentedControl>
            <DropdownMenu v-if="overflow.length > 0" :items="overflow" align="end" @select="onScene">
                <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('titlebar.moreScenes')" :title="text('titlebar.moreScenes')" class="scene-bar__icon" data-titlebar-scenes-more />
            </DropdownMenu>
        </template>
    </div>

    <div ref="endEl" class="scene-bar__end">
        <div class="scene-bar__group" data-desktop-nodrag>
            <button
                v-if="props.botWaiting"
                type="button"
                class="scene-bar__waiting-dot nb-ui-focus-ring"
                :aria-label="text('titlebar.botWaiting')"
                :title="text('titlebar.botWaiting')"
                data-titlebar-bot-waiting
                @click="emit('focus-waiting-bot')"
            >
                <span class="scene-bar__waiting-pip" aria-hidden="true"></span>
            </button>
            <template v-if="showActions">
                <button
                    v-for="action in actions"
                    :key="action.id"
                    type="button"
                    class="scene-bar__action nb-ui-focus-ring nbook-toggle"
                    :class="{'scene-bar__action--icon': tier !== 'wide'}"
                    :aria-label="actionTitle(action)"
                    :title="actionTitle(action)"
                    :aria-pressed="action.pressed ?? undefined"
                    :disabled="action.disabledReason !== null"
                    :data-titlebar-scene-action="action.id"
                    @click="emit('run-action', action.id)"
                >
                    <span :class="action.icon" class="scene-bar__action-icon" aria-hidden="true"></span>
                    <span v-if="tier === 'wide'" class="scene-bar__action-label">{{ action.title }}</span>
                    <span v-if="action.badge !== null" class="scene-bar__badge" data-scene-action-badge aria-hidden="true">{{ action.badge > 99 ? "99+" : action.badge }}</span>
                    <span v-else-if="action.dot" class="scene-bar__reminder" data-scene-action-dot aria-hidden="true"></span>
                </button>
            </template>
            <IconButton size="sm" :icon-class="appearance === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" :aria-label="appearanceTitle" :title="appearanceTitle" class="scene-bar__icon" data-titlebar-appearance @click="emit('toggle-appearance')" />
            <!-- 最窄一档放不下，进作品菜单（那里任何宽度都有）。 -->
            <IconButton v-if="settings !== null && tier !== 'narrow'" size="sm" icon-class="i-lucide-settings" :aria-label="text('titlebar.settings')" :title="text('titlebar.settings')" :aria-pressed="settings.open" class="scene-bar__icon nbook-toggle" data-titlebar-settings @click="emit('toggle-settings')" />
            <button v-if="tier === 'narrow'" type="button" class="scene-bar__ide nb-ui-focus-ring" :aria-label="text('titlebar.modes.switchToIde')" :title="text('titlebar.modes.switchToIde')" data-titlebar-mode-switch @click="emit('set-mode', 'ide')">
                {{ text("titlebar.modes.ide") }}
            </button>
            <SegmentedControl
                v-else
                class="scene-bar__modes"
                size="xs"
                item-class="h-[22px] px-[9px] text-[length:var(--text-xs)]"
                :aria-label="text('titlebar.modes.label')"
                model-value="scene"
                :options="modeOptions"
                data-titlebar-mode-switch
                @update:model-value="onMode"
            />
        </div>
    </div>
</template>

<style scoped>
/* `__group` 装两端的控件：桌面窗口里整组划一个不可拖动的矩形（web/styles.css）。 */
.scene-bar__start,
.scene-bar__end,
.scene-bar__group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

/* 桌面窗口的红绿灯与窗口按钮各占一头，变量由宿主写在 `<html>` 上，浏览器里是 0；留在栏里，中间那组仍在窗口正中。 */
.scene-bar__start {
    padding-inline-start: var(--nb-window-controls-start, 0px);
}

.scene-bar__end {
    justify-content: flex-end;
    padding-inline-end: var(--nb-window-controls-width, 0px);
}

/* 放不下时向左溢出（朝中间），不压到窗口按钮下面。 */
.scene-bar__end > .scene-bar__group {
    justify-content: flex-end;
}

.scene-bar__center {
    display: flex;
    gap: 2px;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.scene-bar__icon {
    flex: none;
    width: 28px;
    height: 28px;
}

.scene-bar__work,
.scene-bar__action,
.scene-bar__scene,
.scene-bar__ide,
.scene-bar__capsule {
    display: inline-flex;
    align-items: center;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

:is(.scene-bar__work, .scene-bar__action, .scene-bar__scene, .scene-bar__ide):hover:not(:disabled) {
    background: var(--workbench-wash-hover);
    color: var(--text-main);
}

:is(.scene-bar__work, .scene-bar__scene)[data-state="open"] {
    background: var(--workbench-wash-selected);
    color: var(--text-main);
}

:is(.scene-bar__action, .scene-bar__capsule):disabled {
    cursor: default;
    opacity: 0.45;
}

/* 作品名先让：胶囊与折展保住，名字截断、悬停看全文。 */
.scene-bar__work {
    flex: 0 1 auto;
    gap: 6px;
    min-width: 0;
    max-width: 220px;
    padding: 0 8px 0 6px;
    color: var(--text-main);
    font-size: 13.5px;
    font-weight: var(--weight-strong);
}

.scene-bar__emblem {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    background: var(--accent-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 32%, transparent);
    color: var(--accent-text);
    font-size: 12px;
}

.scene-bar__name,
.scene-bar__capsule-text,
.scene-bar__action-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.scene-bar__chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

[data-state="open"] > .scene-bar__chevron {
    transform: rotate(180deg);
}

.scene-bar__capsule {
    flex: 0 1 auto;
    gap: 6px;
    min-width: 44px;
    max-width: 160px;
    height: 26px;
    padding: 0 9px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--panel-surface) 58%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--border-color) 70%, transparent);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.scene-bar__capsule:hover:not(:disabled) {
    background: var(--panel-surface);
    color: var(--text-main);
}

.scene-bar__dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.scene-bar__capsule[data-state="warning"] {
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 34%, transparent);
    color: var(--text-main);
}

.scene-bar__capsule[data-state="warning"] > .scene-bar__dot {
    background: var(--status-warning);
}

.scene-bar__scene-icon {
    flex: none;
    width: 13px;
    height: 13px;
    opacity: 0.78;
    transition:
        color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.scene-bar__scene-icon--active,
.scene-bar__scene > .scene-bar__scene-icon {
    color: var(--accent-text);
    opacity: 1;
}

.scene-bar__scene {
    gap: 5px;
    height: 32px;
    padding: 0 11px;
    border-radius: var(--radius-control);
    background: var(--workbench-wash-hover);
    color: var(--text-main);
    font-size: 13px;
    font-weight: var(--weight-strong);
}

/* 小一号的槽：圆角跟着收一档，里面的纸由 SegmentedControl 从槽推出。 */
.scene-bar__modes {
    --radius-control: var(--radius-button-sm);
    flex: none;
}

.scene-bar__ide {
    flex: none;
    padding: 0 9px;
    background: var(--workbench-wash-hover);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.scene-bar__action {
    position: relative;
    flex: 0 1 auto;
    gap: 5px;
    min-width: 28px;
    padding: 0 10px;
    font-size: 12.5px;
    font-weight: var(--weight-medium);
}

.scene-bar__action--icon {
    flex: none;
    justify-content: center;
    padding: 0 7px;
}

.scene-bar__action-icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.scene-bar__badge {
    flex: none;
    min-width: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 18%, transparent);
    color: var(--text-main);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: center;
}

.scene-bar__reminder {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
}

/* 顶栏唯一状态点：别的 Bot 等你处理时亮起，不写名字、不闪动（fusion.md 规则 5）。 */
.scene-bar__waiting-dot {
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

.scene-bar__waiting-dot:hover {
    background: var(--workbench-wash-hover);
}

.scene-bar__waiting-pip {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 18%, transparent);
}

@media (prefers-reduced-motion: reduce) {
    .scene-bar__work,
    .scene-bar__action,
    .scene-bar__scene,
    .scene-bar__ide,
    .scene-bar__capsule,
    .scene-bar__chevron,
    .scene-bar__dot,
    .scene-bar__scene-icon {
        transition: none;
    }
}

</style>
