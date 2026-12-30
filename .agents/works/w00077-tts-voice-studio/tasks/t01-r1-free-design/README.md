---
schema: nbook.task/v2
taskId: t01-r1-free-design
status: done
updated: 2026-12-30
---

# 4320 声台 R1 三席自由设计盲评

## 目标与范围

针对 `packages/nb-tts` 轻量 Web 对比验证台（`http://127.0.0.1:4320`）旧版“首屏 80 输入框后台表单、满屏技术黑话、功能割裂”的痛点，组织 Stage 1 R1 三席完全盲评自由设计，上 `nbdev` 0ms 瞬切评审板定调。

合同：不改 `packages/nb-tts` 后端协议合同，纯前端交互与视觉体系重塑（原稿归档见本目录 `artifacts/review/r1/{a,b,c}/index.html`）。

## 决策记录

- **D1（`tts-workbench-r1-pick`，2026-12-30，答复游标 `20261230T081119675Z-461197de` + Item 233 `e5875`/`e5876`）**：
  - **定案方向**：**方案 A（`seat-a` · 即听优先现代录音棚工作台）**，归档原稿路径 `.agents/works/w00077-tts-voice-studio/tasks/t01-r1-free-design/artifacts/review/r1/a/index.html`（Item 233 `e5873` 曾误点 C，主人随手于 `e5875` 明确更正为“我选方案 A”）。
  - **主人硬要求**：“要把这个功能完善一点啊，可以检查一下。。你这里虽然好看是好看了，但是这个功能不能少。”
  - **弃用说明**：方案 B（书房剧场稿纸）与方案 C（谱轨台）归档保留于 `artifacts/review/r1/{b,c}/index.html`，不进入本轮主骨架；可按需借鉴其成熟细节但严禁破坏方案 A 的清爽结构。

## 当前状态

R1 盲评评审与拍板已完成，已转入 `t02-stage2-restore-seat-a` 执行 Gate 2 全量功能完备性反向核查与 1:1 实装。

## 下一步

在 `t02-stage2-restore-seat-a` 完成方案 A 与全量真机接口（含 Breeze TTS 2）的 Gate 2 反向核查、由 `claude-opus-5-6` 完整实装并过 Gate 3 双重终审后交付 `http://127.0.0.1:4320` 实机验收。
