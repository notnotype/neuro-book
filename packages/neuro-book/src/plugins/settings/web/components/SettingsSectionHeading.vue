<script setup lang="ts">
/**
 * 设置窗口右边的标题区（同名 .md，docs/specs/settings/settings-window.md 输出 3、13、19）：左边是这一页的标题，看着一本书时跟一枚
 * “只改《书名》”；右边依次是层的警告、改过几项与“全部还原”、页面级操作的挂载点。
 */
import {Tooltip} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, onMounted, ref} from "vue";

import {usePageChrome} from "nbook/ui/settings/page-chrome";
import SettingsNotice from "nbook/ui/settings/SettingsNotice.vue";

/** 层的警告（输出 13）：`invalid` 是可点的按钮，`unavailable` 与 `fixing` 只是文字。 */
export type SettingsSectionNotice =
    | {
          readonly kind: "invalid";
          /** 按钮左边的字：“设置文件格式有误”。 */
          readonly text: string;
          /** 按钮右边的字：“打开”。 */
          readonly action: string;
          /** 悬停提示，逐行：位置与原因、“修复前……无法保存”、文件路径（有才有）。 */
          readonly lines: ReadonlyArray<string>;
      }
    | {readonly kind: "unavailable" | "fixing"; readonly text: string};

/** 进到了下一级（页面登记的标题替换，或叠在一页里的整块分区）：标题区写“‹ {backLabel}”与 `title`。 */
export interface SettingsSectionReplacement {
    readonly title: string;
    readonly backLabel: string;
    /** 返回按钮的可访问名称，例如“返回 服务商与模型”：只念页名会和左栏的同名项分不开。 */
    readonly backName: string;
}

/** 这一页改过几项：已按语言写好的文字与“全部还原”。 */
export interface SettingsSectionChanged {
    readonly text: string;
    readonly action: string;
    /** 这一层写不了：按钮停用。 */
    readonly disabled: boolean;
}

/** 标题区右侧跳往关联设置页的快捷入口（如“服务商与模型”与“外部 Agent”互跳）。 */
export interface SettingsSectionJump {
    readonly label: string;
}

withDefaults(defineProps<{
    title: string;
    subtitle?: string | null;
    /** “只改《书名》”；看着所有作品、或这一页没有单本书的设置时为 null。 */
    badge: string | null;
    changed: SettingsSectionChanged | null;
    notice: SettingsSectionNotice | null;
    replacement: SettingsSectionReplacement | null;
    jump?: SettingsSectionJump | null;
    /** 内容滚过了标题区下沿：标题区垫一层底。 */
    scrolled: boolean;
}>(), {
    subtitle: null,
    jump: null,
});

const emit = defineEmits<{
    (event: "open-file"): void;
    (event: "back"): void;
    (event: "reset-all"): void;
    (event: "jump"): void;
}>();

defineOptions({name: "SettingsSectionHeading"});

const chrome = usePageChrome();
const actions = ref<HTMLElement | null>(null);
let detach: (() => void) | null = null;

// 页面里的操作 Teleport 到这个挂载点；挂载后才拿得到元素，见 `page-chrome.ts` 的时序一段。
onMounted(() => {
    if (chrome !== null && actions.value !== null) detach = chrome.attachActions(actions.value);
});
onBeforeUnmount(() => detach?.());
</script>

<template>
    <!-- 设置窗口没有标题栏：标题区的空白处与文字是拖动窗口的地方（按钮除外），见 nb-ui Dialog 的拖动区域。 -->
    <header class="settings-section-heading" :data-scrolled="scrolled ? '' : undefined" data-settings-heading data-dialog-drag>
        <button v-if="replacement !== null" type="button" class="settings-section-heading__back nb-ui-focus-ring" data-settings-heading-back :aria-label="replacement.backName" @click="emit('back')">
            <span class="i-lucide-chevron-left settings-section-heading__back-icon" aria-hidden="true"></span>
            <span class="settings-section-heading__back-text">{{ replacement.backLabel }}</span>
        </button>
        <div class="settings-section-heading__lead">
            <div class="settings-section-heading__title-row">
                <h2 class="settings-section-heading__title">{{ replacement === null ? title : replacement.title }}</h2>
                <span v-if="badge !== null" class="settings-section-heading__badge" data-settings-only-book>{{ badge }}</span>
            </div>
            <p
                v-if="replacement === null && subtitle !== null && subtitle !== ''"
                class="settings-section-heading__subtitle"
                data-settings-heading-subtitle
            >{{ subtitle }}</p>
        </div>
        <div class="settings-section-heading__side">
            <Tooltip v-if="notice?.kind === 'invalid'" side="bottom">
                <SettingsNotice as="button" class="settings-section-heading__warning" data-settings-layer-notice="invalid" data-settings-open-file @click="emit('open-file')">
                    {{ notice.text }}
                    <template #action>
                        <span class="settings-section-heading__warning-action">
                            <span>{{ notice.action }}</span>
                            <span class="i-lucide-arrow-right" aria-hidden="true"></span>
                        </span>
                    </template>
                </SettingsNotice>
                <template #content>
                    <span v-for="(line, index) in notice.lines" :key="index" class="settings-section-heading__tip-line">{{ line }}</span>
                </template>
            </Tooltip>
            <SettingsNotice v-else-if="notice !== null" class="settings-section-heading__warning" :data-settings-layer-notice="notice.kind" role="status">{{ notice.text }}</SettingsNotice>
            <Transition name="settings-heading-fade">
                <span v-if="changed !== null" class="settings-section-heading__changed" data-settings-changed>
                    <span>{{ changed.text }}</span>
                    <button type="button" class="settings-section-heading__reset nb-ui-focus-ring" :disabled="changed.disabled" data-settings-reset-all @click="emit('reset-all')">{{ changed.action }}</button>
                </span>
            </Transition>
            <button
                v-if="replacement === null && jump !== null"
                type="button"
                class="settings-section-heading__jump nb-ui-focus-ring"
                data-settings-heading-jump
                @click="emit('jump')"
            >
                <span>{{ jump.label }}</span>
                <span class="i-lucide-arrow-up-right settings-section-heading__jump-icon" aria-hidden="true"></span>
            </button>
            <div ref="actions" class="settings-section-heading__actions" data-settings-heading-actions></div>
        </div>
    </header>
</template>

<style scoped>
/* 浮在内容上面：内容从它底下滚过去。右边的内边距给关闭按钮让位。 */
.settings-section-heading {
    position: absolute;
    z-index: 5;
    inset: 0 0 auto;
    display: flex;
    height: 72px;
    align-items: center;
    gap: var(--space-5);
    padding: 0 var(--settings-inset);
}

/* 滚过之后垫的底：往下多伸一截再淡出，没有分隔线。 */
.settings-section-heading::before {
    content: "";
    position: absolute;
    inset: 0 0 -16px;
    z-index: -1;
    background: linear-gradient(var(--settings-window-surface) 62%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.settings-section-heading[data-scrolled]::before {
    opacity: 1;
}

.settings-section-heading__lead {
    display: flex;
    min-width: 0;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 2px;
}

.settings-section-heading__title-row {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

/* 标题以省略号结尾：被替换的标题是用户给的名字（例如服务商名），可能很长，不能压到右边的操作上。 */
.settings-section-heading__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    flex: 0 1 auto;
    text-overflow: ellipsis;
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: 26px;
    white-space: nowrap;
    color: var(--text-main);
}

.settings-section-heading__subtitle {
    margin: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.settings-section-heading__badge {
    min-width: 0;
    max-width: 16em;
    overflow: hidden;
    flex: 0 1 auto;
    padding: 0 9px;
    border-radius: calc(var(--radius-control) - 3px);
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    font-size: 13px;
    font-weight: var(--weight-medium);
    line-height: 24px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--accent-text);
}

.settings-section-heading__back {
    display: inline-flex;
    height: var(--control-h-sm);
    min-width: 0;
    flex: 0 1 auto;
    align-items: center;
    gap: var(--space-2);
    margin-left: calc(-1 * var(--space-4));
    padding: 0 var(--space-4) 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-button-sm);
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-sm);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.settings-section-heading__back:hover,
.settings-section-heading__reset:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

.settings-section-heading__back-text {
    overflow: hidden;
    text-overflow: ellipsis;
}

.settings-section-heading__back-icon {
    width: 16px;
    height: 16px;
    flex: none;
}

/* 右侧：放不下时让位给左边的标题，自己不缩。 */
.settings-section-heading__side {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-4);
    margin-left: auto;
}

.settings-section-heading__changed {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: 13px;
    color: var(--text-muted);
    white-space: nowrap;
}

.settings-section-heading__reset {
    height: 24px;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.settings-section-heading__reset:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.settings-heading-fade-enter-active,
.settings-heading-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.settings-heading-fade-enter-from,
.settings-heading-fade-leave-to {
    opacity: 0;
}

.settings-section-heading__actions {
    display: flex;
    align-items: center;
}

/* 没有页面级操作时不占位，否则右侧的间距让层的警告离内容右缘多出一格。Teleport 进来的按钮是它的子节点。 */
.settings-section-heading__actions:empty {
    display: none;
}

.settings-section-heading__warning {
    flex-shrink: 0;
}

.settings-section-heading__warning-action {
    display: inline-flex;
    height: calc(var(--control-h-sm) - 8px);
    align-items: center;
    gap: var(--space-1);
    margin-left: var(--space-2);
    padding: 0 var(--space-4);
    border-radius: calc(var(--radius-control) - 4px);
    background: color-mix(in srgb, var(--status-warning) 18%, transparent);
    font-weight: var(--weight-medium);
}

.settings-section-heading__tip-line {
    display: block;
    overflow-wrap: anywhere;
}

.settings-section-heading__jump {
    display: inline-flex;
    height: 28px;
    align-items: center;
    gap: 4px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.settings-section-heading__jump:hover {
    background: color-mix(in srgb, var(--text-main) 8.5%, transparent);
    color: var(--text-main);
}

.settings-section-heading__jump-icon {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--text-muted);
}

@container (max-width: 760px) {
    .settings-section-heading {
        gap: var(--space-3);
    }

    .settings-section-heading__subtitle {
        display: none;
    }
}

@container (max-width: 560px) {
    .settings-section-heading {
        height: 52px;
    }

    .settings-section-heading__jump {
        display: none;
    }
}
</style>
