---
标签: [state:local, state:inject]
别名: ["稿纸排版", "Typography Page"]
---

# TypographyPage

设置窗口“外观”页里稿子的字体、字号、行距与段首空两格（[`workbench/editor.md`](../../../../../../../../docs/specs/workbench/editor.md)）。一页示例正文按当前的设置排，四项控件写在它底下糊掉的地方。

## 交互

- 字体是跟随主题、宋体、楷体、黑体四选一（`ChoiceGroup` 独立选块）；每种存一份跨平台的 CSS 字体写法（`prose-fonts.ts`）。下面一格填自己的字体，离开或回车时写；填着时四种都不选中，清空就回到跟随主题。
- 段首空两格是一个开关，在行距下面，改的是全局值；单本书可以在自己的设置里盖过它，这页不提供按书切换。示例的正文段落跟着缩进或顶格，标题不缩进。
- 字号与行距拖着时示例先跟着变，松手才写；没写成时回到实际值，由窗口发通知。
- 示例只是样子，读屏不念。
- 窄于 600px 时四项一行一个。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
```

四项设置都由这页画，根带 `data-typography-page`；示例 `data-typography-preview`（缩进开着时带 `data-first-line-indent`），开关 `data-typography-indent`，字体 `data-typography-font`、`data-typography-font-custom`，字号 `data-typography-size`，行距 `data-typography-line-height`。

## 隐藏通道理由

- `state:local`：拖着的值与正在填的字体名，写完就丢。
- `state:inject`：经 `useEditorText()` 取宿主注入的翻译端口，文字在 `nbook.editor` 的 `settingsPages.typography.*`。
