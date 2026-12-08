---
schema: nbook.adr/v1
status: accepted
decided: 2026-12-08
superseded-by: null
---

# ADR 0067：共享 Markdown 核心包 nb-markdown-core 以源码随 nb-markdown 发布到 npm

- 日期：2026-12-08
- 决策者：开发者
- 关联工作：[w00059 t02](../../.agents/works/w00059-site-novels/tasks/t02-markdown-core-extract/README.md)
- 补充：[ADR 0029](0029-workspace-packages-publish-source-to-npm.md) 决策 6 的“其它工作区包需要发布时另作决定”：以源码发布的工作区包加上 `nb-markdown-core`，从 10 个变成 11 个；0029 的其余决定不变

## 背景

[ADR 0066](0066-official-site-novels-content-and-comment-model.md) 决策 4 规定：桌面编辑/阅读包 `@notnotype/nb-markdown` 与官方小说站后端 `@notnotype/nb-site-novels` 共享同一套 NeuroBook Markdown 方言词法规则、行内标签实体解码与字数统计口径，避免两端分叉。为此从 `nb-markdown` 抽出了不含 Vue、Tailwind 与 DOM 依赖的纯运行期包 `@notnotype/nb-markdown-core`（`.` 入口仅依赖 `entities`，`./marked` 入口供需要 `marked` 的调用方使用）。

`@notnotype/nb-markdown` 本身在 [ADR 0029](0029-workspace-packages-publish-source-to-npm.md) 的发布清单中，随 `nb-story` 以源码发布到 npm；`release:check` 禁止清单内包的运行时依赖指向未发布的 private 工作区包。因此 `@notnotype/nb-markdown-core` 必须纳入发布清单，用户安装 `nb-markdown` 或 `nb-story` 时才能解析到它。

## 决策

1. 将 `@notnotype/nb-markdown-core` 加入 `scripts/release/packages.ts` 的 `RELEASE_PACKAGES`，以源码发布到 npm（AGPL-3.0-only、只承诺 Bun、内部依赖 `workspace:^`、`files` 白名单、带 `LICENSE`），首发版本 `0.1.0`。
2. 保持两个导出入口：`.`（零重依赖，仅用 `entities`，提供方言注册表、行内标签解析与独立行扫描字数统计 `countWords`）与 `./marked`（基于 `marked` 的扩展适配）。
3. 首发与提版规则沿用 [ADR 0052](0052-non-stale-file-lock-package.md)：
   - 合入主分支时暂不提前提升 `@notnotype/nb-markdown` 的版本号；下一次正式发布前必须同步提升依赖方（`nb-markdown` 及相关下游）版本号，避免发出无下游引用的孤包。
   - 首发前由开发者本机手工发布建立包名并配置 npm 信任发布后，再由标签发布流水线接管。

## 备选方案

- **构建时把 `nb-markdown-core` 内联进 `nb-markdown` 而不单独发包**：`nb-markdown` 按 ADR 0029 以未编译源码发布，引入单包预构建会打破源码发布约定并增加构建维护成本。
- **留在 `nb-markdown` 内，由 `nb-site-novels` 直接依赖 `nb-markdown`**：会把桌面端编辑器、Vue 与前端渲染依赖拉进官方站后端镜像，违背官方站模块最小依赖白名单（[ADR 0059](0059-official-site-one-process-split-ready-modules.md)）。

## 后果

- 以源码发布到 npm 的工作区包由 10 个增至 11 个（加上生成发布的 3 个包，全仓发 npm 包共 14 个），同步更新根 README 与文档中的包数。
- `@notnotype/nb-markdown` 与 `@notnotype/nb-site-novels` 运行时共用同一份 `BUILTIN_DIALECT_TABLE`（指纹校验）与 `countWords`，桌面端与官方小说站字数和方言解析严格一致。
- 首次发布 `@notnotype/nb-markdown-core` 前需由开发者完成一次手工发布以建立信任发布配置；此前标签自动发布流水线尚未覆盖该新包。
