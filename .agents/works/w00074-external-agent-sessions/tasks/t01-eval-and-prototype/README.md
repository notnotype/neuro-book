---
schema: nbook.task/v2
taskId: t01-eval-and-prototype
status: active
updated: 2026-12-22
---

# 评估、最小试验与设计

## 目标与范围

评估“请外部 Agent 进来当会话用”（先 Codex）的做法与工作量：复用 Orca、改 nb-agent-ui、两者各取一半怎么选；跑一个最小试验，用 nb-agent-ui 真的画出一场 Codex 对话；实测 Codex 自带的改文件、跑命令的工具能不能关干净；定进程、存储、出错的说法；写清以后接 Antigravity、Claude 要多做什么与条款边界。

非目标：产品代码、Spec 修改、MCP 服务端本身（w00072，只读参考）、替用户登录任何外部程序。

合同：没有改行为合同。方案见 [design.md](design.md)。

## 授权与限制（总管派单，2026-12-22）

- 只交评估、试验和设计，不写产品代码，不改 Spec，不推送，不用 Advisor。
- 试验放临时目录，用样例作品的副本；Codex 只用已登录的，几次短对话；Antigravity 不登录、不换号；Claude 只写条款边界，不做。
- 写完派一个独立审查看过再交。

## 当前状态

2026-12-22 评估、试验与设计写完，过了一次独立 Opus 审查（23 条，阻断 2、重要 13，全部采纳，处理见 [design-review-disposition.md](evidences/design-review-disposition.md)），design.md 为第 2 版。

- 推荐：nb-agent-ui 不改，新写“外部对话宿主”（后端管进程、协议、收紧与自检、存自己的记录；网页端合成视图数据）；Orca 只当参考。约 3900 到 5200 行产品代码加同量测试与假 app-server，8 个切片，3 到 4 周；“Bot 聊天派外部对话”另开 Work（design.md 第一、二、八节）。
- 试验（codex-cli 0.166.0，ChatGPT free 档，gpt-6-luna）跑通：开一场、流式回话、经模拟的 NeuroBook MCP 列章节、读、改（审批卡带 diff，批准后才写）、停止、杀掉进程后 `thread/resume` 续聊。Codex 用了 4 场短对话，审查后只补了不调模型的探测。截图 `evidences/codex-{streaming,approval,done,stopped,resumed,lockdown}.webp`，原始输出 [experiment-output.txt](evidences/experiment-output.txt)，代码 [prototype/](evidences/prototype/)（`.txt` 后缀，免得进类型检查）。
- 关工具：`exec`（Code Mode）、`apply_patch`、派子代理关不掉；试验里的写入尝试（含子代理）都被只读沙箱加“审批一律拒”挡住，但没试过直接改作品文件、Linux 之外没验，审批交给谁还要我们钉死。保证靠六层（design.md 第四节）。
- 新发现：MCP 调用的 `_meta` 带 Codex 条目 id 与线程、轮次 id，能精确绑定；半截回复 Codex 不存；`-c mcp_servers={}` 关不掉用户的 MCP；写错的功能名静默接受；收紧后个人技能仍可见；用户 config 里的模型可能不在账号的模型列表里。
- 条款：Codex 文档明说本地、开源应用可以继续用，商业或托管不允许；Claude 的边界已写清，本地启动算不算“在产品里运行”拿不准；Antigravity 拿不准（design.md 第七节）。

试验画图时在 worktree 里临时加过 Lab 场景（`codex-live.scenes.ts` 与 `view.scenes.ts` 的两行），截完已撤掉，没有提交；开发服务已停；临时目录已删。

## 要开发者定的

design.md 第九节五条：会不会有商业或托管形态（以及 Claude 要不要现在去问）；能否接受“关不掉、但被挡住”的保证程度；用户自己的 Codex 跟 NeuroBook 隔开多少；第一版外部对话放会话列表还是挂在 Bot 下；第一版放不放开改正文。

## 下一步

开发者定了第九节之后，等 w00072 合入，按 design.md 第八节从切片 A（合同）开工。
