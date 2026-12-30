<script setup lang="ts">
/**
 * 场景模式的顶栏三段（同名 .md，w00076 t16 方案 A）：
 * 作品与前置条目｜无底槽浮纸场景条（宽够全展含扮演，不够整收下拉）｜场景动作、明暗与无底槽「场景 / IDE」。
 * 侧栏收起钮下沉到左岛头右端（收起后在主区左上角露出轻盈展开钮），设置齿轮移出顶栏右段（保留作品菜单、左栏底与快捷键）；
 * 本组件画在 `WorkbenchTitleBar` 的三栏网格里，只发事件。
 */
import {DropdownMenu, IconButton, ViewSwitch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, ViewSwitchOption} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {WorkbenchMode} from "../../shared/scenes";
import {useWorkbenchText} from "../text";
import type {StripEntry} from "../items/registry";
import type {ShownSceneAction} from "../titlebar/titlebar-source";
import {ITEM_PREFIX, SCENE_ACTION_PREFIX, sceneBarTier, scenesFitInline} from "../titlebar/scene-bar";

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
    /** 当前场景声明的动作，外壳已算好按下态、计数与可用性。 */
    actions: ReadonlyArray<ShownSceneAction>;
    /** 作品名右边的条目（`workbench.titlebar-items` 里 `alignment: "left"` 的），如故事线「按章节自动」。 */
    leading: ReadonlyArray<StripEntry>;
    appearance: "light" | "dark";
    /** 是否有其它 Bot 正在等你处理：只在为真时于顶栏右端亮一枚安静的状态点（fusion.md 规则 5）。 */
    botWaiting?: boolean;
    /** 作品菜单：打开项目、回到书架、设置与四组应用菜单。 */
    menuItems: DropdownMenuItemData[];
}>();

const emit = defineEmits<{
    /** 选了作品菜单里的一项，或窄屏时收进去的动作、条目（id 带 `SCENE_ACTION_PREFIX`、`ITEM_PREFIX`）。 */
    (event: "select-menu", id: string): void;
    (event: "menu-open", open: boolean): void;
    (event: "select-scene", sceneId: string): void;
    (event: "set-mode", mode: WorkbenchMode): void;
    (event: "run-action", actionId: string): void;
    (event: "run-item", itemId: string): void;
    (event: "toggle-appearance"): void;
    (event: "focus-waiting-bot"): void;
}>();

const text = useWorkbenchText();
const startEl = ref<HTMLElement | null>(null);
const endEl = ref<HTMLElement | null>(null);
/** 桌面窗口的按钮（或红绿灯）占掉的宽：中间那组居中，一边被占，两边都少这么多。 */
const controls = ref(0);
watch(() => [props.width, startEl.value, endEl.value] as const, ([, start, end]) => {
    if (start === null || end === null) return;
    controls.value = Math.max(Number.parseFloat(getComputedStyle(start).paddingLeft) || 0, Number.parseFloat(getComputedStyle(end).paddingRight) || 0);
}, {flush: "post"});

const effectiveWidth = computed(() => (props.width === 0 ? 0 : Math.max(0, props.width - 2 * controls.value)));
const tier = computed(() => sceneBarTier(effectiveWidth.value, props.actions.length));
const inlineScenes = computed(() => scenesFitInline(effectiveWidth.value, props.scenes.length));

const current = computed(() => props.scenes.find((scene) => scene.id === props.activeSceneId) ?? props.scenes[0] ?? null);
const sceneOptions = computed<ViewSwitchOption[]>(() => props.scenes.map((scene) => ({
    value: scene.id,
    label: scene.title,
    iconClass: scene.icon,
    title: scene.title,
    testId: `scene-${scene.id}`,
})));
const allScenes = computed<DropdownMenuItemData[]>(() => props.scenes.map((scene) => ({
    id: scene.id,
    label: scene.title,
    iconClass: scene.icon,
    type: "checkbox" as const,
    checked: scene.id === current.value?.id,
    ...(scene.description === undefined ? {} : {title: scene.description}),
})));

const modeOptions = computed<ViewSwitchOption[]>(() => [
    {value: "scene", label: text("titlebar.modes.scene"), title: text("titlebar.modes.sceneTitle"), testId: "mode-scene"},
    {value: "ide", label: text("titlebar.modes.ide"), title: text("titlebar.modes.ideTitle"), testId: "mode-ide"},
]);

/** 最窄一档（< 720px）才把作品名、前置条目与动作收进作品菜单；`compact`（720–1019px）因场景条已收为下拉，两侧空间充裕仍保留作品名与前置条目。 */
const showLeading = computed(() => tier.value !== "narrow");
const showName = showLeading;
const showActions = computed(() => tier.value !== "narrow");

/** 放不下的前置条目与动作排在作品菜单最前面：它们是这个场景里最常用的，应用菜单在后。 */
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
            <!-- 作品菜单也是应用菜单的入口：F10、Alt 聚焦它（`data-titlebar-menu-entry`）。左上角干净留给作品名，不再被侧栏开关挤占。 -->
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
        <ViewSwitch
            v-if="inlineScenes && current !== null"
            class="scene-bar__scenes"
            size="sm"
            focus-ring="inset"
            :item-class="`h-[28px] gap-[5px] rounded-[var(--radius-button-md)] text-[length:13px] ${tier === 'wide' ? 'px-[10px]' : 'px-[8px]'}`"
            :aria-label="text('titlebar.scenesLabel')"
            :model-value="current.id"
            :options="sceneOptions"
            data-titlebar-scene-switch
            @update:model-value="onScene"
        >
            <template #option-prefix="{option, selected}">
                <span :class="[option.iconClass, selected ? 'scene-bar__scene-icon--active' : '']" class="scene-bar__scene-icon" aria-hidden="true"></span>
            </template>
        </ViewSwitch>
        <DropdownMenu v-else-if="current !== null" :items="allScenes" align="center" @select="onScene">
            <button type="button" class="scene-bar__scene nb-ui-plate nb-ui-focus-ring" :aria-label="`${text('titlebar.scenesLabel')}：${current.title}`" data-titlebar-scene-dropdown>
                <span :class="current.icon" class="scene-bar__scene-icon" aria-hidden="true"></span>
                <span class="scene-bar__scene-label">{{ current.title }}</span>
                <span class="scene-bar__chevron i-lucide-chevron-down" aria-hidden="true"></span>
            </button>
        </DropdownMenu>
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
            <button v-if="tier === 'narrow'" type="button" class="scene-bar__ide nb-ui-focus-ring" :aria-label="text('titlebar.modes.switchToIde')" :title="text('titlebar.modes.switchToIde')" data-titlebar-mode-switch @click="emit('set-mode', 'ide')">
                {{ text("titlebar.modes.ide") }}
            </button>
            <ViewSwitch
                v-else
                class="scene-bar__modes"
                size="sm"
                focus-ring="inset"
                item-class="h-[28px] px-[9px] rounded-[var(--radius-button-md)] text-[length:var(--text-xs)]"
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
    border-radius: var(--radius-button-md);
}

.scene-bar__work,
.scene-bar__action,
.scene-bar__ide,
.scene-bar__capsule {
    display: inline-flex;
    align-items: center;
    height: 28px;
    border: 0;
    border-radius: var(--radius-button-md);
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

:is(.scene-bar__work, .scene-bar__action, .scene-bar__ide):hover:not(:disabled) {
    background: var(--workbench-wash-hover);
    color: var(--text-main);
}

.scene-bar__work[data-state="open"] {
    background: var(--workbench-wash-selected);
    color: var(--text-main);
}

:is(.scene-bar__action, .scene-bar__capsule):disabled {
    cursor: default;
    opacity: 0.45;
}

/* 作品名先让：前置条目保住，名字截断、悬停看全文。 */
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

/* 前置条目（如故事线「按章节自动」）：与顶栏同排按钮统一 28px 高度与 8px 圆角（--radius-button-md），不再画 999px 过圆胶囊。 */
.scene-bar__capsule {
    flex: 0 1 auto;
    gap: 6px;
    min-width: 44px;
    max-width: 160px;
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-button-md);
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

.scene-bar__scenes {
    flex: none;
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
    color: var(--accent-main);
    opacity: 1;
}

/* 宽度不足以平铺全部场景时整体收敛为单个「当前场景 ▾」浮纸下拉选择器，固定最小宽防切换不同场景名时居中跳动；外观交由 `.nb-ui-plate` 统一管理。 */
.scene-bar__scene {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 96px;
    height: 28px;
    padding: 0 10px;
    border-width: var(--border-w);
    border-style: solid;
    border-radius: var(--radius-button-md);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: var(--weight-strong);
    white-space: nowrap;
    cursor: pointer;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.scene-bar__scene-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.scene-bar__modes {
    flex: none;
}

.scene-bar__ide {
    flex: none;
    padding: 0 10px;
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
    border-radius: var(--radius-button-md);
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
