---
标签: [state:inject]
别名: ["新作品设置", "New Work Settings"]
---

# NewWorkSettingsPage

设置窗口“作品”页里的“新作品”：新作品先用场景还是 IDE，AI 助手缺省出来多少。和首次引导第三步是同两项设置（[`onboarding/first-run.md`](../../../../../../../docs/specs/onboarding/first-run.md)）。

## 布局

一张卡片，左边两行设置，右边一张小样：IDE 时两侧多出目录与对话，场景时只有稿纸；AI 助手是稿纸右下角的一块，纯手搓没有、轻量协作是一枚胶囊、深度共创展开。换选项时小样平滑地变过去。容器窄于 600px 时小样换到下面。卡片最下面一行是“新手引导”与“重新打开”。

## 状态

两项只有所有作品共用的一份。看着一本书时由设置窗口把整段锁住。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
/** 重新打开首次引导；由宿主执行命令。 */
type Emits = {guide: []};
```

小样带 `data-new-work-sample`、`data-mode` 与 `data-assist`（当前的值）；“重新打开”带 `data-open-onboarding`。
