<script setup lang="ts">
/**
 * 写作台编辑器的工具条与全部浮层的装配：把控制器（`use-editor-tools.ts`）的状态接给 `StudioEditorToolbar` 与
 * `StudioEditorOverlays`。外壳把它放在工具条该在的位置；浮层都传送到 `body`，不占这里的版面。
 * `editor` 来自 `StudioEditor` 暴露的 `editor`（切章重建时变），`scroller` 是稿面的滚动容器。
 */
import type {Editor} from "@tiptap/core";
import {computed, onBeforeUnmount, onMounted, shallowRef, toRef, useId, useTemplateRef} from "vue";

import {useNovelsText} from "../../text";
import {resolveThemePalettes} from "./editor-palette";
import type {PaletteSwatch} from "./editor-tools-model";
import StudioEditorOverlays from "./StudioEditorOverlays.vue";
import StudioEditorToolbar from "./StudioEditorToolbar.vue";
import {useEditorTools} from "./use-editor-tools";

const props = withDefaults(
    defineProps<{
        editor: Editor | null;
        scroller?: HTMLElement | null;
        readonly?: boolean;
        touch?: boolean;
        /** 工具条与软键盘盖在稿面底部的高度（像素）：浮层的锚点避开它。 */
        bottomReserve?: number;
    }>(),
    {scroller: null, readonly: false, touch: false, bottomReserve: 0},
);

const t = useNovelsText();
const root = useTemplateRef<HTMLElement>("root");
const overlays = useTemplateRef<{contains: (node: Node | null) => boolean}>("overlays");
const slashMenuId = `studio-slash-${useId()}`;

const tools = useEditorTools({
    editor: toRef(props, "editor"),
    scroller: toRef(props, "scroller"),
    readonly: toRef(props, "readonly"),
    touch: toRef(props, "touch"),
    bottomReserve: toRef(props, "bottomReserve"),
    slashMenuId,
    t,
});
const {
    snapshot,
    overlayCapPx,
    slashActiveId,
    slashGroups,
    slashAnchor,
    slashSide,
    dialectBlock,
    dialectAnchor,
    dialectFocusRequest,
    rubyOpen,
    rubyAnchor,
    rubyInitial,
    rubyCanRemove,
    commentOpen,
    commentAnchor,
    commentState,
    commentItems,
    commentQuote,
    linkOpen,
    linkAnchor,
    linkNeedLabel,
    linkInitialLabel,
    linkInitialHref,
    linkCanRemove,
    linkFailure,
} = tools;

const commentMode = computed(() => commentState.value?.mode ?? "view");
const commentCursorIndex = computed(() => commentState.value?.cursorIndex ?? 0);
const commentIsNew = computed(() => commentState.value?.isNew ?? false);
const commentInitialBody = computed(() => commentState.value?.initialBody ?? "");

// 色板按主题变量采样；主题切换（根元素的类、`data-theme` 或内联样式变了）后重采。
const textColors = shallowRef<PaletteSwatch[]>([]);
const highlightColors = shallowRef<PaletteSwatch[]>([]);
let themeObserver: MutationObserver | null = null;

function refreshPalettes(): void {
    const host = root.value;
    if (host === null) return;
    const palettes = resolveThemePalettes(host);
    textColors.value = palettes.text;
    highlightColors.value = palettes.highlight;
}

onMounted(() => {
    tools.bindOverlayContains((node) => overlays.value?.contains(node) ?? false);
    refreshPalettes();
    if (typeof MutationObserver !== "undefined") {
        themeObserver = new MutationObserver(refreshPalettes);
        themeObserver.observe(document.documentElement, {attributes: true, attributeFilter: ["class", "style", "data-theme"]});
    }
});
onBeforeUnmount(() => {
    themeObserver?.disconnect();
    themeObserver = null;
});

function setDialectPinned(active: boolean): void {
    tools.dialectPinned.value = active;
}

function clearLinkFailure(): void {
    tools.linkFailure.value = null;
}

defineExpose({
    /** 手机上没有键盘的 `/`：在光标处打开斜杠块菜单。 */
    openSlashMenu: tools.openSlashMenu,
    /** 外壳在切章、保存、失焦等时机收起全部卡片。 */
    closeAllCards: tools.closeAllCards,
});
</script>

<template>
    <div ref="root" class="set-tools" data-studio-tools>
        <StudioEditorToolbar
            :snapshot="snapshot"
            :readonly="readonly"
            :touch="touch"
            :text-colors="textColors"
            :highlight-colors="highlightColors"
            @action="tools.runAction"
            @align="tools.handleAlignChange"
            @pick-text-color="tools.handlePickTextColor"
            @pick-highlight-color="tools.handlePickHighlightColor"
        />
        <StudioEditorOverlays
            ref="overlays"
            :touch="touch"
            :readonly="readonly"
            :overlay-cap-px="overlayCapPx"
            :slash-menu-id="slashMenuId"
            :slash-groups="slashGroups"
            :slash-active-id="slashActiveId"
            :slash-anchor="slashAnchor"
            :slash-side="slashSide"
            :dialect-block="dialectBlock"
            :dialect-anchor="dialectAnchor"
            :dialect-focus-request="dialectFocusRequest"
            :ruby-open="rubyOpen"
            :ruby-anchor="rubyAnchor"
            :ruby-initial="rubyInitial"
            :ruby-can-remove="rubyCanRemove"
            :comment-open="commentOpen"
            :comment-anchor="commentAnchor"
            :comment-mode="commentMode"
            :comment-items="commentItems"
            :comment-cursor-index="commentCursorIndex"
            :comment-is-new="commentIsNew"
            :comment-initial-body="commentInitialBody"
            :comment-quote="commentQuote"
            :link-open="linkOpen"
            :link-anchor="linkAnchor"
            :link-need-label="linkNeedLabel"
            :link-initial-label="linkInitialLabel"
            :link-initial-href="linkInitialHref"
            :link-can-remove="linkCanRemove"
            :link-failure="linkFailure"
            @slash-select="tools.handleSlashSelect"
            @slash-highlight="slashActiveId = $event"
            @update-callout="tools.handleUpdateCallout"
            @update-bilingual="tools.handleUpdateBilingual"
            @update-align="tools.handleAlignChange"
            @unwrap-dialect="tools.handleUnwrapDialect"
            @dialect-focus="setDialectPinned"
            @focus-editor="tools.focusEditor"
            @ruby-save="tools.handleRubySave"
            @ruby-remove="tools.handleRubyRemove"
            @ruby-close="tools.closeAllCards(true)"
            @comment-step="tools.handleCommentStep"
            @comment-start-edit="tools.handleCommentStartEdit"
            @comment-save="tools.handleCommentSave"
            @comment-delete="tools.handleCommentDelete"
            @comment-close="tools.closeAllCards(true)"
            @link-save="tools.handleLinkSave"
            @link-input="clearLinkFailure"
            @link-remove="tools.handleLinkRemove"
            @link-close="tools.closeAllCards(true)"
        />
    </div>
</template>

<style scoped>
.set-tools {
    min-width: 0;
    max-width: 100%;
}
</style>
