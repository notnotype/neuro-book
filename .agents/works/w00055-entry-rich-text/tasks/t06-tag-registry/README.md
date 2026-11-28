---
schema: nbook.task/v2
taskId: t06-tag-registry
status: active
updated: 2026-11-28
---

# 标签登记表：插件的展示组件登记成标签，作者能插、模型能读能用

## 目标与范围

开发者 2026-11-26 定：插件的展示组件都登记成标签；登记给四样（作者看到的界面、读哪些字段、给模型的描述文字、给模型的用法说明），模型靠按需调的标签列表与用法、默认版式里的例子、写入检查被拒时附带的用法学会用。2026-11-27 定：不另出演示稿（t01 已演示），直接写实施计划。

合同：新增 `canon/tags`（planned），改 [`canon/rendering`](../../../../../docs/specs/canon/rendering.md) 输出 19 等、[`canon/agent-tools`](../../../../../docs/specs/canon/agent-tools.md)、[`canon/author-ui`](../../../../../docs/specs/canon/author-ui.md) 输出 48、[`canon/model`](../../../../../docs/specs/canon/model.md) 输出 36；见[计划](plan.md)的“Spec 与文档改动”。

## 当前状态

- 调研（2026-11-27）：三份只读调研（内核里标签的处理、演示分支的登记、canon 插件的贡献点与视图与 Agent 工具）与一份 Sonnet [独立设计](evidences/independent-design.txt)。两版主干一致；独立设计补了属性角色散在六处、描述注入、缓存分两层。
- [实施计划](plan.md)（2026-11-28）：初稿经两份计划审查（内核与 Agent 用 Opus 16 条、作者界面用 Sonnet 11 条，[报告](evidences/plan-review-backend.txt)、[报告](evidences/plan-review-frontend.txt)）改过一版，待开发者确认，omp 的后台审查在确认后开。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-28 | 开发者在会话里同意（“没问题”）：给模型的描述与读哪些字段由内核按声明算，插件不交代码（第一版只读设定条目的字段，分档措辞不做）；第一批登记进度条 `StatBar`、次数点 `Pips`，整块的模块视图留给模块版式；插件升级后属性对不上的已存标签画成带警示的小块、不挡写入。主会话的默认、开发者没有异议：同名两边都不生效并写诊断、第五个工具 `canon_tags`、组件没加载时画灰色小块写名字与描述 |

## 下一步

1. 开发者 2026-11-28 确认计划（“没问题”）；omp `@review` 的计划审查在后台跑（报告在本地 `reports/omp-plan/`）。S0 探针（[结果](evidences/probes.txt)）与 planned 的 Spec 已写，待开发者过目。
2. 按切片实施，S0 先跑探针。
