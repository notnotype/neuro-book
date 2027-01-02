# 变更记录

`@notnotype/nb-markdown` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 新增

- 编辑器扩展组给正文段落挂类名 `nb-prose-indent`（列表、引用、提示块、表格、居中与右对齐、只有图片、段首自带全角空格的段落不挂）；首行缩进由宿主的样式决定，不写样式就看不出变化。正文里的顶层列表另挂类名 `nb-prose-list`，有序列表带 CSS 变量 `--nb-list-digits`（最大序号的位数）、每一条带属性 `data-nb-list-number`（自己的序号），供宿主做整块缩进、自己画序号。
- 编辑器入口多了 `setFrontmatterHidden`：宿主不画属性面板时调用，打 `---` 照常是分割线，编辑动作 `properties` 不可用。
- 编辑器入口多一套文内查找与替换：`setFind`、`moveFind`、`findState`、`replaceFound`、`replaceAllFound`、`selectFound`、`placeCaretAtFound` 与 `clearFind`。命中画在正文上（类名 `FIND_CLASS`、`FIND_CURRENT_CLASS`），扩展已在 `createMarkdownEditorExtensions` 里；查找框由宿主画。
- 编辑器入口多了整章的稿：`paintChapterDraft` 把一份还没写进正文的稿按平常的墨色画在编辑器里（不进文档），接在最后、画在某一段的位置上把那一段让开，或让开整章；`chapterDraftCovers` 答此刻有没有藏着一段（照正文位置另画东西的宿主要跟着重摆）。正文带着它重新读入时，`chapterDraftLands` 认出来、`landChapterDraft` 在同一个事务里把画着的换成正文，撤销是单独一步。

### 改动

- 改写的草稿画在正文原处：新写的字用 `<ins>`、换掉的用 `<del>`，都带 `data-draft-hunk` 与 `data-accepted`，对照时能用键盘走到；`streamInlineDraft` 每次按已经来的稿对着原文画，没写到的原文留着选中的底色。写新稿的稿也画在正文里，占光标所在的空段，或接在那一段后面。`openInlineDraft` 不再收 `host`，`labels` 改成 `{keepOriginal, takeChange}` 两句提示，另收 `at`（不取选区，开在这里）；结果里多了 `from`、`to`、`length` 与 `plain`；一处改动的取舍经新的 `decideInlineDraft` 改，`plainInlineDraft` 切换只看新稿。新字用改稿的笔色（样式变量 `--nb-inline-draft-pen`，缺省从 `--status-success` 来）垫一块淡底；接着写的稿用正文平常的墨色，新写的那一段垫一层很淡的底（类名 `nb-inline-draft-new`），收下时褪掉；删掉的字退淡、用同一支笔划一道，没动的字照旧；收下后新字慢慢干成正文的墨色。
- 编辑器入口多了 `inlineDraftPlace` 与 `findInlineDraftPlace`：换文档前记下草稿开在哪，回来按原文找到那里再开。`reviewInlineDraft` 收 `cut`：停在半截的稿，没写到的原文照留，停在哪个字上都不重不漏。`openInlineDraft` 另收 `onBlocked`：作者往草稿盖着的原文里打字、没打进去时调用。
- 可以同时开着几处改稿：`openInlineDraft` 返回这一处的 `id`（开不了为 null），不再换掉别处；`inlineDrafts(state)` 换掉 `inlineDraft(state)`，按在正文里的先后给出每一处；`streamInlineDraft`、`reviewInlineDraft`、`resetInlineDraft`、`decideInlineDraft`、`inlineDraftPlace` 多收一个 `id`，`closeInlineDraft`、`applyInlineDraft` 收几个 `id`，一次收下几处是一步撤销。`inlineDraftSource` 收几个 `id` 与两处之间最多带多少字，返回 `{places, after}`。画在正文里的稿带 `data-draft-place`；新的 `markInlineDrafts` 给几处标号，号是脚注那样的小数字；圈着的底色与号取新的样式变量 `--nb-inline-cite`（缺省是强调色），正文以外要用同一种颜色时挂类名 `nb-inline-cite-scope`。圈着的字紧挨着段首或段尾时，`inlineDraftSource` 前后文里的换行照留。
- 改稿里拆段、并段只动那一个分界，没改到的字的注音、批注、加粗与强调都保留；`*…*`、`**…**` 读成强调与加粗，原文里本来就有的星号仍是字。新导出 `draftPlain`，把一份稿读成去掉星号的纯文字。

### 修复

- `codec.reload`：别处同时改了相隔的几段时，中间没变的段不再被整块换掉，光标留在原处，之前的输入仍能撤销。
- 中文连着写时打出闭合的 `**`、`*`、`~~` 也会变成粗体、斜体、删除线，例如 `正文**加粗**`；以前开头的符号前必须是空格或行首。前面是字母、数字、下划线或反斜杠时照旧不转。
- 编辑器里挨着的几个字各自注音、读音比字宽时，读音不再叠在一起：字按读音的宽度撑开，中间留一点空，与只读显示一致。

## [0.6.1] - 2026-12-23

### 改动

- 升级对 `@notnotype/nb-ui` 的依赖范围至 `^0.6.1`。

## [0.6.0] - 2026-12-23

### 新增

- 编辑器入口多一套正文里的改稿草稿：`openInlineDraft`、`streamInlineDraft`、`reviewInlineDraft`、`resetInlineDraft`、`closeInlineDraft`、`applyInlineDraft`、`inlineDraft` 与 `inlineDraftSource`。新稿与逐字对照以装饰画在正文里，收下之前文档不变；收下是撤销历史里单独的一步。扩展 `MarkdownInlineDraft` 已在 `markdownEditorExtensions` 里；宿主的界面放在打开时交进去的元素里。

## [0.5.0] - 2026-12-23

### 改动

- `package.json` 声明了 `sideEffects`（样式文件与登记缺省文案的 `src/host/text.ts`），打包器可以摇掉没用到的模块。
- `MarkdownDisplay` 的渲染器与缺省语言改为第一次挂上时按需加载：只引 `./display` 的消费方首包里不再有 `@tiptap/*` 与 ProseMirror（Vite 实测首包从约 750 KB 降到 80 KB，其余约 670 KB 成为单独的块）。代价是页面上第一个展示器晚一个块的加载才显示，加载期间是空白占位；之后挂上的照旧同步显示。等第一次显示的测试要等内容出现，不要在挂上后的下一帧就断言。块加载失败时按纯文字显示原文，记诊断 `markdown.component.load-failed`，下一个挂上的展示器重新加载。

### 修复

- `PromptEditor` 空着时宿主换了 `placeholder`，原来要等下一次输入或移动光标才显示新的，现在当场换。

## [0.4.0] - 2026-12-15

### 不兼容的改动

- 要求 `@notnotype/nb-ui` `^0.5.0`，并新增依赖 `@notnotype/nb-markdown-core`（不带编辑器的原样判据、方言词法与写作字数下沉到那个包）。nb-ui 0.5 把弹窗改了名（`Dialog` 改 `ModalDialog` 等，见 nb-ui 的 `docs/migration-0.5.md`）；本包的组件没有用弹窗，对外的组件名、属性与事件没有因此改动。
- 内置方言多了 `sticker`（共八种）：用 `builtinSyntaxes`、`defaultMarkdownLanguage` 读的正文里，写成 `:名字:` 或 `:包/名字:` 的文字读成表情节点（原文记在 `raw`，原样写回；宿主没给 `stickers` 目录时显示原文）。写回时普通文字里碰巧长得像表情写法的冒号会加转义（`\:`）。不想认表情的宿主自己组一份不含它的语法列表。
- frontmatter 不再记在 `SourceMap.prefix` 里：读入时开头的 `---…---` 放在文档节点的 `frontmatter` 属性上（用 `frontmatterOf(doc)` 读，没有为 `null`），`SourceMap` 的 `prefix` 改成只放 BOM 的 `bom`。写回仍把它原样拼在正文前，字节不变；用 `codecFor` 读写的宿主不用改，直接读 `SourceMap.prefix` 的要改。
- 自己写方言语法的宿主：`MarkdownSyntax` 现在继承 nb-markdown-core 的 `MarkdownLexing`（`name`、`marked`、`blockOpens`、`inlineTags` 的写法不变，另有可选的 `atoms`、`atomEscape`）；语法收到的 `ReadContext`、`WriteContext` 多了 `atomSpans(text)`，`MarkdownLanguage` 多了 `blockTokens`、`inlineTokens`、`atomSpans`、`frontmatter`、`atomEscape`，手工构造这些对象的代码（测试替身）要补。`./language` 仍导出 `blockStart`、`openTagAt` 等标签扫描工具，名字与用法不变，来源换成 nb-markdown-core。
- `MarkdownDisplay` 的 `activate` 事件载荷多了一种 `{kind: "sticker", sticker}`；对 `kind` 做穷尽检查的宿主要补分支（点表情的图时发出，链接里的表情只发链接）。

### 新增

- `createMarkdownEditorExtensions` 多收三个开关，缺省都开：`imagePaste`（粘贴图片上传）、`stickers`（`:` 补全与表情节点视图）、`frontmatter`（打 `---` 新建 frontmatter 与编辑动作 `properties`；关掉后该动作不可用）。`./editor` 同时导出 `imageFilesOf`（剪贴板里是不是只有图）与类型 `MarkdownEditorExtensionOptions`。
- `createMarkdownEditorExtensions` 另有开关 `imageInput`（缺省开）：关掉后键入 `![替代](地址)` 是纯文字，不变成图片节点；已有图片照样读写。
- 链接的协议白名单：`createMarkdownEditorExtensions` 的 `linkProtocols`（如 `["http", "https", "mailto"]`）让链接只能是名单里协议的绝对地址，粘贴、`link` 编辑动作、`setLink` 与别的写法都挡住，已有的名单外链接写回原字节、页面与复制内容里不带地址。`./editor` 导出同一个判定 `isAllowedHref` 与 `MARKDOWN_HOST_TRANSACTION`（宿主换稿、回填写法的事务要带它）。不给时与以前一样。
- `./editor` 导出 `createSelectionAnchor(editor, 滚动容器?, adjust?)`：跟着选区走的浮层锚点，直接交给 nb-ui 的 `AnchoredPopover` 等；`adjust` 用来改量到的矩形（避开盖住正文的工具条与软键盘）。
- 表情：宿主经 `provideMarkdownHost` 给 `stickers`（按写法查图，交回 `{url, width, height, release()}`；目录没到时先显示原文占位）与 `stickerKnown`（同步判断一条写法认不认得，提示词里认得的才成表情）。展示器与编辑器把表情画成行内小图，只有表情的段落画成大图；点图打开预览（展示器发 `activate`，编辑器调 `MarkdownViewHost.previewSticker`，`PromptTextView` 发新事件 `sticker-activate`，载荷 `StickerPreview`）。包根导出写法判断 `stickerAt`、`parseSticker`、`stickerEndingAt`、`stickerColonEscapes`、`isStickerName`、`isStickerPack`、预览放大尺寸 `STICKER_PREVIEW_MIN_SIZE` 与类型 `StickerResolver`、`StickerRef`、`ResolvedSticker`；`stickerDisplayCss` 出按包按贴纸显示的样式文本；`./prompt` 导出 `stickerOnlyMessage`。
- 提示词编辑器的表情：打 `:` 补全（菜单项可带 `imageUrl`、`appendSpace`，菜单可设 `hideWhenEmpty`：没有项就不显示，回车与 Tab 照常交给正文），插入的写法会和前文连成别的写法时先补空格；`PromptEditor.focus` 多收 `"keep"`（留在原处）。`./prompt-text` 新增 `concatPromptTexts`。
- frontmatter 属性面板：`./editor` 导出 `MarkdownProperties`（把开头 `---` 之间的 YAML 按属性显示与编辑，改一项只替换这一项的原文，也能就地改源码）、类型 `PropertyDescription`（宿主按属性名给图标、显示名与空值的类型）、`FRONTMATTER_REQUEST`、`setFrontmatterEol`；编辑动作多了 `properties`。`./language` 导出 `frontmatterOf`、`isWholeFrontmatter`，`createMarkdownLanguage` 多收第二个参数 `{frontmatter}`：为 `false` 时开头的 `---` 照 Markdown 读，不拆 frontmatter。
- 链接与图片的编辑：编辑动作多了 `link`、`link-remove`、`image`；`./editor` 导出 `linksTouching`、`sharedHref`、`isSafeHref`、`canInsertImages`、`insertImages`、`holdCaret`（没有选区时在光标处画一条竖线，给卡片用）。`MarkdownViewHost` 多了 `openLink`（Ctrl 或 ⌘ 点链接，宿主按分类打开）与 `images`（粘贴图片：`upload` 存进作品、`failed` 报告失败，类型 `MarkdownViewImages`、`ImageUploadResult`、`ImageFailure`）；没给 `images` 时不接手图片的粘贴。包根导出 `relativeAddress`、`relativeTarget`（作品内的相对地址）。
- `./marked` 子路径：不带编辑器的 Markdown 词法（含原子遮罩与转义规则），后端也能引；同一份词法是编辑器语言的底座，两边读法不分叉。
- 展示器的代码块右上角多了复制按钮（nb-ui `CopyButton`），悬停或聚焦时淡入，复制这一块的全文；编辑器里没有。

### 改动

- 展示器与行内小块的排版调整：块间距分两层（带框的大块前后更松，居中小标题与下一块贴近），双语译文对比度加深，批注波浪线收进小块，含注音的块加行距，高亮左右留边，行内圆角统一 4px，HTML 源码折行并降一档字号，图片圆角 6px，文件引用小块的图标段与文字段等高。
- 编辑器里单击链接选中被点的整条链接（以前选中的可能是点击之前光标所在的那一条）；只读时浏览器不再跟随链接。
- 正文可选、可复制：宿主在根上默认不可选文字时也成立（展示器的后备渲染同样可选）。
- `PromptEditor` 空态占位改为单行，比宽度长时以省略号收尾；原来按段落宽度折成两行，宿主的输入框高度有限时第二行被裁掉半行。

### 修复

- 对话输入框第一次打开时聚焦落空：编辑器还没建好或正文还没挂进文档时调的 `focus` 先记下，挂上后再聚焦；输入框只读时请求的聚焦等可写后再执行。
