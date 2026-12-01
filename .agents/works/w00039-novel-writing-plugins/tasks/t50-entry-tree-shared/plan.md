# t50 共用树组件与设定树的拖动：计划

## Context

开发者 2026-12-01：设定树不能滚（已修，见 README）；问设定树能不能复用资源管理器的树，“拖拽排序移动这些逻辑不用维护两份”；同日选“抽共用树组件”。

盘点（Sonnet 子代理只读调研，2026-12-01）的结论：

- 资源管理器的树（`explorer/web/components/ExplorerTree.vue` 894 行、`ExplorerRow.vue` 392 行、`web/tree/*`、`tree-drag.ts`、`actions/drop.ts`）里，虚拟窗口、行高探针、滚动锚点、容器焦点与 `aria-activedescendant`、动画窗口、叠加滚动条是通用的；按键交给宿主、内联输入、缩进参考线、FLIP、拖动手势、停留展开、落点反馈、拖影与播报是机制通用、细节混着文件语义；行内容、根行、文件地址运算、列目录的模型、树外落点（打开到编辑区、引用进对话框）是文件语义。
- nb-ui 的 `Tree`（Reka 的 roving focus，没有虚拟化、拖动、内联输入）与资源管理器的树焦点模型不同；使用方只有设定树与 Lab 导航。
- **nb-ui 不能依赖 nb-layout**（[`monorepo-boundaries.md`](../../../../../docs/modules/monorepo-boundaries.md) 的布局工具一行，ADR 0054），而拖动会话（`useDragSession`、`useLayoutExtent`、`dropTargetAt`）在 `@notnotype/nb-layout/vue`。所以共用树放不进 nb-ui；先例是 `nb-agent-ui`：核心纯 TS、Vue 层依赖 nb-ui 与 nb-layout。
- canon 内核已经能把条目放到任意位置：`place` 写入带 `parent`、`folder`、`after`（放在哪个同级之后，`null` 是最前；`nb-canon/src/world/entry-edits.ts` 的 `orderAfter` 取中数），不用改内核。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 共用树放哪 | 新包 `packages/nb-tree`：核心 `.`（纯 TS：虚拟窗口、选择、按键导航、落点几何、动画预告的认领）与 Vue 层 `./vue`（组件壳，依赖 nb-ui 与 nb-layout） | 放进 nb-ui（要新 ADR 部分取代 0054，nb-ui 变成拖着 nb-layout 的包，nb-story 发布多一个依赖）；手势由宿主注入（接口难看） |
| 拖动手势 | 沿用 nb-layout 的拖动会话 | 另写 |
| 设定树的按字母跳转 | 共用树核心加 typeahead（Reka 的 `Tree` 白给的，换树不能退） | 从 Spec 删掉这一条 |

**待开发者定**：新包 `nb-tree` 还是改规则放进 nb-ui（推荐新包）。

## 关键设计

### `packages/nb-tree`（新）

- 行是扁平的结构字段：`{id, depth, expandable, expanded, parent, focusable?, selectable?, position?, siblings?}`，宿主的数据另带；行内容由插槽 `row` 画（`{row, selected, active, edit, guide}`）。
- 组件 `VirtualTree`：props `rows`、`selected`、`focus`、`label`、`multiple`、`handleKey`、`editing`、`scrollRequest`、`motion`、`indentGuides`、`guideMinDepth`、`startDrag`、`drag`（通用的落点反馈形状：浅底的行范围、行头深一档、插入线的行与层、拖影文字）、`outsideDrop`（树外落点的解析，宿主注入；资源管理器在这里接打开到编辑区与引用进对话框）；emits 同 `ExplorerTree` 现在的，另加 `blank-context`。
- 核心函数从 explorer 搬过来并去掉文件语义：`window.ts` 整个；`selection.ts` 的 click、range、contextSelect、toggleFocused（“能聚焦”“能选中”拆成两个字段）；`keys.ts` 的导航部分，具名命令由宿主给键表；`drop.ts` 的几何（行里三段、缝按横向位置选层、沿 parent 找锚点、只比较决定结果的字段），接收与否由宿主的 `resolveDrop` 判。缩进常数只留一处，行、参考线、落点层级共用。
- DOM 契约：共用树的属性用 `data-tree-*`；行插槽的根元素自己带宿主的属性，资源管理器照旧有 `data-explorer-row`，40 个只拿它打开文件的 e2e 不用改。

### 第 2 片的组件形状（读完 `ExplorerTree.vue` 以后定，2026-12-01）

`packages/nb-tree/src/vue/VirtualTree.vue`，`<script setup lang="ts" generic="R extends TreeRow, O, A">`（`O` 是落点，`A` 是落点动作，都归宿主）。从 `ExplorerTree.vue` 整段搬过来，按下表把文件语义换成宿主给的东西：

| `ExplorerTree` 里的 | `VirtualTree` 里换成 |
|---|---|
| `row.kind === "edit"` 不响应按下；只有 root、entry 发右键 | `isFocusable(row)` 才响应；`isSelectable(row)` 才发 `row-context`；另加 `blank-context`（空白处右键） |
| `editing`（名字、错误、在提交） | `editingId`：只用来保持挂载与滚入视口；输入框归行插槽 |
| `expandedIds` 里按 `kind` 判 | `row.expandable && row.expanded` |
| 动画认预告里的 `parentAddress` | 属性 `parentOf(id)`（缺省按行的 `parent`） |
| `overOf` 里的 editor、reference 两种树外落点 | 属性 `resolveDrop(target)`：`target` 是 `{kind: "row", id, offset, x} \| {kind: "blank"} \| {kind: "outside", point, top}`，宿主返回 `{over: O, action: A} \| null`；树外的显示（工作台的 `show`）归宿主在 `drag-hover` 里做 |
| `dropKey(action)` | 属性 `actionKey(action)` |
| 停留展开里“动作是移入这个目录” | 属性 `expandOnHover(over, action) => id \| null` |
| `dropMarks` 按动作种类取几何 | 属性 `feedback(action) => {band?: id; header?: boolean; line?: {row: id; depth: number}; kind: string} \| null`，树按行算像素 |
| `dropLabel`、`nameOfRow`、拖影文字 | 属性 `describeDrag(sources, action) => {what: string; action: string}` |
| `rootPositions`、根的分组线 | 留在行插槽（`ExplorerRow` 自己算，宿主把位置放进行数据） |
| `LEVEL_X`（16 + 12d）与 `ExplorerRow`、`drop.ts` 里的缩进常数 | 核心导出 `indentX(depth)` 一处，三方都用它 |
| `data-explorer-*` 属性 | 树自己的属性用 `data-tree-*`；每行包一层定位的外壳 `[data-tree-row]`，外壳上放位置、过渡、`data-motion-*`；行插槽的根元素保留宿主原有的属性（`data-explorer-row`、拖动源淡化等由插槽参数 `dragSource` 交给行自己写），40 个只拿它打开文件的 e2e 不用改 |

插槽 `row`：`{row, index, domId, selected, active, height, guideActive, dragSource, expandPending, press(event, part), activate(), context(event)}`。拖影与播报、叠加滚动条、行高探针、滚动锚点、`flush: "sync"` 的落点回传、`rendered` 复用旧数组都原样搬，注释照搬。

资源管理器迁移后，`ExplorerTree.vue` 只剩：把 `Row` 交给 `VirtualTree`、行插槽画 `ExplorerRow`、`resolveDrop` 里接 `tree-drag.ts` 的树外落点与 `previewDrop`、`feedback` 与 `describeDrag` 按 `DropAction` 算、两个工作台落点的 `show`。

### 资源管理器迁移

`ExplorerTree.vue` 变成 `VirtualTree` 加文件的行插槽与落点规则；`controller.ts` 不动接口。三处高风险照原样保留并加注释：`rendered` 复用旧数组（w00046 t19 的性能修正）、对 `rows` 的三个 watcher 的先后、`flush: "sync"` 的落点回传。

### 设定树

- `EntryTree.vue` 改用 `VirtualTree`：分组行、“再显示”“读取中”是宿主合成的行（后两种不能选中、“再显示”能聚焦能点）；单选；方向键只移焦点、Enter 打开（同现在）；右键与空白处右键“在它下面新建”；空状态与断开横幅留在树外。外观换成资源管理器的行（缩进、行高、圆角底色）。
- 拖动（新）：落在哪就放到哪。落在条目行中段：成为它的子条目，放在最后；落在两行之间：上级、分组取那条缝所在的层，放在缝上面那一项之后（缝上面是分组行时放在这个分组的最前）；落在分组行中段：移到这个分组、根这一层的最后；落在自己或自己的下层：没有落点。一次 `place` 写入、一条修订，标题“移动某某”；被拒时原因走页面提示（同现在的“移动到”）。马甲的位置照样能拖。
- 拖影写名字与动作（“移到 学院 下面”“放在 星瑾 后面”），动作经 `aria-live` 播报。键盘不拖（同资源管理器），用“条目属性”里的上级与分组。

## Spec 与文档改动

- 新 Spec `docs/specs/ui/virtual-tree.md`（`nb-tree` 的组件合同：虚拟窗口、焦点、按键交给宿主、拖动与落点反馈、动画），从 `workbench/files-explorer.md` 里把通用部分挪过去，那边改成链接。
- `canon/author-ui.md` 输出 2、5 改外观与按键；新加一条“拖动”。
- `monorepo-boundaries.md` 加 `nb-tree` 一行；nb-ui `Tree.md`、`ExplorerTree.md` 的“另写”两句改掉。

## 切片

1. 新包骨架与核心纯 TS（搬 window、selection、keys 的导航、drop 的几何、typeahead），单测随搬随过。
2. `VirtualTree` 组件壳；资源管理器迁过去。`files-explorer.e2e.ts`（30 条）、`lab-explorer.e2e.ts`、`ExplorerTree` 与 `FilesExplorer*` 的 dom 测试全过，`perf:files` 的 D3 与 `layout-frames` 的 `tree-scroll` 对照起点不变差。这一片单独合入。
3. 设定树改用它（不含拖动）；canon 的 9 个 e2e 文件里用到树的定位迁移。
3b. 资源管理器的选择与按键改用 `nb-tree` 核心（第 2 片审查 F3，2026-12-01 定）：`tree/selection.ts`、`tree/keys.ts` 换成 `selection`、`navigate`，核心补上资源管理器要的 `pending`、`include` 与按键表；`Row` 直接带结构字段，去掉 `ExplorerTree` 的包装层。`tree.test.ts` 里对应的用例改成断言资源管理器的行为，不重复核心的单测。
4. 设定树的拖动；e2e 写拖动的几种落点与取消。
5. 实现审查：第 2 片前端审查（Sonnet）加一位只看资源管理器回归的；第 3、4 片前端审查（Sonnet）。处理、合入、晋升。

## 验收映射

| Spec | 测试 |
|---|---|
| `ui/virtual-tree` 各条 | `nb-tree` 的单测与 dom 测试；资源管理器的 `files-explorer.e2e.ts` 作回归网 |
| `files-explorer.md` 原有的拖动、焦点、动画条目 | `files-explorer.e2e.ts` 原样通过 |
| author-ui 输出 2、5 | `EntryTree.dom.test.ts`、`entries-view.dom.test.ts`、`canon-author.e2e.ts` |
| author-ui 新的拖动条目 | `canon-entry-tree-drag.e2e.ts`（新）：排序、换上级、换分组、落到自己下层没有落点、Escape 取消 |

## 验证

- 起点基线：`files-explorer.e2e.ts`、`lab-explorer.e2e.ts`、`canon-author.e2e.ts`、`perf:files`（D3）、`layout-frames tree-scroll` 各跑一遍记下。
- 第 2 片合入前：上面几项加 `ExplorerTree`、`FilesExplorer*` 的 dom 测试与 `tree.test.ts`、`plan.test.ts`。
- 第 3、4 片：canon 用到树的 9 个 e2e 文件（超过 8 个，写明理由）。

## 不做与风险

- 不做：键盘拖动；从系统文件管理器拖进来；多选拖动（设定树单选）。
- 风险：资源管理器的拖动几何与同步时序（盘点的第 1 条风险），由 `files-explorer.e2e.ts` 的 10 条拖动用例兜底，每改一步跑这 10 条；性能由 `perf:files` D3 对照。
