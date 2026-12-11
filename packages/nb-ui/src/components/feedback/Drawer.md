---
标签: [state:local, state:inject, env:portal]
---

# Drawer

`Drawer` 是从屏幕边缘滑入的模态或非模态侧栏，支持四个方向、触发器、标题区、可滚动内容和可选页脚；与居中的 `ModalDialog` 相比，它保留主页面的空间方向关系，并可通过手势关闭。

什么时候用：只给窄屏与触屏，一律挡页面（没有不挡页面的选项）。内容上任何一处按下都会开始滑动关闭，所以桌面上不用它放对话、表单：桌面上贴边、不挡页面的面板用 `SidePanel`，页面里常开的侧栏用 nb-layout 的 `Splitter`（[UI 开发规范](../../../docs/ui-development-spec.md)“4.2 同类零件的分工”）。

## 布局与交互

内容通过 Reka Portal 呈现并带遮罩，遮罩取 `--overlay-bg` 并模糊 4px。面板沿用菜单、气泡那档的 `--overlay-surface`，不取对话框的 `--dialog-surface`：抽屉贴在一边、不压住整个窗口，对话框分档没有评审它。`left`、`right` 方向占满视口高度，宽度为 380px 且最多为可用宽度的 90%；`top`、`bottom` 占满可用宽度，最大高度为 `85cqh`。尺寸用容器单位 `cqw`、`cqh`：宿主把目标设成尺寸容器时按目标大小计算；没有容器时按小视口单位（`svw`、`svh`）计算，桌面上与原来的视口单位相同，移动浏览器按地址栏展开时的可见区计算，比原来的 `vh` 更保守。正文独立纵向滚动。提供 `title` 或 `header` 插槽时显示标题区；有 `footer` 插槽时显示底部操作区。`handle=true` 时在内容顶部显示拖动手柄。

`trigger` 插槽作为打开触发器。打开状态变化通过 `update:open` 通知父组件。关闭按钮只在标题区实际渲染时出现：既未传非空 `title`，也未提供 `header` 插槽时，组件不显示该按钮。拖动关闭、Escape、遮罩与焦点等交互由 Reka Drawer 管理，一律按模态处理；桌面上不挡页面的边缘面板用 `SidePanel`。

## 数据

```ts
type DrawerDirection = "top" | "bottom" | "left" | "right";

interface DrawerProps {
    /** 是否打开；可选，传入后为受控值；默认 undefined（非受控） */
    open?: boolean;
    /** 非受控模式的初始打开值；可选，默认 false */
    defaultOpen?: boolean;
    /** 滑入方向；可选，默认 "right" */
    direction?: DrawerDirection;
    /** 标题；可选，默认空字符串。为空时组件放一个只给读屏的标题（缺省“面板”，经翻译端口取），对话框角色仍有名字 */
    title?: string;
    /** 描述；可选，默认空字符串 */
    description?: string;
    /** 是否显示拖动手柄；可选，默认 false */
    handle?: boolean;
    /** 内容面板附加 class；可选，默认空字符串 */
    contentClass?: string;
    /** 关闭按钮的读屏名称；可选，缺省经翻译端口取 */
    closeLabel?: string;
    /** 关闭按钮的尺寸；可选，默认 "md"（28px）。"touch" 是 44px 的点按区，标题区高度与图标位置不变 */
    closeSize?: "md" | "touch";
}

interface DrawerEmits {
    /** Reka open 状态变化时发出 */
    (event: "update:open", value: boolean): void;
    /** 关闭完成：内容已卸载、焦点栈已释放 */
    (event: "closed"): void;
}

interface DrawerSlots {
    /** 可选触发器；按 Reka as-child 方式承载 */
    trigger?: () => any;
    /** 正文内容 */
    default?: () => any;
    /** 替换标题区内容；提供后仍显示标题区的关闭按钮 */
    header?: () => any;
    /** 可选页脚操作区 */
    footer?: () => any;
}
```

`open` 未提供时由 Reka 内部持有状态，`defaultOpen` 只决定初始值；`open` 提供后由父组件持有。组件没有 `expose` API。attrs 不属于稳定公共合同：唯一根是 Reka `DrawerRoot`，最终 DOM 落点由上游决定，不应依赖其透传位置。`contentClass` 是附加到 Drawer 内容面板的显式样式入口。

## 状态与边界

`handle` 默认关闭。即使 `title`、`description` 未传，正文仍可显示；空 `footer` 插槽不生成页脚。自定义 `header` 替换默认的标题与描述内容；这时仍要传 `title`（有描述时也传 `description`），组件把它们放进只给读屏的节点当抽屉的名称与描述，不传 `title` 时读屏只听到通用的“面板”。`header` 插槽里不用再放可见标题以外的读屏节点。手机与触控场景传 `closeSize="touch"`。关闭图标的读屏名称取 `closeLabel`，缺省经翻译端口取（“关闭”）。

## 上游边界

Reka UI 负责 Drawer 的打开状态、模态语义、Portal、遮罩、焦点与手势关闭。本组件承诺方向映射、面板尺寸、插槽结构和 `update:open` 事件；其余交互细节及 Reka 升级后的行为不属于本组件合同。

## 隐藏通道理由

`env:portal`：Drawer 内容与遮罩通过 Reka `DrawerPortal` 渲染，以脱离宿主的局部裁剪和层叠上下文。组件没有目标选择 prop；默认在 `body`，宿主可用 `provideTeleportTarget(选择器)` 在组件树上给一个更近的目标（例如组件 Lab 的画布）；组件自己写明的 `teleportTarget` 优先，目标查不到时回退 `body`（`useTeleportTarget`）。

`state:inject`（翻译端口）：读宿主注入的翻译端口（`useUiText()`）取关闭按钮的读屏缺省文案，语言跟着端口走；没有宿主注入时用 nb-ui 的缺省端口。调用方传 `closeLabel` 时以属性为准。
