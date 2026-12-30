---
标签: ["state:local"]
---

# SwarmLiveGraph

左→右四层活态蜂群树状裂变图谱画布（S01 定稿还原，致敬 `nb-workflow-ui` 精装宣纸点阵画布）。在单一视口内将总调度中枢、专家团职责分组框（在动分组自动置顶，已完工/待命分组柔和退后半阶）、组内实时在跑代理（高明度纸底 + 翡翠绿活态细描边 + 2 行可读标题 + 模型/运行器短标）与待拍板决策闸、已交稿 `2×` 真实缩略图卡以及独立验收 / 合入 `master` 终站用平滑三次贝塞尔走廊连接起来，替代平铺表格泳道。

## 布局

- **单根画布视口（`.graph-viewport`）**：占满父级舞台剩余宽高（`flex: 1; min-width: 0; height: 100%`），使用 `overflow: clip` 裁切世界层（避免内部节点聚焦时意外触发容器滚动偏移），背景铺 `18px × 18px` 宣纸点阵（全部由 `--bg-subtle`、`--bg-panel`、`--text-main` 派生）。
- **四层世界坐标层（`.graph-world`）**：宽高由 `layout.worldW × layout.worldH` 给出，通过 `transform: translate(panX, panY) scale(zoom)` 平移缩放：
  1. **第 1 层（最左）**：`NeuroBook Chief` 总调度根卡（`228×176`），展示当前作用域一句话统筹状态、数据源新鲜度（`Orca Xs 前 · git Ys 前`），以及可点击的「等你拍板 (N)」与静默超时代理定位芯片；
  2. **第 2 层（中部）**：专家团宣纸分组容器（`.squad-frame`，圆角 `--radius-dialog`），按「在动分组置顶（总活跃席数降序 + 原序，不因跨静默阈值换位）→ 待拍板分组 → 推进中/已交稿分组 → 已完工/待命分组」确定性排序；无论单项目还是全仓 `/now` 视图，0 在动、0 待拍板、0 未合入交付分支的纯已完工/已合入分组柔和退后半阶并默认收折为安静单行摘要（带「展开 N 已完工」按钮），含当前选中节点（`selectedId`）的分组自动保持展开不被轮询误收；头部展示团名、Work 标签、组内状态计数、可选 `+N 条` 更多分支展开胶囊与可选 `+N 待命` / `展开 N 已完工` 展开胶囊；
  3. **第 3 层（框内双列）**：左列排布实时在跑会话（高明度宣纸/深墨抬升底 + 翡翠绿活态细描边 + 呼吸绿点 + 最多 2 行可读标题 + 模型/运行器短标）、静默提醒（琥珀圆点）与等你拍板（旋转 45° 琥珀菱形 + 楷体「拍板」印章），右列并排排布已交稿 `2×` 实拍卡（非终态下带实拍图的交付节点始终保留 `104×76` 左上对齐缩略图帧与待验收计数，无图或破图时自动退化为无图交付卡，仅终态收官蜂群归入已完工态）与近期分支记录（每团默认最多显示 2 条、左列仅 1 卡时默认配 1 条以保持单行紧凑，超出收进 `+N 条` 可点胶囊；全仓图谱对无在动会话与无未合入分支的纯历史已合入 Work 团最多保留最近 2 组以控制画布信噪比，全量近 24 小时交付记录可在「清单视图」查看）；
  4. **第 4 层（最右）**：上方固定锚定「独立验收与待确认」终站承接已交稿与在跑会话，下方「合入 master」终站承接分支提交并形成垂直合流闭环。
- **顶部离线诚实浮条（`.offline-toast`）**：仅当 `!layout.orcaOnline` 时浮于左上角，不挤压画布高度，如实告知「连不上 Orca（保留上次快照）」并根据 `layout.gitAvailable` 动态说明本地 git 与评审板状态，提供「重连探测」按钮。
- **底部悬浮控制栏（`.canvas-hud-bottom`）**：左下角为语义图例胶囊，右下角为 `65%–130%` 缩放与「复位」胶囊（采用 `var(--overlay-blur)` 薄磨砂，减少透明度偏好下退回实心 `--bg-panel`）。
- **内容变多与 `390×844` 窄屏表现**：节点数增加时由纯函数引擎双列均衡与自动分片扩展世界层尺寸，首次挂载或切换作用域时自动计算最佳缩放比居中纳入视口（保持 `65%` 可读字号缩放下界，并发分组继续增多超出单屏高度时不缩破 `65%` 下界，末尾卡片经拖拽或滚轮浏览）；画布容器（`@container graph-canvas`）窄于 `640px`（含 `390×844` 及右侧 L2 扩宽至 `760px` 时）自动收起左下角长文字图例，仅保留右下角 `≥ 24×24px` 缩放与复位控制岛，页面级零横向滚动。

## 交互

- **点击节点或专家团头部**：发出 `select(targetId)`（专家团 ID 前缀为 `squad:`），右侧无遮罩 L2 实况监视窗推开或原地切换目标；点击 Chief 卡上的静默芯片直接选中对应代理，点击「等你拍板」芯片发出 `toggle-gate-spotlight`。
- **悬停或键盘聚焦节点 / 专家团**：指针悬停或键盘 `Tab` 聚焦（`@focus`/`@blur`）均双向高亮「Chief → 所属专家团 → 当前节点 → 独立验收 / 合入 master」整条因果路径，其余非关联卡片与连线柔和降透；当 `gateSpotlight` 开启时同时高亮全部待拍板节点。
- **展开 / 收起待命计划、已完工组与更多分支**：点击专家团头部右上 `+N 待命` 或 `展开 N 已完工` 胶囊发出 `toggle-squad-standby(squadId)`；点击 `+N 条` 分支胶囊发出 `toggle-squad-branches(baseSquadId)`。
- **平移与缩放**：在画布空白处按下指针拖动超过 `4px` 平移视野；未移动直接松开指针发出 `select(null)` 取消选中；普通滚轮双向平移画布，`Ctrl/Meta + 滚轮` 以指针为锚点在 `65%–130%` 之间缩放；底部 `-`、`100%`、`+`、`复位` 按钮支持步进缩放与一键自适应居中（拖拽、滚轮、步进缩放与 `100%` 按钮均立即清除待居中目标 `pendingCenterId`）。调用 `centerTarget(targetId, animate)` 时，若当前缩放低于 `92%` 会平滑抬升至 `92%` 并记为用户缩放倍率以便看清目标节点（点击「复位」或切换作用域时清零）。一旦用户主动平移或缩放过视口（`userMovedViewport`），开关或扩宽右侧 L2 监视窗绝不重置缩放与平移（仅在刚选中目标被遮住时微调露出），仅点击「复位」或切换作用域时清零。
- **焦点行为**：每个节点卡与专家团头部均为原生 `<button>` 或 `role="button" tabindex="0"`，支持 `Tab` 聚焦与 `Enter / Space` 选中；挂载与轮询刷新均不劫持当前焦点。

## 数据

```ts
import type {SwarmGraphLayout} from "../host/swarm-graph.js";

interface SwarmLiveGraphProps {
    /** 纯函数引擎产出的四层几何布局与贝塞尔边；必填 */
    layout: SwarmGraphLayout;
    /** 当前作用域唯一键（如 "repo" 或 "work:w00076-..."），仅当该键变化时才自动重置视野居中；必填 */
    scopeKey: string;
    /** 当前选中的节点 ID 或专家团 ID（`squad:<id>`）；受控，默认 null */
    selectedId?: string | null;
    /** 是否处于「等你拍板」全局聚光态；受控，默认 false */
    gateSpotlight?: boolean;
    /** Orca 重连探测请求是否进行中；默认 false */
    retryingOrca?: boolean;
}

interface SwarmLiveGraphEmits {
    /** 选中节点、专家团或点击空白处取消选中（null）时触发 */
    (event: "select", targetId: string | null): void;
    /** 点击某个专家团右上 `+N 待命` 胶囊时触发 */
    (event: "toggle-squad-standby", squadId: string): void;
    /** 点击某个专家团右上 `+N 条` 更多分支胶囊时触发 */
    (event: "toggle-squad-branches", baseSquadId: string): void;
    /** 点击 Chief 卡上的「等你拍板」芯片时触发 */
    (event: "toggle-gate-spotlight"): void;
    /** 点击离线浮条上的「重连探测」按钮时触发 */
    (event: "retry-orca"): void;
}
```

- **插槽（slots）**：没有插槽。
- **暴露方法（expose）**：`defineExpose({fitAndCenter, revealTarget, centerTarget, stepZoom})`，供宿主在点击顶部在动代理直达条时丝滑居中目标节点，以及在全局展开待命节点或键盘 `↑/↓` 巡检跨出可视区时平滑校准视野。
- **属性透传（attrs）**：组件为单根 `<section>`，未声明的 HTML 属性与 `class` 透传至根元素。

## 状态

- **默认（在线忙碌）**：在跑通路呈现克制的 SVG `stroke-dashoffset` 流光与绿点呼吸光晕，卡片按语义语调着色描边。
- **全员空闲（0 代理在动）**：无活跃流光，诚实展示「0 代理在动」以及待拍板或已交稿终站状态。
- **Orca 断开态（`!layout.orcaOnline`）**：左上浮现淡琥珀离线提示条，所有边停止流光，Orca 会话转为虚线快照外观，本地 git 已合入、`2×` 实拍卡与评审板待拍板卡保持亮起可点。
- **后台轮询静默更新与视口保持条件**：`scopeKey` 未变时，`layout` 随 10s/5s 轮询更新以 **`0ms`** 原地替换文案与状态色；当用户尚未主动平移或缩放过视口（`userMovedViewport === false`）时，异步详情水合引起世界尺寸变化会自动重算居中适配；一旦用户主动平移或缩放过视口（`userMovedViewport === true`），后续轮询及开关/扩宽 L2 均严格保留用户当前的 `zoom`、`panX`、`panY` 与 `selectedId`。
- **纯已完工组收折与展开态**：0 在动、0 待拍板、0 未合入交付分支的纯已完工/已合入组默认收折为单行 `48px` 安静摘要框（`展开 N 已完工`），点击后通过 `toggle-squad-standby` 原地展开组内全部已完工节点；若用户正选中该组内某个节点（`selectedId` 命中），轮询自动保持该组展开，绝不收折关闭监视窗。
- **状态间过渡**：
  - 纯已完工组与待命组收折 ↔ 展开：布局高度随 `layout` 重算原地 `0ms` 切换，分组框边框与透明度的聚焦切换遵循 `var(--motion-base)` / `var(--ease-layout)`。
  - 节点与专家团因果聚焦切换（常态 ↔ `self / near / far`）：卡片与分组框过渡 `opacity, border-color, box-shadow`，时长 `var(--motion-base)`（边色 `var(--motion-fast)`）、缓动 `var(--ease-layout)`；SVG 连线过渡 `opacity, stroke, stroke-width`，时长 `var(--motion-base)`、缓动 `var(--ease-layout)`。
  - 胶囊与缩放按钮悬停/按压：过渡 `background-color, border-color, color`，时长 `var(--motion-fast)`、缓动 `var(--ease-layout)`。
  - 画布拖拽平移与滚轮缩放：`0ms` 直接跟手更新 `transform`，仅在交互进行中临时挂载 `will-change: transform`，停止 `140ms` 后恢复 `auto` 并按 `devicePixelRatio` 对齐整数设备像素（防卡片文字发虚）；经 `centerTarget` 居中定位时启用 `var(--motion-move)` / `var(--ease-layout)` 平滑过渡 `transform`（必要时将低于 `92%` 的倍率一并抬升至 `92%`），由 `transitionend` 监听加动态读取 `--motion-move` 的安全回退自动卸下过渡类。
  - `prefers-reduced-motion: reduce`：`.swarm-edge__flow` 与 `.status-halo` 关闭循环动画并隐藏流光层，`centerTarget` 直接跳至目标坐标不启用位移动画，靠实色绿点、翡翠绿描边、虚实线型与菱形印章保持完整可辨识性。

## 不支持

- 不在组件内部直接发起网络请求或定时器轮询（所有实时数据与重连动作由宿主页面传入和执行）。
- 不提供任何终止、派发或改写代理状态的控制按钮（严格只读监工画布）。
