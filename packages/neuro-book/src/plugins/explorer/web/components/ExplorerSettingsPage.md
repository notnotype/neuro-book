---
标签: [state:inject]
别名: ["目录设置", "Explorer Settings"]
---

# ExplorerSettingsPage

设置窗口“作品”页里的“目录”：层级线、文件名后面写不写 `.md`、换对话时跟不跟过去，右边一棵小目录树照当前设置画。

## 布局

一张卡片分左右两半，左边三行设置，右边小树 236px；容器窄于 600px 时小树换到下面。

## 状态

- 小树是固定的样例，不读作品。层级线“一直有”时常在，“指着时”要把鼠标移到小树上才出现，选中那一行的上一层加深，与侧栏的树一致。
- 看着一本书时显示这本书的值，没另设时显示所有作品的值；改动写进当前范围。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
```

小树带 `data-explorer-sample` 与 `data-guides`（当前档位）。

## 隐藏通道理由

- `state:inject`：经 `useExplorerText()` 取宿主注入的翻译端口，文字在 `nbook.explorer` 的 `settingsPages.nbook.explorer.*`。
