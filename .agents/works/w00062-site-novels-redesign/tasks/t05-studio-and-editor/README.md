---
schema: nbook.task/v2
taskId: t05-studio-and-editor
status: active
updated: 2026-12-10
---

# 作者工作台：章节管理与 NeuroBook 富文本编辑器

## 目标与范围

作者工作台 `/studio/works/<作品>` 的写作视图把原生 `<textarea>`（直接写带方言的 Markdown 源码）换成 NeuroBook 的富文本编辑器（TipTap 加方言，`@notnotype/nb-markdown/editor`）；骨架（左目录树加稿面、顶栏三段、状态轨）沿用 w00059 t05 与 w00062 t01 的定稿，不重画。目录总表、作品设置、导入、历史对话框的外观这一轮不动，但历史预览要改用渲染后的块（见调研）。

合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 作者侧输出（草稿、发布、方言净化）；编辑器行为随计划补 Spec。

## 已定取舍（主会话 2026-12-10 按调研定，设计评审时可改）

1. 编辑器没有现成可嵌入的组件，站点自写宿主（照 `EntryRichInput.vue`）加精简工具栏；不把应用的菜单抽成共享包。
2. 站点只开 comment、callout、align、bilingual、ruby、text-marks 六种方言加核心语法；不开 html-embed 与 sticker；界面不给图片入口。
3. 字数改用 `countWords(text, BUILTIN_DIALECT_TABLE)`，与发布值一致；上限 100000 码点，80% 起提示。
4. 批注的意见第一版就要能读写。窄屏要能写。

## 当前状态

2026-12-10 调研完成（本地 `reports/survey.md`）。第 1 轮原型由 Gemini（`@designer`）画成 Lab 草稿 `NovelsStudioEditor`（14 个 `r1-*` 场景），已合入 master。主会话走查：`vue-tsc`、`fixtures/index.dom.test.ts`、`architecture.test.ts` 通过；在 Lab 里用 Playwright 走了固定条输入与加粗、1.5 秒自动保存、斜杠菜单插提示块、冲突覆盖、只读、手机抽屉，没有 pageerror 与控制台报错；修了 5 处类型错误（`holdSelection` 只收编辑器）、聚焦环被裁、斜杠菜单里的英文提示词。

评审板 `review` v1（2026-12-10 发布）两道题：`toolbar`（固定条 A 或选区浮动加斜杠 B，推荐 A）、`conflict-flow`（保存状态与冲突画法，推荐同意）。

调研里要处理的现有问题：字数口径与服务端不一致；`malformed_comment_tag` 的“定位第 N 行”服务端从不给行号；编辑器块约 730 KB 原始会触发构建警告（`chunkSizeWarningLimit`）；`boundary.test.ts` 与 AGENTS 的依赖白名单要改；历史对话框预览没用 `blocks`；w00062 README 里的“ADR 0067”应为 ADR 0066。

原型暴露的库缺口（实现时处理，评审板已列）：nb-ui `AnchoredPopover` 没有 `collisionBoundary`；禁用按钮上的提示要外包可聚焦容器；`createMarkdownEditorExtensions` 无条件带图片粘贴与贴图扩展；`onlyColor()` 不认设计 token。

## 下一步

等开发者答复评审板；定稿后写 Spec 与计划，再交 coder 实现。
