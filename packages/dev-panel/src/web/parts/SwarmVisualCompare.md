---
标签: ["state:local"]
---

# SwarmVisualCompare

蜂群总控台右侧滑出宽幅实景检视抽屉（R2 定稿 S04 `16:10` `0ms` 瞬切审片舞台 + S03 免关抽屉连翻器 + S08 抽屉底安静 L2 工程详情标签）。

## 布局

- **空间避让**：顶部让出顶栏与眉栏（`top: 94px`），底部留出 `72px` 净空给贴底悬浮指挥条，三层各就其位零遮挡；背景配轻半透明遮罩（点击关闭）。默认宽 `min(690px, calc(100vw - 28px))`，开启「扩宽审片」平滑扩展至 `min(1060px, calc(100vw - 28px))`。
- **抽屉顶栏**：节点状态圆点、衬线标题、状态胶囊、节点 ID 与归属战队元信息；右侧全部采用 `nb-ui` `Button`，依次为 `↑ / ↓` 免关抽屉连翻器（含 `i / N` 等宽计数）、`扩宽审片 / 标准宽度` 按钮、单代理 `暂停 / 恢复` 按钮与关闭按钮。
- **抽屉主体（带 `relative` 的单层滚动区）**：
  1. 当前进展摘要条 + 关联待批原语申购或总装终审闸门（仅 `isNodeEligibleForFinalMerge` 命中的终验门禁或队尾待合入节点才显示，不对无关业务节点滥显）的上下文快捷拍板行 + 预挂载的 `#swarm-drawer-action-status`（`role="status"`，常驻显示只读/禁用原因、在途收件锁与 `202 / 409` 人话回执）；
  2. **有视觉证据节点**：`16:10` 宽幅审片舞台——默认选中横屏桌面代表图，通过 `nb-ui` `ViewSwitch` 无灰底槽切换证据面（`2× 真机实拍 / 定案原稿 / 改造前基线`）与对照方式（`0ms 瞬切 / 并排对照 / 4401 活原型`）；切换真机场景时经 `findPairedEvidenceIndex` 自动同步匹配同场景定案原稿（无同场景原稿时底注显式注明「无同场景定案原稿，当前为关联对照稿」）；瞬切模式下当前选中的三面图像同格预挂载，仅通过 `visibility: visible / hidden`（零过渡）实现真 `0ms` 像素级找茬瞬切；下方提供全部已登记 `2× 真机图`、`定案原稿`、`改造前基线图`（严格独立，绝不混入原定案稿）的场景芯片条；`4401 活原型` 仅在显式切入该模式时按需挂载单个 `<iframe>`，切节点或退出立即卸载；
  3. **无视觉图像节点**：完全收起舞台（**0 空图框**），展示待拍板阻塞摘要与上下游依赖跳链卡（非底座无依赖节点准确标为「无前置依赖」，点击前驱或后继节点直接免关抽屉跳转）；
  4. **底部安静 L2 工程详情**：支持一键收起/展开，通过 `ViewSwitch` 无底槽切换 `文件写权范围`（含跨插件冻结锁路径）、`交接切片与提交`、`审计验收条款`（含审计评语、验收标准、阻塞原因、未做/差异清单与关联文档链接）。

## 交互

- 点击遮罩、关闭钮或由宿主收到 `Esc` 发出 `close`。
- 点击 `↑ / ↓` 或由宿主调用 `stepNode(delta)` 发出 `select-node(nextNodeId)`。
- 点击 `16:10` 瞬切画面、「正反瞬切」按钮或由宿主调用 `flipInstant()` 在 `2× 真机实拍` 与 `定案原稿` 间 `0ms` 翻转；`stepEvidence(delta)` 切换同面多张截图。
- 点击「暂停代理 / 恢复代理」发出 `node-pause` / `node-resume`；上下文快捷拍板发出 `approve-cr` / `open-all-crs` / `approve-final-merge`。

## 数据

```ts
import type {ChangeDecisionReceipt, SwarmApiStateData} from "../host/swarm.js";

interface SwarmVisualCompareProps {
    data: SwarmApiStateData;
    open: boolean;
    nodeId: string | null;
    canControl: boolean;
    disabledReason?: string | null;
    busyIntent: string | null;
    busyRequestId: string | null;
    receipts?: Readonly<Record<string, ChangeDecisionReceipt>>;
    finalMergeReceipt?: ChangeDecisionReceipt | null;
}

interface SwarmVisualCompareEmits {
    (event: "close"): void;
    (event: "select-node", nodeId: string): void;
    (event: "node-pause", nodeId: string): void;
    (event: "node-resume", nodeId: string): void;
    (event: "approve-cr", payload: {
        requestId: string;
        action: "approve";
        baseTopologyRevision: number;
        payloadDigest: string;
        title: string;
    }): void;
    (event: "open-all-crs"): void;
    (event: "approve-final-merge"): void;
}
```

无插槽；`defineExpose({flipInstant, stepEvidence, stepNode, focusDrawer})` 供宿主在鼠标点开抽屉时将焦点平滑移入抽屉根（`tabindex="-1"`，`preventScroll: true`）并响应全局 `Space` / 方向键。

## 状态

- `state:local`：抽屉扩宽布尔值、对照模式（`flip` / `split` / `live-proto`）、当前瞬切面（`real` / `design` / `base`）、各面选中索引、L2 标签与收起态、冻结路径展开态、图片 `@error` 破图记录表（`brokenUrls`）。

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 检视抽屉进出场 | `closed → open` / `open → closed` | 点击节点 / 点击遮罩、关闭钮、`Esc` | 入场 `--motion-move` + `--ease-layout`；退场 `--motion-dialog-leave` + `--ease-dialog-leave` | 抽屉 `transform: translateX(104% ↔ 0)`（关闭态 `pointer-events: none`）；背景遮罩 `opacity`（`--motion-base`） | `transform: none`，仅保留遮罩 `opacity` |
| 抽屉扩宽审片 | `690px ↔ 1060px` | 点击「扩宽审片 / 标准宽度」 | `--motion-move` + `--ease-layout` | `width`（右缘锚定左展） | `transition: none` 即时切换 |
| 免关抽屉连翻节点 | `node A → node B` | 点击 `↑ / ↓` 或键盘上下方向键 | `0ms` | 抽屉保持打开，内容与配对舞台原地切换 | `0ms` |
| `16:10` 舞台正反瞬切 | `real ↔ design ↔ base` | 点击舞台、正反瞬切按钮、`ViewSwitch` 或 `Space` | `0ms` | 同格预挂载 `<img>` 切换 `visibility: visible / hidden`（`transition: none`），零闪烁找茬 | `0ms` |
| 对照模式与 L2 标签切换 | `flip ↔ split ↔ live-proto` / L2 三标签 | 点击 `ViewSwitch` | 面板内容 `0ms`；激活衬板 `--motion-fast` | `nb-ui` `ViewSwitch` 标准令牌 | `0ms` |

## 不支持

- 不直接发起 HTTP 请求，也不同时挂载多个活原型 `<iframe>`。
