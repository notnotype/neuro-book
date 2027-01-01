<script setup lang="ts">
/**
 * 场景模式最底细栏（同名 .md，docs/specs/ui/workbench-shell.md 输出 46）：
 * 左端固定「头像 · 设置 · 日夜」，右端放「禅模式（仅写作场景）· 写作统计」；
 * 仅在场景模式挂载到 `WorkbenchSurface` 的 `#statusbar` 槽，不触碰 IDE 模式的 `WorkbenchStatusBar`。
 */
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed} from "vue";
import type {Component} from "vue";

import {useWorkbenchText} from "../text";

export interface SceneBottomBarZen {
    readonly disabledReason: string | null;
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
}>(), {
    settings: null,
    account: null,
    zen: null,
    statsAvailable: false,
});

const emit = defineEmits<{
    (event: "toggle-appearance"): void;
    (event: "toggle-settings"): void;
    (event: "toggle-zen"): void;
    (event: "open-stats"): void;
}>();

const text = useWorkbenchText();
const appearanceTitle = computed(() => text(props.appearance === "dark" ? "titlebar.appearance.toLight" : "titlebar.appearance.toDark"));
const settingsTitle = computed(() => (props.settings?.shortcut == null ? text("titlebar.appSettings") : `${text("titlebar.appSettings")} (${props.settings.shortcut})`));
const zenTitle = computed(() => props.zen?.disabledReason ?? text("sceneBottomBar.zenTitle"));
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
    .scene-bottom-bar__label {
        display: none;
    }

    .scene-bottom-bar__btn--text {
        width: 24px;
        padding-inline: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .scene-bottom-bar__btn {
        transition: none;
    }
}
</style>
