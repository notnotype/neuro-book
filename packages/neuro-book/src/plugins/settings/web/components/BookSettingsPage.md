---
标签: [state:inject]
别名: ["单独设置", "Settings for this book"]
---

# BookSettingsPage

书籍信息窗口的“单独设置”（[设置窗口](../../../../../../../docs/specs/settings/settings-window.md) 的“单独设置页”）：第一级把这本书另设了的项列在最上面，下面按设置窗口的分区列出能另设的几类；点一类进到它的设置行。只收所有作品与单本书都能设的项。

## 状态

- 另设的一行：左边圆点，说明写软件设置里的值，右边是这本书的值与“修改”“还原”。“全部还原”跳过值是列表或对象的项，它们是攒下的内容，只能逐项还原。
- 二级页的行就是设置窗口的通用列表（`SettingsListSection`）。
- 这本书的设置文件读不懂或连不上：最上面说明，行都停用。

## 数据

```ts
type Props = {host: BookPageHost; model: BookSettings; openApp: () => void; openFile: () => void};
```

## 隐藏通道理由

- `state:inject`：经 `useSettingsText()` 取宿主注入的翻译端口，文字在 `nbook.settings` 的 `book.*`。；另向设置行提供页面上下文。
