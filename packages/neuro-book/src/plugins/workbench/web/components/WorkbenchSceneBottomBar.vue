<script setup lang="ts">
/**
 * 场景模式最底细栏（同名 .md，docs/specs/ui/workbench-shell.md 输出 46）：
 * 左端固定「头像 · 设置 · 日夜」，右端按需轻提示（后台任务/工作流运行中或未读通知）后接「禅模式（仅写作场景）· 写作统计 · 底部面板开关」；
 * 仅在场景模式挂载到 `WorkbenchSurface` 的 `#statusbar` 槽，不触碰 IDE 模式的 `WorkbenchStatusBar`。
 */
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed} from "vue";
import type {Component} from "vue";

import {useWorkbenchText} from "../text";

export interface SceneBottomBarZen {
    readonly disabledReason: string | null;
}

export interface SceneBottomBarActivity {
    readonly kind: "tasks" | "workflow";
    readonly label: string;
    readonly title: string;
    readonly icon: string;
    readonly spin?: boolean;
    readonly tone?: "info" | "warn" | "error";
}

defineOptions({name: "WorkbenchSceneBottomBar"});

const props = withDefaults(defineProps<{
    appearance: "light" | "dark";
    /** 设置窗口此刻开着没有与快捷键；没有设置插件时为 null，不画齿轮。 */
    settings?: {readonly open: boolean; readonly shortcut?: string | null} | null;
    /** 账号头像组件（`workbench.account`）；未启用或加载失败时为 null，不画头像。 */
    account?: Component | null;
    /** 当前场景支持禅模式时传入；其余场景为 null，不画禅模式入口。 */
    zen?: SceneBottomBarZen | null;
    /** 写作统计命令已登记时为真；未安装统计插件时为假，不画统计入口。 */
    statsAvailable?: boolean;
    /** 场景底部面板此刻是否收起：控制开关按下态与文案。 */
    panelHidden?: boolean;
    /** 布局尚未就绪时禁用底部面板开关。 */
    panelToggleDisabled?: boolean;
    /** 有后台任务或工作流在跑/待确认/未看失败时的静默提示；无事时为 null，不占位置。 */
    activity?: SceneBottomBarActivity | null;
    /** 未读通知条数；为 0 时不画铃铛，不占位置。 */
    unreadNotifications?: number;
}>(), {
    settings: null,
    account: null,
    zen: null,
    statsAvailable: false,
    panelHidden: true,
    panelToggleDisabled: false,
    activity: null,
    unreadNotifications: 0,
});

const emit = defineEmits<{
    (event: "toggle-appearance"): void;
    (event: "toggle-settings"): void;
    (event: "toggle-zen"): void;
    (event: "open-stats"): void;
    (event: "toggle-panel"): void;
    (event: "open-activity", kind: "tasks" | "workflow"): void;
    (event: "open-notifications"): void;
}>();

const text = useWorkbenchText();
const appearanceTitle = computed(() => text(props.appearance === "dark" ? "titlebar.appearance.toLight" : "titlebar.appearance.toDark"));
const settingsTitle = computed(() => (props.settings?.shortcut == null ? text("titlebar.appSettings") : `${text("titlebar.appSettings")} (${props.settings.shortcut})`));
const zenTitle = computed(() => (props.zen?.disabledReason == null
    ? text("sceneBottomBar.zenTitle")
    : `${text("scenes.writing.actions.zen")}（${props.zen.disabledReason}）`));
const panelTitle = computed(() => text(props.panelHidden ? "statusBar.showPanel" : "statusBar.hidePanel"));
const bellTitle = computed(() => text("statusBar.notificationsUnread", {count: props.unreadNotifications}));
</script>

<template>
    <footer class="scene-bottom-bar" :aria-label="text('sceneBottomBar.label')" data-workbench-scene-bottom-bar>
        <div class="scene-bottom-bar__start">
            <span v-if="account != null" class="scene-bottom-bar__account" data-scene-bottom-account>
                <component :is="account" placement="bottom-bar" />
            </span>
            <button
                v-if="settings != null"
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--icon nb-ui-focus-ring-inset nbook-toggle"
                :aria-label="text('titlebar.appSettings')"
                :title="settingsTitle"
                :aria-pressed="settings.open"
                data-scene-bottom-settings
                v-bind="nbTarget('workbench.titlebar', 'settings')"
                @click="emit('toggle-settings')"
            >
                <span class="i-lucide-settings scene-bottom-bar__icon" aria-hidden="true"></span>
            </button>
            <button
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--icon nb-ui-focus-ring-inset"
                :aria-label="appearanceTitle"
                :title="appearanceTitle"
                data-scene-bottom-appearance
                @click="emit('toggle-appearance')"
            >
                <span :class="appearance === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'" class="scene-bottom-bar__icon" aria-hidden="true"></span>
            </button>
        </div>

        <div class="scene-bottom-bar__end">
            <!-- 静默按需提示（位于右段左侧）：无事时不挂载、不占宽；出现与消失均不推动右边的禅模式、统计与面板开关。 -->
            <button
                v-if="activity != null"
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--hint nb-ui-focus-ring-inset"
                :class="activity.tone !== undefined ? `scene-bottom-bar__btn--${activity.tone}` : undefined"
                :aria-label="activity.title"
                :title="activity.title"
                :data-scene-bottom-activity="activity.kind"
                @click="emit('open-activity', activity.kind)"
            >
                <span :class="[activity.icon, {'scene-bottom-bar__spin': activity.spin === true}]" class="scene-bottom-bar__end-icon" aria-hidden="true"></span>
                <span v-if="activity.label" class="scene-bottom-bar__hint-label">{{ activity.label }}</span>
            </button>
            <button
                v-if="unreadNotifications > 0"
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--icon scene-bottom-bar__bell nb-ui-focus-ring-inset"
                :aria-label="bellTitle"
                :title="bellTitle"
                data-scene-bottom-notifications
                @click="emit('open-notifications')"
            >
                <span class="i-lucide-bell scene-bottom-bar__icon" aria-hidden="true"></span>
                <span class="scene-bottom-bar__bell-dot" aria-hidden="true"></span>
            </button>
            <button
                v-if="zen != null"
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--text nb-ui-focus-ring-inset"
                :disabled="zen.disabledReason !== null"
                :aria-label="zenTitle"
                :title="zenTitle"
                data-scene-bottom-zen
                @click="emit('toggle-zen')"
            >
                <span class="i-lucide-maximize-2 scene-bottom-bar__end-icon" aria-hidden="true"></span>
                <span class="scene-bottom-bar__label">{{ text("scenes.writing.actions.zen") }}</span>
            </button>
            <button
                v-if="statsAvailable"
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--text nb-ui-focus-ring-inset"
                :aria-label="text('sceneBottomBar.statsTitle')"
                :title="text('sceneBottomBar.statsTitle')"
                data-scene-bottom-stats
                @click="emit('open-stats')"
            >
                <span class="i-lucide-chart-column scene-bottom-bar__end-icon" aria-hidden="true"></span>
                <span class="scene-bottom-bar__label">{{ text("sceneBottomBar.stats") }}</span>
            </button>
            <button
                type="button"
                class="scene-bottom-bar__btn scene-bottom-bar__btn--text nb-ui-focus-ring-inset nbook-toggle"
                :disabled="panelToggleDisabled"
                :aria-pressed="!panelHidden"
                :aria-label="panelTitle"
                :title="panelTitle"
                data-scene-bottom-panel-toggle
                data-shell-focus-target="panel-toggle"
                @click="emit('toggle-panel')"
            >
                <span class="i-lucide-panel-bottom scene-bottom-bar__end-icon" aria-hidden="true"></span>
                <span class="scene-bottom-bar__label">{{ text("sceneBottomBar.panel") }}</span>
            </button>
        </div>
    </footer>
</template>

<style scoped>
.scene-bottom-bar {
    container-type: inline-size;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    width: 100%;
    height: 100%;
    min-width: 0;
    padding-inline: 12px;
    overflow: hidden;
    background: var(--shell-chrome-surface, var(--bg-panel));
    border-top: var(--border-w) solid var(--shell-chrome-line, var(--divider));
    color: var(--shell-chrome-text, var(--text-muted));
    font-size: var(--text-xs);
    line-height: 1;
    user-select: none;
    --account-avatar-cutout: var(--shell-ground, var(--bg-main));
}

.scene-bottom-bar__start {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
}

.scene-bottom-bar__account {
    display: inline-flex;
    flex: none;
    align-items: center;
}

.scene-bottom-bar__end {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin-inline-start: auto;
}

.scene-bottom-bar__btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 24px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.scene-bottom-bar__btn:hover:not(:disabled) {
    background: var(--workbench-wash-hover, var(--bg-hover));
    color: var(--text-main);
}

.scene-bottom-bar__btn[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.scene-bottom-bar__btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.scene-bottom-bar__btn--icon {
    width: 24px;
    padding: 0;
}

.scene-bottom-bar__btn--text {
    padding-inline: 6px;
}

.scene-bottom-bar__btn--hint {
    padding-inline: 6px;
    max-width: 180px;
}

.scene-bottom-bar__hint-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.scene-bottom-bar__btn--info {
    color: var(--status-info, var(--accent-text));
}

.scene-bottom-bar__btn--warn {
    color: var(--status-warning);
}

.scene-bottom-bar__btn--error {
    color: var(--status-danger);
}

.scene-bottom-bar__bell {
    position: relative;
}

.scene-bottom-bar__bell-dot {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    border: 1.5px solid var(--shell-ground, var(--bg-main));
    background: var(--accent-main);
    pointer-events: none;
}

.scene-bottom-bar__spin {
    animation: scene-bottom-spin 1.1s linear infinite;
}

@keyframes scene-bottom-spin {
    to {
        transform: rotate(360deg);
    }
}

.scene-bottom-bar__icon {
    width: 13px;
    height: 13px;
    flex: none;
}

.scene-bottom-bar__end-icon {
    width: 12px;
    height: 12px;
    flex: none;
}

/* 窄窗口（< 720px）：右端动作收成纯图标，左端头像、设置与日夜始终保留。 */
@container (max-width: 719px) {
    .scene-bottom-bar__label,
    .scene-bottom-bar__hint-label {
        display: none;
    }

    .scene-bottom-bar__btn--text,
    .scene-bottom-bar__btn--hint {
        width: 24px;
        padding-inline: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .scene-bottom-bar__btn {
        transition: none;
    }

    .scene-bottom-bar__spin {
        animation: none;
    }
}
</style>
