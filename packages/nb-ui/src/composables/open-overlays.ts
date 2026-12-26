/**
 * 正开着的对话框与窗口（`Dialog`、`AlertDialog`、`Drawer`、`FloatingWindow`，嵌套的各算一个）与应用自己画的全屏页，全应用
 * 一份，按打开顺序。
 * 只回答“有哪几个开着”，不管层级（层级见 useModalLayer、useOverlayLayer）。`NotificationStack` 靠它决定哪些通知让位。
 */
import {onBeforeUnmount, shallowReadonly, shallowRef, watch} from "vue";
import type {ShallowRef} from "vue";

const overlays = shallowRef<ReadonlyArray<symbol>>([]);

export const openOverlays: Readonly<ShallowRef<ReadonlyArray<symbol>>> = shallowReadonly(overlays);

/** 在对话框或窗口的 setup 里调一次；应用里不用这几个组件、自己铺满窗口的页面也要调，不然通知会盖住它的按钮。 */
export function useOpenOverlay(open: () => boolean): void {
    const token = Symbol("overlay");
    const leave = (): void => {
        if (overlays.value.includes(token)) overlays.value = overlays.value.filter((entry) => entry !== token);
    };
    watch(open, (value) => {
        leave();
        if (value) overlays.value = [...overlays.value, token];
    }, {immediate: true});
    onBeforeUnmount(leave);
}
