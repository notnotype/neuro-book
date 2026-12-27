---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: ui.virtual-tree
owners:
  - nb-tree
---

# 共用树：虚拟窗口、焦点、拖动与动画

## 目标与非目标

`nb-tree` 的 `VirtualTree` 给宿主（资源管理器、设定树）一棵能放几千行的树：只画看得见的行，焦点留在树上，按键交给宿主，拖动排序与移动的手势、落点反馈与拖影，结构变化的动画。同包导出的多选状态机与拖影浮层（`useTreeSelection`、`TreeDragGhost`）也可供变高流式树宿主（如章节目录）单独复用。宿主写行长什么样、按键做什么、落点的规则与放下后写什么；同一套选择、手势与反馈不在多处各写一份。

不承诺：

- 变高的行；键盘拖动；从系统文件管理器拖进来的文件；多棵树之间互拖。
- 落点的规则（能不能放、放下做什么）、树外的落点与它们的反馈、选择与展开的状态：都归宿主。

## 术语与参与者

- **宿主**：用这棵树的组件（资源管理器的 `ExplorerTree`、canon 的设定树）。
- **行**：扁平、按深度优先排好的可见行，结构字段见下文；宿主的行类型扩展它。
- **目标**：指针下的东西，树给宿主的三种之一：一行（id、指针在行里的纵向比例 0 到 1、相对行左边的横向像素）、树里最后一行之下的空白、树外（指针处最上层的元素与指针，宿主据此认自己的树外落点）。
- **落点与动作**：宿主把目标换成自己的落点与此刻的动作；树只拿动作去问怎么画、写什么字、比较键。
- 手势、起拖门槛、取消与边缘滚动的通用语义见 [ui.layout-drag](layout-drag.md)。

## 输入与前置条件

行的结构字段：`id`、`depth`（根这一层是 0）、`parent`（根这一层是 null）、`expandable`、`expanded`、`focusable`（缺省 true）、`selectable`（缺省同 `focusable`）。宿主给的函数：`handleKey`、`startDrag`、`resolveDrop`、`actionKey`、`feedback`、`describeDrag`、`expandOnHover`、`parentOf`；组件属性与事件见 `packages/nb-tree/src/vue/VirtualTree.md`。

## 输出与可观察行为

1. **虚拟窗口。** 只渲染视口内的行与上下各 10 行；焦点行与正在内联输入的行滚出视口也保持挂载。所有行等高，行高取主题的 `--control-h-sm`，主题或字号变了重算。
2. **滚动锚点。** 行变了（前方插入或删除）时阅读位置停在同一行上，不被拉回焦点行；行高变了按锚点换算；内容变短时夹到合法范围；视图停放（尺寸为零）时不改记住的位置。
3. **焦点。** 键盘焦点在树的根元素上（`role="tree"`），当前行经 `aria-activedescendant` 指出；强制颜色模式下树的焦点轮廓仍画得出来。按下任何一行都把焦点放到树上，不滚动。焦点换了一行、开始内联输入另一行时那一行滚入视口；宿主的滚动请求只滚动，不动焦点与选择。
4. **按键交给宿主。** 树上的按键（行里的按钮与输入框除外）交给 `handleKey`，宿主处理了才阻止默认行为；宿主要求开菜单时，树在那一行下方发出右键事件。
5. **按下、双击与右键。** 能聚焦的行响应按下（带修饰键与按在箭头还是行上；单选的树不带修饰键）；能选中的行响应双击与右键；不能聚焦的行（读取中、空的提示）不响应。宿主打开时，行以外的空白处右键发出空白处右键事件并挡掉浏览器的菜单。
6. **缩进参考线。** 档位：不画、鼠标在树上或树里有焦点时画（缺省）、一直画。加深的是焦点行（没有焦点时取第一个选中行）连续的同层兄弟那一段上级的那一层；宿主可以让浅于某层的线不加深（例如根是分节标题，那几层行上本来不画线）；画哪几层的线归行。缩进、参考线与插入线用同一套几何：第 d 层展开箭头的中线在行左边 16 + 12d 像素处。
7. **拖动的目标。** 按 [ui.layout-drag](layout-drag.md) 起拖，`startDrag` 返回 false 时不起拖。每帧把指针下的目标交给 `resolveDrop`，宿主返回的落点同步交出（边缘滚动中松手时，交出与放下在同一个调用栈里，宿主比较的最后显示的动作在放下之前已经写好）。行左右的内边距与滚动条那一条按同一高度的行算；最后一行之下才是空白；指针不在树里时目标是树外。`resolveDrop` 返回 null 就没有落点。
8. **落点反馈。** 宿主按动作给出形状：浅底（某一行连同它展开的子孙）、那一行再深一档、插入线（某一行的下沿，缩进到给的层，左端一个空心圆）。反馈画在与行同一坐标系的一层上，跟着行滚动、与行左右对齐；浅底在行的下面，插入线在行的上面。树外的落点树里不画。
9. **拖影与播报。** 拖影挂在页面最上层，左上角在指针右侧 12 像素、下方 4 像素，写宿主给的被拖的东西与动作；动作另经隐藏的 `aria-live` 区域播报。被拖的行淡化内容，缩进参考线不淡。
10. **停留展开。** 指针停在宿主指定的那一行上 600 毫秒发出展开事件；要展开的那一行换了重新计时；计时里那一行的箭头匀速转到朝下，计时取消时转回。
11. **放下与取消。** 松手时按同一份规则重判，动作键与最后显示的相同才提交；动作键为 null（没有动作，宿主没给键时总是这样）时不提交。用户自己滚动或行变了而指针没动时撤下落点，原地松手不提交。取消（Escape、指针取消、失去捕获、窗口失焦、页面隐藏、放在没有动作处）时拖影从松手处回到第一个源行再淡出；宿主把拖动状态置空时手势随之收场。拖动结束吞掉末尾的 click。
12. **动画。** 时长取 `--motion-fast`、`--motion-base` 与 `--motion-move`（位移）；系统减少动态效果时 `--motion-move` 为 0，位移类的都不放，拖影只淡入。滚动时窗口两端进出的行不动画；展开或收起让某一行下面的一段连续子树出现或消失时，子项滑动并淡入淡出，后续行同步让位；子项只画在父行与后续行之间，不盖住邻居。一次变化不止这样一段（例如几处目录同时收起）时直接换，不放进出动画。动画中又开合、滚动或行高变了，这段动画立即结束，退场中的行不能交互。认出宿主预告的结构变化之后的一段时间里，新出现的行从上方滑下并淡入、离开的行反向、其余行让位。预告的移动：新位置的行从原位置滑过来并亮一下，原位置的行直接隐去；换了 id 的移动（资源管理器的搬动、改名）新位置所在的上级收起时，最近的可见上级亮一下，id 不变的移动（设定树）新位置看不见时不亮。预告的新增亮一下，删除放离场动画。预告一秒内认不出的不放。
13. **离底距离。** 树发出离最后一行底部的像素（内容不够一屏时是 0）：挂上、滚动、行数或视口高度变了各发一次；一批行追加后仍不够一屏时同样再发。树还没量到自己的尺寸时（没进布局、停放着）不发，量到后补发。宿主据此分批加载。
14. **共享多选与拖影原语。** 变高流式树宿主可不经等高虚拟窗口，单独消费同套选择与拖影原语：范围连选可按宿主谓词跳过不可选的分组头行、只选可见目标行；起拖源推导在按中已选行时按当前可见阅读相对序交出全部选中项（不因点选先后乱序），按中未选行时单拖该行，并支持最外层父子去重或同构校验；正交激活树（当前打开项与多选集解耦）在普通单击时清空多选集并触发激活、修饰键点击只改多选集、`Escape` 清空多选集，且与 [ui.layout-drag](layout-drag.md) 起拖吞末尾 `click` 对齐（在已选行上起拖过门槛不提前清空多选）；共享拖影胶囊、取消回飞与隐藏 `aria-live` 播报使用同一组 `data-tree-drag-ghost`、`data-tree-drag-action`、`data-tree-drag-return`、`data-tree-drop-live` 标记。

## 状态与转换

拖动：空闲 → 按下 → 过了门槛（宿主允许）→ 拖动中（每帧交出落点）→ 放下（提交或不提交）或取消 → 空闲。拖动中宿主把拖动状态置空，等同取消。

时序与寿命：

- 落点交出是同步的：宿主在 `drag-hover` 里写回的动作，放下比较时已经可见。
- 宿主写回动作之前树不画反馈；动作变了，反馈与拖影的字跟着变。
- 动画预告只对它之后一秒内的刷新有效。

## 副作用与数据

无。树不存状态；展开、选择、焦点与滚动请求都由宿主给。

## 失败与恢复

无。宿主的函数抛错树不吞：渲染与事件处理里调用的按 Vue 的错误处理传出，拖动手势里调用的（`startDrag`、`resolveDrop`、`actionKey`）在指针事件的监听里抛出，走浏览器的全局错误报告。

## 边界与兼容

公开接口是 `@notnotype/nb-tree`（核心：行的字段、虚拟窗口、选择、按键导航、按字母跳转、缩进几何、动画预告的形状）与 `@notnotype/nb-tree/vue`（`VirtualTree` 与落点、反馈、行插槽的类型）。包是 `private`。DOM 上给测试与宿主用的标记以 `data-tree` 开头（`data-tree`、`data-tree-rows`、`data-tree-row`、`data-tree-drop`、`data-tree-drop-band`、`data-tree-drop-line`、`data-tree-drag-ghost`、`data-tree-drag-return`、`data-tree-drop-live`、`data-tree-dragging`、`data-tree-drag-source`、`data-tree-drag-action`）；宿主画的行里，缩进参考线带 `data-tree-guide`（拖动时不淡化）、展开箭头带 `data-tree-twisty`（停留展开时转动）。行上别的标记（设定树的 `data-tree-id`、`data-tree-toggle`）归宿主。

## 验收与 Smoke

1. **两个宿主同一套拖动。** 资源管理器拖动排序与移动的 e2e（`files-explorer.e2e.ts`）与设定树拖动的 e2e 都经同一个组件通过。
2. **大目录。** 几千行的目录里渲染的行数不随总数增长，键盘走到末尾时焦点行滚入视口；前方插入一项、行高变了时阅读位置停在同一行上（`files-explorer.e2e.ts` 的大目录）。滚轮滚动时每次滚动的重算与改动计数见 `layout-frames` 的 `tree-scroll`。

Smoke：`files-explorer.e2e.ts`。

## 实现合同

- **公开入口**：`@notnotype/nb-tree`（行的字段 `TreeRow`；窗口 `renderedRows`、`revealTop`、`clampTop`；选择 `click`、`range`、`contextSelect`、`selectAll`、`toggleFocused`、`prune`、`resolveDragSources`；按键 `navigate`；按字母跳转 `findByPrefix`；几何 `rowIndent`、`levelX`、`depthAt`；动画预告 `MotionNote`）与 `@notnotype/nb-tree/vue`（`VirtualTree`、`TreeDragGhost`、`useTreeSelection`、`modifiersOf`，类型 `TreeDropTarget`、`TreeDropFeedback`、`TreeRowBind`、`TreeRowSlot`、`TreeDragReturnInput`）。
- **owner 与依赖方向**：包 `nb-tree`。核心不依赖任何包（只许 `import type` 自 vue）；Vue 层只依赖 vue、nb-ui 的公开入口与 nb-layout 的拖动会话；两层都不引用宿主（资源管理器、canon 插件）。
- **关键不变量**：
  - 包的依赖边界：[`boundary.test.ts`](../../../packages/nb-tree/src/boundary.test.ts)。
  - 窗口只渲染视口与上下各 10 行，另加要保持挂载的行：[`core.test.ts`](../../../packages/nb-tree/src/core.test.ts)“只渲染视口与上下各 10 行余量，另加要保持挂载的行”。
  - 行刷新后焦点按“能聚焦”留、选择与锚点按“能选中”留：同文件“行刷新了、焦点停在能聚焦不能选中的“再显示”上”。
  - 缩进、参考线、插入线与按横向位置选层用同一套几何：同文件“第 d 层的行内容缩进、展开箭头中线与按横向位置选层是同一套”。
  - 范围连选过滤谓词跳过分组头行、多源起拖按可见阅读次序保序：同文件“Shift 范围支持过滤谓词”与“起拖源推导”。

## 证据

- 批准依据：开发者 2026-12-01 选“抽共用树组件”、新包 `nb-tree`（w00039 t50 README 与 [`plan.md`](../../../.agents/works/w00039-novel-writing-plugins/tasks/t50-entry-tree-shared/plan.md)）；GitHub Issue #290 Phase 1（共享多选多拖原语抽离与章节目录接入）。
- 实现入口：[`index.ts`](../../../packages/nb-tree/src/index.ts)、[`VirtualTree.vue`](../../../packages/nb-tree/src/vue/VirtualTree.vue)、[`useTreeSelection.ts`](../../../packages/nb-tree/src/vue/useTreeSelection.ts)、[`TreeDragGhost.vue`](../../../packages/nb-tree/src/vue/TreeDragGhost.vue)
- 合同测试：[`core.test.ts`](../../../packages/nb-tree/src/core.test.ts)、[`VirtualTree.dom.test.ts`](../../../packages/nb-tree/src/vue/VirtualTree.dom.test.ts)、[`TreeDragGhost.dom.test.ts`](../../../packages/nb-tree/src/vue/TreeDragGhost.dom.test.ts)；宿主上的 [`ExplorerTree.dom.test.ts`](../../../packages/neuro-book/src/plugins/explorer/web/components/ExplorerTree.dom.test.ts)、[`EntryTree.dom.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/components/entries/EntryTree.dom.test.ts)、[`ChaptersView.dom.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersView.dom.test.ts)
- Smoke：[`files-explorer.e2e.ts`](../../../packages/neuro-book/e2e/files-explorer.e2e.ts)；设定树的拖动是 [`canon-entry-tree-drag.e2e.ts`](../../../packages/neuro-book/e2e/canon-entry-tree-drag.e2e.ts)
