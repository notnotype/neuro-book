---
schema: nbook.task/v2
taskId: t06-stats-plugin
status: active
updated: 2026-11-28
---

# 本机统计插件

## 目标与范围

nbook.stats：记数的服务与指标声明、按日存储、字数与模型用量的交数、诊断的本机观察接口与错误码计数、给用户看的字数与模型用量与日历热力图；从不联网。

合同：[`stats.local`](../../../../../docs/specs/stats/local.md)，[`runtime.diagnostics`](../../../../../docs/specs/runtime/diagnostics.md) 的本机观察一条。

## 当前状态

进行中：开发者 2026-11-27 要求开工（“先做 t06 统计插件”），并确认了[实施计划](plan.md)（含与原 Spec 不同的五处取舍：开放标签与按日 50 个上限、字数按项目分标签、耗时分布与里程碑不做、提供方类别标签不单列、错误码取记录数据里的 `code`），Spec 已按计划第 4 节改好。后端（S1 到 S7）已合入 master（合并提交 `ac8eb2d8a`，2026-11-28）：诊断的本机观察与生命周期失败摘要带码（内核）、统计插件的服务端与只读接口、项目与窗口的送数端（代理送数、收口送最后一批、清除屏障）、错误码计数、字数（项目插件交数）、模型用量（模型服务端口计数）、不联网与声明位置规则。经设计审查两轮（Opus、omp）、实现审查三轮（S1、S3 各一轮 Opus，S1 到 S7 一轮 omp），各轮处理见计划第 10 到 23 节；合入前在变基后的分支上跑 `test:affected --package nb-runtime --package neuro-book --with-consumers --typecheck --since master` 与 `governance:check --since master`，都通过。Spec 仍是 planned，等 S8 后一起晋升。

设计审查：Opus 一轮 12 条（1 条阻断：送数端收口时自己的远程调用必然 `cancelled`）全部成立，计划改成第二稿（第 10 节逐条），Spec 随之再改；omp `@review` 在后台审第一稿，回来按第二稿核对后处理。

范围：`nbook.stats` 插件：指标声明的贡献点、记数服务（服务端实例提供，项目子进程与窗口经远程服务）、按日存储、诊断的本机观察接口与错误码计数、项目插件交字数、Agent 插件在请求结束处交用量、统计视图（字数、模型用量、日历热力图）、“不联网”的导入图检查。

前置：无，不依赖官方站，可以与 w00037 的脚手架同时做。代码在 Work 分支 `feat/w00053-telemetry-feedback-stats`（开工时建）。碰内核的诊断与跨进程记数，按高风险后端审；统计视图是界面，要先过设计评审。

## 下一步

S8：统计视图的设计评审（注意力排序四问已在会话里提给开发者，等答复），定稿后实现；之后整份 Spec 晋升前逐条核对（派 Opus），`stats.local` 与诊断的“本机观察”一起晋升。
