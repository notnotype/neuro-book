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
- 2026-12-29（Stage 2 过审合入上线）：Gate 3 二轮独立只读复核（Claude Sonnet 5.6）给出 `PASS`（5/5 阻断项闭合、`swarm-api` 真实尺寸头解析安全），经主人拍板安全快进合入本地 `master`（`e53fac3f81`）并重启 `nbdev` 4400 上线，保持 `w00076` 待命。
- 2026-12-29（`nbdev-swarm-nav-r1` 决定，`20261229T122434685Z-e291a1d5`）：主人实机发现 `nbdev` 缺一级 Swarm 入口并要求重做衔接交互；9 席盲评后正式拍板选定 **`S03`（左缘 48px 图标轨 + 可抽拉上下文侧栏）**，并明确指示「顺手把 `nbdev` 的外壳也重做一下，可以派出自由设计」。
- 2026-12-29（`nbdev-shell-redesign-r1` 单席锁定，`20261229T125102450Z-000afd36`）：5 席自由设计盲评后，主人直接单选锁定 **`S01`（宣纸浮岛双层壳 · 与 NeuroBook 主应用同源圆角浮岛 + 52px 图标轨 + 260px 独立浮岛上下文侧栏 + 44px 零双层岛头）**，无跨席修改备注，Stage 1 正式收敛定稿，立即进入 Stage 2 真机实装与后端蜂群聚合摘要接口落地。

## 下一步

在隔离分支 `notnotype/w76-t17-swarm-panel`（同步最新 `master`）按新版 UI Skill 执行 `S01` 宣纸浮岛双层壳 Stage 2 真机还原实装（含 `GET /api/swarms` 聚合摘要、`/api/overview` 与 `/api/work/:workId` 渐进挂接、全局搜索命中蜂群、52px 左轨 + 浮岛侧栏 + `/swarms` 蜂群中枢 + 首页/Work 衔接 + `@container` 容器查询彻底修复 `Neu...` 挤残 + `Ctrl+K`/`Ctrl+.` 解锁，顺手清零上轮 Gate 3 的 5 处非阻断细节），完成后交独立非实装者（Claude Sonnet 5.6）执行 Gate 3 双轨只读终审。
