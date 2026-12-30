---
标签: [state:local, state:inject, env:clipboard, env:timer]
别名: ["作品文件", "Work files"]
---

# BookFilesPage

书籍信息窗口的“作品文件”：作品放在哪、复制路径、打开这本书的设置文件，与设置文件的只读全文。全文默认收起，展开时才经 `readSettings` 读一次。“显示位置”还没有接口，停用并说明原因。

## 数据

```ts
type Props = {path: string; readSettings: () => Promise<string | null>};
type Emits = {"open-settings-file": []};
```

## 隐藏通道理由

- `state:inject`：经 `useProjectsText()` 取宿主注入的翻译端口，文字在 `nbook.projects` 的 `bookInfo.files.*`。
- `state:local`：全文展开着没有、复制按钮上那一下“已复制”。
- `env:clipboard`、`env:timer`：“复制路径”写剪贴板，1.5 秒后按钮的字还原。
