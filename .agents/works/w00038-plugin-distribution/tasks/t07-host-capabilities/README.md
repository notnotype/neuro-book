---
schema: nbook.task/v2
taskId: t07-host-capabilities
status: active
updated: 2026-12-11
---

# 宿主能力声明与检查、主题声明宽容读取

## 目标与范围

插件按宿主能力而不是只按版本号判断兼容，分叉与官方同版本号也分得清；主题声明里不认识的字段忽略并记诊断

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

开发者 2026-12-09 定（Work README 第 23 条）。起因是 [`danieldexter.winter-glass`](https://github.com/Danieldexter/nbook-winter-glass) 0.1.0：
- 主题声明多出 `glass`、`stageProvider`、`activityBar`、`frame`、`loading` 字段；
- 浏览器入口用 SDK 的 `stageProvider` 往 `workbench.theme-stages` 贡献动态舞台。

官方 0.19.2 能登记它，但会拒绝主题声明，浏览器入口也激活不了；分叉报同一个版本号，`engines.neurobook` 分不出。

要做的两件：
- 宿主公布自己的能力（贡献点、主题字段等），插件清单写需要哪些；安装、更新与市场选版本时按能力判断，确认框写“需要 X，当前 NeuroBook 没有”；
- 主题声明里不认识的字段忽略并记诊断，不整份拒绝。

合同：待写，落在 `runtime.plugin-manifest`、`runtime.plugin-install`（兼容判断）与工作台主题的 Spec。

## 当前状态

- 2026-12-09 经 nbdev 新建。
- 2026-12-11 调研完、写出 [plan.md](plan.md)；开发者 2026-12-11 答“可以”，第 0 节四条按推荐定：清单 `hostFeatures` 由构建自动补内置贡献点、作者手写字段级特性；没写的旧插件不检查；缺特性沿用 `incompatible-engine`；主题只忽略不认识的字段。用词：“宿主能力”在仓库里已指宿主给插件的服务，本 Task 的东西改叫“宿主特性”，清单字段 `hostFeatures`。

## 下一步

1. 按切片实施：S1 主题宽容读取，S2 宿主特性表与兼容判断，S3 构建、打包与显示。
