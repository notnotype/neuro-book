---
schema: nbook.task/v2
taskId: t02-p3-vertical-loop
status: planned
updated: 2026-12-17
---

# Phase 3：QQ(LLBot)+RSS采集、Watchdog告警、研究Bot与安全HTML简报垂直闭环

## 目标与范围

打通两段式极速开箱、RSS/RSSHub采集、QQ LLBot(127.0.0.1:3000)群监听与推送、Watchdog 邮件/QQ告警、研究Bot读写memory/与每日背单词安全HTML板块全链闭环

合同：`docs/specs/` 与 `docs/proposals/` 里没搜到 Cosmos 的 Spec，本分支没有改这两处；相对开发中版本的行为变化记在下面的“行为变化”。

## 当前状态

后端已快进合入本地 `master`（未 push），合入点 `2091efcdf`，范围 `cef0d68ea..2091efcdf` 共 11 个提交，改动在 `packages/cosmos` 与根 `bun.lock`（新增依赖 `fast-xml-parser`）。开发者 2026-12-17 批准合入。

合入前在 `2091efcdf` 上 `packages/cosmos` 的 typecheck、test（`bun test` 107 过、vitest 7 过）、build，以及 `governance:check --since master`、`docs:check --since master` 退出码都是 0。`test:affected --package cosmos --with-consumers --package scripts` 只在变基前的 `e48ccb980` 上跑过（退出码 0）；之后 master 新增的只有 `.agents/works/` 记录。

未验证：浏览器验收不在本任务范围；QQ 推送的 CQ 码注入修复没有在真实 LLBot 上实测。

## 下一步

本任务结束。界面接入在 `t03-p2-spatial-magazine-ui`；下面的“后置项”还没有建 Task。

## 行为变化

- LLBot 地址只接受回环地址。
- 改 SMTP 的 host、port 或 security 而不带新密码时，旧凭据被清除；`security: none` 带凭据只允许回环主机。
- 兜底模型地址换到别的 origin 而没给新密钥时，旧密钥被清除。
- 外部订阅源不得重定向到本机或内网。
- 正则匹配超时的规则自动停用（`disabledReason=regex_timeout`）。
- 语义分诊有预算：缺省每条消息 3 次、每 60 秒 60 次，超出跳过并记诊断。
- 新设置键：`watchdog.smtp.*`、`watchdog.regex.timeoutMs`、`watchdog.semantic.*`。

## 后置项

- `workflow_runs` 没有保留策略：空转的定时 tick 已不落记录，有实际工作的运行仍只增不减。
- DNS 重绑定：Bun 的 `fetch` 无法把校验过的地址钉进连接。
- 记忆文件写入的 hash 核对与 rename 不是原子的（`agent/backend/memory.ts`）。
- 真实 LLBot 上实测 CQ 码：群消息里带 `[CQ:at,qq=all]` 的告警推送后应是纯文本。
- 语义分诊仍在告警评估的串行队列里（通知已移到独立队列），模型慢时后续消息的评估会排队。
- 没配 QQ 令牌时，事件入口只靠回环保护。
- SMTP 连接阶段超时没有单测。

## 审查摘要

三个独立只读审查子代理（Claude Opus）审 `1ae43ed35`，共 31 条：阻塞 0、高 3、中 13、低 15。修复提交在合入后的历史里是 `2d47e0edd`（看门狗与 SMTP）、`11f84b757`（QQ、研究 Bot、引导）、`76328d43d`（采集与简报）、`2091efcdf`（语义分诊超时，主会话补修）。下表的状态在合入时对照代码核过。

| 范围 | 级别 | 发现 | 状态 |
| --- | --- | --- | --- |
| QQ | 高 | 推送把群消息原样当 CQ 码字符串发出 | 已修（发消息段数组），未在真实 LLBot 实测 |
| QQ | 中 | 记忆追加把任何读失败当空文件；引导并发重复添加订阅源 | 已修（只有 not-found 当空并带基线哈希；第二阶段串行） |
| 机器人与模型口 | 低 | 删群后脱敏失效；投递账本卡在 queued；地址可指向任意主机并带走旧凭据；令牌比较非恒定时间；记忆文件无上限 | 已修；未配令牌时事件入口不鉴权仍在后置项 |
| SMTP | 高 | STARTTLS 握手无超时，卡死告警队列 | 已修 |
| Watchdog | 高 | 正则灾难性回溯冻结整个进程 | 已修（子进程匹配，超时终止并停用规则） |
| SMTP | 中 | 改主机后旧密码发往新主机；`none` 对任意主机发明文 AUTH | 已修 |
| Watchdog | 中 | 语义分诊无预算、在串行队列里积压 | 部分：加了预算、超时和随机分隔标记，仍在评估队列里 |
| SMTP 与告警 | 低 | 三位码末行解析、超时不销毁套接字、错误归类、通知全失败也进冷却、邮件头折行与非 ASCII | 已修 |
| RSS 与简报 | 中 | 重定向打内网；非 UTF-8 乱码；数字实体不解码；条目链接协议不限；简报允许内联脚本；引文核对可绕过 | 已修；DNS 重绑定在后置项 |
| RSS | 中 | 整机用例超时上限太紧（测试稳定性） | 已修 |
| 工作流 | 中 | 每个定时 tick 落一条运行记录且无清理 | 部分：空转不再落记录，保留策略在后置项 |
| RSS | 低 | 采集中改删源的竞态；`Retry-After` 无上限；DOCTYPE 误杀；Atom xhtml 正文丢失；删掉的源仍进信息流 | 已修 |
