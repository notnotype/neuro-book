---
schema: nbook.task/v2
taskId: t02-stage2-restore-seat-a
status: done
updated: 2026-12-30
---

# 4320 声台方案 A 全功能 1:1 实装与真机验收

## 目标与范围

将 `w00077/t01` 定案的 **方案 A（即听优先 · 现代录音棚工作台）** 原稿（`.agents/works/w00077-tts-voice-studio/tasks/t01-r1-free-design/artifacts/review/r1/a/index.html`）1:1 视觉还原并全量接入 `packages/nb-tts/web/` 真实后端与多款开源 GPU 引擎，确保**美观的同时零功能删减、零硬编码假数据、零盲听泄露、零外网 CDN 依赖**。

## 决策记录

- **D2（`tts-seat-a-verify`，2026-12-30，答复游标 `20261230T123110557Z-cc9eea73`）**：主人验收通过（`accept`）方案 A 实装版视觉还原与功能落地。

## 实装与终审记录（分支 `notnotype/tts-proto-workbench`）

- **Stage 2 方案 A 1:1 实装（`claude-opus-5-6`）**：
  - `45032bffdc` / `f0c08a0ac7` / `d80cd2dc27`：补齐后端 `B1/B2/B3/B5/B6/B7/B9`、1:1 重写方案 A 前端、收净 Gate 3 全部 8 条 Should-Fix（91/91 单测）。
- **Gate 3 独立双重终审（`claude-sonnet-5-6` + 总管并排目检）**：PASS（0 Must-Fix，34/38 样式锚点完全一致）。
- **v2 深化与高速引擎增补（后续增量提交）**：
  - `a85c162eda` / `c5f6eb4b3c`：P0 语气 Bug 止血（IndexTTS `normalize_emo_vec`、CosyVoice 默认 `zero_shot` + `fp16`、Breeze 纯克隆保护、固化龙套走克隆）、多情绪参考音池（含芙宁娜飞书同款 高兴/悲伤/惊讶）、服务端非阻塞智能队列 + 持久化成品库与飞书评测矩阵、LRU 多引擎常驻与三段耗时（173/173 单测）；
  - `6ba9ad1505` / `fae8509fe3`：增补 3 款高速可商用候选（`VoxCPM 2` Apache 2.0 48kHz、`OmniVoice` Apache 2.0 T4 热推理 1.97s、`GPT-SoVITS v2Pro` MIT），共 12 引擎、217/217 单测全绿。

## 当前状态

`t02` 方案 A 实装验收已通过并确认归档；待后续 80GB+ 大卡富余显存或独立 L4 就绪后一键回迁 8 引擎 Colab 服务端并补完 `GPT-SoVITS` 终测。
