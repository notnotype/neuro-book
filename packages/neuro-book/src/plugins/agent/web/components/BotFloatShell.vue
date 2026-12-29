<script setup lang="ts">
/**
 * 对话视图独立浮窗态的 QQ 式双栏暖纸外壳（同名 .md）：
 * - 宽窗（≥ 640px）：左侧 236px 常驻搭子与聊天名单（`--bg-sidebar` + 1px 分界线）+ 右侧完整聊天主区（`--panel-surface`）；
 * - 窄窗（< 640px）：自动退回单栏，左上角给出名单抽屉开关（有其他搭子等你处理时亮克制暖橙点），点开以滑出抽屉展示完整名单；
 * - 顶带标 `data-window-drag`，配合工作台浮窗壳或 `FloatingWindow` 拖拽移动与调宽，并支持一键停靠回右栏。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";
import {IconButton, Tooltip} from "@notnotype/nb-ui/components";

defineOptions({name: "BotFloatShell"});

const props = withDefaults(defineProps<{
    /** 为 false 时透传插槽内容、不画双栏外壳，切换停靠/浮窗态时不卸载聊天主区（保留滚动位与焦点）。 */
    active?: boolean;
    narrowBelow?: number;
    sidebarWidth?: number;
    sidebarTitle: string;
    openRosterLabel: string;
    closeRosterLabel: string;
    waitingOthers?: boolean;
    dockable?: boolean;
    dockLabel?: string;
    containerWidth?: number | null;
}>(), {
    active: true,
    narrowBelow: 640,
    sidebarWidth: 236,
    waitingOthers: false,
    dockable: false,
    dockLabel: "",
    containerWidth: null,
});

const emit = defineEmits<{
    (event: "dock"): void;
    (event: "update:narrow", narrow: boolean): void;
}>();

defineSlots<{
    sidebar(): unknown;
    default(): unknown;
}>();

const drawerOpen = defineModel<boolean>("drawerOpen", {default: false});

const rootRef = ref<HTMLElement | null>(null);
const toggleBtnRef = ref<HTMLElement | null>(null);
const measuredWidth = ref<number | null>(null);
const drawerId = useId();

let observer: ResizeObserver | null = null;

function readWidth(): void {
    if (!props.active || props.containerWidth !== null) return;
    const el = rootRef.value;
    if (el === null) return;
    const next = el.getBoundingClientRect().width;
    if (next > 0 && Math.abs(next - (measuredWidth.value ?? -1)) >= 0.5) {
        measuredWidth.value = next;
    }
}

function syncObserver(): void {
    if (!props.active || props.containerWidth !== null) {
        observer?.disconnect();
        observer = null;
        return;
    }
    if (rootRef.value !== null && typeof ResizeObserver === "function" && observer === null) {
        observer = new ResizeObserver(readWidth);
        observer.observe(rootRef.value);
    }
    readWidth();
}

onMounted(syncObserver);

onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
});

watch(() => [props.active, props.containerWidth] as const, () => {
    if (!props.active && drawerOpen.value) drawerOpen.value = false;
    void nextTick(syncObserver);
}, {flush: "post"});

const effectiveWidth = computed(() => props.containerWidth ?? measuredWidth.value);
const narrow = computed(() => props.active && effectiveWidth.value !== null && effectiveWidth.value < props.narrowBelow);

watch(narrow, (isNarrow) => {
    if (!isNarrow && drawerOpen.value) drawerOpen.value = false;
    emit("update:narrow", isNarrow);
}, {immediate: true});

const mainStyle = computed(() => {
    if (!props.active) return undefined;
    const vars: Record<string, string> = {};
    if (narrow.value) vars["--bot-float-head-inset-start"] = "38px";
    if (props.dockable) vars["--acv-head-inset-end"] = "44px";
    return vars;
});

function closeDrawer(restoreFocus = false): void {
    if (!drawerOpen.value) return;
    drawerOpen.value = false;
    if (restoreFocus) {
        void nextTick(() => {
            const btn = toggleBtnRef.value?.querySelector<HTMLElement>("button") ?? toggleBtnRef.value;
            btn?.focus({preventScroll: true});
        });
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && narrow.value && drawerOpen.value) {
        event.preventDefault();
        event.stopPropagation();
        closeDrawer(true);
    }
}
</script>

<template>
    <div
        ref="rootRef"
        class="bot-float"
        :class="{'is-inactive': !props.active, 'is-narrow': narrow, 'is-drawer-open': narrow && drawerOpen}"
        :data-bot-float-shell="props.active ? '' : undefined"
        :data-float-mode="props.active ? (narrow ? 'narrow' : 'wide') : undefined"
        @keydown="onKeydown"
    >
        <!-- 宽窗态：左侧 236px 常驻暖底搭子与聊天名单栏（单层分割线，无套娃双边框）。 -->
        <aside
            v-if="props.active && !narrow"
            class="bot-float__sidebar"
            :style="{width: `${props.sidebarWidth}px`}"
            data-float-sidebar
        >
            <div class="bot-float__sidebar-head" data-window-drag>
                <span class="bot-float__sidebar-title">{{ props.sidebarTitle }}</span>
            </div>
            <div class="bot-float__sidebar-body">
                <slot name="sidebar" />
            </div>
        </aside>

        <!-- 右侧完整聊天主区（非活跃态零额外 Chrome，切停靠/浮窗不卸载子对话）。 -->
        <div class="bot-float__main" :style="mainStyle" :data-float-main="props.active ? '' : undefined">
            <!-- 窄窗态左上角抽屉按钮：贴合聊天头左缘竖直居中，不挤占 Bot 头像与分区切换。 -->
            <div v-if="props.active && narrow" ref="toggleBtnRef" class="bot-float__roster-trigger" data-no-drag>
                <Tooltip :text="drawerOpen ? props.closeRosterLabel : props.openRosterLabel" side="bottom">
                    <button
                        type="button"
                        class="bot-float__roster-btn nb-ui-focus-ring"
                        :class="{'is-open': drawerOpen}"
                        :aria-label="drawerOpen ? props.closeRosterLabel : props.openRosterLabel"
                        :aria-expanded="drawerOpen ? 'true' : 'false'"
                        :aria-controls="drawerId"
                        data-float-roster-toggle
                        @click="drawerOpen = !drawerOpen"
                    >
                        <span class="i-lucide-panel-left bot-float__roster-icon" aria-hidden="true" />
                        <span v-if="props.waitingOthers && !drawerOpen" class="bot-float__waiting-dot" data-float-waiting-dot aria-hidden="true" />
                    </button>
                </Tooltip>
            </div>

            <!-- 可选右上角“停靠回右栏”入口（工作台浮窗自带 ownHead 框架按钮时关闭此位，独立浮窗/Lab 启用）。 -->
            <div v-if="props.active && props.dockable" class="bot-float__dock" data-no-drag>
                <Tooltip :text="props.dockLabel" side="bottom">
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-panel-right"
                        :aria-label="props.dockLabel"
                        data-float-dock
                        @click="emit('dock')"
                    />
                </Tooltip>
            </div>

            <slot />
        </div>

        <!-- 窄窗态滑出名单抽屉与轻遮罩：盖在聊天主区上，不改变聊天区宽度或卸载对话。 -->
        <Transition name="bot-float-scrim">
            <div
                v-if="props.active && narrow && drawerOpen"
                class="bot-float__scrim"
                data-float-scrim
                aria-hidden="true"
                @click="closeDrawer(true)"
            />
        </Transition>
        <Transition name="bot-float-drawer">
            <aside
                v-if="props.active && narrow && drawerOpen"
                :id="drawerId"
                class="bot-float__drawer"
                role="dialog"
                :aria-label="props.sidebarTitle"
                data-float-drawer
            >
                <div class="bot-float__sidebar-head bot-float__sidebar-head--drawer" data-window-drag>
                    <span class="bot-float__sidebar-title">{{ props.sidebarTitle }}</span>
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-x"
                        :aria-label="props.closeRosterLabel"
                        :title="props.closeRosterLabel"
                        data-no-drag
                        data-float-drawer-close
                        @click="closeDrawer(true)"
                    />
                </div>
                <div class="bot-float__sidebar-body">
                    <slot name="sidebar" />
                </div>
            </aside>
        </Transition>
    </div>
</template>

<style scoped>
.bot-float {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--panel-surface);
}

.bot-float__sidebar {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg-sidebar);
    border-inline-end: var(--border-w, 1px) solid var(--divider);
}

.bot-float__sidebar-head {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: space-between;
    height: 34px;
    padding: 2px 12px 0;
    user-select: none;
    touch-action: none;
}

.bot-float__sidebar-head--drawer {
    height: 40px;
    padding: 0 8px 0 12px;
    border-bottom: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 70%, transparent);
}

.bot-float__sidebar-title {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
    white-space: nowrap;
}

.bot-float__sidebar-body {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
}

/* 与上方 34px 拖动标题带紧致衔接，避免搜索框上方出现双重留白。 */
.bot-float__sidebar-body :deep(.acv-messages-list__top) {
    padding-top: 4px;
}

.bot-float__main {
    position: relative;
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    min-height: 0;
    background: var(--panel-surface);
}

/* 浮窗聊天头底边一条左右内缩 12px 的细分隔线，与停靠右栏对话头视觉一致。 */
.bot-float:not(.is-inactive) .bot-float__main :deep([data-agent-head]) {
    position: relative;
}

.bot-float:not(.is-inactive) .bot-float__main :deep([data-agent-head])::after {
    position: absolute;
    right: 12px;
    bottom: 0;
    left: 12px;
    height: var(--border-w, 1px);
    background: var(--divider);
    content: "";
    pointer-events: none;
}

/* 窄窗态给聊天头左端留出抽屉按钮的精确空间，不与头像重叠。 */
.bot-float.is-narrow .bot-float__main :deep([data-agent-head]) {
    padding-inline-start: calc(10px + var(--bot-float-head-inset-start, 38px));
}

.bot-float__roster-trigger {
    position: absolute;
    top: 0;
    left: 10px;
    z-index: 12;
    display: flex;
    align-items: center;
    height: var(--acv-head-height, 44px);
}

.bot-float__roster-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: var(--border-w, 1px) solid transparent;
    border-radius: var(--radius-button-sm, 7px);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.bot-float__roster-btn:hover,
.bot-float__roster-btn.is-open {
    background: var(--bg-hover);
    color: var(--text-main);
}

.bot-float__roster-icon {
    width: 15px;
    height: 15px;
}

.bot-float__waiting-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 1.5px var(--panel-surface);
    pointer-events: none;
}

.bot-float__dock {
    position: absolute;
    top: 0;
    right: 10px;
    z-index: 12;
    display: flex;
    align-items: center;
    gap: 6px;
    height: var(--acv-head-height, 44px);
    padding-inline-start: 7px;
}

.bot-float__dock::before {
    width: 1px;
    height: 14px;
    background: var(--divider);
    content: "";
}

.bot-float__scrim {
    position: absolute;
    inset: 0;
    z-index: 20;
    background: color-mix(in srgb, var(--shadow-color) 22%, transparent);
}

.bot-float__drawer {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 21;
    display: flex;
    flex-direction: column;
    width: min(264px, calc(100% - 48px));
    background: var(--bg-sidebar);
    border-inline-end: var(--border-w, 1px) solid var(--divider);
    box-shadow: var(--elevation-dialog);
}

.bot-float-scrim-enter-active,
.bot-float-scrim-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bot-float-scrim-enter-from,
.bot-float-scrim-leave-to {
    opacity: 0;
}

.bot-float-drawer-enter-active {
    transition: transform var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.bot-float-drawer-leave-active {
    transition: transform var(--motion-fast) var(--ease-dialog-leave), opacity var(--motion-fast) var(--ease-dialog-leave);
}

.bot-float-drawer-enter-from,
.bot-float-drawer-leave-to {
    opacity: 0;
    transform: translateX(-16px);
}

@media (prefers-reduced-motion: reduce) {
    .bot-float__roster-btn,
    .bot-float-scrim-enter-active,
    .bot-float-scrim-leave-active,
    .bot-float-drawer-enter-active,
    .bot-float-drawer-leave-active {
        transition: none;
    }

    .bot-float-drawer-enter-from,
    .bot-float-drawer-leave-to {
        transform: none;
    }
}
</style>
