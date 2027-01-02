---
标签: [state:local, state:inject]
别名: ["工作流运行视图", "运行图", "Workflow Run"]
---

# WorkflowRunShell

一次工作流运行的完整视图：展开态顶部是 40px 单层工作流页头（状态细标、单次完整标题、等宽数字摘要、无底槽浮纸 `ViewSwitch` 与轻量动作），下方直接铺展活态拓扑图或耗时时间线与右侧节点检视器；单步短流程收起态只留一行紧凑胶囊。它只认协议里的图快照，不认任何具体流程；领域的东西（产物对照、采纳按钮）由宿主放进插槽。行为合同见 [`ui.workflow-view`](../../../../docs/specs/ui/workflow-view.md)。

## 布局

- 展开态顶栏（40px 单层页头）：左侧为 `lead` 插槽、柔和语义状态细标、完整标题（只出现一次）与等宽数字摘要（节点数、耗时、缓存命中、token、花费；窄宽下自动收起尾部次要统计）；右侧为无底槽浮纸 `ViewSwitch`（活态拓扑图 / 耗时时间线）、`inline-dock` 插槽、停止与（单步或受控展开时的）收起按钮。
- 收起态顶栏：单步短流程未展开时渲染 `lead` 插槽、`WorkflowRunCapsule` 与 `inline-dock` 插槽。
- 中间主舞台：画布区（活态拓扑图或耗时时间线，无内套外框）与下方可选 `artifact` 插槽；无 `artifact` 时画布铺满主舞台高度。
- 底边：`actions` 插槽，以细分割线隔开，不随内容滚走。宿主的右下角摆着别的东西时设 `--run-shell-corner-reserve`（宽度），动作往里让。
- 检视器按**自己的宽度**自适应，不看窗口（它常被放进侧栏或分屏）：640 像素起占右边独立一列（640–879 像素宽 254px，880 像素起宽 288px，与画布以两端内缩细竖线分隔，不遮挡节点）；窄于 640 像素从底边升起，后面有遮罩，至多占七成高。

组件占满父元素的高度，父元素要给高度；收成一行、又没有产物时只占一行。

## 交互

- 没有循环、分支、批处理与人工门、节点不超过 6 个的流程缺省只留胶囊，出错的除外；点展开按钮、点进度链上的点，或宿主给了 `selected`，展开；之后关掉检视器图不跟着收起。其余缺省展开。
- 图与时间线共用一个选中：换视图不丢。再点一次同一个节点、点画布空白、按 Escape、点遮罩、点检视器的关闭按钮都取消选中。
- 选中的节点从快照里消失（帧太大时后端把旧节点折掉）时自动取消选中。
- 底部抽屉出现时焦点移进去；右侧的检视器不抢焦点。

## 数据

```ts
type WorkflowRunTone = "running" | "waiting" | "completed" | "failed" | "stopped";
type WorkflowRunView = "graph" | "timeline";
type WorkflowDetailState = "loading" | "ready" | "failed";

interface WorkflowRunShellProps {
    graph: WorkflowGraphSnapshot;
    /** 胶囊上的名字 */
    title: string;
    tone: WorkflowRunTone;
    /** 状态的说法；缺省写状态的通用名 */
    statusText?: string;
    /** 画布上的标题；缺省同 title */
    heading?: string;
    /** 整次运行的耗时 */
    durationMs?: number | null;
    /** 此刻的毫秒时间戳：还在跑的节点按它读秒；缺省用快照的 updatedAt */
    now?: number;
    tokens?: number | null;
    costUsd?: number | null;
    /** 选中的节点；给了就是受控，不给由组件自己记 */
    selected?: string | null;
    /** 看哪种视图；受控规则同上 */
    view?: WorkflowRunView;
    /** 展开还是只留胶囊；受控规则同上 */
    expanded?: boolean;
    /** 选中节点的详情；不是当前选中的那个时不显示 */
    detail?: WorkflowGraphNodeDetail | null;
    detailState?: WorkflowDetailState;
    stoppable?: boolean;
    stopping?: boolean;
    stopLabel?: string;
    /** 工序 id 到名字，时间线分组用 */
    stageLabels?: Readonly<Record<string, string>>;
    /** 没有注入翻译端口时用的语言 */
    locale?: string;
}

interface WorkflowRunShellEmits {
    /** 选中变了；宿主据此去读详情 */
    (event: "update:selected", nodeId: string | null): void;
    (event: "update:view", view: WorkflowRunView): void;
    (event: "update:expanded", expanded: boolean): void;
    (event: "stop" | "retry-detail"): void;
}

interface WorkflowRunShellSlots {
    /** 顶栏最前面 */
    lead?: () => unknown;
    "inline-dock"?: () => unknown;
    artifact?: () => unknown;
    actions?: () => unknown;
    /** 节点检视器底边固定动作区 */
    "inspector-actions"?: (props: {node: WorkflowGraphNode; detail: WorkflowGraphNodeDetail | null}) => unknown;
}
```

没有 expose；attrs 落在根元素。

## 状态

展开与收起按高度过渡（`nb-ui-expand`）；占一列时列宽用 `--motion-layout` 展开；检视器从右边滑入、抽屉从底边升起（`--motion-enter`），遮罩淡入（`--motion-base`）。减弱动效时只剩透明度。图换成时间线不做过渡：两者内容完全不同，淡入淡出只会让人多等。

## 不支持

不发请求、不订阅、不记住选中与视图；不能编辑流程；没有第三种视图。

## 隐藏通道理由

`state:inject`：读宿主注入的翻译端口，没有时自己建缺省端口并交给子组件。
