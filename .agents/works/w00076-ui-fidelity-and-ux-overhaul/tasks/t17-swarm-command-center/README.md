---
schema: nbook.task/v2
taskId: t17-swarm-command-center
status: active
updated: 2026-12-29
---

# 蜂群实时视觉总控看板与 DAG 编排

## 目标与范围

搭建 w00076 无人值守 UI 1:1 还原蜂群的实时视觉总控看板、动态 DAG 状态账本与隔离总装流水线

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

- 2026-12-29：完成通用分层蜂群 Schema、核心调度引擎、SQLite 账本、4400 三端点与初版总控页双路 Carbon 终审（分支 `notnotype/w76-t17-swarm-panel @ 792f496266`，保留后端与 API 底座暂不合入）。
- 2026-12-29：主人确认集成进 `nbdev` 4400，要求彻底重做 UI 使其直观适合高频翻看代理工作，并作为新版全机 UI Skill（`~/.agents/skills/ui-design-workflow/`）首个实战靶子。
- 2026-12-29（R1 决定）：9 席盲评（`ui-redesign-r1`）答复确认「`S02`（真连线流水线）、`S05`（并行进度泳道）、`S09`（纸墨瑞士网格与底部轻浮指挥条）第一眼好看，融合全 9 席并重点融合 2/5/9」。
- 2026-12-29（R2 融合定稿已发布）：按新版 UI Skill Stage 1 第 6 步产出唯一 R2 融合原型（`ui-redesign-r2`），以 `S05` 并行泳道 + 1:1 总装站台为主骨架合一 `S02` 走廊贝塞尔因果连线与 `S09` 贴底悬浮指挥条，并吸收其余 6 席各 1 项互补亮点，含 9 席部件来源表、三种真实数据态与签名活态/刻意 `0ms` 状态转移清单，经 Gate 1 18 组实机矩阵验证零报错。

- 2026-12-29（R2 定稿已锁定）：主人在 Orca Item #208（e4872）正式锁定 `ui-redesign-r2`，立即在 `notnotype/w76-t17-swarm-panel` 分支启动 Stage 2 真机还原实装（`gemini-4-carbon`）：先补齐 `fusion.md`、`fidelity.md`（12 锚点 `getComputedStyle` 数值表 + 封闭式 10 列状态转移矩阵），再按「先搬后换」两步提交重塑 `/swarm/:workId`（100% 保留既有双审 PASS 的后端引擎、SQLite 账本与 4400 三端点），完工后走独立非实装者 Gate 3 双轨终审。

## 下一步

待 Stage 2 实装完工并通过独立 Gate 3（视觉还原度 + 10 项工程清单 + 折返连点实测）与总管目视核验后，呈请主人批合本地 `master` 并切上 4400 正式上线。
