---
标签: [state:local, state:inject]
别名: ["写作与编辑页", "Writing Page"]
---

# WritingPage

设置窗口“写作与编辑”页：编辑器的样子（含 Markdown 的每行字数与是否显示文档属性；字数用 `ui/LineCharsInput`）、自动保存、代码编辑器、插图四组。每组上面一张按当前设置画的图，下面是设置行；图与行改的是同一份设置。更细的代码编辑器选项不在这里，由通用列表画在下一段。

## 交互

- 指着标签、路径行、工具栏这几行时，上面的图里对应的一块描一圈。
- 图上能点标签与路径行、能拖工具栏（[`EditorMock`](EditorMock.md)）；自动保存方式由组标题右端的 `Select` 下拉选择，选“停手以后”时能拖时间线上的圆点（[`AutoSaveBeat`](AutoSaveBeat.md)）。写入与行里的控件同一层、同一条失败通知。
- 代码样张按字号、缩进宽度与行号的设置画，当作光标停在第 3 行，所以相对行号看得出差别。
- 插图那一组最下面写出一张图会存到哪里，由位置与文件夹名合成（`image-location.ts`）。
- 这一层写不了时图也拨不动。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
```

## 隐藏通道理由

- `state:local`：正指着哪一行。
- `state:inject`：经 `useEditorText()` 与 `useText()` 取宿主注入的翻译端口，文字在 `nbook.editor` 的 `settingsPages.nbook.editor.*`。
