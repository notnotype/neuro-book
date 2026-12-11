---
schema: nbook.task/v2
taskId: t07-host-capabilities
status: done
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

- 执行位置：`.worktree/w00038-t07-host-features`，分支 `feat/w00038-t07-host-features`。
- 2026-12-11 S1 到 S3 完成：
  - S1 `428546954`：主题贡献点用运行时的 `complete` 钩子去掉不认识的字段（`Value.Clean`），被去掉的路径挂在补好的声明上，浏览器端主题目录记诊断 `workbench.theme.unknown-fields`；主题包导入同样宽容。
  - S2 `e1c1c567a`：清单 `hostFeatures`（nb-runtime 读与校验）；平台档案的宿主特性表 `HOST_FEATURES`（59 个内置贡献点，`host-features.test.ts` 与内置定义核对）；`hostAccepts`、`hostMismatch` 取代各调用点的版本判断。
  - S3 `45cb96a64`：构建自动补贡献到的内置贡献点，作者手写的表外名字给警告；包说明带 `hostFeatures`。作者文档 `af5d1cc63`。
  - 用冬季主题 v0.1.2 的真实发布包核对：[`evidences/winter-glass-probe.txt`](evidences/winter-glass-probe.txt)。
  - 快速审查（Sonnet）[`evidences/impl-review-r1.md`](evidences/impl-review-r1.md) 4 条，无阻塞。修正 `9a2eecd10`：
    - 第 1 条：市场搜索结果带缺的宿主特性，市场页与 `plugin search` 写“需要 X，当前 NeuroBook 没有”。插件页与 `outdated` 的“要求更新的 NeuroBook”不改，记为已知限制：检查更新只存版本号不存原因，补原因要改持久格式，只有分叉版插件出新版时才碰到。
    - 第 2 条：补市场搜索（经真实索引读取）、包说明解析、GitHub 检查更新的用例。
    - 第 3 条：旧的 git 结论没有 `hostFeatures` 时当作没有缓存、重取。
    - 第 4 条不改：构建对作者手写的条数上限没有前置检查，超限时生成清单那一步照样报错，只是报得晚。
  - Spec（planned）：`theme/skins.md`、`theme/editor.md`、`runtime/plugin-manifest.md`、`plugin-install.md`、`plugin-sources.md`、`plugin-marketplace.md`、`plugin-api.md`。
  - 验证：`test:affected --typecheck` 全过（修正前）；修正后改动文件的测试与三份类型检查通过（vue-tsc 在高负载下内存不够，加大堆后通过；browser-test 一份的成片假错是过期的增量缓存，清掉后通过）。

- 合入前验证见 [`evidences/pre-merge-verification.txt`](evidences/pre-merge-verification.txt)：plugin-sources e2e 8 条通过；themes e2e 的 6 条失败在 master 上同样失败。变更记录 `8e184c30e`。

- 2026-12-11 开发者同意，合入 master（`19cd80393`）；Spec 里本 Task 的条目晋升（`393e95b0d`）。`runtime/plugin-manifest.md`、`plugin-install.md`、`plugin-api.md` 整份仍是 planned，本 Task 的句子随整份晋升。worktree 与分支已删。

## 下一步

无。后续见 Work README 的“后续”。
