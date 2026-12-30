---
标签: []
---

# SwarmActiveStrip

位于 `/swarm/:workId` 与 `/now` 活态图谱画布正上方的「此刻在动 N 席」实时直达条（纯零件，耦合度 0）。将正在干活的 Agent 提炼成清爽单行/自动换行的宣纸活跃卡，让开发者进入页面 0.2 秒即可一眼锁定在动代理并一键居中展开右侧 L2 实况监视窗；0 席在动且无其他项目在动时自动收隐，不占任何高度。

## 布局

- **单根横条容器（`.active-strip`）**：紧接岛头/控制条下、位于 `SwarmLiveGraph` 正上方；底色取宣纸柔灰融合（`--bg-panel` / `--bg-subtle`），底边 1px `--divider` 分隔，与右侧 L2 监视窗并列处于主舞台左列内。
- **三段流式排版（自动换行，零横向溢出）**：
  1. **左侧状态标（`.active-strip__lead`）**：柔和呼吸绿点（`--status-success`）+ 「此刻在动 N 席」（`tabular-nums`）；若本作用域 0 席但其他项目有在动，退为克制的「本项目此刻 0 席在动」。
  2. **中部活跃代理卡列表（`.active-strip__cards`）**：每席一枚紧凑纸片按钮（圆角 `--radius-button-md`，1.5px 翡翠绿活态细描边与轻柔阴影），多席换行时容器设有温和最大高度（`max-height: 124px; overflow-y: auto`）防止挤压下方图谱画布；两行信息依次呈现：
     - 首行：呼吸绿点 + 醒目任务名（截断配完整 `title`）+ 模型/运行器短标（如 `Gemini Carbon` / `Claude Sonnet 5.6` / `Antigravity`）+ 已跑时长（`tabular-nums`）；
     - 次行：当前实时动作（如 `在读 panel-metrics.css`）与工作树短名。
  3. **右端跨项目提示（`.active-strip__other`，仅单项目视图且 `otherActiveCount > 0` 时出现）**：温和链接「另有 N 席在其他项目 · 去看此刻 →」，点击跳转 `/now`，消除首页与单项目页在动席数差异带来的困惑。
- **`390×844` 窄屏表现**：外层 `flex-wrap: wrap` 自然折行，单张活跃卡最大宽度夹紧至 `100%`，保持按钮可点高度 ≥ 44px 且零水平溢出。

## 交互

- 点击任一活跃卡：发出 `select(agent.nodeId)`，由宿主高亮并平滑居中画布对应节点，同时展开右侧无遮罩 L2 实况监视窗。
- 点击「另有 N 席在其他项目 · 去看此刻 →」：常规左键点击拦截默认跳转并发出 `navigate("/now")`；带修饰键或中键保留浏览器原生打开行为。
- 键盘：`Tab` 依次聚焦每张活跃卡与跨项目链接，`Enter` / `Space` 激活，不劫持外部快捷键。

## 数据

```ts
import type {SwarmActiveAgentCard} from "../host/swarm-graph.js";

interface SwarmActiveStripProps {
    /** 当前图谱作用域内实时在动的代理列表；必填 */
    agents: readonly SwarmActiveAgentCard[];
    /** 当前选中的图谱节点 ID（用于高亮对应活跃卡 `aria-pressed`）；受控，默认 null */
    selectedId?: string | null;
    /** Orca 是否在线；离线时不虚报实时在动，整条收隐；默认 true */
    orcaOnline?: boolean;
    /** 单项目视图下，全仓其它项目此刻在动的代理席数；默认 0 */
    otherActiveCount?: number;
}

interface SwarmActiveStripEmits {
    /** 点击某张活跃卡时触发，传出对应图谱节点 ID */
    (event: "select", nodeId: string): void;
    /** 点击跨项目「去看此刻」链接时触发 */
    (event: "navigate", href: string): void;
}
```

- **插槽（slots）**：没有插槽。
- **暴露方法（expose）**：没有暴露方法。
- **属性透传（attrs）**：组件为单根 `<section>`（条件渲染），未声明属性透传至根元素。

## 状态

- **隐匿态（`!orcaOnline` 或 `agents.length === 0 && otherActiveCount === 0`）**：不挂载 DOM，0px 占位。
- **在动态（`agents.length > 0`）**：展示「此刻在动 N 席」与全部活跃纸片卡；静默超时代理（`tone === "quiet"`）改以暖琥珀状态点与边色区分。
- **仅跨项目在动态（`agents.length === 0 && otherActiveCount > 0`）**：单行温和提示「本项目此刻 0 席在动」与「另有 N 席在其他项目 · 去看此刻 →」。
- **状态间过渡**：
  - 活跃卡悬停与选中切换：过渡 `border-color, box-shadow, background-color`，时长 `var(--motion-fast)`，缓动 `var(--ease-layout)`，不改 `border-width`、零布局位移。
  - 呼吸绿点光晕：采用 `var(--ease-loop)` 循环微脉动；`@media (prefers-reduced-motion: reduce)` 下关闭动画，保持实色状态点清晰可辨。

## 不支持

- 不在组件内部直接发起网络请求或轮询（全部由宿主页面传入）。
- 不提供终止、暂停或重派代理的写操作。
