---
标签: ["state:local"]
---

# SwarmVisualCompare

蜂群总控台右侧滑出宽幅实景检视抽屉（R2 定稿 S04 `16:10` `0ms` 瞬切审片舞台 + S03 免关抽屉连翻器 + S08 抽屉底安静 L2 工程详情标签，承载于 `S01` 主浮岛舞台区内）。

## 布局

- **空间避让（零顶栏遮挡）**：抽屉与背景轻遮罩全部以 `position: absolute` 承载在主浮岛岛头与控制细带下方的 `relative flex-1 min-h-0` 舞台容器内（遮罩 `inset: 0`，抽屉 `top: 10px; right: 12px; bottom: 10px`），从物理层级上彻底消除窄屏换行遮挡顶栏与眉栏的问题。默认宽 `min(690px, calc(100% - 24px))`，开启「扩宽审片」平滑扩展至 `min(1060px, calc(100% - 24px))`。
- **抽屉顶栏**：节点状态圆点、衬线标题、状态胶囊、节点 ID 与归属战队元信息；右侧全部采用 `nb-ui` `Button` / `IconButton`，依次为 `↑ / ↓` 免关抽屉连翻器（含 `i / N` 等宽计数，键盘按 `Enter` 连翻时保持按钮焦点不被抽屉夺走）、`扩宽审片 / 标准宽度` 按钮与关闭按钮。
- **抽屉主体（带 `relative` 的单层滚动区）**：
  1. 当前进展摘要条 + 关联待批原语申购（经 `pickRelatedNodeChangeRequest` 优先返回尚未拍板的待批申购，拍完第 1 条自动推进展示同节点第 2 条）或总装终审闸门（仅 `isNodeEligibleForFinalMerge` 命中节点显示）的状态行（只读）；
  2. **有视觉证据节点**：`16:10` 宽幅审片舞台——默认选中横屏桌面代表图，通过 `nb-ui` `ViewSwitch` 无灰底槽切换证据面（`2× 真机实拍 / 定案原稿 / 改造前基线`）与对照方式（`0ms 瞬切 / 并排对照 / 4401 活原型`）；切换真机场景时经 `findPairedEvidenceIndex` 自动同步配对同场景定案原稿；是否同场景由 `isCurrentEvidencePairExact` 双向判定（亮暗主题只有一边齐全时，两个方向都算匹配；真无同场景原稿时底注如实写明「暂无同场景定案原稿，当前保留上一张参照」）；瞬切模式下当前选中的三面图像同格预挂载，仅通过 `visibility: visible / hidden`（零过渡）实现真 `0ms` 像素级找茬瞬切；
  3. **无视觉图像节点**：完全收起舞台（**0 空图框**），展示当前工序与上下游依赖跳链卡；
  4. **底部安静 L2 工程详情**：支持一键收起/展开，通过 `ViewSwitch` 无底槽切换 `文件写权范围`、`交接切片与提交`、`审计验收条款`。

## 交互

- 点击遮罩、关闭钮或由宿主收到 `Esc` 发出 `close`。
- 点击 `↑ / ↓` 或由宿主调用 `stepNode(delta)` 发出 `select-node(nextNodeId)`。
- 点击 `16:10` 瞬切画面、「正反瞬切」按钮或由宿主调用 `flipInstant()` 在 `2× 真机实拍` 与 `定案原稿` 间 `0ms` 翻转；`stepEvidence(delta)` 切换同面多张截图。
- 点“查看全部”发出 `open-all-crs`。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmVisualCompareProps {
    data: SwarmApiStateData;
    open: boolean;
    nodeId: string | null;
    /** 嵌入无遮罩右侧 L2 实况监视窗内部时设为 true：省略外层遮罩、绝对抽屉壳与重复头部，仅渲染 16:10 0ms 瞬切舞台与底部 L2 工程明细。默认 false */
    embedded?: boolean;
}

interface SwarmVisualCompareEmits {
    (event: "close"): void;
    (event: "select-node", nodeId: string): void;
    (event: "open-all-crs"): void;
}
```

无插槽；`defineExpose({flipInstant, stepEvidence, stepNode, focusDrawer, hasVisualStage})` 供宿主或外层 `SwarmLiveInspector` 驱动 `Space` 0ms 翻转与多图切换。

## 状态

- `state:local`：抽屉扩宽布尔值、对照模式（`flip` / `split` / `live-proto`）、当前瞬切面（`real` / `design` / `base`）、各面选中索引、L2 标签与收起态、冻结路径展开态、图片 `@error` 破图记录表（`brokenUrls`）。

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 检视抽屉进出场 | `closed → open` / `open → closed` | 点击节点 / 点击遮罩、关闭钮、`Esc` | 入场 `--motion-move` + `--ease-layout`；退场 `--motion-dialog-leave` + `--ease-dialog-leave` | 抽屉 `transform: translateX(calc(100% + 24px) ↔ 0)`（关闭态置 `inert`）；背景遮罩 `opacity`（`--motion-base`） | `transform: none`，仅保留遮罩 `opacity` |
| 抽屉扩宽审片 | `690px ↔ 1060px` | 点击「扩宽审片 / 标准宽度」 | `--motion-move` + `--ease-layout` | `width`（右缘锚定左展） | `transition: none` 即时切换 |
| 免关抽屉连翻节点 | `node A → node B` | 点击 `↑ / ↓` 或键盘上下方向键 | `0ms` | 抽屉保持打开与当前按钮焦点，内容与配对舞台原地切换 | `0ms` |
| `16:10` 舞台正反瞬切 | `real ↔ design ↔ base` | 点击舞台、正反瞬切按钮、`ViewSwitch` 或 `Space` | `0ms` | 同格预挂载 `<img>` 切换 `visibility: visible / hidden`（`transition: none`），零闪烁找茬 | `0ms` |
| 对照模式与 L2 标签切换 | `flip ↔ split ↔ live-proto` / L2 三标签 | 点击 `ViewSwitch` | 面板内容 `0ms`；激活衬板 `--motion-fast` | `nb-ui` `ViewSwitch` 标准令牌 | `0ms` |

## 不支持

- 不直接发起 HTTP 请求，也不同时挂载多个活原型 `<iframe>`。
