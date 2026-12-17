---
schema: nbook.task/v2
taskId: t04-p4-qq-push-undo-polish
status: planned
updated: 2026-12-17
---

# Phase 4 微补齐：单条推 QQ 与撤回反馈真实接口及前后端联调

## 目标与范围

补齐后端单条推 QQ 接口与撤回反馈接口、修复 Stage1Input 枚举数组类型与 memory 新建防覆盖，并将前端对应按钮切换为真实调用

合同：`docs/specs/` 与 `docs/proposals/` 里没有 Cosmos 的 Spec，本分支没有改这两处；接口合同写在 `packages/cosmos` 各插件的 `shared/contracts.ts`。来源是 `t03-p2-spatial-magazine-ui` 的后置项前四条。

## 当前状态

2026-12-17 完成。分支 `cosmos-w00068-t04-p4-qq-push-undo`（worktree `.worktree/cosmos-w00068-t04-p4`）变基到最新本地 `master` 后快进合入（未 push），合入点 `5a68f1f99`，范围 `5cef74eb3..5a68f1f99` 共 2 个提交（`bf8a3a058` 功能、`5a68f1f99` 审查修复；变基前为 `01c2f313d`、`d93bf3bc5`）。改动只在 `packages/cosmos`，33 个文件。合入后 worktree 与分支已删。

### 交付内容

- `POST /api/cosmos.digest/push`：请求体 `{kind, id, ruleId? | target?}`，返回 `{status, errorCode, target}`（target 为别名）。失败码 `content_not_found` 404、`qq_not_configured` 409、`target_required` 409、`target_not_found` 404、`target_ambiguous` 409。推送文字由服务端从库里取，客户端不能传文字；手动推送单独计冷却，不影响值守告警通知。
- `POST /feedback` 返回 `feedbackId`；新增幂等的 `DELETE /api/cosmos.digest/feedback/:id`。
- 前端：精读弹层“推 QQ”走真实接口（推送中、成功、重复、冷却、失败各有提示），多目标时出目标菜单，没配目标时复制文本；“少看”点击即记录，5 秒撤销条向后端撤回，去掉了延迟发送与关页补发。
- `Stage1Input` 的枚举数组类型改正，前端删掉本地替代类型，直接用后端合同类型。
- memory 写入的 `expectedHash: null` 表示仅当文件不存在时写，同一文件的写入串行；研究 Bot 不带哈希的整体替换现在只能新建。
- 启动时把停在 `queued` 的投递记录改为 `failed`（`interrupted`），同一内容可以重发。

### 验证

- 实现会话在 `d93bf3bc5` 上：`governance:check`、`docs:check`、cosmos `typecheck`、`test`（bun 119 过、vitest 30 过）、`build`、`test:affected --package cosmos --with-consumers --package scripts` 退出码均为 0。
- 合入前变基到 `8444944e4` 后重跑 cosmos `typecheck`、`test`（bun 119 过、vitest 30 过）、`build`、`governance:check`、`docs:check`，退出码均为 0。之后 master 又多了一个只改 `.agents/` 的提交 `5cef74eb3`，再变基一次，`packages/`、`scripts/`、`package.json`、`bun.lock` 与 `d93bf3bc5` 零差异，重跑 `governance:check`、`docs:check` 退出码 0。
- 前后端联调（构建产物、随机端口、临时状态根、假 LLBot 与订阅源、无头 Chromium）：没配目标时复制文本；单目标推送到达假 LLBot（群号为掩码），重复推送提示已推过；两个目标时出菜单并按选择推送；向下键不发送，回车与空格照常；弹层里“少看”写一行、撤销后行删除；首页撤销后卡片回来，超过 5 秒撤销条收走、记录保留；首次摘录经 RPC 新建 `notes.md`，再摘录追加。截图与脚本只在实现会话的临时目录，没有入库。
- 没有验证：真实 LLBot 与 QQ。

## 独立审查

两个只读 reviewer（Claude Sonnet，后端、前端分开）：后端 P1 一条、P2 两条、P3 三条，前端七项，全部处理，修复在 `5a68f1f99`（变基前 `d93bf3bc5`）。下表按修复提交的说明列出，审查原文没有入库。

| 来源 | 发现 | 处理 |
| --- | --- | --- |
| 后端 P1 | 先截断后脱敏，群号压在截断点上时漏出前几位 | 改为先脱敏再截断 |
| 后端 P2 | 进程中途退出后投递停在 `queued`，同一内容永远推不出去 | 启动时改为 `failed`（`interrupted`） |
| 后端 P2 | 研究 Bot 不带哈希的整体替换会盖掉别处写的记忆 | 无哈希时只能新建 |
| 后端 P3 | 含 LLBot 超时后重试可能重发、按规则去重 | 前者只改提示文案，后者只改注释 |
| 前端（最重） | 推 QQ 按钮按向下键即发送 | 调用方拦向下键 |
| 前端 | 同一张卡能记两条“少看” | 已修 |
| 前端 | 推送中按钮丢键盘焦点 | 已修 |
| 前端 | 超时、撤销失败、复制失败的提示 | 照实给出下一步 |

新修复做了 7 项变异检查，全部被用例抓到；修复本身没有再送审。

## 后置项

还没有建 Task 的：

- 首页卡片没有“推 QQ”按钮，只有精读弹层有（原本就没有，本次未新增）。
- 没有配置推送目标的界面，只有接口。
- LLBot 超时时可能其实已送达，重试会再发一条。
- 既有问题（本次未改）：`/feed` 卡片的标题与摘要读出时不过脱敏，RSS 正文里若含已配置的群号，页面与“复制文本”里是原文。
- `nb-ui` 的 `DropdownMenu` 没有“挂在动作按钮上、不接管触发”的用法，本次在调用方拦向下键（任务禁改 `nb-ui`），应另开 Task 改库。
- 承接自 `t03-p2-spatial-magazine-ui` 的两条库问题仍未建 Task：FLIP 改写 `nb-ui` `DialogSurface` 的内部 CSS 变量；`nb-markdown` 默认引用块带左侧色条与斜体。

## 下一步

本任务结束。合入后已重构建 `packages/cosmos` 并重启 4600 试玩服务。
