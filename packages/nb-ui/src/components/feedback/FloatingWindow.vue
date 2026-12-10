<script setup lang="ts">
import type {HTMLAttributes} from "vue";
/**
 * 浮动窗口（同名 .md）：非模态、没有遮罩，按住留白、标题栏或内容里标了 `data-dialog-drag` 的地方可拖动，可选缩放
 * （useFloatingWindow），点外面不关。按嵌套深度叠放，整条窗口层级带在模态对话框之下（useOverlayLayer）。
 * 外框与 `Dialog` 共用 DialogSurface。
 *
 * 关闭经 `request-close`：Escape 与关闭、取消按钮；reka 自己的外部点击与 Escape 关闭都拦下。
 */
import {computed, ref} from "vue";
import {DialogContent, DialogPortal, DialogRoot} from "reka-ui";

import {FLOATING_WINDOW_RESIZE_HANDLES, useFloatingWindow} from "../../composables/useFloatingWindow";
import {useOverlayLayer} from "../../composables/useOverlayLayer";
import {useTeleportTarget} from "../../composables/useTeleportTarget";
import {useUiText} from "../../text-port";
import type {OverlayCloseReason} from "../shared-types";
import {useDialogClose} from "./dialog-close";
import {useDialogOrigin} from "./dialog-origin";
import {dialogSurfaceStyle, pxOf, resolveDialogFrame} from "./dialog-frame";
import type {DialogSize} from "./dialog-frame";
import DialogSurface from "./DialogSurface.vue";
import AlertDialog from "./AlertDialog.vue";

/** `FloatingWindow` 发出的关闭原因：没有遮罩，不发 `outside`。 */
export type FloatingWindowCloseReason = Extract<OverlayCloseReason, "escape" | "close-button" | "cancel">;

// 根是 reka 的 DialogRoot（不渲染元素）：未声明的 attrs 显式交给面板。
defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    /** 受控的打开态：组件只发 `update:open`，自己不翻转。 */
    open: boolean;
    size?: DialogSize;
    title?: string;
    /** 对象种类（“场景”“剧情线”）：非空时标题区画成对象窗口的抬头，名字与一句话从 `heading`、`subheading` 插槽放进来（同名 .md 的“对象窗口的抬头”）。 */
    kind?: string;
    closable?: boolean;
    showHeader?: boolean;
    closeOnEsc?: boolean;
    /** 请求关闭后随即发 `update:open(false)`；宿主要自己决定关不关时传 false。 */
    closeOnRequest?: boolean;
    /** 有没保存的改动：为真时关闭请求先问“放弃没保存的修改？”；框里有输入时要给（不需要时显式传 false）。 */
    dirty?: boolean;
    /** CSS 宽度，或 px 数字（按容器收窄，不会比容器宽）。 */
    width?: string | number;
    height?: string | number;
    maxHeight?: string;
    /** 打开时在正文里按选择器找初始焦点；不给时是第一个可聚焦元素，给了但找不到时聚焦面板。 */
    initialFocus?: string;
    resizable?: boolean;
    minWidth?: number;
    minHeight?: number;
    /** 传送目标；`false` 不传送，就地渲染。 */
    teleportTarget?: string | false;
    showCancel?: boolean;
    showFooter?: boolean;
    busy?: boolean;
    /** 页脚左侧状态行的错误；非空时替下 `status` 插槽（中性状态只在 md 及以上尺寸有；窄的框里错误非空时在按钮行上方单独画一行）。 */
    status?: string;
    /** 错误原因旁的动作按钮的名字（例如“查看正在发送”）；点击发 `status-action`。`status` 为空时不画；默认不画。 */
    statusAction?: string;
    /** 只禁用默认页脚的确认按钮（必填项还空着这类），关闭与取消照常；默认 false */
    confirmDisabled?: boolean;
    /** 面板不留白，正文贴满面板的宽（见同名 .md 的“布局”）；默认 false */
    flush?: boolean;
    bodyClass?: string;
    headerClass?: string;
    cancelLabel?: string;
    confirmLabel?: string;
    closeLabel?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    title: "",
    kind: "",
    size: "default",
    closable: false,
    closeOnRequest: true,
    // 缺省留 undefined（不让 Vue 把缺席的布尔属性转成 false）：开发构建靠它分辨“没想过”与“想过、不需要”。
    dirty: undefined,
    showHeader: true,
    closeOnEsc: true,
    width: undefined,
    height: undefined,
    maxHeight: undefined,
    initialFocus: undefined,
    resizable: false,
    minWidth: 320,
    minHeight: 240,
    teleportTarget: undefined,
    showCancel: false,
    showFooter: true,
    busy: false,
    status: "",
    confirmDisabled: false,
    flush: false,
    bodyClass: "",
    headerClass: "",
});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "confirm"): void;
    (e: "status-action"): void;
    (e: "request-close", reason: FloatingWindowCloseReason): void;
    (e: "closed"): void;
    (e: "update:width", value: number): void;
    (e: "update:height", value: number): void;
}>();

const text = useUiText();
const cancelText = computed(() => props.cancelLabel ?? text("dialog.cancel"));
// 默认页脚的确认按钮不给缺省名字：不给 confirmLabel 就没有这颗按钮（DialogSurface）。
const confirmText = computed(() => props.confirmLabel);
const closeText = computed(() => props.closeLabel ?? text("dialog.close"));
const titleText = computed(() => props.title || text("dialog.untitled"));

const {zIndex, nested, raise} = useOverlayLayer({kind: "window", open: () => props.open});
const teleportTo = useTeleportTarget(() => (typeof props.teleportTarget === "string" ? props.teleportTarget : undefined));

const surface = ref<InstanceType<typeof DialogSurface> | null>(null);
const panel = computed(() => surface.value?.panel ?? null);

const floating = useFloatingWindow({
    open: () => props.open,
    target: () => (props.teleportTarget === false ? false : teleportTo()),
    resizable: () => props.resizable,
    busy: () => props.busy,
    minWidth: () => props.minWidth,
    minHeight: () => props.minHeight,
    declared: () => ({width: typeof props.width === "number" ? props.width : null, height: pxOf(props.height)}),
    windowRef: panel,
    onResize: (dimension, value) => (dimension === "width" ? emit("update:width", value) : emit("update:height", value)),
});

// 有触发点（点按钮、菜单项打开）时，窗口从那个方向展开、关闭时收回去。要等窗口居中完成再量矩形。
const origin = useDialogOrigin({open: () => props.open, panel: () => panel.value, ready: floating.positioned});

const panelStyle = computed(() => {
    const frame = resolveDialogFrame(props);
    return {
        ...dialogSurfaceStyle(props.flush),
        width: frame.width,
        maxHeight: frame.maxHeight,
        zIndex: zIndex.value,
        ...(frame.height === "auto" ? {} : {height: frame.height}),
        ...floating.style.value,
        ...origin.style.value,
    };
});

const close = useDialogClose<FloatingWindowCloseReason>({
    open: () => props.open,
    busy: () => props.busy,
    closeOnRequest: () => props.closeOnRequest,
    closeOnEsc: () => props.closeOnEsc,
    dirty: () => props.dirty,
    escapeNeedsFocusInside: true,
    name: "FloatingWindow",
    initialFocus: () => props.initialFocus,
    panel,
    emitRequest: (reason) => emit("request-close", reason),
    emitOpen: (value) => emit("update:open", value),
    emitConfirm: () => emit("confirm"),
    emitClosed: () => emit("closed"),
});
const {discardOpen, discardMounted} = close;
// 宿主把已经开着的窗口提到最上（同一个对象再点编辑时，不开第二个窗口）；只用一个窗口编辑几个对象时，换对象前用
// confirmDiscard 先问一句（见同名 .md）。
defineExpose({raise, confirmDiscard: close.confirmDiscard});
</script>

<template>
    <DialogRoot :open="props.open" :modal="false">
        <DialogPortal :to="props.teleportTarget === false ? undefined : teleportTo()" :disabled="props.teleportTarget === false">
            <DialogContent
                as-child
                :aria-describedby="undefined"
                @open-auto-focus="close.onOpenAutoFocus"
                @close-auto-focus="close.onCloseAutoFocus"
                @escape-key-down="close.onEscapeKeyDown"
                @pointer-down-outside="close.preventDismiss"
                @interact-outside="close.preventDismiss"
                @focus-outside="close.preventDismiss"
            >
                <DialogSurface
                    v-bind="$attrs"
                    ref="surface"
                    :size="props.size"
                    :width-px="pxOf(props.width)"
                    :title="props.title"
                    :title-text="titleText"
                    :kind="props.kind"
                    :show-header="props.showHeader"
                    :closable="props.closable"
                    :close-text="closeText"
                    :show-footer="props.showFooter"
                    :show-cancel="props.showCancel"
                    :cancel-text="cancelText"
                    :confirm-text="confirmText"
                    :busy="props.busy"
                    :confirm-disabled="props.confirmDisabled"
                    :flush="props.flush"
                    :status="props.status"
                    :status-action="props.statusAction"
                    :header-class="props.headerClass"
                    :body-class="props.bodyClass"
                    :nested="nested"
                    :window="true"
                    :style="panelStyle"
                    @pointerdown.capture="raise"
                    @pointerdown="floating.startDrag"
                    @focusin="raise"
                    @request-close="close.requestClose"
                    @confirm="close.confirm"
                    @status-action="emit('status-action')"
                >
                    <template v-if="$slots.header" #header><slot name="header" /></template>
                    <template #header-extra><slot name="header-extra" /></template>
                    <template v-if="$slots.heading" #heading><slot name="heading" /></template>
                    <template v-if="$slots.subheading" #subheading><slot name="subheading" /></template>
                    <slot />
                    <template #status><slot name="status" /></template>
                    <template v-if="$slots['footer-leading']" #footer-leading="leading"><slot name="footer-leading" v-bind="leading" /></template>
                    <template v-if="$slots.footer" #footer="footer"><slot name="footer" v-bind="footer" /></template>
                    <template v-if="props.resizable" #edges>
                        <div
                            v-for="handle in FLOATING_WINDOW_RESIZE_HANDLES"
                            :key="handle.id"
                            :data-dialog-resize="handle.id"
                            role="separator"
                            :aria-orientation="handle.orientation"
                            :aria-label="text(handle.labelKey)"
                            :aria-valuemin="handle.direction.width === 0 ? props.minHeight : props.minWidth"
                            :tabindex="props.busy ? -1 : 0"
                            class="absolute z-10 outline-none"
                            :class="handle.class"
                            @pointerdown="floating.startResize(handle.direction, $event)"
                            @keydown="floating.resizeByKey(handle.direction, $event)"
                        ></div>
                    </template>
                </DialogSurface>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
    <!-- 有没保存的改动时关闭之前的那一问：叠在本框之上的一层模态（dialog-close.ts 的 dirty）。 -->
    <AlertDialog
        v-if="discardMounted"
        :open="discardOpen"
        :title="text('dialog.discardTitle')"
        :confirm-label="text('dialog.discard')"
        :cancel-label="text('dialog.keepEditing')"
        tone="danger"
        @update:open="(value: boolean) => { discardOpen = value; }"
        @confirm="close.discard"
        @closed="close.onDiscardClosed"
    />
</template>
