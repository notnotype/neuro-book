---
标签: [state:local, env:global, env:portal, env:timer]
别名: ["共用树", "虚拟树", "Virtual Tree"]
---

# VirtualTree

资源管理器与设定树共用的虚拟树（[`ui/virtual-tree.md`](../../../../docs/specs/ui/virtual-tree.md)）：几千行也只渲染视口内的行与上下各 10 行余量，焦点留在树上，按键交给宿主，拖动与落点反馈，结构变化的动画。行长什么样（插槽 `row`）、按键做什么（`handleKey`）、落点的规则（含树外的落点）与拖影的文字都归宿主；这里只有与内容无关的部分。从资源管理器的 `ExplorerTree` 抽出（w00039 t50）。

## 布局

占满父容器的高度，自己是滚动容器，滚动条是叠在树上、不占宽度、鼠标进来才显示的 nb-ui `OverlayScrollbar`，树与它一起包在一层定位的外壳里（`.nb-virtual-tree-host`）。树自成层叠上下文：行与落点反馈的层级只在树里比，不盖过页面上的菜单。

- **行高**取主题的 `--control-h-sm`：一个隐藏的探针元素量出它，主题或字号变了随之重算，并按滚动锚点换算滚动位置。所有行等高。
- **行的位置**：行插槽把 `bind` 绑在自己的根元素上，树给它 `class="nb-virtual-tree__row"`（绝对定位，左右各留视图外框给的 `--view-inset-inline`，缺省 6px）与 `top`；不另包一层，行元素本身就是 `[data-tree-row]`。调用方给行写样式时不要设 `position`：盖掉绝对定位后行在文档流里再叠加 `top`，行距翻倍。
- **缩进**：几何常数在核心的 `geometry.ts`（`rowIndent`、`levelX`），行、参考线与插入线都按它算。缩进参考线由各行自己画（带 `data-tree-guide`），树决定显隐与加深哪一段：根上 `data-guides` 是 `indentGuides` 的档位，`always`，或 `hover` 时鼠标在树上、树里有焦点，给后代 `--tree-guide-opacity: 1`；加深的是焦点行（没有焦点时取第一个选中行）连续的同层兄弟那一段（中间更深的行也算）上级的那一层，浅于 `guideFrom` 的层不加深。
- **滚动锚点**是首个可见行的 id 与行内偏移：前方插入或删除行时阅读位置不跳；内容变短时夹到合法范围。视图停放时尺寸为零，不改记住的滚动位置。

## 交互

- 按下能聚焦的行（`focusable` 不为 false）发 `row-press`（带 Ctrl/Meta、Shift 修饰与按在箭头还是行上；`multiple` 为 false 时修饰一律为 false）；能选中的行（`selectable`，缺省同 `focusable`）双击发 `row-activate`、右键发 `row-context`。按下任何一行都把焦点放到树上（不滚动），之后的按键都在树上处理；行里的按钮与输入框的按键不交给 `handleKey`。
- `blankMenu` 为 true 时，行以外的空白处右键发 `blank-context` 并挡掉浏览器的菜单。
- `end-distance` 给出离最后一行底部的像素（内容不够一屏时是 0）：挂上、滚动、行数、行高或视口高度变了各发一次；量不到尺寸时（没进布局、停放着）不发，量到后补发。分批加载的宿主按它决定要不要取下一批。
- 焦点换了一行先滚入视口再更新 `aria-activedescendant`；`editingId` 换了一行同样滚入视口；`scrollRequest` 的 `seq` 变了只滚动。按 id 的变化触发：前方插入或删除行只改变下标，阅读位置由锚点保持。
- `handleKey` 返回 `{menu}` 时，树在那一行下方发出 `row-context`（Shift+F10、ContextMenu 键）。
- 树获得与失去焦点时发出 `focus-change`。

### 拖动

手势是 nb-layout 的拖动会话（[`ui/layout-drag.md`](../../../../docs/specs/ui/layout-drag.md)），来源与落点在 `tree-drag.ts`：

1. 在行上按下，鼠标与笔移动 6px、触摸按住 200ms 后经 `startDrag` 问宿主能不能拖；能拖时捕获指针，根上带 `data-tree-dragging`。
2. 每帧找指针下的目标：一行（行 id、指针在行里的纵向比例、相对行左边的横向像素）、树里最后一行之下的空白，或树外（树的滚动元素、指针处最上层的元素与指针，宿主据此认自己的树外落点）。目标经 `resolveDrop` 换成宿主的落点与此刻的动作（null 是没有落点），经 `drag-hover` 同步交出（边缘滚动中松手时，“发布”和“放下”在同一个调用栈里，宿主比较的最后显示的动作要在放下之前写好）。
3. 宿主把动作写回 `drag`，树按 `feedback(action)` 画：浅底（那一行连同展开的子孙，`[data-tree-drop-band]`）、`header` 时那一行再深一档、插入线（那一行的下沿、缩进到给的层，左端空心圆，`[data-tree-drop-line]`）。反馈层 `[data-tree-drop]` 与行同一坐标系，跟着行滚动；浅底在行的下面、插入线在行的上面。
4. 拖影由同包的 [`TreeDragGhost`](./TreeDragGhost.md) 挂在 `body` 上，在指针右侧偏下（右 12px、下 4px），写 `describeDrag` 给的被拖的东西与动作（`[data-tree-drag-ghost]`）；动作另经隐藏的 `aria-live` 区域（`[data-tree-drop-live]`）播报。被拖的行带 `data-tree-drag-source`，图标与文字淡化，缩进参考线不淡。
5. 指针停在 `expandOnHover` 给的那一行上 600ms 发出 `drag-expand`；要展开的那一行换了重新计时，计时里那一行带 `data-expand-pending`，箭头（行里的 `[data-tree-twisty] > span`）匀速转到朝下。
6. 指针在树的横向范围内、离上下边缘不到 24px 时逐帧滚动。用户自己滚动或行变了而指针没动时撤下落点，原地松手不提交。
7. 松手时按同一份规则重判，`actionKey` 与最后显示的相同才发 `drag-drop`；`actionKey` 为 null（没有动作）时不提交。能拖的树要给 `actionKey`：缺省一律 null，什么都不提交（不按整个动作比较，动作里常有每帧都变的字段）。Escape、指针取消、失去捕获、窗口失焦、页面隐藏、放在没有动作处发出 `drag-cancel`；`drag` 变为 null（宿主那边取消了）时手势随之收场。拖动结束吞掉末尾的 click。

## 状态

- **展开收起**：一段连续子树展开或收起时，已渲染的子项滑动并淡入或淡出，后续行同步让位。子项只在父行与后续行之间绘制，不盖住邻居；首次展开等子项到达再进场。根上带 `data-motion` 与 `data-folder-motion`，时长 `--motion-move`，缓动 `--ease-layout`。连续开合、滚动位置或行高改变、卸载时结束上一段动画，退场行不能交互。
- **过渡窗口**：树是虚拟列表，滚动时窗口两端进出的行不动画。认出 `motion` 预告的结构变化之后的一个 `--motion-move`（另加 100ms 余量）里，根上带 `data-motion`：新出现的行从上方滑下一行高并淡入、离开的行反向、其余行的 `top` 过渡（`TransitionGroup`，名字 `nb-virtual-tree-row`）。
- **认预告**：预告到达时记下移动源此刻的位置；之后的刷新里新 id 出现时那一行从原位置滑过来（FLIP，`data-motion-moved`）并亮一下（`data-motion-glow`，强调色一层在 `--motion-base` 的 3 倍里淡去），原 id 的行离开时直接隐去；新旧 id 都看不见、新 id 的上级收起时，最近的可见上级亮一下（上级按 `parentOf`；id 不变的移动没有这一步，只在新位置看得见时滑过去并亮）；新出现的行亮一下；删除的行离开时放离场动画。预告一秒内没认完就丢掉。
- **拖影**：起拖时从 0.96 放大并淡入（`--motion-fast`）；取消时从松手处移回第一个源行（`--motion-move`）再淡出（`--motion-fast`，延后 `--motion-base`，`[data-tree-drag-return]`），之后卸载。源行的淡化按 `--motion-fast` 渐变。
- 系统减少动态效果时 `--motion-move` 是 0：过渡窗口、FLIP、飞回与箭头计时都不放，拖影只淡入不缩放。

## 数据

```ts
// R extends TreeRow（核心 `rows.ts`），O 是宿主的落点，A 是落点动作
type Props = {
    rows: ReadonlyArray<R>;
    selected: ReadonlyArray<string>;
    focus: string | null;
    label: string;
    /** 能多选（`aria-multiselectable`）；默认 true。 */
    multiple?: boolean;
    handleKey: (key: TreeKey, page: number) => "none" | "handled" | {menu: string};
    /** 正在内联输入的行：保持挂载、换成它时滚入视口；默认 null。 */
    editingId?: string | null;
    scrollRequest?: {id: string; seq: number} | null;
    startDrag?: (id: string) => boolean;
    /** 目标：{kind: "row", id, offset, x} | {kind: "blank"} | {kind: "outside", root, top, point}。 */
    resolveDrop?: (target: TreeDropTarget) => {over: O; action: A} | null;
    /** 放下时比较的键；null 是没有动作。缺省一律 null。 */
    actionKey?: (action: A) => string | null;
    drag?: {sources: ReadonlyArray<string>; action: A} | null;
    feedback?: (action: A) => TreeDropFeedback | null;
    describeDrag?: (sources: ReadonlyArray<string>, action: A) => {what: string; action: string};
    expandOnHover?: (over: O, action: A) => string | null;
    indentGuides?: "none" | "hover" | "always"; // 默认 hover
    guideFrom?: number;                          // 默认 0
    motion?: MotionNote | null;
    /** 一个 id 的上级（已经不在行里的也要答，null 是没有上级）；不给时按行的 parent。 */
    parentOf?: (id: string) => string | null;
    blankMenu?: boolean;                         // 默认 false
};

type Emits = {
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    (event: "blank-context", x: number, y: number): void;
    (event: "focus-change", focused: boolean): void;
    (event: "drag-hover", over: O | null): void;
    (event: "drag-drop", over: O | null): void;
    (event: "drag-cancel"): void;
    (event: "drag-expand", id: string): void;
};
```

- 插槽 `row` 拿到 `TreeRowSlot<R>`：`row`、`index`、`domId`（行元素的 `id`，`aria-activedescendant` 指向它）、`selected`、`active`（焦点行且树有焦点）、`height`、`editing`、`guideActive`、`bind`（`TreeRowBind`，原样绑在行的根元素上；每种行都要绑，漏绑时行叠在一起、拖动认不出行）与 `press`、`activate`、`context` 三个回调。行元素自己负责 `role="treeitem"` 与 `aria-*`。
- 根元素 `role="tree"`、`tabindex="0"`、`data-tree`；装行的容器 `data-tree-rows`。
- expose `focus()`（把焦点放回树，不滚动）。attrs 落在外壳上。
- 样式不加 scoped：行是宿主插槽里的元素，带宿主的作用域标记；类名都以 `nb-virtual-tree` 开头。

## 隐藏通道理由

- `env:portal`：拖影与播报区渲染到 `body`，坐标是视口坐标，要脱离侧栏的裁剪与层叠上下文。
- `env:timer`：停留展开、过渡窗口、预告的寿命、亮一下与飞回各用一个计时器；卸载时清掉。
- `env:global`：拖动期间会话在窗口上监听指针、Escape、失焦与页面隐藏，并用 `document.elementFromPoint` 找指针下的行：指针捕获在树上，移出树与窗口后的移动与松手只有窗口收得到。拖动结束或组件卸载即拆掉。

## 不支持

不支持变高行；不支持键盘拖动；不接收从系统文件管理器拖进来的文件。
