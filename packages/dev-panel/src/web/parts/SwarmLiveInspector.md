---
标签: ["state:local"]
---

# SwarmLiveInspector

活态蜂群图谱与编排全景共用的**无遮罩右侧 L2 实况监视窗**（S01 定稿还原）。点击画布任意专家团、活跃代理、待拍板项或已交稿 `2×` 节点时在舞台布局内从右缘平滑推开（默认宽 `460px`，支持一键扩宽至 `760px` 审看 `2×` 大图），**绝不铺设背景遮罩、绝不锁死左侧图谱画布**：用户随时可直接点击左侧画布上另一个节点秒换监控目标，或用键盘 `↑/↓` 切换节点、`Space` 触发 `0ms` 原稿/实拍瞬切、`Esc` 收起并归还焦点。

## 布局

- **外层推挤槽位（`.l2-inspector-slot`）**：与左侧 `SwarmLiveGraph` 并排处于 `.stage-body` 弹性行内。收起态宽 `0px`、不占空间且绑定 `inert`；展开态默认宽 `min(460px, calc(100% - 16px))`，扩宽态宽 `min(760px, calc(100% - 16px))`，四周留 `8px` 右上下浮岛呼吸边距（圆角 `--radius-panel`、宣纸底 `--bg-panel`、抬升纸影）。
- **监视窗头部（`.l2-head`）**：
  - 左上为等宽 `workTag` 标签、归属专家团名、实时会话模型/运行器短标（含运行中时的「实时在跑」标识）与宋体衬线主标题（`--font-display`）；
  - 右上操作簇依次为 `↑ / i/N / ↓` 节点切换胶囊（`nb-ui` `IconButton`）、`扩宽 / 收窄` 按钮（`nb-ui` `Button`）与 `关闭` 按钮（`Esc`）；
  - 头部底行呈现状态点/拍板菱形、当前动作与时长、一键复制分支或工作树名胶囊，以及直达评审板 / Task / Work / 蜂群总控台的快捷链接。
- **维度切换条（`.l2-tabs-bar`，单节点模式显示）**：使用 `nb-ui` 无灰底槽 `ViewSwitch`（`size="xs"`，切换相邻项 `0px` 位移）在 `最近动作`、`改动与文件` 与可选 `2× 对比`（仅当该节点具备已登记视觉证据时显示）之间 `0ms` 切换。
- **单层纵向滚动主体（`.l2-body.nbdev-scroll-y`）**：显式带 `position: relative` 与 `scrollbar-gutter: stable`，承载：
  1. **专家团概览模式（`squad:<id>`）**：展示专家团职责边界、相对 `master` 已采样改动汇总，以及组内全部节点列表（点击任一行直切该节点实况）；
  2. **最近动作（`tail`）**：对活跃 Orca 会话按**倒序（最新一条排在最上方）**展示来自 `GET /api/now/agents/:sessionId/tail` 的动作与工具调用列表（英文工具状态映射为直白中文「已完成 / 运行中 / 失败」等），取数时间独立置于区头（`读取于 HH:MM:SS`），配手动「刷新」按钮；对评审板、交稿切片、Chief 与终站节点展示结构化状态步进记录；
  3. **改动与文件（`diff`）**：对关联工作树的节点展示来自 `GET /api/now/checkouts/:key/diff-stat`（带 30 秒 TTL 自动刷新）的相对 `master` 变更文件数、`+新增 / -删除` 行数、未提交已跟踪/未跟踪文件数、统计时间、安静边界说明「仅列改动文件与增删行数」及逐文件增减清单；
  4. **2× 对比（`visual`）**：直接嵌入经 Gate 3 验证的 `SwarmVisualCompare`（`embedded` 模式），提供双图层预挂载 `visibility: hidden` 真 `0ms` 原稿/实拍瞬切、`Space` 翻转、同场景双向配对、并排对照、`4401` 活原型单 `iframe` 挂载及可收起的 L2 工程范围/切片/验收明细；
  5. **卡片离开画布提示模式（`endedNotice`）**：当原选中卡片在后台轮询后不在画布上（可能已收起、合入或结束）时，画布解除变暗恢复全景清晰，监视窗温和显示「这张卡片已不在画布上（可能已收起、合入或结束），画布已恢复全景」。
- **`390×844` 窄屏表现**：视口窄于 `820px` 时外层舞台转为上下分栏，监视窗在下半屏展开（宽 `calc(100% - 16px)`、高 `54%`），上半屏画布依然无遮罩可点可拖，整页零横向溢出。

## 交互

- 点击 `↑` / `↓` 按钮发出 `step-patrol(-1 | 1)`；点击专家团成员行或上下游依赖节点发出 `select(nodeId)`。
- 点击「扩宽 / 收窄」发出 `update:wide(!wide)`；点击关闭钮发出 `close`。
- 点击「刷新」尾巴或改动统计分别发出 `refresh-tail`、`refresh-diff`；点击分支或工作树复制胶囊发出 `copy-text(value)`，通过常驻挂载的 `role="status"` 区域播报「已复制」而不移动焦点。
- 选中带视觉证据的已交稿节点（如 `S4-Workflow`、`S1-Writing`）时自动定位到 `2× 对比` 页签；切换到无视觉证据节点时自动回退至 `最近动作`。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";
import type {SwarmGraphLayout} from "../host/swarm-graph.js";
import type {AgentTailData, DiffStatData} from "../host/types.js";

interface SwarmLiveInspectorProps {
    /** 当前图谱布局模型（用于读取选中节点、专家团成员与切换序号）；必填 */
    layout: SwarmGraphLayout;
    /** 当前选中目标 ID（节点 ID 或 `squad:<id>`，与 endedNotice 同为 null 时收起监视窗）；受控 */
    selectedId: string | null;
    /** 原选中节点轮询后结束或已合入时的温和收束提示；可选 */
    endedNotice?: {title: string; workTag: string; detail: string} | null;
    /** 是否处于 760px 扩宽审片态；受控，默认 false（460px） */
    wide?: boolean;
    /** 当前作用域关联的蜂群状态快照（用于挂载 2× 视觉瞬切对比与 L2 工程明细）；可选 */
    swarmData?: SwarmApiStateData | null;
    /** 当前选中会话的最近动作数据；可选 */
    tailData?: AgentTailData | null;
    /** 最近动作请求加载态；默认 false */
    tailLoading?: boolean;
    /** 最近动作请求错误说明；默认 null */
    tailError?: string | null;
    /** 当前选中工作树的相对 master diff 统计；可选 */
    diffData?: DiffStatData | null;
    /** diff 统计最近一次采样时间（ISO 字符串）；可选 */
    diffFetchedAt?: string | null;
    /** diff 统计加载态；默认 false */
    diffLoading?: boolean;
    /** diff 统计错误说明；默认 null */
    diffError?: string | null;
    /** 最近一次成功复制的文本（用于原地显示“已复制”反馈）；默认 null */
    copiedText?: string | null;
}

interface SwarmLiveInspectorEmits {
    (event: "close"): void;
    (event: "select", targetId: string): void;
    (event: "step-patrol", delta: -1 | 1): void;
    (event: "update:wide", value: boolean): void;
    (event: "refresh-tail"): void;
    (event: "refresh-diff"): void;
    (event: "copy-text", text: string): void;
    (event: "navigate", href: string): void;
    (event: "open-all-crs"): void;
}
```

- **插槽（slots）**：没有插槽。
- **暴露方法（expose）**：`defineExpose({flipOrOpenVisual, stepEvidence, hasVisualForCurrent})`，供宿主键盘 `Space` 与左右方向键驱动 `0ms` 瞬切舞台。
- **属性透传（attrs）**：组件为单根 `<aside>`，未声明的 HTML 属性透传至根元素。

## 状态

- **默认关闭态（`selectedId === null`）**：槽位宽度 `0px`、`opacity: 0`、绑定 `inert`，不抢占任何画布空间与键盘 Tab 停靠点。
- **展开态（`460px` / `760px`）**：展示对应专家团或节点的三维实况数据；每个异步页签均覆盖加载中（`role="status" aria-busy="true"`）、空数据、失败（附「重试」按钮）与有数据四态，所有变化数字均采用 `tabular-nums`。
- **状态间过渡**：
  - 监视窗开合（`0px ↔ 460px`）与扩宽切换（`460px ↔ 760px`）：槽位过渡 `flex-basis, width, margin-right`、内面板过渡 `opacity, transform`，统一采用 `var(--motion-move)` 与 `var(--ease-layout)`，中途反向点击或连点「扩宽」直接从当前插值平滑折返。
  - 无遮罩点选另一节点或 `↑/↓` 切换监控目标：**`0ms`** 原地更新头部与正文，外框保持静止不闪烁。
  - `2×` 舞台原稿/实拍瞬切：**`0ms`**（同格预挂载 `<img>` 切换 `visibility: visible / hidden`，`transition: none`）。
  - `prefers-reduced-motion: reduce`：`--motion-move` 归零且 `transform: none`，无滑动位移。

## 不支持

- 不在组件内部直接调用 `fetch` / `api.ts` 或访问 `navigator.clipboard`（全部由宿主 composable 统一驱动与中止清理）。
- 不铺设模态遮罩（`scrim`），也不在监视窗内提供改写代理或分支状态的按钮。
