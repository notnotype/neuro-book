<script setup lang="ts">
/**
 * 写作台的格式工具条：撤销与重做、标题级别、粗斜删与颜色、列表与引用与提示块与对齐、批注与链接、更多。
 * 它只画状态、发事件，不碰编辑器；动作由 `use-editor-tools.ts` 的控制器执行。
 * `touch` 决定布局：桌面按钮 `sm` 档；触控（手机底栏）按钮 `touch` 档 44 像素，菜单向上展开，条内自己横向滚动，不撑宽外层。
 */
import {Button, DropdownMenu, IconButton, Separator, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useNovelsText} from "../../text";
import {ALIGN_ITEMS, HEADING_ITEMS} from "./editor-tools-model";
import type {AlignOption, EditorToolbarSnapshot, PaletteSwatch} from "./editor-tools-model";
import StudioEditorColorPopover from "./StudioEditorColorPopover.vue";

const props = withDefaults(
    defineProps<{
        snapshot: EditorToolbarSnapshot;
        /** 只读（作品已下架）：全部按钮禁用，提示写明原因。 */
        readonly?: boolean;
        /** 触控布局；默认 false。 */
        touch?: boolean;
        textColors: readonly PaletteSwatch[];
        highlightColors: readonly PaletteSwatch[];
    }>(),
    {readonly: false, touch: false},
);

const emit = defineEmits<{
    (event: "action", id: string): void;
    (event: "align", value: AlignOption): void;
    (event: "pick-text-color", color: string | null): void;
    (event: "pick-highlight-color", color: string | null): void;
}>();

const t = useNovelsText();

/**
 * 三个下拉的展开态，绑在触发按钮 Tooltip 的 `disabled` 上：提示开着时它是最上层，Esc 先被它接走，下拉要按两次才收起（Spec 26b 要求一次）。
 * 禁用会关掉已开的提示，也让悬停时已排好的延时打开作废（nb-ui 的 Tooltip 同名 .md）。
 *
 * 下拉外面另套一个只在只读时启用的 Tooltip 与一层可聚焦的 span：禁用的按钮收不到指针与焦点，只读的原因由这层给出。
 */
const headingOpen = ref(false);
const alignOpen = ref(false);
const moreOpen = ref(false);

const btnSize = computed<"sm" | "touch">(() => (props.touch ? "touch" : "sm"));
const menuSide = computed<"top" | "bottom">(() => (props.touch ? "top" : "bottom"));
/** 菜单关闭后不把焦点还给触发按钮：焦点留在编辑器里。 */
const keepEditorFocus = {
    onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
    },
};

const currentHeadingLabel = computed(() => {
    const item = HEADING_ITEMS.find((candidate) => candidate.id === props.snapshot.headingId) ?? HEADING_ITEMS[0]!;
    return t(item.shortKey);
});
const currentAlignIcon = computed(() => ALIGN_ITEMS.find((item) => item.value === props.snapshot.align)?.iconClass ?? "i-lucide-align-left");

const headingMenuItems = computed<DropdownMenuItemData[]>(() =>
    HEADING_ITEMS.map((item) => ({
        id: item.id,
        label: t(item.labelKey),
        type: "radio" as const,
        group: "heading",
        checked: props.snapshot.headingId === item.id,
        shortcut: item.shortcut,
        disabled: props.readonly,
    })),
);

const alignMenuItems = computed<DropdownMenuItemData[]>(() =>
    ALIGN_ITEMS.map((item) => ({
        id: `align:${item.value}`,
        label: t(item.labelKey),
        type: "radio" as const,
        group: "align",
        checked: props.snapshot.align === item.value,
        disabled: props.readonly,
    })),
);

const moreMenuItems = computed<DropdownMenuItemData[]>(() => [
    {
        id: "ruby",
        label: props.snapshot.ruby ? t("studio.editor.tools.more.rubyEdit") : t("studio.editor.tools.more.ruby"),
        iconClass: "i-lucide-spell-check",
        disabled: props.readonly || (!props.snapshot.canRuby && !props.snapshot.ruby),
        title: !props.snapshot.canRuby && !props.snapshot.ruby ? t("studio.editor.tools.more.rubyNeedSelection") : undefined,
    },
    {id: "bilingual", label: t("studio.editor.tools.more.bilingual"), iconClass: "i-lucide-languages", disabled: props.readonly},
    {id: "sep-dialect", label: "", separator: true},
    {id: "highlight-toggle", label: t("studio.editor.tools.more.highlight"), iconClass: "i-lucide-highlighter", disabled: props.readonly},
    {id: "superscript", label: t("studio.editor.tools.more.superscript"), iconClass: "i-lucide-superscript", disabled: props.readonly},
    {id: "subscript", label: t("studio.editor.tools.more.subscript"), iconClass: "i-lucide-subscript", disabled: props.readonly},
    {id: "code", label: t("studio.editor.tools.more.code"), iconClass: "i-lucide-code", shortcut: "Ctrl+E", disabled: props.readonly},
    {id: "sep-block", label: "", separator: true},
    {id: "task-list", label: t("studio.editor.tools.more.taskList"), iconClass: "i-lucide-list-todo", disabled: props.readonly},
    {id: "code-block", label: t("studio.editor.tools.more.codeBlock"), iconClass: "i-lucide-square-code", disabled: props.readonly},
    {id: "divider", label: t("studio.editor.tools.more.divider"), iconClass: "i-lucide-minus", disabled: props.readonly},
    {id: "sep-clear", label: "", separator: true},
    {id: "clear-format", label: t("studio.editor.tools.more.clearFormat"), iconClass: "i-lucide-remove-formatting", disabled: props.readonly},
]);

/** 提示文字：只读时统一说明原因；否则是名称，有快捷键时带在后面。 */
function tip(label: string, shortcut?: string): string {
    if (props.readonly) return t("studio.editor.tools.readonlyReason");
    return shortcut === undefined ? label : t("studio.editor.tools.withShortcut", {label, shortcut});
}

const commentDisabled = computed(() => props.readonly || (!props.snapshot.canComment && !props.snapshot.inComment));
const commentTip = computed(() => {
    if (props.readonly) return t("studio.editor.tools.readonlyReason");
    if (!props.snapshot.canComment && !props.snapshot.inComment) return t("studio.editor.tools.commentNeedSelection");
    return t("studio.editor.tools.withShortcut", {
        label: props.snapshot.inComment ? t("studio.editor.tools.commentEdit") : t("studio.editor.tools.commentAdd"),
        shortcut: "Ctrl+Alt+M",
    });
});

function handleAlignSelect(id: string): void {
    emit("align", id.slice("align:".length) as AlignOption);
}
</script>

<template>
    <div class="set-bar" :class="{'set-bar--touch': touch}" :data-touch="touch" data-studio-toolbar>
        <div role="toolbar" aria-orientation="horizontal" :aria-label="t('studio.editor.tools.toolbarLabel')" class="set-bar__toolbar flex w-full min-w-0 flex-row items-center gap-0.5">
            <div class="set-group">
                <Tooltip :text="tip(t('studio.editor.tools.undo'), 'Ctrl+Z')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-undo-2"
                            :size="btnSize"
                            :disabled="readonly || !snapshot.canUndo"
                            :aria-label="t('studio.editor.tools.undo')"
                            data-editor-action="undo"
                            data-studio-tool="undo"
                            @mousedown.prevent
                            @click="emit('action', 'undo')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.redo'), 'Ctrl+Shift+Z')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-redo-2"
                            :size="btnSize"
                            :disabled="readonly || !snapshot.canRedo"
                            :aria-label="t('studio.editor.tools.redo')"
                            data-editor-action="redo"
                            data-studio-tool="redo"
                            @mousedown.prevent
                            @click="emit('action', 'redo')"
                        />
                    </span>
                </Tooltip>
            </div>

            <Separator orientation="vertical" class="set-sep" />

            <div class="set-group">
                <Tooltip :text="t('studio.editor.tools.readonlyReason')" :disabled="!readonly">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <DropdownMenu v-model:open="headingOpen" :items="headingMenuItems" :side="menuSide" :disabled="readonly" :content-props="keepEditorFocus" @select="emit('action', $event)">
                            <Tooltip :text="tip(t('studio.editor.tools.headingMenu'))" :disabled="headingOpen">
                                <Button
                                    variant="ghost"
                                    :size="btnSize"
                                    :disabled="readonly"
                                    class="set-heading-btn"
                                    :aria-label="t('studio.editor.tools.headingMenu')"
                                    data-editor-action="heading-menu"
                                    data-studio-tool="block"
                                    @mousedown.prevent
                                >
                                    <span class="set-heading-btn__label">{{ currentHeadingLabel }}</span>
                                    <span class="i-lucide-chevron-down set-heading-btn__caret" aria-hidden="true" />
                                </Button>
                            </Tooltip>
                        </DropdownMenu>
                    </span>
                </Tooltip>
            </div>

            <Separator orientation="vertical" class="set-sep" />

            <div class="set-group">
                <Tooltip :text="tip(t('studio.editor.tools.bold'), 'Ctrl+B')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-bold"
                            :size="btnSize"
                            :variant="snapshot.bold ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.bold')"
                            :aria-pressed="snapshot.bold"
                            data-editor-action="bold"
                            data-studio-tool="bold"
                            @mousedown.prevent
                            @click="emit('action', 'bold')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.italicTip'), 'Ctrl+I')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-italic"
                            :size="btnSize"
                            :variant="snapshot.italic ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.italic')"
                            :aria-pressed="snapshot.italic"
                            data-editor-action="italic"
                            data-studio-tool="italic"
                            @mousedown.prevent
                            @click="emit('action', 'italic')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.strike'), 'Ctrl+Shift+S')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-strikethrough"
                            :size="btnSize"
                            :variant="snapshot.strike ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.strike')"
                            :aria-pressed="snapshot.strike"
                            data-editor-action="strike"
                            data-studio-tool="strike"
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
                    :disabled="readonly"
                    :button-size="btnSize"
                    :side="menuSide"
                    :touch="touch"
                    @pick-text="emit('pick-text-color', $event)"
                    @pick-highlight="emit('pick-highlight-color', $event)"
                />
            </div>

            <Separator orientation="vertical" class="set-sep" />

            <div class="set-group">
                <Tooltip :text="tip(t('studio.editor.tools.bulletList'))">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-list"
                            :size="btnSize"
                            :variant="snapshot.bulletList ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.bulletList')"
                            :aria-pressed="snapshot.bulletList"
                            data-editor-action="bullet-list"
                            data-studio-tool="bullet"
                            @mousedown.prevent
                            @click="emit('action', 'bullet-list')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.orderedList'))">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-list-ordered"
                            :size="btnSize"
                            :variant="snapshot.orderedList ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.orderedList')"
                            :aria-pressed="snapshot.orderedList"
                            data-editor-action="ordered-list"
                            data-studio-tool="ordered"
                            @mousedown.prevent
                            @click="emit('action', 'ordered-list')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.quote'))">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-quote"
                            :size="btnSize"
                            :variant="snapshot.quote ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.quote')"
                            :aria-pressed="snapshot.quote"
                            data-editor-action="quote"
                            data-studio-tool="quote"
                            @mousedown.prevent
                            @click="emit('action', 'quote')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.callout'))">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-panel-top"
                            :size="btnSize"
                            :variant="snapshot.callout ? 'accent' : 'default'"
                            :disabled="readonly"
                            :aria-label="t('studio.editor.tools.callout')"
                            :aria-pressed="snapshot.callout"
                            data-editor-action="callout"
                            data-studio-tool="callout"
                            @mousedown.prevent
                            @click="emit('action', 'callout')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="t('studio.editor.tools.readonlyReason')" :disabled="!readonly">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <DropdownMenu v-model:open="alignOpen" :items="alignMenuItems" :side="menuSide" :disabled="readonly" :content-props="keepEditorFocus" @select="handleAlignSelect">
                            <Tooltip :text="tip(t('studio.editor.tools.alignMenu'))" :disabled="alignOpen">
                                <IconButton
                                    :icon-class="currentAlignIcon"
                                    :size="btnSize"
                                    :variant="snapshot.align !== 'left' ? 'accent' : 'default'"
                                    :disabled="readonly"
                                    :aria-label="t('studio.editor.tools.alignMenu')"
                                    data-editor-action="align-menu"
                                    data-studio-tool="align"
                                    @mousedown.prevent
                                />
                            </Tooltip>
                        </DropdownMenu>
                    </span>
                </Tooltip>
            </div>

            <Separator orientation="vertical" class="set-sep" />

            <div class="set-group">
                <Tooltip :text="commentTip">
                    <span class="set-tip-host" :tabindex="commentDisabled ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-message-square-plus"
                            :size="btnSize"
                            :variant="snapshot.inComment ? 'accent' : 'default'"
                            :disabled="commentDisabled"
                            :aria-label="t('studio.editor.tools.comment')"
                            :aria-pressed="snapshot.inComment"
                            data-editor-action="comment"
                            data-studio-tool="comment"
                            data-editor-comment-trigger
                            @mousedown.prevent
                            @click="emit('action', 'comment')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="tip(t('studio.editor.tools.link'), 'Ctrl+K')">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <IconButton
                            icon-class="i-lucide-link"
                            :size="btnSize"
                            :variant="snapshot.link ? 'accent' : 'default'"
                            :disabled="readonly || !snapshot.canLink"
                            :aria-label="t('studio.editor.tools.link')"
                            :aria-pressed="snapshot.link"
                            data-editor-action="link"
                            data-studio-tool="link"
                            @mousedown.prevent
                            @click="emit('action', 'link')"
                        />
                    </span>
                </Tooltip>
                <Tooltip :text="t('studio.editor.tools.readonlyReason')" :disabled="!readonly">
                    <span class="set-tip-host" :tabindex="readonly ? 0 : undefined">
                        <DropdownMenu v-model:open="moreOpen" :items="moreMenuItems" :side="menuSide" align="end" :disabled="readonly" :content-props="keepEditorFocus" @select="emit('action', $event)">
                            <Tooltip :text="tip(t('studio.editor.tools.moreMenu'))" :disabled="moreOpen">
                                <IconButton
                                    icon-class="i-lucide-ellipsis"
                                    :size="btnSize"
                                    :variant="snapshot.ruby || snapshot.bilingual || snapshot.highlight ? 'accent' : 'default'"
                                    :disabled="readonly"
                                    :aria-label="t('studio.editor.tools.moreMenu')"
                                    data-editor-action="more-menu"
                                    data-studio-tool="more"
                                    @mousedown.prevent
                                />
                            </Tooltip>
                        </DropdownMenu>
                    </span>
                </Tooltip>
            </div>
        </div>
    </div>
</template>

<style scoped>
.set-bar {
    min-width: 0;
    max-width: 100%;
    user-select: none;
}

.set-bar__toolbar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: nowrap;
}

.set-group {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
}

.set-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.set-sep {
    height: 18px;
    margin-inline: var(--space-2);
}

.set-heading-btn {
    min-width: 72px;
    justify-content: space-between;
    font-weight: var(--weight-normal);
}

.set-heading-btn__label {
    white-space: nowrap;
}

.set-heading-btn__caret {
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-left: var(--space-1);
}

/* 触控：按钮 44 像素，一排放不下时条内自己横向滚动，不撑宽外层。 */
.set-bar--touch {
    overflow-x: auto;
    overflow-y: visible;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
}

.set-bar--touch::-webkit-scrollbar {
    display: none;
}

.set-bar--touch .set-bar__toolbar {
    width: max-content;
    min-width: 100%;
}

.set-bar--touch .set-sep {
    height: 24px;
}
</style>
