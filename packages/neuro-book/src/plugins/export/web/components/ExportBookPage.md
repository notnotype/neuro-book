---
标签: [state:local, state:inject, env:portal]
别名: ["书籍信息里的导出", "Export Page"]
---

# ExportBookPage

书籍信息窗口的“导出作品”（[导出](../../../../../../../docs/specs/export/export.md) 输出 8）：格式卡片、范围与署名、当前格式的版式。和 [`ExportDialog`](ExportDialog.md) 用同一份选择规则（`export-form.ts`），少了成书试样，操作画进窗口底部的操作栏。

## 状态

- 目录还在取、没取到（能重试）、可以选、正在导出。操作栏平时写文件名、章数与字数，导出时写进度，结束后写结果。
- 没有章节、一章都没选时“导出”停用，原因写在操作栏与读屏说明里。

## 数据

属性同 `ExportFormProps`，另加 `host: BookPageHost`；发 `submit`、`retry`、`change-preferences`，形状同导出对话框。

## 隐藏通道理由

- `state:inject`：经 `useExportText()` 取宿主注入的翻译端口，文字在 `nbook.export` 的 `bookPage.*` 与 `dialog.*`。
- `state:local`：选的格式、范围、章节与版式，规则在 `export-form.ts`。
- `env:portal`：操作画进 `host.foot`。
