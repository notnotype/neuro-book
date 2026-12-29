---
标签: [state:inject]
别名: ["设置里的主题页", "Theme Settings Page"]
---

# ThemeSettingsPage

设置窗口“外观”页最上面的一段（[`theme/editor.md`](../../../../../../../../docs/specs/theme/editor.md) 输出 1）：换主题、换明暗，以及主题编辑器的两个入口。主题与明暗两项设置都由它画，按窗口当前的范围写所有作品或这本书。

## 布局

组标题“主题”与右端的明暗独立选块（`ChoiceGroup`）在一行；下面是纸样网格，一行六张、间距 14px，窗口窄于 600px 时按每张至少 96px 自动换行。最后一张卡片只有一行：“主题编辑器”与两个按钮。

一张纸样高 84px、圆角 14px，画的是那套主题自己的窗口底、侧栏、纸面三层，纸上一个大字，右下一个强调色的小方点；颜色由行内样式给，不取设置窗口的 token。自带主题的大字是固定的一个（米、缃、笺、绿、月、素），别的主题取标题的第一个字。明暗选“跟随系统”时沿对角线各画一半，右下是深色。纸样下面写主题的名字，一行放不下时省略。

## 交互

- 纸样是一组单选：点一张、或用方向键移过去就换。选中的外面一圈强调色，名字加粗。
- 选着的那套已经不在（插件卸载、我的主题删掉）时没有一张是选中的，网格下面写现在用的是哪套。
- 看着一本书时，点哪张就给这本书另设哪张；标题后的“还原”回到所有作品用的。
- 两个按钮只发 `open`（`tab` 或 `floating`），由插件入口交给命令 `nbook.settings.open-theme-editor`、`nbook.settings.open-theme-editor-floating` 执行。

## 数据

```ts
type Props = {
    context: SettingsPageContext;       // 范围、书名与写入失败的通知
    settings: SettingsService;
    themes: ReadonlyArray<ThemeEntry>;  // 主题目录；画的次序是自带的、插件带来的、我的主题；我的主题是 plugin 为 USER_THEME_PLUGIN 的项
    currentId: string;                  // 现在生效的主题 id
};
type Emits = {open: [where: "tab" | "floating"]};
```

根带 `data-theme-settings-page`；每张纸样带 `data-theme-tile`（主题 id），现在生效的那张另带 `data-current-theme`，我的主题另带 `data-my-theme`；选着的不在了时的说明带 `data-theme-missing`。

## 隐藏通道理由

- `state:inject`：经 `useWorkbenchText()` 与 `useText()` 取宿主注入的翻译端口，固定文字在 `nbook.workbench` 的 `themeEditor.entry.*`。
