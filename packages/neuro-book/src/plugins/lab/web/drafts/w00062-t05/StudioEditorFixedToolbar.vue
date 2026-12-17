<script setup lang="ts">
/**
 * 候选 A：固定格式工具条。
 * 桌面端停靠在状态轨下方并与稿面纸宽同步（720px / 专注态 760px）；
 * 窄屏（≤ 720px）贴合编辑区底部横向滚动，按钮使用 nb-ui 触控档 size="touch"（44×44px）。
 */
import {Button, DropdownMenu, IconButton, Separator, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {ALIGN_ITEMS, HEADING_ITEMS, READONLY_REASON} from "./model";
import type {AlignOption, PaletteSwatch} from "./model";
import StudioEditorColorPopover from "./StudioEditorColorPopover.vue";

export interface EditorToolbarSnapshot {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly headingId: string;
    readonly bold: boolean;
    readonly italic: boolean;
    readonly strike: boolean;
    readonly code: boolean;
    readonly highlight: boolean;
    readonly superscript: boolean;
    readonly subscript: boolean;
    readonly bulletList: boolean;
    readonly orderedList: boolean;
    readonly taskList: boolean;
    readonly quote: boolean;
    readonly callout: boolean;
    readonly bilingual: boolean;
    readonly codeBlock: boolean;
    readonly align: AlignOption;
    readonly link: boolean;
    readonly ruby: boolean;
    readonly canComment: boolean;
    readonly canRuby: boolean;
    readonly canLink: boolean;
    readonly inComment: boolean;
    readonly textColor: string | null;
    readonly highlightColor: string | null;
}

const props = withDefaults(defineProps<{
    snapshot: EditorToolbarSnapshot;
    readonly: boolean;
    loading: boolean;
    compact: boolean;
    focusMode: boolean;
    elevated?: boolean;
    collisionBoundary?: Element | null;
    readonlyDescId: string;
    textColors: readonly PaletteSwatch[];
    highlightColors: readonly PaletteSwatch[];
}>(), {
    elevated: false,
    collisionBoundary: null,
});

const emit = defineEmits<{
    (event: "action", id: string): void;
    (event: "align", value: AlignOption): void;
    (event: "pick-text-color", color: string | null): void;
    (event: "pick-highlight-color", color: string | null): void;
}>();

const locked = computed(() => props.readonly || props.loading);
const btnSize = computed<"sm" | "touch">(() => (props.compact ? "touch" : "sm"));
const menuSide = computed<"top" | "bottom">(() => (props.compact ? "top" : "bottom"));
const keepEditorFocus = {
    onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
    },
};

const currentHeadingLabel = computed(() => HEADING_ITEMS.find((item) => item.id === props.snapshot.headingId)?.shortLabel ?? "正文");
const currentAlignIcon = computed(() => ALIGN_ITEMS.find((item) => item.value === props.snapshot.align)?.iconClass ?? "i-lucide-align-left");

const headingMenuItems = computed<DropdownMenuItemData[]>(() =>
    HEADING_ITEMS.map((item) => ({
        id: item.id,
        label: item.label,
        type: "radio" as const,
        group: "heading",
        checked: props.snapshot.headingId === item.id,
        shortcut: item.shortcut,
        disabled: locked.value,
    })),
);

const alignMenuItems = computed<DropdownMenuItemData[]>(() =>
    ALIGN_ITEMS.map((item) => ({
        id: `align:${item.value}`,
        label: item.label,
        type: "radio" as const,
        group: "align",
        checked: props.snapshot.align === item.value,
        disabled: locked.value,
    })),
);

const moreMenuItems = computed<DropdownMenuItemData[]>(() => [
    {
        id: "ruby",
        label: props.snapshot.ruby ? "编辑注音" : "注音",
        iconClass: "i-lucide-spell-check",
        disabled: locked.value || (!props.snapshot.canRuby && !props.snapshot.ruby),
        title: !props.snapshot.canRuby && !props.snapshot.ruby ? "选中文字后添加注音" : undefined,
    },
    {
        id: "bilingual",
        label: "双语对照",
        iconClass: "i-lucide-languages",
        disabled: locked.value,
    },
    {id: "sep-dialect", label: "", separator: true},
    {
        id: "highlight-toggle",
        label: "高亮",
        iconClass: "i-lucide-highlighter",
        disabled: locked.value,
    },
    {
        id: "superscript",
        label: "上标",
        iconClass: "i-lucide-superscript",
        disabled: locked.value,
    },
    {
        id: "subscript",
        label: "下标",
        iconClass: "i-lucide-subscript",
        disabled: locked.value,
    },
    {
        id: "code",
        label: "行内代码",
        iconClass: "i-lucide-code",
        shortcut: "Ctrl+E",
        disabled: locked.value,
    },
    {id: "sep-block", label: "", separator: true},
    {
        id: "task-list",
        label: "任务列表",
        iconClass: "i-lucide-list-todo",
        disabled: locked.value,
    },
    {
        id: "code-block",
        label: "代码块",
        iconClass: "i-lucide-square-code",
        disabled: locked.value,
    },
    {
        id: "divider",
        label: "分隔线",
        iconClass: "i-lucide-minus",
        disabled: locked.value,
    },
    {id: "sep-clear", label: "", separator: true},
    {
        id: "clear-format",
        label: "清除格式",
        iconClass: "i-lucide-remove-formatting",
        disabled: locked.value,
    },
]);

function tip(label: string, extraDisabledReason?: string): string {
    if (props.readonly) return READONLY_REASON;
    if (extraDisabledReason) return extraDisabledReason;
    return label;
}

const commentDisabled = computed(() => locked.value || (!props.snapshot.canComment && !props.snapshot.inComment));
const commentTip = computed(() =>
    tip(
        props.snapshot.inComment ? "编辑私有批注（Ctrl+Alt+M）" : "添加私有批注（Ctrl+Alt+M）",
        !props.readonly && !props.loading && !props.snapshot.canComment && !props.snapshot.inComment ? "选中正文后添加批注" : undefined,
    ),
);

function handleAlignSelect(id: string): void {
    const value = id.slice("align:".length) as AlignOption;
    emit("align", value);
}
</script>

<template>
    <div
        class="nse-fixed-bar"
        :class="{
            'nse-fixed-bar--compact': compact,
            'nse-fixed-bar--focus': focusMode,
            'nse-fixed-bar--elevated': elevated && !compact,
        }"
        data-editor-fixed-toolbar
    >
        <div class="nse-fixed-bar__track">
            <div role="toolbar" aria-orientation="horizontal" aria-label="正文格式工具栏" class="nse-fixed-bar__toolbar flex w-full min-w-0 flex-row items-center gap-0.5">
                <div class="nse-tool-group">
                    <Tooltip :text="tip('撤销（Ctrl+Z）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-undo-2"
                                :size="btnSize"
                                :disabled="locked || !snapshot.canUndo"
                                aria-label="撤销"
                                data-editor-action="undo"
                                @mousedown.prevent
                                @click="emit('action', 'undo')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('重做（Ctrl+Shift+Z）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-redo-2"
                                :size="btnSize"
                                :disabled="locked || !snapshot.canRedo"
                                aria-label="重做"
                                data-editor-action="redo"
                                @mousedown.prevent
                                @click="emit('action', 'redo')"
                            />
                        </span>
                    </Tooltip>
                </div>

                <Separator orientation="vertical" class="nse-tool-sep" />

                <div class="nse-tool-group">
                    <DropdownMenu
                        :items="headingMenuItems"
                        :side="menuSide"
                        :disabled="locked"
                        :content-props="keepEditorFocus"
                        @select="emit('action', $event)"
                    >
                        <Tooltip :text="tip('段落与标题级别')">
                            <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                                <Button
                                    variant="ghost"
                                    :size="btnSize"
                                    :disabled="locked"
                                    class="nse-heading-btn"
                                    aria-label="段落与标题级别"
                                    data-editor-action="heading-menu"
                                    @mousedown.prevent
                                >
                                    <span class="nse-heading-btn__label">{{ currentHeadingLabel }}</span>
                                    <span class="i-lucide-chevron-down nse-heading-btn__caret" aria-hidden="true" />
                                </Button>
                            </span>
                        </Tooltip>
                    </DropdownMenu>
                </div>

                <Separator orientation="vertical" class="nse-tool-sep" />

                <div class="nse-tool-group">
                    <Tooltip :text="tip('粗体（Ctrl+B）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-bold"
                                :size="btnSize"
                                :variant="snapshot.bold ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="粗体"
                                :aria-pressed="snapshot.bold"
                                data-editor-action="bold"
                                @mousedown.prevent
                                @click="emit('action', 'bold')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('斜体 / 楷体强调（Ctrl+I）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-italic"
                                :size="btnSize"
                                :variant="snapshot.italic ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="斜体"
                                :aria-pressed="snapshot.italic"
                                data-editor-action="italic"
                                @mousedown.prevent
                                @click="emit('action', 'italic')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('删除线（Ctrl+Shift+S）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-strikethrough"
                                :size="btnSize"
                                :variant="snapshot.strike ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="删除线"
                                :aria-pressed="snapshot.strike"
                                data-editor-action="strike"
                                @mousedown.prevent
                                @click="emit('action', 'strike')"
                            />
                        </span>
                    </Tooltip>
                    <StudioEditorColorPopover
                        :text-colors="textColors"
                        :highlight-colors="highlightColors"
                        :current-text-color="snapshot.textColor"
                        :current-highlight-color="snapshot.highlightColor"
                        :disabled="locked"
                        :readonly="readonly"
                        :readonly-desc-id="readonlyDescId"
                        :button-size="btnSize"
                        :side="menuSide"
                        :touch-targets="compact"
                        :collision-boundary="collisionBoundary"
                        test-id-prefix="toolbar"
                        @pick-text="emit('pick-text-color', $event)"
                        @pick-highlight="emit('pick-highlight-color', $event)"
                    />
                </div>

                <Separator orientation="vertical" class="nse-tool-sep" />

                <div class="nse-tool-group">
                    <Tooltip :text="tip('无序列表')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-list"
                                :size="btnSize"
                                :variant="snapshot.bulletList ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="无序列表"
                                :aria-pressed="snapshot.bulletList"
                                data-editor-action="bullet-list"
                                @mousedown.prevent
                                @click="emit('action', 'bullet-list')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('有序列表')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-list-ordered"
                                :size="btnSize"
                                :variant="snapshot.orderedList ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="有序列表"
                                :aria-pressed="snapshot.orderedList"
                                data-editor-action="ordered-list"
                                @mousedown.prevent
                                @click="emit('action', 'ordered-list')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('引用')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-quote"
                                :size="btnSize"
                                :variant="snapshot.quote ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="引用"
                                :aria-pressed="snapshot.quote"
                                data-editor-action="quote"
                                @mousedown.prevent
                                @click="emit('action', 'quote')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('提示块')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-panel-top"
                                :size="btnSize"
                                :variant="snapshot.callout ? 'accent' : 'default'"
                                :disabled="locked"
                                aria-label="提示块"
                                :aria-pressed="snapshot.callout"
                                data-editor-action="callout"
                                @mousedown.prevent
                                @click="emit('action', 'callout')"
                            />
                        </span>
                    </Tooltip>
                    <DropdownMenu
                        :items="alignMenuItems"
                        :side="menuSide"
                        :disabled="locked"
                        :content-props="keepEditorFocus"
                        @select="handleAlignSelect"
                    >
                        <Tooltip :text="tip('对齐方式')">
                            <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                                <IconButton
                                    :icon-class="currentAlignIcon"
                                    :size="btnSize"
                                    :variant="snapshot.align !== 'left' ? 'accent' : 'default'"
                                    :disabled="locked"
                                    aria-label="对齐方式"
                                    data-editor-action="align-menu"
                                    @mousedown.prevent
                                />
                            </span>
                        </Tooltip>
                    </DropdownMenu>
                </div>

                <Separator orientation="vertical" class="nse-tool-sep" />

                <div class="nse-tool-group">
                    <Tooltip :text="commentTip">
                        <span
                            class="nse-tip-host"
                            :tabindex="commentDisabled ? 0 : undefined"
                            :aria-describedby="readonly ? readonlyDescId : undefined"
                        >
                            <IconButton
                                icon-class="i-lucide-message-square-plus"
                                :size="btnSize"
                                :variant="snapshot.inComment ? 'accent' : 'default'"
                                :disabled="commentDisabled"
                                aria-label="私有批注"
                                :aria-pressed="snapshot.inComment"
                                data-editor-action="comment"
                                @mousedown.prevent
                                @click="emit('action', 'comment')"
                            />
                        </span>
                    </Tooltip>
                    <Tooltip :text="tip('链接（Ctrl+K）')">
                        <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                            <IconButton
                                icon-class="i-lucide-link"
                                :size="btnSize"
                                :variant="snapshot.link ? 'accent' : 'default'"
                                :disabled="locked || !snapshot.canLink"
                                aria-label="链接"
                                :aria-pressed="snapshot.link"
                                data-editor-action="link"
                                @mousedown.prevent
                                @click="emit('action', 'link')"
                            />
                        </span>
                    </Tooltip>
                    <DropdownMenu
                        :items="moreMenuItems"
                        :side="menuSide"
                        align="end"
                        :disabled="locked"
                        :content-props="keepEditorFocus"
                        @select="emit('action', $event)"
                    >
                        <Tooltip :text="tip('更多格式与方言')">
                            <span class="nse-tip-host" :tabindex="locked ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                                <IconButton
                                    icon-class="i-lucide-ellipsis"
                                    :size="btnSize"
                                    :variant="snapshot.ruby || snapshot.bilingual || snapshot.highlight ? 'accent' : 'default'"
                                    :disabled="locked"
                                    aria-label="更多格式与方言"
                                    data-editor-action="more-menu"
                                    @mousedown.prevent
                                />
                            </span>
                        </Tooltip>
                    </DropdownMenu>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.nse-fixed-bar {
    flex-shrink: 0;
    background-color: var(--bg-panel);
    border-bottom: var(--border-w) solid var(--divider);
    padding: var(--space-3) var(--space-6);
    user-select: none;
}

/* 第 2 轮桌面外壳：工具条退去通宽横带，化作与稿纸齐宽的轻停靠檐条。 */
.nse-fixed-bar--elevated {
    background-color: transparent;
    border-bottom: 0;
    padding: var(--space-1) var(--space-6) var(--space-3);
}

.nse-fixed-bar--elevated .nse-fixed-bar__track {
    background-color: var(--page-surface, var(--bg-panel));
    border: var(--border-w) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: var(--radius-control);
    box-shadow: var(--shell-card-shadow);
    padding: var(--space-2) var(--space-4);
}

.nse-fixed-bar__track {
    width: min(720px, 100%);
    margin-inline: auto;
    transition: width var(--motion-layout) var(--ease-layout);
}

.nse-fixed-bar--focus .nse-fixed-bar__track {
    width: min(760px, 100%);
}

.nse-fixed-bar__toolbar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: nowrap;
}

.nse-tool-group {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
}

.nse-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.nse-tool-sep {
    height: 18px;
    margin-inline: var(--space-2);
}

.nse-heading-btn {
    min-width: 72px;
    justify-content: space-between;
    font-weight: var(--weight-normal);
}

.nse-heading-btn__label {
    white-space: nowrap;
}

.nse-heading-btn__caret {
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-left: var(--space-1);
}

/* 窄屏贴在编辑区底部并横向滚动，按钮已切换为 44×44 touch 档 */
.nse-fixed-bar--compact {
    border-bottom: 0;
    border-top: var(--border-w) solid var(--divider);
    padding: var(--space-2) var(--space-4);
    background-color: var(--bg-panel);
    overflow-x: auto;
    overflow-y: visible;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
}

.nse-fixed-bar--compact::-webkit-scrollbar {
    display: none;
}

.nse-fixed-bar--compact .nse-fixed-bar__track {
    width: max-content;
    min-width: 100%;
    margin-inline: 0;
}

.nse-fixed-bar--compact .nse-tool-sep {
    height: 24px;
}

@media (prefers-reduced-motion: reduce) {
    .nse-fixed-bar__track {
        transition-duration: 0.01ms;
    }
}
</style>
