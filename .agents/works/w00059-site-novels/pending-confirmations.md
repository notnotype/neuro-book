# 待确认清单（`w00059-site-novels`）

本清单记录自主推进期间按推荐先落地的待开发者追认事项（产品取舍、偏离提案/ADR、新增依赖、审查“成立但接受取舍”、推进顺序内调整）。

| 日期 | Task | 类别 | 决定 | 理由 | 改回代价 | 链接 | 状态 |
|---|---|---|---|---|---|---|---|
| 2026-12-07 | t02 | 公开包 / 发布清单 | 将 `@notnotype/nb-markdown-core` 加入 `scripts/release/packages.ts` 的 `RELEASE_PACKAGES`（公开源码包，AGPL-3.0-only，`version: 0.1.0`），并同步根 `README*.md`、`monorepo-boundaries.md` 与 `releasing.md` 包数 | ADR 0066 决策 4 要求 `@notnotype/nb-markdown` 复用 `@notnotype/nb-markdown-core`；而 `nb-markdown` 是已发布的 npm 源码包，`release:check` 禁止其运行时依赖未在 `RELEASE_PACKAGES` 里的工作区包。下次发版 `nb-markdown` / `nb-story` 前需按 `releasing.md` 本机首发一次 `nb-markdown-core` | 若不希望新增 npm 公开包，只能在发版前改为打包内联或撤销 `nb-markdown` 依赖（会恢复双份实现） | `tasks/t02-markdown-core-extract/plan.md` | 待开发者追认 |
