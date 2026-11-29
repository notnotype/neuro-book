---
schema: nbook.task/v2
taskId: t07-telemetry-plugin
status: active
updated: 2026-11-29
---

# 遥测插件

## 目标与范围

nbook.telemetry：告知记录与各形态的告知时机、开关的层次、每日上报与在线心跳与立即事件、查看将要发送的内容、非发行构建不发；首批一级只有稳定性一类。

合同：[`telemetry.client`](../../../../../docs/specs/telemetry/client.md)、[`telemetry.protocol`](../../../../../docs/specs/telemetry/protocol.md)。

## 当前状态

2026-11-29 开工，先过设计评审。第 1 轮静态稿在 Lab 草稿区 `drafts/w00053-t07/`（已合入 master），评审板 [`artifacts/review`](artifacts/review/index.html) 已发布，四道题：向导里给两行开关还是只给使用统计、工作台里用通知还是带开关的小卡片、设置页的排法与页名“隐私”、界面上把“匿名统计”改叫“基础统计”。顾问（omp `@designer`）的意见已经采纳进稿子：单独一步、通知优先、设置页先开关后原文、文案不用“匿名”“改善体验”。

搭稿时定下、不用问的：向导由桌面插件拥有，新的一步在遥测插件存在时才出现（宿主经遥测的服务取值，同第 2 步经别的插件的命令写主题）；总开关关时从属开关只停用，原因放进 `SettingsRow` 的状态图标，不加行下文字。

范围：`nbook.telemetry` 插件：告知记录与各形态的告知（首次启动向导加一页、工作台里的非模态告知）、三个设置与设置页、每日上报与重试、在线心跳、立即事件、“查看将要发送的内容”、清单变更的处理、只有发行构建发。

前置：[t06](../t06-stats-plugin/README.md)（只读接口）；收集清单的包在 w00037 的脚手架里建，端到端的验证要 [w00037 t06](../../../w00037-official-site/tasks/t06-telemetry-ingest/README.md)。告知的文字要 [t08](../t08-terms/README.md) 的遥测说明。向导的新一页与设置页是界面，要先过设计评审。

## 下一步

读评审板的答复、写进本文件；定稿后改 [`telemetry.client`](../../../../../docs/specs/telemetry/client.md)（工作台的告知若用通知，“告知带使用统计的开关”一句要改）与向导的组件文档，再写实施计划。
