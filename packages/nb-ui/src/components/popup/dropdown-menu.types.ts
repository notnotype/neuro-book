import type {Tone} from "../shared-types";

/** 菜单项的渲染形态：普通项、受控 radio、受控 checkbox。 */
export type DropdownMenuItemType = "item" | "radio" | "checkbox";

/** 各种菜单项共有的字段。 */
interface DropdownMenuItemBase {
    label: string;
    /** 项的身份：`select` 事件发它；分隔线也写一个（例如 "sep-1"），同级里唯一。 */
    id: string;
    disabled?: boolean;
    iconClass?: string;
    rightIconClass?: string;
    /** 右侧快捷键提示（如 ⌘K） */
    shortcut?: string;
    /**
     * 名称下的第二行说明：单行、放不下时省略，次要色；有它的项自动用两行高度（不要求整菜单 `wrap`）。
     * 与 `title` 分开：`title` 是悬停提示与读屏描述，`description` 是看得见的一行字，也经 `aria-describedby` 并入读屏。
     */
    description?: string;
    /** 原生 title 提示（如禁用原因或操作说明） */
    title?: string;
    /** danger 用于删除等破坏性动作：文字与图标用 --status-danger，高亮底色与其它项相同 */
    tone?: Extract<Tone, "neutral" | "danger">;
    /** 为 true 时渲染为分隔线，label/图标被忽略 */
    separator?: boolean;
    /**
     * 任意层级子菜单。带 children 的项是子菜单父项：**自己不执行 select**，
     * 只在右侧展开下一级；每一级都使用同一套对齐、重叠和翻边规则。
     */
    children?: readonly DropdownMenuItemData[];
    /** radio / checkbox 的受控勾选态；宿主在 select 之后自己改它，组件不代为切换。 */
    checked?: boolean;
}

/**
 * 下拉菜单项。radio 项必须写 `group`（同层同组标识，组内互斥同样由 checked 受控）：漏写在类型检查时就报，
 * 不等到运行时；运行时的开发诊断留给绕过类型的调用方。其它项的 `group` 不起作用。
 */
export type DropdownMenuItemData = DropdownMenuPlainItemData | DropdownMenuRadioItemData;

/** 普通项与 checkbox 项：`group` 不起作用。写成具名接口而不是内联的交叉类型：后者让 vue-tsc 悄悄不出 `DropdownMenu.vue` 的声明，SDK 打包找不到它。 */
export interface DropdownMenuPlainItemData extends DropdownMenuItemBase {
    type?: Exclude<DropdownMenuItemType, "radio">;
    group?: string;
}

/** radio 项：`group` 必填。 */
export interface DropdownMenuRadioItemData extends DropdownMenuItemBase {
    type: "radio";
    group: string;
}
