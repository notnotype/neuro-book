# t05 实施计划：写作台的富文本编辑器与外壳

## Context

- 要解决的事：作者工作台写作视图的正文还是原生 `<textarea>`（直接写方言源码），字数口径与服务端发布值不一致，手机上顶栏占 100 像素、没有可用的格式工具。设计评审两轮已定稿（见 [README](README.md) 的“设计评审决定”）：固定工具条加行首斜杠、保存与冲突原位切换、桌面案头外壳、手机单行顶栏。
- 合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26 与验收 26（planned）；方言净化沿用输出 9，字数口径是发布时的 `countWords`。
- 依据：[调研](../../../../../.local/agent/works/w00062-site-novels-redesign/tasks/t05-studio-and-editor/reports/survey.md)（本地，不入库；要点已摘进本计划）；原型是 Lab 草稿 `packages/neuro-book/src/plugins/lab/web/drafts/w00062-t05/`（场景 `r1-*` 与 `r2-*`，已在 master），同目录 `NovelsStudioEditor.md` 写明交互、状态与已知差异。
- 工作方式：在 worktree 里分四片，每片一个 `coder`（Sonnet）做完提交；主会话审 diff、跑验证；每片后派 Sonnet `reviewer` 审。不 push。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 编辑器内核 | `@notnotype/nb-markdown/editor` 的扩展组 + `codecFor`，站点自写宿主（样板：`packages/neuro-book/src/plugins/canon/web/components/text/EntryRichInput.vue` 700 至 780 行） | 把应用的菜单抽成共享包：要动应用的命令合同与大量测试，原型体量只有约 4 个轻量组件，直接落在站点包；这一取舍已记在 README，库缺口另开 Task |
| 方言子集 | `createMarkdownLanguage([comment, callout, align, bilingual, ruby, text-marks 的 syntax, coreSyntax], {frontmatter: false})`，取法照 `builtinSyntaxes()` | 全方言：html-embed 发布后会变成文字 |
| 字数 | `countWords(text, BUILTIN_DIALECT_TABLE)`（`nb-markdown-core`） | 手写正则（现状，与服务端不一致） |
| 历史预览 | `RevisionDetail.blocks` 加 nb-reader 的 `ReaderBlockHtml` | `MarkdownDisplay`：不走净化器 |
| UI 零件 | 全部 nb-ui（原型已守住“无裸控件、无字面颜色与圆角”） | — |

## 关键设计

### 包与依赖门（`packages/nb-site-novels-web`）

- `package.json` 加 `@notnotype/nb-markdown`、`@notnotype/nb-markdown-core`、TipTap 相关的 `@tiptap/*` 与 `@tiptap/pm`（版本与 nb-markdown 一致，当前 3.27.3；`bun install` 走 `prox`）。
- `tests/boundary.test.ts`：`BROWSER_WORKSPACE` 加 `nb-markdown`（含子路径 `editor`、`language`、`chip`、`markdown.css`、`locales`）与 `nb-markdown-core`；文件头注释与反例断言同步。`package.json` 的清单检查跟着名单。
- 文字同步：`packages/nb-site-novels-web/AGENTS.md`“依赖边界”、`packages/nb-site-server/AGENTS.md` 表格、`docs/modules/monorepo-boundaries.md` 官方站行。`nb-site-server/src/architecture.test.ts` 不用改（调研已核）。
- 样式：宿主 Tailwind 里按 `packages/nb-markdown/README.md`“宿主接入”写 `@import "@notnotype/nb-markdown/tailwind.css"`；本包目录登记进翻译端口 `NB_MARKDOWN_CATALOGS`（README“界面文字”），按 `scripts/ci/message-catalogs.ts` 核对；否则编辑器内悬停提示显示键名。
- `vite.config.ts`：编辑器块约 730 KB 原始，会触发 `chunkSizeWarningLimit: 600`，而 `tests/build.test.ts` 要求 stderr 为空。选抬高限制并写理由（懒加载的一次性块），不拆块；先跑一遍 `build.test.ts` 看警告真会不会进 stderr。入口闭包 90 KB 上限不能撞：`StudioWorkPage` 已是动态导入，编辑器相关文件只能从它这条链上进；`build.test.ts` 的“无 TypeBox”断言要过（nb-markdown 不依赖 TypeBox，调研已核）。
- 文案：原型里的中文约 370 处硬编码，全部进 `src/locales/zh-CN.json`，用现有 `t()`；键放在 `studio.` 下新分组，加前先查同名分组（见 memory 的“插件文案键的两个坑”）。

### 编辑器宿主 `src/components/studio/StudioEditor.vue`（片 1）

- 移植原型 `NovelsStudioEditor.vue` 里和编辑器本体有关的部分：创建 `Editor`、`codecFor`、`read`/`write`、选区与光标保持（`holdSelection(editor)`、`holdCaret(editor)` 只收编辑器）、停手 150 ms 写出、组字期间（`editor.view.composing`）延后写出与菜单刷新、`compositionend` 后补结算、`write` 返回 `ok:false` 时置 `unwritable` 不交出。
- 对外：`v-model` 风格的 `modelValue`（Markdown）加 `update:modelValue`、`unwritable`、字数与码点数、批注数；`defineExpose` 给页面 `focus()`、`reload(text)`（`codec.reload(tr, source)` 且 `addToHistory:false`，用于“载入远端草稿”）。切章重建编辑器，不缓存撤销栈。
- 粘贴：拦图片文件粘贴；HTML 粘贴剥掉 `<img>` 只留 alt；链接协议收紧到 `http`、`https`、`mailto`（`createMarkdownEditorExtensions` 无条件带图片与贴图扩展，裁不掉，所以在宿主里拦，不在 nb-markdown 里改，缺口记 Task）。
- 字数与上限：`countWords` 延后计算、按修订号缓存，不在每次输入时重算；码点超 100,000 即 `overLimit`。
- 一个不变量：宿主任何路径都不得把 `codec.write` 失败时的旧文本当作新稿交出。

### 工具条、浮层与外壳（片 2、3）

- 片 2 移植：`StudioEditorFixedToolbar.vue`、`StudioEditorOverlays.vue`（斜杠菜单、批注卡、链接卡、方言微条）、`StudioEditorColorPopover.vue`、`editor-helpers.ts`（`clampRectToCompactSafeArea`）、`model.ts` 的工具项与块菜单项。色板里原型“运行时从主题变量采样换成 6 位十六进制”的做法照搬（`onlyColor` 只认字面色值，缺口记 Task），采样代码与站点“零字面 hex”守卫兼容。
- 片 3 移植：`StudioEditorR2Header.vue`、`StudioEditorChapterTree.vue`；`StudioWorkPage.vue` 改成装配：数据与保存状态机留在页面（`draft`、`draftDirty`、`draftEditSeq`、`saveDrainPromise`、`draftConflict` 等不动），写作视图的模板换成新外壳加 `StudioEditor`。`StudioWorkPage.vue` 已 3289 行，借这次把写作视图的外壳与状态轨拆到 `src/components/studio/`，页面只留数据与路由。
- 状态轨：保存状态六种（saved、dirty、saving、error、conflict、unwritable）原位切换，定高 44 像素（手机 52），按钮手机用 `size="touch"`；冲突的“载入”“覆盖”沿用现有 `loadRemoteDraft` 与 `saveDraft(true)`，“载入”前的确认框沿用。
- 自动保存：编辑器更新事件替代 textarea 的 `input` 调 `markDraftDirty()`；1500 ms 防抖、组字期间顺延；`Ctrl/⌘+S` 与 `Ctrl/⌘+\` 在 `window` 与编辑器两处只触发一次（编辑器内处理后 `preventDefault` 并让页面级监听跳过）。
- 要删的：`jumpToMalformedLine`、`highlightMalformed`、`bodyTextareaRef` 与 `ns-body-textarea` 样式（服务端从不给 `details.line`，现有定位本来就不准）；`malformed_comment_tag` 只在状态轨给提示。
- 历史对话框：`ChapterHistoryDialog.vue` 预览改渲染 `blocks`。
- 手机：`visualViewport` 的 `resize` 与 `scroll` 驱动底条上抬与稿面底部留白；真机不可测，保留“缩矮画布”与“上抬模拟”两种测法（原型已有）。
- 库缺口不在本 Task 改：nb-ui 的 `Input`、`Select`、`Textarea`、`ColorSwatches`、`SegmentedControl` 触控档，`Drawer` 关闭按钮与 `title` 加 `#header`，`SuggestionMenu` 与 `AnchoredPopover` 的 `collisionBoundary`，`Select` 的 `w-full`，`Popover` 触发器里的 `Tooltip`；实现照原型的绕法，另开 Task（w00063）。

### 测试耦合

- `src/novels-app.dom.test.ts` 三处（约 322、440、545 行）用 `[data-studio-draft-body]` 直接改 textarea 的 `value`：改成驱动编辑器，新属性是 `data-studio-editor-body`（contenteditable 根），可经 TipTap 在 `view.dom.editor` 上的实例调命令，免得在 happy-dom 里合成输入。
- 原型里的 `data-studio-*` 名（顶栏、状态轨、目录、保存、发布、视图菜单等）原样沿用，作为 e2e 的定位约定；新增的在片 3 开头列进本文件“测试分工”。

## 切片

1. **门禁、依赖与编辑器宿主**：依赖与 boundary、文案端口、`vite.config.ts`、`StudioEditor.vue`、字数与上限、unwritable、粘贴与链接收紧；`StudioEditor` 的 dom 测试（见验收映射）。自跑：`bun run typecheck`、`bun run test`（本包）、`tests/boundary.test.ts`、`build.test.ts`。
2. **工具条与浮层**：固定工具条、斜杠、批注卡与方言微条、色板；dom 测试覆盖批注写意见与删除保留正文、斜杠选块。
3. **外壳与接入**：先把 `data-studio-*` 约定补进本文件，再做外壳、状态轨、保存状态机接线、历史预览、删旧代码、改三处 dom 测试。
4. **e2e 与收口**：Sonnet 子代理按 Spec 验收 26 与约定写黑盒 e2e（`e2e/studio-editor.e2e.ts`，桌面 1440 与手机 390），并跑 `author.e2e.ts`、`reader.e2e.ts`、shell 相关 e2e；主会话跑 build、体积断言、`governance:check`、`docs:check`、改 AGENTS 与 monorepo-boundaries 的同步、CHANGELOG `[Unreleased]` 条目；晋升 Spec 前逐条核对。

## 验收映射

| Spec | 覆盖 |
|---|---|
| 输出 26a（原字节往返、写不出、方言子集、链接协议、原样块） | `StudioEditor` dom 测试：含 html、图片、脚注、数学的样本读入再写出字节不变；强制 `write` 失败时不触发 `update:modelValue`；粘贴图片被拦、`javascript:` 链接不入；`codec` 往返 |
| 输出 26b（工具、批注、快捷键） | 工具条与浮层 dom 测试；e2e 点工具条与斜杠 |
| 输出 26c（字数、上限） | 字数等于 `countWords` 的值（含 `<comment body>` 样本）；100,001 码点时保存与发布禁用 |
| 输出 26d（保存状态、冲突、组字顺延） | 页面 dom 测试：状态六种、防抖、冲突两动作、切章先保存；e2e 双标签页 409 |
| 输出 26e、26f（外壳、手机） | e2e 桌面与手机：顶栏结构、目录折叠、专注态宽度、手机顶栏高 52、抽屉行高 44、无横向溢出 |
| 验收 26 | e2e 整条串起来 |
| 现有输出 9 | 不变，`sanitizer.test.ts` 与合同测试照跑 |

## 测试分工

主会话与片 1 至 3 的 coder 写纯逻辑与 dom 测试；e2e 只在片 4 由子代理写，它不读实现，照 Spec 与本文件的 `data-studio-*` 约定。片 3 开头把新增属性列在这里：

`data-studio-*` 约定（沿用原型与现有页面的名字，只规定挂在哪个组件上，不规定元素种类；带装饰的 nb-ui 组件把属性落在外层即可）：

| 属性 | 挂在 | 可观察状态 |
|---|---|---|
| `data-studio-editor-body` | 编辑器的 contenteditable 根（`StudioEditor`） | 取代旧的 `data-studio-draft-body`；其内容是 ProseMirror 渲染 |
| `data-studio-status-rail` | 状态轨 | `data-state` 取 `saved`、`dirty`、`saving`、`error`、`conflict`、`unwritable`、`readonly` 之一 |
| `data-studio-word-count`、`data-studio-limit-badge`、`data-studio-note-count` | 字数、“当前 / 上限”徽标（80% 起才存在）、私有批注数 | 文本为数字 |
| `data-studio-save-stamp` | 状态轨的保存时刻 | — |
| `data-studio-save-draft`、`data-studio-publish`（沿用现有页面的名字，不改成 `-btn`） | 保存草稿、发布本章按钮 | 禁用时 `disabled` 或 `aria-disabled`（`unwritable`、超限、只读、加载中） |
| `data-studio-load-remote`、`data-studio-overwrite-remote`（后者沿用现有名，前者新增） | 冲突时的“载入”“覆盖” | 仅 `conflict` 状态存在 |
| `data-studio-toggle-tree`、`data-studio-tree`、`data-studio-tree-scroll` | 目录树开关、目录树、目录树滚动区 | 开关 `aria-expanded` |
| `data-studio-chapter="<章 id>"` | 目录树里的章行 | 当前章 `aria-current="true"` |
| `data-studio-volume="<卷 id>"` | 目录树里的卷行 | `aria-expanded` |
| `data-studio-view-menu`、`data-studio-more-btn`、`data-studio-back-btn`、`data-studio-history` | 书名视图菜单（手机）、更多（手机）、返回、版本历史 | — |
| `data-studio-chapter-title`、`data-studio-chapter-kind`、`data-studio-author-note` | 标题、章节类型、作者的话 | — |
| `data-studio-toolbar` 与 `data-studio-tool="<id>"` | 固定工具条与各按钮，id 取 `undo`、`redo`、`block`、`bold`、`italic`、`strike`、`color`、`bullet`、`ordered`、`quote`、`callout`、`align`、`comment`、`link`、`more` | 按下态 `aria-pressed`；禁用 `disabled` |
| `data-studio-slash` | 斜杠块菜单 | 开着时存在 |
| `data-studio-paper` | 稿面纸 | 专注态宽 760，否则 720（桌面） |

实现后补充（片 3 与修正片的实际情况，e2e 以此为准）：

- `data-studio-load-remote` 与旧名 `data-conflict-reload` 并存，二者都挂在冲突的“载入”按钮上；`data-studio-overwrite-remote` 是“覆盖”。
- 另有：`data-studio-header`（桌面与手机顶栏根）、`data-studio-dock`（固定工具条的停靠位）、`data-chapter-mark`（目录章行上的状态记号，值 `published`、`unpublished-changes`、`draft`）、`data-studio-save-retry`（保存失败的重试）、`data-studio-rail-dismiss`（状态轨提示的关闭）、`data-studio-paste-notice`、`data-studio-skeleton`、`data-studio-author-note-count`（作者的话计数；`data-studio-note-count` 是私有批注数）、`data-studio-import-chapter`、`data-studio-manage-toc`。
- `data-studio-word-count` 的文本是带千分位的数字（单位“字”在元素外）。
- 手机（容器不超过 720 像素）：目录在左抽屉里，`data-studio-new-chapter` 与 `data-studio-import-chapter` 在抽屉底部；视图切换在 `data-studio-view-menu`（书名下拉）里，`data-studio-tabs` 只在桌面；保存与发布在顶栏，版本历史与预览在 `data-studio-more-btn` 里。
- 旧的 `.ns-topbar`、`[data-studio-tabs]`（手机）已不存在，`e2e/shell.e2e.ts` 约 296 到 315 行要按新顶栏改。

## 验证

- 合入前：本包 `bun run typecheck`、`bun run test`；`tests/boundary.test.ts`、`tests/build.test.ts`、`tests/design-guards.test.ts`；`governance:check`、`docs:check`；e2e：`author.e2e.ts`、新 `studio-editor.e2e.ts`、`reader.e2e.ts`、shell 的那份，共不超过 8 个文件，负载低于约 12 至 14 时再跑，用 `prox`。
- 主会话在开发服务上真实点一遍写作台（桌面与手机尺寸），看过渡与浮层，再合入。
- 留下的未验证边界：真机软键盘与输入法组合输入、HTML 与 Word 粘贴的结构、10 万字章节的 `codec.write` 耗时（片 1 用真实样本量一次，数写进 Task 记录）。

## 不做与风险

- 不做：图片与表格入口、选区浮动条（候选 B）、查找替换、批注页边列表、协作编辑。
- 风险：片 3 对 3289 行的页面动刀，原有保存状态机与竞态序号靠现有 dom 测试兜底，先跑一遍记基线；编辑器块体积靠 `build.test.ts` 兜底，写不出 `ok:false` 靠 dom 测试里强制失败的用例兜底（用真实 `codec`，不是替身）。
