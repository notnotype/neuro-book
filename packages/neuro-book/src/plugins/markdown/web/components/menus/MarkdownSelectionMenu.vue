<script setup lang="ts">
/** 选区菜单的那一行（同名 .md）。 */
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";

import {EDITING_ACTIONS, EDITOR_SELECTION_POINT} from "nbook/plugins/editor/shared/contracts";
import type {EditingActionId, EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import {useMarkdownColors} from "../../colors";
import {blockMenuItems} from "./block-menu";
import type {InlineAiAction} from "./inline-ai/entries";
import {INLINE_PRESETS} from "./inline-ai/presets";
import MarkdownBlockTypeMenu from "./MarkdownBlockTypeMenu.vue";
import MarkdownColorButton from "./MarkdownColorButton.vue";
import {HIGHLIGHT_COLORS, TEXT_COLORS} from "./palette";

type PromptAction = "ruby" | "comment" | "link";

const props = defineProps<{
    editing: EditorEditing;
    menus: EditorMenus;
    readonly: boolean;
    /** 正文里 AI 的入口；没有（没装、作者选了“纯手搓”）为 null。 */
    ai: {readonly shortcut: string; /** 有写作搭子可以转交。 */ readonly handoff: boolean} | null;
    /** 这一行最多能有多宽；放不下的从右往左收进“⋯”。 */
    room: number;
}>();
const emit = defineEmits<{(event: "prompt", action: PromptAction): void; (event: "ai", action: InlineAiAction): void; (event: "refocus"): void; /** 焦点离开了其中一个按钮（可能到了旁边那个）。 */ (event: "left"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
const remembered = useMarkdownColors();

/** 要先开卡片的动作：点了不直接执行，由菜单层开卡片。 */
const PROMPTS: ReadonlySet<string> = new Set<PromptAction>(["ruby", "comment", "link"]);

type Item =
    | {readonly kind: "block"; readonly key: string}
    | {readonly kind: "action"; readonly key: string; readonly action: EditingActionId}
    | {readonly kind: "color"; readonly key: string; readonly action: "text-color" | "highlight"}
    | {readonly kind: "contributed"; readonly key: string; readonly id: string; readonly label: string; readonly icon: string; readonly enabled: boolean};

const action = (id: EditingActionId): Item => ({kind: "action", key: id, action: id});
const color = (id: "text-color" | "highlight"): Item => ({kind: "color", key: id, action: id});
/** 一组一组排（输出 6）；组与组之间只留空。 */
const groups = computed<ReadonlyArray<readonly Item[]>>(() => [
    [{kind: "block", key: "block"} as const],
    [action("bold"), action("italic"), action("strike"), action("code")],
    [action("link"), color("text-color"), color("highlight")],
    [action("ruby"), action("comment"), action("clear-format")],
    props.menus.contributed(EDITOR_SELECTION_POINT).flat().map((entry): Item => ({kind: "contributed", key: `contributed:${entry.id}`, id: entry.id, label: entry.label, icon: entry.icon ?? "i-lucide-puzzle", enabled: entry.enabled})),
].filter((group) => group.length > 0));
const items = computed(() => groups.value.flatMap((group) => group.map((item, index) => ({item, lead: index === 0}))));

/**
 * 每一项的右缘离这一行左缘多远：先全部画出来量一遍，再决定收哪几项。画出来与收进去在同一帧里，看不到闪。项变了（插件上下线、换了
 * 显示语言）要重量，量之前为 null、全部画着。
 */
const edges = ref<readonly number[] | null>(null);
const row = useTemplateRef<HTMLElement>("row");
function measure(): void {
    if (row.value === null) return;
    edges.value = [...row.value.querySelectorAll<HTMLElement>("[data-selection-item]")].map((element) => element.offsetLeft + element.offsetWidth);
}
onMounted(measure);
watch(() => [items.value.map(({item}) => item.key).join(), props.ai !== null, text("ai.rewrite"), props.menus.title("paragraph")].join("|"), () => {
    edges.value = null;
    void nextTick(measure);
}, {flush: "post"});

/** 这一行右边的内边距，与“⋯”连它前面的空一共占多宽；和样式里的一致。 */
const PAD = 4;
const MORE = 7 + 28;
const shown = computed(() => {
    const all = edges.value;
    if (all === null || (all.at(-1) ?? 0) + PAD <= props.room) return items.value.length;
    return all.filter((edge) => edge + MORE + PAD <= props.room).length;
});
const hidden = computed(() => items.value.slice(shown.value).map(({item}) => item));

/** 有“此刻带着”的说法的：批注与清除格式只是动作，没有按下的样子。 */
const hasState = (id: EditingActionId): boolean => id !== "comment" && id !== "clear-format";
const itemOf = (id: EditingActionId): DropdownMenuItemData => ({
    id,
    label: props.menus.title(id),
    iconClass: EDITING_ACTIONS[id].icon,
    disabled: !props.editing.enabled(id),
    ...(hasState(id) ? {type: "checkbox" as const, checked: props.editing.active(id)} : {}),
    ...(props.menus.shortcut(id) === null ? {} : {shortcut: props.menus.shortcut(id) as string}),
});
const moreMenu = computed(() => hidden.value.flatMap((item): DropdownMenuItemData[] => {
    if (item.kind === "action") return [itemOf(item.action)];
    if (item.kind === "contributed") return [{id: item.key, label: item.label, iconClass: item.icon, disabled: !item.enabled}];
    if (item.kind === "block") return [{id: "block", label: props.menus.label("blockType"), iconClass: "i-lucide-pilcrow", children: blockMenuItems(props.editing, props.menus, props.readonly)}];
    const colors = item.action === "text-color" ? TEXT_COLORS : HIGHLIGHT_COLORS;
    return [{
        id: item.action,
        label: props.menus.title(item.action),
        iconClass: EDITING_ACTIONS[item.action].icon,
        disabled: !props.editing.enabled(item.action),
        children: [{id: `color:${item.action}:`, label: props.menus.label("colorNone")}, ...colors.map((entry) => ({id: `color:${item.action}:${entry.value}`, label: props.menus.label(`color-${entry.id}`)}))],
    }];
}));
/** 收起来的格式里有此刻带着的：“⋯”上亮一点，不用打开也知道。 */
const hiddenActive = computed(() => hidden.value.some((item) => item.kind === "action" && props.editing.active(item.action)));

function run(id: EditingActionId): void {
    if (PROMPTS.has(id)) emit("prompt", id as PromptAction);
    else props.menus.run(id);
}
function onMore(id: string): void {
    handedOver = PROMPTS.has(id);
    if (id.startsWith("contributed:")) props.menus.runContributed(EDITOR_SELECTION_POINT, id.slice("contributed:".length));
    else if (id.startsWith("color:")) {
        const [, target, value] = id.split(":") as [string, "text-color" | "highlight", string];
        props.menus.run(target, {color: value === "" ? null : value});
        // 与色板一样记住：宽了以后按钮上是这次的颜色。
        if (value !== "") remembered.remember(target, value);
    } else run(id as EditingActionId);
}

const aiMenu = computed<DropdownMenuItemData[]>(() => [
    ...INLINE_PRESETS.map((preset) => ({id: preset.id, label: text(`ai.preset.${preset.id}.name`), iconClass: "i-lucide-sparkles", ...(preset.completes ? {shortcut: text("ai.preset.needsWords")} : {})})),
    ...(props.ai?.handoff === true ? [{id: "sep", label: "", separator: true}, {id: "handoff", label: text("ai.handoff"), iconClass: "i-lucide-message-circle"}] : []),
]);

/**
 * 下拉传送到 body：带上标记，焦点在里面时菜单留着。收起后焦点不还给按钮：开了改写框或卡片时由它们自己接走，别的（换了格式、
 * Esc）回正文，否则菜单会以为作者离开了正文而收起。
 */
let handedOver = false;
const layerProps = {
    "data-markdown-menu-layer": "",
    onCloseAutoFocus: (event: Event): void => {
        event.preventDefault();
        if (!handedOver) emit("refocus");
        handedOver = false;
    },
};
function onAi(id: string): void {
    handedOver = true;
    emit("ai", id as InlineAiAction);
}

/** 左右键在这一行里走，Home、End 到两头；Esc 回正文（Alt+F10 进来，见 `MarkdownMenus.vue`）。下拉开着时键归下拉，它在 body 里。 */
function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        emit("refocus");
        return;
    }
    const buttons = [...(row.value?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const to = {ArrowLeft: at <= 0 ? buttons.length - 1 : at - 1, ArrowRight: (at + 1) % buttons.length, Home: 0, End: buttons.length - 1}[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault();
    buttons[to]?.focus({preventScroll: true});
}
defineExpose({focus: () => row.value?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({preventScroll: true})});

const buttonTitle = (id: EditingActionId): string => {
    const shortcut = props.menus.shortcut(id);
    return shortcut === null ? props.menus.title(id) : `${props.menus.title(id)} (${shortcut})`;
};
</script>

<template>
    <div ref="row" role="toolbar" aria-orientation="horizontal" :aria-label="props.menus.label('selection')" class="markdown-selection-menu" data-markdown-selection-menu data-markdown-menu-layer @keydown="onKeydown" @focusout="emit('left')">
        <div v-if="props.ai !== null" class="markdown-selection-menu__ai">
            <button type="button" class="markdown-selection-menu__rewrite nb-ui-focus-ring" :title="`${text('ai.rewrite')} (${props.ai.shortcut})`" data-inline-ai-entry="rewrite" @click="emit('ai', 'rewrite')">
                <span class="i-lucide-sparkles" aria-hidden="true" />
                <span>{{ text("ai.rewrite") }}</span>
            </button>
            <DropdownMenu :items="aiMenu" :content-props="layerProps" @select="onAi">
                <button type="button" class="markdown-selection-menu__caret nb-ui-focus-ring" :title="text('ai.moreWays')" :aria-label="text('ai.moreWays')" data-inline-ai-more>
                    <span class="i-lucide-chevron-down" aria-hidden="true" />
                </button>
            </DropdownMenu>
        </div>
        <span v-if="props.ai !== null" class="markdown-selection-menu__divider" aria-hidden="true" />
        <span v-for="{item, lead} in items.slice(0, shown)" :key="item.key" class="markdown-selection-menu__item" :data-lead="lead ? '' : undefined" :data-selection-item="item.key">
            <MarkdownBlockTypeMenu v-if="item.kind === 'block'" :editing="props.editing" :menus="props.menus" :readonly="props.readonly" in-selection-menu @refocus="emit('refocus')" />
            <MarkdownColorButton v-else-if="item.kind === 'color'" :action="item.action" :editing="props.editing" :menus="props.menus" :readonly="props.readonly" in-selection-menu />
            <IconButton
                v-else-if="item.kind === 'action'"
                size="sm"
                class="markdown-selection-menu__button"
                :variant="props.editing.active(item.action) ? 'accent' : 'default'"
                :icon-class="EDITING_ACTIONS[item.action].icon"
                :title="buttonTitle(item.action)"
                :aria-label="props.menus.title(item.action)"
                :aria-pressed="hasState(item.action) ? props.editing.active(item.action) : undefined"
                :disabled="!props.editing.enabled(item.action)"
                @click="run(item.action)"
            />
            <IconButton v-else size="sm" class="markdown-selection-menu__button" :icon-class="item.icon" :title="item.label" :aria-label="item.label" :disabled="!item.enabled" @click="props.menus.runContributed(EDITOR_SELECTION_POINT, item.id)" />
        </span>
        <DropdownMenu v-if="hidden.length > 0" root-class="markdown-selection-menu__more" :items="moreMenu" align="end" :content-props="layerProps" @select="onMore">
            <IconButton size="sm" class="markdown-selection-menu__button" icon-class="i-lucide-ellipsis" :title="props.menus.label('more')" :aria-label="props.menus.label('more')" :data-active-inside="hiddenActive ? '' : undefined" data-selection-more />
        </DropdownMenu>
    </div>
</template>

<style scoped>
.markdown-selection-menu {
    position: relative;
    display: flex;
    align-items: center;
    height: 36px;
    padding: 3px 4px;
    white-space: nowrap;
}

.markdown-selection-menu__ai,
.markdown-selection-menu__item {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
}

/* 组内挨着，组与组之间空出一截；整行只有“改写”后面一条线。 */
.markdown-selection-menu__item {
    margin-inline-start: 1px;
}

.markdown-selection-menu__item[data-lead],
.markdown-selection-menu :deep(.markdown-selection-menu__more) {
    margin-inline-start: 7px;
}

.markdown-selection-menu > .markdown-selection-menu__divider + .markdown-selection-menu__item,
.markdown-selection-menu > .markdown-selection-menu__item:first-child {
    margin-inline-start: 0;
}

.markdown-selection-menu__divider {
    flex-shrink: 0;
    width: 1px;
    height: 14px;
    margin: 0 5px 0 6px;
    background: var(--divider);
}

.markdown-selection-menu__ai {
    border-radius: 6px;
    color: var(--accent-text);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-selection-menu__ai:hover {
    background: color-mix(in srgb, var(--accent-main) 7%, transparent);
}

.markdown-selection-menu__rewrite,
.markdown-selection-menu__caret {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 30px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-selection-menu__rewrite {
    gap: 5px;
    padding: 0 6px 0 8px;
    border-radius: 6px 3px 3px 6px;
    /* 13px 字、15px 图标：这一行悬在 17px 的正文上，比界面别处小半档才不抢（定稿）。 */
    font-size: 13px;
    font-weight: 600;
}

.markdown-selection-menu__rewrite > :first-child {
    width: 14px;
    height: 14px;
    color: var(--accent-main);
}

.markdown-selection-menu__caret {
    width: 20px;
    border-radius: 3px 6px 6px 3px;
    color: color-mix(in srgb, var(--accent-text) 74%, transparent);
}

.markdown-selection-menu__caret > span {
    width: 11px;
    height: 11px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.markdown-selection-menu__caret[aria-expanded="true"] > span {
    transform: rotate(180deg);
}

.markdown-selection-menu__rewrite:hover,
.markdown-selection-menu__caret:hover,
.markdown-selection-menu__caret[aria-expanded="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.markdown-selection-menu :deep(.markdown-selection-menu__button) {
    position: relative;
    width: 28px;
    height: 30px;
    border-radius: 6px;
}

/* 按图标自己的尺寸给：按钮里的图标按字号放大四分之一，写字号对不上定稿。 */
.markdown-selection-menu :deep(.markdown-selection-menu__button [class*="i-lucide-"]) {
    width: 15px;
    height: 15px;
}

/* 收起来的格式里有此刻带着的。 */
.markdown-selection-menu :deep([data-selection-more])::after {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--accent-main);
    content: "";
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.markdown-selection-menu :deep([data-selection-more][data-active-inside])::after {
    opacity: 1;
}
</style>
