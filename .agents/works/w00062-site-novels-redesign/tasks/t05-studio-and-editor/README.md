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

## 设计评审决定

第 1 轮（`review` v1，2026-12-10 开发者答复）：

1. `toolbar`：定 **A 固定工具条**（桌面状态轨下方，手机贴屏幕底部横滑，按钮 44 像素）。行首斜杠菜单随固定条保留；选区浮动条（候选 B）不作为默认，后续可做成专注写作的开关。
2. `conflict-flow`：同意。保存状态、冲突、写不回都在状态轨原位切换；冲突给“载入远端草稿”“覆盖远端”；`codec.write` 返回失败时禁用保存与发布。
3. 整板附言：“记得适配移动端。还有就是整个写作界面，特别是这个左侧边栏和 header，这个外壳能再做的好看一点吗？” 所以第 2 轮重画外壳（顶栏与左侧目录树，桌面与手机），并把手机路径逐条适配；此前“骨架沿用 t01 定稿、不重画”的取舍对外壳放开，稿面与编辑器本体不动。

## 当前状态

2026-12-10 调研完成（本地 `reports/survey.md`）。第 1 轮原型由 Gemini（`@designer`）画成 Lab 草稿 `NovelsStudioEditor`（14 个 `r1-*` 场景），已合入 master。主会话走查：`vue-tsc`、`fixtures/index.dom.test.ts`、`architecture.test.ts` 通过；在 Lab 里用 Playwright 走了固定条输入与加粗、1.5 秒自动保存、斜杠菜单插提示块、冲突覆盖、只读、手机抽屉，没有 pageerror 与控制台报错；修了 5 处类型错误（`holdSelection` 只收编辑器）、聚焦环被裁、斜杠菜单里的英文提示词。

评审板 `review` v1 已答复（见上）。第 2 轮说明：本地 `designer/brief-r2.md`，场景前缀 `r2-`，`r1-*` 保持原样。

调研里要处理的现有问题：字数口径与服务端不一致；`malformed_comment_tag` 的“定位第 N 行”服务端从不给行号；编辑器块约 730 KB 原始会触发构建警告（`chunkSizeWarningLimit`）；`boundary.test.ts` 与 AGENTS 的依赖白名单要改；历史对话框预览没用 `blocks`；w00062 README 里的“ADR 0067”应为 ADR 0066。

原型暴露的库缺口（实现时处理，评审板已列）：nb-ui `AnchoredPopover` 没有 `collisionBoundary`；禁用按钮上的提示要外包可聚焦容器；`createMarkdownEditorExtensions` 无条件带图片粘贴与贴图扩展；`onlyColor()` 不认设计 token。

## 下一步

第 2 轮原型（Gemini）交回后走查、出评审板；外壳定稿后写 Spec 与计划，再交 coder 实现。
