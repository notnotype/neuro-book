---
标签: ["state:local", "state:inject", "io:read", "env:timer", "env:route", "env:global", "env:clipboard", "env:portal"]
---

# SwarmCommandCenterPage

单项目蜂群编排全景总控台（`/swarm/:workId`），严格只读。将 `GET /api/swarm/:workId/state`（每 5 秒顺序轮询，标签页隐藏暂停，按 `runId + source + stateRevision` 防乱序与防退步）与 `GET /api/now`（本 Work 在跑与编排外真实 Orca 会话、待答评审板）融合在同一张宣纸画布上。

## 布局与唯一 44px 岛头

- 桌面端将 `SwarmCockpitBar`（`part="bar"`：`活态图谱` / `视觉展板` / `四级架构` / `清单` 无底槽切换、`+N 待命` 一键展开胶囊、`等你拍板 (N)` 多目标聚光胶囊、运行状态与剩余调用次数及组件与范围变更申请触发器、同步按钮）直接传送进主浮岛唯一 `44px` 一体化岛头（窄于 `1024px` 或独立挂载时退回页顶单行无滚动条横滑条，彻底消除多重叠层顶栏）；蜂群快切下拉内置完整标题、阶段状态徽标与「打开 Work 页」入口。
- 主舞台（`.stage-body`）左侧按选中视图切换呈现（`SwarmLiveGraph` 采用 `v-show` 保活，跨子视图切换再返回图谱时完整保留用户缩放与平移）：
  1. **`graph`（默认：活态图谱）**：`SwarmLiveGraph` 呈现本 Work 全部 L1 专家团分组框、调度中/未经调度的真实活跃会话、待拍板卡、带真实 `2×` 缩略图的已交稿卡、默认折叠的 `+N 待命` 计划胶囊及 `独立验收与待确认 → 合入 master` 终站，**彻底替换旧 6×4 表格泳道**；
  2. **`gallery`（视觉展板）**：双列 `16:10` 大画幅卡片平铺所有具备 `2×` 实拍证据的节点；
  3. **`org`（四级架构）**：`L00 → L0 + 独立审计 → 各领域战队` 编制与调用额度结构；
  4. **`list`（清单）**：本 Work 实时 Orca 会话（`LiveAgentList`）与各战队节点平铺清单。
- 主舞台右侧常驻挂载无遮罩 `SwarmLiveInspector`（`460px` 标准 / `760px` 扩宽），在任意视图下点击节点或专家团均平滑推开且不锁死左侧画布，内置倒序最近动作、工作树 `diff-stat`（30 秒 TTL 自动更新）与 `2×` 双图层 `visibility: hidden` `0ms` 原稿瞬切对比舞台。

## 状态与隐藏通道理由

- **5s 轮询 `0ms` 静默更新**：新快照到达时原地刷新节点文案、计数与证据，保留画布当前缩放、平移与选中节点。
- **隐藏通道理由**：
  - `state:inject`：注入 `SHELL_HEADER_KEY` 向主浮岛 `44px` 岛头同步当前蜂群标题、阶段与切换器，并获取岛头控制槽。
  - `io:read` / `env:timer`：作为蜂群宿主执行 5s 顺序轮询 `/api/swarm/:workId/state`、订阅 `/api/now`，并按需拉取选中会话尾巴与工作树 diff-stat。
  - `env:portal`：桌面宽屏下把单行控制簇传送入 `44px` 岛头槽位；窄屏或无外壳时就地渲染。
  - `env:global` / `env:clipboard`：注册页面可见性暂停、浮层外部点击关闭、键盘 `↑/↓` 切换节点（仅图谱或开窗态）/ `Space` `0ms` 瞬切 / `Esc` 收起还焦点（卸载即解除），以及复制分支/工作树名。
