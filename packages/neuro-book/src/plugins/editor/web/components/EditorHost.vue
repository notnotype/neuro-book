<script setup lang="ts">
/** 编辑器区级的东西（同名 .md）：无布局，工作台挂一次。关闭询问、标签的拖动，以及看焦点有没有离开编辑器区。组的键位、提示条在 `EditorGroup`。 */
import {AlertDialog, Button, ModalDialog} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, onMounted} from "vue";

import type {EditorTabDrag} from "nbook/plugins/workbench/web/contracts";

import type {EditorArea} from "../area";
import {nameOf} from "../documents/address";
import type {EditorPageSource} from "../pages";
import {createEditorTabDrag} from "../tab-drag";
import {useEditorText} from "../text";
import {EDITOR_GROUP_ROOTS} from "./useEditorGroupRoot";

const props = withDefaults(defineProps<{
    area: EditorArea;
    pages?: EditorPageSource | null;
    /** 多行标签（设置 `nbook.editor/wrapTabs`，输出 54）：变了标签条的分区就变了，拖动要取消。 */
    wrapTabs?: boolean;
    /** 工作台的拖动手势要的标签条问题（`EditorAreaHostProps`）。 */
    attachTabDrag?: ((drag: EditorTabDrag | null) => void) | null;
}>(), {pages: null, wrapTabs: true, attachTabDrag: null});
const t = useEditorText();
const port = useText();

onMounted(() => props.attachTabDrag?.(createEditorTabDrag({area: () => props.area, pages: () => props.pages, wrapTabs: () => props.wrapTabs, text: port})));
onBeforeUnmount(() => props.attachTabDrag?.(null));

// 新焦点落在编辑器区之外才算用户离开：控件重挂时焦点暂时落到页面根，页面根不触发 focusin，不撤销等待中的焦点交接。
// 焦点也可能从页面根直接去资源管理器（关闭标签拿下了原来的焦点），编辑组收不到 focusout，所以在 document 上看。
const onDocumentFocusIn = (event: FocusEvent): void => {
    if (event.target instanceof Element && event.target.closest(EDITOR_GROUP_ROOTS) === null) props.area.focusLeft();
};
onMounted(() => document.addEventListener("focusin", onDocumentFocusIn));
onBeforeUnmount(() => document.removeEventListener("focusin", onDocumentFocusIn));

const dialog = computed(() => props.area.dialog.value);
// 桌面窗口关闭前的询问（输出 66）：与关标签的询问分开，两者不会同时开着（关窗询问开始时先收掉关标签的）。
const windowDialog = computed(() => props.area.windowDialog.value);
const shownPath = (path: string): string => path.replace(/^[a-z]+:\/\//u, "");

/**
 * `AlertDialog` 的 Escape 只发 `update:open(false)`，不发 `cancel`；点按钮时 `update:open(false)` 也先于 `cancel`、`alternate`、
 * `confirm` 发出，同一次事件派发里 `area.answer*` 紧接着就到、把这次询问收掉。所以 Escape 的“取消”推迟到微任务里，
 * 并且只答复发出请求时的那一问：按钮已经答复过，或者下一问已经开了，都不再答复；只有没有后续事件的关闭才落成取消。
 */
const onDialogOpen = (open: boolean): void => {
    if (open) return;
    const asked = props.area.dialog.value;
    queueMicrotask(() => {
        if (props.area.dialog.value === asked) props.area.answer("cancel");
    });
};
const onWindowDialogOpen = (open: boolean): void => {
    if (open) return;
    const asked = props.area.windowDialog.value;
    queueMicrotask(() => {
        if (props.area.windowDialog.value === asked) props.area.answerWindow("cancel");
    });
};
</script>

<template>
    <!-- 关标签的询问：取消、不保存、保存三个出口；没有“保存”（`saveable === false`）时“不保存”顶上确认的位置 -->
    <AlertDialog
        :open="dialog !== null"
        :title="t(dialog?.saveable === false ? 'closeDialog.titleUnrepresentable' : 'closeDialog.title', {name: dialog === null ? '' : nameOf(dialog.address)})"
        :cancel-label="t('closeDialog.cancel')"
        :confirm-label="dialog?.saveable === false ? t('closeDialog.discard') : t('closeDialog.save')"
        :alternate-label="dialog?.saveable === false ? undefined : t('closeDialog.discard')"
        :tone="dialog?.saveable === false ? 'danger' : 'neutral'"
        data-editor-close-dialog
        @update:open="onDialogOpen"
        @cancel="area.answer('cancel')"
        @alternate="area.answer('discard')"
        @confirm="area.answer(dialog?.saveable === false ? 'discard' : 'save')"
    >
        <template #description>
            <p class="text-sm">{{ t(dialog?.saveable === false ? "closeDialog.bodyUnrepresentable" : "closeDialog.body") }}</p>
        </template>
    </AlertDialog>
    <!-- 关窗的询问：同样三个出口；有写不出或冲突的文档时没有“全部保存”，“不保存”顶上确认的位置 -->
    <AlertDialog
        :open="windowDialog !== null && windowDialog.kind !== 'failed'"
        :title="t('windowCloseDialog.title')"
        :cancel-label="t('windowCloseDialog.cancel')"
        :confirm-label="windowDialog?.saveable === false ? t('windowCloseDialog.discard') : t('windowCloseDialog.saveAll')"
        :alternate-label="windowDialog?.saveable === false ? undefined : t('windowCloseDialog.discard')"
        :tone="windowDialog?.saveable === false ? 'danger' : 'neutral'"
        data-editor-window-close-dialog
        @update:open="onWindowDialogOpen"
        @cancel="area.answerWindow('cancel')"
        @alternate="area.answerWindow('discard')"
        @confirm="area.answerWindow(windowDialog?.saveable === false ? 'discard' : 'save')"
    >
        <template #description>
            <p class="text-sm">{{ t("windowCloseDialog.body") }}</p>
            <ul class="mt-2 text-sm" data-editor-window-close-files>
                <li v-for="document in windowDialog?.documents ?? []" :key="document.path" class="truncate">
                    {{ document.conflict ? t("windowCloseDialog.conflict", {path: shownPath(document.path)}) : document.problem === null ? shownPath(document.path) : t("status.failed", {path: shownPath(document.path), reason: document.problem}) }}
                </li>
                <li v-if="(windowDialog?.more ?? 0) > 0" class="text-[var(--text-muted)]">{{ t("status.more", {count: windowDialog?.more ?? 0}) }}</li>
            </ul>
        </template>
    </AlertDialog>
    <!-- 挡页面：阻断，全部保存之后仍有写不出的文档时只告知哪些没写出，只有“知道了”一个出口；关窗要等用户看过才能再决定 -->
    <ModalDialog
        :open="windowDialog?.kind === 'failed'"
        :title="t('windowCloseDialog.failedTitle')"
        size="sm"
        initial-focus="[data-editor-window-close-cancel]"
        data-editor-window-close-dialog
        @request-close="area.answerWindow('cancel')"
    >
        <p class="text-sm">{{ t("windowCloseDialog.failedBody") }}</p>
        <ul class="mt-2 text-sm" data-editor-window-close-files>
            <li v-for="document in windowDialog?.documents ?? []" :key="document.path" class="truncate">
                {{ document.conflict ? t("windowCloseDialog.conflict", {path: shownPath(document.path)}) : document.problem === null ? shownPath(document.path) : t("status.failed", {path: shownPath(document.path), reason: document.problem}) }}
            </li>
            <li v-if="(windowDialog?.more ?? 0) > 0" class="text-[var(--text-muted)]">{{ t("status.more", {count: windowDialog?.more ?? 0}) }}</li>
        </ul>
        <template #footer>
            <div class="flex justify-end">
                <Button variant="primary" size="sm" data-editor-window-close-cancel @click="area.answerWindow('cancel')">{{ t("windowCloseDialog.ok") }}</Button>
            </div>
        </template>
    </ModalDialog>
</template>
