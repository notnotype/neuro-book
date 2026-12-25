<script setup lang="ts">
/** 编辑器区级的东西（同名 .md）：无布局，工作台挂一次。关闭询问、标签的拖动，以及看焦点有没有离开编辑器区。组的键位、提示条在 `EditorGroup`。 */
import {AlertDialog, Button, ModalDialog} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, onMounted, useTemplateRef, watch} from "vue";

import type {EditorTabDrag} from "nbook/plugins/workbench/web/contracts";

import type {EditorArea} from "../area";
import {saveProblemLine} from "../documents/save-outcome";
import {isHold} from "../early-typing";
import {fileLabel} from "../tab-label";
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
}>(), {pages: null, wrapTabs: false, attachTabDrag: null});
const t = useEditorText();
const port = useText();

onMounted(() => props.attachTabDrag?.(createEditorTabDrag({area: () => props.area, pages: () => props.pages, wrapTabs: () => props.wrapTabs, text: port})));
onBeforeUnmount(() => props.attachTabDrag?.(null));

/** 页面上能打字的地方；对话框里的不算：命令面板关掉之后焦点会离开它，从那里打开文件照样要把焦点交给正文。 */
const typesInPage = (target: Element): boolean => ((target instanceof HTMLElement && target.isContentEditable) || target.matches("input, textarea, select")) && target.closest("[role='dialog'], [role='alertdialog']") === null;
// 新焦点落在编辑器区之外才算用户离开：控件重挂时焦点暂时落到页面根，页面根不触发 focusin，不撤销等待中的焦点交接。
// 焦点也可能从页面根直接去资源管理器（关闭标签拿下了原来的焦点），编辑组收不到 focusout，所以在 document 上看。
const onDocumentFocusIn = (event: FocusEvent): void => {
    if (event.target instanceof Element && event.target.closest(EDITOR_GROUP_ROOTS) === null) props.area.focusLeft(event.target !== early.value && typesInPage(event.target));
};
/** 对话框与自己有查找的画布（`data-own-find`）里，Ctrl+F 是它们的；编辑组里的焦点总是正文的，浮动窗口里的编辑组也是。 */
const OWN_FIND = "[role='dialog'], [role='alertdialog'], [data-own-find]";
/** 命令面板也是对话框，但它替底下的界面列命令：焦点进了面板，查找归谁照打开面板之前的算。 */
const COMMAND_PALETTE = "[data-workbench-palette]";
const onFindFocus = (event: FocusEvent): void => {
    const target = event.type === "focusin" ? event.target : event.relatedTarget;
    if (target instanceof Element && target.closest(COMMAND_PALETTE) !== null) return;
    props.area.findElsewhere.value = target instanceof Element && target.closest(EDITOR_GROUP_ROOTS) === null && target.closest(OWN_FIND) !== null;
};
onMounted(() => {
    document.addEventListener("focusin", onDocumentFocusIn);
    document.addEventListener("focusin", onFindFocus);
    document.addEventListener("focusout", onFindFocus);
});
onBeforeUnmount(() => {
    document.removeEventListener("focusin", onDocumentFocusIn);
    document.removeEventListener("focusin", onFindFocus);
    document.removeEventListener("focusout", onFindFocus);
});

/**
 * 先敲的字（`../early-typing.ts`）：编辑器区说要收时把焦点放进看不见的输入框。作者正在别处打字（对话框、搜索框、改名）时不抢；
 * 正文到了由编辑器区把焦点交给控件，这里不用收。
 */
const early = useTemplateRef<HTMLTextAreaElement>("early");
let earlyTarget: string | null = null;
let returnTo: HTMLElement | null = null;
const typingElsewhere = (): boolean => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active.closest(EDITOR_GROUP_ROOTS) !== null || !active.checkVisibility()) return false;
    return active.isContentEditable || active.matches("input, textarea, select") || active.closest("[role='dialog'], [role='alertdialog'], [role='menu']") !== null;
};
watch(() => props.area.early.target.value, (target, previous) => {
    const box = early.value;
    if (box === null) return;
    if (target === null) {
        // 没打开成（`hold` 放掉、没有标签接手）：焦点还给原来的地方。
        if (isHold(previous ?? null) && document.activeElement === box) returnTo?.focus({preventScroll: true});
        returnTo = null;
        return;
    }
    // 还没有标签时敲的字已经归了这个标签：内容没变就不写，写了会打断组字。
    const held = props.area.early.textOf(target);
    if (box.value !== held) box.value = held;
    earlyTarget = target;
    if (document.activeElement === box || typingElsewhere()) return;
    if (previous === null) returnTo = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    box.focus({preventScroll: true});
}, {flush: "post"});
watch(() => props.area.early.taken.value, () => {
    // 取走的可能是另一个标签的：框里剩下的是正在收的那一个。
    if (early.value !== null) early.value.value = earlyTarget === null ? "" : props.area.early.textOf(earlyTarget);
}, {flush: "sync"});
const onEarlyInput = (): void => {
    if (earlyTarget !== null && early.value !== null) props.area.early.write(earlyTarget, early.value.value);
};
const onEarlyComposition = (composing: boolean): void => {
    onEarlyInput();
    props.area.early.composing.value = composing;
};

const dialog = computed(() => props.area.dialog.value);
// 桌面窗口关闭前的询问（输出 66）：与关标签的询问分开，两者不会同时开着（关窗询问开始时先收掉关标签的）。
const windowDialog = computed(() => props.area.windowDialog.value);
// 提示里的每一行按保存没成的码写（`save-outcome.ts`），没有确认的不说保存失败。
const shownPath = (path: string): string => path.replace(/^[a-z]+:\/\//u, "");

</script>

<template>
    <!-- 替还没读出来的正文收字：要能聚焦、能用输入法，所以是真的输入框，只是看不见，也不在 Tab 序里。 -->
    <textarea
        ref="early"
        class="sr-only"
        tabindex="-1"
        autocomplete="off"
        spellcheck="false"
        :aria-label="t('area.earlyTyping')"
        data-editor-early-typing
        @focus="area.focused.value = true"
        @input="onEarlyInput"
        @compositionstart="onEarlyComposition(true)"
        @compositionend="onEarlyComposition(false)"
        @blur="area.early.composing.value = false"
    ></textarea>
    <!-- 关标签的询问：取消、不保存、保存三个出口；没有“保存”（`saveable === false`）时“不保存”顶上确认的位置 -->
    <AlertDialog
        :open="dialog !== null"
        :title="t(dialog?.saveable === false ? 'closeDialog.titleUnrepresentable' : 'closeDialog.title', {name: dialog === null ? '' : fileLabel(area, dialog.address, port)})"
        :cancel-label="t('closeDialog.cancel')"
        :confirm-label="dialog?.saveable === false ? t('closeDialog.discard') : t('closeDialog.save')"
        :alternate-label="dialog?.saveable === false ? undefined : t('closeDialog.discard')"
        :tone="dialog?.saveable === false ? 'danger' : 'neutral'"
        data-editor-close-dialog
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
        @cancel="area.answerWindow('cancel')"
        @alternate="area.answerWindow('discard')"
        @confirm="area.answerWindow(windowDialog?.saveable === false ? 'discard' : 'save')"
    >
        <template #description>
            <p class="text-sm">{{ t("windowCloseDialog.body") }}</p>
            <ul class="mt-2 text-sm" data-editor-window-close-files>
                <li v-for="document in windowDialog?.documents ?? []" :key="document.path" class="truncate">
                    {{ document.conflict ? t("windowCloseDialog.conflict", {path: shownPath(document.path)}) : document.problem === null ? shownPath(document.path) : saveProblemLine(port, shownPath(document.path), document.problem) }}
                </li>
                <li v-if="(windowDialog?.more ?? 0) > 0" class="text-[var(--text-muted)]">{{ t("status.more", {count: windowDialog?.more ?? 0}) }}</li>
            </ul>
        </template>
    </AlertDialog>
    <!-- 挡页面：阻断，全部保存之后仍有写不出的文档时只告知哪些没写出，只有“知道了”一个出口；关窗要等用户看过才能再决定 -->
    <ModalDialog
        :open="windowDialog?.kind === 'failed'"
        :title="t(windowDialog?.unconfirmed === true ? 'windowCloseDialog.unconfirmedTitle' : 'windowCloseDialog.failedTitle')"
        size="sm"
        initial-focus="[data-editor-window-close-cancel]"
        data-editor-window-close-dialog
        @request-close="area.answerWindow('cancel')"
    >
        <p class="text-sm">{{ t(windowDialog?.unconfirmed === true ? "windowCloseDialog.unconfirmedBody" : "windowCloseDialog.failedBody") }}</p>
        <ul class="mt-2 text-sm" data-editor-window-close-files>
            <li v-for="document in windowDialog?.documents ?? []" :key="document.path" class="truncate">
                {{ document.conflict ? t("windowCloseDialog.conflict", {path: shownPath(document.path)}) : document.problem === null ? shownPath(document.path) : saveProblemLine(port, shownPath(document.path), document.problem) }}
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
