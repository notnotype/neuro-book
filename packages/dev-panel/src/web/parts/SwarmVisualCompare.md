---
标签: ["state:local"]
---

# SwarmVisualCompare

蜂群节点检查器与横屏全宽视觉证据对照墙：默认展示选定节点的全部原定案稿、2x 真机图与改造前基线图（严格区分，基线图不混入原定案稿），并按 2026-12-29 横屏对照铁律提供**横屏全宽 0ms 瞬切**（原定案稿 ⇄ 2x 真机图，键盘 `Space` / `←` `→`）、可选横屏缩放并排，以及全局至多同时挂载 1 个的 4401 活原型按需 iframe。下方呈现三档文件所有权、交接切片 `handoffSlices`、审计意见与未做/差异清单。

## 布局

全宽单表面分区：顶部为节点身份栏与快捷控制（暂停/恢复该节点、全蜂群资产目录展开开关）；中段为全宽横屏对照舞台（绝不挤压成窄竖栏），下方紧跟可横滚的证据条目清单（2x 真机图、原定案稿、改造前基线图三组独立排开）；底段为发丝线分隔的三列明细区（文件所有权、交接切片、验收与审计差异，390px 窄屏折为一列）。

## 交互

- `ViewSwitch` 切换三种看法：`0ms 瞬切`（默认）、`横屏并排`、`4401 活原型`（按需单 iframe）。
- 瞬切模式下点击「正反切换」或由宿主触发 `flipInstant()` 在原定案稿与 2x 真机图之间 0ms 切换（双图同挂 `v-show` 切换，零闪烁）；`stepEvidence(delta)` 支持键盘 `←` / `→` 切图。
- 全局最多同时挂载 1 个 `<iframe>`：仅在用户显式选定 `4401 活原型` 模式且当前选中项为 `prototype-html` 时挂载；切换节点或退出该模式立即卸载。
- 展开「全蜂群资产」目录包含全部活原型、定案图集与已登记截图；点击任一条目直达目标节点、对应面与精确索引。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmVisualCompareProps {
    data: SwarmApiStateData;
    nodeId: string;
    canControl: boolean;
    disabledReason?: string | null;
    busyIntent: string | null;
}

interface SwarmVisualCompareEmits {
    (event: "select-node", nodeId: string): void;
    (event: "node-pause", nodeId: string): void;
    (event: "node-resume", nodeId: string): void;
}
```

无插槽；`defineExpose({flipInstant, stepEvidence})` 供宿主页面响应全局键盘快捷键 `Space`、`ArrowLeft`、`ArrowRight`。

## 状态

- `state:local`：当前对照模式（瞬切/并排/活原型）、当前瞬切面（`real` / `design` / `base`）、选中原稿/真机图/基线图/原型索引、缩放适应开关、图片加载失败表（`brokenUrls`）、全蜂群证据目录展开态与跨节点直达目标。
- 任意图片缺失 URL 或返回 404 时由 `@error` 捕获并渲染体面占位卡，不裸露破图或空白框。
- 芯片与面切换按钮固定字重防宽度跳变并补齐 `:aria-pressed`；裸文字按钮挂 `.nbdev-hit` 保 ≥ 24×24 热区。

## 不支持

- 不直接发起 API 请求或修改磁盘文件；节点暂停/恢复交由宿主发 `POST /api/swarm/:workId/command`。
- 不在未点击活原型前预挂多个 iframe。
