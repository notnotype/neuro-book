# t50 计划：子代理卡片的完成态与这一轮收起的时机

## 1. Context

t44 诊断 `agent-subagents.e2e.ts` 验收 2 时，用探针记了 30 遍批准之后卡片在页面上的变化（[t44 `evidences/flake-report.txt`](../t44-task-list-followups/evidences/flake-report.txt) 结论 3），看到两个表现问题，开发者 2026-12-09 定要修：

1. **闪动**（3/30）：这一轮先收起、又展开、再收起。子树推送先到，`activeCalls` 变空，这一轮收起；父会话处理回执的那一次随后开始，这一轮又在跑、展开；跑完再收起。
2. **看不到完成**（17/30）：卡片从“正在思考”直接随这一轮收起。子树推送至多每 250 ms 一次，回执那一次跑完时推送还没到；推送一到，卡片算出完成与 `activeCalls` 变空在同一次渲染里，这一轮收起、卡片卸掉。

期望：子代理完成后，卡片先画出完成，这一轮在回执那一次跑完之后才收起，中间不闪。

依据：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 33（卡片；“还有进行中的卡片的那一轮不自动收起”）、输出 36（后台命令卡片）；[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 22（`treeChanged` 至多每秒 4 次）；[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 9、13（回执取走之前任务留在任务中心）。

## 2. 技术选型

无。

## 3. 关键设计

### `agent/web/session-host.ts`：回执还没交进会话的任务也算进行中

`publishSubtree` 现在只把 `running`、`question` 的任务算进 `activeCalls`。改成：任务中心里还列着的这个会话的任务都算，不管状态。依据是任务中心只在回执取走之后（出口是 `taken`、没有等着的 `wait`）才删掉一件结束的任务（`backend/jobs/center.ts`），所以“结束了还列着”就是“回执还没交进会话”。

效果：子树推送先到时，卡片变成完成，但它的任务还列着，这一轮不收起；回执那一次开始，这一轮在跑；它取走回执、跑完，这一轮收起一次。闪动消失。

要守的：回执一直没被取走时（会话关着、只送了短回执、用户停了），这一轮一直不自动收起，用户手动收起照常。这与“还在跑的不收起”同一条规则，不另加计时。

**实施时的修订（2026-12-09）**：上面“还列着就是回执还没交进会话”的前提不成立：提醒被会话受理后，任务要到 `wait` 开头的清理（`delivery.prune`）才移出，没人调 `wait` 时一直列着，照原样改这一轮会永远不收起（coder 写真实场地用例时发现）。改成远程 `jobs` 的项带 `awaitingReceipt`：结束了、回执还没交进会话（还没出口、提醒正在送、写入结果未知），与后台任务清单列不列共用 `center.ts` 的 `receiptOutstanding`；窗口把 `running`、`question` 与 `awaitingReceipt` 的任务算进 `activeCalls`。开发者确认过的行为不变。Spec 另改 `agent/jobs.md` 输出 9 的字段。

### `agent/backend/subagents/tree.ts` 与 `shared/push-throttle.ts`：子会话的活动一变就推

`PushThrottle` 加 `triggerNow()`：取消在等的计时、立即重算并推送（正在算时记一笔，算完立刻再算一次，不等间隔）。子树的 `watch` 里，后代的活动变化（运行开始、结束、等用户，`table.onActivityChanged`）用 `triggerNow()`；写日志、任务变化、登记新子会话照旧走节流。活动变化每次运行只有几次，不会推得过密。

效果：子会话跑完，子树推送在回执经提醒、父会话唤起、请求模型之前就到窗口，卡片在回执那一次跑着的时候是完成，跑完这一轮才收起。真实使用里回执那一次至少要一次模型请求，完成态至少停留那么久。

### 复用

`publishSubtree` 已有的 `activeCalls` 去重与“集合没变不换引用”；`PushThrottle` 现有的 `#running`、`#dirty` 状态。

## 4. Spec 改动

- `agent/conversation.md` 输出 33 末句：进行中还包括“已经结束、回执还没交进会话的”；输出 36 的后台命令卡片同理（它也走 `activeCalls`）。
- `agent/subagents.md` 输出 22：后代的运行开始、结束与等用户的变化立即推送，其余合并后至多每秒 4 次。

## 5. 切片

一片，一个提交：两处实现与测试一起。

验证：`bun test src/plugins/agent/session-host.test.ts src/plugins/agent/subagent-tree.test.ts`（与 `push-throttle` 的测试，若有）；`bun run typecheck`；e2e `agent-subagents.e2e.ts` 整份，再对验收 2 跑 `--repeat-each=30` 带探针（同 t44 的 MutationObserver，不提交），数“完成先于收起”与“收起后又展开”的次数。

## 6. 验收映射

- conversation 输出 33、36 的“回执还没交进会话的也算进行中”：`session-host.test.ts` 新用例——后台任务结束、还在任务列表里时 `activeCalls` 仍有它的调用；回执取走（任务从列表消失）后才去掉。
- subagents 输出 22 的“活动变化立即推”：`subagent-tree.test.ts` 新用例——手动时钟不推进，子会话运行结束后订阅方收到 idle 的那一份；对照：只写日志时不推进时钟收不到。
- 两个表现问题的整体效果：验收 2 带探针 30 遍，期望“收起后又展开”0 次、“完成先于收起”30 次（不入库，结果写进 Task 证据）。

## 7. 验证

见切片。未验证边界：回执那一次极快（几毫秒）时完成态只停留那么久；这一轮收起本身没有过渡动画，不在本 Task。

## 8. 不做与风险

- 不给这一轮的自动收起加延时或动画。
- 风险：后台命令的回执没被取走时（例如只送了短回执），那一轮会一直展开；按“进行中不自动收起”的同一规则处理，不另记。
