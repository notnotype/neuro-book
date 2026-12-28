---
标签: [state:local, state:inject]
验证入口: BotPanelShowcase
别名: ["批活折叠条", "派出去的活折叠条"]
---

# SubagentBatchCard

Bot 聊天（`placement: "dock"`）里同一轮连续派出的 `agent_spawn`、`agent_send`、`agent_answer` 调用合成的一条轻巧折叠进展条（[`conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 83）。普通非 Bot 会话（`placement: "wizard"`）仍逐张画 [`SubagentCard`](SubagentCard.md)。

## 布局与交互

- 顶行触发器：左侧状态指示（运行中或在问父 Agent 转圈、有等用户处理时亮警告点、出错时亮危险点、含已停止/已中断/状态未知时亮中性灰点、仅全部真正完成时亮成功点）、标题（多路写“派出去的活 · N 路”，单路写“派出去的活 · 名称”）、实时汇总（`tabular-nums`，按真实状态分列等你、在做、出错、已停止、已中断、状态未知、已完成）与右端旋转箭头。
- 默认折叠（平时安静，原地更新进度）；点击触发器在原地以网格高度平滑展开或收起子列表（`--motion-move`、`--ease-layout`，减弱动效时直接切换）。
- 展开后每路一行：状态点/转圈、活名、当前步骤/等待原因/完成后合并进来的回执首行摘要与状态标签；点击某一行发出 `work.show` 打开该件活的委托单详情（找不到子会话时不可点）。
- 视觉遵守去 AI 味铁律：以 `--bg-subtle` 混 `--panel-surface` 调出暖宣纸浅底（暗色切用 `--bg-hover` 混 `--panel-surface`，明暗两色均不过重、不下沉），配 `--divider` 与 `--radius-control`，无左侧装饰边框色条；悬停步骤摘要时在 `title` 保留完整原始地址。

## 数据

属性为 `ToolGroupComponentProps`（`calls`、`ctx`、`services`、`locale`）；事件 `action`。单路状态由 `web/subagent-card.ts` 的 `cardModel` 推导，并从 `ctx.messages` 里折叠的后台任务回执（`hiddenInTurns: true`）提取完成后的首行摘要。

## 隐藏通道理由

`state:local`：折叠展开态。`state:inject`：从宿主注入后代进度与每秒推进的 `now`（`subagent-store.ts`）、工具显示名查询（`toolActionKey`）与界面翻译端口。
