<script setup lang="ts">
/** Markdown 编辑器的固定工具栏（同名 .md）。 */
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, inject, onBeforeUnmount, onMounted, ref, useTemplateRef} from "vue";

import {EDITING_ACTIONS, EDITOR_TOOLBAR_POINT} from "nbook/plugins/editor/shared/contracts";
import type {EditingActionId, EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";

import {useMarkdownColors} from "../../colors";
import {markdownStickerPickerKey} from "../../parts/stickers";
import {blockMenuItems} from "./block-menu";
import MarkdownBlockTypeMenu from "./MarkdownBlockTypeMenu.vue";
import MarkdownColorButton from "./MarkdownColorButton.vue";
import {HIGHLIGHT_COLORS, TEXT_COLORS} from "./palette";
import type {PaletteColor} from "./palette";

const props = defineProps<{editing: EditorEditing; menus: EditorMenus; readonly: boolean}>();
const emit = defineEmits<{(event: "prompt", action: PromptAction): void; (event: "refocus"): void}>();

/** 要先开卡片再执行的动作：点按钮不直接执行命令，由菜单层开卡片或选择器（输出 9、52、54、62）。 */
type PromptAction = "ruby" | "bilingual" | "link" | "image" | "sticker";
const PROMPTS: ReadonlySet<string> = new Set<PromptAction>(["ruby", "bilingual", "link", "image", "sticker"]);
/** 没装表情包插件时没有“表情”按钮（输出 1、62）。 */
const hasStickers = inject(markdownStickerPickerKey, null) !== null;

const remembered = useMarkdownColors();

/** 版面用的定值：工具栏里的控件都是 26px（根上把 `--control-h-sm` 定成 26px，见样式），按钮之间 gap 2px，分隔线连两侧 9px，“⋯”占一个按钮；颜色按钮多一个 14px 的箭头。 */
const BUTTON = 28;
const COLOR = 42;
const BLOCK = 78;
const ALIGN = 42;
const SEPARATOR = 11;

type Item =
    | {readonly kind: "action"; readonly action: EditingActionId}
    | {readonly kind: "command"; readonly id: string; readonly command: string; readonly icon: string; readonly title: string; readonly enabled: boolean}
    | {readonly kind: "block"}
    | {readonly kind: "color"; readonly action: "text-color" | "highlight"}
    | {readonly kind: "align"}
    | {readonly kind: "contributed"; readonly id: string; readonly label: string; readonly icon: string; readonly enabled: boolean}
    | {readonly kind: "separator"};

const widthOf = (item: Item): number => {
    if (item.kind === "separator") return SEPARATOR;
    if (item.kind === "block") return BLOCK;
    if (item.kind === "align") return ALIGN;
    if (item.kind === "color") return COLOR;
    return BUTTON;
};

const separator: Item = {kind: "separator"};
const action = (id: EditingActionId): Item => ({kind: "action", action: id});
const history = (command: "undo" | "redo", icon: string): Item => ({kind: "command", id: command, command: `nbook.edit.${command}`, icon, title: props.menus.title(command), enabled: props.editing.enabled(command)});

/** 决定 6 的顺序（输出 1）。 */
const items = computed<ReadonlyArray<Item>>(() => {
    const contributed = props.menus.contributed(EDITOR_TOOLBAR_POINT).flat().filter((entry) => entry.placement === "inline");
    return [
        history("undo", "i-lucide-undo-2"),
        history("redo", "i-lucide-redo-2"),
        separator,
        {kind: "block"},
        separator,
        action("bold"), action("italic"), action("strike"), action("code"),
        separator,
        {kind: "color", action: "text-color"}, {kind: "color", action: "highlight"},
        separator,
        action("link"), action("image"), ...(hasStickers ? [action("sticker")] : []),
        separator,
        action("bullet-list"), action("ordered-list"), action("task-list"),
        separator,
        action("quote"), action("callout"), action("code-block"),
        separator,
        {kind: "align"}, action("clear-format"),
        ...contributed.map((entry): Item => ({kind: "contributed", id: entry.id, label: entry.label, icon: entry.icon ?? "", enabled: entry.enabled})),
    ];
});

const bar = useTemplateRef<HTMLElement>("bar");
const available = ref(Number.POSITIVE_INFINITY);
let observer: ResizeObserver | null = null;
onMounted(() => {
    if (bar.value === null) return;
    observer = new ResizeObserver(([entry]) => {
        if (entry !== undefined) available.value = entry.contentRect.width;
    });
    observer.observe(bar.value);
});
onBeforeUnmount(() => observer?.disconnect());

/** 全部放下要多宽：并入面包屑、底部浮条时工具栏不占满一行，按它定宽，放不下才收。 */
const needed = computed(() => items.value.reduce((sum, item) => sum + widthOf(item), BUTTON) + 4);
const placement = computed(() => props.menus.toolbarPlacement.value);

/** 从左往右放，放不下的都收进“⋯”；末尾留一个“⋯”的宽度。分隔线不留在收起处的末尾。 */
const fit = computed(() => {
    const room = available.value - BUTTON;
    let used = 0;
    let count = 0;
    for (const item of items.value) {
        used += widthOf(item);
        if (used > room) break;
        count += 1;
    }
    const visible = items.value.slice(0, count);
    while (visible.at(-1)?.kind === "separator") visible.pop();
    return {visible, hidden: items.value.slice(count)};
});

const ALIGNS = ["left", "center", "right", "justify"] as const;
const alignMenu = computed<DropdownMenuItemData[]>(() => ALIGNS.map((value) => ({
    id: value,
    label: props.menus.label(`align-${value}`),
    iconClass: `i-lucide-align-${value === "justify" ? "justify" : value}`,
    disabled: props.readonly || !props.editing.enabled("align"),
})));

const itemOf = (id: EditingActionId): DropdownMenuItemData => ({
    id,
    label: props.menus.title(id),
    iconClass: EDITING_ACTIONS[id].icon,
    disabled: props.readonly || !props.editing.enabled(id),
    ...(props.menus.shortcut(id) === null ? {} : {shortcut: props.menus.shortcut(id) as string}),
});

/** “⋯”：收起来的项，加上决定 6 里常驻“⋯”的那几个（上标、下标、分割线、注音、双语）与贡献的 `menu` 项。 */
const moreMenu = computed<DropdownMenuItemData[]>(() => {
    const hidden = fit.value.hidden.flatMap((item): DropdownMenuItemData[] => {
        switch (item.kind) {
            case "action": return [itemOf(item.action)];
            case "command": return [{id: `command:${item.command}`, label: item.title, iconClass: item.icon, disabled: props.readonly || !item.enabled}];
            case "block": return blockMenuItems(props.editing, props.menus, props.readonly);
            case "align": return alignMenu.value.map((entry) => ({...entry, id: `align:${entry.id}`}));
            case "color": return [{
                id: item.action,
                label: props.menus.title(item.action),
                iconClass: EDITING_ACTIONS[item.action].icon,
                disabled: props.readonly || !props.editing.enabled(item.action),
                children: [{id: `color:${item.action}:`, label: props.menus.label("colorNone")}, ...colors(item.action).map((color) => ({id: `color:${item.action}:${color.value}`, label: props.menus.label(`color-${color.id}`)}))],
            }];
            case "contributed": return [{id: `contributed:${item.id}`, label: item.label, iconClass: item.icon, disabled: !item.enabled}];
            case "separator": return [];
        }
    });
    const always = (["superscript", "subscript", "divider", "ruby", "bilingual", "properties"] as const).map(itemOf);
    const menuEntries = props.menus.contributed(EDITOR_TOOLBAR_POINT).flat().filter((entry) => entry.placement === "menu").map((entry): DropdownMenuItemData => ({id: `contributed:${entry.id}`, label: entry.label, ...(entry.icon === null ? {} : {iconClass: entry.icon}), disabled: !entry.enabled}));
    const sections = [hidden, always, menuEntries].filter((section) => section.length > 0);
    return sections.flatMap((section, index) => (index === 0 ? section : [{id: `sep-${String(index)}`, label: "", separator: true}, ...section]));
});

/**
 * 菜单关闭时原语把焦点还给触发按钮，而且在动画之后：选了一项时要留在正文（输出 5），不能让它抢走用户接着点进正文的焦点。
 * 选了要输入的项时焦点在输入框上，也不动。没选（Esc、点外面）时按原语的规则。
 */
let afterSelect: "refocus" | "keep" | null = null;
const dropdownProps = {
    onCloseAutoFocus: (event: Event): void => {
        if (afterSelect === null) return;
        event.preventDefault();
        if (afterSelect === "refocus") emit("refocus");
        afterSelect = null;
    },
};
function onAlignSelect(value: string): void {
    afterSelect = "refocus";
    props.menus.run("align", {value});
}

function onMore(id: string): void {
    afterSelect = PROMPTS.has(id) ? "keep" : "refocus";
    if (id.startsWith("command:")) props.menus.execute(id.slice("command:".length));
    else if (id.startsWith("contributed:")) props.menus.runContributed(EDITOR_TOOLBAR_POINT, id.slice("contributed:".length));
    else if (id.startsWith("align:")) props.menus.run("align", {value: id.slice("align:".length)});
    else if (id.startsWith("color:")) {
        const [, action, color] = id.split(":") as [string, "text-color" | "highlight", string];
        props.menus.run(action, {color: color === "" ? null : color});
        // 与颜色按钮的色板一样记住，宽了以后按钮上是这次的颜色。
        if (color !== "") remembered.remember(action, color);
    }
    else if (PROMPTS.has(id)) emit("prompt", id as PromptAction);
    else props.menus.run(id as EditingActionId);
}

const buttonTitle = (id: EditingActionId): string => {
    const shortcut = props.menus.shortcut(id);
    return shortcut === null ? props.menus.title(id) : `${props.menus.title(id)} (${shortcut})`;
};

const colors = (id: "text-color" | "highlight"): ReadonlyArray<PaletteColor> => (id === "text-color" ? TEXT_COLORS : HIGHLIGHT_COLORS);
</script>

<template>
    <div
        ref="bar"
        class="markdown-toolbar"
        :class="[`markdown-toolbar--${placement}`, placement === 'bottom' ? 'nb-ui-popover-surface' : 'nb-ui-expand']"
        :style="placement === 'full' ? {} : {flexBasis: `${needed}px`, width: `${needed}px`}"
        @mousedown.prevent
    >
        <div role="toolbar" aria-orientation="horizontal" :aria-label="props.menus.label('toolbar')" class="markdown-toolbar__row flex w-full min-w-0 flex-row items-center gap-0.5">
            <template v-for="(item, index) in fit.visible" :key="index">
                <span v-if="item.kind === 'separator'" class="markdown-toolbar__sep mx-1 h-4 w-px shrink-0 bg-[var(--divider)]" aria-hidden="true" />
                <IconButton
                    v-else-if="item.kind === 'action'"
                    size="sm"
                    :variant="props.editing.active(item.action) ? 'accent' : 'default'"
                    :title="buttonTitle(item.action)"
                    :aria-label="props.menus.title(item.action)"
                    :aria-pressed="'format' in EDITING_ACTIONS[item.action] ? props.editing.active(item.action) : undefined"
                    :icon-class="EDITING_ACTIONS[item.action].icon"
                    :disabled="props.readonly || !props.editing.enabled(item.action)"
                    @click="PROMPTS.has(item.action) ? emit('prompt', item.action as PromptAction) : props.menus.run(item.action)"
                />
                <IconButton
                    v-else-if="item.kind === 'command'"
                    size="sm"
                    :title="item.title"
                    :icon-class="item.icon"
                    :disabled="props.readonly || !item.enabled"
                    @click="props.menus.execute(item.command)"
                />
                <MarkdownBlockTypeMenu v-else-if="item.kind === 'block'" :editing="props.editing" :menus="props.menus" :readonly="props.readonly" @refocus="emit('refocus')" />
                <MarkdownColorButton v-else-if="item.kind === 'color'" :action="item.action" :editing="props.editing" :menus="props.menus" :readonly="props.readonly" />
                <DropdownMenu v-else-if="item.kind === 'align'" :items="alignMenu" :content-props="dropdownProps" @select="onAlignSelect">
                    <button type="button" class="markdown-toolbar__align nb-ui-focus-ring" :disabled="props.readonly || !props.editing.enabled('align')" :title="props.menus.title('align')" :aria-label="props.menus.title('align')">
                        <span class="i-lucide-align-left h-4 w-4" aria-hidden="true" />
                        <span class="i-lucide-chevron-down h-3 w-3 text-[var(--text-secondary)]" aria-hidden="true" />
                    </button>
                </DropdownMenu>
                <IconButton
                    v-else-if="item.kind === 'contributed'"
                    size="sm"
                    :title="item.label"
                    :icon-class="item.icon"
                    :disabled="!item.enabled"
                    @click="props.menus.runContributed(EDITOR_TOOLBAR_POINT, item.id)"
                />
            </template>
            <DropdownMenu :root-class="placement === 'full' ? '' : 'ml-auto'" :items="moreMenu" align="end" :content-props="dropdownProps" @select="onMore">
                <IconButton size="sm" icon-class="i-lucide-ellipsis" :title="props.menus.label('more')" :aria-label="props.menus.label('more')" />
            </DropdownMenu>
        </div>
    </div>
</template>

<style scoped>
.markdown-toolbar {
    /* 工具栏按 26px 的控件算哪些放得下（脚本里的 BUTTON 等定值），IconButton 的 sm 跟这个变量走：这里定死，主题把控件改高时工具栏不跟，按钮不会多出宽度被裁。 */
    --control-h-sm: 26px;

    box-sizing: border-box;
    /* 工具栏是框架，不供选字（nb-ui 规范的“文字能否选中”）。 */
    user-select: none;
    flex-shrink: 0;
}

/* 通栏：分隔线贯通这一列，不再是悬在中间的一条；按钮居中，和正文的版心同一条中轴，“⋯”跟着按钮，不孤零零地落在最右。 */
.markdown-toolbar--full {
    width: 100%;
    padding-inline: 8px;
    border-bottom: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 70%, transparent);
}

.markdown-toolbar--full .markdown-toolbar__row {
    justify-content: center;
}

/* 并入面包屑那一行：28px 轻条，用柔和留白取代密集竖线，放不下时比面包屑先收。 */
.markdown-toolbar--merged {
    flex-shrink: 1;
    min-width: 0;
    padding-inline: 4px 8px;
}

.markdown-toolbar--merged .markdown-toolbar__row {
    height: 28px;
}

.markdown-toolbar--merged .markdown-toolbar__sep {
    height: 12px;
    background: color-mix(in srgb, var(--divider) 55%, transparent);
}

/* 底部浮条：正文底部的留白比它高，滚到底时不挡最后一行；给底边 24px 的行内编辑器小拉手留空。 */
.markdown-toolbar--bottom {
    position: absolute;
    bottom: 30px;
    left: 50%;
    z-index: 2;
    max-width: calc(100% - 32px);
    padding-inline: 8px;
    transform: translateX(-50%);
}

.markdown-toolbar__row {
    height: 36px;
    flex-wrap: nowrap;
    overflow: hidden;
}

.markdown-toolbar__align {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    height: 26px;
    border-radius: var(--radius-control);
    color: var(--text-main);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-toolbar__align {
    width: 40px;
    justify-content: center;
    color: var(--text-secondary);
}

.markdown-toolbar__align:not(:disabled):hover {
    background: var(--bg-hover);
}

.markdown-toolbar__align:disabled {
    cursor: not-allowed;
    opacity: 0.4;
}
</style>
