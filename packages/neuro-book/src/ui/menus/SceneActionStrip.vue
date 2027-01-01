<script setup lang="ts">
/**
 * 场景主画布头栏右端的动作条（同名 .md）：承接写作“本章剧情”、设定“待处理”等场景高频开关。
 * 纯受控组件，不读 store、不执行命令；尺寸、分隔线、安静微点与三态外观对齐 scene-actions-r2 定稿。
 */
import type {SceneActionItem} from "./scene-actions";

defineOptions({name: "SceneActionStrip"});

const props = withDefaults(defineProps<{
    actions: ReadonlyArray<SceneActionItem>;
    /** 纯图标态（窄栏 < 460px 时先收文字只留图标，保留微点与计数）。 */
    compact?: boolean;
    /** 左侧是否画一条 1px×13px 轻呼吸分隔竖线（有编辑器工具在左侧时为 true）。 */
    divider?: boolean;
    /** 浮放在无标签栏的主画布右上角时为 true（安静微点的底色环跟随纸面）。 */
    floating?: boolean;
}>(), {compact: false, divider: false, floating: false});

const emit = defineEmits<{
    (event: "run", id: string): void;
}>();

const FLOAT_ICON_DEFAULT = "i-lucide-picture-in-picture-2";

const iconOf = (action: SceneActionItem): string => (
    action.pressed === true && action.floating === true
        ? (action.floatIcon ?? FLOAT_ICON_DEFAULT)
        : action.icon
);

const formOf = (action: SceneActionItem): "float" | "dock" | "closed" | undefined => {
    if (action.pressed === null) return undefined;
    if (!action.pressed) return "closed";
    return action.floating === true ? "float" : "dock";
};

const showDotOf = (action: SceneActionItem): boolean => action.dot && action.pressed !== true && action.badge === null;

const hasBadgeSlot = (action: SceneActionItem): boolean => action.hasBadge === true || action.badge !== null;

const labelOf = (action: SceneActionItem): string => {
    if (action.ariaLabel !== undefined && action.ariaLabel !== "") return action.ariaLabel;
    if (action.disabledReason !== null) return `${action.title}，${action.disabledReason}`;
    return action.badge === null ? action.title : `${action.title} ${String(action.badge)}`;
};
</script>

<template>
    <span
        v-if="actions.length > 0"
        class="scene-action-strip select-none"
        :class="{'scene-action-strip--floating': floating, 'scene-action-strip--compact': compact}"
        data-scene-action-strip
    >
        <span v-if="divider" class="scene-action-strip__sep" aria-hidden="true"></span>
        <button
            v-for="action in actions"
            :key="action.id"
            type="button"
            class="scene-action-strip__btn nb-ui-focus-ring-inset nbook-toggle"
            :class="{
                'scene-action-strip__btn--compact': compact,
                'scene-action-strip__btn--badged': hasBadgeSlot(action),
                'scene-action-strip__btn--warn': action.badge !== null && action.pressed !== true,
            }"
            :aria-label="labelOf(action)"
            :title="labelOf(action)"
            :aria-pressed="action.pressed ?? undefined"
            :disabled="action.disabledReason !== null"
            :data-scene-action="action.id"
            :data-scene-action-form="formOf(action)"
            @click="emit('run', action.id)"
        >
            <span class="scene-action-strip__icon-wrap" aria-hidden="true">
                <span :class="iconOf(action)" class="scene-action-strip__icon"></span>
                <span v-if="showDotOf(action)" class="scene-action-strip__dot" data-scene-action-dot></span>
            </span>
            <span v-if="!compact" class="scene-action-strip__label">{{ action.title }}</span>
            <span
                v-if="hasBadgeSlot(action)"
                class="scene-action-strip__badge"
                :class="{'scene-action-strip__badge--zero': action.badge === null}"
                :data-scene-action-badge="action.badge !== null ? '' : undefined"
                aria-hidden="true"
            >{{ action.badge === null ? "0" : action.badge > 99 ? "99+" : action.badge }}</span>
        </button>
    </span>
</template>

<style scoped>
.scene-action-strip {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    user-select: none;
}

.scene-action-strip--floating {
    --scene-action-dot-ring: var(--panel-surface);
}

.scene-action-strip__sep {
    flex: none;
    width: var(--border-w);
    height: 13px;
    margin-inline: 4px;
    background: var(--border-strong);
    opacity: 0.55;
}

.scene-action-strip__btn {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 27px;
    padding: 0 9px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: transparent;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.scene-action-strip__btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.scene-action-strip__btn[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.scene-action-strip__btn[aria-pressed="true"] .scene-action-strip__icon {
    color: var(--accent-main);
}

.scene-action-strip__btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.scene-action-strip__btn--compact {
    min-width: 30px;
    padding: 0 7px;
}

.scene-action-strip__btn--badged {
    min-width: 100px;
}

.scene-action-strip__btn--compact.scene-action-strip__btn--badged {
    min-width: 54px;
}

.scene-action-strip__btn--warn {
    color: var(--text-main);
}

.scene-action-strip__btn--warn .scene-action-strip__icon {
    color: var(--status-warning);
}

.scene-action-strip__icon-wrap {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
}

.scene-action-strip__icon {
    width: 14px;
    height: 14px;
    flex: none;
}

/* 安静微点：绝对定位在图标右上角，显隐 0px 改变按钮宽。 */
.scene-action-strip__dot {
    position: absolute;
    top: -2px;
    right: -3px;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    box-shadow: 0 0 0 1.5px var(--scene-action-dot-ring, var(--editor-tabs-surface, var(--bg-sidebar)));
    pointer-events: none;
}

.scene-action-strip__label {
    white-space: nowrap;
}

.scene-action-strip__badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 17px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font-size: 11px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 1;
}

.scene-action-strip__badge--zero {
    opacity: 0;
    pointer-events: none;
}

@media (forced-colors: active) {
    .scene-action-strip__btn[aria-pressed="true"] {
        outline: 2px solid Highlight;
        outline-offset: -2px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .scene-action-strip__btn {
        transition: none;
    }
}
</style>
