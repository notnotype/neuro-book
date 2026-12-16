---
schema: nbook.task/v2
taskId: t05-workbench-scenes-shell-impl
status: active
updated: 2026-12-16
---

# 第一步实装：场景/IDE 双维工作台外壳、场景扩展点与写作/设定/Agent 三景

## 目标与范围

在独立 worktree 分支直接基于现有 NeuroBook 真实组件与 nb-layout/nb-workbench-layout 实装工作台外壳（场景 vs IDE 两维、workbench.scenes 场景扩展点、首批写作/设定/Agent 三景、清晰粗体区域标题与 nb-layout 浮动 Agent），跑通类型检查与测试，并截取真实运行页面上评审板供开发者验收。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-16：分支 `notnotype/wb-t05-scenes-shell`（提交 `79cc637c25`，30 个文件）完成第一步外壳与三景实装，7 张真实运行页面截图发布至 `artifacts/review/` v1（`f3bf6cec1a`），开发者已提交验收答复（`20261216T143721845Z-4995da4f`）。

### 已定决定与评审反馈（开发者 2026-12-16）
1. **默认启动模式锁定**：`scene-default`（打开作品默认进「场景模式 · 写作景」）。
2. **先在本分支继续打磨再合入**（`polish-first`）：
   - 指出当前实装精致感明显弱于自由设计稿，主要原因为直接套用了 IDE 文件树、旧顶栏/底栏与未改版的旧 `AgentMessages` 视图；
   - **写作景左栏**：不能只复刻程序员文件树（露 `.md`、`binder.xml`、7 个文件管理小图标），应面向小说章节目录体验优化；中间编辑器保留标签页没问题；
   - **浮动 AI 助手**：现有样式不好看，单开一轮**自由设计评审**（已拆至 `t06-floating-ai-free-design`），定稿后反推改造 `nb-layout` 浮窗与 `nb-agent-ui` 紧凑态；
   - **设定景**：另一边正在推进，本 Work 暂不细抠设定景内部；
   - **Agent 景**：不能只是把旧聊天栏拉宽套壳，后续需按新 Bot 协作视图专门重做。

## 下一步

1. 并行启动 `t06-floating-ai-free-design` 完成浮动 AI 助手自由设计评审板；
2. 待开发者确认写作景与外壳的精修范围（清爽章节目录 / 顶栏与底栏脱 IDE 化 / 编辑器顶部减负）后，在 `notnotype/wb-t05-scenes-shell` 分支打磨落地。
