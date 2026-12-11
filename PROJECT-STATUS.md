# 仓库现状

截至 2026-12-09（`master`，产品版本 `0.19.2`，`canary`）。本文只记录仓库级现状；待办、实现过程与证据以对应 Work/Task 为准。旧应用时期的现状记录见 [`docs/archived/project-status-2026-08-17.md`](docs/archived/project-status-2026-08-17.md)。

## 当前方向

按 [NeuroBook v2：并排重建应用](docs/proposals/neuro-book-v2-rebuild.md)（2026-10-03 `accepted`）并排重建应用，技术选型见 [ADR 0023](docs/adr/0023-v2-frontend-backend-stack.md)：前端 Vue + Vite + Tailwind v4，后端 Bun，校验统一 TypeBox。

| 位置 | 状态 |
| --- | --- |
| `packages/neuro-book` | 主应用：书架、工作台外壳、文件资源管理器、Markdown 与源码编辑器、世界引擎、剧情追踪视图、Agent 协助与内置同伴「星璃 · Lyra」、设置窗口、插件平台、命令行 `nbook`、插件 SDK 与作者命令 `nbooke`、桌面壳（Electrobun），以及静态宣传官网 `src/site/web/`（`https://neurobook.net/`）。已实现行为见 [`docs/specs/README.md`](docs/specs/README.md) |
| `packages/nb-runtime` | 内核：生命周期、服务装配、插件、运行实例与门禁、诊断、远程服务；前后端宿主共用 |
| `packages/nb-site-*` | 官方站群服务与前端：账号中心 / OAuth / 管理后台（`account.neurobook.net`）、遥测与反馈、官方小说站（`novels.neurobook.net`）、官方插件市场服务端（`market.neurobook.net`，网页前端未做） |
| `packages/neuro-book-legacy` | 旧应用（Nuxt），只作代码与行为参照 |
| `docs/archived/` | 旧应用时期的 Spec、代码规范与人工评测（旧 `vitepress/` 用户文档站已从 `master` 移除，可从 Git 历史或标签 `v0.10.2-canary.20260908.091411Z.2e86c254` 查看） |
| 交付 | 桌面版经 GitHub Releases 分发 Windows x64（安装版与便携版）及 macOS Apple Silicon 预览版（安装包暂未签名）；npm 清单见 [`scripts/release/packages.ts`](scripts/release/packages.ts)，含 11 个源码包（[ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)）与 3 个构建包（`@notnotype/nb-plugin-sdk`、`@notnotype/neuro-book`，见 [ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)；`@notnotype/nb-layout` [MIT]，见 [ADR 0054](docs/adr/0054-nb-layout-general-library.md)）。发布步骤见 [发布手册](docs/standards/releasing.md) |
| CI | `.github/workflows/ci.yml`：推 `master` 与 PR 运行治理、文档、`test:affected --typecheck` 与打包校验；e2e 在本地 Chrome 跑 |

## 进行中的工作

活跃 Work 见 [`.agents/works/`](.agents/works/README.md)。

## 已知问题与历史遗留

- 桌面安装包暂未签名，Linux 桌面包暂未提供（可通过 Bun 全局安装 `@notnotype/neuro-book` 运行 `nbook`）。
- `llmlint` 与只服务它的 `neuro-agent-harness` 已于 2026-12-09 从 master 删除，找回方法见 [归档说明](docs/archived/README.md)。
- 仓库体积（2026-10-24 历史统计，未重测）：`.git` 257 MB，打包后的历史 224 MB，其中图片约 135 MB。暂不改写历史，避免已有 Task 记录中的提交号失效。
