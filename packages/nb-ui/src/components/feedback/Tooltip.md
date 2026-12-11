---
标签: [state:local, state:inject, env:portal, env:timer]
---

# Tooltip

`Tooltip` 为一个触发器提供短暂的说明性提示，适合补充图标按钮或简短控件的含义。它将提示放在独立浮层中；触发器本身由调用方提供，富文本内容可用命名插槽覆盖纯文本。

## 布局

默认插槽作为触发器，提示位于上方、与触发器相距 6px；上游定位器会按可用空间调整位置。提示面板无箭头，最大宽度为 288px，指针事件穿透（连同上游定位器在外面包的那一层，提示开着时底下的东西照样点得到）。内容不能滚动交互。

## 交互

- 鼠标悬停经过 `delay` 毫秒后显示，键盘聚焦时即时显示；禁用后不显示。
- 点击触发器不会主动关闭当前提示；Escape 关闭提示。详细 hover/focus 状态切换由 Reka Tooltip 原语提供。
- 提示不是交互面板，不应把按钮等可操作内容放入 `content` 插槽。

## 放在别的触发器里

`Popover` 的 `trigger` 插槽、`DropdownMenu` 的默认插槽里可以直接放 `Tooltip`，`Tooltip` 里再放按钮，不用多包一层元素：

```vue
<DropdownMenu :items="items">
    <Tooltip text="对齐方式">
        <IconButton icon-class="i-lucide-align-left" aria-label="对齐方式" />
    </Tooltip>
</DropdownMenu>
```

`Tooltip` 收到的属性与监听原样交给默认插槽里的那个元素：父级触发器的点击与键盘处理、`id`、`aria-haspopup`、`aria-expanded`、`aria-controls` 都落在按钮上，浮层按它定位，关闭后焦点还给它。父级触发器禁用时（`DropdownMenu` 的 `disabled`），按钮一起禁用。

两点要自己处理：

- 按钮上的 `data-state` 是提示自己的开合状态，不是父级浮层的；要按浮层开合改外观时读 `aria-expanded`。
- 提示开着时它是最上层，Esc 先收它。要求一次 Esc 就收起浮层时，把浮层的开合绑到 `disabled` 上。

禁用的原生按钮收不到指针与焦点，提示不会出现。禁用时仍要说明原因的，另用一个只在禁用时启用的 `Tooltip` 包一层可聚焦的元素，整个套在 `DropdownMenu`（或 `Popover`）外面，里面的写法不变。不要把这层元素夹在父级触发器与按钮之间：父级触发器的属性会落到它上面，而不是按钮上。

## 数据

```ts
type Side = "top" | "right" | "bottom" | "left"; // 与 Align 同来自 shared-types
type Align = "start" | "center" | "end";

interface TooltipProps {
    /** 纯文本提示；默认空字符串，可由 content 插槽替换。 */
    text?: string;
    /** 首选显示方向；默认 "top"。 */
    side?: Side;
    /** 沿锚点的对齐；默认 "center"。 */
    align?: Align;
    /** 悬停到显示的延迟毫秒数；默认 300。 */
    delay?: number;
    /** 是否禁用提示；默认 false。 */
    disabled?: boolean;
    /** 为真时提示显示；默认 false。见“状态与边界”。 */
    forceOpen?: boolean;
}

interface TooltipEmits {}
interface TooltipSlots {
    /** Reka TooltipTrigger 的 as-child 触发器子树。 */
    default?: () => unknown;
    /** 富内容；未提供时使用 text。 */
    content?: () => unknown;
}
```

组件没有 expose API。attrs 与监听交给默认插槽里的触发元素（见“放在别的触发器里”），不落到浮层上。

## 状态与边界

`delay` 后悬停显示，键盘聚焦即时显示；`disabled` 时不再打开：已经开着的提示随即关上，悬停时已经排好的延时打开也作废（例如点触发器打开了旁边的面板，提示不会过一会儿冒出来压在面板上）。`forceOpen` 为真时提示显示，悬停与焦点的开合照旧叠加在上面：悬停离开、失焦都不会把它关掉。提示开着时按 Escape 会关掉它，之后要等 `forceOpen` 先变假再变真才再次强制显示，所以调用方的条件一直成立时用户仍然关得掉。`disabled` 优先于 `forceOpen`。空文本且无 `content` 时提示没有可见文字，浮层是否呈现空白外框由上游决定。

## 不支持

- 不提供 `open` 双向受控 prop 或状态变化事件；只有单向的 `forceOpen`（强制显示）。
- 不提供箭头、可交互内容或自定义浮层 class。

## 上游边界

Reka UI Tooltip 管理 hover/focus 状态、Provider 延迟、Escape 关闭及 Portal 生命周期；Reka Popper 负责定位和碰撞翻转。本组件固定无箭头和 6px 偏移，其余上游未声明行为不作承诺，升级可能变化。

## 隐藏通道理由

`state:local`：TooltipRoot 在组件实例内维护当前提示的展开状态；组件不把该临时状态回传给父级。

`state:inject`：读取可选的 `NB_POPOVER_Z_INDEX`，使 Tooltip 位于 Dialog 内容树时显示在所属窗口上方；未注入时回退普通浮层层级。该窗口层级是宿主上下文。

`env:portal`：说明浮层必须不受触发器祖先的裁剪与局部层叠上下文影响，故使用 Reka `TooltipPortal`。Portal 目标由上游管理，本组件没有目标 prop；目标缺失时的表现遵循 Reka UI。

`env:timer`：`delay` 经 TooltipProvider/TooltipRoot 传给 Reka，由上游用延迟控制 hover 显示；键盘聚焦仍即时显示。计时行为属于提示交互本身。
