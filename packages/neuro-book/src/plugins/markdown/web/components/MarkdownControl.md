---
验证入口: EditorGroup
标签: [state:local, state:inject, env:timer]
别名: ["Markdown 编辑器", "Markdown Editor", "富文本编辑器"]
---

# MarkdownControl

Markdown 富文本控件：一个 Tiptap 编辑器实例，按编辑器控件合同（`shared/contracts.ts` 的 `TextEditorBinding`）绑定文档（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 9–13、19、61）。读写经 Markdown 编解码器（`markdown/codec/`），规则见 [`workspace/markdown-dialect.md`](../../../../../../../docs/specs/workspace/markdown-dialect.md)；同组的 Markdown 文件共用这一个实例，换文档只换编辑状态。

## 数据

```ts
type Props = {
    binding: TextEditorBinding | null;
    /** 编辑器区给的视图状态槽：控件把编辑器实例放在这里，切走再切回时接着用；淘汰时编辑器区调它的 `dispose`（workbench.editor 输出 19）。 */
    host: ViewStateSlot;
    readonly: boolean;
    visible: boolean;
    /** 编辑区的可访问名称（文件名）。 */
    label: string;
    /** 空文档的占位文字；未传时按文档类型与本章细纲状态给缺省文案，传 `""` 可关闭。 */
    placeholder?: string;
    /** 界面语言：控件合同的一员，本控件不用它取文字（见下面的 `state:inject`）。 */
    locale?: DisplayLocale;
};

type Emits = {
    ready: [handle: EditorControlHandle | null];
    focus: [focused: boolean];
    /** 编辑内核失焦；焦点进自己的菜单与输入框也算（自动保存的“失焦时”用）。 */
    leave: [];
};
```

## 行为

- frontmatter 不进入正文：它在编辑器文档的属性上（`frontmatterOf`），写回把它原样拼在正文前，别处改了它时跟着重载。有 frontmatter 时稿纸里、正文上方是属性面板（nb-markdown 的 `MarkdownProperties`，[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 39–51）：面板交回的新原文在这里作为一次编辑提交（`setDocAttribute`，进撤销历史），之后照正文的输入交出；结算先让面板写回还没写回的输入，交给 `binding.attach` 的“手里有没有没交出的输入”也算上它。面板按绑定换实例（`key`）。展开状态按文件地址记在注入的 `markdownPropertiesOpenKey`（插件给的是项目分区的本机记录 `markdown.properties-open`，没有注入时几个控件共用一份内存里的）。新建 frontmatter（第一块开头打 `---`、编辑动作 `properties`）的事务带 `FRONTMATTER_REQUEST`：控件看到它就记下展开、让面板聚焦新属性的名字。正文第一块的开头按上方向键，焦点进面板的最后一个输入；面板发 `leave` 时焦点回到正文原来的选区。新建用的换行符在换文档、重载时写进编辑器（`setFrontmatterEol`）。属性的改动走撤销历史。已知限制：重载换属性不进撤销历史，之后撤销本组在重载之前对属性的改动，换回的是那次改动之前的整段原文，别处对 frontmatter 的修改随之丢掉（正文的撤销按段映射，不受影响）；这要本组改了 frontmatter、别处又改了它，再在本组撤销。
- 每个标签一份编辑状态（含撤销历史与选区）、原文对照（编解码器写回用，随每次被接受的写出累积）连同滚动位置存在绑定的槽里。编辑器实例存在编辑器区给每个标签的实例槽里（`EditorArea.tabControlSlot`）：控件被回收时只从 DOM 上拿下，再挂上时接着用，撤销历史不丢。控件自己不抢焦点，由编辑器区交给活动视图。
- 停止输入 150 ms 后把正文交给文档（输入法还在组字时等组字结束：交出被接受后的写法回填会重画这一块）；失焦、换文档、保存与资源管理器的操作之前立即结算。交出的正文由编解码器写出：没编辑的块写原文字节，编辑过的块重新写出并读回校验；没编辑过时就是原文。被接受后把这次写出实际用的写法回填进编辑器（不进撤销历史，接着打字要用的格式原样带过去：刚用快捷键切换的格式不因这次交出丢掉，editor 输出 62），之后再改这一块时保持（方言 Spec 输出 2）。重载（`reload`）时同样带过去。
- 写不出（editor 输出 61）：这次输入不交，经 `binding.block` 记下写不出的那一块与抢救用的正文，视图保留自己的内容、别处的修改不重载它；之后这个视图的一次交出成功即解除。句柄的 `revealRange` 选中那一块并滚过去（组顶部的“定位”）；“采用当前正文”解除后按文档的正文重载。
- 手里有没交出的输入、输入法在组字或属性面板里有没写回的输入时，别处的修改先压着不换（`follow` 隔 150 ms 再看）；交出时带上这个视图的起点正文，改的不是同一段由文档并好（回执 `merged`），先回填写法再换成并好的正文。`composing` 交给 `binding.attach`，保存等它变假：组字结束的事件之后 ProseMirror 还要一小会儿才读入上屏的字，所以晚约 30 ms 变假。
- 组字时按下别处（包括另一屏与别的面板）：结束组字引起的滚动不生效，稿面停在按下时的位置（editor 输出 19）。
- 正文被别处改了（另一组的输入、磁盘的新内容、裁决）时只把不同的那几处换掉，这次替换不进撤销历史，本组已有的撤销步骤映射过去后仍可用；原文对照换成按新正文读入的（没变的块以新原文为来源）。回执为 `conflict` 时保留自己的内容，裁决后同样按这种方式换成文档的正文。
- 显示（方言 Spec 输出 9、11–16、19、23）：批注的正文带波浪线，块批注左侧一条虚线；注音小字在上；双语的译文行在原文上方；提示块按类型有图标与颜色，带折叠标记的可以点标题行折叠（折叠状态按编辑状态记、不写回；光标进去或内容被改到时自动展开）；任务项有复选框；原样块与原样片段显示源码；可渲染 HTML 是源码卡片。颜色都取主题 token。
- 文件被外部删除后只读：之前敲下、还在 150 ms 延迟里的输入照常交出（文档在已删除时仍接受输入回执）。
- 链接：单击是编辑（Tiptap 的 Link 选中整条链接）；按住 Ctrl（⌘）点才打开（[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 53）：作品里的文件与用户资产经编辑器区菜单执行 `nbook.editor.open`，外部网址（`http`、`https`、`mailto`，`classifyTarget` 的缺省规则）用临时的 `<a target=\"_blank\">` 点一下，文件内的片段与别的方案不处理；没有编辑器区（Lab、组件测试）时不提供打开，Ctrl 点也不接手。批注层让出链接上的 Ctrl 点（同一段文字既是链接又是批注时链接优先）。
- 宿主给扩展的能力经间接对象：编辑器实例跨挂载复用（标签移组、拆分时控件卸载重挂），扩展建一次，所以扩展里放的不是某一次挂载的闭包，而是读“当前挂载”的 `HostTarget`（存在实例槽里，每次挂载换成这次的 `viewHost`，卸载时清空）。`base()`、`openLink`、`images` 都在事件发生时才读。实例槽里的对象 `markRaw`：槽被包进响应式时编辑器实例不能被代理。
- 粘贴图片（输出 55、58）：`viewHost.images` 来自注入的 `markdownMediaKey`（`../media.ts`）与 `view-images.ts`：没有提供媒体能力时不装，粘贴照原来的粘贴；提供了、没绑定作品时装上，粘贴被接手、上传返回 `unavailable` 并给通知。存放目录与文件名按设置与当前文件算，失败的通知经 `menus.notify(key, params)`（`menus.image*`）。
- 在格式的边界打字（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 62）：引入第三方编辑扩展时，逐项核对它影响输入的默认值（自动转换、标记是否包含边界、输入规则），与 Spec 不符的显式关掉，并在 `MarkdownControl.dom.test.ts` 的“在格式的边界打字”一组里补一行。
- 纸面（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 32）：界面字体，版心按每行字数算（没设过时 36 字，写作景 34 字；左右各 48px 留白另加；`--markdown-char` 乘 `--markdown-line-chars`）、上 64px 下 120px、正文 17px、行距 1.8、段距 0.8em（段首空两格开着时 0.5em）、列表条间距 0.25em。这些值是控件根上的变量（`--markdown-measure`、`--markdown-padding-*`、`--markdown-font-size`、`--markdown-line-height`、`--markdown-block-gap`、`--markdown-list-gap`），缺省值如上，字号、行距与字体由设置“Markdown 正文”改（`nbook.editor` 经 `markdownEditorOptionsKey` 注入，控件把它写在自己根的内联变量上，`--markdown-user-font` 只在用户填了字体时写；留空时正文用皮肤的 `--font-prose`，皮肤没有再用界面字体）。变量只写在 `.markdown-control-root` 上，不要提到更外层：对话里的 Markdown 展示器也读 `--markdown-font-size`。没有注入（Lab、组件测试）时用样式里的缺省。写作景里的稿纸（编辑器区注入 `editorImmersiveKey` 为真，根上标 `data-manuscript-paper`）缺省用宋体（`--font-display`）、一行 34 字（版心随字号走）、行距就是设置的数、字距 0.02em；用户填了字体、皮肤带正文字体时照旧用它们的。引文与强调两种场合都是楷体、不倾斜。批注页边靠容器尺寸重排，不受影响；滚动位置按视野顶端那一块补回（排版变了正文高度跟着变，像素位置不补会漂到别处，`MarkdownControl.vue` 的排版监听）。每行几个字（设置“正文行宽”，根上标 `data-line-width="chars"` 或 `"full"`，`--markdown-line-chars` 写在根的内联样式上）决定版心，写作景同样生效。稿纸两边的把手是 `MeasureHandles`（同名 .md），放在稿纸里、属性面板之前：字宽与放得下几个字由控件量一份（`refreshMeasureUnit`），把手与“每行字数”弹层都用它；拖动中只改稿纸的 `max-width`（不改根上的变量：那会让整篇重算样式，长章一次 70 毫秒以上），由 `parts/zen-page.ts` 的 `pin` / `repin` 把正在看的那一行钉住，批注页边的有无不变，松手经 `markdownLineCharsWriterKey` 写设置（没有注入时只记在控件里）；禅模式里经 `EditorZen.setWidth` 单独记。“正文标记”弹层里的“每行字数”走同一条写入。铺满且右边盖着薄纸时滚动容器让出薄纸宽，但至少给正文留 480px。设置“显示文档属性”（`showProperties`）关掉时不挂属性面板（收掉前先让面板交出没写回的输入），并经 `setFrontmatterHidden` 让 `---` 照常打成分割线、编辑动作 `properties` 不可用；frontmatter 原文不动。已知限制：块手柄（`MarkdownBlockGutter`）的悬停位置在字号变后可能停在旧处，到下一次指针移动才更新。
- 段首空两格（输出 32）：哪些段落算正文由 `nb-markdown` 的 `markdownProseIndent` 扩展挂的 `nb-prose-indent` 记号定；开关是控件根上的 `data-first-line-indent`（设置 `markdown.firstLineIndent`，没有注入时开着），缩进量在本组件的样式里。同一扩展给正文里的顶层列表挂 `nb-prose-list`、给有序列表写 `--nb-list-digits`、给它的每一条写 `data-nb-list-number`：开关开着时列表整块让进两字，序号与圆点由本组件自己画（浏览器自带的记号钉不住左边）；列表条目之间的空是 `--markdown-list-gap`，不看开关。
- 上次的光标（输出 30）：第一次为这份文档建编辑状态、标签记着光标时，把选区放到记下的位置（正文变短时夹到末尾）；编辑状态还在时用它自己的选区。光标停下 1 秒、失焦或换文档时把选区活动端交给 `binding.remember`。
- 视野顶端（输出 74）：滚动时把顶端是第几个顶层块交给 `binding.rememberTop`；第一次建编辑状态时 `binding.top` 不为空就回到那一块，否则把记着的光标滚到视野中间。句柄的 `focus()` 不滚动视野。
- 句柄：聚焦（当场聚焦，不等 Tiptap 的下一帧，中间敲的字不会丢）、在光标处写入一段文字（`insertText`，换行分段）、撤销、重做、打开查找框（`find`，[`MarkdownFindBar`](find/MarkdownFindBar.md)；查找框开着或由 `revealHit` 点亮了无框查找装饰时，焦点在正文里都能用 F3、Shift+F3 跳、Esc 收起或清除装饰，Mac 上 ⌘⌥F 连替换一起打开）、源码命中区间定位（`revealHit`，剥离 BOM 与 frontmatter 后映射到可见正文选区、滚至视口约 `35%` 处，带 `matchedText` 时点亮查找装饰而不弹出右上角查找框，换文档时清除，输出 81、82；带 `glow` 时不建立选区、不点亮查找，只在原句上亮一次约 2 秒的柔光，正文改动或换文档时提前撤掉）、结算；不提供行号导航（富文本没有行号）。另交出大纲 `outline` 与 `revealHeading`（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 的控件合同，面包屑用）：大纲跟着当前绑定，`binding` 是它的 token，正文每变一次（含按文档的正文重载）`version` 加一，光标动了只换 `current`；换绑定、没有绑定、卸载时为 null。标题 id 按位置给（同名不冲突），位置只记在控件里；`revealHeading` 的 `binding` 或 `version` 对不上为 `stale`、不移动光标，对得上时把光标放到标题开头并滚到它。

- 编辑动作与菜单（[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md)）：句柄交出 `editing`，动作实现在 `@notnotype/nb-markdown/editor`。菜单从编辑器区注入的 `editorMenusKey` 取，没有注入时（组件测试）不画工具栏与菜单。编辑组处在沉浸写作（注入键 `editorImmersiveKey` 为真，写作景）时只不画常驻工具条，菜单、快捷键与选区浮层照常。菜单状态按组件实例算，不写 ProseMirror 插件视图：换文档时 `plugins` 数组换了，插件视图会全部重建；组件重挂时也一样。

- 属性的图标、显示名与类型（[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 59–61）：插件入口按贡献点 `markdown.properties` 建好 `describe`（`../properties-catalog.ts`，声明现查、显示名经窗口翻译端口解析），经注入键 `markdownPropertiesDescribeKey` 交给控件，控件原样传给属性面板的 `describe`；没有注入（Lab、组件测试）时面板照旧。
- 批注页边（[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 33）：开关（`menus.commentMargin`，这部作品的本机记录）开着、控件够宽才画。宽度量控件根 `.markdown-control-root` 的容器宽度（不含滚动条，页边卡片把短文档撑出滚动条时不会因此少一截而来回闪），出现在“版心 + 页边宽 + 空 + 两侧最小留白”（标准档 1032px，版心取 `--markdown-measure`；`full` 档按正文至少 560px 算）、已画出的在窄于它 32px 时收起（迟滞）；常量在 `menus/comments/margin-layout.ts` 与本文件。画出来时滚动容器加 `padding-inline-end`（页边宽加空），版心自然居中在剩下的宽度里，左移半个页边宽；根上带 `data-comment-margin`，主题的两侧场景图据此不画。`marginDrawn` 算一份，下传给批注层（浮层据此不出，页边据此画）。句柄交出 `comments.count`（文档里批注的条数，每个事务现算），没有菜单层时不交出。
- 页边的薄纸（[`workbench/markdown-editing.md`](../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 63）：编辑器区经 `editorMarginSheetKey` 注入组件与开合，盖着时根上有 `data-sheet-open`，滚动容器让出 `--markdown-sheet-width`（268px），放不下时稿纸收窄、至少留 480px；批注页边与场景图这时不画。没有菜单层（`editorMenusKey`）时没有页边，也没有薄纸；控件不可见时收起。
- 右缘被场景里别的东西占着（`editorEdgeTakenKey`）时批注页边不画，收起后照开关回来。写作景（`immersive`）的页边门槛两侧各留 144px，不和右下角收起的搭子叠着。
- 稿面上缘（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 的“稿面上缘”）：别的插件经 `markdownKey` 的 `registerPaperEdge` 登记组件，插件入口经注入键 `markdownPaperEdgeKey` 交给控件，画在工具栏下面那条不占高度的边里、查找框之下，属性只有 `address`。看不见或没有绑定文档时不画；没有注入（Lab、组件测试）时没有。
- 空白文档占位（`parts/placeholder.ts`）：未传 `placeholder` 时，普通空 Markdown 文档、空白章节与已有细纲但正文为空的章节在首行光标处分别显示对应语言的柔和占位文字（不斜体、不可选，不写入正文与撤销栈）；切换语言、细纲就绪、正文清空与跨挂载复用实例时同步刷新，只读时由 Tiptap 占位扩展自动隐藏。点击稿纸留白或滚动容器空白处（排除原生滚动条区域）即可直接聚焦正文。
- 禅模式（注入键 `editorZenKey`，不为 null 时；`parts/zen-page.ts`）：同一个编辑器实例换一张纸，根上标 `data-zen`（值是纸宽）。稿面上缘照 `lead` 补高，进出、换纸宽、换章回来时正在看的那一行停在原处；退出后章末若因此露出空白，临时垫的高度（`--markdown-tail`）滚开就收。行距、字距、段距按定稿收一点。“只亮当前段”（`data-paragraph-focus`）用装饰压淡别的段，这一段底下垫一片柔光（`parts/paragraph-lamp.ts`），手动翻看时先把别的段提亮，选区跨段时不压暗也不照灯；“当前行居中”（`data-zen-center`）只在打字与移动光标后滚，滚轮、触摸、拖滚动条之后与组字中不抢。居中时字的左边有一枚小针标着视平线（`data-sight`）。`marksHidden` 时根上有 `data-marks-hidden`，各类标记按它藏起自己；批注不画时（它，或设置里关着）根上是 `data-comments-hidden`，悬停与点击都不出卡片。
- “回到刚才写的地方”：记的是最后真正改了正文的位置，不是最后点的位置；它滚出视野才在稿纸右下角出现，点了把光标放回去、滚到视野里。随标签的编辑状态保留，换章再回来还在。
- 正文前后各有一个不占高度的锚点（`head`、`foot`），交给菜单层放纸顶撤回标记与文末续写入口。

`state:local`：编辑器实例与当前绑定；控件宽度与页边画不画。`state:inject`：纸面排版（`markdownEditorOptionsKey`）、页边的薄纸（`editorMarginSheetKey`）、方言目录、资产地址与插图能力（`markdownMediaKey`，`nbook.markdown` 交出组件时提供）、表情目录（`markdownStickersKey`；单击正文里表情的图时控件自己开 nb-ui `ImagePreviewDialog`，[`agent/stickers.md`](../../../../../../../docs/specs/agent/stickers.md) 输出 46）与诊断出口（`markdownReportKey`，节点视图里的失败经它记诊断），以及窗口的翻译端口（[`ui/i18n.md`](../../../../../../../docs/specs/ui/i18n.md)）：引用小块的悬停提示与图片的说明经它取，`markdownViewContext()` 把它带进节点视图里挂的图片，换语言时不重建编辑器：图片跟着端口重画，引用小块的悬停提示由控件重算一次。`env:timer`：输入后的结算延迟与记下光标的延迟，卸载与结算时清除。

## 不支持

“全部批注”的侧栏列表（页边打开时页边就是总览）、Agent 与 AI 引用、工作区引用标签。
