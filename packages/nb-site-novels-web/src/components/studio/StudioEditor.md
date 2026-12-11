---
标签: [state:local, state:inject, env:timer]
别名: ["写作台编辑器", "章节编辑器"]
---

# StudioEditor

作者工作台写作视图的富文本稿面：把 `@notnotype/nb-markdown/editor` 的 TipTap 扩展组、方言语言与编解码器装成一个受控的 Markdown 编辑器，取代原来的原生文本框。它只管稿面本体：读入章节正文、作者改动后停手写出新稿、报告字数与是否超限；工具条、斜杠菜单、批注卡与外壳由别的组件承担，页面的保存状态机也留在页面。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26。

## 布局

- 根 `<div data-studio-editor>` 只有一个子块：编辑器的挂载点。可编辑区（`contenteditable`）自己带 `data-studio-editor-body`，e2e 与页面的 dom 测试都从它定位，TipTap 实例挂在它的 `.editor` 上。
- 宽度由父级给，组件不设稿纸宽；最小高 300 像素，内容多了向下撑开，滚动归外面的容器。
- 排版：正文用 `--font-display`、16.5 像素、行距 1.92，与原来的正文文本框一致；强调用楷体字面（`--font-emphasis`）而不是机械斜体。引用、提示块、双语对照、对齐块、分隔线按阅读器的素笺版刻排，聚焦方言块时只以虚线 `outline` 标出边界，不影响盒模型。
- 写不出 Markdown（`unwritable`）时根加 `se--unwritable`：危险色的淡底与左侧细条，内边距在水平方向加宽，不改变垂直高度。
- `390×844` 下没有结构变化：整块跟随父级宽度，没有固定宽度的子元素。

## 交互

- 可编辑区是 `contenteditable`，无障碍名称取目录键 `studio.editor.ariaLabel`；空文档时第一段显示占位（`studio.editor.placeholder`）。
- 站点只开批注、提示块、对齐、双语、注音、文字标记六种方言与核心语法，不带 frontmatter；`html` 嵌入、表情与图片没有入口。读到不认识的写法时以原样块显示、字节保留。
- 粘贴：只有图片（截图、从文件管理器复制文件）的粘贴整个拦下，发出 `notice`；图文混排的粘贴放行，HTML 里的 `<img>` 只留替代文字并发出 `notice`；拖进来的图片文件同样拦下并提示；拖进来的其他文件（`.docx`、`.pdf` 等）也拦下浏览器的默认动作（否则会离开页面，未交出的输入随之丢失），不提示。只读时 ProseMirror 不处理拖放，根上另有一个原生 `drop` 监听做同样的拦截。链接只认 `http`、`https`、`mailto`：粘贴进来的 `javascript:`、引用地址落成纯文字；Tiptap 的 `setLink` 与 nb-markdown 的 `link` 编辑动作（工具条与链接卡用它，直接给文字加链接标记）设不上别的协议，后者靠一个拒收事务的 ProseMirror 插件（作者的事务给文档新设了不在名单里的链接就整个拒掉，文档不变）。读入的旧链接、读入换稿与回填写法的宿主事务、撤销与重做不受影响，旧链接照样原字节写回。
- 输入法：组字期间不写出、不重新计算；`compositionend` 后补写出。组字状态只看可编辑区上的 `compositionstart` 与 `compositionend`；没收到 `compositionend` 时，下一次 `isComposing` 为假的按键或输入事件、失焦都会结束它，不会一直卡在组字中；这套判断（`editor-model.ts` 的 `trackComposition`）与工具条的控制器共用。`Escape`、`Enter`、`Tab` 与方向键不拦，留给输入法与编辑器。
- 快捷键：编辑器带一个 `StudioEditorKeys` 扩展（`editor-keys.ts`），优先级高于核心：`Ctrl/⌘+K`、`Ctrl/⌘+Alt+M` 转给工具条的控制器（打开链接卡与批注卡），控制器还能在斜杠菜单与卡片开着时先截下 `Enter`、`Tab`、方向键与 `Esc`；组字期间一律不截。控制器按编辑器实例登记（`setStudioKeyHandlers`），没登记时这些键不处理；撤销（`clearStudioKeyHandlers`）只撤自己登记的那一份：壳在桌面与手机之间切换时，两个工具条实例会先后接管同一个编辑器，新实例的登记不能被旧实例的清理撤掉。粗体、斜体、删除线、行内代码的快捷键是 Tiptap 标记自带的。
- 失焦时立即写出一次，不等停手（不看组字状态）。
- 焦点：组件不抢焦点；页面要时调 `focus()`。

## 数据

```ts
type StudioEditorProps = {
    /** 章节正文（Markdown），受控值。与编辑器上一次交出的不同时，编辑器整篇重读（等同 `reload`）。必填。 */
    modelValue: string;
    /** 只读（作品已下架等）：不可编辑、不写出。默认 false。 */
    readonly?: boolean;
};

type StudioEditorEmits = {
    /** 作者停手 150 ms 后、组字结束后、失焦与卸载前交出新稿；`codec.write` 失败时不触发。 */
    (event: "update:modelValue", text: string): void;
    /** 状态的任何一项变了就整体重发；挂载后至少发一次。 */
    (event: "stats", stats: StudioEditorStats): void;
    /** 一句给作者看的提示（图片被拦），已本地化。 */
    (event: "notice", message: string): void;
};

type StudioEditorStats = {
    /** 与发布时同一口径的字数（`countWords`）：被批注的正文计入，批注意见不计。打字时延后 300 ms 再算。 */
    wordCount: number;
    /** 正文的 Unicode 码点数，与服务端上限同口径；每次写出时数一遍。 */
    codePointCount: number;
    /** 私有批注条数。 */
    commentCount: number;
    /** 码点数超过 `NOVELS_LIMITS.chapterContentMax`（100,000）：页面要禁用保存与发布。 */
    overLimit: boolean;
    /** 文档写不出 Markdown：没有新稿交出，页面要禁用保存与发布并提示。 */
    unwritable: boolean;
};

type StudioEditorExposed = {
    /** 此刻的编辑器实例；挂载前、卸载后与切章重建的间隙为 `null`。工具条与浮层（`StudioEditorTools`）按它挂事务监听，实例换了就整体重挂。 */
    editor: Editor | null;
    /** 把焦点放进稿面。 */
    focus(): void;
    /** 载入远端草稿等：整篇换成 `text`，只替换不同的那一段，不进撤销栈，不触发 `update:modelValue`；同时清除 `unwritable`。文档确有改动时，工具条的控制器收起全部卡片（批注卡写模式里没存的意见随之丢弃）。 */
    reload(text: string): void;
    /** 立即写出还没写出的改动，三态结果见下。切章、发布、离开页面前先调。 */
    flush(): StudioEditorFlushResult;
    /** 此刻没有组字时立即 resolve；组字中则在这次组字结束（`compositionend`、兜底复位、失焦、卸载）后 resolve，文字没变也 resolve。 */
    settled(): Promise<void>;
    /** 此刻是否在输入法组字：页面的自动保存防抖据此顺延。 */
    isComposing(): boolean;
};

type StudioEditorFlushResult =
    | "flushed" // 页面手里的文字已是编辑器此刻的内容（有新稿时已经 emit；没有未交出的改动也是它）
    | "composing" // 正在组字，什么都没写；组字结束后自己会写
    | "unwritable"; // 文档写不出 Markdown，什么都没写；不会自己好
```

无 slots；未声明的 attrs 透传到根元素。

## 状态

- 默认：可编辑，`stats` 为读入文字的数。
- 只读：`editable=false`，不再排写出；变成只读的当下若还有未交出的改动，先交出一次（不看组字状态）。切回可写后照常。只读表达“作品已下架”这类长期状态；加载中、保存中、切章中这类临时态不要用 `readonly` 表达：变成只读会让工具条收起全部卡片，作者正在写的批注意见随之丢失。
- 写不出：根加 `se--unwritable`，`stats.unwritable` 为真，不交出新稿；作者改到能写出（例如撤销）后自动恢复，换稿（`reload` 或 `modelValue`）同样清除。
- 超限：只体现在 `stats.overLimit`；编辑器仍照常交出新稿，禁用保存与发布是页面的事。
- 过渡：`unwritable` 的底色与方言块边界的 `outline-color` 过渡 `--motion-fast`、`--ease-layout`；减弱动效时降为即时。字数不做过渡。

## 不支持

图片、表情与 `html` 嵌入的入口；表格；frontmatter；查找替换；协作编辑。切章时由页面用 `key` 重建组件，编辑器不缓存撤销栈。

## 上游边界

本组件承诺：只开站点的方言子集、写出失败时不交出旧稿、没改过的块写回原字节、粘贴与链接的收紧。TipTap 与 ProseMirror 的输入、选区与撤销行为来自上游，不作承诺。扩展组的图片上传、`![](…)` 输入规则、表情与 frontmatter 用 `createMarkdownEditorExtensions` 的开关关掉；语言的图片节点仍在（读入的图片要原字节写回），所以图片的粘贴与拖放在这里拦；链接协议交给扩展组的 `linkProtocols`（`SITE_LINK_PROTOCOLS`），粘贴清洗用同一个判定先去掉名单外的 `<a>`。

## 注意事项

- `update:modelValue` 是停手后才发的，页面在这之前读到的 `modelValue` 可能落后一拍；要保存、切章、发布时先 `flush()`，只有返回 `"flushed"` 才能把页面手里的文字当作新稿。两种失败要的处理相反：
  - `"composing"`：短暂的，不是错误。`await settled()` 后再调一次 `flush()`（或延后保存），不要提示保存失败。
  - `"unwritable"`：不会自己好。留在原章、禁用保存与发布并提示作者（`stats.unwritable` 同时为真）；作者改到能写出或换稿后才会恢复。
- 页面把 `modelValue` 设成与编辑器上一次交出的不同的值就会重读整篇：不要用它回显别的转换结果。
- 字数是延后算的，保存与发布的禁用依据 `overLimit` 与 `unwritable`，它们不延后。
- 编辑器实例含原生对象，组件内用 `markRaw` 持有；暴露的 `editor` 是 `shallowRef`，实例本身不会被包成代理。
- 组件被卸载时先写出一次，页面此刻仍在，能收到；这一次不看组字状态（卸载后没有机会补写），写不出的改动只能放弃（`stats.unwritable` 已经报过）。用 `key` 切章时旧编辑器的这次补写会在页面状态已指向新章之后到达：切章前必须先 `flush()`、拿到 `"flushed"` 后再改状态。

## 隐藏通道理由

- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:timer`：停手写出（150 ms）与字数延后（300 ms）。这两个节奏属于编辑器与它的编解码器，页面看不到编辑器内部的事务，无法替它排。页面自己的 1.5 秒自动保存防抖在页面里，不在本组件。
