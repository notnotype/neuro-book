/**
 * 焦点画法：缺省是隔一道缝的实线外环（`.nb-ui-focus-ring-offset`，只画 outline、不改边框、不叠光晕）；控件填满所在的条、
 * 四周没有余地时用内嵌焦点线（styles.css）。用外环的组件在自己的 transition 列表里带上 `outline-color`，环才是淡入的。
 */
export type FocusRingStyle = "outer" | "inset";

export function focusRingClass(style: FocusRingStyle): string {
    return style === "inset" ? "nb-ui-focus-ring-inset" : "nb-ui-focus-ring-offset";
}
