---
schema: nbook.task/v2
taskId: t03-p2-spatial-magazine-ui
status: planned
updated: 2026-12-17
---

# Phase 2：Cosmos 定案 UI（Spatial Magazine × Fluid Workbench 融合版）真实 Vue 3 实装

## 目标与范围

基于 R9 定案（方案 B 62/38 非对称数字期刊骨架 + 吸收方案 A 流体微动效，移除顶边圆角进度线并零 AI slop，持续打磨全状态与微交互细节）实装 packages/cosmos 真实 Vue 3 页面，对接 nb-layout/nb-ui 与 Phase 3 真实后端 API

合同：`docs/specs/` 与 `docs/proposals/` 里没有 Cosmos 的 Spec，本分支没有改这两处；前端按 Phase 3 后端的路由与 `shared/dto.ts` 实装，`dto.ts` 末尾有与后端合同类型的编译期对照。

## 当前状态

开发者 2026-12-17 批准合入。分支 `cosmos-w00068-t03-spatial-magazine` 快进合入本地 `master`（未 push），合入点 `096325f1e`，范围 `c088ba2e8..096325f1e` 共 6 个提交。改动在 `packages/cosmos` 与 `scripts/ci/message-catalogs.ts`（登记 cosmos 的语言目录）。

### 交付内容

- 版面：62/38 头版双拼（焦点长文或简报，加 3D 词卡与今日脉络）加双栏期刊流，沙白纸墨与暗房双主题，保留 `cosmos.feed-layouts` 贡献点；`nb-layout` 停靠推挤侧栏（收起 56px）。
- 精读弹层：从来源卡片 FLIP 展开与收回；左侧目录带阅读进度和滑动定位块，导读可折叠，底部胶囊条；四类内容为长文、安全简报沙箱、群聊研报、词卡。
- 动效：导航选中胶囊滑动、骨架错峰、卡片进场、“少看”淡出且其余卡片滑动补位并可撤销、词卡 3D 翻面、值守胶囊结单变绿、QQ 断连提示与重连；处理了 `prefers-reduced-motion`。
- 其它：研究 Bot 抽屉（工具过程与 `memory/` 在线编辑）、两步开箱、渠道探针抽屉。
- 接口：直连 `cosmos.digest`、`cosmos.watchdog`、`cosmos.research-bot`、`cosmos.onboarding`、`cosmos.channels.qq`、`cosmos.collectors.rss`。整理插件没装时退回示例数据，单个插件没装时对应入口降级。

### 验证

- 合入前在末个提交 `096325f1e` 上复核：`test:affected --package cosmos --with-consumers --package scripts` 退出码 0（cosmos `bun test` 107 过、vitest 23 过，scripts 264 过）。
- 实现会话记录：cosmos `typecheck`、`build`、`governance:check`、`docs:check` 退出码 0，`bun test` 107 过、vitest 23 过。`typecheck` 在最后一个提交（只改 `cosmos.css`）之前跑；该提交之后重跑了 build、测试、`governance:check`、`docs:check`，并在构建出的页面上量了计算样式。
- Playwright 实联走查（4600/4601，假订阅源、假 LLBot、假模型；1440×900 与 1180×800）：开箱两步、四类精读、研究追问、摘录、词卡写回、值守结单、渠道探针与同步、记忆编辑、断连后重连失败与恢复、撤销窗口内刷新页面。控制台错误、失败请求、单边左或上边框、水平溢出均为 0。截图与脚本只在实现会话的 `/tmp/cosmos-t03-walk/`，没有入库。
- 没有验证：真实模型、真实 LLBot、公网订阅源；390px 窄屏。

## 独立审查

一轮独立前端审查（Claude Sonnet，只读，针对变基前的 `65c112214..88adcff82`）提了 16 条：高 4、中高 1、中 3、中低 3、低 5。实现会话逐条对照代码修完；修复部分没有送第二轮审查，靠新增行为测试和实联走查验证。

| 序号 | 级别 | 发现 |
| --- | --- | --- |
| 1 | 高 | 只有词卡时头版整页空白；没有头版时词卡消失 |
| 2 | 高 | 记忆编辑器里没保存的内容被静默丢掉（含保存冲突时） |
| 3 | 高 | 记忆文件不存在或读取失败时，保存与摘录无条件覆盖 |
| 4 | 高 | “少看”的撤销按钮还在时反馈已经发出，点撤销假装成功 |
| 5 | 中高 | 重连后显示“已恢复”而值守仍异常；示例数据掩盖了这一点 |
| 6 | 中 | 渠道同步全部失败也提示“渠道已同步” |
| 7 | 中 | 重跑开箱密钥留空，把有密钥的端点改成无认证 |
| 8 | 中 | 值守刷新没有序号保护，旧响应盖掉新结果 |
| 9 | 中低 | 背单词评分按钮写回后仍可点，连点重复记复习 |
| 10 | 中低 | 翻卡后键盘焦点丢失 |
| 11 | 中低 | 真实条目的单段纯文本按 Markdown 渲染，章节目录只对示例数据成立 |
| 12 | 低 | 开箱弹窗在途请求与关闭处理 |
| 13 | 低 | 渠道面板可能永远停在骨架屏 |
| 14 | 低 | 待结单数量与“全部结单”按 20 条截断 |
| 15 | 低 | 撤销窗口内刷新或关页面，“少看”不记且无提示 |
| 16 | 低 | 两处测试断言测不到所称行为 |

走查另外发现并修掉：关页面时撤销窗口里的“少看”丢失、卡片离场后其余卡片瞬移、引用块左侧色条与斜体。

## 后置项

接入 `t04-p4-qq-push-undo-polish` 的：

- 后端没有“把某条推到 QQ”的接口，页面上的按钮只复制文本。
- 后端没有撤回反馈的接口，撤销靠晚 6 秒再发送。
- 记忆合同没有“仅当文件不存在时写”，新建文件时与研究 Bot 同时写仍有很小的覆盖窗口。
- 后端合同 `Stage1Input` 的枚举数组类型推成 `never[]`，前端用本地接口代替。

还没有建 Task 的：

- FLIP 改写了 `nb-ui` `DialogSurface` 的内部 CSS 变量，应由 `nb-ui` 提供按矩形展开的入参。
- `nb-markdown` 默认引用块带左侧色条、强调为斜体，与现行规则冲突；本分支只在 cosmos 里覆盖。
- 原型里的示例与空态切换改为地址参数 `?sample=empty|degraded`；它只在整理插件没装、页面用示例数据时起作用，完整安装的服务上没有效果。

## 下一步

本任务结束，后续在 `t04-p4-qq-push-undo-polish`。
