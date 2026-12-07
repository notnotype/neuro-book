# nb-markdown-core 包入口

本包位于 `packages/nb-markdown-core`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)；本文件只写本包的约定。

`@notnotype/nb-markdown-core` 是 NeuroBook Markdown 方言的零前端依赖纯 TS 底座（[ADR 0066](../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4），供 `@notnotype/nb-markdown`、`@notnotype/nb-canon`、`neuro-book` 与官方小说站共用同一份方言判据、字数统计与 `marked` 词法。

## 边界

- 仅暴露两个子路径：`.`（运行时**只**导入 `entities`，不导入 `marked` 与 `src/marked/`）与 `./marked`（运行时只导入 `marked`、`marked-cjk-friendly`、`entities`）。
- 全包禁止导入 `vue`、`@tiptap/*`、`@notnotype/nb-ui`、`typebox`、`node:*`、`bun:*`、宿主源码或 DOM 全局类型（`tsconfig.json` `lib` 仅为 `["ESNext"]`）。`src/boundary.test.ts` 守卫该边界。
- 词法单元类型名与字段保持编辑器无关，不带 TipTap schema 名（例如 `TextMarkToken.tag` 为 `"span" | "mark" | "sup" | "sub"`，标签到编辑器标记名的映射留在 `nb-markdown`）。
- `lexingInline` 的记忆状态（`src/marked/tags.ts`）全仓只有这一份实例，严禁在消费方复制 `tags.ts`。
- **批注保密边界**：本包的词法面向无损编辑，批注原文不仅会落入 `rawHtmlInline` / `html` / `htmlEmbed`（空、仅换行/空白、跨空行、未闭合、自闭合、`<kbd>`/`<div>`/同行注释内、`<html>` 内），还会出现在 `link.title`、`def` / `tokens.links`、`table.raw`、父单元 `raw` / `text`（如 `image.text`、`link.text`）以及 `footnoteDef` / 数学 / 代码单元中。对外发布净化器必须按白名单逐字段提取公开内容、未知单元与字段一律失败关闭，并对最终产物复扫 `<comment`（代码内 `<comment>` 的策略由消费方显式决定）。

## 验证

```text
bun run typecheck
bun run test
```
