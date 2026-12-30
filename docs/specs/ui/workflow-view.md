---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: ui.workflow-view
owners:
  - nb-workflow-ui
---

# 工作流运行视图

## 目标与非目标

前端工作区包 `@notnotype/nb-workflow-ui` 把一次工作流运行画给人看：活态拓扑图、耗时时间线、节点检视器、一行胶囊与对话里的紧凑卡片。它只认 [`workflow.host`](../workflow/host.md) 输出 15 的图快照，不认任何一条具体流程，应用与别的宿主共用；领域的内容（候选稿对照、采用按钮）由宿主放进插槽。

不承诺：

- 发请求、订阅、读写存储，或自己起定时器：图快照、节点详情与此刻的时间都由宿主给。
- 编辑流程：不能拖动卡片、拉线、增删步骤。
- 记住选中、视图与展开：换一次挂载就回到缺省，要记住由宿主受控。
- 画快照里没有的步骤。后端折掉的旧节点、折成一张的批处理，这里不还原。

## 术语与参与者

- **宿主**：挂载组件、给数据、接动作的一方。
- **图快照、节点详情**：[`workflow.host`](../workflow/host.md) 输出 15 的 `WorkflowGraphSnapshot` 与 `WorkflowGraphNodeDetail`。
- **单步流程**：节点不超过 6 个，没有循环、人工门与批处理，边全是普通的先后。
- **叠卡**：并行多于 4 路时后端折成的一个批处理节点。

## 输入与前置条件

- 核心入口 `.` 是纯函数：图快照进，坐标、因果路径、时间线、进度链出。渲染入口 `./vue` 的组件经 props 收同一份快照。
- 运行视图 `WorkflowRunShell` 另收标题、状态色调、耗时、用量与选中节点的详情；`selected`、`view`、`expanded` 各自给了就受控，不给由组件自己记。
- 父元素要给运行视图高度；宽度按组件自己量，不看窗口。
- 样式需要宿主加载 nb-ui 的变量与本包的 `./tailwind.css`。没有注入翻译端口时用包内目录，语言取 `locale`，缺省 `zh-CN`。

## 输出与可观察行为

1. **布局是确定的。** 同一份快照得到同一组坐标：先后从左到右，并行的在同一列、对称地分在主轴两侧，汇合后回到主轴。卡片互不相压、不出画布。
2. **循环只画一轮。** 一个循环画成一口井，缺省是最新一轮，轮次按钮换看别的轮；进来的边接这一轮的开头，出去的边接这一轮的末尾。选中别的轮次里的节点时自动换到那一轮。回边是一条虚线弧，从井底下面绕回开头、不穿过卡片，原因写在井外的弧底；上限多于一轮、还没回过时画一条没走过的回边。
3. **选中亮出因果。** 点一个节点，它和直接相连的上下游亮着，其余退后；再点一次或点空白取消。Enter 与空格等同于点击。
4. **单步回放。** 从第一列起一列列往后走：走过的照实，后面的显示没开始，走完回到实时。只改显示。
5. **特殊节点各有形状。** 人工门盖一枚“裁”字印并写等待裁定；命中缓存的画绿色闪电；叠卡写总数、进度与待核数；回退与跳过的去向画虚线。
6. **时间线。** 一行一个节点，条的位置与长短是开始与耗时，还在跑的画到此刻；循环的每一轮各成一组。没有步骤在跑的长空档缩短成一截，写出等了多久。终点不占一行，没开始的节点没有条。
7. **检视器。** 写角色、轮次、状态，以及有值的模型、耗时、用量与花费，没有的不画；再依次是子项、发现、失败原因、输入、正在输出、输出。叠卡的子项能在“全部”与“异常待核”（作了标记的与失败的）之间切换：有待核子项时缺省只列“异常待核”，没有时列“全部”，换节点回到缺省。详情没到或不是这个节点的，只显示节点自己的信息；读取失败能重试。
8. **三档呈现。** 单步流程缺省收成一行胶囊，点展开按钮、进度链上的点，或宿主指定了节点才展开；出错的单步流程与其余流程缺省展开。收成一行时产物与动作两个插槽照常在。
9. **两种视图共用一个选中。** 活态拓扑图与耗时时间线，没有第三种；换视图不丢选中。
10. **宽窄。** 运行视图不窄于 900 像素时检视器占右边一列，640 到 900 盖在画布右上，窄于 640 从底边升起、后面有遮罩。任何宽度下页面没有横向滚动，画布自己横向滚动。
11. **胶囊与紧凑卡片。** 胶囊写名字、状态、进度链、缓存次数与耗时，宿主允许时有停下。紧凑卡片两行，适合 320 像素宽的对话；“查看运行图”与点进度链都交给宿主去打开。进度链里并行的叠成一格，循环写轮次，步骤多时只留正在进行的一段。
12. **外观的底线。** 颜色全部取 nb-ui 的变量；没有侧边与顶边的装饰色条；中文不用斜体，强调用强调字体。减弱动效时没有位移，只剩透明度。

## 状态与转换

- 换一份快照不动选中；选中的节点不在新快照里时放开选中并发出 `null`。
- Escape、点遮罩、点检视器的关闭按钮都放开选中。底部抽屉出现时焦点移进去，右侧的检视器不抢焦点。
- 受控的 `selected`、`view`、`expanded` 只发事件，宿主不改就不变。

## 副作用与数据

无。

## 失败与恢复

- 空快照写“还没有开始的步骤”，不画空画布；对话卡片的图没到时写宿主给的说明。
- 边的一端不在快照里时丢掉这条边。

## 边界与兼容

- 公开入口：`.`（核心）、`./vue`、`./lab-sources`、`./locales`、`./tailwind.css`。包不发布到 npm。
- 核心与渲染层只以 `import type` 引 `@notnotype/nb-workflow/protocol`，不引 `node:*`、`bun:*` 与图形库；源码与消息目录里没有任何领域的词。

## 验收与 Smoke

1. 写作的审修循环、不含写作的并行与人工门编排、多步世界推演（28 项叠卡含 2 项待核、两条分支）三套快照，经同一组组件画出来：1440、600 与 390 像素宽都没有横向溢出、控制台没有报错。
2. 在应用里打开真实运行的图，换到时间线，选中的节点还在；Escape 关掉检视器。

Smoke：Component Lab 的 `nb-workflow-ui/` 场景，与 `e2e/writing-draft.e2e.ts`。

## 证据

- 批准依据：[提案：`nb-workflow` 重构与敏捷写作管线实现方案](../../proposals/workflow-ui-and-writing-pipeline.md)（开发者 2026-12-26 接受）；外观按评审第二轮的方案丙，并入方案甲的画布与因果高亮、方案乙的分组时间线与印章。
- 实现入口：[`src/index.ts`](../../../packages/nb-workflow-ui/src/index.ts)、[`src/vue/index.ts`](../../../packages/nb-workflow-ui/src/vue/index.ts)
- 合同测试：[`layout/graph.test.ts`](../../../packages/nb-workflow-ui/src/layout/graph.test.ts)、[`layout/fold.test.ts`](../../../packages/nb-workflow-ui/src/layout/fold.test.ts)、[`layout/views.test.ts`](../../../packages/nb-workflow-ui/src/layout/views.test.ts)、[`timeline.test.ts`](../../../packages/nb-workflow-ui/src/timeline.test.ts)、[`WorkflowLiveGraph.dom.test.ts`](../../../packages/nb-workflow-ui/src/vue/WorkflowLiveGraph.dom.test.ts)、[`WorkflowNodeInspector.dom.test.ts`](../../../packages/nb-workflow-ui/src/vue/WorkflowNodeInspector.dom.test.ts)、[`WorkflowRunShell.dom.test.ts`](../../../packages/nb-workflow-ui/src/vue/WorkflowRunShell.dom.test.ts)、[`style-tokens.dom.test.ts`](../../../packages/nb-workflow-ui/src/vue/style-tokens.dom.test.ts)、[`architecture.test.ts`](../../../packages/nb-workflow-ui/src/architecture.test.ts)
- Smoke：[`e2e/writing-draft.e2e.ts`](../../../packages/neuro-book/e2e/writing-draft.e2e.ts)
