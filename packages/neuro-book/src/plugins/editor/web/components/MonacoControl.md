---
验证入口: EditorGroup
标签: [state:local, env:global]
别名: ["源码编辑器", "Source Editor", "Monaco"]
---

# MonacoControl

源码编辑器控件：一个 Monaco 编辑器实例，按编辑器控件合同（`shared/contracts.ts` 的 `TextEditorBinding`）绑定文档（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 9–13、20、43–45）。每个标签一个实例。

## 数据

```ts
type Props = {
    binding: TextEditorBinding | null;
    readonly: boolean;
    /** 变为可见时重新布局（停放期间尺寸为零）。 */
    visible: boolean;
    /** 编辑器的可访问名称（文件名）。 */
    label: string;
};

type Emits = {
    ready: [handle: EditorControlHandle | null];
    focus: [focused: boolean];
    /** 焦点离开了编辑器部件；进它自己的查找框不算（自动保存的“失焦时”用）。 */
    leave: [];
};
```

## 行为

- 第一次挂上时按需加载 Monaco 与 JSON 的语言服务，加载失败原位显示原因。
- 语言（输出 43–45）：编辑器区经 `provide` 交来语言登记表（`code/languages.ts`），建模型前把还没登记的语言声明登记进 Monaco；没有登记表时（Lab）只有纯文本与 JSON。标签记着已登记的语言就用它建模型，否则交给 Monaco 按文件名与首行识别（模型的 URI 带序号与文件名，只为识别）。标签记下的语言变了时 `setModelLanguage`，绑定不变。句柄的 `language` 是模型此刻的语言 id，换文档、卸载时为 null。
- 每个标签一个模型，连同视图状态存在绑定的槽里：控件再挂上时 `setModel` 并恢复光标、滚动与选区，撤销栈还在。模型由编辑器区在标签关闭或换编辑器时释放，组件卸载只释放编辑器实例。
- 每次输入立即经 `binding.commit` 交出；回执为 `conflict` 时保留自己的内容，裁决后按文档的正文重设。正文被别处改了时用 `setValue` 换成文档的正文，这会清掉这个模型的撤销栈（外部内容不进用户的撤销历史），光标与滚动位置换完放回去；正在组字时等组字结束再换。回执为 `merged`（与别处的修改并好了）时随后同样换一次。
- Monaco 的模型把换行统一成一种、把 BOM 单独存放：交给文档的正文是换入模型时的原文与模型内容按行三方合并的结果（`source-merge.ts`），没改的行连同自己的换行符原样保留，模型文本取时带上 BOM（`getValue(undefined, true)`）。只打开、切走、切回不会变 dirty。
- 控件被回收再挂上时编辑器实例重建（撤销栈在模型里，不丢）；控件自己不抢焦点，由编辑器区交给活动视图。
- 上次的光标（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 30）：第一次为这份文档建模型、标签记着光标时，把光标放到记下的行列（正文变短时夹到末尾），`binding.top` 为空时滚到中间；光标停下 1 秒、失焦或换文档时把行列交给 `binding.remember`。
- 视野顶端（输出 74）：滚动时把顶端那一行的行号交给 `binding.rememberTop`；第一次建模型时 `binding.top` 不为空就回到那一行。
- 排版（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 52 的“代码编辑器”小组；字号在桌面里还能被编辑组上的 Ctrl+滚轮改，见输出 67 与 `EditorGroup.md`，Monaco 自己的 `mouseWheelZoom` 保持关）：编辑器区经 `provide` 交来一份随配置变化的选项（`code/options.ts`），没有时（Lab）用缺省值。字体、字号、行高、行号、缩略图、换行是编辑器实例的选项，变化时 `updateOptions`，实例不重建；字体留空时取文档根上的 `--font-mono`。缩进是模型的选项：每个模型记下上次按哪份缩进设置应用过，进入模型时设置变了才重新应用（推测打开时 `detectIndentation`，关掉时固定 Tab 宽度与空格），当前模型在设置变化时立即应用；设置没变时切走再切回不重新推测。
- 主题（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 65）：`code/monaco-theme.ts` 读文档根上的配色与语法变量 `--syntax-*`，换算成十六进制，不继承 Monaco 自带的 `vs`、`vs-dark` 的规则；括号对着色关掉，括号按分隔符着色。独立版里括号对着色是模型的选项（`model.updateOptions({bracketColorizationOptions})`，建模型时设），编辑器选项 `bracketPairColorization` 不起作用。
- 右键菜单（输出 64）：自带的关掉（`contextmenu: false`），换成 [`CodeContextMenu`](CodeContextMenu.md)。
- 句柄：聚焦、在光标处写入一段文字（`insertText`，写进正文读出来之前敲的字）、撤销、重做、打开 Monaco 自己的查找框（`find`）、行号导航（`revealLineInCenter` 并把光标放到行首）、源码命中区间定位（`revealHit`，按原始文本 UTF-16 偏移忽略开头 BOM 与 CRLF 差异换算为模型行列选中并居中滚动，输出 81；带 `glow` 时不选中，光标放到开头，那几行亮约 2 秒）、光标位置与语言。

`state:local`：编辑器实例与当前绑定。`env:global`：观察文档根的属性（主题与明暗换了重新生成 Monaco 的主题）；观察器与 `CodeInput` 共用一个（`code/theme-follow.ts`），最后一个实例卸载时断开。
