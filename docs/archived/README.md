# 归档文档

`docs/archived/` 保存旧应用（[`packages/neuro-book-legacy`](../../packages/neuro-book-legacy/AGENTS.md)）时期的 Spec、代码规范与人工评测。它们**不是当前合同**，代码、测试与 Agent 不得把这里的内容当作现行行为依据；功能迁回新应用时，把仍然适用的部分重新确认后写入 [`../specs/`](../specs/README.md) 或 [`../standards/`](../standards/README.md)。

归档依据见 [NeuroBook v2：并排重建应用](../proposals/neuro-book-v2-rebuild.md) 方案第 1 节（2026-10-03）。目录保留归档前的相对结构：

| 目录 | 内容 |
|---|---|
| `specs/` | 不在新应用壳子范围的 Spec：Agent、媒体、Agent 相关界面、模型角色选择 |
| `standards/code/` | 针对旧应用与交付链的代码规范：Agent 资产、数据库、交付、桌面、文档站、后端（Nitro）、工作区资产、Nuxt 构建配置 |
| `testing/manual-eval/` | 旧产品的人工评测 |
| `vitepress/` | 旧产品的用户文档站（已从 `master` 移除，需要时可在标签 `v0.10.2-canary.20260908.091411Z.2e86c254` 或 Git 历史中找回） |

归档文件中的相对链接指向归档前的位置，可能失效；需要原文时以 git 历史为准。

## 已删除的包

| 包 | 删除 | 找回 |
|---|---|---|
| `packages/llmlint`（包名 `llmlint-dev`）与只服务它的 `packages/neuro-agent-harness` | 2026-12-09，开发者定（w00045 t08）；旧应用 `package.json` 里对 `llmlint-dev` 的依赖一并删掉，旧应用里导入它的测试与工作流从此解析不到 | `git checkout 3b4d8cc2b -- packages/llmlint packages/neuro-agent-harness` |
