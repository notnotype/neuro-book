# t36 测试、变异与 e2e

规则：测行为，不测实现；新增的用例都先写“没有这个改动时会失败”的断言（变异检查改回再跑）。

## 用例映射（Spec 新增编号 → 用例）

| Spec | 用例（文件 → 用例的意思） |
|---|---|
| 新增 2（拒绝原因） | `plugins/bots/backend/scheme.test.ts`：写头像、写 bot 根下新文件、非主对话写，各自的结果文字带原因；`plugins/files/backend` 的 mounted 用例：方案不给原因时文字与现在一字不差（回归） |
| 新增 1、5（批准前检查，缺 project） | `nb-harness/src/kit/approval/hook.test.ts`：给 `precheckOf` 返回原因的工具，钩子直接 deny、不调 `escalate`；`canon` 的 agent-tools 用例：不带 `project` 的 `canon_write` 的 `precheck` 给出原因，带了的不给；`agent/backend` 的工具合同用例：`subjects` 与 `precheck` 都接上 |
| 新增 4（副文字） | `nb-agent-ui/src/kernel-transcript` 相关用例：码 `will-fail` 的 denied 结果副文字不是“已被规则拒绝” |
| 新增 3（审批卡） | `nb-agent-ui/src/wizard.test.ts` 与 `AgentApprovalWizard` dom 用例：带 `toolId` 为 canon 写入时标题“修改设定”、一句话含书名与动作、原始 JSON 在折叠里；内置 `write` 仍是“修改文件” |
| 输出 71、新增 6（结果行） | 仿 `agent/web/tool-cards.feedback.dom.test.ts` 的 `tool-cards.canon.dom.test.ts`：登记的点 id 与常量一致、行标题“改了设定”、新建条目点击触发 `nbook.canon.open-entry` |
| 新增 7（状态项） | `plugins/bots/backend/memory.test.ts`：`memoryHealth` 四种状态，改了人设后“已变”，/reload（`reloaded` 事件）后回到“ok”；bots web dom 用例：ok 时组件不渲染，状态出现时有 `data-nb-bot-health`，点击执行 `reload` |

## 要改写的现有用例

- memory.md 已知限制第 30 行对应的用例（`memory.test.ts` 里“读不到”一组）：断言增加“状态项为 unreadable”，原来的诊断断言保留。
- `AgentApprovalWizard` 里写死标题“修改文件”的用例：核对它们是不是内置 `write`；是则不变。

## 变异检查（先提交再改，恢复用 `git show HEAD:<文件> > <文件>`）

- 去掉钩子里的 `precheckOf` 调用：缺 project 的用例必须挂。
- `denial()` 不追加原因：S1 用例必须挂。
- `memoryHealth` 里把哈希比较改成恒等：“已变”用例必须挂。
- 小条组件在 ok 时也渲染：dom 用例必须挂（否定断言要先变异，防空过）。

## 防回调用例空过

“钩子不调 `escalate`”要先断言工具实现的 `precheck` 真被调用过，再断言没有询问；用例里不要只靠回调没被调。

## e2e（合入前，6 个文件，不超 8）

`bots-chat.e2e.ts`、`bot-settings.e2e.ts`、`canon-write.e2e.ts`（读写设定的现有用例，回归）；新增 `bots-health.e2e.ts`（改人设后状态项出现，点击后消失；人设文件写坏时状态项在；点击后对话里出“已重新读取”线）；新增 `agent-approval-canon.e2e.ts`（假模型端点排 `canon_write`：带 project 时卡片标题与一句话，不带时没有审批、模型收到原因后重试，写成功后出结果行并点开条目）；再按 `grep` 挑出覆盖审批向导的一个现有 agent e2e（实施时定）。

- e2e 用 1440 视口（作者界面）；跑前看负载与多余服务；排除 agent 时要连 bots 一起排。
- 新内置浏览器入口登记（canon 的 `tool-cards`）要跑 `server.test.ts` 的插件名单（若名单按入口列）与 `architecture.test`（跨插件导入）。
- Lab：状态项与卡片各登记一个场景，走查后交开发者手测清单（审批卡文案、状态项的动效在开发服务上点一遍）。
