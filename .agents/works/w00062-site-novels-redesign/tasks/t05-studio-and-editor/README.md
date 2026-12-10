---
schema: nbook.task/v2
taskId: t05-studio-and-editor
status: done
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

第 2 轮（`review` v2，2026-12-10 开发者答复，整板附言与第 1 轮相同）：

4. `shell-desktop`：同意。桌面顶栏、目录树、状态轨退到案头底色；目录树分卷折叠，当前章素白纸笺，状态只留“有未发布改动”圆点，字数悬停才显；发布本章是唯一主按钮。
5. `mobile-views`：同意。手机顶栏 52 像素单行，写作、目录总表、作品设置收进书名菜单，保存与发布留在顶栏，版本历史与预览进“…”；目录抽屉行 44 像素；软键盘上抬时底条贴键盘；浮层按底条上方安全区定位。

已完成并合入本地 master（未 push）：写作视图换成 NeuroBook 富文本编辑器，外壳按 `r2-*` 场景重做，Spec 输出 26 与验收 26 已晋升为 implemented。

## 当前状态

2026-12-10 调研完成（本地 `reports/survey.md`）。第 1 轮原型由 Gemini（`@designer`）画成 Lab 草稿 `NovelsStudioEditor`（14 个 `r1-*` 场景），已合入 master。主会话走查：`vue-tsc`、`fixtures/index.dom.test.ts`、`architecture.test.ts` 通过；在 Lab 里用 Playwright 走了固定条输入与加粗、1.5 秒自动保存、斜杠菜单插提示块、冲突覆盖、只读、手机抽屉，没有 pageerror 与控制台报错；修了 5 处类型错误（`holdSelection` 只收编辑器）、聚焦环被裁、斜杠菜单里的英文提示词。

评审板 `review` v1 已答复（见上）。第 2 轮原型（`shell="r2"`，8 个 `r2-*` 场景，`r1-*` 不变）交回并合入 master（`StudioEditorR2Header.vue`、`StudioEditorChapterTree.vue`）。主会话走查：`vue-tsc` 0 错误、`fixtures/index.dom.test.ts` 11 通过、`architecture.test.ts` 15 通过、约束 grep 无命中；Playwright 逐场景（`r1-*` 加 `r2-*`，桌面 1440x900、手机 390x844 与 360x740）0 pageerror、0 控制台报错、无横向溢出；`nbdev shot --cw light` 无 problems。评审板 `review` v2 已答复，两题都同意（见上）。

第 2 轮的设计：桌面外壳退到案头底色上（无顶栏底线，目录树无实底），书名用展示字体，中段 Tabs，右段只留“发布本章”为主按钮；目录树分卷折叠，当前章浮成素白纸笺，状态只留“有未发布改动”圆点，非当前章字数悬停才显；固定工具条收成与稿面等宽的檐条。手机顶栏压成 52 像素单行，视图切换收进书名下拉，版本历史与预览进“…”，抽屉行 44 像素，软键盘上抬时底条贴键盘、稿面留白，浮层按“底条上方安全区”定位。

没验证到：真机软键盘（只用缩矮画布与上抬 296 像素模拟）；对齐微条滚出顶缘时不跟随可视区；HTML 与图片粘贴、输入法组合输入。

调研里要处理的现有问题：字数口径与服务端不一致；`malformed_comment_tag` 的“定位第 N 行”服务端从不给行号；编辑器块约 730 KB 原始会触发构建警告（`chunkSizeWarningLimit`）；`boundary.test.ts` 与 AGENTS 的依赖白名单要改；历史对话框预览没用 `blocks`；w00062 README 里的“ADR 0067”应为 ADR 0066。

原型暴露的库缺口（实现时处理，评审板已列）：nb-ui `AnchoredPopover` 没有 `collisionBoundary`；禁用按钮上的提示要外包可聚焦容器；`createMarkdownEditorExtensions` 无条件带图片粘贴与贴图扩展；`onlyColor()` 不认设计 token。第 2 轮又暴露：nb-ui 的 `Input`、`Select`、`Textarea`、`ColorSwatches`、`SegmentedControl` 没有 44 像素触控档；`Drawer` 内置关闭按钮写死 28 像素，同传 `title` 与 `#header` 插槽报缺 `DrawerTitle`；`SuggestionMenu` 与 `DropdownMenu` 行高由全局变量定死，`SuggestionMenu` 没有 `collisionBoundary`；`Select` 的 `w-full` 只能用原子宽度类覆盖；`Popover` 的触发器里直接放 `Tooltip` 会吞掉点击。进入实现阶段时在 w00063 下开 Task 处理，先于编辑器实现的触控相关部分。

## 实现与验证（2026-12-10）

分 4 片在 `w00062-t05/impl` 实现（编辑器、工具条与浮层、页面接入与外壳、e2e），每片由 Sonnet reviewer 审查后修正；Spec 晋升前又逐句核对 88 条（63 条对上，余下为缺口），查出并修了一个真缺陷（站点编辑器里在首块键入 `---` 会变成 frontmatter，现已滤掉该扩展）并补了测试。e2e 另外查出两个产品缺陷并已修：工具提示先吃掉第一次 Esc、桌面窄宽度（721 到约 1000 像素）顶栏标签与右侧控件重叠（现分档收成图标，标签始终居中）。

验证：包 `typecheck`、`bun test` 31 条、`vitest` 260 条、`governance:check`、`docs:check` 通过；`bun run test:e2e` 六个文件 129 条通过（收口前的整份运行，其后又补的 `studio-editor.e2e.ts` 41 条整份通过）；入口闭包 gzip 84.93 KB，写作台块约 966 KB 原始（`chunkSizeWarningLimit` 放到 1100，构建测试另设写作台块不超 1,110,000 字节、其余块不超 600,000）；在预览服务上走查桌面 1440 与手机 390，输入、选中、斜杠菜单、保存状态正常，无 pageerror。

晋升的 Spec：`site/novels` 输出 26 与验收 26。核对时按实现改了字面：自动保存写“约 1.5 秒”；当前章字数常显；目录树记号含“草稿”；桌面右侧多“更多”；“不用分隔线”限定为三块之间；窄宽度分档；验收 26 写明各子句测的视口。

已知限制与没验证到：真机软键盘、Safari 与 Mac 键位、Word 与网页粘贴的结构、输入法组合输入的真实行为、10 万字实机输入延迟、撤销栈在“载入”重读后的行为（只读过代码）。`src/novels-app.dom.test.ts` 里阅读页的存档用例在 master 上同样偶发失败（交替重跑 master 5/8、本分支 4/8 失败），与本 Task 无关，未处理。库缺口（nb-ui 触控档、Drawer、SuggestionMenu 与 AnchoredPopover 的 `collisionBoundary`、nb-markdown 扩展开关等）已记入 w00063 的“后续”，写作台内用调用方的最小办法绕开。

## 下一步

无。w00062 的 t06 按需做。
